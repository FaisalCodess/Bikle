/** Everything you can collect. Looks only: nothing here changes how the bike rides. */
export const RARITIES = ['common', 'rare', 'epic', 'legendary', 'mythic'] as const;
export type Rarity = (typeof RARITIES)[number];
export const RARITY_COLOUR: Record<Rarity, string> = { common: '#8f95a3', rare: '#2f8be6', epic: '#9a4fe0', legendary: '#f2960c', mythic: '#ec2f5e' };

export const SLOTS = ['bike', 'wheels', 'suit', 'helmet', 'hat', 'trail', 'boost'] as const;
export type Slot = (typeof SLOTS)[number];
export const SLOT_NAMES: Record<Slot, string> = { bike: 'Bike', wheels: 'Wheels', suit: 'Suit', helmet: 'Helmet', hat: 'Hat', trail: 'Trail', boost: 'Boost' };

/** Patterns and finishes the paint shader knows. The order is the number it uses. */
export const FINISHES = ['plain', 'split', 'fade', 'stripes', 'checks', 'dots', 'camo', 'tiger', 'splash', 'metal', 'fire', 'lava', 'stars', 'prism', 'neon'] as const;
export type Finish = (typeof FINISHES)[number];

export interface Item {
  id: string;
  slot: Slot;
  name: string;
  rarity: Rarity;
  /** Paint: main colour, second colour, third colour. Trails and flames: every colour in turn. */
  colours: string[];
  finish: Finish;
  /** Hats: which one. Trails: smooth or dashed. Boost: how the bits fly. */
  shape: string;
  /** Owned from the start. */
  free: boolean;
}

const list: Item[] = [];
function add(slot: Slot, rarity: Rarity, rows: [id: string, name: string, colours: string, extra?: string][]): void {
  for (const [id, name, colours, extra = ''] of rows) {
    const painted = slot === 'bike' || slot === 'wheels' || slot === 'suit' || slot === 'helmet';
    list.push({ id: `${slot}.${id}`, slot, name, rarity, colours: colours ? colours.split(' ').map((c) => '#' + c) : [], finish: painted ? ((extra || 'plain') as Finish) : 'plain', shape: painted ? '' : extra, free: false });
  }
}

add('bike', 'common', [
  ['sun', 'Sunburst', 'ffc224 ff6a2b'], ['cherry', 'Cherry', 'e5383f fff6e2'], ['tangerine', 'Tangerine', 'ff6a2b 2c2433'], ['bubblegum', 'Bubblegum', 'f27aa5 fff6e2'], ['grape', 'Grape', '8a5cd6 ffc224'],
  ['ocean', 'Ocean', '3a6fe0 ffb534'], ['lagoon', 'Lagoon', '1d9a93 fff6e2'], ['fern', 'Fern', '5fae3e 2c2433'], ['cream', 'Cream', 'fff6e2 e5383f'], ['midnight', 'Midnight', '2c2433 22a7d8'],
]);
add('bike', 'rare', [
  ['racer', 'Racing stripes', '2f6fe4 ffffff', 'stripes'], ['checkers', 'Checkered flag', 'fff6e2 2c2433', 'checks'], ['polka', 'Polka dot', 'e5383f fff6e2', 'dots'], ['sundown', 'Sundown', 'ffb534 e0457b', 'fade'], ['mint', 'Mint half', 'fff6e2 3cc4a4', 'split'],
]);
add('bike', 'epic', [
  ['tiger', 'Tiger', 'ff8a1f 241a2a', 'tiger'], ['camo', 'Forest camo', '6f8a45 41592f c2b073', 'camo'], ['splash', 'Paint fight', 'fff6e2 ff4f81 22b8d8', 'splash'], ['zebra', 'Zebra', 'ffffff 2c2433', 'tiger'],
]);
add('bike', 'legendary', [['gold', 'Solid gold', 'ffc23a b0651a', 'metal'], ['chrome', 'Chrome', 'e6ecf5 66728c', 'metal'], ['wildfire', 'Wildfire', '2a1c26 ff5a1f ffd23f', 'fire']]);
add('bike', 'mythic', [['magma', 'Magma', '2a1a20 ff4a12 ffd050', 'lava'], ['stardust', 'Stardust', '1c1446 7b3ff2 ff8fe0', 'stars'], ['prism', 'Prism', 'e8e4ff 7fe0ff', 'prism']]);

