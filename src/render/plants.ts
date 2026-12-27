import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Look } from '../gen/looks';
import { Rng, noise2 } from '../sim/rng';

/** Shared clock for everything that moves in the wind. */
export const wind = { value: 0 };

/** Lets a material bend with the wind. Works on instanced meshes. */
export function sway<T extends THREE.Material>(mat: T, strength: number): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float gust = sin(uTime * 1.7 + instanceMatrix[3].x * 0.12 + instanceMatrix[3].z * 0.09) * 0.6 + sin(uTime * 4.1 + instanceMatrix[3].x * 0.7) * 0.25 + 0.3;
        float bend = position.y * position.y * ${strength.toFixed(4)} * gust;
        transformed.x += bend;
        transformed.z += bend * 0.5;
      #endif`,
    );
    // Blades of grass are lit from above whichever side you see, or half of them turn black.
    if (mat.side === THREE.DoubleSide) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  mat.customProgramCacheKey = () => 'sway' + mat.type + strength + mat.side;
  return mat;
}

/** Flat colour with a little variation per face. Drops everything the flat-shaded material doesn't use. */
export function coloured(geo: THREE.BufferGeometry, hex: string, shade = 0.1, seed = 1): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color();
  const rng = new Rng(seed);
  for (let i = 0; i < n; i += 3) {
    c.set(hex).multiplyScalar(1 - shade + rng.next() * shade * 2);
    for (let k = 0; k < 3; k++) c.toArray(col, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Kinds: 0 oak, 1 poplar, 2 hawthorn, 3 pine, 4 cactus, 5 dead tree, 6 palm, 7 cherry, 8 birch, 9 bush. `far` is a cheaper version. */
export function treeGeometry(kind: number, look: Look, far: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const [a, b, c] = look.leaves;
  const sides = far ? 4 : 6;
  const trunk = (r0: number, r1: number, h: number): void => {
    parts.push(coloured(new THREE.CylinderGeometry(r1, r0, h, sides, 1, true).translate(0, h / 2 - 0.2, 0), look.trunk, 0.08, 3));
  };
  const blob = (r: number, x: number, y: number, z: number, hex: string, seed: number, squash = 0.82): void => {
    const g = new THREE.IcosahedronGeometry(r, far ? 0 : 1);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const k = (far ? 0.98 : 0.86) + 0.28 * noise2(p.getX(i) * 2.3 + seed * 9, p.getY(i) * 2.3 + p.getZ(i) * 3.1, seed);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * squash, p.getZ(i) * k);
    }
    parts.push(coloured(g.translate(x, y, z), hex, 0.09, seed));
  };
  /** A tapered stick between two points. */
  const stick = (from: [number, number, number], to: [number, number, number], r0: number, r1: number, hex: string, n = sides): void => {
    const u = new THREE.Vector3(...from);
    const v = new THREE.Vector3(...to);
    const g = new THREE.CylinderGeometry(r1, r0, u.distanceTo(v), n, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().sub(u).normalize()));
    parts.push(coloured(g.translate((u.x + v.x) / 2, (u.y + v.y) / 2, (u.z + v.z) / 2), hex, 0.08, parts.length + 2));
  };
  if (kind === 0) {
    trunk(0.34, 0.2, 3);
    blob(1.75, 0, 3.7, 0, a, 1);
    blob(1.25, 1.25, 3.2, 0.4, b, 2);
    blob(1.2, -1.1, 3.3, -0.5, c, 3);
  } else if (kind === 1) {
    trunk(0.24, 0.15, 2.4);
    blob(1.05, 0, 2.9, 0, c, 4, 1.3);
    blob(0.85, 0.05, 4.5, 0, a, 5, 1.4);
    blob(0.5, 0, 5.8, 0, b, 6, 1.4);
  } else if (kind === 2) {
    trunk(0.28, 0.16, 2.1);
    blob(1.45, 0.35, 2.7, 0, a, 7, 0.65);
    blob(1.0, 1.4, 2.9, 0.2, b, 8, 0.6);
    blob(0.9, -0.8, 2.5, 0.3, c, 9, 0.65);
  } else if (kind === 3) {
    trunk(0.24, 0.16, 1.6);
    for (let i = 0; i < 4; i++) {
      const r = 1.65 - i * 0.36;
      const g = new THREE.ConeGeometry(r, 1.7, far ? 5 : 8, 1, true).rotateY(i * 0.7).translate(0, 1.7 + i * 1.12, 0);
      parts.push(coloured(g, [a, b, c][i % 3], 0.09, 11 + i));
      // Snow lying on each tier.
      if (!look.lava && !far) parts.push(coloured(new THREE.ConeGeometry(r * 0.56, 0.98, 8, 1, true).rotateY(i * 0.7 + 0.3).translate(0, 2.12 + i * 1.12, 0), '#f2f7f8', 0.03, 21 + i));
    }
  } else if (kind === 4) {
    const n = far ? 5 : 7;
    stick([0, -0.3, 0], [0, 3.4, 0], 0.36, 0.33, a, n);
    if (!far) parts.push(coloured(new THREE.SphereGeometry(0.33, n, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 3.4, 0), b, 0.06, 5));
    stick([0.2, 1.5, 0], [1.0, 1.75, 0], 0.22, 0.22, b, n);
    stick([1.0, 1.6, 0], [1.05, 2.9, 0], 0.23, 0.2, a, n);
    stick([-0.2, 2.0, 0], [-0.85, 2.2, 0.1], 0.2, 0.2, b, n);
    stick([-0.85, 2.05, 0.1], [-0.9, 3.0, 0.1], 0.2, 0.17, a, n);
  } else if (kind === 6) {
    // Palm: a curved trunk and drooping fronds
    stick([0, -0.3, 0], [0.35, 1.8, 0], 0.24, 0.18, look.trunk);
    stick([0.35, 1.75, 0], [0.45, 3.4, 0], 0.18, 0.14, look.trunk);
    stick([0.45, 3.35, 0], [0.3, 4.9, 0], 0.14, 0.11, look.trunk);
    const fronds = far ? 5 : 9;
    for (let i = 0; i < fronds; i++) {
      const t = (i / fronds) * Math.PI * 2 + 0.3;
      const [s, q] = [Math.sin(t), Math.cos(t)];
      const long = 1.9 + (i % 3) * 0.25;
      const rise = 0.35 + (i % 2) * 0.28;
      const g = new THREE.BufferGeometry();
      const p: number[] = [];
      // Three folded segments, each a tent so it catches the light on both sides.
      const spine = [[0, 0], [long * 0.42, rise], [long * 0.8, rise * 0.25], [long, -0.55]];
      for (let k = 0; k < 3; k++) {
        const [r0, y0] = spine[k];
        const [r1, y1] = spine[k + 1];
        const w0 = [0.12, 0.42, 0.34][k];
        const w1 = [0.42, 0.34, 0.02][k];
        for (const e of [-1, 1]) {
          const a0 = [s * r0, y0, q * r0];
          const a1 = [s * r1, y1, q * r1];
          const b0 = [a0[0] + q * w0 * e, y0 - w0 * 0.55, a0[2] - s * w0 * e];
          const b1 = [a1[0] + q * w1 * e, y1 - w1 * 0.55, a1[2] - s * w1 * e];
          const tri = e > 0 ? [a0, b0, a1, a1, b0, b1] : [a0, a1, b0, a1, b1, b0];
          for (const v of tri) p.push(...v);
          for (const v of [...tri].reverse()) p.push(v[0], v[1] - 0.02, v[2]);
        }
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      parts.push(coloured(g.translate(0.3, 4.85, 0), [a, b, c][i % 3], 0.08, 31 + i));
    }
    if (!far) for (let i = 0; i < 3; i++) blob(0.16, 0.3 + Math.sin(i * 2.1) * 0.22, 4.7, Math.cos(i * 2.1) * 0.22, '#7a4e33', 40 + i, 1);
  } else if (kind === 7) {
    // Cherry: dark forked trunk under a wide cloud of blossom
    stick([0, -0.3, 0], [0.1, 1.7, 0], 0.3, 0.2, look.trunk);
    stick([0.1, 1.6, 0], [1.1, 2.9, 0.3], 0.17, 0.08, look.trunk);
    stick([0.1, 1.6, 0], [-0.9, 2.9, -0.2], 0.17, 0.08, look.trunk);
    blob(1.35, 0.1, 3.6, 0, a, 51, 0.72);
    blob(1.05, 1.5, 3.2, 0.4, b, 52, 0.68);
    blob(1.0, -1.35, 3.3, -0.3, c, 53, 0.68);
    if (!far) {
      blob(0.7, 0.4, 3.1, 1.2, c, 54, 0.7);
      blob(0.7, -0.4, 4.3, -0.5, b, 55, 0.7);
    }
  } else if (kind === 8) {
    // Birch
    stick([0, -0.3, 0], [0.12, 4.2, 0], 0.17, 0.08, '#e8e2d8');
    if (!far) for (let i = 0; i < 5; i++) parts.push(coloured(new THREE.BoxGeometry(0.2, 0.07, 0.3).rotateY(i * 1.7).translate(0.02 + i * 0.02, 0.7 + i * 0.55, 0), '#4a4048', 0.05, 60 + i));
    blob(0.95, 0.1, 3.7, 0.1, a, 56, 1.15);
    blob(0.75, 0.5, 4.7, -0.1, b, 57, 1.1);
    blob(0.6, -0.55, 4.4, 0.2, c, 58, 1.1);
  } else if (kind === 9) {
    blob(0.62, 0, 0.32, 0, a, 61, 0.75);
    blob(0.48, 0.55, 0.26, 0.2, b, 62, 0.75);
    if (!far) blob(0.4, -0.35, 0.24, 0.38, c, 63, 0.75);
    if (!far) for (let i = 0; i < 4; i++) parts.push(coloured(new THREE.TetrahedronGeometry(0.09).translate(Math.sin(i * 1.7) * 0.42, 0.62 + (i % 2) * 0.12, Math.cos(i * 1.7) * 0.36), look.flowers[i % 3], 0.05, 70 + i));
  } else {
    stick([0, -0.3, 0], [0.15, 2.3, 0], 0.3, 0.2, look.trunk);
    stick([0.15, 2.2, 0], [-0.35, 4.3, 0.2], 0.19, 0.05, look.trunk);
    stick([0.1, 1.9, 0], [1.4, 3.3, -0.3], 0.15, 0.04, look.trunk);
    stick([0, 1.6, 0], [-1.1, 2.6, 0.5], 0.13, 0.04, look.trunk);
    if (!far) stick([0.8, 2.7, -0.18], [1.1, 3.9, 0.3], 0.07, 0.02, look.trunk, 4);
    if (!look.lava) blob(0.55, -0.35, 4.3, 0.2, '#f2f7f8', 4, 0.5);
  }
  return mergeGeometries(parts);
}

