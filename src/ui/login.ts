import type { Account } from '../account';
import type { Page } from './menu';

/** What this window needs from the menu around it. */
export interface Frame {
  readonly sheet: HTMLElement;
  readonly page: Page;
  render(page: Page, html: string): void;
  on(name: string, f: () => void): void;
  focus(selector: string): void;
  show(): void;
}
type Step = 'start' | 'login' | 'new' | 'forgot' | 'code';

const G = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285f4" d="M23 12.300c0-.800-.100-1.600-.200-2.300H12v4.500h6.200a5.300 5.300 0 0 1-2.300 3.500v2.900h3.700c2.200-2 3.400-5 3.400-8.600z"/><path fill="#34a853" d="M12 23.500c3.100 0 5.700-1 7.600-2.800l-3.700-2.900c-1 .700-2.300 1.100-3.900 1.100-3 0-5.500-2-6.400-4.700H1.800v3A11.500 11.500 0 0 0 12 23.500z"/><path fill="#fbbc05" d="M5.600 14.200a6.900 6.900 0 0 1 0-4.400v-3H1.800a11.500 11.500 0 0 0 0 10.300z"/><path fill="#ea4335" d="M12 5.100c1.700 0 3.200.600 4.400 1.700l3.300-3.300A11.500 11.500 0 0 0 1.800 6.800l3.800 3C6.500 7.100 9 5.100 12 5.100z"/></svg>';
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Logging in, or making an account: with Google, or with an email address and a password. */
export class Login {
  private step: Step = 'start';
  private email = '';
  private password = '';
  /** What the code is for. */
  private kind: 'new' | 'reset' = 'new';
  private test = '';
  private then: () => void = () => {};
  private busy = false;

  constructor(private readonly menu: Frame, private readonly account: Account, private readonly icons: { mail: string; close: string; back: string; cup: string; box: string; brush: string }, private readonly logo: string) {}

  /** `why` is one line about what it is needed for, `then` where to go on afterwards, or if you don't. */
  open(why = '', then: () => void = () => this.menu.show()): void {
    this.then = then;
    this.password = '';
    this.busy = false;
    this.show('start', why);
  }

  private show(step: Step, note = ''): void {
    const { menu, icons } = this;
    this.step = step;
    menu.render('login', `<aside class="why">${this.logo}<h2>Get on the board</h2><ul><li>${icons.cup}<span>Your times count on the leaderboard</span></li><li>${icons.box}<span>You can open boxes</span></li><li>${icons.brush}<span>Your Bikles and items on every device</span></li></ul></aside>
      <section class="door"><button class="x" data-a="shut" data-snd="back" aria-label="Close">${icons.close}</button>${this.inside(step)}<p class="note" role="status">${esc(note)}</p></section>`);
    menu.on('shut', () => this.then());
    menu.on('google', () => {
      if (this.account.google) this.account.withGoogle();
      else this.say('Google login isn’t set up yet.');
    });
    menu.on('step', () => this.show(step === 'start' || step === 'new' || step === 'forgot' ? 'login' : 'start'));
    menu.on('start', () => this.show('start'));
    menu.on('new', () => (this.keep(), this.show('new')));
    menu.on('forgot', () => (this.keep(), this.show('forgot')));
    menu.on('again', () => void this.send());
    menu.sheet.querySelector('form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.keep();
      void this.go();
    });
    menu.focus(step === 'start' ? '[data-a=google], [data-a=step]' : step === 'code' ? '[name=code]' : this.email ? '[name=password]' : '[name=email]');
  }

  private inside(step: Step): string {
    const { account, icons } = this;
    const back = `<button type="button" class="link" data-a="start">${icons.back}Other ways to log in</button>`;
    const email = `<label>Email<input type="email" name="email" autocomplete="username" maxlength="254" spellcheck="false" required value="${esc(this.email)}"></label>`;
    const pass = (label: string, what: string): string => `<label>${label}<input type="password" name="password" autocomplete="${what}" ${what === 'new-password' ? 'minlength="8" ' : ''}maxlength="200" required value="${what === 'new-password' ? esc(this.password) : ''}">${what === 'new-password' ? '<small>At least 8 characters</small>' : ''}</label>`;
    if (step === 'start') {
      // Where the game is made both are shown, set up or not.
      const ways = [account.google || account.test ? `<button class="btn" data-a="google">${G}Continue with Google</button>` : '', account.mail ? `<button class="btn" data-a="step">${icons.mail}Continue with email</button>` : ''].join('');
      return `<h2>Log in</h2><p>Or create a new account.</p>${ways || '<p>Logging in isn’t possible right now. Try again later.</p>'}`;
    }
    if (step === 'login') return `<h2>Log in</h2><form>${email}${pass('Password', 'current-password')}<button class="btn main">Log in</button></form><button class="btn" data-a="new">Create a new account</button><button class="link" data-a="forgot">Forgot your password?</button>${back}`;
    if (step === 'new') return `<h2>Create a new account</h2><form>${email}${pass('Choose a password', 'new-password')}<button class="btn main">Create account</button></form><button class="link" data-a="step">I already have an account</button>${back}`;
    if (step === 'forgot') return `<h2>Set a new password</h2><form>${email}${pass('New password', 'new-password')}<button class="btn main">Send me a code</button></form>${back}`;
    return `<h2>Check your email</h2>${this.test ? `<p class="test"><span>Test mode, no email is sent. Your code is</span> <b translate="no">${esc(this.test)}</b></p>` : `<p><span>We sent an email to</span> <b translate="no">${esc(this.email)}</b></p>`}
      <form><label>Code<input type="text" class="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required></label><button class="btn main">Confirm</button></form><button class="link" data-a="again">Send a new code</button>${back}`;
  }

  /** Remembers what was typed, from one step to the next. */
  private keep(): void {
    const v = (n: string): string | undefined => this.menu.sheet.querySelector<HTMLInputElement>(`[name=${n}]`)?.value;
    this.email = v('email')?.trim() ?? this.email;
    this.password = v('password') ?? this.password;
  }
  private say(text: string): void {
    const el = this.menu.sheet.querySelector('.door .note');
    if (el) el.textContent = text;
  }

  private async go(): Promise<void> {
    if (this.step === 'new' || this.step === 'forgot') {
      this.kind = this.step === 'new' ? 'new' : 'reset';
      return this.send();
    }
    const code = this.menu.sheet.querySelector<HTMLInputElement>('[name=code]')?.value ?? '';
    await this.wait(async () => {
      const { account, email, password } = this;
      await (this.step === 'login' ? account.login(email, password) : this.kind === 'new' ? account.join(email, password, code) : account.reset(email, password, code));
      this.password = '';
      if (this.menu.page === 'login') this.then();
    });
  }
  private send(): Promise<void> {
    return this.wait(async () => {
      this.test = await this.account.code(this.kind, this.email);
      if (this.menu.page === 'login') this.show('code', this.step === 'code' ? 'A new code is on its way.' : '');
    });
  }
  /** One thing at a time, and what went wrong is said below. */
  private async wait(f: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.say('');
    const main = this.menu.sheet.querySelector<HTMLButtonElement>('.door .main');
    if (main) main.disabled = true;
    try {
      await f();
    } catch (e) {
      const { name, message } = e as Error;
      this.say(e instanceof TypeError || name === 'TimeoutError' ? 'The server can’t be reached. Try again in a moment.' : message);
    }
    this.busy = false;
    if (main) main.disabled = false;
  }
}
