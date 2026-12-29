/** The sounds of the menu: a workshop, not a computer. Each is a recipe, sample by sample. */
export type UiName = 'tap' | 'hover' | 'tab' | 'open' | 'back' | 'on' | 'off' | 'tick' | 'dice' | 'lock' | 'coins' | 'rev' | 'start' | 'done';
type Recipe = { secs: number; loud: number; at: (rate: number) => (t: number, noise: () => number) => number };

const TAU = Math.PI * 2;
/** A struck piece of metal or wood: a tone that dies away, with a tick at the front. */
const hit = (t: number, at: number, f: number, k: number): number => (t < at ? 0 : Math.sin(TAU * f * (t - at)) * Math.exp(-k * (t - at)) * Math.min(1, (t - at) * 4000));
/** Noise that is over at once. */
const snap = (t: number, at: number, k: number, noise: () => number): number => (t < at ? 0 : noise() * Math.exp(-k * (t - at)));

/** A single-cylinder engine blipped once: the revs shoot up and fall back. */
const blip = (rate: number, up: number, top: number, long: number) => {
  let phase = 0;
  let last = 0;
  return (t: number, noise: () => number): number => {
    const rise = 1 - Math.exp(-t / up);
    const fall = Math.exp(-Math.max(0, t - long * 0.38) * 5);
    phase += (26 + top * rise * fall) / rate;
    const u = phase % 1; // where in this power stroke
    const thump = Math.exp(-u * 5) * (Math.sin(TAU * u * 1.6) + 0.55 * Math.sin(TAU * u * 3.3 + 0.7)) + noise() * Math.exp(-u * 7) * 0.9;
    last += (thump - last) * (0.1 + 0.2 * rise * fall);
    return last * Math.min(1, t * 60) * Math.min(1, (long - t) * 7) * (0.5 + 0.7 * rise * fall);
  };
};

export const UI: Record<UiName, Recipe> = {
  // A socket dropping onto a nut
  tap: { secs: 0.12, loud: 0.5, at: () => (t, n) => hit(t, 0, 1180, 70) * 0.35 + hit(t, 0, 420, 60) * 0.6 + snap(t, 0, 220, n) },
  hover: { secs: 0.04, loud: 0.1, at: () => (t, n) => hit(t, 0, 2300, 190) * 0.5 + snap(t, 0, 420, n) * 0.6 },
  // Three clicks of a ratchet
  tab: { secs: 0.2, loud: 0.42, at: () => (t, n) => [0, 0.042, 0.084].reduce((s, at, i) => s + hit(t, at, 1500 + i * 210, 95) * 0.4 + snap(t, at, 260, n) * 1.1, 0) },
  // A garage door on its way up, and down
  open: { secs: 0.28, loud: 0.42, at: () => (t, n) => n() * Math.sin((Math.PI * Math.min(t, 0.2)) / 0.2) * 0.7 + hit(t, 0.15, 520, 38) * 0.55 + hit(t, 0.19, 780, 34) * 0.45 },
  back: { secs: 0.24, loud: 0.42, at: () => (t, n) => snap(t, 0, 28, n) * 0.6 + hit(t, 0, 640, 40) * 0.45 + hit(t, 0.06, 400, 34) * 0.6 },
  on: { secs: 0.18, loud: 0.42, at: () => (t, n) => snap(t, 0, 260, n) + hit(t, 0, 620, 60) * 0.5 + hit(t, 0.05, 930, 34) * 0.5 },
  off: { secs: 0.18, loud: 0.42, at: () => (t, n) => snap(t, 0, 260, n) + hit(t, 0, 620, 60) * 0.5 + hit(t, 0.05, 415, 34) * 0.5 },
  tick: { secs: 0.03, loud: 0.22, at: () => (t, n) => hit(t, 0, 1750, 230) * 0.6 + snap(t, 0, 400, n) * 0.8 },
  // Dice in a tin
  dice: { secs: 0.46, loud: 0.42, at: () => (t, n) => [0, 0.05, 0.085, 0.15, 0.19, 0.27, 0.36].reduce((s, at, i) => s + (hit(t, at, [900, 1320, 1050, 1480, 980, 1210, 760][i], 75) * 0.45 + snap(t, at, 210, n)) * (1 - i * 0.07), 0) },
  // A padlock that stays shut
  lock: { secs: 0.24, loud: 0.45, at: () => (t, n) => hit(t, 0, 210, 34) * 0.8 + hit(t, 0.075, 185, 30) * 0.8 + (snap(t, 0, 160, n) + snap(t, 0.075, 160, n)) * 0.9 },
  // Nuts poured into a jar
  coins: { secs: 1, loud: 0.34, at: () => (t, n) => Array.from({ length: 9 }, (_, i) => i).reduce((s, i) => { const at = i * 0.055; return s + (hit(t, at, 1900 + ((i * 7) % 5) * 260, 19) * 0.3 + hit(t, at, 3100 + ((i * 3) % 4) * 330, 27) * 0.16 + snap(t, at, 300, n) * 0.4) * (0.6 + i * 0.06); }, 0) },
  rev: { secs: 0.95, loud: 0.62, at: (rate) => blip(rate, 0.12, 105, 0.95) },
  // The start gate drops, and the engine answers
  start: { secs: 1.1, loud: 0.62, at: (rate) => { const engine = blip(rate, 0.16, 125, 1.1); return (t, n) => engine(t, n) * 0.95 + (hit(t, 0, 330, 15) + hit(t, 0.004, 497, 18) + hit(t, 0.05, 262, 14)) * 0.22 + snap(t, 0, 60, n) * 0.8; } },
  // A quest chalked off
  done: { secs: 0.9, loud: 0.4, at: () => (t) => [659, 831, 988, 1319].reduce((s, f, i) => s + hit(t, i * 0.075, f, 7) * 0.35, 0) },
};
