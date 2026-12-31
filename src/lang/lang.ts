/**
 * The game is written in English. What it puts on the page is looked up in words.txt and swapped before anybody sees it, so the
 * rest of the code never has to think about languages. Names of riders sit in elements with translate="no".
 */
export const LANGS = { en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', ar: 'العربية' } as const;
export type Lang = keyof typeof LANGS;
const ORDER = Object.keys(LANGS) as Lang[];
const NAMED = ['aria-label', 'title', 'placeholder'] as const;

/** The one the browser is set to, if the game speaks it. */
export const browserLang = (wanted: readonly string[] = navigator.languages ?? [navigator.language]): Lang =>
  wanted.map((w) => w.slice(0, 2).toLowerCase()).find((w): w is Lang => ORDER.includes(w as Lang)) ?? 'en';

export interface Book { say(text: string): string }
/** Reads one language out of the table. */
export function readBook(table: string, lang: Lang): Book {
  const words = new Map<string, string>();
  const shapes: { fits: RegExp; to: string }[] = [];
  for (const line of table.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const row = line.split('|');
    const [en, to] = [row[0], row[ORDER.indexOf(lang)]];
    if (!to) continue;
    if (!en.includes('{')) words.set(en, to);
    else shapes.push({ fits: new RegExp(`^${en.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{n\}/g, '([\\d.,:\\u00a0\\u202f]*\\d)').replace(/\{\}/g, '(.+?)')}$`), to });
  }
  const known = new Map<string, string>();
  const find = (text: string): string => {
    const word = words.get(text);
    if (word !== undefined) return word;
    for (const { fits, to } of shapes) {
      const m = fits.exec(text);
      if (!m) continue;
      let k = 1;
      return to.replace(/\{n?\}/g, (hole) => (hole === '{}' ? find(m[k++]) : m[k++]));
    }
    return text;
  };
  return {
    say(text) {
      if (!/\p{L}{2}|^\s*\p{L}\s*$/u.test(text)) return text;
      let to = known.get(text);
      if (to === undefined) {
        const core = text.trim().replace(/\s+/g, ' ');
        const found = find(core);
        to = found === core ? text : /^\s*/.exec(text)![0] + found + /\s*$/.exec(text)![0];
        if (known.size > 2000) known.clear();
        known.set(text, to);
      }
      return to;
    },
  };
}

let now: Lang = 'en';
let book: Book | null = null;
/** For the few texts that never pass through the page, such as those painted on a canvas. */
export const say = (text: string): string => book?.say(text) ?? text;
export const langNow = (): Lang => now;
/** For dates. English keeps the way your computer writes them. */
export const locale = (): string | undefined => (now === 'en' ? undefined : now === 'ar' ? 'ar-u-nu-latn' : now);

interface Kept { from: string; to: string }
const texts = new WeakMap<Text, Kept>();
const names = new WeakMap<Element, Partial<Record<string, Kept>>>();

function swap(is: string, had: Kept | undefined): Kept {
  const from = had && is === had.to ? had.from : is;
  return { from, to: say(from) };
}
function onText(t: Text): void {
  const had = texts.get(t);
  const k = swap(t.data, had);
  if (had || k.to !== k.from) texts.set(t, k);
  if (t.data !== k.to) t.data = k.to;
}
function onNames(e: Element): void {
  for (const a of NAMED) {
    const is = e.getAttribute(a);
    if (is === null) continue;
    const had = names.get(e)?.[a];
    const k = swap(is, had);
    if (had || k.to !== k.from) names.set(e, { ...names.get(e), [a]: k });
    if (is !== k.to) e.setAttribute(a, k.to);
  }
}
const leftAlone = (n: Node): boolean => !!(n instanceof Element ? n : n.parentElement)?.closest('[translate=no], script, style');
function walk(root: Node): void {
  if (root instanceof Text) return void (leftAlone(root) || onText(root));
  if (!(root instanceof Element) || leftAlone(root)) return;
  onNames(root);
  for (const c of root.childNodes) walk(c);
}

let watcher: MutationObserver | null = null;
let asked = 0;
/** Everything that is on the page, and everything that comes. Resolves when it is done. */
export async function speak(lang: Lang): Promise<void> {
  if (lang === now) return;
  const mine = ++asked;
  const table = lang === 'en' ? '' : (await import('./words.txt?raw')).default;
  if (mine !== asked) return; // changed again meanwhile
  now = lang;
  book = lang === 'en' ? null : readBook(table, lang);
  document.documentElement.lang = lang;
  walk(document.body);
  if (!book) {
    watcher?.disconnect();
    watcher = null;
  } else if (!watcher) {
    watcher = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(walk);
        else if (leftAlone(m.target)) continue;
        else if (m.type === 'characterData') onText(m.target as Text);
        else onNames(m.target as Element);
      }
    });
    watcher.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...NAMED] });
  }
}
