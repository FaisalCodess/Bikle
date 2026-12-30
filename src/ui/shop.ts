import { stickIcon } from '../input/bindings';
import { BOX, BOXES, ITEMS, RARITIES, RARITY_COLOUR, SLOTS, SLOT_NAMES, itemOf, type BoxKind, type Item, type Slot } from '../items';
import { picture } from '../render/studio';
import type { Wallet } from '../wallet';
import type { Page } from './menu';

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
}
export interface ShopHooks {
  wallet: Wallet;
  /** Put these on the bike in the menu; without them, what you really wear. `slot` is what is being looked at. */
  dress(worn?: Record<Slot, string>, slot?: Slot): void;
  /** Which closed box stands on show. */
  stage(kind: BoxKind): void;
  /** Shake it and burst it open. Ends when the lid flies off. */
  burst(item: Item): Promise<void>;
}

export const BOLT = '<svg class="nut" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.300 2.500h9.400L21.500 12l-4.800 9.500H7.300L2.500 12z" fill="#ffb534" stroke="#241a2a" stroke-width="2.200" stroke-linejoin="round"/><circle cx="12" cy="12" r="4" fill="#fff3dc" stroke="#241a2a" stroke-width="2.200"/></svg>';
const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.500" width="14" height="10" rx="2.500" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.600"/></svg>';
const crate = (side: string, strap: string, lock: string): string => `<svg class="crate" viewBox="0 0 48 44" aria-hidden="true"><g stroke="#241a2a" stroke-width="2.400" stroke-linejoin="round"><rect x="6" y="17" width="36" height="23" rx="2" fill="${side}"/><path d="M7 7h34l4 10H3z" fill="${side}"/><path d="M10 7h6l-1.500 33h-6zM32 7h6l1.500 33h-6z" fill="${strap}"/><rect x="19.500" y="13" width="9" height="11" rx="2" fill="${lock}"/></g></svg>`;
const CRATES: Record<BoxKind, string> = { daily: crate('#d39a66', '#ff6a2b', '#ffc224'), rare: crate('#2f7fe0', '#dfeaf6', '#ffd24a'), legendary: crate('#6b38b0', '#ffbe2e', '#ff4f81') };
const chip = (i: Item): string => `<i class="rar" style="--r:${RARITY_COLOUR[i.rarity]}">${title(i.rarity)}</i>`;
const title = (s: string): string => s[0].toUpperCase() + s.slice(1);

/** The garage and the boxes. */
export class Shop {
  private slot: Slot = 'bike';
  private kind: BoxKind = 'daily';
  private busy = false;

  constructor(private readonly menu: Shell, private readonly hooks: ShopHooks, private readonly icons: { back: string; box: string; brush: string }) {}

