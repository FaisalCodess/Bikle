import { LAYOUT_NAMES, THEME_NAMES, dailySpec, dayDate, layoutOf, mapHash, mapKey, mapName, nextMapIn, themeOf, today, wayName, type MapSpec } from '../gen/spec';
import { HALF } from '../gen/map';
import { keyName, padIcon, stickIcon, type Action } from '../input/bindings';
import { GAME } from '../name';
import type { Input, MenuMove } from '../input/input';
import { board, type Board, type Row } from '../online';
import { PAINT, saveSettings, type Settings } from '../settings';
import { DT } from '../sim/tuning';
import type { UiName } from '../audio/ui';
import type { Deal } from '../deals';
import { PRIZES, type Prize } from '../prizes';
import type { Quests } from '../quests';
import type { Account } from '../account';
import { locale, say } from '../lang/lang';
import { isSaved, resultOf, savedMaps, toggleSaved } from '../store';
import { MOST, isPicked, picksOn } from '../rivals';
import { around, type Finished } from './finish';
import { stepChoice } from './choose';
import { icon } from './icons';
import { Login } from './login';
import { Options } from './options';
import { PitBoard, countdown } from './pit';
import { BOLT, PINNED, ROOMS, Shop, type ShopHooks } from './shop';
import { trace, type Line } from './trace';

const wheel = '<svg viewBox="0 0 44 44" aria-hidden="true"><g fill="none" stroke="#ffb534"><circle cx="22" cy="22" r="16.5" stroke-width="8"/><path d="M22 22L22 8M22 22l12 7M22 22l-12 7" stroke-width="3"/></g><circle cx="22" cy="22" r="3.6" fill="#ffb534"/></svg>';
// Lets a page in full screen have Escape for itself (Chrome, Edge). Holding it down still leaves full screen.
const { keyboard } = navigator as Navigator & { keyboard?: { lock?(keys: string[]): Promise<void> } };
// The wheel is the dot on the i.
const LOGO = `<span class="logo">B<span class="i">\u0131${wheel}</span>kle</span>`;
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
  mark: icon('<path d="M6.500 3.500h11v17L12 16l-5.500 4.500z"/>'),
  next: icon('<path d="M9.500 5.500L16 12l-6.500 6.500"/>'),
  full: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  film: icon('<rect x="3.500" y="5" width="17" height="14" rx="3"/><path d="M10.300 9.200v5.600l4.600-2.800z" fill="currentColor"/>'),
  flag: icon('<path d="M5 21V4M5 4.500h14l-3 4.500 3 4.500H5"/>'),
  bars: '<svg class="ico eq" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="4" height="16" rx="1.500"/><rect x="10" y="4" width="4" height="16" rx="1.500"/><rect x="17" y="4" width="4" height="16" rx="1.500"/><path d="M3 21L21 3" stroke="currentColor" stroke-width="2.600" stroke-linecap="round"/></svg>',
  mail: icon('<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="M4 7.500l8 6 8-6"/>'),
  cart: icon('<path d="M3 4.500h2.500L8 15.500h10.500L21 8H6.300"/><circle cx="9.500" cy="19.500" r="1.200"/><circle cx="17" cy="19.500" r="1.200"/>'),
  plus: icon('<path d="M12 5v14M5 12h14" stroke-width="3.600"/>'),
  home: icon('<path d="M3.500 11.500L12 4l8.500 7.500M6 9.500V20h12V9.500M10 20v-5.500h4V20"/>'),
  map: icon('<path d="M3.500 6.500l5.500-2.500 6 2.500 5.500-2.500v13.500L15 20l-6-2.500L3.500 20zM9 4v13.500M15 6.500V20"/>'),
};

export interface MenuHooks extends ShopHooks {
  quests: Quests;
  account: Account;
  sound(name: UiName, rate?: number): void;
  /** Blip the engine of the parked bike. */
  rev(): void;
  play(): void;
  restart(): void;
  /** Give up this run and go back to the start screen. */
  leave(): void;
  /** Settings changed. */
  changed(): void;
  choose(spec: MapSpec): void;
  picture(spec: MapSpec): Promise<Uint8ClampedArray>;
  /** The picked map, or null until there is a picture of it. */
  current(): { spec: MapSpec; preview: Uint8ClampedArray; start: Spot; goal: Spot; bike: Spot & { heading: number }; roadTicks: number; line: Line | null } | null;
  /** Puts the ghost of a run on its map, or takes it away again. 'full' if there is no room for another. */
  toggleGhost(spec: MapSpec, row: Row): 'on' | 'off' | 'full';
  /** Shows a run from the leaderboard from start to finish. */
  watch(spec: MapSpec, row: Row): Promise<void>;
}
interface Spot { x: number; z: number }
export type Page = 'none' | 'home' | 'pause' | 'finish' | 'shop' | 'prize' | 'settings' | 'board' | 'garage' | 'boxes' | 'inside' | 'ware' | 'deals' | 'rack' | 'login';

/** The new map is the same moment for everyone, so say when that is here. */
const sameMoment = (): string => `Everyone in the world gets it at the same moment: ${new Date(Date.now() + nextMapIn()).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })} your time`;
const dateText = (day: number): string => dayDate(day).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** What kind of map it is. Not every language writes the second half small. */
const landText = (seed: number): string => {
  const [land, look] = [LAYOUT_NAMES[layoutOf(seed)], THEME_NAMES[themeOf(seed)]];
  return say(land) === land ? `${land}, ${look.toLowerCase()}` : `${say(land)} · ${say(look)}`;
};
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
/** A dirt bike's number plate, with the day on it. */
const plate = (day: number): string => `<svg class="number" viewBox="0 0 100 80" role="img" aria-label="Map of day ${day}"><path d="M13 4h74q10 0 9 10l-7 50q-1.500 11-12 12-27 2-54 0-10.500-1-12-12L4 14Q3 4 13 4z" fill="#ffb534" stroke="#241a2a" stroke-width="6"/><path d="M15 11h70" stroke="#fff3dc" stroke-width="3" stroke-linecap="round" opacity=".7"/><circle cx="15" cy="20" r="3" fill="#241a2a"/><circle cx="85" cy="20" r="3" fill="#241a2a"/><text x="50" y="${day > 99 ? 58 : 62}" text-anchor="middle" font-size="${day > 999 ? 34 : day > 99 ? 42 : 52}" font-weight="800" letter-spacing="-3" fill="#241a2a">${day}</text></svg>`;
/** What a place on today's map is worth, if it lasts until the day is over. */
const prizeTag = (rank: number): string => (PRIZES[rank - 1] ? `<em class="prize" title="If this place holds until the day ends">${BOLT}${PRIZES[rank - 1].toLocaleString()}</em>` : '');
const anySeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;

