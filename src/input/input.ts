import type { SimInput } from '../sim/input';
import { clamp } from '../sim/dmath';
import type { Settings } from '../settings';
import { FlipStick } from './flipStick';
import { ACTIONS, type Action, padStyle, type PadStyle } from './bindings';

export type MenuMove = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'tabLeft' | 'tabRight' | 'square' | 'slower' | 'faster';
const MENU_BUTTONS: [number, MenuMove][] = [[0, 'ok'], [1, 'back'], [2, 'square'], [4, 'tabLeft'], [5, 'tabRight'], [6, 'slower'], [7, 'faster'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];

// Held down, a direction goes on by itself. Milliseconds.
const HOLD_FIRST = 380; // before it begins to
const HOLD_NEXT = 110; // from one step to the next

/** A stick pushed while the settings wait for a control: 0 is the left one, 1 the right. */
export interface Push { stick: number; way: 'forward' | 'back' | 'side' }

export type Device = 'keyboard' | 'pad' | 'touch';

// Some setups send a key along with a controller button, and a controller can drop out for a moment.
// Neither means you moved to the keyboard, so the game waits a little before it believes so. Milliseconds.
const PAD_QUIET = 400; // no controller use for this long before a key press counts as moving to the keyboard
const KEY_WAIT = 150; // time for the controller button to show up after its key
const PAD_GONE = 1500; // how long a lost controller may take to come back
// With a worn cable or a weak USB port, the rumble motors can knock the controller off for a second.
const RUMBLE_DROP = 1000; // lost this soon after a rumble...
const RUMBLE_BACK = 4000; // ...and back this soon: the rumble did it, nobody pulled the plug

/** Collects keyboard, mouse, controller and touch into one SimInput per tick. */
export class Input {
  device: Device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard';
  style: PadStyle = 'xbox';
  padConnected = false;
  /** Camera movement since the last frame, in radians. */
  lookX = 0;
  lookY = 0;
  /** How far the right stick is pushed sideways while a menu is open, -1 to 1. */
  turn = 0;
  /** Both sticks as the controller reports them, for the settings to show. */
  readonly sticks = [0, 0, 0, 0];
  onAction: (a: Action) => void = () => {};
  onDevice: () => void = () => {};
  /** Rumbling made the controller drop out, so vibration has just been turned off. */
  onShaky: () => void = () => {};
  /** Controller buttons while a menu is open. `again` if it only comes from holding a direction. */
  onMenu: (move: MenuMove, again?: boolean) => void = () => {};
  /** When set, the next key, button or push of a stick goes here instead of the game. */
  capture: ((code: string | null, button: number, push?: Push) => void) | null = null;
  enabled = false;
  /** Written by the touch controls. */
  readonly touch = { x: 0, y: 0, active: false, brake: false, jump: false, boost: false, drift: false, front: false, back: false };

  private readonly down = new Set<string>();
  private readonly held = Object.fromEntries(ACTIONS.map((a) => [a, false])) as Record<Action, boolean>;
  private readonly padHeld = Object.fromEntries(ACTIONS.map((a) => [a, false])) as Record<Action, boolean>;
  private readonly padAny = new Array<boolean>(20).fill(false);
  /** Buttons that were down when play began do nothing until let go. */
  private readonly padMuted = new Array<boolean>(20).fill(false);
  private menuStick = 0;
  /** The direction being held in a menu, the button it is on (-1: the stick), and when it counts again. */
  private hold: { move: MenuMove; button: number; at: number } | null = null;
  /** Which sticks are pushed away from the middle, so that holding one counts once. */
  private readonly pushed = [false, false];
  private jumpTap = false;
  private steerKey = 0;
  private stickX = 0;
  private stickY = 0;
  private readonly flips = new FlipStick();
  /** Flip buttons held since the jump they made, or since before the bike left the ground. */
  private readonly spent = { frontflip: false, backflip: false };
  private readonly early = { frontflip: false, backflip: false };
  private triggerBrake = 0;
  private triggerGas = 0;
  private pad: Gamepad | null = null;
  private padUsed = -Infinity;
  /** When a key was pressed that may mean the keyboard is in use now, or -1. */
  private keyAt = -1;
  /** When the last controller went away, or -1. */
  private lostAt = -1;
  private rumbled = -Infinity;
  /** When a rumble seems to have knocked the controller off, or -1. */
  private knocked = -1;
  private readonly rumble = { duration: 0, strongMagnitude: 0, weakMagnitude: 0, startDelay: 0 };

  constructor(private readonly settings: Settings, surface: HTMLElement) {
    addEventListener('keydown', (e) => this.key(e, true));
    addEventListener('keyup', (e) => this.key(e, false));
    surface.addEventListener('pointerdown', (e) => this.mouse(e, true));
    addEventListener('pointerup', (e) => this.mouse(e, false));
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || document.pointerLockElement !== surface) return;
      const k = 0.0024 * settings.lookSpeed;
      this.lookX -= e.movementX * k;
      this.lookY += e.movementY * k * (settings.invertY ? -1 : 1);
    });
    addEventListener('contextmenu', (e) => {
      if (e.target === surface) e.preventDefault();
    });
    addEventListener('blur', () => this.release());
    addEventListener('gamepadconnected', (e) => this.setPad(e.gamepad));
    addEventListener('gamepaddisconnected', () => {
      if (performance.now() - this.rumbled < RUMBLE_DROP) this.knocked = performance.now();
      // One controller can be listed twice, over its cable and Bluetooth. Losing one leaves the other.
      const left = navigator.getGamepads().find((p) => p?.connected);
      if (left) return this.setStyle(left);
      this.padConnected = false;
      this.dropPad();
      this.lostAt = performance.now();
    });
  }

  private setPad(p: Gamepad): void {
    this.padConnected = true;
    this.lostAt = this.keyAt = -1;
    this.padUsed = performance.now();
    this.setStyle(p);
    this.setDevice('pad');
    if (this.knocked >= 0 && this.padUsed - this.knocked < RUMBLE_BACK && this.settings.vibration) {
      this.settings.vibration = false;
      this.onShaky();
    }
    this.knocked = -1;
  }

  private setStyle(p: Gamepad): void {
    const style = padStyle(p.id);
    if (style === this.style) return;
    this.style = style;
    if (this.device === 'pad') this.onDevice();
  }

  /** Let go of everything the controller was holding. */
  private dropPad(): void {
    this.pad = null;
    for (const a of ACTIONS) this.padHeld[a] = false;
    this.padAny.fill(false);
    this.padMuted.fill(false);
    this.stickX = this.stickY = this.triggerBrake = this.triggerGas = 0;
    this.sticks.fill(0);
    this.menuStick = this.turn = 0;
    this.hold = null;
  }

  private usePad(now: number): void {
    this.padUsed = now;
    this.setDevice('pad');
  }

  private useKeys(): void {
    if (this.device === 'pad' && this.padConnected) this.keyAt = performance.now();
    else this.setDevice('keyboard');
  }

  /** Move to the keyboard once it is clear the controller isn't in use. */
  private settle(now: number): void {
    if (this.lostAt >= 0 && now - this.lostAt > PAD_GONE) {
      this.lostAt = -1;
      if (this.device === 'pad') this.setDevice('keyboard');
    }
    if (this.keyAt < 0 || now - this.keyAt < KEY_WAIT) return;
    if (this.keyAt - this.padUsed > PAD_QUIET) this.setDevice('keyboard');
    this.keyAt = -1;
  }

  setDevice(d: Device): void {
    if (this.device === d) return;
    this.device = d;
    this.onDevice();
  }

  release(): void {
    this.down.clear();
    for (const a of ACTIONS) this.held[a] = this.padHeld[a] = false;
    for (let i = 0; i < 20; i++) this.padMuted[i] = this.padAny[i];
    this.jumpTap = false;
    this.stickX = this.stickY = this.triggerBrake = this.triggerGas = 0;
    this.flips.reset();
    this.touch.active = this.touch.brake = this.touch.jump = this.touch.boost = this.touch.drift = this.touch.front = this.touch.back = false;
    this.touch.x = this.touch.y = 0;
  }

  private key(e: KeyboardEvent, isDown: boolean): void {
    if (this.capture && isDown) {
      e.preventDefault();
      e.stopImmediatePropagation(); // so remapping to T doesn't also open the tuning panel
      this.capture(e.code, -1);
      return;
    }
    if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox' && !this.enabled) return;
    if (this.apply(e.code, isDown, e.repeat) && this.enabled && !e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
  }

  private mouse(e: PointerEvent, isDown: boolean): void {
    if (e.pointerType !== 'mouse') return;
    if (this.capture && isDown) {
      this.capture('Mouse' + e.button, -1);
      return;
    }
    if (e.button === 1) e.preventDefault();
    this.apply('Mouse' + e.button, isDown, false);
  }

  /** Bound from the settings screen, where clicks land on the page rather than the canvas. */
  private apply(code: string, isDown: boolean, repeat: boolean): boolean {
    if (isDown) this.down.add(code);
    else this.down.delete(code);
    let used = false;
    for (const a of ACTIONS) {
      const slots = this.settings.bindings.keys[a];
      if (slots[0] !== code && slots[1] !== code) continue;
      used = true;
      if (repeat) continue;
      this.held[a] = this.down.has(slots[0]) || this.down.has(slots[1]);
      if (isDown) this.press(a);
    }
    if (used && isDown && !repeat) this.useKeys();
    return used;
  }

  press(a: Action): void {
    if (!this.enabled) {
      if (a === 'pause' || a === 'restart') this.onAction(a);
      return;
    }
    if (a === 'jump') this.jumpTap = true;
    else if (a === 'restart' || a === 'pause' || a === 'camera' || a === 'recentre' || a === 'nearer' || a === 'farther') this.onAction(a);
  }

  /** Read the controller. Call once per frame. */
  poll(dt: number): void {
    const time = performance.now();
    if (this.padConnected) this.readPad(dt, time);
    this.settle(time);
  }

  private readPad(dt: number, time: number): void {
    const pads = navigator.getGamepads();
    let p: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) if (pads[i]?.connected && (!p || pads[i]!.timestamp > p.timestamp)) p = pads[i];
    this.pad = p;
    if (!p) return;

    let used = false;
    for (let i = 0; i < p.buttons.length && i < 20; i++) {
      const v = p.buttons[i].value;
      const now = this.padAny[i] ? v > 0.18 : v > 0.35; // two thresholds so a trigger can be tapped fast
      const fresh = now && !this.padAny[i];
      this.padAny[i] = now;
      used ||= now;
      if (!now) this.padMuted[i] = false;
      if (fresh) {
        if (this.capture) this.capture(null, i);
        else if (!this.enabled) for (const [b, move] of MENU_BUTTONS) if (b === i) this.menuPress(move, i, time);
        this.usePad(time);
      }
    }
    for (const a of ACTIONS) {
      const b = this.settings.bindings.pad[a];
      const now = (this.padAny[b] ?? false) && !this.padMuted[b];
      if (now && !this.padHeld[a] && !this.capture) this.press(a);
      this.padHeld[a] = now;
    }
    const swap = this.settings.swapSticks ? 2 : 0;
    const dead = this.settings.deadzone;
    for (let i = 0; i < 4; i++) this.sticks[i] = p.axes[i] ?? 0;
    this.stickX = this.axis(p.axes[swap] ?? 0, dead);
    this.stickY = this.axis(p.axes[swap + 1] ?? 0, dead);
    const lx = this.axis(p.axes[2 - swap] ?? 0, dead);
    const ly = this.axis(p.axes[3 - swap] ?? 0, dead);
    // The left stick moves through a menu, so there it is always the right one, swapped or not.
    const side = this.enabled ? 0 : this.axis(p.axes[2] ?? 0, dead);
    this.turn = side * Math.abs(side);
    for (const i of [0, 1]) {
      const x = p.axes[i * 2] ?? 0;
      const y = p.axes[i * 2 + 1] ?? 0;
      const far = Math.max(Math.abs(x), Math.abs(y));
      const fresh = far > 0.6 && !this.pushed[i];
      if (far > 0.6 || far < 0.3) this.pushed[i] = far > 0.6;
      if (fresh) this.capture?.(null, -1, { stick: i, way: Math.abs(x) >= Math.abs(y) ? 'side' : y < 0 ? 'forward' : 'back' });
    }
    // Followed while riding too: a stick that is still pushed when a menu opens was meant for the bike.
    const y = p.axes[1] ?? 0;
    const push = Math.abs(y) > 0.6 ? Math.sign(y) : Math.abs(y) < 0.3 ? 0 : this.menuStick;
    const moved = push !== this.menuStick;
    this.menuStick = push;
    if (moved && push !== 0 && !this.enabled && !this.capture) this.menuPress(push < 0 ? 'up' : 'down', -1, time);
    this.menuHold(time);
    if (used || this.stickX !== 0 || this.stickY !== 0 || lx !== 0 || ly !== 0) this.usePad(time);
    const k = 3.4 * this.settings.padLook * dt;
    this.lookX -= lx * Math.abs(lx) * k;
    this.lookY += ly * Math.abs(ly) * k * (this.settings.invertY ? -1 : 1);
    this.triggerBrake = p.buttons[this.settings.bindings.pad.back]?.value ?? 0;
    this.triggerGas = p.buttons[this.settings.bindings.pad.forward]?.value ?? 0;
    if (this.padMuted[this.settings.bindings.pad.back]) this.triggerBrake = 0;
    if (this.padMuted[this.settings.bindings.pad.forward]) this.triggerGas = 0;
  }

  private menuPress(move: MenuMove, button: number, time: number): void {
    // Only the directions of the D-pad and the stick go on when held.
    if (button < 0 || (button >= 12 && button <= 15)) this.hold = { move, button, at: time + HOLD_FIRST };
    this.onMenu(move);
  }
  private menuHold(time: number): void {
    const h = this.hold;
    if (!h) return;
    if (this.enabled || this.capture || !(h.button < 0 ? this.menuStick !== 0 : this.padAny[h.button])) this.hold = null;
    else if (time >= h.at) {
      h.at = time + HOLD_NEXT;
      this.onMenu(h.move, true);
    }
  }

  private axis(v: number, dead: number): number {
    const a = Math.abs(v);
    return a < dead ? 0 : Math.sign(v) * Math.min(1, (a - dead) / Math.max(0.05, 0.95 - dead));
  }

  /** Fill `out` for one simulation tick. `air` is how long the bike has been off the ground, below zero while it is on it. */
  tick(out: SimInput, dt: number, air: number): void {
    const h = this.held;
    const p = this.padHeld;
    const digital = (h.right || p.right ? 1 : 0) - (h.left || p.left ? 1 : 0);
    // Keys ramp so a quick tap is a small correction and a hold is a full turn.
    const rate = digital === 0 || digital * this.steerKey < 0 ? 11 : 6.5;
    this.steerKey += clamp(digital - this.steerKey, -rate * dt, rate * dt);
    const t = this.touch;
    // A tap shorter than one frame still has to count as a hop.
    out.jump = h.jump || p.jump || t.jump || this.jumpTap;
    this.jumpTap = false;
    const { stickFlips } = this.settings;
    const stick = stickFlips === 'off' ? 0 : this.flips.read(this.stickX, this.stickY, air, out.jump) * (stickFlips === 'pull' ? -1 : 1);
    out.flip = clamp(stick + (this.flipHeld('backflip', t.back, air) ? 1 : 0) - (this.flipHeld('frontflip', t.front, air) ? 1 : 0), -1, 1);
    // Nobody pulls a stick perfectly straight: a flip shouldn't turn the bike a little as well.
    const x = stick !== 0 && Math.abs(this.stickX) < 0.4 ? 0 : this.stickX;
    const straight = { gentle: 0.25, normal: 0.55, direct: 1 }[this.settings.steering];
    let steer = this.steerKey + x * (straight + (1 - straight) * Math.abs(x));
    if (t.active) steer += t.x * (0.5 + 0.5 * Math.abs(t.x));
    out.steer = clamp(steer, -1, 1);

    out.throttle = clamp(Math.max(h.forward ? 1 : 0, this.triggerGas > 0.06 ? this.triggerGas * 1.1 : 0, t.active && t.y < 0.6 ? 1 : 0), 0, 1);
    const pull = t.active && t.y >= 0.6 ? 1 : 0;
    out.brake = clamp(Math.max(h.back || h.brake || p.brake || t.brake ? 1 : 0, this.triggerBrake > 0.08 ? this.triggerBrake : 0, pull), 0, 1);

    out.boost = h.boost || p.boost || t.boost;
    out.drift = h.drift || p.drift || t.drift;
  }

  /** Is this flip button held, and meant for a flip? The press that made the bike jump isn't, until you let go and press again. */
  private flipHeld(a: 'frontflip' | 'backflip', touched: boolean, air: number): boolean {
    if (!(this.held[a] || this.padHeld[a] || touched)) return (this.spent[a] = this.early[a] = false);
    if (air < 0) this.early[a] = true;
    // Held over a ramp it works, but a bump in the road is over before it counts.
    return air >= 0 && !this.spent[a] && !(this.early[a] && air < 0.2);
  }

  /** The bike has just jumped. */
  jumped(): void {
    const { keys, pad } = this.settings.bindings;
    for (const a of ['frontflip', 'backflip'] as const) {
      const shared = (a === 'frontflip' && this.touch.front) || keys[a].some((k) => k !== '' && keys.jump.includes(k) && this.down.has(k)) || (pad[a] >= 0 && pad[a] === pad.jump && this.padHeld[a]);
      if (shared) this.spent[a] = true;
      else this.early[a] = false; // held through the jump: meant
    }
  }

  vibrate(strong: number, weak: number, ms: number): void {
    const { vibration, rumble } = this.settings;
    if (!vibration || rumble === 0) return;
    if (this.device === 'pad') {
      const act = this.pad?.vibrationActuator;
      if (!act) return;
      this.rumble.duration = ms;
      this.rumble.strongMagnitude = clamp(strong * rumble, 0, 1);
      this.rumble.weakMagnitude = clamp(weak * rumble, 0, 1);
      this.rumbled = performance.now();
      act.playEffect('dual-rumble', this.rumble).catch(() => {});
    } else if (this.device === 'touch' && strong > 0.3) {
      navigator.vibrate?.(Math.min(60, ms));
    }
  }
}
