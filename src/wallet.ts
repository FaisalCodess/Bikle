import { today } from './gen/spec';
import { BOX, ITEMS, NET, SLOTS, STARTER, itemOf, readWorn, roll, type BoxKind, type Drop, type Slot } from './items';
import { DEALS, type Deal, type Order } from './deals';
import { PRICE } from './market';
import type { Prize, Winnings } from './prizes';
import type { Paint } from './settings';

/** Bikles (bolts, in here), and what you own and wear. A guest's are kept in this browser, everybody else's on the server. They come from quests, leaderboard prizes and the shop. */
export interface Saved {
  bolts: number;
  owned: string[];
  worn: Record<Slot, string>;
  /** Day number of the last free box, and of the last day whose leaderboard prizes were paid out. */
  freeDay: number;
  prized: number;
  /** Boxes bought in the shop and not opened yet. */
  chests: Record<Chest, number>;
  /** Legendary boxes opened since the last one with a mythic in it. */
  dry: number;
  /** The starter pack can be had once. */
  starter: boolean;
  /** Orders that have been handed over. */
  orders: string[];
  /** Won, but not looked at in the garage yet. */
  unseen: string[];
}
export type Chest = Exclude<BoxKind, 'daily'>;

const KEY = 'bikle.wallet.v1';
const START_BOLTS = 100;

export class Wallet {
  readonly owned: Set<string>;
  readonly data: Saved;
  /** Somebody who is logged in has their things on the server, and nothing is written down here. */
  far: { wear(): void; seen(slot: Slot): void } | null = null;

  constructor(saved: Partial<Saved> | null, oldPaint: Paint | null = null, private readonly store: (s: Saved) => void = () => {}) {
    const known = (l: unknown): string[] => (Array.isArray(l) ? l.filter((i): i is string => itemOf.has(i as string)) : []);
    this.owned = new Set([...Object.values(STARTER), ...known(saved?.owned)]);
    const worn = { ...STARTER };
    if (saved) {
      for (const s of SLOTS) {
        const id = saved.worn?.[s];
        if (id && this.owned.has(id) && itemOf.get(id)!.slot === s) worn[s] = id;
      }
    } else if (oldPaint) {
      // Colours picked before there were items: keep the closest thing to them.
      for (const [slot, colour] of [['bike', oldPaint.bike], ['wheels', oldPaint.trim], ['suit', oldPaint.kit], ['helmet', oldPaint.helmet]] as const) {
        worn[slot] = nearest(slot, colour);
        this.owned.add(worn[slot]);
      }
    }
    const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : d);
    this.data = { bolts: num(saved?.bolts, START_BOLTS), owned: [...this.owned], worn, freeDay: num(saved?.freeDay, 0), prized: num(saved?.prized, 0), chests: { rare: num(saved?.chests?.rare, 0), legendary: num(saved?.chests?.legendary, 0) }, dry: num(saved?.dry, 0), starter: saved?.starter === true, orders: Array.isArray(saved?.orders) ? saved.orders.filter((o) => typeof o === 'string') : [], unseen: known(saved?.unseen) };
  }

  private save(): void {
    this.data.owned = [...this.owned];
    if (!this.far) this.store(this.data);
  }
  /** Takes over what the server has. */
  adopt(saved: Partial<Saved>): void {
    const w = new Wallet(saved);
    this.owned.clear();
    for (const id of w.owned) this.owned.add(id);
    Object.assign(this.data, w.data);
  }

  freeBox(day = today()): boolean {
    return this.data.freeDay !== day;
  }
  price(kind: BoxKind): number {
    return (kind === 'daily' && this.freeBox()) || this.chests(kind) > 0 ? 0 : BOX[kind].price;
  }
  /** Pays for a box and opens it, or returns null if you can't afford it. Saved before anything is shown. */
  open(kind: BoxKind, rnd: () => number = random): Drop | null {
    const cost = this.price(kind);
    if (cost > this.data.bolts) return null;
    if (kind === 'daily' && cost === 0) this.data.freeDay = today();
    if (kind !== 'daily' && this.data.chests[kind] > 0) this.data.chests[kind]--;
    this.data.bolts -= cost;
    const d = roll(kind, this.owned, rnd, kind === 'legendary' && this.net() <= 1);
    if (kind === 'legendary') this.data.dry = d.item.rarity === 'mythic' ? 0 : this.data.dry + 1;
    this.data.bolts += d.refund;
    if (d.fresh) {
      this.owned.add(d.item.id);
      this.data.unseen.push(d.item.id);
    }
    this.save();
    return d;
  }

  wear(id: string): void {
    const item = itemOf.get(id);
    if (!item || !this.owned.has(id)) return;
    this.data.worn[item.slot] = id;
    this.save();
    this.far?.wear();
  }
  /** The new-item dot goes away once the shelf has been looked at. */
  seen(slot: Slot): void {
    const left = this.data.unseen.filter((i) => itemOf.get(i)!.slot !== slot);
    if (left.length === this.data.unseen.length) return;
    this.data.unseen = left;
    this.save();
    this.far?.seen(slot);
  }

  /** Leaderboard prizes. Each day is paid once. Returns the ones that were new. */
  prize(w: Winnings): Prize[] {
    const fresh = w.won.filter((p) => p.day > this.data.prized && p.day <= w.last);
    if (w.last <= this.data.prized) return [];
    this.data.prized = w.last;
    this.data.bolts += fresh.reduce((s, p) => s + p.pay, 0);
    this.save();
    return fresh;
  }

  /** A mythic is certain within this many legendary boxes. */
  net(): number {
    return Math.max(1, NET - this.data.dry);
  }
  /** Boxes waiting to be opened for nothing. */
  chests(kind: BoxKind): number {
    return kind === 'daily' ? 0 : this.data.chests[kind];
  }
  /** Can this deal still be had? */
  offers(d: Deal): boolean {
    return !(d.once && this.data.starter);
  }
  /** Hands over an order that has been paid, once. Returns what it was, or null if there is nothing new in it. */
  deliver(o: Order): Deal | null {
    const d = DEALS.find((k) => k.id === o.deal);
    if (!d || this.data.orders.includes(o.id)) return null;
    this.data.orders.push(o.id);
    if (d.once) this.data.starter = true;
    this.data.bolts += d.bikles;
    this.data.chests[d.chest] += d.chests;
    this.save();
    return d;
  }
  /** Buys one item for Bikles. */
  take(id: string): boolean {
    const item = itemOf.get(id);
    if (!item || this.owned.has(id) || PRICE[item.rarity] > this.data.bolts) return false;
    this.data.bolts -= PRICE[item.rarity];
    this.owned.add(id);
    this.data.unseen.push(id);
    this.save();
    return true;
  }

  /** A reward from outside a run. */
  gain(n: number): void {
    this.data.bolts += n;
    this.save();
  }

  count(slot: Slot): [number, number] {
    const all = ITEMS.filter((i) => i.slot === slot);
    return [all.filter((i) => this.owned.has(i.id)).length, all.length];
  }

  /** The four colours other riders see next to your name. */
  paint(): Paint {
    const c = (s: Slot, k = 0): string => itemOf.get(this.data.worn[s])!.colours[k];
    return { bike: c('bike'), trim: c('wheels'), kit: c('suit'), helmet: c('helmet') };
  }
}

