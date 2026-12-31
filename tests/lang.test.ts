import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LANGS, browserLang, readBook, type Lang } from '../src/lang/lang';
import { ACTION_NAMES } from '../src/input/bindings';
import { BOX, ITEMS, SLOT_NAMES } from '../src/items';
import { DEALS } from '../src/deals';
import { LAYOUT_NAMES, THEME_NAMES } from '../src/gen/spec';

const table = readFileSync(new URL('../src/lang/words.txt', import.meta.url), 'utf8');
const rows = table.split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => l.split('|'));
const others = (Object.keys(LANGS) as Lang[]).filter((l) => l !== 'en');

it('has every text once, in every language, with the same blanks in the same order', () => {
  const blanks = (s: string): string => (s.match(/\{n?\}/g) ?? []).join();
  for (const r of rows) {
    expect(r.length, r[0]).toBe(1 + others.length);
    for (const t of r) {
      expect(t.trim(), r[0]).toBe(t);
      expect(t, r[0]).not.toBe('');
      expect(blanks(t), `${r[0]} → ${t}`).toBe(blanks(r[0]));
    }
  }
  expect(new Set(rows.map((r) => r[0])).size).toBe(rows.length);
});
it('knows every item, action, box, deal and kind of land', () => {
  const known = new Set(rows.map((r) => r[0]));
  const all = [ITEMS.map((i) => i.name), Object.values(SLOT_NAMES), Object.values(ACTION_NAMES), Object.values(BOX).map((b) => b.name), DEALS.map((d) => d.name), Object.values(LAYOUT_NAMES), Object.values(THEME_NAMES)].flat();
  expect(all.filter((n) => !known.has(n))).toEqual([]);
});
it('fills in numbers and names, keeps spaces, and leaves the rest alone', () => {
  const { say } = readBook(table, 'es');
  expect(say('Settings')).toBe('Ajustes');
  expect(say('Best 1:02.345')).toBe('Mejor 1:02.345');
  expect(say(' Open for ')).toBe(' Abrir por ');
  expect(say('Boost is now Right mouse. It was on “Jump”.')).toBe('Turbo ahora es Ratón dcho. Estaba en «Saltar».');
  expect(say('7x backflip')).toBe('7x voltereta atrás');
  for (const t of ['36.408', 'Dry Waters', '−0.512', 'Rider 1234']) expect(say(t)).toBe(t);
});
it('starts in the language of the browser if there is one', () => {
  expect(browserLang(['pl-PL', 'de-AT', 'en'])).toBe('de');
  expect(browserLang(['ar-AE'])).toBe('ar');
  expect(browserLang(['ja'])).toBe('en');
});
