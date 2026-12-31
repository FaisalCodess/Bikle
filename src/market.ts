import { ITEMS, RARITIES, type Item, type Rarity } from './items';
import { Rng } from './sim/rng';

/** The item shop: eight things a day, the same for everybody, for Bikles. */
export const PRICE: Record<Rarity, number> = { common: 80, rare: 220, epic: 600, legendary: 1800, mythic: 5000 };
const EACH: Record<Rarity, number> = { mythic: 1, legendary: 2, epic: 2, rare: 2, common: 1 };

/** Everything of one rarity in a fixed, well shuffled order, so each item comes round again and none stays away. */
const queue = Object.fromEntries(RARITIES.map((r, k) => {
  const all = ITEMS.filter((i) => i.rarity === r && !i.free);
  const rng = new Rng(4711 + k);
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return [r, all];
})) as Record<Rarity, Item[]>;

/** What is in the shop on this day, best first. */
export function wares(day: number): Item[] {
  return [...RARITIES].reverse().flatMap((r) => Array.from({ length: EACH[r] }, (_, i) => queue[r][(day * EACH[r] + i) % queue[r].length]));
}
