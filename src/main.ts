import '@fontsource-variable/bricolage-grotesque';
import './ui/style.css';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import { Sound } from './audio/sound';
import { ACTIONS, type Action } from './input/bindings';
import { Input } from './input/input';
import { mountTouch } from './input/touch';
import { CAMERA, ChaseCamera } from './render/camera';
import { Debris, Puffs, Skids } from './render/effects';
import { Gauges } from './render/gauges';
import { BikeAnimator } from './render/bikeAnimator';
import { Air } from './render/air';
import { makeBike } from './render/bikeRig';
import { Crate } from './render/box';
import { Outfit } from './render/outfit';
import { blueprint } from './render/blueprint';
import { Post } from './render/post';
import { WorldView, ownShadow, wind } from './render/scene';
import { LIGHT, Sky } from './render/sky';
import { dailySpec, layoutOf, mapHash, mapKey, parseHash, roadless, today, wayName, type MapSpec } from './gen/spec';
import { Ghost, Recorder } from './ghost';
import { Loader, type Loaded } from './loader';
import { ghostOf, submit } from './online';
import { loadQuests, type Deed } from './quests';
import { InputLog } from './replay';
import { loadSettings, saveSettings } from './settings';
import { addRun, markPosted, resultOf } from './store';
import { clamp } from './sim/dmath';
import { BikeSim, BikeState, Ev } from './sim/bike';
import { quantise, type SimInput } from './sim/input';
import { DT } from './sim/tuning';
import { RARITIES, RARITY_COLOUR, type Slot } from './items';
import { Menu, timeText } from './ui/menu';
import { BOLT } from './ui/shop';
import type { Line } from './ui/trace';
import { loadWallet } from './wallet';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

