import { icon } from './icons';

/** Picking one of several things. The browser's own list looks like it belongs to another program, so this is the game's. */
export interface Choice { value: string; label: string }

const LESS = icon('<path d="M14.500 5.500L8 12l6.500 6.500"/>');
const MORE = icon('<path d="M9.500 5.500L16 12l-6.500 6.500"/>');

/** A few short ones lie side by side. More than that: arrows to step through them, and all of them when you press the middle. */
export function choose(key: string, name: string, list: readonly Choice[], value: string): string {
  const at = Math.max(0, list.findIndex((c) => c.value === value));
  const small = list.length * Math.max(...list.map((c) => c.label.length)) <= 36;
  const chips = (cls: string): string => list.map((c, i) => `<button type="button" tabindex="-1" class="${cls}" data-snd="none" data-v="${c.value}" role="option" aria-selected="${i === at}">${c.label}</button>`).join('');
  if (small) return `<div class="choose row-of" tabindex="0" role="listbox" aria-label="${name}" data-c="${key}" data-at="${at}" style="--n:${list.length};--at:${at}"><i></i>${chips('')}</div>`;
  return `<div class="choose wheel" tabindex="0" role="combobox" aria-expanded="false" aria-label="${name}" data-c="${key}" data-at="${at}"><button type="button" tabindex="-1" data-by="-1" data-snd="none" aria-label="Previous">${LESS}</button><b>${list[at].label}</b><button type="button" tabindex="-1" data-by="1" data-snd="none" aria-label="Next">${MORE}</button><span class="pips">${list.map((_, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('')}</span></div><div class="fan" role="listbox" aria-label="${name}" data-fan="${key}" hidden>${chips('chip')}</div>`;
}

const fanOf = (el: HTMLElement): HTMLElement | null => (el.nextElementSibling?.classList.contains('fan') ? (el.nextElementSibling as HTMLElement) : null);
const chipsOf = (el: HTMLElement): HTMLElement[] => [...(fanOf(el) ?? el).querySelectorAll<HTMLElement>('[data-v]')];

function unfold(el: HTMLElement, open: boolean): void {
  const fan = fanOf(el);
  if (!fan) return;
  fan.hidden = !open;
  el.setAttribute('aria-expanded', String(open));
  for (const c of chipsOf(el)) c.tabIndex = open ? 0 : -1;
  if (open) fan.scrollIntoView({ block: 'nearest' });
}

/** Closes a list that is open. True if there was one. */
export function foldAll(root: HTMLElement): boolean {
  const open = [...root.querySelectorAll<HTMLElement>('.wheel[aria-expanded=true]')];
  for (const el of open) unfold(el, false);
  open[0]?.focus({ focusVisible: true } as FocusOptions);
  return open.length > 0;
}

function put(el: HTMLElement, at: number): void {
  const chips = chipsOf(el);
  const now = (at + chips.length) % chips.length;
  if (now === Number(el.dataset.at)) return;
  el.dataset.at = String(now);
  el.style.setProperty('--at', String(now));
  chips.forEach((c, i) => c.setAttribute('aria-selected', String(i === now)));
  const text = el.querySelector('b');
  if (text) text.textContent = chips[now].textContent;
  el.querySelectorAll('.pips i').forEach((p, i) => p.classList.toggle('on', i === now));
  el.dispatchEvent(new CustomEvent('choice', { bubbles: true, detail: chips[now].dataset.v }));
}

/** One further or one back, as the arrow keys and the controller do it. It stops at the ends. */
export function stepChoice(el: Element | null, by: number): boolean {
  if (!(el instanceof HTMLElement) || !el.classList.contains('choose')) return false;
  const to = Number(el.dataset.at) + by;
  if (to >= 0 && to < chipsOf(el).length) put(el, to);
  return true;
}

/** Brings every chooser in `root` to life. */
export function wireChoices(root: HTMLElement, picked: (key: string, value: string) => void): void {
  root.querySelectorAll<HTMLElement>('.choose').forEach((el) => {
    const wheel = el.classList.contains('wheel');
    el.addEventListener('choice', (e) => picked(el.dataset.c!, (e as CustomEvent<string>).detail));
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.by) return put(el, Number(el.dataset.at) + Number(b.dataset.by));
      if (b) return put(el, chipsOf(el).indexOf(b));
      if (!wheel) return put(el, Number(el.dataset.at) + 1);
      const open = el.getAttribute('aria-expanded') === 'true';
      for (const o of root.querySelectorAll<HTMLElement>('.wheel[aria-expanded=true]')) unfold(o, false);
      unfold(el, !open);
    });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      const by = e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowRight' ? 1 : 0;
      if (by) stepChoice(el, by);
      else if (e.code === 'Enter' || e.code === 'Space') el.click();
      else return;
      e.preventDefault();
    });
    fanOf(el)?.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      put(el, chipsOf(el).indexOf(b));
      unfold(el, false);
      el.focus({ focusVisible: false } as FocusOptions);
    });
  });
}
