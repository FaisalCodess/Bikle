import { Rng } from '../sim/rng';

/** Raise this whenever a change would alter existing maps. Best times and ghosts are stored per version. */
export const GEN_VERSION = 2;
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'extreme'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const THEMES = ['meadow', 'copper', 'desert', 'frost', 'ember', 'blossom', 'jungle', 'moor'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_NAMES: Record<Theme, string> = { meadow: 'Green coast', copper: 'Copper woods', desert: 'Red desert', frost: 'Frozen isle', ember: 'Lava field', blossom: 'Blossom valley', jungle: 'Palm jungle', moor: 'Violet moor' };
/** The shape of the land. */
export const LAYOUTS = ['rivers', 'peak', 'snake', 'lakes', 'gorge', 'downhill', 'dunes', 'strait'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_NAMES: Record<Layout, string> = { rivers: 'River country', peak: 'The mountain', snake: 'Serpent island', lakes: 'Lakeland', gorge: 'The gorge', downhill: 'Downhill', dunes: 'Rolling hills', strait: 'Two islands' };
/** Every map is ridden at sunset, but no two sunsets are alike. */
export const SKIES = ['gold', 'fire', 'rose', 'dusk'] as const;
export type SkyKind = (typeof SKIES)[number];

export interface MapSpec {
  seed: number;
  difficulty: Difficulty;
  /** Set for daily maps. */
  day?: number;
}

const EPOCH = Date.UTC(2026, 11, 1); // Bikle #1
const DAY = 86400000;
export const today = (now = Date.now()): number => Math.floor((now - EPOCH) / DAY) + 1;
export const dayDate = (day: number): Date => new Date(EPOCH + (day - 1) * DAY);
export const nextMapIn = (now = Date.now()): number => EPOCH + today(now) * DAY - now;

const pick = <T>(list: readonly T[], seed: number, salt: number): T => list[Math.floor(new Rng(seed ^ salt).next() * list.length)];
export const themeOf = (seed: number): Theme => pick(THEMES, seed, 0x7e3e);
export const layoutOf = (seed: number): Layout => pick(LAYOUTS, seed, 0x1a705);
export const skyOf = (seed: number): SkyKind => pick(SKIES, seed, 0x5c1e5);

/** Goes through all of `n` in a new order every `n` days, never the same twice running. */
function rota(day: number, n: number, salt: number): number {
  const order = (block: number): number[] => {
    const rng = new Rng(Math.imul(block + 1, 0x6c8e9cf5) ^ salt);
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const block = Math.floor(day / n);
  const a = order(block);
  if (block > 0 && order(block - 1)[n - 1] === a[0]) [a[0], a[1]] = [a[1], a[0]];
  return a[day % n];
}

const days = new Map<number, MapSpec>();
export function dailySpec(day: number): MapSpec {
  let spec = days.get(day);
  if (!spec) {
    const theme = THEMES[rota(day, THEMES.length, 0x42)];
    const layout = LAYOUTS[rota(day, LAYOUTS.length, 0x69)];
    const rng = new Rng(Math.imul(day, 0x6c8e9cf5) ^ 0x42696b6c);
    let seed = 0;
    do seed = Math.floor(rng.next() * 4294967296);
    while (themeOf(seed) !== theme || layoutOf(seed) !== layout);
    const r = rng.next();
    days.set(day, (spec = { seed, day, difficulty: r < 0.25 ? 'easy' : r < 0.75 ? 'normal' : 'hard' }));
  }
  return { ...spec };
}
export const mapKey = (s: MapSpec): string => `v${GEN_VERSION}.${s.seed}.${s.difficulty}`;

const FIRST: Record<Theme, string[]> = {
  meadow: ['Clover', 'Skylark', 'Harvest', 'Willow', 'Kestrel', 'Lantern'],
  copper: ['Copper', 'Amber', 'Foxtail', 'Chestnut', 'Rusty', 'Bonfire'],
  desert: ['Scorpion', 'Dry', 'Mirage', 'Red', 'Vulture', 'Saffron'],
  frost: ['Frozen', 'Pale', 'Wolf', 'Icicle', 'Silent', 'Northern'],
  ember: ['Cinder', 'Black', 'Furnace', 'Smoke', 'Ashen', 'Molten'],
  blossom: ['Petal', 'Plum', 'Paper', 'Crane', 'Rosy', 'Lotus'],
  jungle: ['Parrot', 'Mango', 'Coral', 'Tiger', 'Tangled', 'Monsoon'],
  moor: ['Heather', 'Raven', 'Thistle', 'Misty', 'Hollow', 'Druid'],
};
const LAST: Record<Layout, string[]> = {
  rivers: ['Fords', 'Crossing', 'Rapids'],
  peak: ['Peak', 'Summit', 'Crown'],
  snake: ['Coil', 'Serpent', 'Spine'],
  lakes: ['Lakes', 'Mirrors', 'Waters'],
  gorge: ['Gorge', 'Canyon', 'Rift'],
  downhill: ['Drop', 'Descent', 'Steps'],
  dunes: ['Rollers', 'Hills', 'Waves'],
  strait: ['Strait', 'Twins', 'Narrows'],
};
/** Every map has a name, made from what it looks like. */
export function mapName(seed: number): string {
  const rng = new Rng(seed ^ 0x3a3e);
  const a = FIRST[themeOf(seed)];
  const b = LAST[layoutOf(seed)];
  return `${a[Math.floor(rng.next() * a.length)]} ${b[Math.floor(rng.next() * b.length)]}`;
}

/** The part of the address after #, so a map can be shared as a link. */
export const mapHash = (s: MapSpec): string => (s.day ? `#day=${s.day}` : `#map=${s.seed}-${s.difficulty}`);
export function parseHash(hash: string): MapSpec | null {
  const day = /^#day=(\d{1,5})$/.exec(hash);
  if (day) return Number(day[1]) >= 1 && Number(day[1]) <= today() ? dailySpec(Number(day[1])) : null;
  const m = /^#map=(\d{1,10})-(\w+)$/.exec(hash);
  if (!m || Number(m[1]) > 4294967295 || !DIFFICULTIES.includes(m[2] as Difficulty)) return null;
  return { seed: Number(m[1]), difficulty: m[2] as Difficulty };
}
