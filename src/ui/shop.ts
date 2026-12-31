import { DEALS, priceText, type Deal } from '../deals';
import { stickIcon } from '../input/bindings';
import type { Account } from '../account';
import { BOX, BOXES, ITEMS, RARITIES, RARITY_COLOUR, SLOTS, SLOT_NAMES, itemOf, type BoxKind, type Drop, type Item, type Rarity, type Slot } from '../items';
import { today } from '../gen/spec';
import { PRICE, wares } from '../market';
import { hush, pay, pending } from '../pay';
import type { Place, Room } from '../render/room';
import { picture } from '../render/studio';
import type { UiName } from '../audio/ui';
import type { Wallet } from '../wallet';
import type { Page } from './menu';
import { countdown } from './pit';
import { reel } from './reel';

/** What the garage and the boxes need from the menu around them. */
export interface Shell {
  readonly sheet: HTMLElement;
  readonly open: boolean;
  readonly page: Page;
  render(page: Page, html: string): void;
  bar(text: string): string;
  padKey(button: 2 | 4 | 5): string;
  on(name: string, f: () => void): void;
  focus(selector: string): void;
  show(): void;
  /** Is somebody logged in? */
  readonly member: boolean;
  login(why?: string, then?: () => void): void;
  /** Which device is in use. */
  readonly using: 'keyboard' | 'pad' | 'touch';
  sound(name: UiName, rate?: number): void;
  /** The purse has changed. */
  counted(): void;
  /** Starts the clocks on a new page. */
  tick(): void;
  /** Bikles fly from here into the purse. */
  reward(from: DOMRect, n: number): void;
}
export interface ShopHooks {
  wallet: Wallet;
  account: Account;
  /** Put what you wear on the bike in the menu. */
  dress(): void;
  /** The shop, the box store and the garage in 3D. Built when it is first asked for. */
  room(): Room;
  /** Ends when the game draws smoothly again. */
  settled(): Promise<void>;
  /** Open it. Ends when the lid comes up. */
  unbox(): Promise<void>;
  /** Stop drawing the room for a while, so that all of the computer is there for the row of items. */
  still(on: boolean): void;
  /** This one comes out of it. */
  cheer(item: Item): void;
}

export const BOLT = '<svg class="nut" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.300 2.500h9.400L21.500 12l-4.800 9.500H7.300L2.500 12z" fill="#ffb534" stroke="#241a2a" stroke-width="2.200" stroke-linejoin="round"/><circle cx="12" cy="12" r="4" fill="#fff3dc" stroke="#241a2a" stroke-width="2.200"/></svg>';
const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.500" width="14" height="10" rx="2.500" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.600"/></svg>';
const TICK = '<svg class="lock tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const crate = (side: string, strap: string, lock: string): string => `<svg class="crate" viewBox="0 0 48 44" aria-hidden="true"><g stroke="#241a2a" stroke-width="2.400" stroke-linejoin="round"><rect x="6" y="17" width="36" height="23" rx="2" fill="${side}"/><path d="M7 7h34l4 10H3z" fill="${side}"/><path d="M10 7h6l-1.500 33h-6zM32 7h6l1.500 33h-6z" fill="${strap}"/><rect x="19.500" y="13" width="9" height="11" rx="2" fill="${lock}"/></g></svg>`;
const CRATES: Record<BoxKind, string> = { daily: crate('#d39a66', '#ff6a2b', '#ffc224'), rare: crate('#2f7fe0', '#dfeaf6', '#ffd24a'), legendary: crate('#6b38b0', '#ffbe2e', '#ff4f81') };
const boxes = (d: Deal): string => `${d.chests} ${d.chest} ${d.chests > 1 ? 'boxes' : 'box'}`;
const pile = (d: Deal): string => `<div class="pile" aria-hidden="true">${Array.from({ length: [3, 3, 5, 7, 10][DEALS.indexOf(d)] }, (_, i) => `<i style="--i:${i}">${BOLT}</i>`).join('')}<b>${Array.from({ length: Math.min(3, d.chests) }, () => CRATES[d.chest]).join('')}</b></div>`;
const chip = (i: Item): string => `<i class="rar" style="--r:${RARITY_COLOUR[i.rarity]}">${title(i.rarity)}</i>`;
const title = (s: string): string => s[0].toUpperCase() + s.slice(1);

/** What went wrong on the way to the server. */
const why = (e: unknown): string => (e instanceof TypeError || (e as Error).name === 'TimeoutError' ? 'The server can’t be reached. Try again in a moment.' : (e as Error).message);
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Pages that are a place you stand in, not a window. */
export const ROOMS: ReadonlySet<Page> = new Set(['shop', 'ware', 'deals', 'boxes', 'inside', 'garage', 'rack']);
/** Those whose buttons hang on the things in it. */
export const PINNED: ReadonlySet<Page> = new Set(['shop', 'ware', 'deals', 'garage', 'rack']);
/** What the shopkeeper has to say about it. */
const SAYS: Record<Rarity, string> = {
  common: 'Simple. Solid. Does the job.', rare: 'Good eye. Not many of those around.', epic: 'Now that turns heads.', legendary: 'Careful, that one is a legend.', mythic: 'I almost kept this for myself.',
};