/** Every screen that isn't the ride itself. */
export class Menu {
  private readonly root = document.getElementById('menu')!;
  readonly sheet = document.getElementById('sheet')!;
  private base: 'home' | 'pause' | 'finish' = 'home';
  /** The run the finish menu is about, and when it came up. */
  private done: Finished | null = null;
  private doneAt = 0;
  /** Leaderboard prizes that haven't been shown yet. */
  private won: Prize[] = [];
  private failed = '';
  page: Page = 'home';
  private readonly shop: Shop;
  private readonly options: Options;
  private readonly door: Login;
  /** The map open in the leaderboard window. */
  private shown: MapSpec;
  /** The shelf of saved maps is open instead of the map. */
  private shelf = false;
  private tab = 0;
  private leaving = 0;
  private readonly brand = document.getElementById('brand')!;
  private readonly corner = document.getElementById('tools')!;
  private readonly pit: PitBoard;

  /** The button marked as the one the controller is on. */
  private here: Element | null = null;

  constructor(private readonly settings: Settings, private readonly input: Input, private readonly hooks: MenuHooks, private spec: MapSpec) {
    this.shown = spec;
    this.shop = new Shop(this, hooks, ICONS);
    this.options = new Options(this, settings, input, () => this.save(), () => hooks.sound('tab'));
    this.door = new Login(this, hooks.account, ICONS, LOGO);
    this.pit = new PitBoard(document.getElementById('pit')!, hooks.quests, (from, n) => this.reward(from, n));
    this.brand.innerHTML = `<button data-snd="none" aria-label="${GAME}: main menu">${LOGO}<em>${ICONS.back}Main menu</em></button>`;
    this.brand.querySelector('button')!.addEventListener('click', () => this.goHome());
    this.listen();
    document.addEventListener('focusin', () => this.mark());
    input.onMenu = (m, again) => this.move(m, again);
    setInterval(() => this.clock(), 1000);
    const { corner } = this;
    corner.innerHTML = `<div class="till-top"><button class="tool purse" data-t="shop" aria-label="Your Bikles: open the shop">${BOLT}<span></span></button><button class="tool more" data-t="shop" aria-label="Get more Bikles" title="Get more Bikles">${ICONS.plus}</button></div><button class="tool flag" data-t="quests" aria-label="Today’s quests">${ICONS.flag}<span></span></button><button class="tool name" data-t="name" aria-label="Your name">${ICONS.user}<span translate="no"></span></button><button class="tool enter" data-t="login">${ICONS.user}<span>Log in</span></button><button class="tool music" data-t="music" data-snd="none" title="Music (M)">${ICONS.bars}</button>${document.fullscreenEnabled ? `<button class="tool full" data-t="full" aria-label="Full screen" title="Full screen (F)">${ICONS.full}</button>` : ''}<button class="tool" data-t="settings" aria-label="Settings">${ICONS.gear}</button>`;
    corner.querySelector('[data-t=music]')!.addEventListener('click', () => this.toggleMusic());
    corner.querySelector('[data-t=full]')?.addEventListener('click', () => this.toggleFull());
    corner.querySelector('[data-t=quests]')!.addEventListener('click', () => this.root.classList.toggle('pit-up'));
    corner.querySelector('[data-t=settings]')!.addEventListener('click', () => (this.page === 'settings' ? this.show() : this.options.show()));
    corner.querySelectorAll('[data-t=shop]').forEach((b) => b.addEventListener('click', () => this.base === 'home' && !this.shop.opening && (b.classList.contains('more') ? this.shop.showDeals() : this.shop.showItems())));
    corner.querySelector('[data-t=login]')!.addEventListener('click', () => this.shop.opening || this.login());
    corner.querySelector('[data-t=name]')!.addEventListener('click', () => {
      this.options.show('General');
      this.sheet.querySelector<HTMLInputElement>('[data-s=name]')!.select();
    });
    // A click beside a window closes it; beside the first one, it revs the bike standing there.
    let from = [0, 0];
    this.root.addEventListener('pointerdown', (e) => (from = [e.clientX, e.clientY]));
    this.root.addEventListener('click', (e) => {
      if (e.target !== this.root) return;
      if (this.root.classList.contains('pit-up')) return this.root.classList.remove('pit-up');
      if (this.page === 'board') {
        hooks.sound('back');
        this.show();
      } else if (this.page === 'home' && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 6) hooks.rev();
    });
  }

  get open(): boolean {
    return !this.root.hidden && !this.leaving;
  }

  hide(): void {
    this.input.capture = null;
    if (!this.open) return;
    // The ride has already begun; the menu only slides out of its way.
    this.root.classList.add('leaving');
    this.root.inert = true;
    this.leaving = setTimeout(() => {
      this.stay();
      this.root.hidden = true;
    }, 240) as unknown as number;
  }
  private stay(): void {
    clearTimeout(this.leaving);
    this.leaving = 0;
    this.root.classList.remove('leaving', 'pit-up');
    this.root.inert = false;
  }

  show(page: 'home' | 'pause' | 'finish' = this.base): void {
    if (this.leaving || this.root.hidden) this.page = 'none';
    this.stay();
    this.root.hidden = false;
    this.input.capture = null;
    this.base = page;
    this.root.dataset.base = page;
    if (page === 'home') this.showHome();
    else if (page === 'pause') this.showPause();
    else this.showFinish();
  }

