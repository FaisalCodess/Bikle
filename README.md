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
- `src/gen/` – maps from seeds. `spec.ts` (days, seeds, links, themes), `map.ts` (the land and its coast), `road.ts` (eight shapes of road), `cuts.ts` (hidden shortcuts), `ends.ts` (where a race starts and finishes), `hops.ts` (the islands without a road), `rules.ts` (the numbers every map shares, and what each layout is like), `furnish.ts` (buildings, bridges, caves, rocks, trees), `sets.ts` (big sights, a different handful on every island), `looks.ts` (colours and skies), `find.ts` (first version of a map the robot can ride), `build.ts` (meshes and the map picture), `worker.ts` (runs it all in the background). A cave is a cutting through a hill with the hill itself (`roof`) put back on top, so you can ride over it. The same determinism rules apply to everything that shapes the map; that includes never sorting with a random comparator, which every browser does differently.
- `src/sim/pilot.ts` – the robot that rides every map to the goal before you may play it. Its time is the "By road" time, or "Long way" where there is no road. It also rides the shortcuts and jumps every ramp: a map with a road needs two shortcuts that beat it (one, if that takes too many tries), and ramps it can't clear are taken away.
- `src/render/backdrop.ts` – the islands and mountains on the horizon. Only drawn, never ridden on. `setMesh.ts` draws what `sets.ts` places. `afloat.ts` has the ships, and the plants and animals in the lakes and shallows; none of it can be bumped into, so it is free to change.
- `src/render/`, `src/audio/`, `src/input/`, `src/ui/` – what you see, hear, press and click.
- `src/store.ts`, `src/ghost.ts` – your best times and ghosts, kept in this browser.
- `src/items.ts` – every item, its rarity, the boxes and their odds. Add an item here and it appears in the garage and the boxes. `src/wallet.ts` – Bikles and what you own, kept in this browser.
- `src/quests.ts` – three quests a day, one from each list. Add one to a list and it takes its turn; `did()` in `main.ts` reports what happens on a ride. `src/ui/pit.ts` draws the pit board they hang on.
- `src/audio/ui.ts` – the sounds of the menu. Every button makes one: `listen()` in `src/ui/menu.ts` picks it from what the button does, and `data-snd` on a button overrides that. `src/audio/music.ts` is one song for the whole game: riding turns up a band that is always playing along, so it never starts over.
- `src/replay.ts`, `src/online.ts`, `server/` – the leaderboard.
- `src/rivals.ts` – which ghosts from the leaderboard you ride against, up to ten a map, kept in this browser. `src/render/ghosts.ts` draws them, your own best and their names. They appear the moment you start, on exactly your spot. Names are part of the page, so they keep their size and stay out of the motion blur; they stack instead of covering each other, and fade when the ghost is far away or something solid is in between.
- `src/ui/film.ts` – the bar under a replay. The replay itself plays a ghost's recording on your bike's place: `roll()` in `main.ts`.

## Shortcuts

A shortcut is never shown: no dirt, no signs, no ramp, no gate, nothing on the map picture. It has to look like part of the island: a few islets in a bay, rock stacks in a gorge, a fallen tree, a broken bridge, a gully, a cave. The player reads the land and takes the risk. Islets must never lie in a row like a road cut to pieces: they are uneven, off to one side, and strewn among many others. Keep it that way when adding a kind to `cuts.ts`; `tests/map.test.ts` checks it.

## Starts and finishes

`STARTS` and `GOALS` in `spec.ts` list them, and `ends.ts` builds them: `planEnds` shapes the road and the land, `dressEnds` puts the buildings there. A map asks for its seed's first choice and falls back to another one if that can't be built or ridden. The finish is the arch and nothing else: `goal.half` and `goal.high` in `map.ts` are its outside, `scene.ts` draws it at that size, and a bike that goes over it or round it has to come back and ride through.

## How days differ

A new map comes at 23:00 Central European time, everywhere at the same moment (22:00 UTC in winter, 21:00 UTC in summer). The menu counts down to it. `dailySpec` in `spec.ts` never repeats a land shape within 9 days, a theme within 5, a road shape within 4, a finish within 5, a start within 4 or a sky two days running. Days follow from the ones before them, so changing this rule changes every day.

## Changing the generator

Any change that alters existing maps makes old times and ghosts meaningless. Raise `GEN_VERSION` in `src/gen/spec.ts` for such a change (now 5): times from other versions stay stored but are no longer shown. Once the game is public, also keep the old generator for older days.

## Links

`#day=20` opens a past map, `#map=1234` any seed. Older links that end in a difficulty (`#map=1234-hard`) still open the map with that seed.

## Leaderboard

The game sends the button presses of a run, not a time. The server rides them again through the same physics and stores the time it measured, so times can't be made up. Any change to `src/sim/` or the generator makes earlier recordings replay differently: deploy game and server together.

One small Node 24 server and a SQLite file (`data/bikle.db`) are all it needs. Settings: `PORT` (8080), `BIKLE_DB` (where the file goes), `TRUST_PROXY=1` when it runs behind a proxy.

## Items and boxes

Items only change how things look. Bikles (`bolts` in the code) are earned by riding and quests and can't be bought, and the game shows the exact odds from `src/items.ts`. Patterns are drawn by the shader in `src/render/skins.ts`, hats are built in `src/render/hats.ts`. The wallet lives in the browser, so somebody determined can edit their own; it gives no advantage on the leaderboard.

## Flips

In the air: jump again and hold for a backflip, brake for a front flip. On a controller the steering stick does it too: back is a backflip, forward a front flip. `src/input/flipStick.ts` decides what counts as a push, so that steering doesn't flip and flipping doesn't steer.

## Pausing

The pause card is only a menu. The ride and its clock go on under it with nobody on the controls, so nobody can stop the clock to think. Time spent in another tab is made up for on the way back. `F` and `F11` don't pause.

## Cameras

Two, switched while riding with `V`, L1 or the Camera button on a phone, or picked in the settings (Square in a replay). Chase stays right behind the bike: the mouse and the right stick don't move it. Free is turned by them, keeps the angle you gave it, and comes closer when a wall or a hill is in the way (`src/render/sight.ts`). `C` or a press on the right stick puts the free one behind the bike. Every run starts with the camera behind the bike.

## Controllers

L1 and R1 turn to the next tab in the menu, the garage and the boxes, and Square goes from the boxes to the garage. In the garage the right stick turns the bike. The menu marks the button the controller is on by itself (`mark` in `src/ui/menu.ts`), because browsers show no focus until the page has been clicked. With a worn cable or a weak USB port the rumble motors can knock a controller off USB for a second. The game notices when that happens right after a rumble, turns vibration off and says so; the player can turn it on again in the settings.

## Keys in the menu

`N` new random map, `M` music on or off, `F` full screen, `Esc` back. The logo goes to the main menu from anywhere.

## Debug overlay

`` ` `` or `F8`.
