import { beforeEach, expect, it, vi } from 'vitest';
import { Input } from '../src/input/input';
import { defaultBindings } from '../src/input/bindings';
import { defaults, type Settings } from '../src/settings';

type Pad = { vibrationActuator?: unknown; id: string; connected: boolean; timestamp: number; axes: number[]; buttons: { value: number }[] };
const makePad = (id = 'Wireless Controller (054c)'): Pad =>
  ({ id, connected: true, timestamp: 1, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ value: 0 })) });

let now = 0;
let pads: Pad[] = [];
let on: Record<string, (e: unknown) => void> = {};
let seen: string[] = [];
let input: Input;

const key = (code: string): void => {
  const e = { code, repeat: false, target: null, preventDefault: () => {} };
  on.keydown(e);
  on.keyup(e);
};
const wait = (ms: number): void => {
  for (const end = now + ms; now < end; ) {
    now += 10;
    input.poll(0.01);
  }
};

beforeEach(() => {
  now = 1000;
  pads = [makePad()];
  on = {};
  seen = [];
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('addEventListener', (n: string, f: (e: unknown) => void) => (on[n] = f));
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  vi.stubGlobal('performance', { now: () => now });
  input = new Input({ ...defaults(), bindings: defaultBindings() } as Settings, { addEventListener: () => {} } as unknown as HTMLElement);
  input.enabled = true;
  on.gamepadconnected({ gamepad: pads[0] });
  wait(2000);
  input.onDevice = () => seen.push(input.device);
});

it('stays on the controller when its jump button also sends a key', () => {
  key('Space'); // before the button shows up
  wait(50);
  pads[0].buttons[0].value = 1;
  wait(100);
  key('Space'); // and while it is down
  wait(300);
  pads[0].buttons[0].value = 0;
  wait(20);
  key('Space'); // and just after
  wait(1000);
  expect(seen).toEqual([]);
});
it('still moves to the keyboard, and back, when you do', () => {
  key('KeyW');
  wait(300);
  expect(input.device).toBe('keyboard');
  pads[0].buttons[0].value = 1;
  wait(20);
  expect(seen).toEqual(['keyboard', 'pad']);
});
it('survives a controller that drops out for a moment, or is listed twice', () => {
  const [first] = pads;
  pads = [];
  on.gamepaddisconnected({ gamepad: first });
  wait(500);
  pads = [first, makePad()];
  on.gamepadconnected({ gamepad: first });
  wait(2000);
  pads = [pads[1]];
  on.gamepaddisconnected({ gamepad: first });
  wait(2000);
  expect(seen).toEqual([]);
  expect(input.padConnected).toBe(true);
});
it('lets go of the buttons of a controller that is gone, then shows the keyboard', () => {
  pads[0].buttons[7].value = 1;
  wait(20);
  const [gone] = pads;
  pads = [];
  on.gamepaddisconnected({ gamepad: gone });
  const out = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 };
  input.tick(out, 0.01, -1);
  expect(out.throttle).toBe(0);
  wait(2000);
  expect(input.device).toBe('keyboard');
});

const shaky = (): Settings => {
  const settings = { ...defaults(), bindings: defaultBindings() } as Settings;
  input = new Input(settings, { addEventListener: () => {} } as unknown as HTMLElement);
  pads[0].vibrationActuator = { playEffect: () => Promise.resolve() };
  on.gamepadconnected({ gamepad: pads[0] });
  wait(100);
  return settings;
};
const drop = (after: number, away: number): void => {
  const [p] = pads;
  wait(after);
  pads = [];
  on.gamepaddisconnected({ gamepad: p });
  wait(away);
  pads = [p];
  on.gamepadconnected({ gamepad: p });
};
it('stops rumbling when that is what disconnects the controller', () => {
  const settings = shaky();
  let told = 0;
  input.onShaky = () => told++;
  input.vibrate(0.5, 0.4, 80);
  drop(100, 900);
  expect([settings.vibration, told]).toEqual([false, 1]);
});
it('keeps rumbling when the controller went away for another reason', () => {
  const settings = shaky();
  drop(100, 900); // no rumble before it
  input.vibrate(0.5, 0.4, 80);
  drop(3000, 900); // long after one
  input.vibrate(0.5, 0.4, 80);
  drop(100, 9000); // the plug was pulled
  expect(settings.vibration).toBe(true);
});
it('gives L1, R1 and Square a meaning in menus, and only there', () => {
  const moves: string[] = [];
  input.onMenu = (m) => moves.push(m);
  const tap = (b: number): void => {
    pads[0].buttons[b].value = 1;
    wait(50);
    pads[0].buttons[b].value = 0;
    wait(50);
  };
  tap(5);
  input.enabled = false;
  tap(4);
  tap(5);
  tap(2);
  expect(moves).toEqual(['tabLeft', 'tabRight', 'square']);
});
it('turns the bike with the right stick in menus, swapped or not, and only there', () => {
  pads[0].axes[2] = 1;
  wait(20);
  expect(input.turn).toBe(0); // riding: it looks around
  input.enabled = false;
  wait(20);
  expect(input.turn).toBe(1);
  pads[0].axes[2] = -0.5;
  wait(20);
  expect(input.turn).toBeLessThan(0);
  pads[0].axes = [1, 0, 0.1, 0]; // the other stick, and a worn one that rests off centre
  wait(20);
  expect(input.turn).toBeCloseTo(0);
  pads[0].axes[2] = 1;
  wait(20);
  on.gamepaddisconnected({ gamepad: pads.pop() });
  expect(input.turn).toBe(0);
});
it('goes on through a menu while a direction is held, and stops when it is let go', () => {
  const moves: string[] = [];
  input.enabled = false;
  input.onMenu = (m, again) => moves.push(again ? `${m}+` : m);
  // The left stick: one step at once, a short wait, then step after step.
  pads[0].axes[1] = 1;
  wait(300);
  expect(moves).toEqual(['down']);
  wait(600);
  expect(moves.length).toBeGreaterThan(4);
  expect(new Set(moves.slice(1))).toEqual(new Set(['down+']));
  // Straight to the other side
  moves.length = 0;
  pads[0].axes[1] = -1;
  wait(20);
  expect(moves).toEqual(['up']);
  pads[0].axes[1] = 0;
  wait(1000);
  expect(moves).toEqual(['up']);
  // The D-pad does the same, other buttons count once.
  moves.length = 0;
  pads[0].buttons[15].value = 1;
  wait(700);
  expect(moves.slice(0, 2)).toEqual(['right', 'right+']);
  pads[0].buttons[15].value = 0;
  wait(20);
  moves.length = 0;
  pads[0].buttons[0].value = 1;
  wait(1000);
  expect(moves).toEqual(['ok']);
});
it('takes a stick still pushed from riding for no choice in the menu that opens', () => {
  const moves: string[] = [];
  input.onMenu = (m) => moves.push(m);
  pads[0].axes[1] = 1;
  wait(200);
  input.enabled = false;
  wait(1000);
  expect(moves).toEqual([]);
  pads[0].axes[1] = 0;
  wait(50);
  pads[0].axes[1] = 1;
  wait(50);
  expect(moves).toEqual(['down']);
});
