export const ACTIONS = ['forward', 'back', 'left', 'right', 'jump', 'frontflip', 'backflip', 'drift', 'boost', 'brake', 'restart', 'camera', 'recentre', 'nearer', 'farther', 'pause'] as const;
export type Action = (typeof ACTIONS)[number];

export const ACTION_NAMES: Record<Action, string> = {
  forward: 'Throttle',
  back: 'Brake',
  left: 'Steer left',
  right: 'Steer right',
  jump: 'Jump',
  frontflip: 'Front flip (hold in the air)',
  backflip: 'Backflip (hold in the air)',
  drift: 'Drift',
  boost: 'Boost',
  brake: 'Brake (second button)',
  restart: 'Restart',
  camera: 'Chase or free camera',
  recentre: 'Centre camera',
  nearer: 'Camera closer (or mouse wheel)',
  farther: 'Camera farther (or mouse wheel)',
  pause: 'Pause',
};

/** On a controller: no button at all. */
export const NO_BUTTON = -1;
/** Jump works on the ground and flips in the air, so these can share a key. */
export const canShare = (a: Action, b: Action): boolean => (a === 'jump' && (b === 'frontflip' || b === 'backflip')) || (b === 'jump' && (a === 'frontflip' || a === 'backflip'));

/** Two keyboard/mouse slots and one controller button per action. Mouse buttons are 'Mouse0'... */
export interface Bindings {
  keys: Record<Action, [string, string]>;
  pad: Record<Action, number>;
}

/**
 * Nothing sits on Ctrl by default: Ctrl+W closes the tab, and pages cannot stop that.
 */
export function defaultBindings(): Bindings {
  return {
    keys: {
      forward: ['KeyW', 'ArrowUp'],
      back: ['KeyS', 'ArrowDown'],
      left: ['KeyA', 'ArrowLeft'],
      right: ['KeyD', 'ArrowRight'],
      drift: ['ShiftLeft', 'ShiftRight'],
      boost: ['Mouse0', 'KeyE'],
      brake: ['', ''],
      jump: ['Space', ''],
      frontflip: ['Mouse2', ''],
      backflip: ['Space', ''],
      restart: ['KeyR', ''],
      camera: ['KeyV', ''],
      recentre: ['KeyC', 'Mouse1'],
      nearer: ['Equal', 'NumpadAdd'],
      farther: ['Minus', 'NumpadSubtract'],
      pause: ['KeyP', ''],
    },
    pad: { forward: 7, back: 6, left: 14, right: 15, drift: 2, boost: 5, brake: 1, jump: 0, frontflip: 0, backflip: NO_BUTTON, restart: 3, camera: 4, recentre: 11, nearer: 12, farther: 13, pause: 9 },
  };
}

/** Why a key can't be used, or null if it is fine. */
export function refuseKey(code: string): string | null {
  if (/^Control|^Meta|^Alt/.test(code)) return 'Ctrl, Alt and Cmd trigger browser shortcuts such as closing the tab, so they can’t be used.';
  if (/^F\d+$|^Tab$|^Escape$/.test(code)) return 'The browser keeps that key for itself. Pick another.';
  return null;
}
const NAMES: Record<string, string> = {
  Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Equal: '=', Minus: '-', NumpadAdd: 'Num +', NumpadSubtract: 'Num -',
  ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', Space: 'Space', Enter: 'Enter', Backspace: 'Backspace',
};
export function keyName(code: string): string {
  if (!code) return '–';
  return NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ').replace(/^Mouse/, 'Mouse ');
}

export type PadStyle = 'playstation' | 'xbox';
export function padStyle(id: string): PadStyle {
  // A PS4 controller only says "Wireless Controller"; Xbox ones say "Xbox Wireless Controller".
  if (/xbox|045e/i.test(id)) return 'xbox';
  return /054c|playstation|dualsense|dualshock|wireless controller/i.test(id) ? 'playstation' : 'xbox';
}

const shape = (inner: string, colour: string): string =>
  `<svg class="pad-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#241a2a" stroke="#fff3dc" stroke-opacity=".35"/><g fill="none" stroke="${colour}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
const letter = (t: string, colour: string): string =>
  `<svg class="pad-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#241a2a" stroke="#fff3dc" stroke-opacity=".35"/><text x="12" y="16.6" text-anchor="middle" font-size="13" font-weight="800" fill="${colour}" font-family="inherit">${t}</text></svg>`;
const pill = (t: string): string =>
  `<svg class="pad-icon wide" viewBox="0 0 34 24" aria-hidden="true"><rect x="1" y="2" width="32" height="20" rx="7" fill="#241a2a" stroke="#fff3dc" stroke-opacity=".35"/><text x="17" y="${t.length > 4 ? 15 : 16.4}" text-anchor="middle" font-size="${t.length > 4 ? 7.6 : 12}" font-weight="800" fill="#fff3dc" font-family="inherit">${t}</text></svg>`;

const PS = [
  ['Cross', shape('<path d="M8 8l8 8M16 8l-8 8"/>', '#8fb4ff')],
  ['Circle', shape('<circle cx="12" cy="12" r="4.6"/>', '#ff8a80')],
  ['Square', shape('<path d="M7.8 7.8h8.4v8.4H7.8z"/>', '#f2a3d8')],
  ['Triangle', shape('<path d="M12 7l5 8.6H7z"/>', '#7fe0b4')],
];
const XB = [
  ['A', letter('A', '#8fdc6a')],
  ['B', letter('B', '#ff7d6e')],
  ['X', letter('X', '#7db8ff')],
  ['Y', letter('Y', '#ffd25e')],
];
const REST_PS = ['L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'PS', 'Pad'];
const REST_XB = ['LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→', 'Home', 'Share'];

export function padIcon(button: number, style: PadStyle): string {
  if (button < 0) return pill('–');
  if (button < 4) return (style === 'playstation' ? PS : XB)[button][1];
  return pill((style === 'playstation' ? REST_PS : REST_XB)[button - 4] ?? String(button));
}
export function stickIcon(side: 'L' | 'R'): string {
  return shape(`<circle cx="12" cy="12" r="7" stroke-opacity=".45"/><text x="12" y="16.2" text-anchor="middle" font-size="11" font-weight="800" stroke="none" fill="#fff3dc" font-family="inherit">${side}</text>`, '#fff3dc');
}
