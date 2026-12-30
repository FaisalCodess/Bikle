import type { CameraMode } from './render/camera';
import { ACTIONS, defaultBindings, type Bindings } from './input/bindings';

export type Quality = 'auto' | 'low' | 'medium' | 'high';
/** The four main colours of a rider, shown on the leaderboard. They follow what is worn. */
export interface Paint { bike: string; trim: string; kit: string; helmet: string }
export const PAINT: Readonly<Paint> = { bike: '#ffc224', trim: '#ff6a2b', kit: '#1d9a93', helmet: '#fff6e2' };

export interface Settings {
  bindings: Bindings;
  camera: CameraMode;
  lookSpeed: number;
  invertY: boolean;
  swapSticks: boolean;
  vibration: boolean;
  volume: number;
  quality: Quality;
  shake: boolean;
  /** Ride against your best run. */
  ghost: boolean;
  paint: Paint;
  /** Your name on the leaderboard. Empty until you pick one. */
  name: string;
  motionBlur: boolean;
  minimap: boolean;
  /** How loud the engine is next to everything else. */
  engine: number;
  /** How loud the music is, and whether it plays at all. */
  music: number;
  musicOn: boolean;
  /** Everything that isn't the engine or the music: landings, crashes, buttons. */
  effects: number;
}

const KEY = 'bikle.settings.v1';

export function defaults(): Settings {
  return { bindings: defaultBindings(), camera: 'chase', lookSpeed: 1, invertY: false, swapSticks: false, vibration: true, volume: 0.7, quality: 'auto', shake: true, ghost: true, paint: { ...PAINT }, name: '', motionBlur: true, minimap: true, engine: 0.7, music: 0.7, musicOn: true, effects: 1 };
}

export function loadSettings(): Settings {
  const d = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const out = { ...d, ...saved, bindings: d.bindings, paint: { ...d.paint, ...saved.paint } };
    for (const a of ACTIONS) {
      const k = saved.bindings?.keys?.[a];
      const p = saved.bindings?.pad?.[a];
      if (Array.isArray(k)) out.bindings.keys[a] = [k[0] ?? '', k[1] ?? ''];
      if (typeof p === 'number') out.bindings.pad[a] = p;
    }
    // An action that is newer than your settings gives way to what you had already put on its button.
    const { keys, pad } = saved.bindings ?? {};
    for (const a of ACTIONS) {
      const others = ACTIONS.filter((b) => b !== a);
      if (keys && !keys[a]) out.bindings.keys[a] = out.bindings.keys[a].map((k) => (others.some((b) => out.bindings.keys[b].includes(k)) ? '' : k)) as [string, string];
      const taken = (n: number): boolean => others.some((b) => out.bindings.pad[b] === n);
      if (pad && pad[a] === undefined && taken(out.bindings.pad[a])) out.bindings.pad[a] = [4, 8, 10, 12, 13].find((n) => !taken(n)) ?? out.bindings.pad[a];
    }
    return out;
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private windows can refuse storage; the game still works, it just won't remember.
  }
}
