import { expect, it, vi } from 'vitest';
import { ChaseCamera, ZOOMS, type CameraMode } from '../src/render/camera';
import { BikeState } from '../src/sim/bike';
import { loadSettings } from '../src/settings';

const ride = () => {
  const cam = new ChaseCamera();
  const s = new BikeState();
  s.speed = 20;
  s.grounded = 1;
  let wall = Infinity;
  let lid = Infinity;
  const run = (secs: number, mode: CameraMode, turn = 0): void => {
    for (let t = 0; t < secs; t += 1 / 60) {
      s.heading += turn / 60;
      cam.update(s, 1 / 60, () => -50, mode, { clear: (a, b) => Math.min(wall, a.distanceTo(b)), above: () => lid });
    }
  };
  /** Which way the camera looks, and how far off "straight behind" that is. */
  const facing = (): number => Math.atan2(s.x - cam.camera.position.x, s.z - cam.camera.position.z);
  const off = (): number => Math.abs(Math.atan2(Math.sin(facing() - s.heading), Math.cos(facing() - s.heading)));
  return { cam, s, run, facing, off, setWall: (m: number) => (wall = m), setLid: (m: number) => (lid = m) };
};

it('chase stays put, however much you move the mouse or the stick', () => {
  const [a, b] = [ride(), ride()];
  for (let k = 0; k < 120; k++) {
    a.cam.look(0.1, 0.05);
    for (const r of [a, b]) r.run(1 / 60, 'chase', 0.8);
  }
  expect(a.cam.camera.position.toArray()).toEqual(b.cam.camera.position.toArray());
  expect(a.cam.camera.quaternion.toArray()).toEqual(b.cam.camera.quaternion.toArray());
});
it('free keeps the angle you gave it, however the bike turns', () => {
  const { cam, run, facing, off } = ride();
  run(1, 'free');
  cam.look(1.5, 0.2);
  run(0.1, 'free');
  const at = facing();
  run(4, 'free', 1.1);
  expect(facing()).toBeCloseTo(at, 3);
  cam.recentre();
  run(2, 'free');
  expect(off()).toBeLessThan(0.05);
});
it('goes back behind the bike when you switch to chase, even standing still', () => {
  const { cam, s, run, off } = ride();
  run(1, 'free');
  cam.look(2, 0.5);
  s.speed = 0;
  run(1, 'free');
  expect(off()).toBeGreaterThan(1.9);
  run(2, 'chase');
  expect(off()).toBeLessThan(0.05);
});
it('comes closer when a wall is in the way of the free camera', () => {
  const { cam, s, run, setWall } = ride();
  run(1, 'free');
  setWall(2.5);
  run(1, 'free');
  expect(Math.hypot(cam.camera.position.x - s.x, cam.camera.position.z - s.z)).toBeLessThan(2.5);
});
it('stays under a roof, also as chase camera, and goes back up behind it', () => {
  const { cam, s, run, setLid } = ride();
  run(1, 'chase');
  const open = cam.camera.position.y;
  setLid(0.9);
  run(1, 'chase');
  expect(cam.camera.position.y).toBeLessThan(s.y + 1.25 + 0.9 - 0.4);
  expect(cam.camera.position.y).toBeGreaterThan(s.y + 1.2);
  setLid(Infinity);
  run(3, 'chase');
  expect(cam.camera.position.y).toBeCloseTo(open, 2);
});
it('has eight distances, each farther and higher than the one before', () => {
  const { cam, s, run } = ride();
  let [far, high] = [0, 0];
  expect(ZOOMS.length).toBe(8);
  for (let k = 1; k <= ZOOMS.length; k++) {
    cam.zoom = k;
    run(3, 'chase');
    const { x, y, z } = cam.camera.position;
    expect(Math.hypot(x - s.x, z - s.z)).toBeGreaterThan(far + 0.5);
    expect(y).toBeGreaterThan(high);
    [far, high] = [Math.hypot(x - s.x, z - s.z), y];
  }
});
it('gives a new action a free button when yours is taken', () => {
  const saved = (bindings: unknown): unknown => vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ bindings }) });
  saved({ keys: { jump: ['Space', ''] }, pad: { jump: 0 } });
  expect(loadSettings().bindings.pad.camera).toBe(4);
  saved({ keys: { jump: ['KeyV', ''] }, pad: { jump: 4, boost: 8 } });
  const { keys, pad } = loadSettings().bindings;
  expect([keys.jump[0], keys.camera[0], pad.jump, pad.camera]).toEqual(['KeyV', '', 4, 10]);
});
it('splits the flips off jump and brake in settings from before that', () => {
  const saved = (bindings: unknown): unknown => vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ bindings }) });
  saved({ keys: { jump: ['KeyJ', ''], brake: ['Mouse2', 'KeyB'] }, pad: { jump: 4 } });
  const { keys, pad } = loadSettings().bindings;
  expect([keys.frontflip, keys.backflip, keys.brake]).toEqual([['Mouse2', ''], ['KeyJ', ''], ['', 'KeyB']]);
  expect([pad.frontflip, pad.backflip]).toEqual([4, -1]);
  // Someone who chose their own keeps them, no button at all included.
  saved({ keys: { frontflip: ['KeyQ', ''], backflip: ['', ''], brake: ['Mouse2', ''] }, pad: { frontflip: -1, backflip: 8 } });
  const own = loadSettings().bindings;
  expect([own.keys.frontflip[0], own.keys.backflip[0], own.keys.brake[0], own.pad.frontflip, own.pad.backflip]).toEqual(['KeyQ', '', 'Mouse2', -1, 8]);
});
it('starts everybody with the front flip on the right mouse button and the stick forward, also who still had the old defaults', () => {
  const load = (saved: unknown): unknown[] => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(saved) });
    const { bindings: b, stickFlips } = loadSettings();
    return [b.keys.frontflip[0], b.keys.backflip[0], b.pad.frontflip, b.pad.backflip, stickFlips];
  };
  const fresh = ['Mouse2', 'Space', 0, -1, 'push'];
  const old = { keys: { jump: ['Space', ''], frontflip: ['Space', ''], backflip: ['Mouse2', ''] }, pad: { jump: 0, frontflip: 0, backflip: -1 } };
  expect(load({})).toEqual(fresh);
  expect(load({ made: 2, stickFlips: 'pull', bindings: old })).toEqual(fresh);
  // From now on it is their own choice.
  expect(load({ made: 3, stickFlips: 'pull', bindings: old })).toEqual(['Space', 'Mouse2', 0, -1, 'pull']);
  const own = { ...old, keys: { ...old.keys, backflip: ['KeyQ', ''] } };
  expect(load({ made: 2, stickFlips: 'off', bindings: own })).toEqual(['Space', 'KeyQ', 0, -1, 'off']);
});
