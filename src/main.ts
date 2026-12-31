import '@fontsource-variable/bricolage-grotesque';
import './ui/style.css';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import { Sound } from './audio/sound';
import { ACTIONS, type Action } from './input/bindings';
import { Input } from './input/input';
import { mountTouch } from './input/touch';
import './install';
import { CAMERA, ChaseCamera, NORMAL_ZOOM, ZOOMS } from './render/camera';
import { clearTo, roomAbove } from './render/sight';
import { BoostFx } from './render/boost';
import { Debris, Puffs, Skids } from './render/effects';
import { Gauges } from './render/gauges';
import { BikeAnimator } from './render/bikeAnimator';
import { Air } from './render/air';
import { makeBike } from './render/bikeRig';
import { Outfit } from './render/outfit';
import { Ghosts, type Rival } from './render/ghosts';
import { markHolograms } from './render/hologram';
import { Pacer } from './render/pacer';
import { Room } from './render/room';
import { prepare } from './render/studio';
import { Post } from './render/post';
import { WorldView, ownShadow, wind } from './render/scene';
import { LIGHT, Sky } from './render/sky';
import { dailySpec, layoutOf, mapHash, mapKey, parseHash, roadless, today, wayName, type MapSpec } from './gen/spec';
import { Ghost, Recorder } from './ghost';
import { roadLine, type Look } from './gen/look';
import { Loader, type Loaded } from './loader';
import { LoadingScreen } from './ui/loading';
import { KeyTrack } from './keylog';
import { LoggedOut, ghostOf, submit, type Row } from './online';
import { loadQuests, type Deed } from './quests';
import { InputLog, MAX_TICKS } from './replay';
import { picksOn, togglePick, type Pick } from './rivals';
import { browserLang, speak } from './lang/lang';
import { loadSettings, saveSettings } from './settings';
import { addRun, markPosted, resultOf } from './store';
import { clamp } from './sim/dmath';
import { BikeSim, BikeState, Ev } from './sim/bike';
import { quantise, type SimInput } from './sim/input';
import { DT } from './sim/tuning';
import { BOXES, RARITIES, packWorn } from './items';
import { wares } from './market';
import { FilmBar, PACES } from './ui/film';
import type { Finished } from './ui/finish';
import { follow } from './pay';
import { Menu, timeText } from './ui/menu';
import { BOLT } from './ui/shop';
import type { Line } from './ui/trace';
import { Account } from './account';
import { loadWallet, wornBy } from './wallet';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

