import { itemOf, packWorn, type BoxKind, type Drop, type Slot } from './items';
import { langNow } from './lang/lang';
import { LoggedOut, call, forgetBoards, guest, member } from './online';
import type { Order } from './deals';
import type { Prize } from './prizes';
import type { Quests } from './quests';
import { PAINT, type Settings } from './settings';
import { loadWallet, type Saved, type Wallet } from './wallet';

/**
 * Your account. Without one you ride as a guest: everything stays in this browser, times don't count on the leaderboard and
 * boxes stay shut. With one, your Bikles and items live on the server; what is kept here is only a copy to start with.
 */
export interface Me { id: string; name: string; email: string; /** Just made: what the guest had hasn't moved in yet. */ fresh: boolean }
interface About { me: Me | null; google: boolean; mail: boolean; test: boolean; wallet?: Saved; quests?: { day: number; got: number[] } }
type Came = About & { came: Order[]; won: Prize[] };

const COPY = 'bikle.member';
const OWED = 'bikle.owed';
const stored = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
};
const store = (key: string, v: unknown): void => {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // Kept until the page closes.
  }
};

export class Account {
  me: Me | null = null;
  /** Which ways in there are. */
  google = false;
  mail = false;
  /** On the computer the game is made on. */
  test = false;
  /** They are loaded a moment later, and may pay out right then. */
  quests: Quests | null = null;
  /** You have logged in or out, or the server knows better what you own. */
  changed: (who: boolean) => void = () => {};

  private line: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private wearing = 0;
  private naming = 0;
  /** Quests that were collected, but which the server hasn't heard of yet. */
  private owed: { day: number; quest: number }[] = [];

  constructor(private readonly wallet: Wallet, private readonly settings: Settings, private readonly saveSettings: () => void) {
    const copy = stored<{ me: Me; wallet: Saved }>(COPY);
    if (copy?.me?.id && copy.wallet) this.become(copy.me, copy.wallet);
    const owed = stored<{ day: number; quest: number }[]>(OWED);
    if (Array.isArray(owed)) this.owed = owed;
  }

  private become(me: Me | null, saved?: Saved): void {
    const named = me !== null && (this.me?.id !== me.id || this.me.name !== me.name);
    this.me = me;
    member.id = me?.id ?? '';
    if (me) {
      if (named) this.settings.name = me.name;
      this.wallet.far = { wear: () => this.wear(), seen: (slot) => void this.ask('/seen', { slot }).catch(() => {}) };
      // What was put on a moment ago hasn't been sent yet.
      const worn = this.wearing ? this.wallet.data.worn : null;
      if (saved) this.wallet.adopt(worn ? { ...saved, worn } : saved);
    } else {
      this.wallet.far = null;
      this.wallet.adopt(loadWallet(PAINT).data);
    }
  }
  /** What the server says is how it is. */
  private take(a: About, last = true): void {
    const was = this.me?.id;
    this.google = a.google;
    this.mail = a.mail;
    this.test = a.test;
    if (a.me && (last || this.me?.id !== a.me.id)) this.become(a.me, a.wallet);
    else if (!a.me && this.me) {
      this.become(null);
      this.settings.name = `Rider ${1000 + Math.floor(Math.random() * 9000)}`;
    }
    store(COPY, this.me && { me: this.me, wallet: this.wallet.data });
    if (a.quests) this.quests?.paid(a.quests.day, a.quests.got);
    const who = was !== this.me?.id;
    if (who) forgetBoards();
    this.changed(who);
    if (who) this.saveSettings();
  }
  /** The server doesn't know this browser any more. */
  gone(): void {
    if (this.me) this.take({ me: null, google: this.google, mail: this.mail, test: this.test });
  }
  /** One after the other, so that an answer never overtakes a later one. */
  private ask<T extends About>(path: string, body: object = {}): Promise<T> {
    this.waiting++;
    const mine = this.line.then(async () => {
      try {
        const a = await call<T>(path, body);
        this.take(a, this.waiting === 1);
        return a;
      } catch (e) {
        if (e instanceof LoggedOut) this.gone();
        throw e;
      } finally {
        this.waiting--;
      }
    });
    this.line = mine.catch(() => {});
    return mine;
  }