add('wheels', 'common', [['orange', 'Orange rims', 'ff6a2b 1e1922'], ['white', 'White rims', 'fff6e2 1e1922'], ['cherry', 'Cherry rims', 'e5383f 1e1922'], ['sky', 'Sky rims', '22a7d8 1e1922'], ['lime', 'Lime rims', '9ad13c 1e1922'], ['dark', 'Blackout', '4a4152 1e1922']]);
add('wheels', 'rare', [['cream', 'Cream tyres', 'e5383f f3e3c2'], ['rose', 'Rose tyres', 'fff6e2 e8709a'], ['blue', 'Blue tyres', 'ffc224 3463c9']]);
add('wheels', 'epic', [['checks', 'Checker spin', 'fff6e2 2c2433', 'checks'], ['candy', 'Candy twist', 'fff6e2 ff4f81', 'stripes']]);
add('wheels', 'legendary', [['gold', 'Gold wheels', 'ffc23a b0651a', 'metal'], ['neon', 'Neon grid', '160f2a 1fe6ff ff3fd0', 'neon']]);
add('wheels', 'mythic', [['magma', 'Magma wheels', '2a1a20 ff4a12 ffd050', 'lava'], ['prism', 'Prism wheels', 'e8e4ff 7fe0ff', 'prism']]);

add('suit', 'common', [['lagoon', 'Lagoon', '1d9a93 ff6a2b'], ['cherry', 'Cherry', 'e5383f 2c2433'], ['ocean', 'Ocean', '3a6fe0 ffc224'], ['fern', 'Fern', '5fae3e fff6e2'], ['slate', 'Slate', '6d6878 ffb534'], ['cream', 'Cream', 'f3e8d2 e5383f']]);
add('suit', 'rare', [['pins', 'Go faster', 'ffc224 2c2433', 'stripes'], ['spots', 'Spotted', '3a6fe0 fff6e2', 'dots'], ['picnic', 'Picnic', 'e5383f fff6e2', 'checks'], ['dawn', 'Dawn', 'ffb088 7a5cd0', 'fade']]);
add('suit', 'epic', [['camo', 'Desert camo', 'd9b27c a9794a 6d5238', 'camo'], ['tiger', 'Tiger onesie', 'ff8a1f 241a2a', 'tiger']]);
add('suit', 'legendary', [['gold', 'Gold suit', 'ffc23a b0651a', 'metal'], ['blaze', 'Blaze', '2a1c26 ff5a1f ffd23f', 'fire']]);
add('suit', 'mythic', [['stardust', 'Stardust', '1c1446 7b3ff2 ff8fe0', 'stars'], ['neon', 'Neon grid', '160f2a 1fe6ff ff3fd0', 'neon']]);

add('helmet', 'common', [['cream', 'Cream', 'fff6e2 ff6a2b'], ['sun', 'Sunny', 'ffc224 2c2433'], ['cherry', 'Cherry', 'e5383f fff6e2'], ['sky', 'Sky', '22a7d8 fff6e2'], ['night', 'Night', '2c2433 ffb534'], ['pink', 'Bubblegum', 'f27aa5 fff6e2']]);
add('helmet', 'rare', [['racer', 'Racing stripes', 'fff6e2 2f6fe4', 'stripes'], ['fade', 'Sundown', 'ffb534 e0457b', 'fade'], ['half', 'Half and half', '2c2433 ffc224', 'split']]);
add('helmet', 'epic', [['ladybird', 'Ladybird', 'e5383f 241a2a', 'dots'], ['zebra', 'Zebra', 'ffffff 2c2433', 'tiger']]);
add('helmet', 'legendary', [['gold', 'Gold', 'ffc23a b0651a', 'metal'], ['chrome', 'Chrome', 'e6ecf5 66728c', 'metal']]);
add('helmet', 'mythic', [['magma', 'Magma', '2a1a20 ff4a12 ffd050', 'lava'], ['prism', 'Prism', 'e8e4ff 7fe0ff', 'prism']]);

add('hat', 'common', [['none', 'No hat', '', 'none'], ['cone', 'Traffic cone', '', 'cone'], ['beanie', 'Bobble hat', '', 'beanie'], ['straw', 'Straw hat', '', 'straw']]);
add('hat', 'rare', [['party', 'Party hat', '', 'party'], ['chef', 'Chef’s hat', '', 'chef'], ['mohawk', 'Mohawk', '', 'mohawk'], ['prop', 'Propeller cap', '', 'prop']]);
add('hat', 'epic', [['viking', 'Viking horns', '', 'viking'], ['shark', 'Shark fin', '', 'shark'], ['top', 'Top hat', '', 'top'], ['bunny', 'Bunny ears', '', 'bunny']]);
add('hat', 'legendary', [['crown', 'Crown', '', 'crown'], ['unicorn', 'Unicorn', '', 'unicorn'], ['wizard', 'Wizard hat', '', 'wizard']]);
add('hat', 'mythic', [['halo', 'Halo', '', 'halo'], ['flame', 'Hot head', '', 'flame']]);

