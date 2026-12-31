import { dasin, datan2, dcos, dsin } from '../../sim/dmath';

export type P3 = readonly [number, number, number] | readonly number[];

/**
 * What the things people built are made of. One description of a house serves twice: `Mesher` draws it, and
 * `Solids` makes it something you can hit. So whatever you see is there, and nothing is there that you can't see.
 */
export abstract class Shapes {
  /** Everything after this is placed in the frame of something standing at (x, y, z). */
  abstract frame(x: number, y: number, z: number, yaw?: number, scale?: number): this;
  abstract world(): this;
  /** Colour of the next shapes, with `shade` of variation from face to face. */
  abstract paint(hex: string, shade?: number): this;
  /** A box by its centre and full size, turned about its own centre. */
  abstract box(x: number, y: number, z: number, w: number, h: number, d: number, yaw?: number, pitch?: number, roll?: number): this;
  /** A round, tapering column standing on (x, y, z). Zero radius at either end makes a cone. */
  abstract cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, sides?: number, cap?: boolean, turn?: number): this;
  /** A rough boulder. */
  abstract rock(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, seed: number, square?: number): this;
  /** The wall under a pitched roof, and the space under it. */
  abstract gableEnd(y: number, w: number, d: number, h: number): this;

  // Only drawn: whoever draws with these says what is solid with the ones below.
  abstract tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, keep?: boolean): void;
  /** Corners in order, seen from outside anticlockwise. */
  abstract quad(a: P3, b: P3, c: P3, d: P3): void;

  /** What follows is only to look at: leaves, cloth, and trimmings on something solid. */
  soft(): this {
    return this;
  }
  /** What follows can be hit again. */
  hard(): this {
    return this;
  }
  /** Solid, but not drawn: a box in place of many small shapes. */
  block(_x: number, _y: number, _z: number, _w: number, _h: number, _d: number, _yaw = 0, _pitch = 0, _roll = 0): this {
    return this;
  }
  /** Solid, but not drawn: the smallest shape without hollows round these points. */
  hull(_points: P3[]): this {
    return this;
  }
  /** Solid, but not drawn: a plate with these corners. */
  plate(_a: P3, _b: P3, _c: P3, _d: P3, _thick: number): this {
    return this;
  }

  /** A stick between two points. */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, thick: number): this {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return this.box((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, thick, thick, l, datan2(dx, dz), -dasin(dy / l));
  }
  /** A pitched roof, ridge along x, standing on (0, y, 0). */
  gable(y: number, w: number, d: number, h: number, over = 0.45, thick = 0.22): this {
    const rise = h * (1 + over / (d / 2));
    const l = Math.sqrt((d / 2 + over) * (d / 2 + over) + rise * rise);
    const pitch = datan2(h, d / 2);
    for (const s of [1, -1]) this.box(0, y + h - (dsin(pitch) * l) / 2 + thick * 0.4, (s * dcos(pitch) * l) / 2, w + over * 2, thick, l + thick * 0.4, 0, s * pitch);
    return this;
  }
}

/** Takes shapes and does nothing with them. */
class Nothing extends Shapes {
  frame(): this { return this; }
  world(): this { return this; }
  paint(): this { return this; }
  box(): this { return this; }
  cyl(): this { return this; }
  rock(): this { return this; }
  gableEnd(): this { return this; }
  tri(): void {}
  quad(): void {}
  override beam(): this { return this; }
  override gable(): this { return this; }
}
export const NOTHING: Shapes = new Nothing();
