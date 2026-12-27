# Bikle

A daily dirt bike time trial for the browser. One new island a day, the same for everyone: follow the road, or cut across rivers and cliffs to beat it. A crash or a swim ends the run. TypeScript, Vite, Three.js, Rapier.

```
npm install
npm run dev        # http://localhost:5178, leaderboard included
npm test           # rides dozens of maps with robots, about 15 seconds
npm run build      # type check, game in dist/, server in dist-server/
npm start          # the finished game and its leaderboard on http://localhost:8080
```

## Where things are

- `src/sim/` – the game rules. No graphics, no browser APIs, fixed 120 ticks a second, deterministic: the same inputs always give the same run. Never use `Math.random`, `Math.sin` or the clock here.
- `src/sim/tuning.ts` – every number that shapes how the bike rides.
- `src/gen/` – maps from seeds. `spec.ts` (days, seeds, links, themes), `map.ts` (the land), `road.ts`, `rules.ts` (what each layout and difficulty is like), `furnish.ts` (buildings, bridges, caves, rocks, trees), `looks.ts` (colours and skies), `find.ts` (first version of a map the robot can ride), `build.ts` (meshes and the map picture), `worker.ts` (runs it all in the background). The same determinism rules apply to everything that shapes the map.
- `src/sim/pilot.ts` – the robot that rides every map to the goal before you may play it. Its time is the "By road" time.
- `src/render/`, `src/audio/`, `src/input/`, `src/ui/` – what you see, hear, press and click.
- `src/store.ts`, `src/ghost.ts` – your best times and ghosts, kept in this browser.
- `src/items.ts` – every item, its rarity, the boxes and their odds. Add an item here and it appears in the garage and the boxes. `src/wallet.ts` – bolts and what you own, kept in this browser.
- `src/replay.ts`, `src/online.ts`, `server/` – the leaderboard.

## Changing the generator

Any change that alters existing maps makes old times and ghosts meaningless. Once the game is public, raise `GEN_VERSION` in `src/gen/spec.ts` for such a change, and keep the old generator for older days.

## Links

`#day=20` opens a past map, `#map=1234-hard` any seed (easy, normal, hard, extreme).

## Leaderboard

The game sends the button presses of a run, not a time. The server rides them again through the same physics and stores the time it measured, so times can't be made up. Any change to `src/sim/` or the generator makes earlier recordings replay differently: deploy game and server together.

One small Node 24 server and a SQLite file (`data/bikle.db`) are all it needs. Settings: `PORT` (8080), `BIKLE_DB` (where the file goes), `TRUST_PROXY=1` when it runs behind a proxy.

## Items and boxes

Items only change how things look. Bolts are earned by riding and can't be bought, and the game shows the exact odds from `src/items.ts`. Patterns are drawn by the shader in `src/render/skins.ts`, hats are built in `src/render/hats.ts`. The wallet lives in the browser, so somebody determined can edit their own; it gives no advantage on the leaderboard.

## Debug overlay

`` ` `` or `F8`.
