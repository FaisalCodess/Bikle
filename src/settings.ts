import { NORMAL_ZOOM, ZOOMS, type CameraMode } from './render/camera';
import type { FrameLimit } from './render/pacer';
import type { Lang } from './lang/lang';
import { ACTIONS, canShare, defaultBindings, type Bindings } from './input/bindings';

export type Quality = 'auto' | 'low' | 'medium' | 'high';
/** 'match' follows the quality setting. */
export type Shadows = 'match' | 'off' | 'low' | 'medium' | 'high';
export type Reach = 'match' | 'near' | 'medium' | 'far' | 'most';
export type Grass = 'match' | 'off' | 'thin' | 'thick';
/** The four main colours of a rider, shown on the leaderboard. They follow what is worn. */
export interface Paint { bike: string; trim: string; kit: string; helmet: string }
export const PAINT: Readonly<Paint> = { bike: '#ffc224', trim: '#ff6a2b', kit: '#1d9a93', helmet: '#fff6e2' };

export interface Settings {
  /** Which version of the game wrote these. */
  made: number;
  /** 'auto' is the one the browser is set to. */
  lang: 'auto' | Lang;
  bindings: Bindings;
  camera: CameraMode;
  /** How far the camera stays behind: a step from 1, right behind you, to 8. */
  zoom: number;
  /** How fast the free camera turns with the mouse, and with the controller's stick. */
  lookSpeed: number;
  padLook: number;
  invertY: boolean;
  swapSticks: boolean;
  /** Front flips on the steering stick: push it forward (and back for a backflip); the other way round; or no flips on it at all. */
  stickFlips: 'push' | 'pull' | 'off';
  vibration: boolean;
  /** How strong the vibration is, 0..1. */
  rumble: number;
  /** How far a stick moves before the game notices, 0..1. */
  deadzone: number;
  /** How much a small push of the steering stick already turns. */
  steering: 'gentle' | 'normal' | 'direct';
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
  buttons: number;
  wind: number;
  /** Keep playing music while another tab is open. */
  background: boolean;

  shadows: Shadows;
  reach: Reach;
  grass: Grass;
  /** Pixels drawn for every pixel of the screen, from side to side. */
  sharpness: 'match' | number;
  frames: FrameLimit;
  showFps: boolean;
  /** Field of view, in degrees. */
  fov: number;
  /** The view widens as you speed up. */
  rush: boolean;
  /** What floats in the air: snow, leaves, sparks. */
  specks: boolean;
  /** Dirt and dust off the wheels. */
  dirt: 'full' | 'less' | 'off';
  /** Size of everything on the screen while you ride. */
  hud: number;
  goalTag: boolean;
  /** Names over ghosts. */
  names: boolean;
  units: 'kmh' | 'mph';
  /** The list of keys at the bottom left. */
  hints: 'start' | 'always' | 'off';
  /** After water or a crash: straight back to the start. */
  quick: boolean;
}

const KEY = 'bikle.settings.v1';

export function defaults(): Settings {
  return { made: 3, lang: 'auto', bindings: defaultBindings(), camera: 'chase', zoom: NORMAL_ZOOM, lookSpeed: 1, padLook: 1, invertY: false, swapSticks: false, stickFlips: 'push', vibration: true, rumble: 1, deadzone: 0.14, steering: 'normal', volume: 0.7, quality: 'auto', shake: true, ghost: true, paint: { ...PAINT }, name: '', motionBlur: true, minimap: true, engine: 0.7, music: 0.7, musicOn: true, effects: 1, buttons: 1, wind: 1, background: false,
    shadows: 'match', reach: 'match', grass: 'match', sharpness: 'match', frames: 'screen', showFps: false, fov: 64, rush: true, specks: true, dirt: 'full', hud: 1, goalTag: true, names: true, units: 'kmh', hints: 'start', quick: false };
}

export function loadSettings(): Settings {
  const d = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const out = { ...d, ...saved, made: d.made, bindings: d.bindings, paint: { ...d.paint, ...saved.paint } };
    for (const a of ACTIONS) {
      const k = saved.bindings?.keys?.[a];
      const p = saved.bindings?.pad?.[a];
      if (Array.isArray(k)) out.bindings.keys[a] = [k[0] ?? '', k[1] ?? ''];
      if (typeof p === 'number') out.bindings.pad[a] = p;
    }
    if (!ZOOMS[out.zoom - 1]) out.zoom = d.zoom;
    if (!['push', 'pull', 'off'].includes(out.stickFlips)) out.stickFlips = d.stickFlips; // had other names, and the wrong way round
    // These used to be one setting each.
    if (saved.padLook === undefined) out.padLook = out.lookSpeed;
    if (saved.buttons === undefined) out.buttons = out.effects;
    const { keys, pad } = saved.bindings ?? {};
    const now = out.bindings.keys;
    if (keys && !keys.backflip) {
      // Flips used to sit on jump and brake. The right mouse button braked then; now it is the front flip.
      now.brake = now.brake.map((k) => (k === 'Mouse2' ? '' : k)) as [string, string];
      now.backflip = [now.jump[0], ''];
    } else if (keys && (saved.made ?? 0) < 3) {
      // Before version 2 nobody could have taken the front flip off its key, so if there is none, it got lost on the way here.
      if (!keys.frontflip || (!saved.made && !keys.frontflip.some(Boolean))) now.frontflip = [now.jump[0], ''];
      // Until version 3 the two flips were the other way round. Whoever never chose their own gets the new ones.
      if (now.frontflip.join() === `${now.jump[0]},` && now.backflip.join() === 'Mouse2,') [now.frontflip, now.backflip] = [now.backflip, now.frontflip];
    }
    // The stick was the other way round for a while, too.
    if ((saved.made ?? 0) < 3 && out.stickFlips === 'pull') out.stickFlips = d.stickFlips;
    if (pad && pad.frontflip === undefined) out.bindings.pad.frontflip = out.bindings.pad.jump;
    // An action that is newer than your settings gives way to what you had already put on its button.
    for (const a of ACTIONS) {
      const others = ACTIONS.filter((b) => b !== a && !canShare(a, b));
      if (keys && !keys[a] && a !== 'backflip') out.bindings.keys[a] = out.bindings.keys[a].map((k) => (others.some((b) => out.bindings.keys[b].includes(k)) ? '' : k)) as [string, string];
      const taken = (n: number): boolean => n >= 0 && others.some((b) => out.bindings.pad[b] === n);
      if (pad && pad[a] === undefined && a !== 'frontflip' && taken(out.bindings.pad[a])) out.bindings.pad[a] = [4, 8, 10].find((n) => !taken(n)) ?? out.bindings.pad[a];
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
