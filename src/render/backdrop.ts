import * as THREE from 'three';
import type { Look } from '../gen/looks';
import type { MapData } from '../gen/map';
import { Rng, noise2 } from '../sim/rng';
import { Mesher } from './mesher';
import { LOOP_GLSL, launchFleet, type Afloat } from './afloat';
import { wind } from './plants';

/** What the islands on the horizon look like from here. */
type Shape = 'range' | 'cone' | 'mesa' | 'low' | 'needles';
const SHAPES: Record<MapData['theme'], Shape[]> = {
  meadow: ['range', 'low', 'range', 'low', 'cone'],
  copper: ['range', 'low', 'range', 'needles', 'low'],
  desert: ['mesa', 'mesa', 'needles', 'range', 'low'],
  frost: ['range', 'range', 'needles', 'cone', 'low'],
  ember: ['cone', 'range', 'cone', 'needles', 'mesa'],
  blossom: ['needles', 'range', 'cone', 'low', 'needles'],
  jungle: ['needles', 'low', 'cone', 'needles', 'range'],
  moor: ['range', 'low', 'mesa', 'range', 'needles'],
};

/**
 * Islands and mountains all around, far out of reach. Nothing here can be ridden on, so it is only ever drawn.
 * The ships between them join whatever else is `sea`borne.
 * `sunTurn` and `sunHigh` say where the sun sets: mountains stay below it.
 */