  /** Who is this? Asked once, when the game starts. */
  async load(): Promise<void> {
    this.take(await call<About>('/me'));
    await this.settle();
  }
  /** Somebody has just come in: a new account gets what the guest had, and what is still owed is paid. */
  private async settle(): Promise<void> {
    if (!this.me) return;
    if (this.me.fresh) {
      const had = loadWallet(PAINT).data;
      await this.ask('/claim', { guest, wallet: had, name: this.guestName });
      store('bikle.wallet.v1', null);
    }
    for (const o of [...this.owed]) {
      await this.ask('/quest', o);
      this.owed = this.owed.filter((k) => k !== o);
      store(OWED, this.owed.length ? this.owed : null);
    }
  }
  /** The name before logging in put the account's own over it. */
  private guestName = '';

  private async enter(path: string, body: object): Promise<void> {
    this.guestName = this.settings.name;
    await this.ask(path, body);
    await this.settle();
  }
  login(email: string, password: string): Promise<void> {
    return this.enter('/login', { email, password });
  }
  join(email: string, password: string, code: string): Promise<void> {
    return this.enter('/join', { email, password, code });
  }
  reset(email: string, password: string, code: string): Promise<void> {
    return this.enter('/reset', { email, password, code });
  }
  /** Sends a code by email. While making the game there may be no email account yet: then it comes back instead. */
  async code(kind: 'new' | 'reset', email: string): Promise<string> {
    return (await call<{ test?: string }>('/code', { kind, email, lang: langNow() })).test ?? '';
  }
  /** Leaves the page, and comes back to the same map. */
  withGoogle(): void {
    store('bikle.guest-name', this.settings.name);
    location.href = `./api/google?to=${encodeURIComponent(location.hash)}`;
  }
  /** Back from Google. */
  returned(): void {
    this.guestName = stored<string>('bikle.guest-name') ?? this.settings.name;
    store('bikle.guest-name', null);
  }
  async logout(): Promise<void> {
    await this.ask('/logout');
  }

  // --- Your things ---
  async open(kind: BoxKind): Promise<Drop> {
    const { drop } = await this.ask<About & { drop: { id: string; fresh: boolean; refund: number } }>('/open', { kind });
    return { item: itemOf.get(drop.id)!, fresh: drop.fresh, refund: drop.refund };
  }
  async buy(id: string): Promise<void> {
    await this.ask('/take', { id });
  }
  /** Trying things on goes quickly, so only what you end up with is sent. */
  private wear(): void {
    clearTimeout(this.wearing);
    this.wearing = setTimeout(() => {
      this.wearing = 0;
      void this.ask('/wear', { worn: packWorn(this.wallet.data.worn as Record<Slot, string>) }).catch(() => {});
    }, 500) as unknown as number;
  }
  /** The name in the settings, once you have stopped typing. */
  renamed(): void {
    clearTimeout(this.naming);
    if (!this.me || this.settings.name === this.me.name) return;
    this.naming = setTimeout(() => void this.ask('/rename', { name: this.settings.name }).catch(() => {}), 700) as unknown as number;
  }
  /** Quests were collected. */
  earn(n: number, day: number, which: number[]): void {
    if (!this.me) return this.wallet.gain(n);
    this.owed.push(...which.map((quest) => ({ day, quest })));
    store(OWED, this.owed);
    this.wallet.data.bolts += n; // shown at once; the server's count follows
    void this.settle().catch(() => {});
  }
  /** Hands over what was bought or won. */
  async sync(): Promise<{ came: Order[]; won: Prize[] }> {
    if (!this.me) return { came: [], won: [] };
    return this.ask<Came>('/sync');
  }
}
