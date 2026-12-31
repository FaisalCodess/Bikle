import * as THREE from 'three';

export type V3 = [number, number, number];
export const mix = (a: number, b: number, t: number): number[] => [a, 1 - t, b, t];

export interface Section {
  c: V3;
  w: number; // half width (x)
  u: number; // half size towards "up/front"
  d?: number; // half size towards "down/back" (defaults to u)
  bones: number[]; // [bone, weight, ...], up to two
}

export class Builder {
  readonly pos: number[] = [];
  readonly slot: number[] = [];
  readonly si: number[] = [];
  readonly sw: number[] = [];

  constructor(private readonly slots: readonly string[]) {}

  private vert(p: THREE.Vector3, bones: number[]): void {
    this.pos.push(p.x, p.y, p.z);
    this.si.push(bones[0], bones[2] ?? 0, 0, 0);
    this.sw.push(bones[1], bones[3] ?? 0, 0, 0);
  }

  tri(a: Pt, b: Pt, c: Pt, inside: THREE.Vector3, slot: SlotPick): void {
    const n = new THREE.Vector3().subVectors(b.p, a.p).cross(new THREE.Vector3().subVectors(c.p, a.p));
    if (n.lengthSq() < 1e-10) return;
    const mid = new THREE.Vector3().add(a.p).add(b.p).add(c.p).multiplyScalar(1 / 3);
    const flip = n.dot(new THREE.Vector3().subVectors(mid, inside)) < 0;
    const s = this.slots.indexOf(typeof slot === 'function' ? slot(mid) : slot);
    for (const v of flip ? [a, c, b] : [a, b, c]) this.vert(v.p, v.bones);
    this.slot.push(s, s, s);
  }

  /** Skin a tube through cross-sections. Each ring lies square to the path. */
  loft(sections: Section[], sides: number, slot: SlotPick, caps = true): void {
    const rings: Pt[][] = [];
    const centres = sections.map((s) => new THREE.Vector3(...s.c));
    sections.forEach((s, i) => {
      const dir = new THREE.Vector3().subVectors(centres[Math.min(i + 1, centres.length - 1)], centres[Math.max(i - 1, 0)]);
      dir.x = 0;
      dir.normalize();
      const v = new THREE.Vector3(0, dir.z, -dir.y);
      const ring: Pt[] = [];
      for (let k = 0; k < sides; k++) {
        const a = ((k + 0.5) / sides) * Math.PI * 2;
        const cs = Math.cos(a);
        const p = centres[i].clone().addScaledVector(v, cs * (cs > 0 ? s.u : (s.d ?? s.u)));
        p.x += Math.sin(a) * s.w;
        ring.push({ p, bones: s.bones });
      }
      rings.push(ring);
    });
    for (let i = 0; i < rings.length - 1; i++) {
      const inside = centres[i].clone().add(centres[i + 1]).multiplyScalar(0.5);
      for (let k = 0; k < sides; k++) {
        const a = rings[i][k];
        const b = rings[i][(k + 1) % sides];
        const c = rings[i + 1][k];
        const d = rings[i + 1][(k + 1) % sides];
        this.tri(a, b, d, inside, slot);
        this.tri(a, d, c, inside, slot);
      }
    }
    if (caps) {
      for (const [ring, i, j] of [[rings[0], 0, 1], [rings[rings.length - 1], rings.length - 1, rings.length - 2]] as const) {
        const mid: Pt = { p: centres[i], bones: sections[i].bones };
        for (let k = 0; k < sides; k++) this.tri(mid, ring[k], ring[(k + 1) % sides], centres[j], slot);
      }
    }
  }

  /** Add any ready-made shape, stuck to one bone. */
  shape(geo: THREE.BufferGeometry, bone: number, slot: string): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position');
    const s = this.slots.indexOf(slot);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      this.vert(v.fromBufferAttribute(p, i), [bone, 1]);
      this.slot.push(s);
    }
  }

  box(c: V3, h: V3, bone: number, slot: string, tilt = 0): void {
    const m = new THREE.Matrix4().makeRotationX(tilt).setPosition(...c);
    const p = (x: number, y: number, z: number): Pt => ({ p: new THREE.Vector3(x * h[0], y * h[1], z * h[2]).applyMatrix4(m), bones: [bone, 1] });
    const inside = new THREE.Vector3(...c);
    const quad = (a: Pt, b: Pt, d: Pt, e: Pt): void => {
      this.tri(a, b, d, inside, slot);
      this.tri(a, d, e, inside, slot);
    };
    for (const s of [-1, 1]) {
      quad(p(s, -1, -1), p(s, 1, -1), p(s, 1, 1), p(s, -1, 1));
      quad(p(-1, s, -1), p(1, s, -1), p(1, s, 1), p(-1, s, 1));
      quad(p(-1, -1, s), p(1, -1, s), p(1, 1, s), p(-1, 1, s));
    }
  }
}
export interface Pt {
  p: THREE.Vector3;
  bones: number[];
}
export type SlotPick = string | ((mid: THREE.Vector3) => string);


/** One skinned mesh, one draw call. Bones are flat; an animator places each one directly. */
export class RigMesh {
  readonly mesh: THREE.SkinnedMesh;
  readonly bones: THREE.Bone[] = [];
  /** Which named part each corner belongs to. */
  slots = new Uint8Array(0);

  constructor(b: Builder, rest: V3[], readonly names: readonly string[], palette: Record<string, string>) {
    this.mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    const inverses = rest.map((p) => {
      const bone = new THREE.Bone();
      bone.position.set(...p);
      this.mesh.add(bone);
      this.bones.push(bone);
      return new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]);
    });
    this.mesh.bind(new THREE.Skeleton(this.bones, inverses), new THREE.Matrix4());
    this.shape(b, rest);
    this.paint(palette);
  }

  /** Another body on the same bones. It has no colours until it is painted. */
  shape(b: Builder, rest: V3[]): void {
    this.slots = Uint8Array.from(b.slot);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(b.si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.sw, 4));
    geo.setAttribute('color', new THREE.Uint8BufferAttribute(new Uint8Array(b.pos.length), 3, true));
    geo.computeVertexNormals();
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 4);
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
    rest.forEach((p, i) => {
      this.mesh.skeleton.boneInverses[i].makeTranslation(-p[0], -p[1], -p[2]);
      this.bones[i].position.set(...p);
      this.bones[i].quaternion.identity();
    });
  }

  get triangles(): number {
    return this.slots.length / 3;
  }

  /** Recolour without rebuilding, with slight per-face variation so flat areas stay lively. */
  paint(palette: Record<string, string>): void {
    const attr = this.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const colours = this.names.map((s) => new THREE.Color(palette[s]));
    const c = new THREE.Color();
    for (let i = 0; i < this.slots.length; i += 3) {
      c.copy(colours[this.slots[i]]).multiplyScalar(0.94 + (((i * 7919) % 101) / 101) * 0.12);
      for (let k = 0; k < 3; k++) attr.setXYZ(i + k, Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b));
    }
    attr.needsUpdate = true;
  }
}