export function makeBackdrop(map: MapData, look: Look, sunTurn: number, sunHigh: number, sea: Afloat): THREE.Object3D[] {
  const rng = new Rng(map.spec.seed ^ 0xbac0d);
  const m = new Mesher();
  const shapes = SHAPES[map.theme];
  const snow = map.theme === 'frost' ? 0.12 : look.lava || map.theme === 'desert' || map.theme === 'jungle' ? 9 : 0.62;
  const taken: [number, number, number][] = [];
  /** As high as something may be without hiding the sun. */
  const below = (x: number, z: number, high: number): number => {
    let a = Math.atan2(x, z) - sunTurn;
    a -= Math.round(a / (Math.PI * 2)) * Math.PI * 2;
    const free = Math.min(1, Math.max(0, (Math.abs(a) - 0.12) / 0.3));
    const cap = Math.hypot(x, z) * sunHigh * 0.42;
    return Math.min(high, cap + (Math.max(high, cap) - cap) * free);
  };

  const island = (cx: number, cz: number, r: number, high: number, shape: Shape, seed: number): void => {
    const rings = r > 260 ? 12 : 8;
    const sides = r > 260 ? 34 : 22;
    const stretch = 0.55 + (seed % 97) / 97 * 0.45;
    const turn = seed % 7;
    const peaks = Array.from({ length: 5 }, (_, i) => [noise2(i * 3.3, seed % 991, 1) * 1.3 - 0.65, noise2(i * 5.1, seed % 991, 2) * 1.3 - 0.65, 0.55 + noise2(i, seed % 991, 3) * 0.6]);
    const height = (u: number, v: number, t: number): number => {
      const inside = 1 - t;
      const rough = noise2(u * 3.2 + 40, v * 3.2 + (seed % 53), 7);
      const ridge = 1 - Math.abs(2 * noise2(u * 2.3 + (seed % 31), v * 2.3 + 9, 5) - 1);
      if (shape === 'cone') return high * (inside < 0.84 ? Math.pow(inside / 0.84, 1.75) : 1 - (inside - 0.84) * 1.6) * (0.86 + rough * 0.24);
      if (shape === 'mesa') {
        const q = inside * 1.9 + (rough - 0.5) * 0.7;
        return high * (Math.min(1, Math.max(0, (q - 0.42) / 0.12)) * 0.55 + Math.min(1, Math.max(0, (q - 1) / 0.12)) * 0.4 + Math.min(1, inside * 5) * 0.08);
      }
      if (shape === 'needles') {
        let h = Math.min(1, inside * 4) * 0.09;
        for (const [px, pz, k] of peaks) h = Math.max(h, k * Math.min(1, Math.max(0, (0.3 - Math.hypot(u - px, v - pz)) / 0.13)) * (0.88 + rough * 0.22));
        return high * h * Math.min(1, inside * 9);
      }
      if (shape === 'low') return high * Math.min(1, inside * 2.2) * (0.35 + 0.65 * rough);
      return high * Math.pow(inside, 0.85) * (0.24 + ridge * ridge * 0.72 + rough * 0.22);
    };
    const pts: [number, number, number][][] = [];
    for (let i = 0; i <= rings; i++) {
      const row: [number, number, number][] = [];
      for (let k = 0; k < sides; k++) {
        const a = turn + ((k + (i % 2) * 0.5) / sides) * Math.PI * 2;
        const t = i / rings;
        const [u, v] = [Math.sin(a) * t, Math.cos(a) * t];
        const coast = 0.76 + 0.48 * noise2(Math.sin(a) * 1.7 + 5, Math.cos(a) * 1.7 + (seed % 71), 11);
        row.push([cx + u * r * coast, i === rings ? -3 : height(u, v, t), cz + v * r * coast * stretch]);
      }
      pts.push(row);
    }
    const face = (a: number[], b: number[], c: number[]): void => {
      const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const flat = Math.abs(ny) / (Math.hypot(nx, ny, nz) + 1e-6);
      const y = (a[1] + b[1] + c[1]) / 3;
      const k = Math.abs(Math.round(a[0] * 3 + b[2] * 7));
      if (y > 90 && y > high * snow && flat > 0.45) m.paint('#f4f7fa', 0.03);
      else if (y < 4 && !look.lava) m.paint(look.sand[k % 2], 0.05);
      else if (flat < (shape === 'mesa' || shape === 'needles' ? 0.8 : 0.62)) m.paint(look.rock[k % 3], 0.08);
      else m.paint(shape === 'low' && k % 3 === 0 ? look.leaves[k % 2] : look.grass[k % 3], 0.07);
      m.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    };
    for (let i = 0; i < rings; i++) for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      const [a, b, c, d] = [pts[i][k], pts[i][n], pts[i + 1][k], pts[i + 1][n]];
      if (i % 2) {
        face(a, c, d);
        if (i > 0) face(a, d, b);
      } else {
        face(b, c, d);
        if (i > 0) face(a, c, b);
      }
      if (i === 0) face(a, c, d);
    }
  };

  /** A clear place at that distance, well away from the others and from the island you ride on. */
  const place = (near: number, far: number, r: number): [number, number] | null => {
    for (let tries = 0; tries < 40; tries++) {
      const a = rng.range(0, Math.PI * 2);
      const l = rng.range(near, far) + r;
      const [x, z] = [Math.sin(a) * l, Math.cos(a) * l];
      if (taken.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < (tr + r) * 0.95 + 40)) continue;
      taken.push([x, z, r]);
      return [x, z];
    }
    return null;
  };
  m.world();

  // Neighbours: near enough to see their trees and houses
  const close = 5 + Math.floor(rng.next() * 4);
  for (let i = 0; i < close; i++) {
    const r = rng.range(45, 125);
    const at = place(590, 880, r);
    if (!at) continue;
    const shape = shapes[Math.floor(rng.next() * shapes.length)];
    const seed = Math.floor(rng.next() * 1e6);
    m.world();
    island(at[0], at[1], r, below(at[0], at[1], r * rng.range(0.45, shape === 'low' ? 0.3 : 1)), shape, seed);
    const dress = (x: number, z: number, y: number): void => {
      if (look.homes.shape === 'flat' || look.lava) return;
      m.world().paint(look.leaves[Math.floor(rng.next() * 3)], 0.09).rock(x, y + 3, z, rng.range(4, 8), rng.range(4, 7), rng.range(4, 8), rng.next() * 6, i + x, 0.1);
    };
    if (shape === 'low' || shape === 'range') for (let k = 0; k < 12; k++) {
      const a = rng.range(0, 6.28);
      dress(at[0] + Math.sin(a) * r * 0.5, at[1] + Math.cos(a) * r * 0.3, r * 0.1);
    }
    if (i < 2) {
      // Somebody keeps a light burning
      const [x, z] = [at[0] * (1 - (r * 0.75) / Math.hypot(...at)), at[1] * (1 - (r * 0.75) / Math.hypot(...at))];
      m.frame(x, 0, z).paint(look.rock[0], 0.08).rock(0, 1, 0, 14, 5, 12, i, i, 0.4);
      for (let k = 0; k < 5; k++) m.paint(k % 2 ? '#e2503c' : '#fff6e8', 0.03).cyl(0, 4 + k * 5, 0, 4 - k * 0.4, 3.6 - k * 0.4, 5, 8);
      m.paint('#e2503c').cyl(0, 33, 0, 2.6, 0, 3, 8);
      m.paint('#fff0b8', 0).cyl(0, 29, 0, 1.8, 1.8, 4, 8);
    }
  }
  m.world();
  // Bigger islands further out
  const middle = 6 + Math.floor(rng.next() * 4);
  for (let i = 0; i < middle; i++) {
    const r = rng.range(170, 430);
    const at = place(1050, 1900, r);
    if (at) island(at[0], at[1], r, below(at[0], at[1], r * rng.range(0.4, 0.85)), shapes[i % shapes.length], Math.floor(rng.next() * 1e6));
  }
  // And a mainland on the horizon: ranges behind ranges, with open sea between
  const first = rng.range(0, Math.PI * 2);
  const coasts = 2 + Math.floor(rng.next() * 2);
  for (let c = 0; c < coasts; c++) {
    const mid = first + ((c + rng.range(-0.15, 0.15)) / coasts) * Math.PI * 2;
    const wide = rng.range(0.45, 0.85);
    for (let layer = 0; layer < 2; layer++) {
      const l = 2700 + layer * 750;
      const n = Math.round(wide * 26);
      const seed = c * 17 + layer * 5 + (map.spec.seed % 1000);
      const top = (k: number): [number, number, number] => {
        const t = k / n;
        const a = mid + (t - 0.5) * 2 * wide;
        const [x, z] = [Math.sin(a) * l, Math.cos(a) * l];
        const peak = 0.3 + 0.7 * Math.pow(1 - Math.abs(2 * noise2(k * 0.55, seed, 9) - 1), 1.3) + (noise2(k * 1.7, seed, 10) - 0.5) * 0.3;
        return [x, below(x, z, (330 + layer * 260) * peak * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.6)), z];
      };
      for (let k = 0; k < n; k++) {
        const [a, b] = [top(k), top(k + 1)];
        // Two slopes, broken halfway, so the light finds something to play on
        const foot = (p: [number, number, number], f: number, y: number, j: number): [number, number, number] => [p[0] * f + (noise2(j * 2.1, seed, 12) - 0.5) * 120, y, p[2] * f + (noise2(j * 2.7, seed, 13) - 0.5) * 120];
        const [a1, b1] = [foot(a, 0.955, a[1] * (0.4 + noise2(k, seed, 14) * 0.3), k), foot(b, 0.955, b[1] * (0.4 + noise2(k + 1, seed, 14) * 0.3), k + 1)];
        const [a2, b2] = [foot(a, 0.9, -3, k + 50), foot(b, 0.9, -3, k + 51)];
        const high = (a[1] + b[1]) / 2;
        m.paint(high > 260 && snow < 2 ? '#eef3f8' : look.rock[k % 3], 0.05).quad(a1, a, b, b1);
        m.paint(k % 3 ? look.rock[(k + 1) % 3] : look.grass[0], 0.06).quad(a2, a1, b1, b2);
      }
    }
  }

  const mesh = new THREE.Mesh(m.geometry(), material());
  mesh.frustumCulled = false;
  launchFleet(map, look, taken, sea);
  return [mesh, ...sea.meshes((basic) => material(true, basic))];
}

