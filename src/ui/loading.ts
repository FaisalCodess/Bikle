import type { Look } from '../gen/look';
import { mapName, type MapSpec } from '../gen/spec';
import { icon } from './icons';

const TIPS = [
  'Flips fill your boost. Land them on your wheels.',
  'Hold drift in a tight bend and steer through it.',
  'The road is never the fastest way.',
  'Ghosts show you where others save time.',
  'Water ends your run. Boost before a long jump.',
  'A new map of the day comes every night.',
];
const BIKE = '<svg viewBox="0 0 64 44" aria-hidden="true"><g fill="none" stroke="#fff3dc" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M13 31L25 19h15l11 12M25 19l8 12h-20M40 19l-3-8h7"/></g><path d="M20 15h13l8 5-14 2z" fill="#ff6a2b"/><g class="turn"><circle cx="13" cy="31" r="9" fill="#241a2a" stroke="#ffb534" stroke-width="4"/><path d="M13 24v14M6 31h14" stroke="#ffb534" stroke-width="2"/></g><g class="turn"><circle cx="51" cy="31" r="9" fill="#241a2a" stroke="#ffb534" stroke-width="4"/><path d="M51 24v14M44 31h14" stroke="#ffb534" stroke-width="2"/></g></svg>';

/** Covers everything while a map is being built, so that nobody sees the game stand still. What moves on it is moved by the browser alone, and goes on however busy the game is. */
export class LoadingScreen {
  private readonly el = document.createElement('section');
  private at = 0;
  open = false;
  /** Too late to go back: the old map is being taken away. */
  sure = false;

  constructor(private readonly cancel: () => void) {
    this.el.id = 'loading';
    this.el.hidden = true;
    this.el.setAttribute('role', 'status');
    document.body.append(this.el);
  }

  show(spec: MapSpec, look: Look | null): void {
    this.open = true;
    this.sure = false;
    this.at = performance.now();
    const { el } = this;
    el.innerHTML = `<div class="load"><div class="card-map"><canvas width="384" height="384"></canvas></div>
      <div class="about-map"><p class="day">${spec.day ? `Map of day ${spec.day}` : 'Random map'}</p><h2>${mapName(spec.seed)}</h2>
      <div class="way" aria-hidden="true"><i class="fill"></i><b class="bike">${BIKE}</b><i class="end"></i></div>
      <p class="tip">${TIPS[Math.floor(Math.random() * TIPS.length)]}</p>
      <button class="btn" data-snd="back">${icon('<path d="M14.500 5.500L8 12l6.500 6.500"/>')}Back</button></div></div>`;
    el.classList.remove('gone');
    el.hidden = false;
    // It creeps on by itself while the map is being found.
    this.step(0.04);
    void el.offsetWidth;
    this.step(look ? 0.6 : 0.5, 6);
    if (look) this.picture(look);
    const b = el.querySelector('button')!;
    b.addEventListener('click', () => this.cancel());
    b.focus({ focusVisible: false } as FocusOptions);
  }
  picture(look: Look): void {
    const c = this.el.querySelector('canvas');
    if (!c || c.classList.contains('on')) return;
    const size = Math.sqrt(look.picture.length / 4);
    c.width = c.height = size;
    c.getContext('2d')!.putImageData(new ImageData(look.picture as Uint8ClampedArray<ArrayBuffer>, size), 0, 0);
    c.classList.add('on');
  }
  /** How far it is, from 0 to 1, and in how many seconds it gets there. */
  step(k: number, secs = 0.7): void {
    this.el.style.setProperty('--at', String(k));
    this.el.style.setProperty('--in', `${secs}s`);
  }
  /** There is no going back any more. */
  last(): void {
    this.sure = true;
    this.el.querySelector('button')?.setAttribute('disabled', '');
  }
  /** Long enough on the screen to be read, not to flash by. */
  async read(): Promise<void> {
    const left = 900 - (performance.now() - this.at);
    if (left > 0) await new Promise((r) => setTimeout(r, left));
  }
  hide(): void {
    if (!this.open) return;
    this.open = false;
    const { el } = this;
    el.classList.add('gone');
    setTimeout(() => !this.open && (el.hidden = true), 460);
  }
}
