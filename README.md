# Bikle

A daily dirt bike time trial for the browser. One new island a day, the same for everyone: follow the road, or find the quicker way that nothing points at. Some islands have no road at all. A crash or a swim ends the run. TypeScript, Vite, Three.js, Rapier.

```
npm install
npm run dev        # http://localhost:5178, leaderboard included
npm test           # rides dozens of maps with robots, a minute or two
npm run build      # type check, game in dist/, server in dist-server/
npm start          # the finished game and its leaderboard on http://localhost:8080
```

## Where things are

- `src/sim/` – the game rules. No graphics, no browser APIs, fixed 120 ticks a second, deterministic: the same inputs always give the same run. Never use `Math.random`, `Math.sin` or the clock here.
- `src/sim/tuning.ts` – every number that shapes how the bike rides.
- `src/gen/` – maps from seeds. `spec.ts` (days, seeds, links, themes), `map.ts` (the land and its coast), `road.ts` (eight shapes of road), `cuts.ts` (hidden shortcuts), `ends.ts` (where a race starts and finishes), `hops.ts` (the islands without a road), `rules.ts` (the numbers every map shares, and what each layout is like), `furnish.ts` (where buildings, bridges, caves, rocks and trees go), `shape/` (what each of them is made of), `sets.ts` (big sights, a different handful on every island), `looks.ts` (colours and skies), `find.ts` (first version of a map the robot can ride), `build.ts` (meshes and the map picture), `worker.ts` (runs it all in the background). A cave is a cutting through a hill with the hill itself (`roof`) put back on top, so you can ride over it. The same determinism rules apply to everything that shapes the map; that includes never sorting with a random comparator, which every browser does differently.
- `src/sim/pilot.ts` – the robot that rides every map to the goal before you may play it. Its time is the "By road" time, or "Long way" where there is no road. It also rides the shortcuts and jumps every ramp: a map with a road needs two shortcuts that beat it (one, if that takes too many tries), and ramps it can't clear are taken away.
- `src/render/backdrop.ts` – the islands and mountains on the horizon. Only drawn, never ridden on. `afloat.ts` has the ships, and the plants and animals in the lakes and shallows; none of it can be bumped into, so it is free to change.
- `src/render/`, `src/audio/`, `src/input/`, `src/ui/` – what you see, hear, press and click.
- `src/store.ts`, `src/ghost.ts` – your best times and ghosts, kept in this browser.
- `src/items.ts` – every item, its rarity, the boxes and their odds. Add an item here and it appears in the garage and the boxes. `src/wallet.ts` – Bikles and what you own: a guest's are kept in this browser, everybody else's on the server. `src/deals.ts` – what the shop sells, `src/pay.ts` – buying it, `src/market.ts` – the item shop: prices and the eight items of a day, `src/prizes.ts` – what the first ten of a day win.
- `src/render/bikes.ts` – the ten bikes. They all ride the same and only look different; `skeleton.ts` has the bones they share, and any paint goes on any bike.
- `src/render/room.ts` – the vault, the shop, the stage, the box store and the garage: one long building in a scene of its own, and the camera walks from one to the next. The first time any of them is opened, all of it is made ready behind the roller door (`settled` in `main.ts`), so nothing is loaded on the way. While you are in there the map is neither moved nor drawn, and what is out of sight leaves the scene. `src/ui/shop.ts` hangs the buttons on the things in it (`data-pin`).
- `src/ui/loading.ts` – the loading screen. Choosing a map only works out its picture (`src/gen/look.ts`); the map itself is built once you press Ride.
- `src/quests.ts` – three quests a day, one from each list. Add one to a list and it takes its turn; `did()` in `main.ts` reports what happens on a ride. `src/ui/pit.ts` draws the pit board they hang on.
- `src/audio/ui.ts` – the sounds of the menu. Every button makes one: `listen()` in `src/ui/menu.ts` picks it from what the button does, and `data-snd` on a button overrides that. `src/audio/music.ts` is one song for the whole game: riding turns up a band that is always playing along, so it never starts over.
- `src/replay.ts`, `src/online.ts`, `server/api.ts` – the leaderboard.
- `src/account.ts`, `src/ui/login.ts`, `server/accounts.ts`, `server/mail.ts` – logging in, see below.
- `src/rivals.ts` – which ghosts from the leaderboard you ride against, up to ten a map, kept in this browser. `src/render/ghosts.ts` draws them, your own best and their names. Each ghost wears its rider's own bike, paint, suit, helmet and hat, turned into a hologram by `src/render/hologram.ts`; boosts are left out. The server keeps the outfit a rider last had on (`riders.worn`). They appear the moment you start, on exactly your spot. Names are part of the page, so they keep their size and stay out of the motion blur; they stack instead of covering each other, and fade when the ghost is far away or something solid is in between.
- `src/settings.ts` – every setting and its default, `src/ui/options.ts` – the page they are on, in four tabs. `src/ui/choose.ts` is the chooser used in place of the browser's own lists. `src/render/pacer.ts` keeps to the frame limit.
- `src/ui/finish.ts` – what the menu after a run works out: the riders around you and the gaps to your best and to the ghosts. `src/ui/trace.ts` draws the way you went on the map picture.
- `src/lang/` – the languages, see below.
- `src/ui/film.ts` – the bar and the pressed keys under a replay. The replay itself plays a ghost's recording on your bike's place: `roll()` in `main.ts`.