/**
 * These things stand far beyond what the camera can see. Everything past the limit is pulled in towards
 * the eye along the line of sight: it lands on the same pixel, in the right order, just inside the limit.
 */
function material(floats = false, basic = false): THREE.Material {
  const mat = basic ? new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    if (floats) {
      shader.uniforms.uTime = wind;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aLoop;\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>${LOOP_GLSL}`);
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vFar;\nvarying float vHigh;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vFar = length(mvPosition.xyz);
        vHigh = position.y;
        float limit = projectionMatrix[3][2] / (projectionMatrix[2][2] + 1.0);
        float edge = limit * 0.93;
        float pull = vFar > edge ? (edge + limit * 0.045 * (1.0 - exp(-(vFar - edge) / 1500.0))) / vFar : 1.0;
        gl_Position = projectionMatrix * vec4(mvPosition.xyz * pull, 1.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFar;\nvarying float vHigh;')
      .replace(
        '#include <fog_fragment>',
        `// Paler with distance, and most of all down by the water.
        float haze = min(smoothstep(fogNear, fogFar, vFar), mix(0.5, 0.8, smoothstep(700.0, 3300.0, vFar)));
        haze = max(haze, exp(-max(vHigh, 0.0) / (5.0 + vFar * 0.016)) * smoothstep(500.0, 1500.0, vFar) * 0.95);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, haze);`,
      );
  };
  mat.customProgramCacheKey = () => `backdrop${floats}${basic}`;
  return mat;
}
