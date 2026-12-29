import type { Quests } from '../quests';
import { nextMapIn } from '../gen/spec';
import { BOLT } from './shop';

const num = (v: number): string => Math.floor(v).toLocaleString();
export const countdown = (): string => {
  const s = Math.floor(nextMapIn() / 1000);
  return [s / 3600, (s / 60) % 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
};

/** The pit board: what a mechanic holds out at the side of the track. Today's three quests are on it. */
export class PitBoard {
  constructor(private readonly el: HTMLElement, private readonly quests: Quests, private readonly paid: (from: DOMRect, n: number) => void) {}

  draw(): void {
    const { quests: q } = this;
    q.turn();
    this.el.innerHTML = `<div class="board"><header><h2>Pit board</h2><span>New in <b data-new>${countdown()}</b></span></header><ol>${q.list.map((x, i) => {
      const [done, ready] = [q.done[i] >= x.goal, q.ready(i)];
      return `<li class="${q.got[i] ? 'got' : ready ? 'ready' : ''}"><div><b>${x.text}</b>${done ? '' : `<span class="bar-in"><i style="width:${((q.done[i] / x.goal) * 100).toFixed(1)}%"></i></span><em>${num(q.done[i])} / ${num(x.goal)}${x.unit ? ` ${x.unit}` : ''}</em>`}</div>
        ${q.got[i] ? '<strong aria-label="Collected">✓</strong>' : ready ? `<button data-q="${i}" data-snd="none" aria-label="Collect ${x.pay} Bikles">${BOLT}${x.pay}<small>Collect</small></button>` : `<strong aria-label="Pays ${x.pay} Bikles">${BOLT}${x.pay}</strong>`}</li>`;
    }).join('')}</ol></div><i class="leg"></i><i class="leg"></i>`;
    this.el.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => b.addEventListener('click', () => {
      const from = b.getBoundingClientRect();
      const n = q.collect(Number(b.dataset.q));
      this.draw();
      if (n) this.paid(from, n);
    }));
  }

  tick(): void {
    if (this.quests.turn()) return this.draw();
    const el = this.el.querySelector('[data-new]');
    if (el) el.textContent = countdown();
  }
}