## Shortcuts

A shortcut is never shown: no dirt, no signs, no ramp, no gate, nothing on the map picture. It has to look like part of the island: a few islets in a bay, rock stacks in a gorge, a fallen tree, a broken bridge, a gully, a cave. The player reads the land and takes the risk. Islets must never lie in a row like a road cut to pieces: they are uneven, off to one side, and strewn among many others. Keep it that way when adding a kind to `cuts.ts`; `tests/map.test.ts` checks it.

## Hitboxes

One description serves for drawing and for hitting: `src/gen/shape/` builds everything from the shapes in `shapes.ts`, `Mesher` turns them into a picture and `Solids` into obstacles. Put new things there and they are solid by themselves. Say `soft()` before the parts one should ride through, such as leaves, cloth, crops and wires; anything thinner than 16 cm is let through anyway. `tests/hitbox.test.ts` measures how far picture and hitbox are apart.

In the air the helmet counts too: it stops at a ceiling, which ends the climb but not the run.

## Starts and finishes

`STARTS` and `GOALS` in `spec.ts` list them, and `ends.ts` builds them: `planEnds` shapes the road and the land, `dressEnds` puts the buildings there. A map asks for its seed's first choice and falls back to another one if that can't be built or ridden. The finish is the arch and nothing else: `goal.half` and `goal.high` in `map.ts` are its outside, `scene.ts` draws it at that size, and a bike that goes over it or round it has to come back and ride through.

## How days differ

A new map comes at 23:00 Central European time, everywhere at the same moment (22:00 UTC in winter, 21:00 UTC in summer). The menu counts down to it. `dailySpec` in `spec.ts` never repeats a land shape within 9 days, a theme within 5, a road shape within 4, a finish within 5, a start within 4 or a sky two days running. Days follow from the ones before them, so changing this rule changes every day.

## Changing the generator

Any change that alters existing maps makes old times and ghosts meaningless. Raise `GEN_VERSION` in `src/gen/spec.ts` for such a change (now 6): times from other versions stay stored but are no longer shown. Once the game is public, also keep the old generator for older days.

## Links

`#day=20` opens a past map, `#map=1234` any seed. Older links that end in a difficulty (`#map=1234-hard`) still open the map with that seed.

## Leaderboard

The game sends the button presses of a run, not a time. The server rides them again through the same physics and stores the time it measured, so times can't be made up. Any change to `src/sim/` or the generator makes earlier recordings replay differently: deploy game and server together.

One small Node 24 server and a SQLite file (`data/bikle.db`) are all it needs. Settings: `PORT` (8080), `BIKLE_DB` (where the file goes), `TRUST_PROXY=1` when it runs behind a proxy.

## Accounts

Anybody can ride as a guest. A guest's times don't count on the leaderboard, and a guest can't open boxes or buy anything; the menu after a run offers to log in, and that run is sent as soon as they do. People log in with Google, or with an email address and a password. New addresses and forgotten passwords are checked with a six-digit code by email.

The browser keeps a random number in a cookie that scripts can't read; the server stores only its hash, and passwords only salted and slow (scrypt). Bikles and items of an account live in the `wallets` table and change on the server only: it draws what is in a box, and it keeps the prices. It pays each quest once a day, but takes the browser's word that the quest is done. A new account gets the Bikles the guest had, up to 500 (`BRING`), and no items, because anybody can edit those in their browser.

While developing, no setup is needed: codes are shown in the game itself instead of being sent. For the real thing, copy `.env.example` to `.env` and fill in:

- `MAIL_HOST`, `MAIL_USER`, `MAIL_PASS`: the game's own email account. With Gmail that is an app password, not the normal one.
- `GOOGLE_ID`, `GOOGLE_SECRET`: a web client from console.cloud.google.com, with `https://YOUR-ADDRESS/api/google/back` (and `http://localhost:5178/api/google/back` for trying it out) as redirect addresses.
- `PUBLIC_URL`: the game's address, only on the internet. It must be `https`, so that the cookie is never sent in the open.

Before publishing, the game also needs terms, a privacy page and a way to delete an account.

## Items and boxes

Items only change how things look. The game shows the exact odds from `src/items.ts`. Patterns are drawn by the shader in `src/render/skins.ts`, hats are built in `src/render/hats.ts`. A guest's wallet lives in the browser, so somebody determined can edit their own; it gives no advantage, and only they see it.

Bikles (`bolts` in the code): a new rider starts with 100, a quest pays 20, and finishing a map pays nothing. The first three on a map of the day win 1,100, 600 and 300, and places 4 to 10 win 100 each, once, after that day is over. The server decides who they are, and the game collects the prize the next time it is opened.