add('trail', 'common', [['dirt', 'Tyre marks', '000000', 'plain'], ['chalk', 'Chalk', 'fff6e2', 'plain'], ['brick', 'Brick', 'c9472f', 'plain']]);
add('trail', 'rare', [['sky', 'Sky ribbon', '35b4ff', 'plain'], ['pink', 'Pink ribbon', 'ff6fae', 'plain'], ['dash', 'Road works', 'ffcc2e 2c2433', 'dash']]);
add('trail', 'epic', [['candy', 'Candy cane', 'ffffff f0365a', 'dash'], ['toxic', 'Toxic', 'a6ff2e 3fd36a', 'plain']]);
add('trail', 'legendary', [['gold', 'Gold dust', 'ffd34d ff9d1f fff0a8', 'plain'], ['ember', 'Embers', 'ff3d14 ff9a1f ffe05a', 'plain']]);
add('trail', 'mythic', [['rainbow', 'Rainbow', 'ff4b4b ffa726 ffe94d 4fd86a 38a8ff 9a5cff', 'plain'], ['aurora', 'Aurora', '3dffb0 38c8ff a05cff ff5cd0', 'plain']]);

add('boost', 'common', [['flame', 'Flame', 'ffd04a ff6a2b', 'flame'], ['blue', 'Blue flame', 'c8f4ff 2f8bff', 'flame'], ['green', 'Green flame', 'eaff8a 4fcf3a', 'flame']]);
add('boost', 'rare', [['pink', 'Pink flame', 'ffe0f0 ff4f9a', 'flame'], ['violet', 'Violet flame', 'f0d8ff 8f45ff', 'flame']]);
add('boost', 'epic', [['bubbles', 'Bubbles', 'ffffff bdeeff ffd6f2', 'float'], ['snow', 'Snowfall', 'ffffff dcefff', 'fall']]);
add('boost', 'legendary', [['party', 'Confetti', 'ff4b6a ffc93c 3ecf8e 3aa0ff b06bff', 'fall'], ['gold', 'Gold rush', 'ffe58a ffbe2e ff8f1a', 'fall']]);
add('boost', 'mythic', [['rainbow', 'Rainbow jet', 'ff4b4b ffa726 ffe94d 4fd86a 38a8ff 9a5cff', 'flame'], ['petals', 'Cherry storm', 'ffb7d2 ff8fb8 ffe3ee', 'float']]);

export const ITEMS: readonly Item[] = list;
export const itemOf = new Map(ITEMS.map((i) => [i.id, i]));
/** What everybody starts with. */
export const STARTER: Record<Slot, string> = { bike: 'bike.sun', wheels: 'wheels.orange', suit: 'suit.lagoon', helmet: 'helmet.cream', hat: 'hat.none', trail: 'trail.dirt', boost: 'boost.flame' };
for (const id of Object.values(STARTER)) itemOf.get(id)!.free = true;

export const BOXES = ['daily', 'rare', 'legendary'] as const;
export type BoxKind = (typeof BOXES)[number];
export interface Box { name: string; price: number; odds: Partial<Record<Rarity, number>> }
/** Chances in percent. The game shows exactly these numbers. */
export const BOX: Record<BoxKind, Box> = {
  daily: { name: 'Daily box', price: 50, odds: { common: 60, rare: 28, epic: 9.5, legendary: 2.2, mythic: 0.3 } },
  rare: { name: 'Rare box', price: 150, odds: { rare: 72, epic: 21, legendary: 6, mythic: 1 } },
  legendary: { name: 'Legendary box', price: 450, odds: { epic: 60, legendary: 32, mythic: 8 } },
};
/** Bolts back when you already own everything of that rarity. */
export const REFUND: Record<Rarity, number> = { common: 10, rare: 25, epic: 60, legendary: 150, mythic: 400 };

export interface Drop { item: Item; fresh: boolean; refund: number }
/** Open a box. `rnd` gives numbers from 0 up to 1. You never get a double while something of that rarity is still missing. */
export function roll(kind: BoxKind, owned: ReadonlySet<string>, rnd: () => number): Drop {
  let left = rnd() * 100;
  const { odds } = BOX[kind];
  let rarity: Rarity = 'common';
  for (const r of RARITIES) {
    const p = odds[r];
    if (!p) continue;
    rarity = r;
    if ((left -= p) < 0) break;
  }
  const all = ITEMS.filter((i) => i.rarity === rarity && !i.free);
  const missing = all.filter((i) => !owned.has(i.id));
  const pool = missing.length ? missing : all;
  const item = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
  return { item, fresh: missing.length > 0, refund: missing.length ? 0 : REFUND[rarity] };
}