const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function nearest(slot: Slot, colour: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(colour)) return STARTER[slot];
  const want = rgb(colour);
  let best = STARTER[slot];
  let far = Infinity;
  for (const i of ITEMS) {
    if (i.slot !== slot || i.rarity !== 'common') continue;
    const d = rgb(i.colours[0]).reduce((s, v, k) => s + (v - want[k]) ** 2, 0);
    if (d < far) (far = d), (best = i.id);
  }
  return best;
}
/** What another rider wears. One from before that was sent along is only known by four colours, and gets something close to them. */
export function wornBy(r: { paint?: string; worn?: string }): Record<Slot, string> {
  const [bike, trim, kit, helmet] = (r.paint ?? '').split(',');
  return readWorn(r.worn) ?? (helmet ? wornLike({ bike, trim, kit, helmet }) : STARTER);
}
/** Something to wear that looks like four colours. */
export function wornLike(p: Paint): Record<Slot, string> {
  const like = (slot: Slot, colour: string): string => ITEMS.find((i) => i.slot === slot && i.colours[0] === colour)?.id ?? nearest(slot, colour);
  return { ...STARTER, bike: like('bike', p.bike), wheels: like('wheels', p.trim), suit: like('suit', p.kit), helmet: like('helmet', p.helmet) };
}
const random = (): number => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

export function loadWallet(oldPaint: Paint): Wallet {
  let saved: Partial<Saved> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
  } catch {
    // Unreadable: start again.
  }
  return new Wallet(saved && typeof saved === 'object' ? saved : null, oldPaint, (s) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      // Private windows can refuse storage; you keep it until the page closes.
    }
  });
}