The item shop sells eight items a day for Bikles, the same eight for everybody. A box opens with a row of items that spins past (`src/ui/reel.ts`), and then the item pops out of the box. The row is drawn by hand with motion blur, as separate cards in deep colours that grow towards the middle, and the room behind it stands still meanwhile: sharp bright cards flying past flicker, and that hurts the eyes. What you get is drawn by `roll()` with the odds on the screen before any of that begins. Every item of a rarity is equally likely, also the ones the player already has; a double pays some Bikles back (`REFUND`). Fifty legendary boxes in a row always hold a mythic (`NET`); the wallet counts them. The game doesn’t mention it.

`src/render/boost.ts` draws the boosts and `src/render/scarf.ts` the scarf. To see a boost, look at it in the garage.

## Selling Bikles

Bikles and boxes are sold through Stripe Checkout. The player pays on Stripe's page in a new tab, so card numbers never come near this game. `server/till.ts` starts the purchase and asks Stripe whether it is paid; only then does the game hand it over, once. Without a key the shop says that buying isn't open yet, and nothing is ever handed over for free.

1. Make a Stripe account and add the bank account the money should go to.
2. In Stripe's dashboard, make a restricted key that may only write and read Checkout Sessions.
3. Copy `.env.example` to `.env` and put the key behind `STRIPE_KEY=`. Restart the server. `.env` is not in git. Whoever has the key can use the account, so never share it.
4. Start with a test key (`rk_test_...`) and the card 4242 4242 4242 4242, any later date, any three digits. The shop then says that it is in test mode. A live key (`rk_live_...`) takes real money.
5. On the internet, also set `PUBLIC_URL`, and add a webhook to `/api/stripe` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`, with its secret in `STRIPE_WEBHOOK_SECRET`.

Before taking real money, the game needs terms, a privacy page and a way to ask for a refund. Some countries have rules for paid boxes with random contents. Only somebody who is logged in can buy, so what was bought is on the server and never lost with the browser's data.

## Flips

In the air: right mouse button for a front flip, `Space` again and hold for a backflip. On a controller the jump button does the front flip, and the steering stick both: forward is a front flip, back a backflip. The settings can turn that round. Each has its own binding and may share a button with jump, nothing else. Front flips and backflips landed in one jump are a merge flip, which pays like that many of one kind. `src/input/flipStick.ts` decides what counts as a push, so that steering doesn't flip and flipping doesn't steer.

## Pausing

The pause card is only a menu. The ride and its clock go on under it with nobody on the controls, so nobody can stop the clock to think. Time spent in another tab is made up for on the way back. `F` and `F11` don't pause.

## Cameras

Two, switched while riding with `V`, L1 or the Camera button on a phone, or picked in the settings (Square in a replay). Chase stays right behind the bike: the mouse and the right stick don't move it. Free is turned by them, keeps the angle you gave it, and comes closer when a wall or a hill is in the way (`src/render/sight.ts`). `C` or a press on the right stick puts the free one behind the bike. Every run starts with the camera behind the bike.

The mouse wheel, `=` and `-`, or up and down on the D-pad bring either camera closer or move it away, in the eight steps of `ZOOMS` in `src/render/camera.ts`. The step is a setting, so it stays. Under a roof or in a cave the camera ducks to stay below the ceiling.

## Replays

Speeds from 0.25 to 4 (`1` to `5`, up and down, or L2 and R2), left and right to jump three seconds, and what the rider pressed in the bottom left corner. The server hands out a rough log of the keys (`src/keylog.ts`), never the exact presses: with those anybody could submit somebody else's run as their own. Runs from before the log existed only show the speed.

## Languages

English, Spanish, French, German, Portuguese and Arabic; at first the one the browser is set to. The code is written in English throughout. `src/lang/words.txt` has a line per text with all languages side by side, `{n}` for a number and `{}` for a word, and `lang.ts` swaps texts as they reach the page. After changing or adding a text, change its line there; a text without one stays English. Names of riders and maps are never translated (`translate="no"`), and text painted on a canvas has to go through `say()`.

## Installing

`public/` has the manifest, the icons and a small service worker, so browsers offer to install the game; the button is in the settings (`src/install.ts`). The service worker is only used in the finished game, not in development. Browsers need https for this, except on localhost.

## Controllers

L1 and R1 turn to the next tab in the menu, the garage and the boxes, and Square goes from the boxes to the garage. In the garage the right stick turns the bike. The menu marks the button the controller is on by itself (`mark` in `src/ui/menu.ts`), because browsers show no focus until the page has been clicked. With a worn cable or a weak USB port the rumble motors can knock a controller off USB for a second. The game notices when that happens right after a rumble, turns vibration off and says so; the player can turn it on again in the settings.

## Keys in the menu

`N` new random map, `M` music on or off, `F` full screen, `Esc` back. The logo goes to the main menu from anywhere.

## Debug overlay

`` ` `` or `F8`.
