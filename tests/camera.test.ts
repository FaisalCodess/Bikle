import { expect, it, vi } from 'vitest';
import { ChaseCamera, type CameraMode } from '../src/render/camera';
import { BikeState } from '../src/sim/bike';
import { loadSettings } from '../src/settings';

const ride = () => {
  const cam = new ChaseCamera();
  const s = new BikeState();
  s.speed = 20;
  s.grounded = 1;
  let wall = Infinity;
  const run = (secs: number, mode: CameraMode, turn = 0): void => {
    for (let t = 0; t < secs; t += 1 / 60) {
      s.heading += turn / 60;
      cam.update(s, 1 / 60, () => -50, mode, (a, b) => Math.min(wall, a.distanceTo(b)));
    }
  };
  /** Which way the camera looks, and how far off "straight behind" that is. */
  const facing = (): number => Math.atan2(s.x - cam.camera.position.x, s.z - cam.camera.position.z);
  const off = (): number => Math.abs(Math.atan2(Math.sin(facing() - s.heading), Math.cos(facing() - s.heading)));
  return { cam, s, run, facing, off, setWall: (m: number) => (wall = m) };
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
it('gives a new action a free button when yours is taken', () => {
  const saved = (bindings: unknown): unknown => vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ bindings }) });
  saved({ keys: { jump: ['Space', ''] }, pad: { jump: 0 } });
  expect(loadSettings().bindings.pad.camera).toBe(4);
  saved({ keys: { jump: ['KeyV', ''] }, pad: { jump: 4, boost: 8 } });
  const { keys, pad } = loadSettings().bindings;
  expect([keys.jump[0], keys.camera[0], pad.jump, pad.camera]).toEqual(['KeyV', '', 4, 10]);
});
