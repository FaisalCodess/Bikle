import { DIFFICULTIES, LAYOUT_NAMES, THEME_NAMES, dailySpec, dayDate, layoutOf, mapHash, mapKey, mapName, nextMapIn, themeOf, today, wayName, type Difficulty, type MapSpec } from '../gen/spec';
import { HALF } from '../gen/map';
import { ACTIONS, ACTION_NAMES, defaultBindings, keyName, padIcon, refuseKey, stickIcon, type Action } from '../input/bindings';
import { GAME } from '../name';
import type { Input, MenuMove } from '../input/input';
import { board, type Board } from '../online';
import { PAINT, saveSettings, type Settings } from '../settings';
import { DT } from '../sim/tuning';
import { resultOf } from '../store';
import { BOLT, Shop, type ShopHooks } from './shop';

const wheel = '<svg viewBox="0 0 44 44" aria-hidden="true"><g fill="none" stroke="#ffb534"><circle cx="22" cy="22" r="16.5" stroke-width="8"/><path d="M22 22L22 8M22 22l12 7M22 22l-12 7" stroke-width="3"/></g><circle cx="22" cy="22" r="3.6" fill="#ffb534"/></svg>';
// The wheel is the dot on the i.
const LOGO = `<h1 class="logo" aria-label="${GAME}">B<span class="i">\u0131${wheel}</span>kle</h1>`;
const icon = (d: string): string => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${d}</g></svg>`;
const ICONS = {
  day: icon('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  dice: icon('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9h.01M15 15h.01M15 9h.01M9 15h.01" stroke-width="3"/>'),
  cup: icon('<path d="M7.5 4h9v6a4.5 4.5 0 0 1-9 0zM7.5 6H4c0 3.2 1.5 4.6 3.7 5M16.5 6H20c0 3.2-1.5 4.6-3.7 5M12 14.5V18M8 20.5h8"/>'),
  play: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.6v14.8c0 .9 1 1.4 1.7.9l11-7.4c.7-.5.7-1.4 0-1.8l-11-7.4C8 3.200 7 3.700 7 4.600z" fill="currentColor"/></svg>',
  brush: icon('<path d="M14.500 5.500l4 4L10 18H6v-4zM12 8l4 4M4 21.500h16"/>'),
  link: icon('<path d="M10 14a4.500 4.500 0 0 0 6.500.300l3-3a4.500 4.500 0 0 0-6.400-6.400l-1.200 1.200M14 10a4.500 4.500 0 0 0-6.500-.300l-3 3a4.500 4.500 0 0 0 6.400 6.400l1.200-1.200"/>'),
  gear: icon('<path d="M3 7h9M18 7h3M3 17h3M12 17h9"/><circle cx="15" cy="7" r="3"/><circle cx="9" cy="17" r="3"/>'),
  box: icon('<path d="M4 10h16v10H4zM5.500 4.500h13L21 10H3zM12 8v5"/>'),
  back: icon('<path d="M14.500 5.500L8 12l6.500 6.500"/>'),
  close: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
  user: icon('<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c.8-4 3.800-5.800 7.500-5.800s6.700 1.800 7.500 5.800"/>'),
  ghost: icon('<path d="M5 20V11a7 7 0 0 1 14 0v9l-2.400-1.800L14.300 20 12 18.200 9.700 20l-2.300-1.800zM9.500 11h.01M14.500 11h.01"/>'),
  again: icon('<path d="M4.500 12a7.500 7.500 0 1 0 2.400-5.500M4.500 3.500v4h4"/>'),
  map: icon('<path d="M3.500 6.500l5.500-2.500 6 2.500 5.500-2.500v13.500L15 20l-6-2.500L3.500 20zM9 4v13.500M15 6.500V20"/>'),
};

export interface MenuHooks extends ShopHooks {
  play(): void;
  restart(): void;
  /** Give up this run and go back to the start screen. */
  leave(): void;
  /** Settings changed. */
  changed(): void;
  choose(spec: MapSpec): void;
  picture(spec: MapSpec): Promise<Uint8ClampedArray>;
  /** The map on screen, or null while one is being built. */
  current(): { spec: MapSpec; preview: Uint8ClampedArray; start: Spot; goal: Spot; bike: Spot & { heading: number }; roadTicks: number } | null;
  /** Ride against somebody from the leaderboard. */
  race(spec: MapSpec, id: number): Promise<void>;
  /** Whose ghost is out there, if it isn't your own. */
  rival(): string;
}
interface Spot { x: number; z: number }
export type Page = 'home' | 'pause' | 'settings' | 'board' | 'garage' | 'boxes';

const title = (s: string): string => s[0].toUpperCase() + s.slice(1);
/** The new map is the same moment for everyone, so say when that is here. */
const sameMoment = (): string => `Everyone in the world gets it at the same moment: ${new Date(Date.now() + nextMapIn()).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} your time`;
const dateText = (day: number): string => dayDate(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The same rules as the server, so what you type is what others see. */
export const nameOf = (v: string): string => v.normalize('NFKC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);
export const timeText = (ticks: number): string => {
  const ms = Math.round(ticks * DT * 1000);
  const m = Math.floor(ms / 60000);
  const rest = `${Math.floor(ms / 1000) % 60}.${String(ms % 1000).padStart(3, '0')}`;
  return m ? `${m}:${rest.padStart(6, '0')}` : rest;
};
/** Numbers are used as they are; any other text becomes a number, so a name can be a map. */
function seedOf(text: string): number {
  const t = text.trim();
  if (/^\d{1,10}$/.test(t) && Number(t) <= 4294967295) return Number(t);
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
}
const anySeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;

/** Every screen that isn't the ride itself. */
export class Menu {
  private readonly root = document.getElementById('menu')!;
  readonly sheet = document.getElementById('sheet')!;
  private base: 'home' | 'pause' = 'home';
  private failed = '';
  page: Page = 'home';
  private readonly shop: Shop;
  /** The map open in the leaderboard window. */
  private shown: MapSpec;

  constructor(private readonly settings: Settings, private readonly input: Input, private readonly hooks: MenuHooks, private spec: MapSpec) {
    this.shown = spec;
    this.shop = new Shop(this, hooks, ICONS);
    input.onMenu = (m) => this.move(m);
    setInterval(() => this.clock(), 1000);
    const corner = document.getElementById('tools')!;
    corner.innerHTML = `<button class="tool purse" data-t="boxes" aria-label="Your bolts">${BOLT}<span></span></button><button class="tool name" data-t="name" aria-label="Your name">${ICONS.user}<span></span></button><button class="tool" data-t="settings" aria-label="Settings">${ICONS.gear}</button>`;
    corner.querySelector('[data-t=settings]')!.addEventListener('click', () => (this.page === 'settings' ? this.show() : this.showSettings()));
    corner.querySelector('[data-t=boxes]')!.addEventListener('click', () => this.base === 'home' && this.page !== 'boxes' && this.shop.showBoxes());
    corner.querySelector('[data-t=name]')!.addEventListener('click', () => {
      this.showSettings();
      this.sheet.querySelector<HTMLInputElement>('[data-s=name]')!.select();
    });
    // A click beside a window closes it.
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root && this.page === 'board') this.show();
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  hide(): void {
    this.input.capture = null;
    this.root.hidden = true;
  }

  show(page: 'home' | 'pause' = this.base): void {
    this.root.hidden = false;
    this.input.capture = null;
    this.base = page;
    if (page === 'home') this.showHome();
    else this.showPause();
  }

  /** The map being shown changed, or finished building. */
  refresh(spec: MapSpec, failed = ''): void {
    this.spec = spec;
    this.failed = failed;
    if (this.open && (this.page === 'home' || this.page === 'pause')) this.show();
  }

  render(page: Page, html: string): void {
    this.page = page;
    this.root.dataset.page = page;
    this.sheet.innerHTML = html;
    document.querySelector('#tools .name span')!.textContent = this.settings.name;
    document.querySelector('#tools .purse span')!.textContent = this.hooks.wallet.data.bolts.toLocaleString();
  }

  /** The dark strip across the top of every window but the first. */
  bar(text: string): string {
    return `<header class="bar"><h2>${text}</h2><button class="x" data-a="back" aria-label="Close">${ICONS.close}</button></header>`;
  }

  on(name: string, f: () => void): void {
    this.sheet.querySelectorAll(`[data-a=${name}]`).forEach((b) => b.addEventListener('click', f));
  }

  focus(selector: string): void {
    this.sheet.querySelector<HTMLElement>(selector)?.focus({ focusVisible: this.input.device === 'pad' } as FocusOptions);
  }

  // --- Home ---
  private showHome(): void {
    // Anything that was only being tried on comes off again.
    this.hooks.dress();
    const { spec } = this;
    const ready = this.hooks.current() !== null;
    const daily = spec.day !== undefined;
    const old = daily && spec.day !== today();
    this.render('home', `<header class="plate">${LOGO}</header>
      <div class="tabs"><button data-a="daily" aria-pressed="${daily}">${ICONS.day}Daily</button><button data-a="random" aria-pressed="${!daily}">${ICONS.dice}Random</button></div>
      <div class="body">
        ${daily ? '' : `<form class="pick"><input name="seed" aria-label="Seed" maxlength="40" autocomplete="off" spellcheck="false" value="${spec.seed}"><button type="button" data-a="new">${ICONS.dice}New map</button></form>
        <div class="seg" role="group" aria-label="Difficulty">${DIFFICULTIES.map((d) => `<button data-d="${d}" aria-pressed="${d === spec.difficulty}">${title(d)}</button>`).join('')}</div>`}
        <div class="picture${ready ? '' : ' busy'}">
          <canvas class="pic" width="640" height="640" role="img" aria-label="The map from above"></canvas>
          ${daily ? `<b class="badge">#${spec.day}</b><span class="pill">${old ? dateText(spec.day!) : '<span>New map in </span><b data-clock title="' + sameMoment() + '"></b>'}</span>` : ''}
          <div class="plaque"><h2>${mapName(spec.seed)}</h2><i class="lv ${spec.difficulty}">${title(spec.difficulty)}</i><button class="share" data-a="share" aria-label="Copy a link to this map" title="Copy a link to this map">${ICONS.link}<span></span></button></div>
        </div>
        ${this.failed ? `<p class="note" role="alert">${this.failed}</p>` : ''}
        <button class="strip" data-a="board">${ICONS.cup}<span>Leaderboard</span><em data-rank></em></button>
      </div>
      <footer class="foot">
        <button class="btn main" data-a="play" ${ready ? '' : 'disabled'}>${ready ? `${ICONS.play}Ride` : 'Building the map…'}</button>
        ${old ? `<button class="btn wide" data-a="today">${ICONS.day}Today’s map</button>` : ''}
        <button class="btn" data-a="garage">${ICONS.brush}Garage${this.hooks.wallet.data.unseen.length ? '<b class="dot"></b>' : ''}</button>
        <button class="btn" data-a="boxes">${ICONS.box}Boxes${this.hooks.wallet.freeBox() ? '<b class="tag">Free</b>' : ''}</button>
      </footer>`);
    this.draw();
    this.clock();
    this.rank();
    this.on('play', () => this.hooks.play());
    this.on('daily', () => !daily && this.hooks.choose(dailySpec(today())));
    this.on('today', () => this.hooks.choose(dailySpec(today())));
    this.on('random', () => daily && this.hooks.choose({ seed: anySeed(), difficulty: 'normal' }));
    this.on('new', () => this.hooks.choose({ seed: anySeed(), difficulty: spec.difficulty }));
    this.on('board', () => this.showBoard(this.spec));
    this.on('garage', () => this.shop.showGarage());
    this.on('boxes', () => this.shop.showBoxes());
    this.on('share', () => this.share());
    this.sheet.querySelectorAll<HTMLElement>('[data-d]').forEach((b) => b.addEventListener('click', () => this.hooks.choose({ seed: spec.seed, difficulty: b.dataset.d as Difficulty })));
    const form = this.sheet.querySelector('form');
    const pick = (): void => {
      const seed = seedOf(form!.querySelector('input')!.value);
      if (seed !== this.spec.seed) this.hooks.choose({ seed, difficulty: spec.difficulty });
    };
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      pick();
    });
    // Enter fires both events; by the time this one runs the first has been dealt with.
    form?.querySelector('input')!.addEventListener('change', () => setTimeout(() => form.isConnected && pick()));
    this.focus('.main');
  }

  /** Your place, on the leaderboard button. */
  private rank(): void {
    const el = this.sheet.querySelector<HTMLElement>('[data-rank]');
    if (!el) return;
    const r = resultOf(this.spec);
    el.textContent = r ? timeText(r.times[0]) : '';
    board(this.spec).then(
      (b) => {
        if (!el.isConnected) return;
        if (b.mine) el.innerHTML = `<b>#${b.mine.rank}</b> ${timeText(b.mine.ticks)}`;
        else if (!r) el.textContent = b.count ? `${b.count} rider${b.count > 1 ? 's' : ''}` : 'Be the first';
      },
      () => {},
    );
  }

  private times(): string {
    const r = resultOf(this.spec);
    const c = this.hooks.current();
    const rival = this.hooks.rival();
    return `<dl><div><dt>Your best</dt><dd>${r ? timeText(r.times[0]) : 'None yet'}</dd></div>
      <div><dt>${wayName(this.spec)}</dt><dd>${c ? timeText(c.roadTicks) : '…'}</dd></div>
      ${rival ? `<div><dt>Racing</dt><dd>${esc(rival)}</dd></div>` : ''}</dl>`;
  }

  /** The map picture, with the start, the goal and (when paused) where you are. */
  private draw(): void {
    const el = this.sheet.querySelector<HTMLCanvasElement>('.pic');
    const c = this.hooks.current();
    if (!el || !c) return;
    const g = el.getContext('2d')!;
    paint(el, c.preview);
    // The sea runs on to the edges of the frame.
    el.parentElement!.style.background = `rgb(${c.preview.slice(0, 3).join()})`;
    const k = el.width / (HALF * 2);
    const at = (p: Spot): [number, number] => [(HALF - p.x) * k, (HALF - p.z) * k];
    const pin = (p: Spot, colour: string, label: string): void => {
      const [x, y] = at(p);
      g.fillStyle = '#241a2a';
      g.beginPath();
      g.arc(x, y, 19, 0, 7);
      g.fill();
      g.fillStyle = colour;
      g.beginPath();
      g.arc(x, y, 13, 0, 7);
      g.fill();
      g.font = '800 27px "Bricolage Grotesque Variable", sans-serif';
      g.textBaseline = 'middle';
      g.lineWidth = 8;
      g.lineJoin = 'round';
      g.strokeStyle = '#241a2a';
      const left = x > el.width * 0.68;
      g.textAlign = left ? 'right' : 'left';
      g.strokeText(label, x + (left ? -25 : 25), y + 1);
      g.fillStyle = '#fff3dc';
      g.fillText(label, x + (left ? -25 : 25), y + 1);
    };
    pin(c.start, '#fff3dc', 'Start');
    pin(c.goal, '#ffb534', 'Goal');
    if (this.base !== 'pause') return;
    const [x, y] = at(c.bike);
    g.save();
    g.translate(x, y);
    g.rotate(-c.bike.heading);
    g.beginPath();
    g.moveTo(0, -21);
    g.lineTo(14, 15);
    g.lineTo(0, 7);
    g.lineTo(-14, 15);
    g.closePath();
    g.lineWidth = 9;
    g.strokeStyle = '#241a2a';
    g.stroke();
    g.fillStyle = '#ff6a2b';
    g.fill();
    g.restore();
  }

  /** Countdown to the next map, and the switch when it arrives. */
  private clock(): void {
    if (!this.open || this.page !== 'home') return;
    const el = this.sheet.querySelector('[data-clock]');
    if (!el) return;
    if (this.spec.day !== today()) return this.hooks.choose(dailySpec(today()));
    const s = Math.floor(nextMapIn() / 1000);
    el.textContent = [s / 3600, (s / 60) % 60, s % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':');
  }

  private share(): void {
    const b = this.sheet.querySelector<HTMLElement>('[data-a=share] span')!;
    const said = (t: string): void => {
      b.textContent = t;
      setTimeout(() => (b.textContent = ''), 2500);
    };
    navigator.clipboard.writeText(location.href.replace(/#.*$/, '') + mapHash(this.spec)).then(
      () => said('Link copied'),
      () => said('Clipboard blocked'),
    );
  }

  // --- Pause ---
  private showPause(): void {
    const { spec } = this;
    this.render('pause', `<header class="bar"><h2>Paused</h2></header><div class="body">
        <div class="picture"><canvas class="pic" width="640" height="640" role="img" aria-label="Where you are on the map"></canvas>${spec.day ? `<b class="badge">#${spec.day}</b>` : ''}<div class="plaque"><h2>${mapName(spec.seed)}</h2></div></div>
        ${this.times()}
        <label class="opt">Ride against ${this.hooks.rival() ? esc(this.hooks.rival()) : 'your best run'}<input type="checkbox" data-a="ghost" ${this.settings.ghost ? 'checked' : ''}></label>
      </div><footer class="foot">
        <button class="btn main" data-a="play">${ICONS.play}Ride on</button>
        <button class="btn" data-a="restart">${ICONS.again}Restart</button><button class="btn" data-a="home">${ICONS.map}Change map</button>
      </footer>`);
    this.draw();
    this.on('play', () => this.hooks.play());
    this.on('restart', () => this.hooks.restart());
    this.on('home', () => this.hooks.leave());
    this.sheet.querySelector('[data-a=ghost]')!.addEventListener('change', (e) => {
      this.settings.ghost = (e.target as HTMLInputElement).checked;
      this.save();
    });
    this.focus('.main');
  }

  // --- Leaderboard, with every past map ---
  private showBoard(spec: MapSpec, count = 40): void {
    this.shown = spec;
    const now = today();
    const list: MapSpec[] = Array.from({ length: Math.min(count, now) }, (_, i) => dailySpec(now - i));
    if (spec.day === undefined) list.unshift(spec);
    else if (!list.some((s) => s.day === spec.day)) list.push(spec);
    this.render('board', `${this.bar(`${ICONS.cup}Leaderboard`)}<div class="split">
      <nav class="maps">${list.map((s, i) => {
        const r = resultOf(s);
        return `<button data-m="${i}" aria-pressed="${mapKey(s) === mapKey(spec)}"><canvas width="128" height="128"></canvas><span><b>${s.day ? `#${s.day}` : s.seed}</b><i>${s.day === now ? 'Today' : s.day ? dateText(s.day) : 'Random map'}</i></span><em class="${r ? 'done' : ''}">${r ? timeText(r.times[0]) : 'Not ridden'}</em></button>`;
      }).join('')}${count < now ? '<button class="btn" data-a="more">Show more</button>' : ''}</nav>
      <section class="one"></section></div>`);
    this.on('back', () => this.show());
    this.on('more', () => this.showBoard(this.shown, count + 40));
    const buttons = [...this.sheet.querySelectorAll<HTMLElement>('[data-m]')];
    // Pictures are painted when they scroll into view.
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        seen.unobserve(e.target);
        void this.hooks.picture(list[Number((e.target as HTMLElement).dataset.m)]).then((p) => paint(e.target.querySelector('canvas')!, p));
      }
    }, { root: this.sheet.querySelector('.maps'), rootMargin: '80px' });
    buttons.forEach((b, i) => {
      seen.observe(b);
      b.addEventListener('click', () => {
        buttons.forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
        this.shown = list[i];
        void this.fill();
      });
    });
    void this.fill();
    this.sheet.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    if (this.input.device === 'pad') this.focus('[data-m][aria-pressed=true]');
  }

  /** The right half: one map and everybody's times on it. */
  private async fill(): Promise<void> {
    const spec = this.shown;
    const el = this.sheet.querySelector<HTMLElement>('.one')!;
    const r = resultOf(spec);
    el.innerHTML = `<div class="about"><canvas width="384" height="384"></canvas><div>
        <h2>${mapName(spec.seed)}</h2><p>${LAYOUT_NAMES[layoutOf(spec.seed)]}, ${THEME_NAMES[themeOf(spec.seed)].toLowerCase()}<i class="lv ${spec.difficulty}">${title(spec.difficulty)}</i></p>
        <p>Your best: <b>${r ? timeText(r.times[0]) : 'none yet'}</b></p>
        <button class="btn main" data-a="go">${ICONS.play}Ride</button></div></div>
      <ol class="rows"><li class="wait">Loading times…</li></ol>`;
    el.querySelector('[data-a=go]')!.addEventListener('click', () => this.pick(spec));
    void this.hooks.picture(spec).then((p) => el.isConnected && this.shown === spec && paint(el.querySelector('canvas')!, p));
    let b: Board;
    const rows = el.querySelector('.rows')!;
    try {
      b = await board(spec, true);
    } catch (e) {
      if (rows.isConnected) rows.innerHTML = `<li class="wait">${esc(e instanceof TypeError || (e as Error).name === 'TimeoutError' ? 'The leaderboard can’t be reached.' : (e as Error).message)} Your times are still saved in this browser.</li>`;
      return;
    }
    if (!rows.isConnected || this.shown !== spec) return;
    if (b.rows.length === 0) {
      rows.innerHTML = '<li class="wait">Nobody has finished this map yet. Be the first.</li>';
      return;
    }
    rows.innerHTML = b.rows.map((q, i) => `<li class="${q.me ? 'me' : ''}"><b class="n${i < 3 ? ` top${i + 1}` : ''}">${i + 1}</b>${rider(q.paint)}<span>${esc(q.name)}</span><time>${timeText(q.ticks)}</time><button data-g="${q.id}" title="Race this ghost" aria-label="Race ${esc(q.name)}">${ICONS.ghost}Race</button></li>`).join('') + (b.count > b.rows.length ? `<li class="wait">${b.count} riders in total${b.mine ? `, you are number ${b.mine.rank}` : ''}</li>` : '');
    rows.querySelectorAll<HTMLElement>('[data-g]').forEach((x) => x.addEventListener('click', () => {
      x.textContent = 'Loading…';
      this.hooks.race(spec, Number(x.dataset.g)).then(
        () => this.show('home'),
        () => (x.textContent = 'Not available'),
      );
    }));
  }

  private pick(spec: MapSpec): void {
    this.base = 'home';
    this.page = 'home';
    if (mapKey(spec) === mapKey(this.spec)) this.show('home');
    else this.hooks.choose(spec);
  }

  /** Controller: move to the nearest control in that direction. */
  private move(m: MenuMove): void {
    if (!this.open) return;
    const now = document.activeElement as HTMLElement | null;
    if (m === 'back') {
      if (this.page === 'garage' || this.page === 'boxes') this.shop.close();
      else if (this.page !== this.base) this.show();
      else if (this.page === 'pause') this.hooks.play();
      return;
    }
    const all = [...this.root.querySelectorAll<HTMLElement>('button:not([disabled]), input, select')].filter((e) => e.offsetParent !== null);
    if (!now || !all.includes(now)) return all[0]?.focus({ focusVisible: true } as FocusOptions);
    if (m === 'ok') return now.click();
    if (m === 'left' || m === 'right') {
      const d = m === 'left' ? -1 : 1;
      if (now instanceof HTMLInputElement && now.type === 'range') now.value = String(Number(now.value) + d * Number(now.step));
      else if (now instanceof HTMLSelectElement) now.selectedIndex = Math.max(0, Math.min(now.length - 1, now.selectedIndex + d));
      if (now instanceof HTMLSelectElement || (now instanceof HTMLInputElement && now.type === 'range')) return void now.dispatchEvent(new Event('input'));
    }
    const a = now.getBoundingClientRect();
    const [dx, dy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[m];
    let best: HTMLElement | null = null;
    let score = Infinity;
    for (const el of all) {
      const b = el.getBoundingClientRect();
      const x = b.x + b.width / 2 - a.x - a.width / 2;
      const y = b.y + b.height / 2 - a.y - a.height / 2;
      const along = x * dx + y * dy;
      if (el === now || along < 6) continue;
      const s = along + Math.abs(x * dy + y * dx) * 2.5;
      if (s < score) (score = s), (best = el);
    }
    best?.focus({ focusVisible: true } as FocusOptions);
    best?.scrollIntoView({ block: 'nearest' });
  }

  // --- Settings ---
  private showSettings(note = ''): void {
    const s = this.settings;
    const scroll = this.sheet.scrollTop;
    const style = this.input.style;
    this.render('settings', `${this.bar('Settings')}<div class="body">
      <label class="opt">Name on the leaderboard<input type="text" data-s="name" maxlength="16" autocomplete="off" spellcheck="false" value="${esc(s.name)}"></label>
      <h3>Controls</h3><p class="note" role="status">${note || 'Pick a box, then press the key, mouse button or controller button you want.'}</p>
      <div class="bind head"><span></span><span>Key</span><span>Second key</span><span>Controller</span></div>
      ${ACTIONS.map(
        (a) => `<div class="bind"><span>${ACTION_NAMES[a]}</span>
          <button data-k="${a}" data-i="0">${keyName(s.bindings.keys[a][0])}</button>
          <button data-k="${a}" data-i="1">${keyName(s.bindings.keys[a][1])}</button>
          <button data-p="${a}">${padIcon(s.bindings.pad[a], style)}</button></div>`,
      ).join('')}
      <div class="row"><button class="btn" data-a="reset">Reset controls</button></div>
      <label class="opt">Swap the controller sticks<input type="checkbox" data-s="swapSticks" ${s.swapSticks ? 'checked' : ''}></label>
      <label class="opt">Vibration<input type="checkbox" data-s="vibration" ${s.vibration ? 'checked' : ''}></label>
      <h3>Camera</h3>
      <label class="opt">Look speed<input type="range" min="0.3" max="2.5" step="0.1" value="${s.lookSpeed}" data-s="lookSpeed"></label>
      <label class="opt">Invert up and down<input type="checkbox" data-s="invertY" ${s.invertY ? 'checked' : ''}></label>
      <label class="opt">Camera shake<input type="checkbox" data-s="shake" ${s.shake ? 'checked' : ''}></label>
      <h3>Graphics and sound</h3>
      <label class="opt">Quality<select data-s="quality">${(['auto', 'low', 'medium', 'high'] as const).map((q) => `<option value="${q}" ${s.quality === q ? 'selected' : ''}>${q === 'auto' ? 'Automatic' : title(q)}</option>`).join('')}</select></label>
      <label class="opt">Minimap<input type="checkbox" data-s="minimap" ${s.minimap ? 'checked' : ''}></label>
      <label class="opt">Motion blur<input type="checkbox" data-s="motionBlur" ${s.motionBlur ? 'checked' : ''}></label>
      <label class="opt">Volume<input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-s="volume"></label>
      <label class="opt">Menu music<input type="range" min="0" max="1" step="0.05" value="${s.music}" data-s="music"></label>
      <label class="opt">Engine<input type="range" min="0" max="1" step="0.05" value="${s.engine}" data-s="engine"></label>
      <h3>Riding</h3>
      <label class="opt">Ride against your best run<input type="checkbox" data-s="ghost" ${s.ghost ? 'checked' : ''}></label></div>`);
    this.sheet.scrollTop = scroll;
    this.on('back', () => this.show());
    this.on('reset', () => {
      s.bindings = defaultBindings();
      this.save();
      this.showSettings('Controls are back to the defaults.');
    });
    this.sheet.querySelectorAll<HTMLInputElement>('[data-s]').forEach((el) =>
      el.addEventListener('input', () => {
        const v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
        (s as unknown as Record<string, unknown>)[el.dataset.s!] = v;
        if (el.dataset.s === 'name') s.name = nameOf(el.value) || s.name;
        this.save();
      }),
    );
    this.sheet.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => b.addEventListener('click', () => this.listenKey(b, b.dataset.k as Action, Number(b.dataset.i) as 0 | 1)));
    this.sheet.querySelectorAll<HTMLElement>('[data-p]').forEach((b) => b.addEventListener('click', () => this.listenPad(b, b.dataset.p as Action)));
  }

  private save(): void {
    saveSettings(this.settings);
    this.hooks.changed();
  }

  private listenKey(b: HTMLElement, action: Action, slot: 0 | 1): void {
    b.classList.add('wait');
    b.textContent = 'Press…';
    const { keys } = this.settings.bindings;
    const mouse = (e: PointerEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      done('Mouse' + e.button);
    };
    const done = (code: string | null): void => {
      if (code === null) return;
      this.input.capture = null;
      removeEventListener('pointerdown', mouse, true);
      const no = code === 'Escape' ? 'Nothing changed.' : code === 'Backspace' ? null : refuseKey(code);
      if (no) return this.showSettings(no);
      if (code === 'Backspace') {
        keys[action][slot] = '';
        this.save();
        return this.showSettings(`${ACTION_NAMES[action]}: cleared that key.`);
      }
      // A key does one thing: take it away from whatever had it.
      let moved = '';
      for (const a of ACTIONS) for (const i of [0, 1] as const) if (keys[a][i] === code && !(a === action && i === slot)) {
        keys[a][i] = '';
        moved = ` It was on “${ACTION_NAMES[a]}”.`;
      }
      keys[action][slot] = code;
      this.save();
      this.showSettings(`${ACTION_NAMES[action]} is now ${keyName(code)}.${moved}`);
    };
    this.input.capture = (code) => done(code);
    // The click that opened this has already been through pointerdown, so this only sees the next one.
    addEventListener('pointerdown', mouse, true);
  }

  private listenPad(b: HTMLElement, action: Action): void {
    if (!this.input.padConnected) return this.showSettings('Connect a controller and press any button on it first.');
    b.classList.add('wait');
    b.textContent = '…';
    this.input.capture = (code, button) => {
      if (code !== null) {
        this.input.capture = null;
        return this.showSettings('Nothing changed.');
      }
      this.input.capture = null;
      const { pad } = this.settings.bindings;
      const old = pad[action];
      for (const a of ACTIONS) if (pad[a] === button) pad[a] = old;
      pad[action] = button;
      this.save();
      this.showSettings(`${ACTION_NAMES[action]} is set.`);
    };
  }

  /** What to press after a finish. */
  again(): string {
    const { keys, pad } = this.settings.bindings;
    if (this.input.device === 'touch') return 'Restart to go again';
    const icon = this.input.device === 'pad' ? padIcon(pad.restart, this.input.style) : `<kbd>${keyName(keys.restart[0] || keys.restart[1])}</kbd>`;
    return `${icon} Go again`;
  }

  /** Control hints for whichever device was used last. */
  hints(): string {
    const { keys, pad } = this.settings.bindings;
    const st = this.input.style;
    const line = (icons: string, text: string): string => `<div>${icons}<span>${text}</span></div>`;
    if (this.input.device === 'pad') {
      return [
        line(padIcon(pad.forward, st) + stickIcon('L'), 'Throttle and steer'),
        line(padIcon(pad.jump, st), 'Jump'),
        line(padIcon(pad.jump, st), 'Again in the air, hold: backflip'),
        line(padIcon(pad.drift, st), 'Drift: hold while steering'),
        line(padIcon(pad.boost, st), 'Boost, filled by flips'),
        line(padIcon(pad.back, st), 'Brake, front flip in the air'),
        line(padIcon(pad.restart, st), 'Restart'),
      ].join('');
    }
    const k = (a: Action): string => `<kbd>${keyName(keys[a][0] || keys[a][1])}</kbd>`;
    return [
      line(k('forward') + k('left') + k('right'), 'Throttle and steer'),
      line(k('jump'), 'Jump'),
      line(k('jump'), 'Again in the air, hold: backflip'),
      line(k('drift'), 'Drift: hold while steering'),
      line(k('boost'), 'Boost, filled by flips'),
      line(k('back'), 'Brake, front flip in the air'),
      line(k('restart'), 'Restart'),
    ].join('');
  }
}

/** Draw a map picture, smoothly enlarged. */
function paint(el: HTMLCanvasElement, picture: Uint8ClampedArray): void {
  const size = Math.sqrt(picture.length / 4);
  scratch.width = scratch.height = size;
  scratch.getContext('2d')!.putImageData(new ImageData(picture as Uint8ClampedArray<ArrayBuffer>, size), 0, 0);
  const g = el.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(scratch, 0, 0, el.width, el.height);
}
const scratch = document.createElement('canvas');

/** A rider's helmet in their own colours. */
function rider(paint: string): string {
  const [bike, trim, kit, helmet] = /^(#[0-9a-f]{6},){3}#[0-9a-f]{6}$/.test(paint) ? paint.split(',') : [PAINT.bike, PAINT.trim, PAINT.kit, PAINT.helmet];
  return `<svg class="face" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="${bike}"/><path d="M6 17C6 9.500 11 6 16.500 6 23 6 26 10.500 26 15v7.500c0 1.500-1 2.500-2.500 2.500H15c-5 0-9-3-9-8z" fill="${helmet}" stroke="#241a2a" stroke-width="1.800"/><path d="M15 13h11v5.500H16.500A1.500 1.500 0 0 1 15 17z" fill="#241a2a"/><path d="M7 25.500h11" stroke="${kit}" stroke-width="3"/><path d="M13 6.500l14 3" stroke="${trim}" stroke-width="3" stroke-linecap="round"/></svg>`;
}
