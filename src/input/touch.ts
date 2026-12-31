import type { Input } from './input';

/** On-screen controls: a stick that appears under the left thumb, and five buttons on the right. */
export function mountTouch(root: HTMLElement, input: Input): void {
  root.innerHTML = `
    <div class="t-zone"><div class="t-stick"><i></i></div></div>
    <button class="t-btn t-brake" aria-label="Brake">Brake</button>
    <button class="t-btn t-boost" aria-label="Boost">Boost</button>
    <button class="t-btn t-drift" aria-label="Drift">Drift</button>
    <button class="t-btn t-back" aria-label="Backflip">Backflip</button>
    <button class="t-btn t-jump" aria-label="Jump, or front flip in the air">Jump</button>`;
  const zone = root.querySelector<HTMLElement>('.t-zone')!;
  const stick = root.querySelector<HTMLElement>('.t-stick')!;
  const knob = stick.querySelector<HTMLElement>('i')!;
  const R = 52;
  let id = -1;
  let ox = 0;
  let oy = 0;
  zone.addEventListener('pointerdown', (e) => {
    if (id !== -1) return;
    id = e.pointerId;
    zone.setPointerCapture(id);
    ox = e.clientX;
    oy = e.clientY;
    stick.style.transform = `translate(${ox}px, ${oy}px)`;
    stick.classList.add('on');
    input.touch.active = true;
    input.touch.x = input.touch.y = 0;
    input.setDevice('touch');
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    let x = (e.clientX - ox) / R;
    let y = (e.clientY - oy) / R;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    input.touch.x = x;
    input.touch.y = y;
    knob.style.transform = `translate(${x * R}px, ${y * R}px)`;
  });
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== id) return;
    id = -1;
    input.touch.active = false;
    input.touch.x = input.touch.y = 0;
    stick.classList.remove('on');
    knob.style.transform = '';
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);

  const button = (sel: string, on: () => void, off: () => void): void => {
    const b = root.querySelector<HTMLElement>(sel)!;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      b.classList.add('on');
      input.setDevice('touch');
      on();
    });
    const up = (): void => {
      b.classList.remove('on');
      off();
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
  };
  button('.t-drift', () => (input.touch.drift = true), () => (input.touch.drift = false));
  button('.t-boost', () => (input.touch.boost = true), () => (input.touch.boost = false));
  button('.t-jump', () => { input.press('jump'); input.touch.jump = input.touch.front = true; }, () => (input.touch.jump = input.touch.front = false));
  button('.t-back', () => (input.touch.back = true), () => (input.touch.back = false));
  button('.t-brake', () => (input.touch.brake = true), () => (input.touch.brake = false));
}
