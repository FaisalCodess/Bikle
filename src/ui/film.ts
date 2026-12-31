import { keyName, padIcon, stickIcon, type Action, type PadStyle } from '../input/bindings';
import type { Device } from '../input/input';
import type { Settings } from '../settings';
import type { SimInput } from '../sim/input';
import { icon } from './icons';

const PLAY = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.500v15l12.500-7.500z" fill="currentColor"/></svg>';
const PAUSE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.500h4.500v15H6zM13.500 4.500H18v15h-4.500z" fill="currentColor"/></svg>';
const AGAIN = icon('<path d="M4.500 12a7.500 7.500 0 1 0 2.400-5.500M4.500 3.500v4h4"/>');
const CAMERA = icon('<path d="M3.500 7.500h12v9.500h-12zM15.500 11l5-3v8.500l-5-3"/>');
const CLOSE = icon('<path d="M6 6l12 12M18 6L6 18"/>');

/** How fast a replay can run. */
export const PACES = [0.25, 0.5, 1, 2, 4] as const;

const MOVES: [Action, string][] = [['jump', 'Jump'], ['drift', 'Drift'], ['boost', 'Boost'], ['frontflip', 'Front flip'], ['backflip', 'Backflip']];
/** A key with a long name goes by a short one here. */
const SHORT: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', ShiftLeft: 'Shift', ShiftRight: 'Shift' };

/** What the rider had pressed, in the bottom left corner. It shows the keys or buttons you ride with yourself. */
class Pressed {
  private readonly el = document.getElementById('pressed')!;
  private lit = new Map<string, HTMLElement>();
  private bar: HTMLElement | null = null;
  private pace: HTMLElement | null = null;
  private was = '';

  open(settings: Settings, device: Device, style: PadStyle): void {
    const { keys, pad } = settings.bindings;
    const onPad = device === 'pad';
    const cap = (a: Action): string => {
      const code = keys[a][0] || keys[a][1];
      return SHORT[code] ?? keyName(code);
    };
    const key = (a: Action): string => `<kbd data-on="${a}">${cap(a)}</kbd>`;
    const flipStick = (a: Action): string => (settings.stickFlips === 'off' ? padIcon(pad[a], style) : `${stickIcon(settings.swapSticks ? 'R' : 'L')}<b>${(a === 'frontflip') === (settings.stickFlips === 'push') ? '↑' : '↓'}</b>`);
    const hold = (a: Action): string => (onPad ? (a === 'frontflip' || a === 'backflip' ? flipStick(a) : padIcon(pad[a], style)) : `<small>${cap(a)}</small>`);
    const steer = onPad
      ? `<div class="pads"><span data-on="back">${padIcon(pad.back, style)}</span><div class="stick"><i></i></div><span data-on="forward">${padIcon(pad.forward, style)}</span></div>`
      : `<div class="cross">${key('forward')}${key('left')}${key('back')}${key('right')}</div>`;
    this.el.innerHTML = `<div class="lean">${steer}<div class="wheel-bar"><i></i></div><p><b></b> <span></span></p></div><div class="moves">${MOVES.map(([a, name]) => `<span data-on="${a}">${hold(a)}<em>${name}</em></span>`).join('')}</div>`;
    this.lit = new Map([...this.el.querySelectorAll<HTMLElement>('[data-on]')].map((e) => [e.dataset.on!, e]));
    this.bar = this.el.querySelector('.lean');
    this.pace = this.el.querySelector('p b');
    this.el.querySelector('p span')!.textContent = settings.units === 'mph' ? 'mph' : 'km/h';
    this.was = '';
    this.el.hidden = false;
  }
  close(): void {
    this.el.hidden = true;
  }
  /** `i` is null for a run from before the leaderboard kept what was pressed. */
  update(i: SimInput | null, speed: string): void {
    if (this.pace!.textContent !== speed) this.pace!.textContent = speed;
    this.el.classList.toggle('blank', !i);
    if (!i) return;
    this.bar!.style.setProperty('--steer', i.steer.toFixed(3));
    const on = [i.throttle > 0 && 'forward', i.brake > 0 && 'back', i.steer < -0.12 && 'left', i.steer > 0.12 && 'right', i.jump && 'jump', i.drift && 'drift', i.boost && 'boost', i.flip < 0 && 'frontflip', i.flip > 0 && 'backflip'].filter((a) => a !== false);
    const now = on.join();
    if (now === this.was) return;
    this.was = now;
    for (const [a, e] of this.lit) e.classList.toggle('on', on.includes(a as (typeof on)[number]));
  }
}

/** The bar under a replay: who it is, pause, where you are in it, how fast it runs, and out again. */
export class FilmBar {
  readonly pressed = new Pressed();
  private readonly el = document.getElementById('film')!;
  private readonly part = <T extends HTMLElement>(s: string): T => this.el.querySelector<T>(s)!;
  private shown = '';
  private playLabel = '';

  constructor(private readonly on: { toggle(): void; seek(k: number): void; close(): void; camera(): void; pace(k: number): void }) {}

  /** `name` is put in as text, never as markup. */
  open(name: string, time: string, style: PadStyle, pace: number, mine: boolean): void {
    const pad = (b: number): string => `<i class="pad-only">${padIcon(b, style)}</i>`;
    this.el.innerHTML = `<p><b${mine ? '' : ' translate="no"'}></b><span>${time}</span></p><button data-f="play" data-snd="none"></button><input type="range" min="0" max="1" step="0.001" value="0" aria-label="Where in the run"><time></time>
      <div class="paces" role="group" aria-label="Speed">${pad(6)}${PACES.map((k) => `<button data-pace="${k}" data-snd="none">${k}×</button>`).join('')}${pad(7)}</div>
      <button data-f="camera" data-snd="none" aria-label="Chase or free camera">${pad(2)}${CAMERA}<span>Camera</span></button><button data-f="close" data-snd="back">${pad(1)}${CLOSE}<span>Close</span></button>`;
    this.part('p b').textContent = name;
    this.shown = '';
    this.playLabel = pad(0);
    const slider = this.part<HTMLInputElement>('input');
    slider.addEventListener('input', () => this.on.seek(Number(slider.value)));
    // Hand the keys back, or the arrows would move the slider and Space would press the button.
    slider.addEventListener('change', () => slider.blur());
    const press = (b: HTMLElement, then: () => void): void => b.addEventListener('click', () => {
      b.blur();
      then();
    });
    press(this.part('[data-f=play]'), () => this.on.toggle());
    press(this.part('[data-f=camera]'), () => this.on.camera());
    press(this.part('[data-f=close]'), () => this.on.close());
    this.el.querySelectorAll<HTMLElement>('[data-pace]').forEach((b) => press(b, () => this.on.pace(Number(b.dataset.pace))));
    this.pace(pace);
    this.el.hidden = false;
  }

  pace(now: number): void {
    this.el.querySelectorAll<HTMLElement>('[data-pace]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.pace) === now)));
  }

  close(): void {
    this.el.hidden = true;
    this.pressed.close();
  }

  /** `k` is how far along it is, 0..1. */
  update(k: number, time: string, playing: boolean): void {
    this.part<HTMLInputElement>('input').value = String(k);
    this.part('time').textContent = time;
    const now = playing ? 'Pause' : k >= 1 ? 'Watch again' : 'Play';
    if (now === this.shown) return;
    this.shown = now;
    const b = this.part('[data-f=play]');
    b.innerHTML = this.playLabel + (playing ? PAUSE : k >= 1 ? AGAIN : PLAY);
    b.setAttribute('aria-label', now);
  }
}
