import { BOX, ITEMS, RARITIES, RARITY_COLOUR, SLOT_NAMES, type BoxKind, type Item } from '../items';
import { say } from '../lang/lang';
import { picture } from '../render/studio';

const N = 38;
const FROM = 7; // enough before it to fill a very wide screen
const HIT = 29; // where the row stops
const SECS = 5.6;
const BONE = '#fff3dc';
const INK = '#241a2a';
const TALL = 1.32; // height of a card, in its widths
const BIG = 1.34; // the winner, next to a card's plain size: cards are drawn this large and only ever made smaller

/** The nearer the middle, the larger. `place` is the sum of all those sizes, so the space between two cards stays even. Both in cards. */
const size = (d: number): number => 0.72 + 0.46 / (1 + d * d);
const place = (d: number): number => 1.13 * (0.72 * d + 0.46 * Math.atan(d));

/**
 * How far along the row is at every moment, 0..1. It sets off gently, and friction brings it to rest right on the card:
 * no jerk anywhere, because the speed is one smooth curve.
 */
const WAY = (() => {
  const n = 2000;
  const way = [0];
  for (let i = 1; i <= n; i++) {
    const t = (i - 0.5) / n;
    const u = Math.min(1, t / 0.2);
    way.push(way[i - 1] + u * u * u * (u * (u * 6 - 15) + 10) * (1 - t) ** 1.6);
  }
  return way.map((w) => w / way[n]);
})();
const along = (t: number): number => {
  const at = Math.max(0, Math.min(1, t)) * (WAY.length - 1);
  const i = Math.min(WAY.length - 2, Math.floor(at));
  return WAY[i] + (WAY[i + 1] - WAY[i]) * (at - i);
};

/** One more item for the row, with the chances of this box: what goes past is what could have been. `not` keeps the same thing from coming twice in a row. */
function any(kind: BoxKind, not: Item[]): Item {
  let left = Math.random() * 100;
  const { odds } = BOX[kind];
  const r = RARITIES.find((k) => (left -= odds[k] ?? 0) < 0) ?? [...RARITIES].reverse().find((k) => odds[k])!;
  const all = ITEMS.filter((i) => i.rarity === r && !i.free && !not.includes(i));
  return all[Math.floor(Math.random() * all.length)];
}