async function boot(): Promise<void> {
  await Promise.all([RAPIER.init(), document.fonts.load('700 54px "Bricolage Grotesque Variable"')]);

  const settings = loadSettings();
  if (!settings.name) {
    settings.name = `Rider ${1000 + Math.floor(Math.random() * 9000)}`;
    saveSettings(settings);
  }
  const language = (): Promise<void> => speak(settings.lang === 'auto' ? browserLang() : settings.lang).catch(() => {});
  await language();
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
  scene.add(bike.mesh);
  const dust = new Puffs(320);
  const boost = new BoostFx();
  const skids = new Skids();
  const air = new Air();
  scene.add(dust.mesh, boost.group, skids.mesh, air.mesh);
  ownShadow(bike.mesh);
  const chase = new ChaseCamera();
  const gauges = new Gauges();
  const post = new Post(renderer);
  /** The shop, the box store and the garage, built when somebody first goes to one of them. */
  let built: Room | null = null;
  const room = (): Room => {
    if (!built) {
      built = new Room();
      built.boost.detail = sparks;
    }
    return built;
  };
  let sparks = 1; // how much there is to see of a boost
  let furnished = false; // and ready to be drawn
  let still = false; // the last picture of it stays on the screen

  // --- The map being ridden ---
  interface Current extends Loaded { sim: BikeSim; view: WorldView; debris: Debris }
  const loader = new Loader();
  let cur!: Current;
  let ready = false; // false while another map is being built
  let picked = parseHash(location.hash) ?? dailySpec(today()); // the map in the menu, which may not be built yet
  let seen: Look | null = null; // what is known of it until then
  let covered = false; // the loading screen still hides the first moment of a ride
  const recorder = new Recorder();
  const presses = new InputLog();
  /** Runs from the leaderboard fetched so far, by number. */
  const runs = new Map<number, Ghost>();
  const runTicks = new Map<number, number>(); // how long each of them took
  const outfits = new Map<number, ReturnType<typeof wornBy>>(); // and what they wear
  const fetching = new Set<number>();
  let over = 0; // seconds since the run ended in water or a crash
  let since = 0; // ticks since your clock stopped; the ghosts ride on
  let done: Finished | null = null; // the run that has just ended, until its menu opens
  let coast = 0; // seconds until then

  const terrainAt = (x: number, z: number): number => cur.world.landHeight(x, z, shown.y + 2);
  const anim = new BikeAnimator(terrainAt);
  const sight = { clear: (a: THREE.Vector3, b: THREE.Vector3) => clearTo(cur.world, a, b), above: (p: THREE.Vector3) => roomAbove(cur.world, p, 24) };
  const ghosts = new Ghosts(terrainAt, $('names'));
  scene.add(ghosts.group);
  const sound = new Sound();
  const mix = (): void => sound.mix({ ...settings, music: settings.musicOn ? settings.music : 0 });
  mix();
  const account = new Account(wallet, settings, () => saveSettings(settings));
  const quests = loadQuests((n, day, which) => account.earn(n, day, which));
  account.quests = quests;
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
    { ratio: 1, shadow: 512, density: 0.15, reach: 0.4, fog: 480, post: false, sparks: 0.2 },
    { ratio: 1.25, shadow: 1024, density: 0.35, reach: 0.65, fog: 700, post: false, sparks: 0.4 },
    { ratio: 1.5, shadow: 1536, density: 0.65, reach: 0.85, fog: 880, post: true, sparks: 0.6 },
    { ratio: 2, shadow: 3072, density: 1, reach: 1, fog: 1080, post: true, sparks: 1 },
  ];
  /** Indoors there is less to draw, and a slow machine only has to give up some sharpness. */
  const CRISP = [2, 1.5, 1.15, 0.85];
  let crisp = 0;
  let within = false; // the shop, the box store or the garage is on the screen, and not the map
  const sharpen = (): void => {
    const { quality: q, sharpness } = settings;
    const most = q === 'auto' ? (within ? CRISP[crisp] : LEVELS[auto].ratio) : LEVELS[q === 'high' ? 3 : q === 'medium' ? 2 : 0].ratio;
    const ratio = sharpness === 'match' ? Math.min(devicePixelRatio, most) : devicePixelRatio * sharpness;
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  };
  let haunted = settings.ghost;
  let auto = matchMedia('(pointer: coarse)').matches ? 2 : 3;
  const applySettings = (): void => {
    void language();
    const q = settings.quality;
    const l = LEVELS[q === 'auto' ? auto : q === 'high' ? 3 : q === 'medium' ? 2 : 0];
    sharpen();
    usePost = l.post;
    if (!usePost) post.free();
    boost.detail = sparks = l.sparks;
    if (built) built.boost.detail = sparks;
    density = { match: l.density, off: 0, thin: 0.4, thick: 1 }[settings.grass];
    const far = { match: l, near: LEVELS[0], medium: LEVELS[1], far: LEVELS[3], most: { reach: 1.7, fog: 1900 } }[settings.reach];
    reach = far.reach;
    fog.far = far.fog;
    fog.near = far.fog * 0.1;
    chase.camera.far = far.fog * 1.15;
    const shadow = { match: l.shadow, off: 0, low: 1024, medium: 2048, high: 4096 }[settings.shadows];
    sun.castShadow = shadow > 0;
    if (shadow > 0 && sun.shadow.mapSize.x !== shadow) {
      sun.shadow.mapSize.set(shadow, shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    if (cur) cur.view.shadows(shadow > 512);
    if (haunted !== settings.ghost) {
      haunted = settings.ghost;
      loadGhosts();
    }
    CAMERA.shake = settings.shake ? 1 : 0;
    mix();
    pacer.limit = settings.frames;
    CAMERA.fovGain = settings.rush ? 26 : 0;
    air.mesh.visible = settings.specks;
    fps.hidden = !settings.showFps;
    goalTag.classList.toggle('off', !settings.goalTag);
    $('names').hidden = !settings.names;
    $('unit').textContent = settings.units === 'mph' ? 'mph' : 'km/h';
    lastKmh = -1;
    document.documentElement.style.setProperty('--hud', String(settings.hud));
    resize();
    showHints();
  };
  /** Put on what is worn, or something that is only being tried on. */
  const dress = (worn = wallet.data.worn): void => {
    outfit.wear(worn);
    anim.pedals = outfit.pedals;
    const { colours: hues, dashed } = outfit.trail;
    boost.wear(outfit.boost.shape, outfit.boost.colours);
    skids.dye(hues, dashed);
    settings.paint = wallet.paint();
  };
  const resize = (): void => {
    // The menu grows with the screen, so it fills a big monitor the way it fills a laptop.
    document.documentElement.style.setProperty('--z', Math.min(2.2, Math.max(1, Math.min(innerWidth / 1440, innerHeight / 780))).toFixed(3));
    renderer.setSize(innerWidth, innerHeight, false);
    still = false; // that wiped it
    chase.camera.aspect = innerWidth / innerHeight;
    chase.camera.updateProjectionMatrix();
    placeMap();
  };
  const placeMap = (): void => {
    const el = $('mini');
    el.hidden = !settings.minimap;
    const r = el.getBoundingClientRect();
    const edge = el.clientLeft * settings.hud;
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
    menu.device();
    keys.hidden = settings.hints === 'off';
    keys.classList.remove('faded');
    hintTime = settings.hints === 'always' ? Infinity : 14;
    touching = input.device === 'touch';
    document.body.classList.toggle('touching', touching);
    placeMap();
    $('touch').hidden = !riding || !(touching || matchMedia('(pointer: coarse)').matches);
  };
  const play = (): void => {
    if (loading.open) return;
    if (!ready || mapKey(picked) !== mapKey(cur.spec)) return void embark();
    ride();
  };
  const ride = (): void => {
    sound.start();
    if (menu.open) sound.ui('start');
    sound.feel('ride');
    dress();
    riding = true;
    input.enabled = true;
    input.release();
    menu.hide();
    menu.keepFull();
    hud.classList.add('on');
    showHints();
    canvas.focus();
    if (matchMedia('(pointer: fine)').matches) lock();
  };
  const pause = (): void => {
    if (!riding) return;
    const over = done; // finished already: no pause card, but how it went
    done = null;
    riding = false;
    input.enabled = false;
    input.release();
    hud.classList.remove('on');
    $('touch').hidden = true;
    if (document.pointerLockElement) document.exitPointerLock();
    quests.flush();
    sound.lift(false);
    sound.feel('pause');
    if (over) menu.finish(over);
    else menu.show('pause');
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
    over = since = 0;
    done = null;
    loadGhosts();
    acc = 0;
    anim.reset();
    chase.reset();
    debris.clear();
    view.restoreLoose();
    post.cut();
    skids.clear();
    boost.clear();
  };
  const restart = (): void => {
    if (loading.open) return;
    // Another map is picked in the menu: that one, then.
    if (!ready || mapKey(picked) !== mapKey(cur.spec)) return play();
    resetRun();
    if (!riding) play();
  };
  /** Your best run and everyone picked on the leaderboard. Whoever still has to be fetched joins in when they arrive. */
  const loadGhosts = (): void => {
    if (!cur) return;
    const list: Rival[] = [];
    const mine = resultOf(cur.spec)?.ghost;
    if (settings.ghost && mine) list.push({ name: settings.name, ghost: new Ghost(mine), worn: wallet.data.worn, mine: true });
    for (const p of picksOn(cur.spec)) {
      if (p.me && mine) continue; // already there
      const g = runs.get(p.id);
      if (g) list.push({ name: p.name, ghost: g, worn: p.me ? wallet.data.worn : outfits.get(p.id)!, mine: !!p.me });
      else void fetchRun(cur.spec, p);
    }
    ghosts.set(list);
  };
  const fetchRun = async (spec: MapSpec, p: Pick): Promise<void> => {
    if (fetching.has(p.id)) return;
    fetching.add(p.id);
    try {
      const run = await ghostOf(p.id);
      const g = new Ghost(run.ghost);
      if (g.length < 2) return;
      runs.set(p.id, g);
      outfits.set(p.id, wornBy(run));
      runTicks.set(p.id, run.ticks);
      if (cur && mapKey(spec) === mapKey(cur.spec)) loadGhosts();
    } catch {
      // Not to be had right now; the next run asks again.
    } finally {
      fetching.delete(p.id);
    }
  };
  /** Where a recorded run went. */
  const lineFrom = (g: Ghost): Line => {
    const at = new Float32Array(g.length * 2);
    const s = new BikeState();
    for (let i = 0; i < g.length; i++) {
      g.sample(i * 6, s);
      at[i * 2] = s.x;
      at[i * 2 + 1] = s.z;
    }
    return { at, secs: g.length / 20 };
  };
  /** What the little bike on the map picture rides: your best run, or else the road. Where there is no road, that's yours to find. */
  const lineOf = (): Line | null => {
    const mine = resultOf(picked);
    if (mine?.ghost) return lineFrom(new Ghost(mine.ghost));
    const here = shows();
    const road = here ? roadLine(cur.map) : seen?.road;
    return road ? { at: road, secs: (here ? cur.roadTicks : seen!.roadTicks) * DT } : null;
  };
  /** Is the picked map the one that stands there already? */
  const shows = (): boolean => ready && mapKey(picked) === mapKey(cur.spec);
  const BROKEN = 'This map couldn’t be built. Try another one.';
  /** Pick a map in the menu. That only gets its picture; the map itself is built when somebody rides it. */
  const loading: LoadingScreen = new LoadingScreen(() => back());
  /** Away from the loading screen, to where you were. */
  const back = (): void => {
    if (!loading.open || loading.sure) return;
    loader.cancel();
    ready = !!cur;
    loading.hide();
    void choose(picked);
  };
  const choose = async (spec: MapSpec): Promise<void> => {
    if (film) endFilm();
    picked = spec;
    seen = null;
    turned = 0;
    history.replaceState(null, '', location.pathname + location.search + (spec.day === today() ? '' : mapHash(spec)));
    // The very first one is what stands behind the menu.
    if (!cur) return void (await load(spec));
    if (shows()) loader.cancel();
    menu.refresh(spec);
    if (shows()) return;
    try {
      const look = await loader.look(spec);
      if (!look || picked !== spec) return;
      seen = look;
      menu.refresh(spec);
    } catch (err) {
      console.error(err);
      if (picked === spec) menu.refresh(spec, BROKEN);
    }
  };
  /** Behind the loading screen: build the picked map. False if that didn't work, or if somebody went back. */
  const cover = async (): Promise<boolean> => {
    const spec = picked;
    sound.start();
    loading.show(spec, seen);
    const ok = await (building && mapKey(building.spec) === mapKey(spec) ? building.done : load(spec));
    if (!ok) {
      // Gone back already, or broken.
      if (loading.open) loading.hide();
      return false;
    }
    loading.step(1);
    await loading.read();
    return true;
  };
  /** Ride the picked map, which has to be built first. */
  const embark = async (): Promise<void> => {
    if (!(await cover())) return;
    covered = true;
    ride();
    await settled();
    covered = false;
    loading.hide();
  };
  /** The first pictures of a new map take longer. Ends when they run smoothly, or after a second and a half. */
  const settled = (): Promise<void> => new Promise((done) => {
    let [good, before] = [0, performance.now()];
    const end = before + 1500;
    const look = (now: number): void => {
      good = now - before < 40 ? good + 1 : 0;
      before = now;
      if (good >= 6 || now > end || document.hidden) done();
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  /** Build a map in the background, then swap it in. */
  let building: { spec: MapSpec; done: Promise<boolean> } | null = null;
  const load = (spec: MapSpec): Promise<boolean> => {
    const mine = { spec, done: construct(spec).finally(() => building === mine && (building = null)) };
    building = mine;
    return mine.done;
  };
  const construct = async (spec: MapSpec): Promise<boolean> => {
    ready = false;
    menu.refresh(spec);
    let next: Loaded | null;
    try {
      next = await loader.load(spec, (l) => {
        if (picked !== spec) return;
        seen = l;
        loading.picture(l);
        loading.step(0.75, 1.6);
        menu.refresh(spec);
      });
    } catch (err) {
      console.error(err);
      ready = !!cur;
      menu.refresh(spec, BROKEN);
      return false;
    }
    if (!next) return false;
    // Let the loading screen move on before the big step.
    if (loading.open) {
      loading.last();
      loading.step(0.9);
      await new Promise((r) => setTimeout(r, 60));
    }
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
    if (import.meta.env.DEV) Object.assign(window, { game: { cur, sim: cur.sim, world: cur.world, input, chase, anim, renderer, settings, play, pause, restart, choose, stats, clock, levels: () => auto, scene, ghosts, film: () => film, bike, presses, wallet, outfit, room, air, sound, dress, apply: applySettings } });
    menu.refresh(spec);
    return true;
  };
  // --- Watching a run from the leaderboard ---
  interface Film { spec: MapSpec; ghost: Ghost; keys: KeyTrack; at: number; end: number; playing: boolean; up: boolean }
  let film: Film | null = null;
  const bar = new FilmBar({ toggle: () => toggleFilm(), seek: (k) => film && seek(k * film.end), close: () => endFilm(), camera: () => switchCamera(), pace: (k) => setPace(k) });
  /** What the rider you watch had pressed, for runs since the leaderboard keeps that. */
  const tracks = new Map<number, KeyTrack>();
  const pressing: SimInput = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 };
  let pace = 1;
  /** As the screen shows it. */
  const speedNow = (): number => (shown.crash > 0 ? 0 : Math.round(Math.max(Math.abs(shown.speed), Math.hypot(shown.vx, shown.vz)) * (settings.units === 'mph' ? 2.23694 : 3.6)));
  const setPace = (k: number): void => {
    pace = k;
    bar.pace(k);
    sound.ui('tab');
  };
  const showRun = async (spec: MapSpec, row: Row): Promise<void> => {
    // A rider who gets faster keeps their place in the list, so the time has to match as well.
    const known = tracks.has(row.id) && runTicks.get(row.id) === row.ticks && runs.get(row.id);
    const sent = known ? null : await ghostOf(row.id);
    const g = known || new Ghost(sent!.ghost);
    if (sent) {
      tracks.set(row.id, new KeyTrack(sent.keys ?? ''));
      outfits.set(row.id, wornBy(sent));
    }
    if (g.length < 2) throw new Error('Nothing to watch');
    runs.set(row.id, g);
    runTicks.set(row.id, row.ticks);
    if (mapKey(spec) !== mapKey(cur.spec) || !ready) {
      picked = spec;
      seen = null;
      if (!(await cover())) return;
      loading.hide();
    } else picked = spec;
    // Gone somewhere else while it loaded
    if (!menu.open || menu.page !== 'board' || !ready || mapKey(spec) !== mapKey(cur.spec)) return;
    sound.start();
    resetRun();
    ghosts.hide();
    dress(row.me ? undefined : outfits.get(row.id));
    pace = 1;
    film = { spec, ghost: g, keys: tracks.get(row.id)!, at: 0, end: Math.min(row.ticks, (g.length - 1) * 6), playing: true, up: false };
    shown.copy(prev);
    seek(0);
    parked = 0;
    menu.hide();
    sound.feel('ride');
    bar.open(row.me ? 'Your run' : row.name, timeText(row.ticks), input.style, pace, !!row.me);
    bar.pressed.open(settings, input.device, input.style);
  };
  const seek = (ticks: number): void => {
    if (!film) return;
    film.at = clamp(ticks, 0, film.end);
    film.ghost.sample(film.at, shown);
    film.up = !shown.grounded;
    // What was smashed later is whole again.
    cur.world.reset();
    cur.view.restoreLoose();
    cur.debris.clear();
    anim.reset();
    chase.reset();
    skids.clear();
    boost.clear();
    post.cut();
  };
  const jumpBy = (secs: number): void => film ? seek(film.at + secs / DT) : undefined;
  const toggleFilm = (): void => {
    if (!film) return;
    sound.ui('tap');
    if (film.at >= film.end) seek(0), (film.playing = true);
    else film.playing = !film.playing;
  };
  const endFilm = (): void => {
    if (!film) return;
    const { spec } = film;
    film = null;
    bar.close();
    sound.lift(false);
    resetRun();
    dress();
    sound.feel('menu');
    menu.returnTo(spec);
  };
  /** One drawn frame of a replay. A recording has places and speeds in it, so what they set off is worked out again. */
  const roll = (dt: number): void => {
    const f = film!;
    let left = f.playing ? dt / DT : 0;
    if (!f.playing) f.ghost.sample(f.at, shown);
    // In small steps, or at four times the speed it would jump past what it should smash.
    while (left > 0 && f.playing) {
      f.at = Math.min(f.end, f.at + Math.min(left, 4));
      left -= 4;
      if (f.at >= f.end) f.playing = false;
      f.ghost.sample(f.at, shown);
      const up = !shown.grounded;
      if (up && !f.up) {
        anim.jumped();
        sound.play('land', 0.2, 1.5);
      } else if (!up && f.up) {
        anim.landed(8);
        sound.play('land', 0.5);
      }
      f.up = up;
      const { world, view, debris, map: field } = cur;
      world.gather(shown.x, shown.z, 2.5);
      for (let k = 0; k < world.nearCount; k++) {
        const i = world.near[k];
        const o = field.obstacles[i];
        if (!o.breakable || shown.y > o.y + o.hy || shown.y + 1.6 < o.y - o.hy) continue;
        const [s, c] = [Math.sin(o.yaw), Math.cos(o.yaw)];
        const [dx, dz] = [shown.x - o.x, shown.z - o.z];
        if (Math.abs(dx * c - dz * s) > o.hx + 0.6 || Math.abs(dx * s + dz * c) > o.hz + 0.9) continue;
        world.broken[i] = 1;
        view.hideLoose(i);
        debris.shatter(o, shown.vx, shown.vz);
        sound.play('wood', 0.7);
      }
    }
    if (!f.keys.empty) f.keys.at(f.at, pressing);
    bar.pressed.update(f.keys.empty ? null : pressing, String(speedNow()));
    bar.update(f.at / f.end, timeText(Math.round(f.at)), f.playing);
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
      account,
      quests,
      sound: (name, rate) => sound.ui(name, rate),
      rev: () => {
        if (!ready) return;
        revving = 0.75;
        sound.ui('rev');
        input.vibrate(0.3, 0.6, 300);
      },
      dress: () => dress(),
      room,
      settled: async () => {
        // The first time, all the rooms are got ready together, with the door still shut. After that you just walk from one to the next.
        if (!furnished) {
          const r = room();
          r.stock(wares(today()));
          r.hang(wallet.data.worn);
          for (const kind of [...BOXES].reverse()) r.crate.show(kind);
          await Promise.all([renderer.compileAsync(r.scene, r.camera), prepare()]).catch(console.error); // the door goes up whatever happens
          r.unpack(renderer);
          furnished = true;
        }
        await settled();
      },
      unbox: async () => {
        sound.start();
        sound.play('rattle', 0.45);
        // The light says nothing yet about what is in it.
        await room().crate.open('#ffd98a');
        sound.play('wood', 0.3);
      },
      still: (on) => (still = on),
      cheer: (item) => {
        const tier = RARITIES.indexOf(item.rarity);
        sound.play('reveal', 0.45 + tier * 0.08, 0.9 + tier * 0.09);
        room().present(item, wallet.data.worn);
      },
      play,
      restart,
      leave,
      changed: () => {
        applySettings();
        account.renamed();
      },
      choose: (spec) => void choose(spec),
      picture: (spec) => loader.picture(spec),
      toggleGhost: (spec, row) => {
        let now: 'on' | 'off' | 'full';
        if (row.me && resultOf(spec)?.ghost) {
          settings.ghost = !settings.ghost;
          saveSettings(settings);
          now = settings.ghost ? 'on' : 'off';
        } else now = togglePick(spec, { id: row.id, name: row.name, ...(row.me ? { me: true } : {}) });
        if (cur && mapKey(spec) === mapKey(cur.spec)) loadGhosts();
        return now;
      },
      watch: showRun,
      current: () => (!shows() ? seen && { spec: picked, preview: seen.picture, start: seen.start, goal: seen.goal, bike: { ...seen.start, heading: 0 }, roadTicks: seen.roadTicks, line: lineOf() } : { spec: cur.spec, preview: cur.built.preview, start: cur.map.spawn, goal: cur.map.goal, bike: cur.sim.s, roadTicks: cur.roadTicks, line: lineOf() }),
    },
    picked,
  );
  let looks = '';
  account.changed = (who) => {
    const now = packWorn(wallet.data.worn);
    if (now !== looks) {
      looks = now;
      dress();
      if (furnished) room().hang(wallet.data.worn);
    }
    menu.known(who);
  };
  const way = new URLSearchParams(location.search).get('login'); // Google sent somebody back, but not logged in
  if (way !== null) history.replaceState(null, '', location.pathname + location.hash);
  account.returned();
  /** Asks who this is, now or as soon as there is a connection. */
  const meet = (): void => void account.load().then(() => way !== null && !account.me && menu.login(way === 'password' ? 'There is an account with this address already. Log in with your password.' : 'Logging in with Google didn’t work. Try again.'), () => setTimeout(meet, 20000));
  meet();
  follow(async () => {
    const { came, won } = await account.sync();
    if (won.length) menu.award(won);
    return came;
  }, (deals) => menu.arrived(deals));

  let wasLocked = false;
  let fullAt = -Infinity; // when full screen was last switched with a key
  document.addEventListener('pointerlockchange', () => {
    const now = document.pointerLockElement === canvas;
    if (wasLocked && !now && riding) {
      // Going in or out of full screen lets go of the mouse too. That is no reason to stop: take it back.
      if (performance.now() - fullAt < 1500) setTimeout(() => riding && !document.pointerLockElement && document.hasFocus() && lock(), 350);
      else pause();
    }
    wasLocked = now;
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (riding && e.pointerType === 'mouse' && !document.pointerLockElement) lock();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    if (document.hidden && film) film.playing = false;
    quests.flush();
    sound.sleep(document.hidden, settings.background && settings.musicOn);
  });
  input.onAction = (a: Action): void => {
    if (loading.open) return;
    if (film) return a === 'restart' ? seek(0) : a === 'pause' ? toggleFilm() : undefined;
    if (menu.finished) {
      // The finish menu: only going again, and not with a press that was still meant for the bike.
      if (a === 'restart' && !menu.early) restart();
      return;
    }
    if (a === 'restart') restart();
    else if (a === 'recentre') chase.recentre();
    else if (a === 'camera') switchCamera();
    else if (a === 'nearer' || a === 'farther') zoomBy(a === 'nearer' ? -1 : 1);
    else if (riding) pause();
    else if (menu.open) play();
  };
  // Browsers keep a page silent until the first click or key.
  for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, () => sound.start(), { once: true });
  addEventListener('hashchange', () => {
    const spec = parseHash(location.hash);
    if (!spec || loading.open) return;
    if (riding) pause();
    menu.show('home');
    sound.feel('menu');
    void choose(spec);
  });
  // Drag beside the menu to look round the bike.
  $('menu').addEventListener('pointermove', (e) => {
    if (e.target !== $('menu') || !(e.buttons & 1)) return;
    if (menu.inside) room().spin(e.movementX * 0.008);
    else turned -= e.movementX * 0.008;
  });
  input.onDevice = () => {
    showHints();
    if (film) bar.pressed.open(settings, input.device, input.style);
  };
  $('t-camera').addEventListener('click', () => switchCamera());
  $('t-restart').addEventListener('click', restart);
  $('t-pause').addEventListener('click', pause);

  const debug = $('debug');
  addEventListener('keydown', (e) => {
    if (input.capture || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (loading.open) {
      if (e.code === 'Escape') sound.ui('back'), back();
      return;
    }
    const typing = e.target instanceof HTMLInputElement && !['checkbox', 'range'].includes(e.target.type);
    const bound = ACTIONS.some((a) => settings.bindings.keys[a].includes(e.code));
    if (film && filmKey(e.code)) return e.preventDefault();
    if (e.code === 'F11' || (e.code === 'KeyF' && !typing && !bound)) fullAt = performance.now();
    if (e.code === 'Escape' && riding) pause();
    else if (menu.open && !(typing && e.code !== 'Escape') && !bound && menu.key(e.code)) e.preventDefault();
    else if (e.code === 'KeyM' && !typing && !bound) menu.toggleMusic();
    else if (e.code === 'KeyF' && !typing && !bound) menu.toggleFull();
    else if (e.code === 'Backquote' || e.code === 'F8') debug.hidden = !debug.hidden;
  });

  // --- Replays ---
  const outOfMenu = input.onMenu;
  input.onMenu = (m, again): void => {
    if (loading.open) {
      if (m === 'back' || m === 'ok') sound.ui('back'), back();
      return;
    }
    if (!film) return outOfMenu(m, again);
    if (again) return;
    if (m === 'ok') toggleFilm();
    else if (m === 'back') {
      sound.ui('back');
      endFilm();
    } else if (m === 'square') switchCamera();
    else if (m === 'slower' || m === 'faster') paceBy(m === 'slower' ? -1 : 1);
    else if (m === 'up' || m === 'down') zoomBy(m === 'up' ? -1 : 1);
    else if (m === 'left' || m === 'right') jumpBy(m === 'left' ? -3 : 3);
    else if (m === 'tabLeft' || m === 'tabRight') jumpBy(m === 'tabLeft' ? -10 : 10);
  };
  /** Space is a key you ride with, but not while you watch. */
  addEventListener('keydown', (e) => {
    const { keys } = settings.bindings;
    if (film && !e.repeat && keys.camera.includes(e.code)) switchCamera();
    if (film && keys.nearer.includes(e.code)) zoomBy(-1);
    if (film && keys.farther.includes(e.code)) zoomBy(1);
    if (film && e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      toggleFilm();
    }
  });
  const paceBy = (by: number): void => setPace(PACES[clamp(PACES.indexOf(pace as (typeof PACES)[number]) + by, 0, PACES.length - 1)]);
  const filmKey = (code: string): boolean => {
    if (code === 'Escape') endFilm();
    else if (code === 'ArrowLeft') jumpBy(-3);
    else if (code === 'ArrowRight') jumpBy(3);
    else if (code === 'ArrowUp') paceBy(1);
    else if (code === 'ArrowDown') paceBy(-1);
    else if (/^Digit[1-5]$/.test(code)) setPace(PACES[Number(code[5]) - 1]);
    else return false;
    return true;
  };
  canvas.addEventListener('pointermove', (e) => {
    if ((film && e.buttons & 1) || (riding && e.pointerType === 'touch')) chase.look(-e.movementX * 0.006, e.movementY * 0.004);
  });

  // A mouse wheel clicks once per notch; a touchpad sends many small bits that add up to one.
  let wheeled = 0;
  let wheelAt = 0;
  addEventListener('wheel', (e) => {
    if (!riding && !film) return;
    e.preventDefault();
    if (e.timeStamp - wheelAt > 250 || wheeled * e.deltaY < 0) wheeled = 0;
    wheelAt = e.timeStamp;
    wheeled += e.deltaMode === 1 ? e.deltaY * 34 : e.deltaY;
    if (Math.abs(wheeled) < 60) return;
    zoomBy(Math.sign(wheeled));
    wheeled = 0;
  }, { passive: false });
  const zoomTag = $('zoom');
  /** Closer or farther, and for a moment the screen shows how far. */
  const zoomBy = (by: number): void => {
    const next = clamp(settings.zoom + by, 1, ZOOMS.length);
    if (next !== settings.zoom) {
      settings.zoom = next;
      saveSettings(settings);
      sound.ui('tab');
    }
    zoomTag.innerHTML = `<span>Camera</span>${ZOOMS.map((_, i) => `<i${i < next ? ' class="on"' : ''}></i>`).join('')}`;
    zoomTag.classList.remove('pop');
    void zoomTag.offsetWidth;
    zoomTag.classList.add('pop');
  };

  // --- Quests ---
  const toast = $('toast');
  const tell = (html: string): void => {
    toast.innerHTML = html;
    toast.classList.remove('pop');
    void toast.offsetWidth;
    toast.classList.add('pop');
  };
  const switchCamera = (): void => {
    const free = settings.camera !== 'free';
    settings.camera = free ? 'free' : 'chase';
    saveSettings(settings);
    sound.ui('tab');
    const by = { pad: `Turn it with the ${settings.swapSticks ? 'left' : 'right'} stick`, touch: 'Drag on the right side to turn it', keyboard: 'Turn it with the mouse' }[input.device];
    tell(free ? `<b>Free camera</b><span>${by}</span>` : '<b>Chase camera</b><span>Stays behind the bike</span>');
  };
  const did = (deed: Deed, n = 1): string[] => {
    const ended = quests.add(deed, n);
    for (const q of ended) {
      tell(`<b>${q.text}</b><span>${BOLT}${q.pay} on the pit board</span>`);
      sound.ui('done');
    }
    return ended.map((q) => q.text);
  };
  input.onShaky = () => {
    saveSettings(settings);
    tell('<b>Vibration is off</b><span>It was disconnecting your controller</span>');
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
  /** How much of the dirt there is to be. */
  const share = (): number => ({ full: 1, less: 0.4, off: 0 })[settings.dirt];
  const burst = (x: number, y: number, z: number, n: number, size: number, up: number, spread: number, colour: THREE.Color, gravity: number, grow: number): void => {
    n *= share();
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
    bestLine.textContent = r ? `Best ${timeText(r.times[0])}` : `${wayName(cur.spec)} ${timeText(cur.roadTicks)}`;
  };
  const NAMES = ['', '', 'Double ', 'Triple ', 'Quad '];

  /** Send a finished run to the leaderboard, if it is your fastest there. Resolves to what went wrong, or nothing. */
  const sendTime = async (ticks: number): Promise<string> => {
    const { spec } = cur;
    const { me } = account;
    if (!me) return ''; // the menu says how to make it count
    const known = resultOf(spec);
    const have = known?.by === me.id ? known.posted : 0;
    if (have && have <= ticks) return '';
    if (ticks > MAX_TICKS) return `Only runs under ${(MAX_TICKS * DT) / 60} minutes go on the leaderboard.`;
    try {
      markPosted(spec, (await submit(spec, presses.save())).best, me.id);
      return '';
    } catch (e) {
      const { name, message } = e as Error;
      if (e instanceof LoggedOut) return account.gone(), '';
      return e instanceof TypeError || name === 'TimeoutError' ? 'The leaderboard can’t be reached. Your time is saved here.' : message;
    }
  };

  /** Prizes of days that are over. Asked for while the start screen is open, until the server has settled yesterday. */
  let askAt = 0;
  const claim = async (): Promise<void> => {
    if (!account.me || wallet.data.prized >= today() - 1 || performance.now() < askAt) return;
    askAt = performance.now() + 60000;
    try {
      const { won } = await account.sync();
      if (won.length) menu.award(won);
    } catch {
      // No leaderboard right now: ask again in a while.
    }
  };

  const events = (): void => {
    const { sim, view, debris, map: field } = cur;
    const s = sim.s;
    for (let e = 0; e < sim.evCount; e++) {
      const v = sim.evValue[e];
      switch (sim.evType[e] as Ev) {
        case Ev.Jump:
          input.jumped();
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
        case Ev.Merge: {
          shout(`${NAMES[v] && v > 2 ? NAMES[v] : v > 4 ? v + 'x ' : ''}${v > 2 ? 'merge flip' : 'Merge flip'}`, '#8ff0cf');
          gauges.pulse('#8ff0cf');
          sound.play('flip', 0.7, 0.9 + v * 0.12);
          chase.kick(0.4);
          did('flip', v);
          did('front', sim.evIndex[e]);
          did('double');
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
          const { spec } = cur;
          const before = addRun(spec, v, () => recorder.save(), () => presses.save(), account.me?.id);
          const record = !before || v < before;
          const place = resultOf(spec)!.times.indexOf(v) + 1;
          const note = !before
            ? v < cur.roadTicks ? `${((cur.roadTicks - v) * DT).toFixed(1)} s faster than ${roadless(layoutOf(spec.seed)) ? 'the long way round' : 'the road'}` : 'First finish. Now find a shortcut.'
            : record ? 'New best' : place > 1 ? `Your number ${place} on this map` : 'As fast as your best';
          const rivals = picksOn(spec).filter((p) => !p.me && runTicks.has(p.id)).map((p) => ({ name: p.name, ticks: runTicks.get(p.id)! }));
          const ended = [
            ...did('finish'),
            ...(spec.day === undefined ? did('random') : []),
            ...(spec.day === today() ? did('today') : []),
            ...(v < cur.roadTicks ? did('road') : []),
            ...(before && record ? did('best') : []),
          ];
          done = { spec, ticks: v, before, note, line: lineFrom(new Ghost(recorder.save())), ghosts: rivals.sort((a, b) => a.ticks - b.ticks), quests: ended, sent: sendTime(v) };
          coast = 1.2;
          shout(record ? 'New best!' : 'Finish!', '#ffd257');
          showBest();
          sound.play('finish', 0.7);
          input.vibrate(0.4, 0.8, 250);
          if (record) for (const c of PARTY) burst(s.x, s.y + 1.5, s.z, 22, 0.11, 11, 9, c, 9, 0.1);
          break;
        }
        case Ev.Start:
          break;
      }
    }
  };

  /** Where the boost comes out: behind the back wheel, however the bike is turned. */
  const nozzle = { at: new THREE.Vector3(), back: new THREE.Vector3(), v: new THREE.Vector3() };
  const aim = (yaw: number, pitch: number, vx: number, vy: number, vz: number): typeof nozzle => {
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    const [s, c] = [Math.sin(pitch), Math.cos(pitch)];
    const r = anim.rear;
    nozzle.back.set(-fx * c, -s, -fz * c);
    nozzle.at.set(bike.mesh.position.x + r.x * fz + r.z * fx - fx * s * 0.52, bike.mesh.position.y + r.y + c * 0.52, bike.mesh.position.z - r.x * fx + r.z * fz - fz * s * 0.52).addScaledVector(nozzle.back, 0.3);
    nozzle.v.set(vx, vy, vz);
    return nozzle;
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

  /** What the bike itself lets out: smoke from a chimney all the time, fire from a mouth while boosting. */
  const spout = new THREE.Vector3();
  const mouth = new THREE.Vector3();
  let steam = 0;
  const breathe = (dt: number, riding: boolean): void => {
    const kind = outfit.puff(spout);
    if (!kind || (kind === 'fire' && !(riding && shown.boosting)) || shown.crash > 0 || shown.water > 0.05) return;
    const yaw = bike.mesh.rotation.y;
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    const at = bike.mesh.position;
    const [x, y, z] = [at.x + spout.x * fz + spout.z * fx, at.y + spout.y, at.z - spout.x * fx + spout.z * fz];
    const [vx, vy, vz] = riding ? [shown.vx, shown.vy, shown.vz] : [0, 0, 0];
    steam += dt * (kind === 'fire' ? 60 : riding ? 14 + Math.abs(shown.speed) * 0.6 : 9);
    while (steam >= 1) {
      steam--;
      const r = (k: number): number => (Math.random() - 0.5) * k;
      if (kind === 'smoke') dust.emit(x + r(0.06), y, z + r(0.06), vx * 0.55 + r(0.5), Math.max(0, vy * 0.5) + 1.3 + Math.random(), vz * 0.55 + r(0.5), (riding ? 0.035 : 0.06) + Math.random() * 0.04, (riding ? 0.3 : 0.7) + Math.random() * (riding ? 0.35 : 0.7), -0.8, 1.2, STEAM);
      else {
        const push = 11 + Math.random() * 6;
        boost.breath(mouth.set(x, y, z), vx + fx * push + r(2.4), vy + r(1.6), vz + fz * push + r(2.4));
      }
    }
  };

  /** Dirt off the back tyre. */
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
    const pushing = s.grounded && (film || tickInput.throttle > 0 || s.sliding) && s.speed > 3;
    const plain = wallet.data.worn.trail === 'trail.dirt';
    // Always a tyre line on the ground, wide and dark where the back end slides.
    const on = terrainAt(x, z);
    if (s.grounded && anim.rootY - on < 0.5) skids.draw(x, on, z, (plain ? (cur.world.surfaceAt(x, z) === 1 ? 0.5 : 0.34) : 0.62) + s.drift * 0.35, (plain ? 0.085 : 0.12) + s.drift * 0.07);
    else skids.lift();
    roost += dt * (pushing ? (48 + s.drift * 110) * share() : 0);
    while (roost >= 1) {
      roost--;
      const spread = 2 + s.drift * 3;
      dust.emit(x, y + 0.08, z, s.vx * 0.72 + (Math.random() - 0.5) * spread, 0.8 + Math.random() * 2.6, s.vz * 0.72 + (Math.random() - 0.5) * spread, 0.03 + Math.random() * 0.05, 0.16 + Math.random() * 0.24, 9, 0.35, surfaceColour(x, z));
    }
  };

  // --- Frame ---
  const kmh = $('kmh');
  const fps = $('fps');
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

  const HANDS_OFF: Readonly<SimInput> = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, jump: false, flip: 0 };
  /** One tick of the ride, with what is in `tickInput`. */
  const step = (): void => {
    const { sim } = cur;
    prev.copy(sim.s);
    quantise(tickInput);
    if (!sim.finished) presses.add(tickInput);
    sim.step(tickInput);
    if (sim.running || sim.finished) recorder.tick(sim.clock, sim.s);
    if (sim.evCount > 0) events();
    stats.simTicks++;
  };
  const frame = (now: number): void => {
    pacer.calm = !riding && !film;
    const raw = Math.max(0, ((now - last) / 1000) * clock.scale);
    last = now;
    const t0 = performance.now();
    if (within !== (!riding && !film && menu.inside)) {
      within = !within;
      sharpen();
      if (!within) dress();
    }
    if (!cur) {
      input.poll(Math.min(raw, 0.1));
      return within ? indoors(Math.min(raw, 0.1)) : undefined;
    }
    const { sim, view, debris, map: field } = cur;
    // A replay can run slower or faster, and everything in it with it.
    const dt = Math.min(raw, 0.1) * (film?.playing ? pace : 1);
    input.poll(Math.min(raw, 0.1));

    // Home by another way than the pause card: that ride is over.
    if (!riding && !film && sim.clock > 0 && !menu.paused) resetRun();
    // A pause is only a menu: the ride and its clock go on under it, with nobody on the controls. Else you could stop and think.
    const under = !riding && !film && menu.paused && sim.clock > 0;
    if (under) {
      Object.assign(tickInput, HANDS_OFF);
      // The browser stands still while another tab is open. Make up for it, or start over if that was very long.
      const missed = Math.floor((raw - dt) / DT);
      if (missed > MAX_TICKS) resetRun();
      else for (let i = 0; i < missed && !(sim.finished || sim.drowned || sim.wrecked); i++) step();
    }
    const live = (riding && !covered) || (under && sim.clock > 0);
    if (live) {
      acc += dt;
      while (acc >= DT) {
        acc -= DT;
        if (riding) input.tick(tickInput, DT, sim.s.grounded ? -1 : sim.s.airTime);
        step();
      }
    }
    stats.sim += performance.now() - t0;
    // Water or a crash ends the run: a moment to see it, then straight back to the start.
    if (live && !sim.finished && (sim.drowned || sim.wrecked) && (over += dt) > (settings.quick ? 0.12 : sim.drowned ? 0.6 : 0.95)) resetRun();
    // Over the line: a moment to roll out, then how it went.
    if (done && riding && (coast -= dt) <= 0) pause();
    if (film) roll(dt);
    else shown.blend(prev, sim.s, live ? acc / DT : 1);

    const outside = riding || film !== null; // the menu is out of the way
    const moving = live || film?.playing === true;
    if (within) {
      // The map is out of sight, and nothing in it has to move.
      indoors(dt);
      sound.engine?.update(dt, 0, 0, false, false, 0, false);
      return tally(raw, dt, t0, false);
    }
    const home = !outside && !menu.paused && !sim.running;
    wind.value += dt;
    anim.update(shown, moving || home ? dt : 0);
    anim.apply(bike.bones);
    outfit.update({ time: wind.value, dt, speed: moving ? shown.speed : 0, air: moving && !shown.grounded, boosting: moving && shown.boosting === 1, show: home, crank: anim.crank });
    bike.mesh.position.set(shown.x, anim.rootY - (sim.drowned ? over * 4 : 0), shown.z);
    if (revving > 0) {
      revving -= dt;
      if (home) {
        bike.mesh.position.y += Math.sin(wind.value * 74) * 0.012 * Math.min(1, revving * 3);
        smoke(dt);
      }
    }
    // In the menu the bike is parked facing you, with the map stretching out behind it.
    // However often it went round, it never has to unwind.
    const round = (a: number): number => Math.round(a / (Math.PI * 2)) * Math.PI * 2;
    const spare = round(turned);
    turned -= spare;
    parked -= home ? spare : round(parked);
    parked += ((home ? 2.5 + Math.sin(wind.value * 0.15) * 0.3 + turned : 0) - parked) * (1 - Math.exp(-(outside ? 9 : 7) * dt));
    if (!home && Math.abs(parked) < 0.001) parked = 0;
    bike.mesh.rotation.y = shown.heading + parked;
    if (outside) chase.look(input.lookX, input.lookY);
    input.lookX = input.lookY = 0;
    // The menu's picture of the bike is made for one lens; the settings show the one you ride with.
    CAMERA.fov = outside || menu.page === 'settings' || menu.paused ? settings.fov : 64;
    chase.zoom = home ? NORMAL_ZOOM : settings.zoom;
    chase.update(shown, dt, terrainAt, home ? 'chase' : settings.camera, sight);
    // Ghosts run on the same clock as you, and set off when you do.
    if (live && sim.clock > 0) {
      const ticking = sim.running && sim.s.crash === 0;
      if (!ticking) since += dt / DT;
      ghosts.update(sim.clock - 1 + (ticking ? acc / DT : since), dt, shown, chase.camera, cur.world);
    } else ghosts.hide();
    // Keep the bike clear of the menu.
    const aside = !outside && innerWidth > 900 ? 0.19 : 0;
    if (Math.abs(shift - aside) > 0.0005) {
      shift += (aside - shift) * (1 - Math.exp(-7 * dt));
      if (Math.abs(shift - aside) <= 0.0005) shift = aside;
      if (shift === 0) chase.camera.clearViewOffset();
      else chase.camera.setViewOffset(innerWidth, innerHeight, -shift * innerWidth, 0, innerWidth, innerHeight);
    }

    sun.target.position.set(shown.x + Math.sin(shown.heading) * 22, shown.y, shown.z + Math.cos(shown.heading) * 22);
    sun.position.copy(sun.target.position).addScaledVector(LIGHT, 130);
    if (moving) {
      trail(dt);
      sound.lift(shown.boosting === 1);
    }
    if (live) count(dt);
    if (moving || home) breathe(dt, moving);
    dust.update(moving || home ? dt : 0);
    if (moving) boost.update(dt, shown.boosting === 1 && shown.crash <= 0 && shown.water <= 0.05 ? aim(shown.heading, shown.pitch, shown.vx, shown.vy, shown.vz) : null);
    else boost.update(home ? dt : 0, null);
    debris.update(moving ? dt : 0);
    view.update(shown.x, shown.z, density, reach);
    air.update(chase.camera, density);

    renderer.info.reset();
    boost.marks = usePost;
    markHolograms(usePost);
    if (usePost) post.render(scene, chase.camera, moving && settings.motionBlur ? clamp((Math.abs(shown.speed) - 6) / 20, 0, 1) : 0, raw, moving ? clamp(shown.speed / 50, 0, 1) : 0);
    else renderer.render(scene, chase.camera);
    if (riding) {
      gauges.update(dt, innerWidth, innerHeight, shown.boost, shown.boosting, touching, settings.hud);
      gauges.steer(shown.x, shown.z, shown.heading, field.goal, ghosts.spots);
      renderer.autoClear = false;
      renderer.render(gauges.scene, gauges.camera);
      renderer.autoClear = true;
    }

    if (live) sound.engine?.update(dt, Math.abs(shown.speed), tickInput.throttle, !shown.grounded, shown.boosting === 1, shown.drift, shown.crash <= 0);
    else if (film?.playing) sound.engine?.update(dt, Math.abs(shown.speed), 1, !shown.grounded, shown.boosting === 1, shown.drift, true);
    else sound.engine?.update(dt, 0, 0, false, false, 0, false);
    if (riding) {
      // Goal marker sticks to the edge of the screen when the goal is out of view.
      const g = field.goal;
      goalAt.set(g.x, 24, g.z).project(chase.camera);
      if (goalAt.z > 1) goalAt.set(goalAt.x > 0 ? -1 : 1, 0.5, 0);
      const gx = (clamp(goalAt.x, -0.92, 0.92) * 0.5 + 0.5) * innerWidth;
      const gy = (0.5 - clamp(goalAt.y, 0.3, 0.72) * 0.5) * innerHeight;
      goalTag.hidden = sim.finished;
      goalTag.style.transform = `translate(${gx.toFixed(1)}px, ${gy.toFixed(1)}px)`;
      if (sim.clock !== lastClock) clockText.textContent = timeText((lastClock = sim.clock));
    }
    tally(raw, dt, t0, moving);
  };
  /** A picture of the shop, the box store or the garage. */
  const indoors = (dt: number): void => {
    if (!furnished || still) return;
    const r = room();
    r.spin(input.turn * 3.6 * dt);
    r.update(dt);
    renderer.info.reset();
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = r.shade;
    renderer.render(r.scene, r.camera);
    renderer.shadowMap.autoUpdate = true;
  };
  /** What is done a few times a second at most, and the frame counter. */
  const tally = (raw: number, dt: number, t0: number, moving: boolean): void => {
    const { sim, map: field } = cur;
    slowTick += dt;
    if (slowTick > 0.1) {
      slowTick = 0;
      const k = speedNow();
      if (k !== lastKmh) kmh.textContent = String((lastKmh = k));
      const left = Math.round(Math.hypot(field.goal.x - shown.x, field.goal.z - shown.z));
      if (left !== lastGoal) goalDist.textContent = `${(lastGoal = left)} m`;
      if (menu.paused && !riding) menu.under(sim.clock > 0 ? timeText(sim.clock) : '');
      if (!riding && !film && !menu.paused) void claim();
      sound.wind(moving ? Math.abs(shown.speed) : 0);
      if (riding && hintTime > 0 && (hintTime -= 0.1) <= 0) keys.classList.add('faded');
    }

    stats.frames++;
    stats.time += raw;
    stats.worst = Math.max(stats.worst, raw);
    stats.cpu += performance.now() - t0;
    // Automatic quality: a second and a half below 55 frames a second means one step down. A lower limit isn't the machine's fault.
    const least = Math.min(55, typeof settings.frames === 'number' ? settings.frames * 0.9 : 55);
    if (settings.quality === 'auto' && (riding || (within && !menu.busy)) && !document.hidden) {
      watch.time += raw;
      watch.frames++;
      if (watch.time > 1.5) {
        if (watch.frames / watch.time < least * clock.scale && watch.warm) {
          if (!within && auto > 0) {
            auto--;
            applySettings();
          } else if (within && crisp < CRISP.length - 1) {
            crisp++;
            sharpen();
          }
        }
        watch.warm = true;
        watch.time = watch.frames = 0;
      }
    } else watch.time = watch.frames = 0;
    if (stats.time >= 0.5) {
      if (settings.showFps) fps.textContent = `${((stats.frames / stats.time) * clock.scale).toFixed(0)} FPS`;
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
  const pacer = new Pacer(renderer.getContext() as WebGL2RenderingContext, frame);
  dress();
  applySettings();
  menu.show('home');
  sound.feel('menu');
  pacer.start();
  await choose(picked);
}
const SMOKE = new THREE.Color('#d9d0cc');
const STEAM = new THREE.Color('#f4eee9');
const WHITE = new THREE.Color('#fff8ea');
const PARTY = ['#ffb534', '#ff6a2b', '#1d9a93', '#fff3dc'].map((c) => new THREE.Color(c));

boot().catch((err: unknown) => {
  console.error(err);
  $('sheet').innerHTML = `<h2>Bikle couldn’t start</h2><p class="lede">${err instanceof Error ? err.message : 'Unknown error'}. This game needs WebGL 2; try an up-to-date browser, and check that hardware acceleration is on.</p>`;
});