/** The garage, the shop and the box store. */
export class Shop {
  private slot: Slot = 'model';
  private kind: BoxKind = 'daily';
  private busy = false;
  private paying = false;

  /** The item looked at up close, the ones beside it, and where they are from. */
  private look: { items: Item[]; at: number; from: 'shop' | 'inside' } = { items: [], at: 0, from: 'shop' };

  constructor(private readonly menu: Shell, private readonly hooks: ShopHooks, private readonly icons: { back: string; next: string; box: string; brush: string; cart: string; close: string }) {
    this.swiping();
  }

  // --- The rooms ---
  /**
   * Coming from outside, a roller door comes down first, everything behind it is made ready, and then it goes up.
   * True if that has begun: `then` is called once it is shut.
   */
  private door(what: string, then: () => void): boolean {
    const { menu } = this;
    if (this.shut === 'yes' || (ROOMS.has(menu.page) && menu.open)) return false;
    if (this.shut === 'going') return true;
    this.shut = 'going';
    const d = document.createElement('div');
    d.className = `shutter ${what.toLowerCase()}`;
    d.innerHTML = `<b>${what}</b><i></i>`;
    document.body.append(d);
    setTimeout(async () => {
      this.shut = 'yes';
      then();
      this.shut = 'going';
      await this.hooks.settled();
      this.shut = 'no';
      d.classList.add('up');
      setTimeout(() => d.remove(), 700);
    }, 300);
    return true;
  }
  private shut: 'no' | 'going' | 'yes' = 'no';
  /** Draws a page that hangs in the room, and walks there. */
  private enter(page: Page, place: Place, html: string): Room {
    const { menu } = this;
    const outside = !ROOMS.has(menu.page) || !menu.open;
    const room = this.hooks.room();
    // The camera first: what hangs in the room is measured by where it is going.
    menu.render(page, html);
    room.go(place, outside);
    room.pin(menu.sheet);
    return room;
  }
  /** Arrows and dots, for screens too narrow to see all of a room. */
  private walk(): string {
    const { corners, at } = this.hooks.room();
    const { icons, menu } = this;
    return `<nav class="walk"><button data-walk="-1" data-step="-1" data-snd="tab" aria-label="Go left">${menu.padKey(4)}${icons.back}</button><i class="dots">${Array.from({ length: corners }, (_, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('')}</i><button data-walk="1" data-step="1" data-snd="tab" aria-label="Go right">${icons.next}${menu.padKey(5)}</button></nav>`;
  }
  private walkOn(): void {
    // Whatever the controller goes to has to be in sight.
    this.menu.sheet.querySelectorAll<HTMLElement>('.pin').forEach((b) => b.addEventListener('focus', () => {
      this.hooks.room().face(b);
      this.walked();
    }));
    this.menu.sheet.querySelectorAll<HTMLElement>('[data-walk]').forEach((b) => b.addEventListener('click', () => this.walkBy(Number(b.dataset.walk))));
    this.walked();
  }
  private walkBy(by: number): void {
    const room = this.hooks.room();
    room.turn(room.at + by);
    this.walked();
  }
  private walked(): void {
    const { corners, at } = this.hooks.room();
    const nav = this.menu.sheet.querySelector<HTMLElement>('.walk');
    if (!nav) return;
    nav.hidden = corners === 0;
    if (nav.querySelectorAll('.dots i').length !== corners) nav.querySelector('.dots')!.innerHTML = '<i></i>'.repeat(corners);
    nav.querySelectorAll('.dots i').forEach((d, i) => d.classList.toggle('on', i === at));
    nav.querySelector<HTMLButtonElement>('[data-walk="-1"]')!.disabled = at === 0;
    nav.querySelector<HTMLButtonElement>('[data-walk="1"]')!.disabled = at === corners - 1;
  }
  /** A finger pushes the room along. */
  private swiping(): void {
    let from: number[] | null = null;
    let swiped = 0;
    addEventListener('pointerdown', (e) => (from = e.pointerType === 'mouse' ? null : [e.clientX, e.clientY]));
    addEventListener('pointerup', (e) => {
      if (!from || !this.menu.open || !['shop', 'deals', 'garage'].includes(this.menu.page)) return;
      const [x, y] = [e.clientX - from[0], e.clientY - from[1]];
      from = null;
      if (Math.abs(x) < 44 || Math.abs(x) < Math.abs(y) * 1.3 || !this.hooks.room().corners) return;
      swiped = performance.now();
      this.walkBy(x < 0 ? 1 : -1);
    });
    // That was no tap on whatever lay under it.
    addEventListener('click', (e) => {
      if (performance.now() - swiped < 80) e.stopPropagation(), e.preventDefault();
    }, true);
    addEventListener('resize', () => this.walked());
  }
  /** Looking at one of the things in the room lifts it. */
  private hovers(on: (k: number) => void): void {
    this.menu.sheet.querySelectorAll<HTMLElement>('[data-hot]').forEach((b) => {
      const k = Number(b.dataset.hot);
      b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && on(k));
      b.addEventListener('focus', () => on(k));
      b.addEventListener('pointerleave', () => this.menu.sheet.contains(document.activeElement) && document.activeElement !== b && on(-1));
    });
  }

  // --- Garage ---
  /** Your garage: the bike, and round it everything it wears. */
  showGarage(at: Slot | '' = ''): void {
    if (this.door('Garage', () => this.showGarage(at))) return;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    const room = this.hooks.room();
    room.hang(wallet.data.worn);
    const dots = new Set(wallet.data.unseen.map((i) => itemOf.get(i)!.slot));
    const parts = SLOTS.filter((s) => s !== 'model');
    const label = (s: Slot): string => {
      const i = itemOf.get(wallet.data.worn[s])!;
      return `<span class="label"><b>${SLOT_NAMES[s]}</b><em style="--r:${RARITY_COLOUR[i.rarity]}">${i.name}</em></span>${dots.has(s) ? '<b class="new">New</b>' : ''}`;
    };
    this.enter('garage', 'garage', `<h2 class="neon orange" data-pin="plate">Garage</h2>
      <button class="pin big" data-slot="model" data-pin="part model" data-snd="open">${label('model')}</button>
      ${parts.map((s, k) => `<button class="pin" data-slot="${s}" data-hot="${k}" data-pin="part ${s}" data-snd="open">${label(s)}</button>`).join('')}
      ${this.walk()}<nav class="exits"><button class="btn" data-a="back">${icons.back}Back</button><button class="btn" data-a="shop">${icons.cart}Shop</button><button class="btn" data-a="boxes">${icons.box}Boxes</button></nav>`);
    if (at) room.near(at);
    this.walkOn();
    this.hovers((k) => (room.hot = k));
    menu.sheet.querySelectorAll<HTMLElement>('[data-slot]').forEach((b) => b.addEventListener('click', () => this.showRack(b.dataset.slot as Slot)));
    menu.on('back', () => this.close());
    menu.on('shop', () => this.showItems());
    menu.on('boxes', () => this.showBoxes());
    menu.focus(`[data-slot=${at || 'model'}]`);
  }

  /** Everything of one kind, beside the bike that tries it on. */
  showRack(slot = this.slot): void {
    if (this.door('Garage', () => this.showRack(slot))) return;
    this.slot = slot;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    const [have, all] = wallet.count(slot);
    const fresh = new Set(wallet.data.unseen);
    const items = ITEMS.filter((i) => i.slot === slot);
    const beside = (by: number): Slot => SLOTS[(SLOTS.indexOf(slot) + by + SLOTS.length) % SLOTS.length];
    const room = this.hooks.room();
    room.hang(wallet.data.worn);
    this.enter('rack', 'rack', `<section class="rack"><header><button data-step="-1" data-snd="tab" aria-label="${SLOT_NAMES[beside(-1)]}">${menu.padKey(4)}${icons.back}</button><div><h2>${SLOT_NAMES[slot]}</h2><p>${have} of ${all} collected</p></div><button data-step="1" data-snd="tab" aria-label="${SLOT_NAMES[beside(1)]}">${icons.next}${menu.padKey(5)}</button></header>
        <div class="body"><div class="grid">${items.map((i) => {
          const own = wallet.owned.has(i.id);
          return `<button class="card${own ? '' : ' locked'}" data-snd="${own ? 'on' : 'lock'}" style="--r:${RARITY_COLOUR[i.rarity]}" data-id="${i.id}" aria-label="${i.name}, ${i.rarity}${own ? '' : ', not found yet'}"><canvas></canvas><span>${i.name}</span>${own ? (fresh.has(i.id) ? '<b class="new">New</b>' : '') : LOCK}</button>`;
        }).join('')}</div></div>
        <div class="now" role="status"></div></section>
      <nav class="exits"><button class="btn main" data-a="back">${icons.back}Garage</button><i class="lr">${stickIcon('R')}Turn the bike</i></nav>`);
    const sold = wares(today());
    wallet.seen(slot);
    const cards = [...menu.sheet.querySelectorAll<HTMLElement>('[data-id]')];
    cards.forEach((c, k) => picture(items[k], c.querySelector('canvas')!));
    const pick = (id: string): void => {
      const own = wallet.owned.has(id);
      if (own) {
        wallet.wear(id);
        room.hang(wallet.data.worn);
      }
      const i = itemOf.get(id)!;
      // Things you don't have yet can be tried on in here.
      room.wear(wallet.data.worn, i);
      cards.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.id === id)));
      const at = sold.indexOf(i);
      menu.sheet.querySelector('.now')!.innerHTML = `<b>${i.name}</b>${chip(i)}${own ? `<em>${slot === 'model' ? 'You ride this one' : 'On your bike'}</em>` : at >= 0 ? `<button class="btn" data-a="buy">${icons.cart}In the shop today</button>` : `<button class="btn" data-a="find">${icons.box}Find it in a box</button>`}`;
      menu.on('buy', () => this.showWare(sold, at));
      menu.on('find', () => this.showBoxes());
    };
    pick(wallet.data.worn[slot]);
    cards.forEach((c) => c.addEventListener('click', () => pick(c.dataset.id!)));
    menu.sheet.querySelectorAll<HTMLElement>('[data-step]').forEach((b) => b.addEventListener('click', () => {
      this.showRack(beside(Number(b.dataset.step)));
      menu.focus(`[data-step="${b.dataset.step}"]`);
    }));
    menu.on('back', () => this.close());
    menu.focus('.card[aria-pressed=true]');
  }

  /** A box is being opened, or the door is on its way: nobody leaves now. */
  get opening(): boolean {
    return this.busy || this.shut !== 'no';
  }

  /** One page back, unless a box is opening. */
  close(): void {
    if (this.opening) return;
    const { page } = this.menu;
    if (page === 'ware') return this.look.from === 'inside' ? this.showInside(this.kind, this.look.items[this.look.at].id) : this.showItems(this.look.items[this.look.at].id);
    if (page === 'deals') return this.showItems('deals');
    if (page === 'rack') return this.showGarage(this.slot);
    if (this.menu.page === 'inside') {
      this.showBoxes();
      return this.menu.focus('[data-a=all]');
    }
    this.menu.show();
  }

  // --- The shop ---
  private day = 0;
  /** Counts down to the next items, and puts them out when it is time. */
  clock(): void {
    const el = this.menu.sheet.querySelector('[data-clock]');
    if (!el) return;
    if (this.day !== today()) return this.showItems();
    el.textContent = countdown();
  }

  /** The shop: today's items on their stands. `at` is what you were looking at. */
  showItems(at = ''): void {
    if (this.door('Shop', () => this.showItems(at))) return;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    this.day = today();
    const items = wares(this.day);
    const room = this.hooks.room();
    room.stock(items);
    this.enter('shop', 'shop', `<h2 class="neon" data-pin="sign">Shop</h2>
      <p class="slate" data-pin="slate"><span>New items in</span><b data-clock></b></p>
      <p class="bubble" data-pin="keeper" role="status"><span></span></p>
      ${items.map((i, k) => {
        const own = wallet.owned.has(i.id);
        return `<button class="pin${k ? '' : ' big'}" data-hot="${k}" data-pin="item ${k}" data-snd="open" style="--r:${RARITY_COLOUR[i.rarity]}" aria-label="${i.name}, ${i.rarity}">${k ? '' : `<i class="rar">${title(i.rarity)}</i>`}<span class="price${own ? ' mine' : PRICE[i.rarity] > wallet.data.bolts ? ' dear' : ''}">${own ? `${TICK}Yours` : `${BOLT}${PRICE[i.rarity].toLocaleString()}`}</span></button>`;
      }).join('')}
      <button class="pin sign" data-a="boxes" data-pin="boxes" data-hot="-2"><span class="arrow">${icons.box}Boxes</span></button>
      <button class="pin sign" data-a="deals" data-pin="bikles" data-hot="-3"><span class="arrow">${BOLT}Bikles</span></button>
      ${this.walk()}<nav class="exits"><button class="btn" data-a="back">${icons.back}Back</button><button class="btn" data-a="garage">${icons.brush}Garage</button></nav>`);
    menu.tick();
    const says = menu.sheet.querySelector<HTMLElement>('.bubble span')!;
    const talk = (text: string): void => {
      if (says.dataset.t === text) return;
      says.dataset.t = text;
      says.innerHTML = text;
      says.getAnimations().forEach((a) => a.cancel());
      says.animate([{ scale: 0.9, opacity: 0.4 }, { scale: 1, opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    };
    const hello = 'Everything here is new today. Have a look around!';
    talk(hello);
    this.hovers((k) => {
      room.hot = k;
      if (k >= 0) talk(`<b>${items[k].name}</b><span>${wallet.owned.has(items[k].id) ? 'Looks great on you already.' : SAYS[items[k].rarity]}</span>`);
      else talk(k === -2 ? 'I don’t know what is in there either.' : k === -3 ? 'Running low on Bikles? This way.' : hello);
    });
    const was = items.findIndex((i) => i.id === at);
    if (at === 'deals') room.near(5);
    else if (was >= 0) room.near(was);
    this.walkOn();
    menu.sheet.querySelectorAll<HTMLElement>('[data-pin^=item]').forEach((b, k) => b.addEventListener('click', () => this.showWare(items, k)));
    menu.on('boxes', () => this.showBoxes());
    menu.on('deals', () => this.showDeals());
    menu.on('garage', () => this.showGarage());
    menu.on('back', () => this.menu.show());
    menu.focus(at === 'deals' ? '[data-a=deals]' : `[data-hot="${Math.max(0, was)}"]`);
  }

  /** One item up close, on your bike, with its price tag beside it. */
  showWare(items: Item[], at: number, from: 'shop' | 'inside' = 'shop'): void {
    if (this.door('Shop', () => this.showWare(items, at, from))) return;
    this.look = { items, at, from };
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    const i = items[at];
    const price = PRICE[i.rarity];
    const own = wallet.owned.has(i.id);
    const sale = wares(today()).includes(i);
    const short = price - wallet.data.bolts;
    const on = wallet.data.worn[i.slot] === i.id;
    const beside = (by: number): number => (at + by + items.length) % items.length;
    const again = menu.page === 'ware' ? ' still' : '';
    const room = this.enter('ware', 'ware', `<article class="ticket${again}" style="--r:${RARITY_COLOUR[i.rarity]}"><i class="string"></i>
        <p class="what">${chip(i)}<em>${SLOT_NAMES[i.slot]}</em></p><h2>${i.name}</h2><p class="line">${SAYS[i.rarity]}</p>
        ${sale || own ? `<p class="cost">${own ? '<b class="stamp">Yours</b>' : `${BOLT}<b>${price.toLocaleString()}</b>`}</p>` : ''}
        ${own ? `<button class="btn main" data-a="take" data-snd="on" ${on ? 'disabled' : ''}>${on ? (i.slot === 'model' ? 'You ride this one' : 'On your bike') : 'Put it on'}</button>`
          : !sale ? `<button class="btn main" data-a="find">${icons.box}Find it in a box</button>`
          : !menu.member ? `<button class="btn main" data-a="enter">Log in to buy</button>`
          : short > 0 ? `<button class="btn main" data-a="more">${BOLT}Get more Bikles</button><p class="short">${short.toLocaleString()} more to buy this</p>`
          : `<button class="btn main" data-a="take" data-snd="none">Buy</button>`}
        <footer><button data-step="-1" data-snd="tab" aria-label="Previous">${menu.padKey(4)}${icons.back}</button><span>${at + 1} / ${items.length}</span><button data-step="1" data-snd="tab" aria-label="Next">${icons.next}${menu.padKey(5)}</button></footer></article>
      <nav class="exits"><button class="btn" data-a="back">${icons.back}${from === 'shop' ? 'Shop' : 'Back'}</button><i class="lr">${stickIcon('R')}Turn the bike</i></nav>`);
    room.wear(wallet.data.worn, i);
    menu.on('enter', () => menu.login('', () => this.showWare(items, at, from)));
    menu.on('take', async () => {
      if (wallet.owned.has(i.id)) {
        wallet.wear(i.id);
      } else {
        const b = menu.sheet.querySelector<HTMLButtonElement>('[data-a=take]')!;
        b.disabled = true;
        try {
          await this.hooks.account.buy(i.id);
        } catch (e) {
          if (b.isConnected) (b.disabled = false), (b.textContent = why(e));
          return;
        }
        if (!b.isConnected) return;
        menu.sound('coins');
        menu.counted();
        room.cheer();
      }
      this.showWare(items, at, from);
      menu.sheet.querySelector('.ticket')!.classList.add('sold');
    });
    menu.on('more', () => this.showDeals());
    menu.on('find', () => this.showBoxes());
    menu.on('back', () => this.close());
    menu.sheet.querySelectorAll<HTMLElement>('[data-step]').forEach((b) => b.addEventListener('click', () => {
      this.showWare(items, beside(Number(b.dataset.step)), from);
      menu.focus(`[data-step="${b.dataset.step}"]`);
    }));
    menu.focus('.main:not([disabled]), [data-step="1"]');
  }

  /** Bikles and boxes, for money. */
  showDeals(note = ''): void {
    if (this.door('Shop', () => this.showDeals(note))) return;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    const room = this.enter('deals', 'deals', `<h2 class="neon gold" data-pin="vault">Bikles</h2>
      ${DEALS.map((d, k) => {
        const gone = !wallet.offers(d);
        return `<button class="pin deal ${d.chest}" data-pin="deal ${k}" data-d="${d.id}" data-snd="none" ${gone ? 'disabled' : ''} aria-label="${d.name}: ${d.bikles} Bikles and ${boxes(d)} for ${priceText(d.cents)}${gone ? ', already yours' : ''}">
          ${d.once && !gone ? '<em class="ribbon">One time only</em>' : ''}<span class="offer"><span class="name">${d.name}</span><span class="gets">${BOLT}<b>${d.bikles.toLocaleString()}</b></span><span class="plus">+ ${boxes(d)}</span><strong>${gone ? 'Yours already' : priceText(d.cents)}</strong></span></button>`;
      }).join('')}
      ${this.walk()}<div class="under">${this.unpaid()}<p class="note" role="status">${note || 'You pay on a secure page by Stripe. Everything in the shop is for looks, nothing makes you faster.'}</p></div>
      <nav class="exits"><button class="btn" data-a="back">${icons.back}Shop</button><button class="btn" data-a="boxes">${icons.box}Boxes${this.stored ? `<b class="tag">${this.stored}</b>` : ''}</button></nav>`);
    if (wallet.offers(DEALS[0]) === false && room.at === 0) room.turn(1);
    this.walkOn();
    menu.on('back', () => this.close());
    this.unpaidOn();
    menu.on('boxes', () => this.showBoxes());
    menu.sheet.querySelectorAll<HTMLElement>('[data-d]').forEach((b) => b.addEventListener('click', () => void this.buy(DEALS.find((d) => d.id === b.dataset.d)!)));
    menu.focus('[data-d]:not([disabled])');
  }
  /** A purchase that was started but not paid: a card to go on with it, until it is closed. */
  private unpaid(): string {
    const p = pending();
    if (!p || p.quiet) return '';
    return `<div class="unpaid">${pile(p.deal)}<h3>Continue your purchase</h3><button class="shut" data-a="hush" aria-label="Close">${this.icons.close}</button><p>${BOLT}<b>${p.deal.bikles.toLocaleString()}</b><span>+ ${boxes(p.deal)}</span></p><button class="btn main" data-a="resume" data-snd="none">Continue for ${priceText(p.deal.cents)}</button></div>`;
  }
  private unpaidOn(): void {
    this.menu.on('resume', () => {
      const p = pending();
      if (p) void this.buy(p.deal);
    });
    this.menu.on('hush', () => {
      hush();
      this.menu.sheet.querySelector('.unpaid')?.remove();
      this.menu.focus('.btn:not([disabled])');
    });
  }
  /** Bought boxes that are still closed. */
  private get stored(): number {
    const { rare, legendary } = this.hooks.wallet.data.chests;
    return rare + legendary;
  }
  private async buy(d: Deal): Promise<void> {
    if (this.paying) return;
    if (!this.menu.member) return this.menu.login('', () => this.showDeals());
    this.paying = true;
    const how = await pay(d);
    this.paying = false;
    if (!this.menu.open || this.menu.page !== 'deals' && this.menu.page !== 'boxes') return;
    if (!how.ok) return this.showDeals(how.why);
    this.showDeals(`${how.test ? '<span>Test mode, no real money moves. </span>' : ''}<span>${how.opened ? 'Finish paying in the tab that has just opened. Your Bikles arrive here by themselves.' : 'Your browser kept the payment page shut. Allow new tabs for this game, then press Continue.'}</span>`);
  }
  /** Paid for, and handed over. */
  arrived(deals: Deal[]): void {
    const { menu } = this;
    const [last] = deals.slice(-1);
    this.kind = last.chest;
    if (!menu.open || (menu.page !== 'deals' && menu.page !== 'boxes') || this.busy) return menu.counted();
    if (this.door('Shop', () => this.arrived(deals))) return;
    this.showDeals(`Thank you! ${last.bikles.toLocaleString()} Bikles and ${last.chests} ${last.chest} ${last.chests > 1 ? 'boxes are' : 'box is'} yours. Open ${last.chests > 1 ? 'them' : 'it'} under Boxes.`);
    menu.reward((menu.sheet.querySelector(`[data-d=${last.id}]`) ?? menu.sheet).getBoundingClientRect(), last.bikles);
    menu.focus('[data-a=boxes]');
  }

  // --- Boxes ---
  /** What a box can hold, and the best things in it, one of every kind. */
  private best(kind: BoxKind): { all: Item[]; best: Item[] } {
    const all = ITEMS.filter((i) => !i.free && BOX[kind].odds[i.rarity]);
    return { all, best: SLOTS.map((s) => all.filter((i) => i.slot === s).at(-1)!).slice(0, 4) };
  }
  private odds(kind: BoxKind, head: string, more = ''): string {
    const { all, best } = this.best(kind);
    const { odds } = BOX[kind];
    const list = RARITIES.filter((r) => odds[r]);
    return `<aside class="odds">${head}<div class="share-bar" aria-hidden="true">${list.map((r) => `<i style="--r:${RARITY_COLOUR[r]};flex-grow:${odds[r]}"></i>`).join('')}</div><ul>${list.map((r) => `<li style="--r:${RARITY_COLOUR[r]}"><i></i>${title(r)}<b>${odds[r]}%</b></li>`).join('')}</ul>
      <div class="inside" aria-hidden="true">${best.map((i) => `<canvas style="--r:${RARITY_COLOUR[i.rarity]}"></canvas>`).join('')}<b>+${all.length - best.length}</b></div>${more ? `<button class="btn all" data-a="all">See all ${all.length} items</button>${more}` : ''}</aside>`;
  }
  private inside(kind: BoxKind): void {
    const { best } = this.best(kind);
    this.menu.sheet.querySelectorAll<HTMLCanvasElement>('.inside canvas').forEach((c, k) => picture(best[k], c));
  }

  /** The box store: one box on show, what may be in it, and what it costs. */
  showBoxes(kind = this.kind, note = ''): void {
    if (this.door('Boxes', () => this.showBoxes(kind, note))) return;
    this.kind = kind;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    const price = wallet.price(kind);
    const short = price - wallet.data.bolts;
    const cost = (k: BoxKind): string => (wallet.chests(k) ? `${wallet.chests(k)} to open` : wallet.price(k) ? `${BOLT}${wallet.price(k)}` : 'Free');
    const room = this.enter('boxes', 'boxes', `<h2 class="neon sky" data-pin="store">Boxes</h2>${this.odds(kind, `<h3>${BOX[kind].name}: your chances</h3>`, '<p>You can get an item you already own. Then you get some Bikles back for it. Bikles come from quests, the top ten on a map of the day, and the shop.</p>')}
      <div class="till">
        ${note ? `<p class="note" role="status">${note}</p>` : ''}
        ${menu.member ? '' : `<button class="btn main" data-a="enter">${LOCK}Log in to open</button>`}
        <button class="btn main" data-a="open" data-snd="lock" ${menu.member ? '' : 'hidden'} ${short > 0 ? 'disabled' : ''}>${short > 0 ? `${BOLT}${short} more to open this` : price ? `Open for ${BOLT}${price}` : wallet.chests(kind) ? 'Open yours' : 'Open for free'}</button>
        <div class="kinds">${menu.padKey(4)}${BOXES.map((k) => `<button data-kind="${k}" aria-pressed="${k === kind}">${CRATES[k]}<span><b>${BOX[k].name}</b><em class="${wallet.price(k) ? '' : 'free'}">${cost(k)}</em></span></button>`).join('')}${menu.padKey(5)}</div>
      </div>
      ${this.unpaid()}<div class="side"><button class="btn" data-a="items">${icons.cart}Shop</button><button class="btn" data-a="garage">${menu.padKey(2)}${icons.brush}Garage</button></div>`);
    room.present(null);
    room.crate.show(kind);
    menu.on('garage', () => this.showGarage());
    menu.on('items', () => this.showItems());
    this.unpaidOn();
    this.inside(kind);
    menu.on('all', () => this.showInside(kind));
    menu.on('open', () => void this.open(kind));
    menu.on('enter', () => menu.login('', () => this.showBoxes(kind)));
    menu.sheet.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => b.addEventListener('click', () => {
      this.showBoxes(b.dataset.kind as BoxKind);
      menu.focus(`[data-kind=${b.dataset.kind}]`);
    }));
    menu.focus(menu.member && short > 0 ? '[data-kind][aria-pressed=true]' : '.main');
  }

  /** Everything one box can hold, the rarest first, and what you have of it. */
  showInside(kind = this.kind, at = ''): void {
    if (this.door('Boxes', () => this.showInside(kind, at))) return;
    this.kind = kind;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    const { odds } = BOX[kind];
    const all = this.best(kind).all;
    const parts = [...RARITIES].reverse().filter((r) => odds[r]).map((r) => ({ r, items: SLOTS.flatMap((s) => all.filter((i) => i.rarity === r && i.slot === s)) }));
    const list = parts.flatMap((p) => p.items);
    const have = (items: Item[]): number => items.filter((i) => wallet.owned.has(i.id)).length;
    this.enter('inside', 'boxes', `${menu.bar(`${icons.box}What’s inside`)}
      <nav class="kinds">${menu.padKey(4)}${BOXES.map((k) => `<button data-kind="${k}" aria-pressed="${k === kind}">${CRATES[k]}<b>${BOX[k].name}</b></button>`).join('')}${menu.padKey(5)}</nav>
      <div class="body">${parts.map(({ r, items }) => `<section style="--r:${RARITY_COLOUR[r]}"><h3><i class="rar">${title(r)}</i><b>${odds[r]}%</b><em>${have(items)} of ${items.length} collected</em></h3>
        <div class="grid">${items.map((i) => {
          const own = wallet.owned.has(i.id);
          return `<button class="card${own ? ' got' : ''}" data-id="${i.id}" data-snd="tab" aria-label="${i.name}, ${i.rarity}${own ? '' : ', not found yet'}"><canvas></canvas><i class="kind">${SLOT_NAMES[i.slot]}</i><span>${i.name}</span>${own ? TICK : ''}</button>`;
        }).join('')}</div></section>`).join('')}</div>`).crate.show(kind);
    menu.sheet.querySelectorAll<HTMLElement>('[data-id]').forEach((c, k) => {
      picture(list[k], c.querySelector('canvas')!);
      // See it on the bike
      c.addEventListener('click', () => this.showWare(list, k, 'inside'));
    });
    menu.sheet.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => b.addEventListener('click', () => {
      this.showInside(b.dataset.kind as BoxKind);
      menu.focus(`[data-kind=${b.dataset.kind}]`);
    }));
    menu.on('back', () => this.close());
    menu.focus(at ? `[data-id="${at}"]` : '[data-id]');
    if (at) menu.sheet.querySelector(`[data-id="${at}"]`)?.scrollIntoView({ block: 'center' });
  }

  /** Ends when the menu goes away or shows something else. */
  private left(): Promise<void> {
    return new Promise((r) => {
      const t = setInterval(() => {
        if (this.menu.open && this.menu.page === 'boxes') return;
        clearInterval(t);
        r();
      }, 300);
      this.stop = () => clearInterval(t);
    });
  }
  private stop = (): void => {};

  /** The box opens, a row of items spins past and stops at yours, and then it pops out of the box. */
  private async open(kind: BoxKind): Promise<void> {
    if (this.busy) return;
    const { menu, icons, hooks } = this;
    const { wallet } = hooks;
    const here = (): boolean => menu.open && menu.page === 'boxes';
    // The server draws what is in it, and has written it down before anything is shown.
    this.busy = true;
    menu.sheet.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = true));
    let drop: Drop;
    try {
      drop = await hooks.account.open(kind);
    } catch (e) {
      this.busy = false;
      if (here()) this.showBoxes(kind, why(e));
      return;
    }
    const { item } = drop;
    menu.render('boxes', '');
    const show = async (): Promise<void> => {
      await hooks.unbox();
      await pause(500);
      if (!here()) return;
      const row = reel(kind, item, `${CRATES[kind]}${BOX[kind].name}`, menu.using === 'pad' ? 'Press any button to spin' : menu.using === 'touch' ? 'Tap anywhere to spin' : 'Click anywhere to spin');
      menu.render('boxes', row.html + this.odds(kind, '<h3>Chances</h3>'));
      this.inside(kind);
      menu.focus('.anywhere');
      hooks.still(true);
      await row.run(menu.sheet, (n) => menu.sound('tick', 1 + 0.3 * Math.max(0, 1 - n / 40)));
      await pause(400);
    };
    await Promise.race([show(), this.left()]);
    this.stop();
    hooks.still(false);
    if (here()) {
      menu.sheet.querySelector('.reel')?.classList.add('over');
      hooks.cheer(item);
      await pause(450);
    }
    this.busy = false;
    // Rode off while it was opening: the item is safe in the garage.
    if (!here()) return;
    const next = wallet.price(kind);
    menu.render('boxes', `<div class="found" style="--r:${RARITY_COLOUR[item.rarity]}" role="status">
        <p class="what">${chip(item)}<em>${SLOT_NAMES[item.slot]}</em>${drop.fresh ? '<b class="new">New</b>' : ''}</p><h2>${item.name}</h2>${drop.fresh ? '' : `<p class="twice"><span>You already own this item, so you get </span>${BOLT}${drop.refund}</p>`}
        <footer class="foot"><button class="btn main" data-a="wear">Put it on</button><button class="btn" data-a="more" ${next > wallet.data.bolts ? 'disabled' : ''}>${icons.box}${wallet.chests(kind) ? `Next, ${wallet.chests(kind)} left` : `Again ${BOLT}${next}`}</button><button class="btn" data-a="done">Done</button></footer></div>`);
    menu.on('wear', () => {
      wallet.wear(item.id);
      this.showRack(item.slot);
    });
    menu.on('more', () => {
      const room = this.hooks.room();
      room.present(null);
      room.crate.show(kind);
      void this.open(kind);
    });
    menu.on('done', () => this.showBoxes());
    menu.focus('.main');
  }
}