const mix = (a: string, b: string, k: number): string => {
  const [x, y] = [a, b].map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join()})`;
};

/** One card, ready to be copied: `w` wide with an edge of `m` round it for its shadow. In deep colours: bright ones flicker when they fly past. */
function card(item: Item, w: number, m: number, font: string): HTMLCanvasElement {
  const h = Math.round(w * TALL);
  const c = document.createElement('canvas');
  c.width = w + m * 2;
  c.height = h + m * 2;
  const g = c.getContext('2d')!;
  g.translate(m, m);
  const hue = RARITY_COLOUR[item.rarity];
  const line = w * 0.022;
  const box = (inset: number, dy = 0): void => {
    g.beginPath();
    g.roundRect(inset, inset + dy, w - inset * 2, h - inset * 2, w * 0.12 - inset);
  };
  box(0, w * 0.04);
  g.fillStyle = '#120b17';
  g.fill();
  box(0);
  g.fillStyle = INK;
  g.fill();
  box(line);
  g.fillStyle = mix(hue, '#ffffff', 0.12);
  g.fill();
  g.save();
  box(line * 2.3);
  g.clip();
  const [cx, cy] = [w / 2, h * 0.4];
  const back = g.createLinearGradient(0, 0, 0, h);
  back.addColorStop(0, mix(hue, INK, 0.42));
  back.addColorStop(1, mix(hue, INK, 0.8));
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  // Rays behind it, and light in the middle
  g.fillStyle = '#ffffff12';
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.25) / 10) * Math.PI * 2;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, w * 1.3, a, a + Math.PI / 10);
    g.fill();
  }
  const glow = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.5);
  glow.addColorStop(0, mix(hue, '#ffffff', 0.35).replace(')', ',.6)').replace('rgb(', 'rgba('));
  glow.addColorStop(1, mix(hue, '#ffffff', 0.35).replace(')', ',0)').replace('rgb(', 'rgba('));
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#1a112199'; // under the name
  g.fillRect(0, h * 0.755, w, h);
  g.restore();
  const shot = document.createElement('canvas');
  picture(item, shot);
  // Pictures that go on past their edge (a fork, a flame) fade out there instead of being cut off.
  const e = shot.getContext('2d')!;
  e.setTransform(1, 0, 0, 1, 0, 0);
  e.globalCompositeOperation = 'destination-in';
  for (const [x, y] of [[shot.width, 0], [0, shot.height]]) {
    const soft = e.createLinearGradient(0, 0, x, y);
    for (const [k, o] of [[0, 0], [0.07, 1], [0.93, 1], [1, 0]]) soft.addColorStop(k, `rgba(0,0,0,${o})`);
    e.fillStyle = soft;
    e.fillRect(0, 0, shot.width, shot.height);
  }
  const s = w * 0.9;
  g.imageSmoothingQuality = 'high';
  g.shadowColor = '#120b1799';
  g.shadowBlur = w * 0.05;
  g.shadowOffsetY = w * 0.035;
  g.drawImage(shot, (w - s) / 2, cy - s / 2, s, s);
  g.shadowColor = 'transparent';
  g.textAlign = 'center';
  const write = (text: string, y: number, size: number, weight: number, colour: string): void => {
    g.font = `${weight} ${size}px ${font}`;
    const fits = Math.min(1, (w * 0.84) / g.measureText(text).width);
    if (fits < 1) g.font = `${weight} ${size * fits}px ${font}`;
    g.fillStyle = colour;
    g.fillText(text, w / 2, y);
  };
  write(say(item.name), h * 0.858, w * 0.112, 800, BONE);
  write(say(SLOT_NAMES[item.slot]), h * 0.932, w * 0.078, 600, mix(hue, '#ffffff', 0.55));
  return c;
}

export interface Reel { html: string; run(sheet: HTMLElement, ticked: (left: number) => void): Promise<void> }
/**
 * A row of cards that spins past and stops on the one you got. It is drawn by hand, picture by picture, with the blur a camera
 * would see: sharp cards that jump along at this speed are what hurts the eyes.
 */
export function reel(kind: BoxKind, item: Item, head: string, ask: string): Reel {
  const row: Item[] = [];
  for (let i = 0; i < N; i++) row.push(i === HIT ? item : any(kind, [...row.slice(-3), ...(Math.abs(i - HIT) < 4 ? [item] : [])]));
  return {
    html: `<div class="reel"><h2>${head}</h2><canvas aria-hidden="true"></canvas></div><button class="anywhere main" data-a="spin" data-snd="none"><span>${ask}</span></button>`,
    async run(sheet, ticked) {
      const canvas = sheet.querySelector<HTMLCanvasElement>('.reel canvas')!;
      const button = sheet.querySelector<HTMLElement>('.anywhere')!;
      const g = canvas.getContext('2d')!;
      // What is in sight, with a card more on both sides. Two of them, because the blur goes from one to the other and back.
      const strips = [0, 1].map(() => document.createElement('canvas').getContext('2d')!);
      const font = getComputedStyle(document.body).fontFamily;
      let cards: HTMLCanvasElement[] = [];
      let [W, H, w, m, dots] = [0, 0, 0, 0, 1];
      /** Sizes for this screen, in its own dots. */
      const fit = (): void => {
        dots = Math.min(2, devicePixelRatio);
        const z = Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1;
        w = (innerHeight < 560 ? 112 : innerWidth < 700 ? 134 : 178 * z) * dots;
        m = Math.ceil(w * 0.1);
        W = canvas.width = 2 * Math.round((innerWidth * dots) / 2);
        H = canvas.height = 2 * Math.round(w * TALL * 0.88); // room for the winner to grow, and for the pointers
        canvas.style.height = `${H / dots}px`;
        for (const s of strips) [s.canvas.width, s.canvas.height] = [W + w * 2, H];
        const made = new Map<Item, HTMLCanvasElement>();
        cards = row.map((i) => made.get(i) ?? (made.set(i, card(i, 2 * Math.round((w * BIG) / 2), m, font)), made.get(i)!));
        // Each of them drawn once now, so that none has to be loaded in the middle of the spin.
        for (const c of made.values()) strips[0].drawImage(c, 0, 0);
      };
      const pointer = (y: number, way: number): void => {
        const k = w * 0.085;
        g.beginPath();
        g.moveTo(W / 2, y + way * k);
        g.lineTo(W / 2 - k, y - way * k * 0.6);
        g.lineTo(W / 2 + k, y - way * k * 0.6);
        g.closePath();
        g.lineJoin = 'round';
        g.lineWidth = w * 0.05;
        g.strokeStyle = INK;
        g.stroke();
        g.fillStyle = '#ffb534';
        g.fill();
      };
      const put = (to: CanvasRenderingContext2D, i: number, x: number, scale: number): void => {
        const c = cards[i];
        const k = scale / BIG;
        to.drawImage(c, x - (c.width * k) / 2, (H - c.height * k) / 2, c.width * k, c.height * k);
      };
      /** `at` is what stands under the pointers, `blur` how far it moves while the picture is taken, in cards, and `won` how far the winner has stepped forward. */
      const draw = (at: number, blur: number, won = 0): void => {
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        g.clearRect(0, 0, W, H);
        const wide = W + w * 2;
        let [s, spare] = strips;
        s.globalCompositeOperation = 'source-over';
        s.globalAlpha = 1;
        s.clearRect(0, 0, wide, H);
        s.imageSmoothingQuality = 'high';
        for (let i = 0; i < N; i++) {
          const x = place(i - at) * w;
          if (Math.abs(x) < W / 2 + w && !(won > 0 && i === HIT)) put(s, i, wide / 2 + x, size(i - at));
        }
        // The blur: half of the picture a bit to the left and half a bit to the right, then the same with half the distance, and so on,
        // until the copies lie less than a dot apart.
        for (let step = (blur * w * 1.2) / 2; step > 0.4; step /= 2) {
          spare.globalCompositeOperation = 'source-over';
          spare.clearRect(0, 0, wide, H);
          spare.globalAlpha = 0.5;
          spare.globalCompositeOperation = 'lighter';
          spare.drawImage(s.canvas, -step / 2, 0);
          spare.drawImage(s.canvas, step / 2, 0);
          [s, spare] = [spare, s];
        }
        g.globalAlpha = 1 - won * 0.7;
        g.drawImage(s.canvas, -w, 0);
        g.globalAlpha = 1;
        // They come out of the dark and go back into it.
        g.globalCompositeOperation = 'destination-in';
        const fade = g.createLinearGradient(0, 0, W, 0);
        for (const [k, o] of [[0, 0], [0.3, 1], [0.7, 1], [1, 0]]) fade.addColorStop(k, `rgba(0,0,0,${o})`);
        g.fillStyle = fade;
        g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'source-over';
        if (won > 0) {
          put(g, HIT, W / 2, size(0) + (BIG - size(0)) * won);
        } else {
          const y = (w * TALL * size(0)) / 2 + w * 0.07;
          pointer(H / 2 - y, 1);
          pointer(H / 2 + y, -1);
        }
      };
      fit();
      draw(FROM, 0.3); // the first blur takes a moment to get going: better now than in the spin
      draw(FROM, 0);
      let at = FROM;
      let on = true;
      let won = 0;
      const resized = (): void => {
        fit();
        draw(at, 0, won);
      };
      addEventListener('resize', resized);
      /** Calls `f` for every picture the screen shows, until it says that it is done. */
      const film = (f: (now: number) => boolean): Promise<void> => new Promise((r) => {
        const next = (now: number): void => (on && canvas.isConnected && f(now) ? void requestAnimationFrame(next) : r());
        requestAnimationFrame(next);
      });
      const pressed = (): Promise<void> => new Promise((r) => button.addEventListener('click', () => r(), { once: true }));
      await pressed();
      button.classList.add('going');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        let start = 0;
        let before = 0;
        let gap = 1 / 60;
        let skipped = false; // or it would go on drawing over the winner
        const spin = film((now) => {
          if (skipped) return false;
          start ||= now;
          if (before) gap += (Math.min(0.05, (now - before) / 1000) - gap) * 0.1;
          before = now;
          const t = (now - start) / 1000 / SECS;
          const was = at;
          at = FROM + (HIT - FROM) * along(t);
          // As long as the picture is on the screen, or a bit longer on a quick one.
          const open = Math.max(gap, 1 / 75);
          const speed = ((along(t + 0.0005) - along(t - 0.0005)) / 0.001 / SECS) * (HIT - FROM);
          draw(at, speed * open);
          if (Math.round(at) !== Math.round(was)) ticked(HIT - Math.round(at));
          return t < 1;
        });
        // Impatient? Once more, and it is there: a fade instead of a rush.
        const hurry = pressed().then(async () => {
          if (at > HIT - 0.01) return;
          await canvas.animate({ opacity: [1, 0] }, { duration: 180, fill: 'forwards' }).finished;
          skipped = true;
        });
        await Promise.race([spin, hurry]);
      }
      on = true;
      at = HIT;
      draw(at, 0);
      canvas.getAnimations().forEach((a) => a.cancel());
      let start = 0;
      await film((now) => {
        start ||= now;
        const u = Math.min(1, (now - start) / 260);
        won = u * u * (3 - 2 * u);
        draw(at, 0, won);
        return u < 1;
      });
      on = false;
      removeEventListener('resize', resized);
    },
  };
}
