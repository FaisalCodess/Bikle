import type { Built } from './gen/build';
import type { Look } from './gen/look';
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
  private busy = false;
  private wish: { id: number; spec: MapSpec; seen?(l: Look): void; done?(l: Loaded | null): void; fail(e: Error): void } | null = null;
  /** The last maps that were looked at. */
  private readonly looks = new Map<string, Look>();
  /** Lets go of whoever is waiting for an older map. */
  private drop: () => void = () => {};
  private painter: Worker | null = null;
  private readonly pictures = new Map<string, Promise<Uint8ClampedArray>>();
  private readonly waiting = new Map<number, (p: Uint8ClampedArray) => void>();

  /** Resolves to null if another map was asked for in the meantime. */
  load(spec: MapSpec, seen?: (l: Look) => void): Promise<Loaded | null> {
    const id = ++this.id;
    this.drop();
    return new Promise((done, fail) => {
      this.drop = () => done(null);
      this.wish = { id, spec, seen, done, fail };
      this.next();
    });
  }
  /** Only what the menu shows of it, which costs the game itself nothing. Null if something else was asked for in the meantime. */
  look(spec: MapSpec): Promise<Look | null> {
    const id = ++this.id;
    this.drop();
    this.wish = null;
    const known = this.looks.get(mapKey(spec));
    if (known) return Promise.resolve(known);
    return new Promise((done, fail) => {
      this.drop = () => done(null);
      this.wish = { id, spec, seen: done, fail };
      this.next();
    });
  }
  /** Nobody waits for it any more. */
  cancel(): void {
    this.id++;
    this.drop();
    this.wish = null;
  }

  /** One at a time, and only the newest: skipping through ten maps doesn't build the nine you passed. */
  private next(): void {
    const { wish } = this;
    if (this.busy || !wish) return;
    this.wish = null;
    this.busy = true;
    const over = (): void => {
      this.main.removeEventListener('message', heard);
      this.main.removeEventListener('error', broke);
      this.busy = false;
      this.next();
    };
    const broke = (e: ErrorEvent): void => {
      wish.fail(new Error(e.message || 'The map builder stopped working'));
      over();
    };
    const heard = ({ data }: MessageEvent<Answer>): void => {
      if (data.id !== wish.id || 'picture' in data) return;
      if ('look' in data) {
        this.looks.set(mapKey(wish.spec), data.look);
        if (this.looks.size > 40) this.looks.delete(this.looks.keys().next().value!);
        if (wish.id === this.id) wish.seen?.(data.look);
        if (!wish.done) over();
        return;
      }
      if (wish.id === this.id) {
        if ('failed' in data) wish.fail(new Error(data.failed));
        else wish.done?.({ spec: wish.spec, map: data.map, built: data.built, world: new World(data.map), roadTicks: data.roadTicks });
      }
      over();
    };
    this.main.addEventListener('message', heard);
    this.main.addEventListener('error', broke);
    this.main.postMessage({ id: wish.id, spec: wish.spec, lookOnly: !wish.done } satisfies Ask);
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