  /** In the shop, at the boxes or in the garage, away from the map. */
  get inside(): boolean {
    return this.open && ROOMS.has(this.page);
  }
  /** A door is moving, or a box is being opened. */
  get busy(): boolean {
    return this.shop.opening;
  }
  /** The pause card or the finish menu, or something opened from them: the world goes on behind it. */
  get paused(): boolean {
    return this.open && this.base !== 'home';
  }
  /** A run has just ended here. */
  get finished(): boolean {
    return this.open && this.base === 'finish';
  }
  /** It has only just come up: whatever is being pressed was still meant for the bike. */
  get early(): boolean {
    return this.page === 'finish' && performance.now() - this.doneAt < 500;
  }
  finish(f: Finished): void {
    this.done = f;
    this.doneAt = performance.now();
    this.show('finish');
  }
  /** Shown as soon as the start screen is open. */
  award(won: Prize[]): void {
    this.won.push(...won);
    this.clock();
  }
  /** The ride goes on under the pause card: its time, and where the bike has got to. */
  under(time: string): void {
    const el = this.page === 'pause' ? this.sheet.querySelector('[data-run]') : null;
    if (!el || el.textContent === time) return;
    el.textContent = time;
    this.draw();
  }

  /** The map being shown changed, or finished building. */
  refresh(spec: MapSpec, failed = ''): void {
    this.spec = spec;
    this.failed = failed;
    if (this.open && (this.page === 'home' || this.page === 'pause')) this.show();
  }

  render(page: Page, html: string): void {
    const fresh = page !== this.page;
    this.page = page;
    this.root.dataset.page = page;
    this.root.classList.toggle('room', PINNED.has(page));
    this.sheet.innerHTML = html;
    // A new window rolls in; the same one just changes.
    if (fresh && !PINNED.has(page) && page !== 'boxes') {
      this.sheet.classList.remove('in');
      void this.sheet.offsetWidth;
      this.sheet.classList.add('in');
    }
    if (page === 'home') this.pit.draw();
    else this.root.classList.remove('pit-up');
    this.numbers();
    queueMicrotask(() => this.settle());
  }

  /** The buttons in the top corner. */
  private numbers(): void {
    const { corner, settings: s } = this;
    const q = this.hooks.quests;
    corner.querySelector('.name span')!.textContent = s.name;
    corner.classList.toggle('guest', !this.member);
    corner.querySelector('.purse span')!.textContent = this.hooks.wallet.data.bolts.toLocaleString();
    corner.querySelector('.flag span')!.textContent = `${q.finished}/${q.list.length}`;
    corner.querySelector('.flag')!.classList.toggle('ready', q.waiting > 0);
    const m = corner.querySelector('.music')!;
    m.setAttribute('aria-pressed', String(s.musicOn));
    m.setAttribute('aria-label', s.musicOn ? 'Turn the music off' : 'Turn the music on');
  }

  get using(): Input['device'] {
    return this.input.device;
  }
  sound(name: UiName, rate?: number): void {
    this.hooks.sound(name, rate);
  }
  /** The purse has changed. */
  counted(): void {
    this.numbers();
  }
  /** Clocks on a new page start right away. */
  tick(): void {
    this.clock();
  }
  /** Is somebody logged in? */
  get member(): boolean {
    return this.hooks.account.me !== null;
  }
  get email(): string {
    return `<span translate="no">${esc(this.hooks.account.me?.email ?? '')}</span>`;
  }
  /** The way to an account. `then` is where to go on once you are in. */
  login(why = '', then?: () => void): void {
    this.door.open(why, then);
  }
  async logout(): Promise<void> {
    await this.hooks.account.logout().catch(() => {});
  }
  /** Your things may have changed, or even who you are. */
  known(who: boolean): void {
    this.numbers();
    if (!who || !this.open || this.shop.opening || this.page === 'login') return;
    if (this.page === 'settings') this.options.show();
    else this.show();
  }
  /** Bought with money, and paid. */
  arrived(deals: Deal[]): void {
    this.shop.arrived(deals);
  }

  /** The logo: home from anywhere. Already there, it revs the bike. */
  private goHome(): void {
    if (this.shop.opening) return;
    if (this.page === 'home' && !this.shelf) return this.hooks.rev();
    this.hooks.sound('back');
    this.shelf = false;
    if (this.base !== 'home') this.hooks.leave();
    else this.show('home');
  }

