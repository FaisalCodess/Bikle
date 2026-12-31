import { today } from './gen/spec';

/** What can happen on a ride that a quest may ask for. */
export type Deed = 'finish' | 'random' | 'today' | 'flip' | 'front' | 'double' | 'smash' | 'speed' | 'metres' | 'drift' | 'air' | 'road' | 'best';
/** Every quest pays the same. */
const PAY = 20;
export interface Quest { deed: Deed; text: string; goal: number; pay: number; /** Added after the numbers. */ unit?: string }

/** One of each list a day: a warm-up, a bit of work, and a real challenge. */
export const QUESTS: readonly (readonly Quest[])[] = [
  [
    { deed: 'random', text: 'Reach the goal on a random map', goal: 1, pay: PAY },
    { deed: 'flip', text: 'Land 5 flips', goal: 5, pay: PAY },
    { deed: 'finish', text: 'Reach any goal twice', goal: 2, pay: PAY },
    { deed: 'smash', text: 'Smash through 5 things', goal: 5, pay: PAY },
  ],
  [
    { deed: 'metres', text: 'Ride 6 kilometres', goal: 6000, pay: PAY, unit: 'm' },
    { deed: 'speed', text: 'Go 165 km/h', goal: 165, pay: PAY, unit: 'km/h' },
    { deed: 'front', text: 'Land 3 front flips', goal: 3, pay: PAY },
    { deed: 'drift', text: 'Drift for 12 seconds', goal: 12, pay: PAY, unit: 's' },
    { deed: 'air', text: 'Spend 30 seconds in the air', goal: 30, pay: PAY, unit: 's' },
  ],
  [
    { deed: 'double', text: 'Land a double flip', goal: 1, pay: PAY },
    { deed: 'road', text: 'Finish faster than the road time', goal: 1, pay: PAY },
    { deed: 'best', text: 'Beat your own best time', goal: 1, pay: PAY },
    { deed: 'today', text: 'Finish today’s map 3 times', goal: 3, pay: PAY },
  ],
];
/** The same three for everyone, and never the same one two days running. */
export const questsOf = (day: number): Quest[] => QUESTS.map((l) => l[day % l.length]);

export interface Saved { day: number; done: number[]; got: boolean[] }
const KEY = 'bikle.quests.v1';

/** Today's three quests and how far you are. Kept in this browser. */
export class Quests {
  list: Quest[] = [];
  done: number[] = [];
  got: boolean[] = [];
  private day = 0;
  private dirty = false;

  constructor(saved: Partial<Saved> | null, private readonly pay: (n: number, day: number, which: number[]) => void, private readonly store: (s: Saved) => void = () => {}, private readonly now: () => number = today) {
    const day = saved?.day;
    if (typeof day === 'number' && Number.isInteger(day) && day > 0) {
      this.set(day);
      this.done = this.list.map((q, i) => Math.min(q.goal, Math.max(0, Number(saved?.done?.[i]) || 0)));
      this.got = this.list.map((_, i) => saved?.got?.[i] === true);
    }
    this.turn();
  }

  private set(day: number): void {
    this.day = day;
    this.list = questsOf(day);
    this.done = this.list.map(() => 0);
    this.got = this.list.map(() => false);
  }

  /** New day, new quests. What was finished but not collected is paid out. True if that happened. */
  turn(): boolean {
    const day = this.now();
    if (day === this.day) return false;
    const [was, which] = [this.day, this.list.map((_, i) => i).filter((i) => this.ready(i))];
    const owed = which.reduce((s, i) => s + this.list[i].pay, 0);
    this.set(day);
    this.dirty = true;
    this.flush();
    if (owed) this.pay(owed, was, which);
    return true;
  }

  /** Finished, and the reward still waiting. */
  ready(i: number): boolean {
    return this.done[i] >= this.list[i].goal && !this.got[i];
  }
  get waiting(): number {
    return this.list.filter((_, i) => this.ready(i)).length;
  }
  get finished(): number {
    return this.list.filter((q, i) => this.done[i] >= q.goal).length;
  }

  /** Something happened. Returns the quests that finished because of it. */
  add(deed: Deed, n = 1): Quest[] {
    const out: Quest[] = [];
    this.list.forEach((q, i) => {
      if (q.deed !== deed || this.done[i] >= q.goal || !(n > 0)) return;
      // Top speed is a record; everything else adds up.
      const v = Math.min(q.goal, deed === 'speed' ? Math.max(this.done[i], n) : this.done[i] + n);
      if (v === this.done[i]) return;
      this.done[i] = v;
      this.dirty = true;
      if (v >= q.goal) out.push(q);
    });
    if (out.length) this.flush();
    return out;
  }

  /** Hands over the reward. Saved first, so it can't be had twice. */
  collect(i: number): number {
    if (!this.list[i] || !this.ready(i)) return 0;
    this.got[i] = true;
    this.dirty = true;
    this.flush();
    this.pay(this.list[i].pay, this.day, [i]);
    return this.list[i].pay;
  }

  /** These have been paid already, perhaps on another computer. */
  paid(day: number, which: number[]): void {
    if (day !== this.day) return;
    for (const i of which) {
      if (!this.list[i] || this.got[i]) continue;
      this.got[i] = true;
      this.done[i] = this.list[i].goal;
      this.dirty = true;
    }
    this.flush();
  }

  /** Write it down. Riding changes the numbers all the time, so that waits for a quiet moment. */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.store({ day: this.day, done: this.done, got: this.got });
  }
}

export function loadQuests(pay: (n: number, day: number, which: number[]) => void): Quests {
  let saved: Partial<Saved> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
  } catch {
    // Unreadable: start the day again.
  }
  return new Quests(saved && typeof saved === 'object' ? saved : null, pay, (s) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      // Private windows can refuse storage; they count until the page closes.
    }
  });
}