async function boot(): Promise<void> {
  await Promise.all([RAPIER.init(), document.fonts.load('700 54px "Bricolage Grotesque Variable"')]);

  const settings = loadSettings();
  if (!settings.name) {
    settings.name = `Rider ${1000 + Math.floor(Math.random() * 9000)}`;
    saveSettings(settings);
  }
  const wallet = loadWallet(settings.paint);
  const canvas = $<HTMLCanvasElement>('view');

  // --- Rendering ---
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  const scene = new THREE.Scene();
  const fog = new THREE.Fog('#e6dcbb', 260, 1150);
  scene.fog = fog;
  const ambient = new THREE.HemisphereLight('#dcefff', '#b98f5e', 1.75);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight('#ffe2b0', 2.6);
  sun.castShadow = true;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -64;
  sun.shadow.camera.right = sun.shadow.camera.top = 64;
  sun.shadow.camera.far = 300;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const sky = new Sky();
  scene.add(sky.mesh);

  const bike = makeBike();
  const outfit = new Outfit(bike);
  const rival = makeBike();
  const rivalLook = blueprint(rival.mesh).opacity;
  rival.mesh.visible = false;
  scene.add(bike.mesh, rival.mesh);
  const dust = new Puffs(320);
  const skids = new Skids();
  const sample = new Skids(80, 0.18); // the trail being looked at in the garage
  let looking: Slot | null = null; // what is being chosen there
  let laid = 0; // how much of the sample is on the ground, 0..1
  const air = new Air();
  const crate = new Crate();
  scene.add(dust.mesh, skids.mesh, sample.mesh, air.mesh, crate.group);
  ownShadow(bike.mesh);
  const chase = new ChaseCamera();
  const gauges = new Gauges();
  const post = new Post(renderer);

  // --- The map being ridden ---
  interface Current extends Loaded { sim: BikeSim; view: WorldView; debris: Debris }
  const loader = new Loader();
  let cur!: Current;
  let ready = false; // false while another map is being built
  const recorder = new Recorder();
  const presses = new InputLog();
  let ghost: Ghost | null = null;
  const ghostState = new BikeState();
  /** Somebody from the leaderboard to ride against, on one map. */
  let rivalRun: { spec: MapSpec; name: string; ticks: number; ghost: string } | null = null;
  let over = 0; // seconds since the run ended in water or a crash

  const terrainAt = (x: number, z: number): number => cur.world.landHeight(x, z, shown.y + 2);
  const anim = new BikeAnimator(terrainAt);
  const ghostAnim = new BikeAnimator(terrainAt);
  const sound = new Sound();
  sound.setVolume(settings.volume, settings.engine, settings.musicOn ? settings.music : 0, settings.effects);
  const quests = loadQuests((n) => wallet.gain(n));
  const input = new Input(settings, canvas);
  mountTouch($('touch'), input);

  // --- Game state ---
  const prev = new BikeState();
  const shown = new BikeState();
  const tickInput: SimInput = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 };
  let riding = false;
  let parked = 2.5; // how far the bike is turned towards you in the menu
  let acc = 0;
  let density = 1;
  let reach = 1;
  let turned = 0; // how far the bike was dragged round in the menu
  let revving = 0; // seconds left of a blip on the throttle in the menu
  let shift = 0; // how far the view is moved aside, and up, to make room for the menu
  let raise = 0;
  let usePost = true;

  const colours = {
    dirt: new THREE.Color('#d9ab7c'),
    turf: new THREE.Color('#8ba047'),
    stone: new THREE.Color('#c4b7ae'),
    sand: new THREE.Color('#ead2a4'),
    water: new THREE.Color('#d8f3ee'),
  };

  // Four levels of detail. On automatic, a machine that can't keep up steps down one at a time.
  const LEVELS = [
    { ratio: 1, shadow: 512, density: 0.15, reach: 0.4, fog: 480, post: false },
    { ratio: 1.25, shadow: 1024, density: 0.35, reach: 0.65, fog: 700, post: false },
    { ratio: 1.5, shadow: 1536, density: 0.65, reach: 0.85, fog: 880, post: true },
    { ratio: 2, shadow: 3072, density: 1, reach: 1, fog: 1080, post: true },
  ];
  let auto = matchMedia('(pointer: coarse)').matches ? 2 : 3;
  const applySettings = (): void => {
    const q = settings.quality;
    const l = LEVELS[q === 'auto' ? auto : q === 'high' ? 3 : q === 'medium' ? 2 : 0];
    renderer.setPixelRatio(Math.min(devicePixelRatio, l.ratio));
    usePost = l.post;
    if (!usePost) post.free();
    density = l.density;
    reach = l.reach;
    fog.far = l.fog;
    fog.near = l.fog * 0.1;
    chase.camera.far = l.fog * 1.15;
    if (sun.shadow.mapSize.x !== l.shadow) {
      sun.shadow.mapSize.set(l.shadow, l.shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    if (cur) cur.view.shadows(l.shadow > 512);
    loadGhost();
    CAMERA.shake = settings.shake ? 1 : 0;
    sound.setVolume(settings.volume, settings.engine, settings.musicOn ? settings.music : 0, settings.effects);
    resize();
    showHints();
  };
  /** Put on what is worn, or something that is only being tried on. */
  const dress = (worn = wallet.data.worn, slot: Slot | null = null): void => {
    outfit.wear(worn);
    const { colours: hues, dashed } = outfit.trail;
    skids.dye(hues, dashed);
    sample.dye(hues, dashed, 8 / hues.length); // every colour once round the ring
    looking = slot;
    laid = 0;
    settings.paint = wallet.paint();
  };
  const resize = (): void => {
    // The menu grows with the screen, so it fills a big monitor the way it fills a laptop.
    document.documentElement.style.setProperty('--z', Math.min(2.2, Math.max(1, Math.min(innerWidth / 1440, innerHeight / 780))).toFixed(3));
    renderer.setSize(innerWidth, innerHeight, false);
    chase.camera.aspect = innerWidth / innerHeight;
    chase.camera.updateProjectionMatrix();
    placeMap();
  };
  const placeMap = (): void => {
    const el = $('mini');
    el.hidden = !settings.minimap;
    const r = el.getBoundingClientRect();
    const edge = el.clientLeft;
    gauges.place(settings.minimap ? { left: r.left + edge, top: r.top + edge, width: r.width - edge * 2 } : null, innerWidth, innerHeight);
  };
  addEventListener('resize', resize);

  // --- Screens ---
  const hud = $('hud');
  const keys = $('keys');
  let hintTime = 0;
  let touching = false;
  const showHints = (): void => {
    keys.innerHTML = menu.hints();
    keys.classList.remove('faded');
    hintTime = 14;
    touching = input.device === 'touch';
    document.body.classList.toggle('touching', touching);
    placeMap();
    $('touch').hidden = !riding || !(touching || matchMedia('(pointer: coarse)').matches);
  };
  const play = (): void => {
    if (!ready) return;
    sound.start();
    if (menu.open) sound.ui('start');
    sound.feel('ride');
    dress();
    riding = true;
    input.enabled = true;
    input.release();
    menu.hide();
    hud.classList.add('on');
    showHints();
    canvas.focus();
    if (matchMedia('(pointer: fine)').matches) lock();
  };
  const pause = (): void => {
    if (!riding) return;
    riding = false;
    input.enabled = false;
    input.release();
    hud.classList.remove('on');
    $('touch').hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
    quests.flush();
    sound.lift(false);
    sound.feel('pause');
    menu.show('pause');
  };
  const resetRun = (): void => {
    const { sim, view, debris } = cur;
    sound.stun(false);
    quests.flush();
    sim.reset();
    prev.copy(sim.s);
    recorder.reset();
    recorder.tick(0, sim.s);
    presses.reset();
    over = 0;
    loadGhost();
    ghostAnim.reset();
    acc = 0;
    anim.reset();
    chase.reset();
    debris.clear();
    view.restoreLoose();
    post.cut();
    $('result').hidden = true;
    skids.clear();
  };
  const restart = (): void => {
    if (!ready) return;
    resetRun();
    if (!riding) play();
  };
  const loadGhost = (): void => {
    if (!cur) return;
    const mine = rivalRun && mapKey(rivalRun.spec) === mapKey(cur.spec) ? rivalRun.ghost : resultOf(cur.spec)?.ghost;
    ghost = settings.ghost && mine ? new Ghost(mine) : null;
  };
  /** What the little bike on the map picture rides: your best run, or else the road. Where there is no road, that's yours to find. */
  const lineOf = (): Line | null => {
    const mine = resultOf(cur.spec);
    if (mine?.ghost) {
      const g = new Ghost(mine.ghost);
      const at = new Float32Array(g.length * 2);
      const s = new BikeState();
      for (let i = 0; i < g.length; i++) {
        g.sample(i * 6, s);
        at[i * 2] = s.x;
        at[i * 2 + 1] = s.z;
      }
      return { at, secs: g.length / 20 };
    }
    if (roadless(layoutOf(cur.spec.seed))) return null;
    const { road, spawn, goal } = cur.map;
    const near = (p: { x: number; z: number }): number => {
      let [best, far] = [0, Infinity];
      for (let i = 0; i < road.length / 2; i++) {
        const d = (road[i * 2] - p.x) ** 2 + (road[i * 2 + 1] - p.z) ** 2;
        if (d < far) (far = d), (best = i);
      }
      return best;
    };
    return { at: road.slice(near(spawn) * 2, near(goal) * 2 + 2), secs: cur.roadTicks * DT };
  };
  /** Build a map in the background, then swap it in. */
  const choose = async (spec: MapSpec): Promise<void> => {
    ready = false;
    turned = 0;
    history.replaceState(null, '', location.pathname + location.search + (spec.day === today() ? '' : mapHash(spec)));
    menu.refresh(spec);
    let next: Loaded | null;
    try {
      next = await loader.load(spec);
    } catch (err) {
      console.error(err);
      return menu.refresh(spec, 'This map couldn’t be built. Try another one.');
    }
    if (!next) return;
    const old = cur as Current | undefined;
    const debris = new Debris(next.map);
    ownShadow(debris.mesh);
    cur = { ...next, sim: new BikeSim(next.world), view: new WorldView(next.map, next.built, next.world), debris };
    scene.add(cur.view.group, debris.mesh);
    if (old) {
      old.view.dispose();
      old.debris.dispose();
      old.world.dispose();
    }
    const { look, sky: dusk } = cur.view;
    sky.set(dusk, cur.view.sunTurn);
    air.fill(next.map.theme, dusk.sun);
    fog.color.set(dusk.fog);
    ambient.color.set(dusk.above);
    ambient.groundColor.set(dusk.below);
    ambient.intensity = dusk.ambient;
    sun.color.set(dusk.sun);
    sun.intensity = dusk.power;
    post.warm(dusk.sun);
    gauges.chart(next.built.preview, renderer);
    colours.dirt.set(look.dirt[2]).lerp(WHITE, 0.08);
    colours.turf.set(look.grass[0]);
    colours.stone.set(look.rock[1]).lerp(WHITE, 0.3);
    colours.sand.set(look.sand[0]).lerp(WHITE, 0.2);
    colours.water.set(look.lava ? '#ffb23a' : look.foam);
    showBest();
    resetRun();
    cur.view.shadows(sun.shadow.mapSize.x > 512);
    // Compile everything now, not on the first frame of the ride.
    cur.view.update(cur.map.spawn.x, cur.map.spawn.z, density, reach);
    renderer.compile(scene, chase.camera);
    ready = true;
    if (import.meta.env.DEV) Object.assign(window, { game: { cur, sim: cur.sim, world: cur.world, input, chase, anim, renderer, settings, play, pause, restart, choose, stats, clock, levels: () => auto, scene, rival: () => [rival.mesh.visible, rivalLook.value, rival.mesh.position.z, ghost?.length], bike, rivalMesh: rival.mesh, rivalLook, presses, wallet, outfit, crate, air, sound, dress } });
    menu.refresh(spec);
  };
  const leave = (): void => {
    resetRun();
    menu.show('home');
    sound.feel('menu');
  };
  const lock = (): void => {
    // Raw mouse input where the browser offers it; either way the game works without a lock.
    try {
      const r = canvas.requestPointerLock({ unadjustedMovement: true }) as unknown as Promise<void> | undefined;
      r?.catch(() => void (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}));
    } catch {
      canvas.requestPointerLock();
    }
  };
  const menu = new Menu(
    settings,
    input,
    {
      wallet,
      quests,
      sound: (name, rate) => sound.ui(name, rate),
      rev: () => {
        if (!ready) return;
        revving = 0.75;
        sound.ui('rev');
        input.vibrate(0.3, 0.6, 300);
      },
      dress,
      stage: (kind) => crate.show(kind),
      burst: async (item) => {
        const tier = RARITIES.indexOf(item.rarity);
        sound.start();
        sound.play('rattle', 0.8);
        await crate.open(RARITY_COLOUR[item.rarity]);
        sound.play('reveal', 0.45 + tier * 0.08, 0.9 + tier * 0.09);
        const shades = [RARITY_COLOUR[item.rarity], '#ffffff', RARITY_COLOUR[item.rarity], '#ffd257'].map((c) => new THREE.Color(c));
        for (let i = 0; i < 40 + tier * 45; i++) {
          const a = Math.random() * 6.28;
          const r = Math.random() * (2 + tier * 0.7);
          dust.emit(crate.group.position.x, crate.group.position.y + 1, crate.group.position.z, Math.cos(a) * r, 4 + Math.random() * (4 + tier), Math.sin(a) * r, 0.035 + Math.random() * 0.055, 0.9 + Math.random() * 1.1, 7, 0, shades[i % shades.length]);
        }
      },
      play,
      restart,
      leave,
      changed: applySettings,
      choose: (spec) => void choose(spec),
      picture: (spec) => loader.picture(spec),
      race: async (spec, id) => {
        const g = await ghostOf(id);
        rivalRun = { spec, ...g };
        settings.ghost = true;
        saveSettings(settings);
        if (mapKey(spec) !== mapKey(cur.spec)) await choose(spec);
        loadGhost();
        showBest();
      },
      rival: () => (rivalRun && cur && mapKey(rivalRun.spec) === mapKey(cur.spec) ? rivalRun.name : ''),
      current: () => (ready ? { spec: cur.spec, preview: cur.built.preview, start: cur.map.spawn, goal: cur.map.goal, bike: cur.sim.s, roadTicks: cur.roadTicks, line: lineOf() } : null),
    },
    parseHash(location.hash) ?? dailySpec(today()),
  );

  let wasLocked = false;
  document.addEventListener('pointerlockchange', () => {
    const now = document.pointerLockElement === canvas;
    if (wasLocked && !now && riding) pause();
    wasLocked = now;
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (riding && e.pointerType === 'mouse' && !document.pointerLockElement) lock();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    quests.flush();
    sound.sleep(document.hidden);
  });
  input.onAction = (a: Action): void => {
    if (a === 'restart') restart();
    else if (a === 'recentre') chase.recentre();
    else if (riding) pause();
    else if (menu.open) play();
  };
  // Browsers keep a page silent until the first click or key.
  for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, () => sound.start(), { once: true });
  addEventListener('hashchange', () => {
    const spec = parseHash(location.hash);
    if (!spec) return;
    if (riding) pause();
    menu.show('home');
    sound.feel('menu');
    void choose(spec);
  });
  // Drag beside the menu to look round the bike.
  $('menu').addEventListener('pointermove', (e) => {
    if (e.target === $('menu') && e.buttons & 1) turned -= e.movementX * 0.008;
  });
  input.onDevice = showHints;
  $('t-restart').addEventListener('click', restart);
  $('t-pause').addEventListener('click', pause);

  const debug = $('debug');
  addEventListener('keydown', (e) => {
    if (input.capture || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
    const bound = ACTIONS.some((a) => settings.bindings.keys[a].includes(e.code));
    if (e.code === 'Escape' && riding) pause();
    else if (menu.open && !(typing && e.code !== 'Escape') && !bound && menu.key(e.code)) e.preventDefault();
    else if (e.code === 'KeyM' && !typing && !bound) menu.toggleMusic();
    else if (e.code === 'KeyF' && !typing && !bound) menu.toggleFull();
    else if (e.code === 'Backquote' || e.code === 'F8') debug.hidden = !debug.hidden;
  });

  // --- Quests ---
  const toast = $('toast');
  const did = (deed: Deed, n = 1): void => {
    for (const q of quests.add(deed, n)) {
      toast.innerHTML = `<b>${q.text}</b><span>${BOLT}${q.pay} on the pit board</span>`;
      toast.classList.remove('pop');
      void toast.offsetWidth;
      toast.classList.add('pop');
      sound.ui('done');
    }
  };
  /** Things that add up while you ride. */
  const count = (dt: number): void => {
    const { sim } = cur;
    if (!sim.running || sim.finished || shown.crash > 0) return;
    const v = Math.hypot(shown.vx, shown.vz);
    did('metres', v * dt);
    did('speed', Math.round(v * 3.6));
    if (!shown.grounded) did('air', dt);
    else if (shown.drift > 0.3) did('drift', dt);
  };

  // --- Feedback for things that happen in the simulation ---
  const call = $('call');
  const shout = (text: string, colour: string): void => {
    call.textContent = text;
    call.style.color = colour;
    call.classList.remove('pop');
    void call.offsetWidth;
    call.classList.add('pop');
  };
  const burst = (x: number, y: number, z: number, n: number, size: number, up: number, spread: number, colour: THREE.Color, gravity: number, grow: number): void => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      const r = Math.random() * spread;
      dust.emit(x + Math.cos(a) * 0.15, y + 0.05, z + Math.sin(a) * 0.15, Math.cos(a) * r + cur.sim.s.vx * 0.12, up * (0.5 + Math.random()), Math.sin(a) * r + cur.sim.s.vz * 0.12, size * (0.6 + Math.random() * 0.8), 0.35 + Math.random() * 0.4, gravity, grow, colour);
    }
  };
  const surfaceColour = (x: number, z: number): THREE.Color => {
    const k = cur.world.surfaceAt(x, z);
    return k === 1 ? colours.dirt : k === 2 ? colours.stone : k === 3 ? colours.sand : colours.turf;
  };
  const bestLine = $('best');
  const showBest = (): void => {
    const r = resultOf(cur.spec);
    const rivalled = rivalRun && mapKey(rivalRun.spec) === mapKey(cur.spec) ? rivalRun : null;
    bestLine.textContent = rivalled ? `${rivalled.name} ${timeText(rivalled.ticks)}` : r ? `Best ${timeText(r.times[0])}` : `${wayName(cur.spec)} ${timeText(cur.roadTicks)}`;
  };
  const NAMES = ['', '', 'Double ', 'Triple ', 'Quad '];

  /** Send a finished run to the leaderboard, if it is your fastest there. */
  const sendTime = (ticks: number): void => {
    const place = $('result-place');
    const { spec } = cur;
    const have = resultOf(spec)?.posted;
    place.textContent = '';
    if (have && have <= ticks) return;
    const said = (t: string): void => {
      if (!$('result').hidden && cur.spec === spec) place.textContent = t;
    };
    said('Sending your time…');
    submit(spec, settings.name, settings.paint, presses.save()).then(
      (p) => {
        markPosted(spec, p.best);
        said(p.count === 1 ? 'First on the leaderboard' : `Number ${p.rank} of ${p.count} on the leaderboard`);
      },
      (e: Error) => said(e instanceof TypeError || e.name === 'TimeoutError' ? 'The leaderboard can’t be reached. Your time is saved here.' : e.message),
    );
  };

  const events = (): void => {
    const { sim, view, debris, map: field } = cur;
    const s = sim.s;
    for (let e = 0; e < sim.evCount; e++) {
      const v = sim.evValue[e];
      switch (sim.evType[e] as Ev) {
        case Ev.Jump:
          anim.jumped();
          burst(s.x, s.y, s.z, 18, 0.1, 1.6, 3.6, surfaceColour(s.x, s.z), 3, 1.2);
          sound.play('land', 0.35, 1.5);
          input.vibrate(0.5, 0.4, 80);
          break;
        case Ev.Land: {
          const k = clamp(v / 28, 0, 1);
          anim.landed(v);
          chase.kick(k * 0.6);
          burst(s.x, s.y, s.z, 6 + Math.floor(k * 14), 0.08 + k * 0.08, 1.3, 2.4 + k * 3, surfaceColour(s.x, s.z), 2, 1);
          sound.play('land', 0.25 + k * 0.7);
          input.vibrate(0.2 + k * 0.7, 0.2, 60 + k * 120);
          break;
        }
        case Ev.Flip: {
          const n = Math.abs(v);
          shout(`${NAMES[n] ?? n + 'x '}${v > 0 ? (n > 1 ? 'backflip' : 'Backflip') : n > 1 ? 'front flip' : 'Front flip'}`, '#ffd257');
          gauges.pulse('#ffd257');
          sound.play('flip', 0.6, 0.9 + n * 0.12);
          chase.kick(0.3);
          did('flip', n);
          if (v < 0) did('front', n);
          if (n > 1) did('double');
          break;
        }
        case Ev.Sloppy:
          shout('Rough landing', '#ff9a80');
          break;
        case Ev.Crash:
          anim.crashed(s);
          chase.kick(1);
          burst(s.x, s.y, s.z, 26, 0.12, 3.5, 6, surfaceColour(s.x, s.z), 5, 0.8);
          sound.play('crash', 0.9);
          sound.stun(true);
          shout('Crash', '#ff6a55');
          input.vibrate(1, 0.8, 350);
          break;
        case Ev.Smash:
          view.hideLoose(sim.evIndex[e]);
          debris.shatter(field.obstacles[sim.evIndex[e]], prev.vx, prev.vz);
          sound.play('wood', 0.9);
          did('smash');
          chase.kick(0.3);
          input.vibrate(0.6, 0.4, 100);
          break;
        case Ev.Bump:
          sound.play('land', clamp(v / 14, 0.3, 1), 0.8);
          break;
        case Ev.Splash:
          burst(s.x, s.y + 0.3, s.z, 18, 0.14, 6, 4.5, colours.water, 13, 0.2);
          sound.play('splash', 0.3 + v * 0.6);
          break;
        case Ev.Drown:
          burst(s.x, 0.2, s.z, 34, 0.2, 8, 7, colours.water, 14, 0.4);
          sound.play('splash', 1);
          sound.stun(true);
          shout(cur.view.look.lava ? 'Into the lava' : 'Into the water', cur.view.look.lava ? '#ffb23a' : '#bff0ee');
          chase.kick(0.7);
          input.vibrate(0.8, 0.5, 220);
          break;
        case Ev.Finish: {
          const had = resultOf(cur.spec) !== null;
          const before = addRun(cur.spec, v, () => recorder.save());
          const gap = `${(Math.abs(v - before) * DT).toFixed(3)} s`;
          const place = resultOf(cur.spec)!.times.indexOf(v) + 1;
          $('result-time').textContent = timeText(v);
          $('result-note').textContent = !before
            ? v < cur.roadTicks ? `${((cur.roadTicks - v) * DT).toFixed(1)} s faster than ${roadless(layoutOf(cur.spec.seed)) ? 'the long way round' : 'the road'}` : 'First finish. Now find a shortcut.'
            : v < before ? `New best, ${gap} faster` : `${gap} off your best${place > 1 ? `, your number ${place}` : ''}`;
          $('result').classList.toggle('record', !before || v < before);
          const pay = wallet.earn({ first: !had, best: had && v < before, beatRoad: v < cur.roadTicks, daily: cur.spec.day === today() });
          $('result-pay').innerHTML = `${BOLT}<b>+${pay.total}</b> ${pay.why}`;
          $('result-again').innerHTML = menu.again();
          sendTime(v);
          did('finish');
          if (cur.spec.day === undefined) did('random');
          if (cur.spec.day === today()) did('today');
          if (v < cur.roadTicks) did('road');
          if (before && v < before) did('best');
          $('result').hidden = false;
          showBest();
          sound.play('finish', 0.7);
          input.vibrate(0.4, 0.8, 250);
          if (!before || v < before) for (const c of PARTY) burst(s.x, s.y + 1.5, s.z, 22, 0.11, 11, 9, c, 9, 0.1);
          break;
        }
        case Ev.Start:
          break;
      }
    }
  };

  /** One puff of whatever your boost is made of, behind something moving at (vx, vy, vz). */
  const boostPuff = (x: number, y: number, z: number, vx: number, vy: number, vz: number): void => {
    const { colours: hues, shape } = outfit.boost;
    const flame = shape === 'flame';
    if (!flame && Math.random() > 0.6) return;
    const wide = flame ? 2 : 5;
    const k = flame ? 0.75 : 0.45;
    dust.emit(x, y, z, vx * k + (Math.random() - 0.5) * wide, vy * 0.7 + Math.random() * (flame ? 1 : 3), vz * k + (Math.random() - 0.5) * wide,
      flame ? 0.1 + Math.random() * 0.12 : 0.05 + Math.random() * 0.07, flame ? 0.1 + Math.random() * 0.14 : 0.5 + Math.random() * 0.6, flame ? -2 : shape === 'float' ? -1.5 : 6, flame ? 0.2 : 0.4, hues[Math.floor(Math.random() * hues.length)]);
  };

  /** In the garage a parked bike shows what you only see on the road: a ring of tyre marks, or its boost going off. */
  const showOff = (dt: number): void => {
    const yaw = bike.mesh.rotation.y;
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    const at = bike.mesh.position;
    const r = anim.rear;
    const [x, z] = [at.x + r.x * fz + r.z * fx, at.z - r.x * fx + r.z * fz];
    sample.clear();
    if (looking === 'trail') {
      laid = Math.min(1, laid + dt * 0.9);
      const plain = outfit.trail.colours[0].getHex() === 0;
      const R = 1.4;
      const n = 40;
      for (let k = 0; k <= n * laid; k++) {
        // Round and round, ending where the back tyre stands
        const a = (k / n) * Math.PI * 1.9;
        const [side, on] = [R * (1 - Math.cos(a)), -R * Math.sin(a)];
        const [px, pz] = [x + fz * side + fx * on, z - fx * side + fz * on];
        cur.world.gather(px, pz, 2);
        const y = cur.world.groundHeight(px, pz, shown.y + 0.8);
        if (Math.abs(y - shown.y) < 1) sample.draw(px, y, pz, plain ? 0.5 : 0.85, plain ? 0.085 : 0.12);
        else sample.lift();
      }
    } else if (looking === 'boost') {
      roost += dt * 110;
      while (roost >= 1) {
        roost--;
        boostPuff(x, anim.rootY + r.y + 0.45, z, -fx * 16, 0, -fz * 16);
      }
    }
  };

  /** Out of the exhaust of the parked bike. */
  const smoke = (dt: number): void => {
    const yaw = bike.mesh.rotation.y;
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    const [at, r] = [bike.mesh.position, anim.rear];
    roost += dt * 46;
    while (roost >= 1) {
      roost--;
      dust.emit(at.x + r.x * fz + r.z * fx, anim.rootY + r.y + 0.5, at.z - r.x * fx + r.z * fz, -fx * 2.6 + Math.random() - 0.5, 0.7 + Math.random() * 0.8, -fz * 2.6 + Math.random() - 0.5, 0.07 + Math.random() * 0.06, 0.5 + Math.random() * 0.5, -0.6, 1.1, SMOKE);
    }
  };

  /** Dirt off the back tyre, and flame while boosting. */
  let roost = 0;
  const trail = (dt: number): void => {
    const s = shown;
    if (s.crash > 0 || s.water > 0.05) return skids.lift();
    const c = Math.cos(s.heading);
    const n = Math.sin(s.heading);
    const r = anim.rear;
    const x = s.x + r.x * c + r.z * n;
    const z = s.z - r.x * n + r.z * c;
    const y = anim.rootY + r.y;
    const pushing = s.grounded && (tickInput.throttle > 0 || s.sliding) && s.speed > 3;
    const plain = wallet.data.worn.trail === 'trail.dirt';
    // Always a tyre line on the ground, wide and dark where the back end slides.
    const on = terrainAt(x, z);
    if (s.grounded && anim.rootY - on < 0.5) skids.draw(x, on, z, (plain ? (cur.world.surfaceAt(x, z) === 1 ? 0.5 : 0.34) : 0.62) + s.drift * 0.35, (plain ? 0.085 : 0.12) + s.drift * 0.07);
    else skids.lift();
    roost += dt * (s.boosting ? 110 : pushing ? (48 + s.drift * 110) : 0);
    while (roost >= 1) {
      roost--;
      if (s.boosting) boostPuff(x, y + 0.45, z, s.vx, s.vy, s.vz);
      if (pushing && (!s.boosting || Math.random() < 0.4)) {
        const spread = 2 + s.drift * 3;
        dust.emit(x, y + 0.08, z, s.vx * 0.72 + (Math.random() - 0.5) * spread, 0.8 + Math.random() * 2.6, s.vz * 0.72 + (Math.random() - 0.5) * spread, 0.03 + Math.random() * 0.05, 0.16 + Math.random() * 0.24, 9, 0.35, surfaceColour(x, z));
      }
    }
  };

  // --- Frame ---
  const kmh = $('kmh');
  const clockText = $('clock');
  const goalTag = $('goal');
  const goalDist = $('goal-dist');
  const goalAt = new THREE.Vector3();
  let lastKmh = -1;
  let lastClock = -1;
  let lastGoal = -1;
  let slowTick = 0;
  let last = performance.now();
  const clock = { scale: 1 }; // slow motion for checking animation and filming
  const watch = { time: 0, frames: 0, warm: false };
  const stats = { frames: 0, time: 0, worst: 0, cpu: 0, sim: 0, simTicks: 0 };

  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    if (!cur) return void ((last = now), input.poll(0));
    const { sim, view, debris, map: field } = cur;
    const raw = ((now - last) / 1000) * clock.scale;
    last = now;
    const t0 = performance.now();
    const dt = Math.min(raw, 0.1);
    input.poll(dt);

    if (riding) {
      acc += dt;
      while (acc >= DT) {
        acc -= DT;
        prev.copy(sim.s);
        input.tick(tickInput, DT, sim.s.grounded ? -1 : sim.s.airTime);
        quantise(tickInput);
        if (!sim.finished) presses.add(tickInput);
        sim.step(tickInput);
        if (sim.running || sim.finished) recorder.tick(sim.clock, sim.s);
        if (sim.evCount > 0) events();
        stats.simTicks++;
      }
    }
    stats.sim += performance.now() - t0;
    // Water or a crash ends the run: a moment to see it, then straight back to the start.
    if (riding && !sim.finished && (sim.drowned || sim.wrecked) && (over += dt) > (sim.drowned ? 0.6 : 0.95)) resetRun();
    shown.blend(prev, sim.s, riding ? acc / DT : 1);

    const boxes = !riding && menu.page === 'boxes';
    const home = !riding && menu.page !== 'pause' && !sim.running;
    wind.value += dt;
    anim.update(shown, riding || home ? dt : 0);
    anim.apply(bike.bones);
    outfit.update(wind.value, dt, riding ? shown.speed : 0);
    bike.mesh.visible = !boxes;
    if ((crate.group.visible = boxes)) {
      crate.group.position.set(shown.x, shown.y, shown.z);
      crate.group.rotation.y = shown.heading + Math.PI - 0.42 + turned;
      crate.update(dt);
    }
    bike.mesh.position.set(shown.x, anim.rootY - (sim.drowned ? over * 4 : 0), shown.z);
    if (revving > 0) {
      revving -= dt;
      if (home) {
        bike.mesh.position.y += Math.sin(wind.value * 74) * 0.012 * Math.min(1, revving * 3);
        smoke(dt);
      }
    }
    // The ghost runs on the same clock as you, and fades out when you share the same spot.
    const chasing = ghost !== null && riding && sim.running;
    if (chasing) {
      const at = sim.clock - 1 + acc / DT;
      ghost!.sample(at, ghostState);
      const d = Math.hypot(ghostState.x - shown.x, ghostState.z - shown.z);
      rivalLook.value = 0.92 * clamp((d - 1) / 4, 0, 1);
      ghostAnim.update(ghostState, dt);
      ghostAnim.apply(rival.bones);
      rival.mesh.position.set(ghostState.x, ghostAnim.rootY, ghostState.z);
      rival.mesh.rotation.y = ghostState.heading;
      rival.mesh.visible = rivalLook.value > 0.02 && at < ghost!.length * 6 + 90;
    } else rival.mesh.visible = false;

    // In the menu the bike is parked facing you, with the map stretching out behind it.
    // Side on when there is something behind it to see.
    const garage = home && menu.page === 'garage';
    parked += ((home ? (garage && looking === 'boost' ? 1.75 : 2.5) + Math.sin(wind.value * 0.15) * 0.3 + turned : 0) - parked) * (1 - Math.exp(-(riding ? 9 : 7) * dt));
    if (!home && Math.abs(parked) < 0.001) parked = 0;
    bike.mesh.rotation.y = shown.heading + parked;
    if (riding) chase.look(input.lookX, input.lookY);
    input.lookX = input.lookY = 0;
    chase.update(shown, dt, terrainAt, 0);
    // Keep the bike clear of the menu.
    const aside = !riding && !boxes && innerWidth > 900 ? 0.19 : 0;
    const up = boxes ? 0.13 : 0;
    if (Math.abs(shift - aside) + Math.abs(raise - up) > 0.0005) {
      const k = 1 - Math.exp(-7 * dt);
      shift += (aside - shift) * k;
      raise += (up - raise) * k;
      if (Math.abs(shift - aside) + Math.abs(raise - up) <= 0.0005) (shift = aside), (raise = up);
      if (shift === 0 && raise === 0) chase.camera.clearViewOffset();
      else chase.camera.setViewOffset(innerWidth, innerHeight, -shift * innerWidth, raise * innerHeight, innerWidth, innerHeight);
    }

    sun.target.position.set(shown.x + Math.sin(shown.heading) * 22, shown.y, shown.z + Math.cos(shown.heading) * 22);
    sun.position.copy(sun.target.position).addScaledVector(LIGHT, 130);
    if (riding) {
      trail(dt);
      count(dt);
      sound.lift(shown.boosting === 1);
    }
    if ((sample.mesh.visible = garage)) showOff(dt);
    dust.update(riding || boxes || home ? dt : 0);
    debris.update(riding ? dt : 0);
    view.update(shown.x, shown.z, density, reach);
    air.update(chase.camera, density);

    renderer.info.reset();
    if (usePost) post.render(scene, chase.camera, riding && settings.motionBlur ? clamp((Math.abs(shown.speed) - 6) / 20, 0, 1) : 0, raw, riding ? clamp(shown.speed / 50, 0, 1) : 0);
    else renderer.render(scene, chase.camera);
    if (riding) {
      gauges.update(dt, innerWidth, innerHeight, shown.boost, shown.boosting, touching);
      gauges.steer(shown.x, shown.z, shown.heading, field.goal, rival.mesh.visible ? rival.mesh.position : null);
      renderer.autoClear = false;
      renderer.render(gauges.scene, gauges.camera);
      renderer.autoClear = true;
    }

    if (riding) {
      sound.engine?.update(dt, Math.abs(shown.speed), tickInput.throttle, !shown.grounded, shown.boosting === 1, shown.drift, shown.crash <= 0);
      // Goal marker sticks to the edge of the screen when the goal is out of view.
      const g = field.goal;
      goalAt.set(g.x, 24, g.z).project(chase.camera);
      if (goalAt.z > 1) goalAt.set(goalAt.x > 0 ? -1 : 1, 0.5, 0);
      const gx = (clamp(goalAt.x, -0.92, 0.92) * 0.5 + 0.5) * innerWidth;
      const gy = (0.5 - clamp(goalAt.y, 0.3, 0.72) * 0.5) * innerHeight;
      goalTag.hidden = sim.finished;
      goalTag.style.transform = `translate(${gx.toFixed(1)}px, ${gy.toFixed(1)}px)`;
      if (sim.clock !== lastClock) clockText.textContent = timeText((lastClock = sim.clock));
    } else sound.engine?.update(dt, 0, 0, false, false, 0, false);

    // The rest of the page text changes a few times a second at most.
    slowTick += dt;
    if (slowTick > 0.1) {
      slowTick = 0;
      const k = shown.crash > 0 ? 0 : Math.round(Math.max(Math.abs(shown.speed), Math.hypot(shown.vx, shown.vz)) * 3.6);
      if (k !== lastKmh) kmh.textContent = String((lastKmh = k));
      const left = Math.round(Math.hypot(field.goal.x - shown.x, field.goal.z - shown.z));
      if (left !== lastGoal) goalDist.textContent = `${(lastGoal = left)} m`;
      sound.wind(riding ? Math.abs(shown.speed) : 0);
      if (riding && hintTime > 0 && (hintTime -= 0.1) <= 0) keys.classList.add('faded');
    }

    stats.frames++;
    stats.time += raw;
    stats.worst = Math.max(stats.worst, raw);
    stats.cpu += performance.now() - t0;
    // Automatic quality: a second and a half below 55 frames a second means one step down.
    if (settings.quality === 'auto' && riding && !document.hidden) {
      watch.time += raw;
      watch.frames++;
      if (watch.time > 1.5) {
        if (watch.frames / watch.time < 55 * clock.scale && watch.warm && auto > 0) {
          auto--;
          applySettings();
        }
        watch.warm = true;
        watch.time = watch.frames = 0;
      }
    } else watch.time = watch.frames = 0;
    if (stats.time >= 0.5) {
      if (!debug.hidden) {
        const r = renderer.info.render;
        debug.textContent =
          `${(stats.frames / stats.time).toFixed(0)} fps   ${((stats.time / stats.frames) * 1000).toFixed(2)} ms  worst ${(stats.worst * 1000).toFixed(1)}\n` +
          `cpu ${(stats.cpu / stats.frames).toFixed(2)} ms  sim ${((stats.sim / Math.max(1, stats.simTicks)) * 1000).toFixed(0)} us/tick\n` +
          `draws ${r.calls}  tris ${(r.triangles / 1000).toFixed(0)}k  ${renderer.domElement.width}x${renderer.domElement.height}\n` +
          `x ${shown.x.toFixed(1)}  y ${shown.y.toFixed(2)}  z ${shown.z.toFixed(1)}\n` +
          `speed ${shown.speed.toFixed(1)}  pitch ${shown.pitch.toFixed(2)}  slope ${shown.slope.toFixed(2)}`;
      }
      stats.frames = stats.time = stats.worst = stats.cpu = stats.sim = stats.simTicks = 0;
    }
  };
  dress();
  applySettings();
  menu.show('home');
  sound.feel('menu');
  requestAnimationFrame(frame);
  await choose(parseHash(location.hash) ?? dailySpec(today()));
}
const SMOKE = new THREE.Color('#d9d0cc');
const WHITE = new THREE.Color('#fff8ea');
const PARTY = ['#ffb534', '#ff6a2b', '#1d9a93', '#fff3dc'].map((c) => new THREE.Color(c));

boot().catch((err: unknown) => {
  console.error(err);
  $('sheet').innerHTML = `<h2>Bikle couldn’t start</h2><p class="lede">${err instanceof Error ? err.message : 'Unknown error'}. This game needs WebGL 2; try an up-to-date browser, and check that hardware acceleration is on.</p>`;
});