  // --- Garage ---
  showGarage(slot = this.slot): void {
    this.slot = slot;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    const [have, all] = wallet.count(slot);
    const fresh = new Set(wallet.data.unseen);
    const dots = new Set(wallet.data.unseen.map((i) => itemOf.get(i)!.slot));
    const items = ITEMS.filter((i) => i.slot === slot);
    menu.render('garage', `${menu.bar(`${icons.brush}Garage`)}
      <div class="slots" role="group" aria-label="What to change">${menu.padKey(4)}${SLOTS.map((s) => `<button data-slot="${s}" aria-pressed="${s === slot}">${SLOT_NAMES[s]}${dots.has(s) && s !== slot ? '<b class="dot"></b>' : ''}</button>`).join('')}${menu.padKey(5)}</div>
      <div class="body"><p class="tally">${have} of ${all} collected<i class="lr">${stickIcon('R')}Turn the bike</i></p>
        <div class="grid">${items.map((i) => {
          const own = wallet.owned.has(i.id);
          return `<button class="card${own ? '' : ' locked'}" data-snd="${own ? 'on' : 'lock'}" style="--r:${RARITY_COLOUR[i.rarity]}" data-id="${i.id}" aria-label="${i.name}, ${i.rarity}${own ? '' : ', not found yet'}"><canvas></canvas><span>${i.name}</span>${own ? (fresh.has(i.id) ? '<b class="new">New</b>' : '') : LOCK}</button>`;
        }).join('')}</div></div>
      <div class="now" role="status"></div>
      <footer class="foot"><button class="btn main" data-a="back">Done</button><button class="btn" data-a="boxes">${icons.box}Boxes</button></footer>`);
    wallet.seen(slot);
    const cards = [...menu.sheet.querySelectorAll<HTMLElement>('[data-id]')];
    cards.forEach((c, k) => picture(items[k], c.querySelector('canvas')!));
    const pick = (id: string): void => {
      const own = wallet.owned.has(id);
      if (own) wallet.wear(id);
      // Things you don't have yet can be tried on in here.
      this.hooks.dress({ ...wallet.data.worn, [slot]: id }, slot);
      const i = itemOf.get(id)!;
      cards.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.id === id)));
      menu.sheet.querySelector('.now')!.innerHTML = `<b>${i.name}</b>${chip(i)}<em>${own ? 'On your bike' : 'Trying it on. Find it in a box.'}</em>`;
    };
    pick(wallet.data.worn[slot]);
    cards.forEach((c) => c.addEventListener('click', () => pick(c.dataset.id!)));
    menu.sheet.querySelectorAll<HTMLElement>('[data-slot]').forEach((b) => b.addEventListener('click', () => {
      this.showGarage(b.dataset.slot as Slot);
      menu.focus(`[data-slot=${b.dataset.slot}]`);
    }));
    menu.on('back', () => this.close());
    menu.on('boxes', () => this.showBoxes());
    menu.focus('.main');
  }

  /** A box is being opened: nobody leaves now. */
  get opening(): boolean {
    return this.busy;
  }

  /** Leave, unless a box is opening. */
  close(): void {
    if (this.busy) return;
    this.menu.show();
  }

  // --- Boxes ---
  showBoxes(kind = this.kind): void {
    this.kind = kind;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    this.hooks.dress();
    this.hooks.stage(kind);
    const price = wallet.price(kind);
    const short = price - wallet.data.bolts;
    const cost = (k: BoxKind): string => (wallet.price(k) ? `${BOLT}${wallet.price(k)}` : 'Free');
    menu.render('boxes', `<aside class="odds"><h3>${BOX[kind].name}: your chances</h3><ul>${RARITIES.filter((r) => BOX[kind].odds[r]).map((r) => `<li style="--r:${RARITY_COLOUR[r]}"><i></i>${title(r)}<b>${BOX[kind].odds[r]}%</b></li>`).join('')}</ul>
        <p>You always get something new until you own everything of that rarity. Bikles only come from riding and quests.</p></aside>
      <div class="till">
        <button class="btn main" data-a="open" data-snd="lock" ${short > 0 ? 'disabled' : ''}>${short > 0 ? `${BOLT}${short} more to open this` : price ? `Open for ${BOLT}${price}` : 'Open for free'}</button>
        <div class="kinds">${menu.padKey(4)}${BOXES.map((k) => `<button data-kind="${k}" aria-pressed="${k === kind}">${CRATES[k]}<span><b>${BOX[k].name}</b><em class="${wallet.price(k) ? '' : 'free'}">${cost(k)}</em></span></button>`).join('')}${menu.padKey(5)}</div>
      </div>
      <div class="side"><button class="btn" data-a="garage">${menu.padKey(2)}${icons.brush}Garage</button></div>`);
    menu.on('garage', () => this.showGarage());
    menu.on('open', () => void this.open(kind));
    menu.sheet.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => b.addEventListener('click', () => {
      this.showBoxes(b.dataset.kind as BoxKind);
      menu.focus(`[data-kind=${b.dataset.kind}]`);
    }));
    menu.focus(short > 0 ? '[data-kind][aria-pressed=true]' : '.main');
  }

  private async open(kind: BoxKind): Promise<void> {
    if (this.busy) return;
    const { menu, icons } = this;
    const { wallet } = this.hooks;
    const drop = wallet.open(kind);
    if (!drop) return;
    const { item } = drop;
    this.busy = true;
    menu.render('boxes', '');
    await this.hooks.burst(item);
    await new Promise((r) => setTimeout(r, 650));
    this.busy = false;
    // Rode off while it was opening: the item is safe in the garage.
    if (!menu.open || menu.page !== 'boxes') return;
    const next = wallet.price(kind);
    menu.render('boxes', `<div class="won" style="--r:${RARITY_COLOUR[item.rarity]}" role="status">
        <header>${title(item.rarity)}</header><div class="shine"><canvas></canvas>${drop.fresh ? '<b class="new">New</b>' : ''}</div>
        <h2>${item.name}</h2><p>${drop.fresh ? SLOT_NAMES[item.slot] : `You own every ${item.rarity} item, so you get ${BOLT}${drop.refund} back`}</p>
        <footer class="foot"><button class="btn main" data-a="wear">Put it on</button><button class="btn" data-a="more" ${next > wallet.data.bolts ? 'disabled' : ''}>${icons.box}Again ${BOLT}${next}</button><button class="btn" data-a="done">Done</button></footer></div>`);
    picture(item, menu.sheet.querySelector('canvas')!);
    menu.on('wear', () => {
      wallet.wear(item.id);
      this.showGarage(item.slot);
    });
    menu.on('more', () => {
      this.hooks.stage(kind);
      void this.open(kind);
    });
    menu.on('done', () => this.showBoxes());
    menu.focus('.main');
  }
}
