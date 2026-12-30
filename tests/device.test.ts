import { beforeEach, expect, it, vi } from 'vitest';
import { Input } from '../src/input/input';
import { defaultBindings } from '../src/input/bindings';
import type { Settings } from '../src/settings';

type Pad = { id: string; connected: boolean; timestamp: number; axes: number[]; buttons: { value: number }[] };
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
  input = new Input({ bindings: defaultBindings(), lookSpeed: 1, swapSticks: false, invertY: false } as Settings, { addEventListener: () => {} } as unknown as HTMLElement);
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