export function grassGeometry(look: Look): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const lo = new THREE.Color(look.blade[0]);
  const hi = new THREE.Color(look.blade[1]);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26;
    const x = Math.cos(a) * 0.12;
    const z = Math.sin(a) * 0.12;
    const h = 0.24 + (i % 3) * 0.08;
    const dx = Math.cos(a + 1.4) * 0.045;
    const dz = Math.sin(a + 1.4) * 0.045;
    pos.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x * 2.1, h, z * 2.1);
    for (const c of [lo, lo, hi]) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // Light blades like the ground they grow from, so they never look like dark spikes.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

/** Little things that only show up close: a clump of flowers, or a few pebbles. */
export function bitsGeometry(look: Look, stones: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const x = Math.sin(i * 2.4) * (0.15 + i * 0.09);
    const z = Math.cos(i * 2.4) * (0.15 + i * 0.09);
    if (stones) {
      const r = 0.05 + (i % 3) * 0.045;
      parts.push(coloured(new THREE.IcosahedronGeometry(r, 0).scale(1.2, 0.7, 1).rotateY(i).translate(x * 1.7, r * 0.3, z * 1.7), look.rock[i % 3], 0.1, 80 + i));
    } else {
      const h = 0.26 + (i % 3) * 0.09;
      parts.push(coloured(new THREE.ConeGeometry(0.018, h, 3, 1, true).translate(x, h / 2, z), look.blade[0], 0.08, 90 + i));
      parts.push(coloured(new THREE.OctahedronGeometry(0.068, 0).scale(1, 0.7, 1).translate(x, h, z), look.flowers[i % 3], 0.05, 95 + i));
    }
  }
  return mergeGeometries(parts);
}
