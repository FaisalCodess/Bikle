import type { Built } from './gen/build';
import type { MapData } from './gen/map';
import { mapKey, type MapSpec } from './gen/spec';
import type { Answer, Ask } from './gen/worker';
import { World } from './sim/world';

export interface Loaded {
  spec: MapSpec;
  map: MapData;
  built: Built;
  world: World;
  /** How long the robot took on the road. */
  roadTicks: number;
}
const start = (): Worker => new Worker(new URL('./gen/worker.ts', import.meta.url), { type: 'module' });

/** Builds maps in the background, and only hands over ones the robot has ridden to the goal. */
export class Loader {
  private readonly main = start();
  private id = 0;
  private painter: Worker | null = null;
  private readonly pictures = new Map<string, Promise<Uint8ClampedArray>>();
  private readonly waiting = new Map<number, (p: Uint8ClampedArray) => void>();

  /** Resolves to null if another map was asked for in the meantime. */
  load(spec: MapSpec): Promise<Loaded | null> {
    const id = ++this.id;
    return new Promise((done, fail) => {
      const stop = (): void => {
        this.main.removeEventListener('message', heard);
        this.main.removeEventListener('error', broke);
      };
      const broke = (e: ErrorEvent): void => {
        stop();
        fail(new Error(e.message || 'The map builder stopped working'));
      };
      const heard = ({ data }: MessageEvent<Answer>): void => {
        if (id !== this.id) {
          stop();
          return done(null);
        }
        if (data.id !== id || 'picture' in data) return;
        stop();
        if ('failed' in data) return fail(new Error(data.failed));
        const { map, built, roadTicks } = data;
        done({ spec, map, built, world: new World(map), roadTicks });
      };
      this.main.addEventListener('message', heard);
      this.main.addEventListener('error', broke);
      this.main.postMessage({ id, spec } satisfies Ask);
    });
  }

  /** Just the picture from above, for lists. */
  picture(spec: MapSpec): Promise<Uint8ClampedArray> {
    const key = mapKey(spec);
    const known = this.pictures.get(key);
    if (known) return known;
    if (!this.painter) {
      this.painter = start();
      this.painter.onmessage = ({ data }: MessageEvent<Answer>): void => {
        if ('picture' in data) this.waiting.get(data.id)?.(data.picture);
        this.waiting.delete(data.id);
      };
    }
    const id = this.pictures.size + 1;
    const p = new Promise<Uint8ClampedArray>((done) => this.waiting.set(id, done));
    this.painter.postMessage({ id, spec, pictureOnly: true } satisfies Ask);
    this.pictures.set(key, p);
    return p;
  }
}
