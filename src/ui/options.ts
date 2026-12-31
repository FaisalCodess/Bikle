import { ACTIONS, ACTION_NAMES, NO_BUTTON, canShare, defaultBindings, keyName, padIcon, refuseKey, stickIcon, type Action } from '../input/bindings';
import type { Input, Push } from '../input/input';
import { install, installHelp, installState, onInstall } from '../install';
import { defaults, type Settings } from '../settings';
import { LANGS } from '../lang/lang';
import { ZOOMS } from '../render/camera';
import { choose, foldAll, wireChoices, type Choice } from './choose';
import { nameOf, type Menu } from './menu';

const TABS = ['General', 'Display', 'Audio', 'Controls'] as const;
export type OptionTab = (typeof TABS)[number];

const list = (o: Record<string, string>): Choice[] => Object.entries(o).map(([value, label]) => ({ value, label }));
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const percent = (v: number): string => `${Math.round(v * 100)}%`;

/** How the number of a slider reads. */
const READS: Partial<Record<keyof Settings, (v: number) => string>> = { fov: (v) => `${v}°`, zoom: (v) => `${v} of ${ZOOMS.length}` };

const LEVELS = { match: 'Match quality' };
/** What there is to choose between, for every setting that is a choice. */
const CHOICES = {
  lang: list({ auto: 'Same as the browser', ...LANGS }),
  units: list({ kmh: 'km/h', mph: 'mph' }),
  hints: list({ start: 'At the start', always: 'Always', off: 'Never' }),
  quality: list({ auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' }),
  shadows: list({ ...LEVELS, off: 'Off', low: 'Low', medium: 'Medium', high: 'High' }),
  reach: list({ ...LEVELS, near: 'Near', medium: 'Medium', far: 'Far', most: 'As far as it goes' }),
  grass: list({ ...LEVELS, off: 'Off', thin: 'Thin', thick: 'Thick' }),
  // Numbers would jump to the front of the list, so this one is written out.
  sharpness: [['match', 'Match quality'], ['0.5', '50%'], ['0.65', '65%'], ['0.8', '80%'], ['1', '100%'], ['1.5', '150%']].map(([value, label]) => ({ value, label })),
  frames: [['screen', 'Match the screen'], ['none', 'Uncapped'], ...[30, 45, 60, 75, 90, 100, 120, 144, 165, 180, 200, 240, 360].map((n) => [String(n), `${n} FPS`])].map(([value, label]) => ({ value, label })),
  dirt: list({ off: 'Off', less: 'Less', full: 'Full' }),
  camera: list({ chase: 'Chase', free: 'Free look' }),
  steering: list({ gentle: 'Gentle', normal: 'Normal', direct: 'Direct' }),
  stickFlips: list({ push: 'Push', pull: 'Pull', off: 'Off' }),
} satisfies Partial<Record<keyof Settings, Choice[]>>;
type Chosen = keyof typeof CHOICES;
type Slid = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type Switched = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const isFlip = (a: Action): boolean => a === 'frontflip' || a === 'backflip';

/** The settings, in four tabs. */
export class Options {
  private tab: OptionTab = 'General';
  private sure = false;

  constructor(private readonly menu: Menu, private readonly settings: Settings, private readonly input: Input, private readonly save: () => void, private readonly sound: () => void) {
    onInstall(() => this.menu.page === 'settings' && this.tab === 'General' && this.show());
    document.addEventListener('fullscreenchange', () => this.menu.page === 'settings' && this.tab === 'General' && this.show());
  }

  show(tab = this.tab, note = ''): void {
    const { menu } = this;
    const body = menu.page === 'settings' && tab === this.tab ? menu.sheet.querySelector('.body') : null;
    const scroll = body?.scrollTop ?? 0;
    const was = TABS.indexOf(this.tab);
    const at = TABS.indexOf(tab);
    const focus = body?.contains(document.activeElement) ? this.nameOfFocus() : '';
    this.tab = tab;
    if (tab !== 'General') this.sure = false;
    const page = { General: () => this.general(), Display: () => this.display(), Audio: () => this.audio(), Controls: () => this.controls(note) }[tab]();
    menu.render('settings', `${menu.bar('Settings')}<nav class="tabs four" style="--from:${was};--to:${at}"><i class="knob"></i>${menu.padKey(4)}${TABS.map((t) => `<button data-tab="${t}" data-snd="tab" aria-pressed="${t === tab}">${t}</button>`).join('')}${menu.padKey(5)}</nav><div class="body opts">${page}</div>`);
    menu.sheet.querySelector('.body')!.scrollTop = scroll;
    if (focus) menu.focus(focus);
    menu.on('back', () => menu.show());
    menu.sheet.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.tab === this.tab) return;
      this.show(b.dataset.tab as OptionTab);
      menu.focus(`[data-tab=${this.tab}]`);
    }));
    this.wire();
  }
  /** Finds the control in use again after the page was written anew. */
  private nameOfFocus(): string {
    const d = (document.activeElement as HTMLElement).dataset;
    for (const k of ['s', 'c', 'a', 'p'] as const) if (d[k]) return `[data-${k}="${d[k]}"]`;
    return d.k ? `[data-k="${d.k}"][data-i="${d.i}"]` : '';
  }

  // --- One line each ---
  private line(label: string, note: string, control: string, tag = 'label'): string {
    return `<${tag} class="opt"><span>${label}${note ? `<small>${note}</small>` : ''}</span>${control}</${tag}>`;
  }
  private turn(key: Switched, label: string, note = ''): string {
    return this.line(label, note, `<input type="checkbox" role="switch" data-s="${key}" ${this.settings[key] ? 'checked' : ''}>`);
  }
  private slide(key: Slid, label: string, min: number, max: number, step: number, note = ''): string {
    const say = READS[key] ?? percent;
    const v = this.settings[key];
    return this.line(label, note, `<span class="slide"><input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-s="${key}" style="--k:${(v - min) / (max - min)}"><output>${say(v)}</output></span>`);
  }
  private pick(key: Chosen, label: string, note = ''): string {
    const html = choose(key, label, CHOICES[key], String(this.settings[key]));
    const fan = html.indexOf('<div class="fan"');
    return fan < 0 ? this.line(label, note, html, 'div') : this.line(label, note, html.slice(0, fan), 'div').replace(/<\/div>$/, '') + `${html.slice(fan)}</div>`;
  }

  // --- The tabs ---
  private general(): string {
    const s = this.settings;
    const state = installState();
    const full = document.fullscreenElement !== null;
    return `<h3>You</h3>
      ${this.line('Name on the leaderboard', '', `<input type="text" data-s="name" maxlength="16" autocomplete="off" spellcheck="false" value="${esc(s.name)}">`)}
      ${this.menu.member ? this.line('Logged in', this.menu.email, '<button class="btn" data-a="logout">Log out</button>', 'div') : this.line('You ride as a guest', 'Log in to be on the leaderboard and to open boxes', '<button class="btn" data-a="login">Log in</button>', 'div')}
      ${this.pick('lang', 'Language')}
      <h3>The game</h3>
      ${state === 'app' ? '' : this.line('Install as an app', state === 'installed' ? 'Installed. You will find it beside your other apps.' : state === 'ready' ? 'A window of its own, and an icon to start it with' : installHelp(), state === 'ready' ? '<button class="btn" data-a="install">Install</button>' : '', 'div')}
      ${document.fullscreenEnabled ? this.line('Full screen', '', `<button class="btn" data-a="full">${full ? 'Leave' : 'Go'}</button>`, 'div') : ''}
      ${this.pick('units', 'Speed in')}
      ${this.pick('hints', 'Show the controls while riding')}
      ${this.turn('quick', 'Quick restart', 'After water or a crash, back to the start at once')}
      <h3>Ghosts</h3>
      ${this.turn('ghost', 'Ride against your best run')}
      ${this.turn('names', 'Names over ghosts')}
      <h3>Start over</h3>
      ${this.line('All settings back to how they were', 'Your name, times, Bikles and items stay', `<button class="btn${this.sure ? ' hot' : ''}" data-a="reset-all">${this.sure ? 'Sure?' : 'Reset'}</button>`, 'div')}`;
  }
  private display(): string {
    return `<h3>Graphics</h3>
      ${this.pick('quality', 'Quality', 'Auto goes down a step when your machine can’t keep up')}
      ${this.pick('shadows', 'Shadows')}
      ${this.pick('reach', 'Render distance')}
      ${this.pick('grass', 'Grass')}
      ${this.pick('sharpness', 'Resolution', 'Lower is faster, higher is sharper')}
      <h3>Frames</h3>
      ${this.pick('frames', 'Frame limit')}
      ${this.turn('showFps', 'Show FPS')}
      <h3>View</h3>
      ${this.slide('fov', 'Field of view', 50, 95, 1)}
      ${this.turn('rush', 'Wider with speed', 'The view opens up as you go faster')}
      ${this.turn('shake', 'Camera shake')}
      ${this.turn('motionBlur', 'Motion blur', 'Needs medium or high quality')}
      <h3>Particles</h3>
      ${this.turn('specks', 'In the air', 'Snow, leaves, petals and sparks')}
      ${this.pick('dirt', 'Dirt off the wheels')}
      <h3>On the screen</h3>
      ${this.slide('hud', 'Size', 0.7, 1.5, 0.05)}
      ${this.turn('minimap', 'Minimap')}
      ${this.turn('goalTag', 'Goal marker')}`;
  }
  private audio(): string {
    const v = (key: Slid, label: string, note = ''): string => this.slide(key, label, 0, 1, 0.05, note);
    return `<h3>Everything</h3>
      ${v('volume', 'Volume')}
      ${this.turn('background', 'Keep the music on in other tabs')}
      <h3>Music</h3>
      ${this.turn('musicOn', 'Music')}
      ${v('music', 'Music volume')}
      <h3>Riding</h3>
      ${v('engine', 'Engine')}
      ${v('effects', 'Landings, crashes, flips')}
      ${v('wind', 'Wind')}
      <h3>Menus</h3>
      ${v('buttons', 'Buttons')}`;
  }
  /** What does it on a controller: for a flip that is the stick, a button, or both. */
  private onPad(a: Action): string {
    const { bindings, stickFlips, swapSticks } = this.settings;
    const button = bindings.pad[a];
    if (!isFlip(a) || stickFlips === 'off') return padIcon(button, this.input.style);
    return `${stickIcon(swapSticks ? 'R' : 'L')}<b>${(a === 'frontflip') === (stickFlips === 'push') ? '↑' : '↓'}</b>${button < 0 ? '' : padIcon(button, this.input.style)}`;
  }
  private controls(note: string): string {
    const { bindings } = this.settings;
    return `<h3>Keys and buttons</h3><p class="note" role="status">${note || 'Pick a box, then press the key, mouse button or controller button you want. For a flip you can also push the stick.'}</p>
      <div class="bind head"><span></span><span>Key</span><span>Second key</span><span>Controller</span></div>
      ${ACTIONS.map((a) => `<div class="bind"><span>${ACTION_NAMES[a]}</span>
          <button data-k="${a}" data-i="0">${keyName(bindings.keys[a][0])}</button>
          <button data-k="${a}" data-i="1">${keyName(bindings.keys[a][1])}</button>
          <button data-p="${a}">${this.onPad(a)}</button></div>`).join('')}
      <div class="row"><button class="btn" data-a="reset">Reset controls</button></div>
      <p class="note calm">Jump and a flip can share a button: press it once to jump, then again in the air and hold it to flip.</p>
      <h3>Camera</h3>
      ${this.pick('camera', 'Camera', 'Chase stays behind you. Free is turned by you.')}
      ${this.slide('zoom', 'Distance', 1, ZOOMS.length, 1, 'The mouse wheel does this too while you ride')}
      ${this.slide('lookSpeed', 'Mouse look speed', 0.3, 2.5, 0.1)}
      ${this.slide('padLook', 'Stick look speed', 0.3, 2.5, 0.1)}
      ${this.turn('invertY', 'Invert up and down')}
      <h3>Controller</h3>
      ${this.slide('deadzone', 'Deadzone', 0.02, 0.5, 0.01, 'Make it bigger if the bike steers on its own')}
      <div class="sticks" aria-hidden="true">${'<div><i class="dead"></i><b></b></div>'.repeat(2)}<p></p></div>
      ${this.pick('steering', 'Steering', 'How much a small push of the stick turns')}
      ${this.pick('stickFlips', 'Front flip with the stick', 'The other way is a backflip')}
      ${this.turn('swapSticks', 'Swap the sticks')}
      ${this.turn('vibration', 'Vibration')}
      ${this.slide('rumble', 'Vibration strength', 0.1, 1, 0.05)}`;
  }

  private wire(): void {
    const { menu, settings: s, input } = this;
    const { sheet } = menu;
    const set = (key: string, v: unknown): void => {
      (s as unknown as Record<string, unknown>)[key] = v;
      this.save();
    };
    sheet.querySelectorAll<HTMLInputElement>('[data-s]').forEach((el) => el.addEventListener('input', () => {
      const key = el.dataset.s as keyof Settings;
      if (el.type === 'text') return set(key, nameOf(el.value) || s.name);
      if (el.type === 'checkbox') set(key, el.checked);
      else {
        const v = Number(el.value);
        el.style.setProperty('--k', String((v - Number(el.min)) / (Number(el.max) - Number(el.min))));
        el.nextElementSibling!.textContent = (READS[key] ?? percent)(v);
        set(key, v);
      }
      if (key === 'vibration' || key === 'rumble') input.vibrate(0.7, 0.7, 140);
    }));
    wireChoices(sheet, (key, value) => {
      this.sound();
      set(key, value !== '' && !Number.isNaN(Number(value)) ? Number(value) : value);
    });
    menu.on('install', () => void install());
    menu.on('login', () => menu.login('', () => this.show()));
    menu.on('logout', () => void menu.logout());
    menu.on('full', () => menu.toggleFull());
    menu.on('reset', () => {
      s.bindings = defaultBindings();
      s.stickFlips = defaults().stickFlips;
      this.save();
      this.show('Controls', 'Controls are back to the defaults.');
    });
    menu.on('reset-all', () => {
      if (!this.sure) {
        this.sure = true;
        return this.show();
      }
      this.sure = false;
      const { name, paint } = s;
      Object.assign(s, defaults(), { name, paint });
      this.save();
      this.show();
    });
    sheet.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => b.addEventListener('click', () => this.listenKey(b, b.dataset.k as Action, Number(b.dataset.i) as 0 | 1)));
    sheet.querySelectorAll<HTMLElement>('[data-p]').forEach((b) => b.addEventListener('click', () => this.listenPad(b, b.dataset.p as Action)));
    const view = sheet.querySelector<HTMLElement>('.sticks');
    if (view) this.watch(view);
  }

  /** The sticks as they are held right now, against the deadzone. */
  private watch(view: HTMLElement): void {
    const pots = [...view.querySelectorAll<HTMLElement>('div')];
    const text = view.querySelector('p')!;
    let said = '';
    const draw = (): void => {
      if (!view.isConnected) return;
      requestAnimationFrame(draw);
      const { sticks, padConnected } = this.input;
      const { deadzone } = this.settings;
      view.classList.toggle('off', !padConnected);
      view.style.setProperty('--dead', String(deadzone));
      pots.forEach((p, i) => {
        const [x, y] = [sticks[i * 2], sticks[i * 2 + 1]];
        p.style.setProperty('--x', x.toFixed(3));
        p.style.setProperty('--y', y.toFixed(3));
        p.classList.toggle('live', Math.abs(x) >= deadzone || Math.abs(y) >= deadzone);
      });
      const say = padConnected ? 'Let go of both sticks: the dots should stay inside the dark squares.' : 'Connect a controller to see its sticks here.';
      if (said !== say) text.textContent = said = say;
    };
    draw();
  }

  /** Something was open on top of the page, and now it isn't. */
  back(): boolean {
    return foldAll(this.menu.sheet);
  }

  // --- Changing a key or a button ---
  private listenKey(b: HTMLElement, action: Action, slot: 0 | 1): void {
    b.classList.add('wait');
    b.textContent = 'Press…';
    const { keys } = this.settings.bindings;
    const say = (note: string): void => this.show('Controls', note);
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
      if (no) return say(no);
      if (code === 'Backspace') {
        keys[action][slot] = '';
        this.save();
        return say(`${ACTION_NAMES[action]}: cleared that key.`);
      }
      // A key does one thing: take it away from whatever had it.
      let moved = '';
      for (const a of ACTIONS) for (const i of [0, 1] as const) if (keys[a][i] === code && !(a === action && i === slot) && !canShare(a, action)) {
        keys[a][i] = '';
        moved = ` It was on “${ACTION_NAMES[a]}”.`;
      }
      keys[action][slot] = code;
      this.save();
      say(`${ACTION_NAMES[action]} is now ${keyName(code)}.${moved}`);
    };
    this.input.capture = (code, button, push) => {
      if (code !== null) return done(code);
      // The box was meant for a key, but whoever answers with the controller wants it there.
      if (this.takePad(action, button, push)) removeEventListener('pointerdown', mouse, true);
    };
    // The click that opened this has already been through pointerdown, so this only sees the next one.
    addEventListener('pointerdown', mouse, true);
  }

  private listenPad(b: HTMLElement, action: Action): void {
    if (!this.input.padConnected) return this.show('Controls', 'Connect a controller and press any button on it first.');
    b.classList.add('wait');
    b.textContent = '…';
    this.input.capture = (code, button, push) => {
      if (code === null) return void this.takePad(action, button, push);
      this.input.capture = null;
      this.show('Controls', 'Nothing changed.');
    };
  }

  /** Puts an action on what was pressed or pushed on the controller. False if that wasn't an answer yet. */
  private takePad(action: Action, button: number, push?: Push): boolean {
    const { settings: s, input } = this;
    const say = (note: string): true => {
      input.capture = null;
      this.show('Controls', note);
      return true;
    };
    if (push) {
      if (!isFlip(action)) return say(action === 'left' || action === 'right' ? 'The stick always steers. Pick a button to steer with as well.' : 'Only flips can go on a stick. Pick a button for this one.');
      if (push.way === 'side') return false; // that way it steers
      if (push.stick !== (s.swapSticks ? 1 : 0)) return say('Flips go on the stick you steer with.');
      s.stickFlips = (action === 'frontflip') === (push.way === 'forward') ? 'push' : 'pull';
      this.save();
      return say(s.stickFlips === 'push' ? 'Stick forward is now the front flip, and back is the backflip.' : 'Stick back is now the front flip, and forward is the backflip.');
    }
    const { pad } = s.bindings;
    const old = pad[action];
    // The same button again takes it off, for a flip that you only want on the stick.
    if (old === button && isFlip(action)) {
      pad[action] = NO_BUTTON;
      this.save();
      return say(`${ACTION_NAMES[action]}: cleared that button.`);
    }
    for (const a of ACTIONS) if (a !== action && pad[a] === button && !canShare(a, action)) pad[a] = old;
    pad[action] = button;
    this.save();
    return say(`${ACTION_NAMES[action]} is set.`);
  }
}