  toggleMusic(): void {
    this.settings.musicOn = !this.settings.musicOn;
    this.save();
    this.numbers();
    this.hooks.sound(this.settings.musicOn ? 'on' : 'off');
    if (this.page === 'settings') this.options.show();
  }
  toggleFull(): void {
    this.full = !document.fullscreenElement;
    if (this.full) this.goFull();
    else void document.exitFullscreen();
  }
  /** Full screen was asked for, and should come back if a browser that can't leave Escape to the game closed it. */
  private full = false;
  private goFull(): void {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => keyboard?.lock?.(['Escape'])).catch(() => {});
  }
  /** Riding on after the menu: full screen again, if Escape took it away. */
  keepFull(): void {
    if (document.fullscreenElement) this.full = true;
    else if (this.full && !keyboard?.lock) this.goFull();
  }

  /** Every button makes a sound. What kind follows from what it does; `data-snd` picks another one. */
  private listen(): void {
    const { sound } = this.hooks;
    const kinds: Record<string, UiName> = { back: 'back', done: 'back', home: 'back', daily: 'tab', random: 'tab', saved: 'tab', new: 'dice', board: 'open', garage: 'open', boxes: 'open', shop: 'open', deals: 'open', name: 'open', settings: 'open', quests: 'open', login: 'open', step: 'open', wear: 'on', share: 'on' };
    const button = (e: Event): HTMLElement | null => (e.target instanceof Element ? e.target.closest<HTMLElement>('button') : null);
    addEventListener('click', (e) => {
      const b = button(e);
      if (b) {
        const d = b.dataset;
        const name = d.snd ?? (d.a === 'play' || d.a === 'restart' ? 'none' : kinds[d.a ?? d.t ?? ''] ?? (d.slot || d.kind || d.m ? 'tab' : 'tap'));
        if (name !== 'none') sound(name as UiName);
      } else if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') sound(e.target.checked ? 'on' : 'off');
      else if (e.target instanceof Element && (e.target.closest('.wheel') || (e.target instanceof HTMLInputElement && e.target.type === 'text'))) sound('tap');
    }, true);
    let over: Element | null = null;
    addEventListener('pointerover', (e) => {
      const b = button(e);
      if (b !== over && b && e.pointerType === 'mouse' && !(b as HTMLButtonElement).disabled) sound('hover');
      over = b;
    });
    let last = 0;
    addEventListener('input', (e) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || el.type !== 'range' || performance.now() - last < 45) return;
      last = performance.now();
      // Higher as it goes up
      sound('tick', 0.75 + (0.6 * (Number(el.value) - Number(el.min))) / (Number(el.max) - Number(el.min)));
    });
  }

  /** Bikles fly from the pit board into your purse. */
  reward(from: DOMRect, n: number): void {
    this.hooks.sound('coins');
    this.numbers();
    const purse = this.corner.querySelector<HTMLElement>('.purse')!;
    const to = purse.getBoundingClientRect();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < Math.min(24, 3 + Math.ceil(n / 40)); i++) {
      const c = document.createElement('i');
      c.className = 'fly';
      c.innerHTML = BOLT;
      document.body.append(c);
      const [x, y] = [from.x + Math.random() * from.width, from.y + Math.random() * from.height];
      const [tx, ty] = [to.x + 20, to.y + to.height / 2];
      const [mx, my] = [(x + tx) / 2 - 60 - Math.random() * 120, Math.min(y, (y + ty) / 2) - Math.random() * 90];
      const at = (a: number, b: number, s: number, r: number): string => `translate(${a}px, ${b}px) scale(${s}) rotate(${r}deg)`;
      c.animate([{ transform: at(x, y, 0.4, 0) }, { transform: at(mx, my, 1.25, 200), offset: 0.45 }, { transform: at(tx, ty, 0.7, 420) }], { duration: 620 + i * 45, delay: i * 28, easing: 'cubic-bezier(.4,.1,.5,1)', fill: 'backwards' }).onfinish = () => c.remove();
    }
    purse.animate([{ scale: 1 }, { scale: 1.16 }, { scale: 1 }], { duration: 260, delay: 640, iterations: 2 });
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
    this.mark();
  }

  // --- Home ---
  private showHome(): void {
    // Anything that was only being tried on comes off again.
    this.hooks.dress();
    const { spec } = this;
    const ready = this.hooks.current() !== null;
    const daily = spec.day !== undefined;
    const old = daily && spec.day !== today();
    const tab = this.shelf ? 2 : daily ? 0 : 1;
    const best = resultOf(spec);
    const c = this.hooks.current();
    this.render('home', `<nav class="tabs" style="--from:${this.tab};--to:${tab}"><i class="knob"></i>${this.padKey(4)}<button data-a="daily" aria-pressed="${tab === 0}">${ICONS.day}Daily</button><button data-a="random" aria-pressed="${tab === 1}">${ICONS.dice}Random</button><button data-a="saved" aria-pressed="${tab === 2}">${ICONS.mark}Saved</button>${this.padKey(5)}</nav>
      <div class="body">${this.shelf ? '<div class="shelf"></div>' : `
        ${daily ? '' : `<form class="pick"><input name="seed" aria-label="Map number or any word" maxlength="40" autocomplete="off" spellcheck="false" value="${spec.seed}"><button type="button" data-a="new">${ICONS.dice}New map<kbd>N</kbd></button></form>`}
        <div class="picture${ready ? '' : ' busy'}">
          <div class="frame"><canvas class="pic" width="640" height="640" role="img" aria-label="The map from above"></canvas><canvas class="pic trace" width="640" height="640" aria-hidden="true"></canvas>
            ${daily ? `<span class="pill">${old ? dateText(spec.day!) : '<span>New map in </span><b data-clock title="' + sameMoment() + '"></b>'}</span>
            <button class="step prev" data-a="prev" aria-label="The day before" title="The day before" ${spec.day! > 1 ? '' : 'disabled'}>${ICONS.back}</button><button class="step" data-a="next" aria-label="The day after" title="The day after" ${old ? '' : 'disabled'}>${ICONS.next}</button>` : ''}</div>
          ${daily ? plate(spec.day!) : ''}
          <div class="plaque"><div><h2>${mapName(spec.seed)}</h2><p>${best ? `Your best <b>${timeText(best.times[0])}</b>` : c ? `${wayName(spec)} <b>${timeText(c.roadTicks)}</b>` : 'Drawing the map…'}</p></div><button class="share" data-a="keep" data-snd="none" aria-pressed="${isSaved(spec)}" aria-label="Save this map" title="Save this map">${ICONS.mark}</button><button class="share" data-a="share" aria-label="Copy a link to this map" title="Copy a link to this map">${ICONS.link}<span></span></button></div>
        </div>
        ${this.failed ? `<p class="note" role="alert">${this.failed}</p>` : ''}
        <button class="strip" data-a="board">${ICONS.cup}<span>Leaderboard</span><em data-rank></em></button>`}
      </div>
      <footer class="foot">
        <button class="btn main go" data-a="play">${ICONS.play}Ride</button>
        ${old && !this.shelf ? `<button class="btn wide" data-a="today">${ICONS.day}Today’s map</button>` : ''}
        <button class="btn" data-a="garage">${ICONS.brush}Garage${this.hooks.wallet.data.unseen.length ? '<b class="dot"></b>' : ''}</button>
        <button class="btn" data-a="shop">${ICONS.cart}Shop</button>
        <button class="btn" data-a="boxes">${ICONS.box}Boxes${this.hooks.wallet.freeBox() ? '<b class="tag">Free</b>' : ''}</button>
      </footer>`);
    this.tab = tab;
    if (this.shelf) this.fillShelf();
    this.draw();
    this.clock();
    this.rank();
    this.on('play', () => this.hooks.play());
    const turn = (to: boolean, spec: () => MapSpec): void => {
      const was = this.shelf;
      this.shelf = false;
      if (to) this.hooks.choose(spec());
      else if (was) this.show();
    };
    this.on('daily', () => turn(!daily, () => dailySpec(today())));
    this.on('today', () => this.hooks.choose(dailySpec(today())));
    this.on('random', () => turn(daily, () => ({ seed: anySeed() })));
    this.on('saved', () => {
      if (this.shelf) return;
      this.shelf = true;
      this.show();
      this.focus('[data-a=saved]');
    });
    this.on('prev', () => this.step(-1));
    this.on('next', () => this.step(1));
    this.on('keep', () => {
      const now = toggleSaved(spec);
      this.hooks.sound(now ? 'on' : 'off');
      this.sheet.querySelector('[data-a=keep]')!.setAttribute('aria-pressed', String(now));
    });
    this.on('new', () => this.hooks.choose({ seed: anySeed() }));
    this.on('board', () => this.showBoard(this.spec));
    this.on('garage', () => this.shop.showGarage());
    this.on('boxes', () => this.shop.showBoxes());
    this.on('shop', () => this.shop.showItems());
    this.on('share', () => this.share());
    const form = this.sheet.querySelector('form');
    const pick = (): void => {
      const seed = seedOf(form!.querySelector('input')!.value);
      if (seed !== this.spec.seed) this.hooks.choose({ seed });
    };
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      pick();
    });
    // Enter fires both events; by the time this one runs the first has been dealt with.
    form?.querySelector('input')!.addEventListener('change', () => setTimeout(() => form.isConnected && pick()));
    this.focus('.main');
  }

  /** Another day's map. */
  private step(by: number): void {
    const { day } = this.spec;
    if (day === undefined || day + by < 1 || day + by > today()) return;
    this.hooks.choose(dailySpec(day + by));
    this.focus(by < 0 ? '[data-a=prev]' : '[data-a=next]');
  }

  /** The maps you kept. */
  private fillShelf(): void {
    const el = this.sheet.querySelector<HTMLElement>('.shelf')!;
    const list = savedMaps();
    if (list.length === 0) {
      el.innerHTML = `<p class="empty">${ICONS.mark}<b>Nothing saved yet</b>Press the bookmark on a map you like, and it will wait for you here.</p>`;
      return;
    }
    el.innerHTML = list.map((s, i) => {
      const r = resultOf(s);
      return `<button data-m="${i}" aria-pressed="${mapKey(s) === mapKey(this.spec)}"><canvas width="256" height="256"></canvas><b>${mapName(s.seed)}</b><span>${s.day ? `#${s.day}` : s.seed}<em>${r ? timeText(r.times[0]) : 'Not ridden'}</em></span></button>`;
    }).join('');
    const all = [...el.querySelectorAll<HTMLElement>('[data-m]')];
    this.pictures(all, list, el.parentElement!);
    all.forEach((b, i) => b.addEventListener('click', () => {
      this.shelf = false;
      this.pick(list[i]);
    }));
  }

  /** Pictures are painted when they scroll into view. */
  private pictures(buttons: HTMLElement[], list: MapSpec[], root: HTMLElement): void {
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        seen.unobserve(e.target);
        void this.hooks.picture(list[Number((e.target as HTMLElement).dataset.m)]).then((p) => paint(e.target.querySelector('canvas')!, p));
      }
    }, { root, rootMargin: '80px' });
    for (const b of buttons) seen.observe(b);
  }

  /** Keys that work while a menu is open. True if it was one. */
  key(code: string): boolean {
    if (code === 'KeyN' && this.page === 'home' && !this.shelf && this.spec.day === undefined) {
      this.hooks.sound('dice');
      this.hooks.choose({ seed: anySeed() });
    } else if (code === 'Escape' && this.page === 'finish') {
      if (!this.early) this.hooks.sound('back'), this.hooks.leave();
    } else if (code === 'Escape' && this.page === 'settings' && this.options.back()) return true;
    else if (code === 'Escape' && this.page !== this.base && !this.shop.opening) {
      this.hooks.sound('back');
      if (ROOMS.has(this.page)) this.shop.close();
      else this.show();
    } else return false;
    return true;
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
    const others = picksOn(this.spec).filter((p) => !p.me).length;
    return `<dl><div><dt>Your best</dt><dd>${r ? timeText(r.times[0]) : 'None yet'}</dd></div>
      <div><dt>${wayName(this.spec)}</dt><dd>${c ? timeText(c.roadTicks) : '…'}</dd></div>
      ${others ? `<div><dt>Ghosts</dt><dd>${others}</dd></div>` : ''}</dl>`;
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
    const over = this.sheet.querySelector<HTMLCanvasElement>('.trace');
    const mine = this.page === 'finish' ? this.done?.line : null;
    if (over && (mine ?? c.line)) trace(over, (mine ?? c.line)!, !!mine);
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
    pin(c.start, '#fff3dc', say('Start'));
    pin(c.goal, '#ffb534', say('Goal'));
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
    if (!this.open) return;
    if (this.page === 'shop') return this.shop.clock();
    if (this.page !== 'home') return;
    if (this.won.length) return this.showPrize();
    this.pit.tick();
    const el = this.sheet.querySelector('[data-clock]');
    if (!el) return;
    if (this.spec.day !== today()) return this.hooks.choose(dailySpec(today()));
    el.textContent = countdown();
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
    this.render('pause', `<header class="bar"><h2>Paused</h2><b class="run" data-run aria-label="Your time, still running"></b></header><div class="body">
        <div class="picture"><div class="frame"><canvas class="pic" width="640" height="640" role="img" aria-label="Where you are on the map"></canvas></div>${spec.day ? plate(spec.day) : ''}<div class="plaque"><h2>${mapName(spec.seed)}</h2></div></div>
        ${this.times()}
        <label class="opt">Ride against your best run<input type="checkbox" role="switch" data-a="ghost" ${this.settings.ghost ? 'checked' : ''}></label>
      </div><footer class="foot">
        <button class="btn main" data-a="play">${ICONS.play}Ride on</button>
        <button class="btn" data-a="restart">${ICONS.again}Restart</button><button class="btn" data-a="home">${ICONS.map}Change map</button>
        <button class="btn wide" data-a="menu" data-snd="none">${ICONS.home}Main menu</button>
      </footer>`);
    this.draw();
    this.on('play', () => this.hooks.play());
    this.on('restart', () => this.hooks.restart());
    this.on('home', () => this.hooks.leave());
    this.on('menu', () => this.goHome());
    this.sheet.querySelector('[data-a=ghost]')!.addEventListener('change', (e) => {
      this.settings.ghost = (e.target as HTMLInputElement).checked;
      this.save();
    });
    this.focus('.main');
  }

  // --- After a run ---
  /** The key or button that does this, for whatever is in your hands. */
  private cue(what: string): string {
    const { keys, pad } = this.settings.bindings;
    const { device, style } = this.input;
    if (device === 'touch') return '';
    if (device === 'pad') return padIcon(what === 'restart' ? pad.restart : 1, style);
    return `<kbd>${what === 'restart' ? keyName(keys.restart[0] || keys.restart[1]) : 'Esc'}</kbd>`;
  }
  private showFinish(): void {
    const f = this.done!;
    const { spec } = f;
    const diff = (than: number): string => {
      const d = f.ticks - than;
      return `<b class="${d < 0 ? 'up' : d > 0 ? 'off' : ''}">${d === 0 ? 'Same time' : `${d < 0 ? '−' : '+'}${timeText(Math.abs(d))}`}</b>`;
    };
    const record = !f.before || f.ticks < f.before;
    this.render('finish', `<header class="bar"><h2>${ICONS.flag}Finish</h2></header><div class="body two">
        <div class="picture"><div class="frame"><canvas class="pic" width="640" height="640" role="img" aria-label="The way you went"></canvas><canvas class="pic trace" width="640" height="640" aria-hidden="true"></canvas></div>${spec.day ? plate(spec.day) : ''}<div class="plaque"><h2>${mapName(spec.seed)}</h2></div></div>
        <section class="score"><div class="mytime${record ? ' record' : ''}"><time>${timeText(f.ticks)}</time><p>${f.note}</p></div>
          <ul class="versus">${f.before ? `<li><span>${record ? 'Your best before' : 'Your best'}</span><i>${timeText(f.before)}</i>${diff(f.before)}</li>` : ''}${f.ghosts.map((g) => `<li>${ICONS.ghost}<span translate="no">${esc(g.name)}</span><i>${timeText(g.ticks)}</i>${diff(g.ticks)}</li>`).join('')}</ul>
          ${f.quests.map((q) => `<p class="deed">${ICONS.flag}${q}</p>`).join('')}
          <h3 data-place>Leaderboard</h3><ol class="rows small"><li class="wait">Sending your time…</li></ol></section>
      </div><footer class="foot">
        <button class="btn main" data-a="restart"><span data-cue="restart">${this.cue('restart')}</span>Restart</button>
        <button class="btn" data-a="menu" data-snd="none"><span data-cue="menu">${this.cue('menu')}</span>Main menu</button><button class="btn" data-a="board">${ICONS.cup}Full leaderboard</button>
      </footer>`);
    this.draw();
    this.on('restart', () => this.early || this.hooks.restart());
    this.on('menu', () => this.early || this.goHome());
    this.on('board', () => this.early || this.showBoard(spec));
    if (this.input.device === 'pad') this.focus('.main');
    else (document.activeElement as HTMLElement | null)?.blur?.();
    void this.standings(f);
  }
  /** Where that puts you. */
  private async standings(f: Finished): Promise<void> {
    const rows = this.sheet.querySelector<HTMLElement>('.rows')!;
    const head = this.sheet.querySelector<HTMLElement>('[data-place]')!;
    const trouble = await f.sent;
    if (!rows.isConnected) return;
    if (!this.member) {
      head.insertAdjacentHTML('afterend', `<div class="guest-run"><p>This time doesn’t count on the leaderboard yet.</p><button class="btn" data-a="login">${ICONS.user}Log in to make it count</button></div>`);
      // The board notices that it doesn't have this time, and it is sent then.
      this.on('login', () => this.early || this.login('', () => {
        f.sent = Promise.resolve('');
        this.show();
      }));
    }
    const wait = (t: string): string => `<li class="wait">${t}</li>`;
    if (trouble) head.insertAdjacentHTML('afterend', `<p class="note">${esc(trouble)}</p>`);
    let b: Board;
    try {
      b = await board(f.spec, true);
    } catch {
      if (rows.isConnected) rows.innerHTML = trouble ? '' : wait('The leaderboard can’t be reached. Your time is saved here.');
      return;
    }
    if (!rows.isConnected) return;
    if (b.mine) head.innerHTML = `You are <b>number ${b.mine.rank}</b> of ${b.count}`;
    const paid = f.spec.day === today();
    rows.innerHTML = around(b).map(({ rank, row, gap }) => `${gap ? '<li class="gap" aria-hidden="true"></li>' : ''}<li class="${row.me ? 'me' : ''}"><b class="n${rank < 4 ? ` top${rank}` : ''}">${rank}</b>${rider(row.paint)}<span translate="no">${esc(row.name)}</span>${paid ? prizeTag(rank) : ''}<time>${timeText(row.ticks)}</time></li>`).join('')
      + (b.mine && !b.rows.some((r) => r.me) ? `<li class="gap" aria-hidden="true"></li><li class="me"><b class="n">${b.mine.rank}</b><span translate="no">${esc(this.settings.name)}</span><time>${timeText(b.mine.ticks)}</time></li>` : '')
      || wait('Nobody is on it yet.');
    // On a phone that would push your time off the screen.
    if (!matchMedia('(max-width: 760px), (max-height: 560px)').matches) rows.querySelector('.me')?.scrollIntoView({ block: 'nearest' });
  }

  // --- Leaderboard prizes ---
  private showPrize(): void {
    const p = this.won[0];
    this.render('prize', `<div class="won" style="--r:${['#f2960c', '#8f95a3', '#c97b43'][p.rank - 1] ?? '#2f8be6'}" role="status">
        <header>${p.rank < 4 ? `${['First', 'Second', 'Third'][p.rank - 1]} place!` : `Place ${p.rank}!`}</header><div class="cup">${ICONS.cup}<b>${p.rank}</b></div>
        <h2>${BOLT}${p.pay.toLocaleString()}</h2><p>Map #${p.day}, ${mapName(dailySpec(p.day).seed)}, is over, and you finished it in the top ten.</p>
        <footer class="foot"><button class="btn main" data-a="take" data-snd="none">Take it</button></footer></div>`);
    this.hooks.sound('done');
    this.on('take', () => {
      const from = this.sheet.querySelector('.cup')!.getBoundingClientRect();
      this.won.shift();
      this.show();
      this.reward(from, p.pay);
    });
    this.focus('.main');
  }

  /** Back to the leaderboard after a replay. */
  returnTo(spec: MapSpec): void {
    this.show('home');
    this.showBoard(spec);
  }

  /** Is this row's ghost out on the map? Your own best is a setting for every map. */
  private ghosted(spec: MapSpec, q: Row): boolean {
    return q.me && resultOf(spec)?.ghost ? this.settings.ghost : isPicked(spec, q.id);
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
    this.pictures(buttons, list, this.sheet.querySelector('.maps')!);
    buttons.forEach((b, i) => {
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
        <h2>${mapName(spec.seed)}</h2><p>${landText(spec.seed)}</p>
        <p>Your best: <b>${r ? timeText(r.times[0]) : 'none yet'}</b></p>
        <button class="btn main" data-a="go">${ICONS.play}Ride</button></div></div>
      ${spec.day === today() ? `<p class="prizes"><span>When this day ends, the first three win</span> ${PRIZES.slice(0, 3).map((p) => `${BOLT}${p.toLocaleString()}`).join(', ').replace(/, ([^,]*)$/, '<span> and </span>$1')}. <span>Places 4 to ${PRIZES.length} win</span> ${BOLT}${PRIZES[3]}</p>` : ''}
      <p class="haunts" role="status"></p><ol class="rows"><li class="wait">Loading times…</li></ol>`;
    el.querySelector('[data-a=go]')!.addEventListener('click', () => {
      this.pick(spec);
      this.hooks.play();
    });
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
    rows.innerHTML = b.rows.map((q, i) => `<li class="${q.me ? 'me' : ''}"><b class="n${i < 3 ? ` top${i + 1}` : ''}">${i + 1}</b>${rider(q.paint)}<span translate="no">${esc(q.name)}</span>${spec.day === today() ? prizeTag(i + 1) : ''}<time>${timeText(q.ticks)}</time><button class="haunt" data-g="${i}" data-snd="none" aria-pressed="${this.ghosted(spec, q)}" title="Ride against this ghost" aria-label="Ghost of ${esc(q.name)}">${ICONS.ghost}Ghost</button><button data-v="${i}" title="Watch this run" aria-label="Watch the run of ${esc(q.name)}">${ICONS.film}<span>Replay</span></button></li>`).join('') + (b.count > b.rows.length ? `<li class="wait">${b.count} riders in total${b.mine ? `, you are number ${b.mine.rank}` : ''}</li>` : '');
    const tally = el.querySelector<HTMLElement>('.haunts')!;
    const count = (full = false): void => {
      const n = picksOn(spec).length;
      tally.textContent = full ? `${MOST} ghosts is the most. Turn one off first.` : n ? `${n} of ${MOST} ghosts on this map` : `Pick up to ${MOST} ghosts to ride against`;
      tally.classList.toggle('full', full);
    };
    count();
    rows.querySelectorAll<HTMLElement>('[data-g]').forEach((x) => x.addEventListener('click', () => {
      const q = b.rows[Number(x.dataset.g)];
      const now = this.hooks.toggleGhost(spec, q);
      this.hooks.sound(now === 'full' ? 'lock' : now);
      x.setAttribute('aria-pressed', String(this.ghosted(spec, q)));
      count(now === 'full');
    }));
    rows.querySelectorAll<HTMLElement>('[data-v]').forEach((x) => x.addEventListener('click', () => {
      const text = x.querySelector('span')!;
      if (x.dataset.busy) return;
      x.dataset.busy = '1';
      text.textContent = 'Loading…';
      this.hooks.watch(spec, b.rows[Number(x.dataset.v)]).then(
        () => (text.textContent = 'Replay'),
        () => (text.textContent = 'Not available'),
      ).finally(() => delete x.dataset.busy);
    }));
  }

  private pick(spec: MapSpec): void {
    this.base = 'home';
    this.page = 'home';
    if (mapKey(spec) === mapKey(this.spec)) this.show('home');
    else this.hooks.choose(spec);
  }

  /** The controller button that does this: L1 and R1 turn to the next tab, Square presses the button it is drawn in. Only seen while a controller is in use. */
  padKey(button: 2 | 4 | 5): string {
    return `<i class="lr" data-lr="${button}" aria-hidden="true">${padIcon(button, this.input.style)}</i>`;
  }
  /** A controller is always on some button, so you can see where you are. */
  private settle(): void {
    const at = document.activeElement;
    if (this.input.device !== 'pad' || !this.open) return;
    if (this.root.contains(at) || this.corner.contains(at)) return this.mark();
    const go = ['.main:not([disabled])', '.tabs [aria-pressed=true]'].find((s) => this.sheet.querySelector(s));
    this.focus(go ?? '[tabindex="0"], .body button:not([disabled]), .body input, button:not([disabled])');
  }
  /** Show which button that is. */
  private mark(): void {
    const at = document.activeElement;
    if (at === this.here) return;
    this.here?.classList.remove('here');
    this.here = this.root.contains(at) || this.corner.contains(at) ? at : null; // never the game itself
    this.here?.classList.add('here');
  }
  /** Another device is in use, or another kind of controller. */
  device(): void {
    document.body.classList.toggle('on-pad', this.input.device === 'pad');
    for (const e of this.sheet.querySelectorAll<HTMLElement>('[data-cue]')) e.innerHTML = this.cue(e.dataset.cue!);
    for (const e of this.sheet.querySelectorAll<HTMLElement>('[data-lr]')) e.innerHTML = padIcon(Number(e.dataset.lr), this.input.style);
    this.settle();
  }

  /** L1 and R1: the tab beside the open one, and round again at the end. */
  private turnTab(by: number): void {
    // In the shop and the garage they go to the next thing, or along the room.
    if (PINNED.has(this.page)) {
      this.sheet.querySelector<HTMLButtonElement>(`[data-step="${by}"]`)?.click();
      if (this.page === 'rack') this.focus('.card[aria-pressed=true]');
      return;
    }
    const tabs = [...this.sheet.querySelectorAll<HTMLElement>('.tabs button, .kinds button')];
    const open = tabs.findIndex((t) => t.getAttribute('aria-pressed') === 'true');
    if (open < 0) return;
    tabs[(open + by + tabs.length) % tabs.length].click();
  }

  /** Controller: move to the nearest control in that direction. */
  private move(m: MenuMove, again = false): void {
    if (!this.open || this.early || m === 'slower' || m === 'faster') return;
    // The row of items waits for any button at all. Once it turns, only a real press ends it early.
    const any = this.sheet.querySelector<HTMLElement>('.anywhere');
    if (any && again) return;
    if (any) return void ((m === 'ok' || !any.classList.contains('going')) && any.click());
    if (m === 'square') return this.sheet.querySelector('[data-lr="2"]')?.closest('button')?.click();
    if (m === 'tabLeft' || m === 'tabRight') return this.turnTab(m === 'tabLeft' ? -1 : 1);
    const now = document.activeElement as HTMLElement | null;
    if (m === 'back') {
      if (this.page === 'settings' && this.options.back()) return;
      if (this.page !== 'home' && this.page !== 'pause') this.hooks.sound('back');
      if (ROOMS.has(this.page)) this.shop.close();
      else if (this.page !== this.base) this.show();
      else if (this.page === 'pause') this.hooks.play();
      else if (this.page === 'finish') this.hooks.leave();
      return;
    }
    const all = [this.root, this.corner].flatMap((r) => [...r.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), input, [tabindex="0"]')]).filter((e) => e.getClientRects().length > 0);
    if (!now || !all.includes(now)) {
      (this.sheet.querySelector<HTMLElement>('.main:not([disabled])') ?? all[0])?.focus({ focusVisible: true } as FocusOptions);
      return this.mark();
    }
    if (m === 'ok') return now.click();
    if (m === 'left' || m === 'right') {
      const d = m === 'left' ? -1 : 1;
      if (stepChoice(now, d)) return;
      if (now instanceof HTMLInputElement && now.type === 'range') {
        now.value = String(Number(now.value) + d * Number(now.step));
        return void now.dispatchEvent(new Event('input', { bubbles: true }));
      }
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
      // In the settings every line is a stop, however far apart a slider and a switch lie.
      const s = along + Math.abs(x * dy + y * dx) * (dy !== 0 && el.closest('.opts') ? 0.02 : 2.5);
      if (s < score) (score = s), (best = el);
    }
    // Holding a direction runs to the end of the items and stops there. Leaving them takes a new push.
    if (again && now.closest('.card') && !best?.closest('.card')) return;
    if (best) this.hooks.sound('hover');
    best?.focus({ focusVisible: true } as FocusOptions);
    best?.scrollIntoView({ block: 'nearest' });
    this.mark();
  }

  private save(): void {
    saveSettings(this.settings);
    this.numbers();
    this.hooks.changed();
  }

  /** Control hints for whichever device was used last. */
  hints(): string {
    const { keys, pad } = this.settings.bindings;
    const st = this.input.style;
    const line = (icons: string, text: string): string => `<div>${icons}<span>${text}</span></div>`;
    if (this.input.device === 'pad') {
      const stick = stickIcon(this.settings.swapSticks ? 'R' : 'L');
      const flips = this.settings.stickFlips;
      return [
        line(padIcon(pad.forward, st) + stick, 'Throttle and steer'),
        line(padIcon(pad.jump, st), 'Jump'),
        ...(flips === 'off' ? [] : [line(`${stick}<b>${flips === 'push' ? '↑' : '↓'}</b>`, 'In the air: front flip'), line(`${stick}<b>${flips === 'push' ? '↓' : '↑'}</b>`, 'In the air: backflip')]),
        ...(pad.frontflip < 0 ? [] : [line(padIcon(pad.frontflip, st), pad.frontflip === pad.jump ? 'Again in the air, hold: front flip' : 'In the air, hold: front flip')]),
        ...(pad.backflip < 0 ? [] : [line(padIcon(pad.backflip, st), pad.backflip === pad.jump ? 'Again in the air, hold: backflip' : 'In the air, hold: backflip')]),
        line(padIcon(pad.drift, st), 'Drift: hold while steering'),
        line(padIcon(pad.boost, st), 'Boost, filled by flips'),
        line(padIcon(pad.back, st), 'Brake'),
        line(padIcon(pad.camera, st), 'Chase or free camera'),
        line(padIcon(pad.nearer, st) + padIcon(pad.farther, st), 'Camera closer or farther'),
        line(padIcon(pad.restart, st), 'Restart'),
      ].join('');
    }
    const k = (a: Action): string => `<kbd>${keyName(keys[a][0] || keys[a][1])}</kbd>`;
    const again = (a: Action): string => (keys[a][0] && keys.jump.includes(keys[a][0]) ? 'Again in' : 'In');
    return [
      line(k('forward') + k('left') + k('right'), 'Throttle and steer'),
      line(k('jump'), 'Jump'),
      line(k('frontflip'), `${again('frontflip')} the air, hold: front flip`),
      line(k('backflip'), `${again('backflip')} the air, hold: backflip`),
      line(k('drift'), 'Drift: hold while steering'),
      line(k('boost'), 'Boost, filled by flips'),
      line(k('back'), 'Brake'),
      line(k('camera'), 'Chase or free camera'),
      line('<kbd>Wheel</kbd>', 'Camera closer or farther'),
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
