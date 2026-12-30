import { padIcon, type PadStyle } from '../input/bindings';
import { icon } from './icons';

const PLAY = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.500v15l12.500-7.500z" fill="currentColor"/></svg>';
const PAUSE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.500h4.500v15H6zM13.500 4.500H18v15h-4.500z" fill="currentColor"/></svg>';
const AGAIN = icon('<path d="M4.500 12a7.500 7.500 0 1 0 2.400-5.500M4.500 3.500v4h4"/>');
const CAMERA = icon('<path d="M3.500 7.500h12v9.500h-12zM15.500 11l5-3v8.500l-5-3"/>');
const CLOSE = icon('<path d="M6 6l12 12M18 6L6 18"/>');

/** The bar under a replay: who it is, pause, where you are in it, and out again. */
export class FilmBar {
  private readonly el = document.getElementById('film')!;
  private readonly part = <T extends HTMLElement>(s: string): T => this.el.querySelector<T>(s)!;
  private shown = '';

  constructor(private readonly on: { toggle(): void; seek(k: number): void; close(): void; camera(): void }) {}

  /** `name` is put in as text, never as markup. */
  open(name: string, time: string, style: PadStyle): void {
    const pad = (b: number): string => `<i class="pad-only">${padIcon(b, style)}</i>`;
    this.el.innerHTML = `<p><b></b><span>${time}</span></p><button data-f="play" data-snd="none"></button><input type="range" min="0" max="1" step="0.001" value="0" aria-label="Where in the run"><time></time><button data-f="camera" data-snd="none" aria-label="Chase or free camera">${pad(2)}${CAMERA}<span>Camera</span></button><button data-f="close" data-snd="back">${pad(1)}${CLOSE}<span>Close</span></button>`;
    this.part('p b').textContent = name;
    this.shown = '';
    this.playLabel = pad(0);
    const slider = this.part<HTMLInputElement>('input');
    slider.addEventListener('input', () => this.on.seek(Number(slider.value)));
    // Hand the keys back, or the arrows would move the slider and Space would press the button.
    slider.addEventListener('change', () => slider.blur());
    this.part('[data-f=play]').addEventListener('click', () => {
      this.part('[data-f=play]').blur();
      this.on.toggle();
    });
    this.part('[data-f=camera]').addEventListener('click', () => {
      this.part('[data-f=camera]').blur();
      this.on.camera();
    });
    this.part('[data-f=close]').addEventListener('click', () => this.on.close());
    this.el.hidden = false;
  }
  private playLabel = '';

  close(): void {
    this.el.hidden = true;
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
