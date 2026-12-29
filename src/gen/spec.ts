import { Rng } from '../sim/rng';

/** Raise this whenever a change would alter existing maps. Best times and ghosts are stored per version. */
export const GEN_VERSION = 5;
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'extreme'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const THEMES = ['meadow', 'copper', 'desert', 'frost', 'ember', 'blossom', 'jungle', 'moor'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_NAMES: Record<Theme, string> = { meadow: 'Green coast', copper: 'Copper woods', desert: 'Red desert', frost: 'Frozen isle', ember: 'Lava field', blossom: 'Blossom valley', jungle: 'Palm jungle', moor: 'Violet moor' };
/** The shape of the land. */
export const LAYOUTS = ['rivers', 'peak', 'snake', 'lakes', 'gorge', 'downhill', 'dunes', 'strait', 'volcano', 'atoll', 'terraces', 'spires', 'archipelago', 'ridge', 'islets', 'pillars'] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_NAMES: Record<Layout, string> = { rivers: 'River country', peak: 'The mountain', snake: 'Serpent island', lakes: 'Lakeland', gorge: 'The gorge', downhill: 'Downhill', dunes: 'Rolling hills', strait: 'Two islands', volcano: 'The volcano', atoll: 'Coral atoll', terraces: 'Giant steps', spires: 'Stone forest', archipelago: 'Archipelago', ridge: 'The great wall', islets: 'No road: islets', pillars: 'No road: pillars' };
/** No road at all: every step is a jump, and which islands to use is up to you. */
export const roadless = (l: Layout): boolean => l === 'islets' || l === 'pillars';
/** What the robot's time on a map is called. */
export const wayName = (s: MapSpec): string => (roadless(layoutOf(s.seed)) ? 'Long way' : 'By road');
/** The shape of the road. No two within five days are the same. */
export const ROUTES = ['weave', 'sweep', 'wander', 'loop', 'horseshoe', 'spiral', 'unwind', 'switchback'] as const;
export type Route = (typeof ROUTES)[number];
const ACROSS: Route[] = ['weave', 'sweep', 'wander'];
const ROUND: Route[] = ['loop', 'horseshoe'];
const WINDING: Route[] = ['spiral', 'unwind', 'switchback'];
/** Some roads don't suit some land: nobody can ride to the middle of a crater. */
const CLIMB: Partial<Record<Layout, Route[]>> = { volcano: ['switchback'], strait: ['switchback'], archipelago: ['switchback'], rivers: ['switchback'], gorge: ['switchback'], downhill: ['switchback'] };
/** Where the ride begins, and where it ends. */
export const STARTS = ['gate', 'stairs', 'cave', 'skijump', 'pier', 'ship', 'barn', 'castle', 'cliff', 'balloon'] as const;
export type StartKind = (typeof STARTS)[number];
export const GOALS = ['gate', 'sky', 'balloon', 'volcano', 'isle', 'ship', 'temple', 'castle', 'pier', 'rig', 'cave'] as const;
export type GoalKind = (typeof GOALS)[number];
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
const HOUR = 3600000;
/** The last Sunday of a month (from 0) at 01:00 UTC, when Europe changes its clocks. */
const lastSunday = (year: number, month: number): number => {
  const end = Date.UTC(year, month + 1, 0, 1);
  return end - new Date(end).getUTCDay() * DAY;
};
const summer = (t: number): boolean => {
  const year = new Date(t).getUTCFullYear();
  return t >= lastSunday(year, 2) && t < lastSunday(year, 9);
};
/**
 * A new map comes at 23:00 Central European time, everywhere in the world at the same moment: 22:00 UTC in winter,
 * 21:00 UTC in summer. Nobody gets it early, so nobody can practise before the others.
 */
export const today = (now = Date.now()): number => Math.floor((now + (summer(now) ? 3 : 2) * HOUR - EPOCH) / DAY) + 1;
export const dayDate = (day: number): Date => new Date(EPOCH + (day - 1) * DAY);
export const nextMapIn = (now = Date.now()): number => {
  const next = EPOCH + today(now) * DAY;
  return next - (summer(next - 3 * HOUR) ? 3 : 2) * HOUR - now;
};

const pick = <T>(list: readonly T[], seed: number, salt: number): T => list[Math.floor(new Rng(seed ^ salt).next() * list.length)];
export const themeOf = (seed: number): Theme => pick(THEMES, seed, 0x7e3e);
export const layoutOf = (seed: number): Layout => pick(LAYOUTS, seed, 0x1a705);
const familyOf = (seed: number): number => Math.floor(new Rng(seed ^ 0x2f0ad).next() * 3);
export function routeOf(seed: number): Route {
  const family = familyOf(seed);
  return pick(family === 0 ? ACROSS : family === 1 ? ROUND : (CLIMB[layoutOf(seed)] ?? WINDING), seed, 0x90ad5);
}
export const skyOf = (seed: number): SkyKind => pick(SKIES, seed, 0x5c1e5);

/** All of them, in this seed's own order: the first that fits the land is built. */
function shuffled<T>(list: readonly T[], seed: number, salt: number): T[] {
  const rng = new Rng(seed ^ salt);
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const startsOf = (seed: number): StartKind[] => shuffled(STARTS, seed, 0x57a27);
export const goalsOf = (seed: number): GoalKind[] => shuffled(GOALS, seed, 0x60a15);

const days: MapSpec[] = [];
/** What each day so far looked like, for the rule below. */
const past: string[][] = [];
const TRAITS: [(seed: number) => string, number][] = [[layoutOf, 9], [themeOf, 5], [routeOf, 4], [(s) => goalsOf(s)[0], 5], [(s) => startsOf(s)[0], 4], [skyOf, 1]];
/** Days follow from the ones before them, so that nothing comes back while you still remember it. */
export function dailySpec(day: number): MapSpec {
  while (days.length < day) {
    const next = days.length + 1;
    const rng = new Rng(Math.imul(next, 0x6c8e9cf5) ^ 0x42696b6c);
    const recent = TRAITS.map(([, last], t) => new Set(past.slice(-last).map((d) => d[t])));
    let seed = 0;
    do seed = Math.floor(rng.next() * 4294967296);
    while (TRAITS.some(([of], t) => recent[t].has(of(seed))));
    past.push(TRAITS.map(([of]) => of(seed)));
    const r = rng.next();
    days.push({ seed, day: next, difficulty: r < 0.25 ? 'easy' : r < 0.75 ? 'normal' : 'hard' });
  }
  return { ...days[day - 1] };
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
  volcano: ['Crater', 'Cauldron', 'Caldera'],
  atoll: ['Atoll', 'Lagoon', 'Reef'],
  terraces: ['Terraces', 'Shelves', 'Stairs'],
  spires: ['Spires', 'Needles', 'Pillars'],
  archipelago: ['Isles', 'Scatter', 'Keys'],
  ridge: ['Wall', 'Ridge', 'Backbone'],
  islets: ['Crumbs', 'Skerries', 'Hops'],
  pillars: ['Stilts', 'Chimneys', 'Giants'],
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
