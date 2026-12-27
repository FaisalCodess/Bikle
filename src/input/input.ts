import type { SimInput } from '../sim/input';
import { clamp } from '../sim/dmath';
import type { Settings } from '../settings';
import { ACTIONS, type Action, padStyle, type PadStyle } from './bindings';

export type MenuMove = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back';
const MENU_BUTTONS: [number, MenuMove][] = [[0, 'ok'], [1, 'back'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];

export type Device = 'keyboard' | 'pad' | 'touch';

/** Collects keyboard, mouse, controller and touch into one SimInput per tick. */
export class Input {
  device: Device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard';
  style: PadStyle = 'xbox';
  padConnected = false;
  /** Camera movement since the last frame, in radians. */
  lookX = 0;
  lookY = 0;
  onAction: (a: Action) => void = () => {};
  onDevice: () => void = () => {};
  /** Controller buttons while a menu is open. */
  onMenu: (move: MenuMove) => void = () => {};
  /** When set, the next key or button goes here instead of the game. */
  capture: ((code: string | null, button: number) => void) | null = null;
  enabled = false;
  /** Written by the touch controls. */
  readonly touch = { x: 0, y: 0, active: false, brake: false, jump: false, boost: false, drift: false };

  private readonly down = new Set<string>();
  private readonly held = Object.fromEntries(ACTIONS.map((a) => [a, false])) as Record<Action, boolean>;
  private readonly padHeld = Object.fromEntries(ACTIONS.map((a) => [a, false])) as Record<Action, boolean>;
  private readonly padAny = new Array<boolean>(20).fill(false);
  /** Buttons that were down when play began do nothing until let go. */
  private readonly padMuted = new Array<boolean>(20).fill(false);
  private menuStick = 0;
  private jumpTap = false;
  private steerKey = 0;
  private stickX = 0;
  private triggerBrake = 0;
  private triggerGas = 0;
  private pad: Gamepad | null = null;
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
      this.padConnected = false;
      this.pad = null;
      this.setDevice('keyboard');
    });
  }

  private setPad(p: Gamepad): void {
    this.padConnected = true;
    this.style = padStyle(p.id);
    this.setDevice('pad', true);
  }

  setDevice(d: Device, force = false): void {
    if (this.device === d && !force) return;
    this.device = d;
    this.onDevice();
  }

  release(): void {
    this.down.clear();
    for (const a of ACTIONS) this.held[a] = this.padHeld[a] = false;
    for (let i = 0; i < 20; i++) this.padMuted[i] = this.padAny[i];
    this.jumpTap = false;
    this.stickX = this.triggerBrake = this.triggerGas = 0;
    this.touch.active = this.touch.brake = this.touch.jump = this.touch.boost = this.touch.drift = false;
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
    if (used && isDown) this.setDevice('keyboard');
    return used;
  }

  press(a: Action): void {
    if (!this.enabled) {
      if (a === 'pause' || a === 'restart') this.onAction(a);
      return;
    }
    if (a === 'jump') this.jumpTap = true;
    else if (a === 'restart' || a === 'pause' || a === 'recentre') this.onAction(a);
  }

  /** Read the controller. Call once per frame. */
  poll(dt: number): void {
    if (!this.padConnected) return;
    const pads = navigator.getGamepads();
    let p: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) if (pads[i]?.connected && (!p || pads[i]!.timestamp > p.timestamp)) p = pads[i];
    this.pad = p;
    if (!p) return;

    for (let i = 0; i < p.buttons.length && i < 20; i++) {
      const v = p.buttons[i].value;
      const now = this.padAny[i] ? v > 0.18 : v > 0.35; // two thresholds so a trigger can be tapped fast
      const fresh = now && !this.padAny[i];
      this.padAny[i] = now;
      if (!now) this.padMuted[i] = false;
      if (fresh) {
        if (this.capture) this.capture(null, i);
        else if (!this.enabled) for (const [b, move] of MENU_BUTTONS) if (b === i) this.onMenu(move);
        this.setDevice('pad');
      }
    }
    for (const a of ACTIONS) {
      const b = this.settings.bindings.pad[a];
      const now = (this.padAny[b] ?? false) && !this.padMuted[b];
      if (now && !this.padHeld[a] && !this.capture) this.press(a);
      this.padHeld[a] = now;
    }
    const swap = this.settings.swapSticks ? 2 : 0;
    this.stickX = this.axis(p.axes[swap] ?? 0, 0.14);
    const lx = this.axis(p.axes[2 - swap] ?? 0, 0.14);
    const ly = this.axis(p.axes[3 - swap] ?? 0, 0.14);
    if (!this.enabled) {
      const y = p.axes[1] ?? 0;
      const push = Math.abs(y) > 0.6 ? Math.sign(y) : Math.abs(y) < 0.3 ? 0 : this.menuStick;
      if (push !== this.menuStick && push !== 0 && !this.capture) this.onMenu(push < 0 ? 'up' : 'down');
      this.menuStick = push;
    }
    if (this.stickX !== 0 || lx !== 0 || ly !== 0) this.setDevice('pad');
    const k = 3.4 * this.settings.lookSpeed * dt;
    this.lookX -= lx * Math.abs(lx) * k;
    this.lookY += ly * Math.abs(ly) * k * (this.settings.invertY ? -1 : 1);
    this.triggerBrake = p.buttons[this.settings.bindings.pad.back]?.value ?? 0;
    this.triggerGas = p.buttons[this.settings.bindings.pad.forward]?.value ?? 0;
    if (this.padMuted[this.settings.bindings.pad.back]) this.triggerBrake = 0;
    if (this.padMuted[this.settings.bindings.pad.forward]) this.triggerGas = 0;
  }

  private axis(v: number, dead: number): number {
    const a = Math.abs(v);
    return a < dead ? 0 : Math.sign(v) * Math.min(1, (a - dead) / (0.95 - dead));
  }

  /** Fill `out` for one simulation tick. */
  tick(out: SimInput, dt: number): void {
    const h = this.held;
    const p = this.padHeld;
    const digital = (h.right || p.right ? 1 : 0) - (h.left || p.left ? 1 : 0);
    // Keys ramp so a quick tap is a small correction and a hold is a full turn.
    const rate = digital === 0 || digital * this.steerKey < 0 ? 11 : 6.5;
    this.steerKey += clamp(digital - this.steerKey, -rate * dt, rate * dt);
    const t = this.touch;
    let steer = this.steerKey + this.stickX * (0.55 + 0.45 * Math.abs(this.stickX));
    if (t.active) steer += t.x * (0.5 + 0.5 * Math.abs(t.x));
    out.steer = clamp(steer, -1, 1);

    out.throttle = clamp(Math.max(h.forward ? 1 : 0, this.triggerGas > 0.06 ? this.triggerGas * 1.1 : 0, t.active && t.y < 0.6 ? 1 : 0), 0, 1);
    const pull = t.active && t.y >= 0.6 ? 1 : 0;
    out.brake = clamp(Math.max(h.back || h.brake || p.brake || t.brake ? 1 : 0, this.triggerBrake > 0.08 ? this.triggerBrake : 0, pull), 0, 1);

    out.boost = h.boost || p.boost || t.boost;
    out.drift = h.drift || p.drift || t.drift;
    // A tap shorter than one frame still has to count as a hop.
    out.jump = h.jump || p.jump || t.jump || this.jumpTap;
    this.jumpTap = false;
  }

  vibrate(strong: number, weak: number, ms: number): void {
    if (!this.settings.vibration) return;
    if (this.device === 'pad') {
      const act = this.pad?.vibrationActuator;
      if (!act) return;
      this.rumble.duration = ms;
      this.rumble.strongMagnitude = clamp(strong, 0, 1);
      this.rumble.weakMagnitude = clamp(weak, 0, 1);
      act.playEffect('dual-rumble', this.rumble).catch(() => {});
    } else if (this.device === 'touch' && strong > 0.3) {
      navigator.vibrate?.(Math.min(60, ms));
    }
  }
}
