import * as THREE from 'three';
import { LOOKS, type Look } from '../gen/looks';
import { CELL, CELLS, HALF, type MapData } from '../gen/map';

let shared: THREE.DataTexture | null = null;
/** Soft tiling noise: broad shapes in red, finer grain in green. Mipmapped, so it never shimmers. */
export function noiseTexture(): THREE.DataTexture {
  if (shared) return shared;
  const n = 256;
  const data = new Uint8Array(n * n * 4);
  const grid = (cells: number, seed: number): Float32Array => {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = ((Math.imul(i + 1, 0x27d4eb2d) ^ Math.imul(seed, 0x165667b1)) >>> 0) / 4294967296;
    for (let i = 0; i < g.length; i++) g[i] = (Math.sin(g[i] * 91.7 + i * 12.9898 + seed) * 43758.5453) % 1;
    return g.map((v) => Math.abs(v));
  };
  const layer = (g: Float32Array, cells: number, x: number, y: number): number => {
    const u = (x / n) * cells;
    const v = (y / n) * cells;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const s = (t: number): number => t * t * (3 - 2 * t);
    const [fx, fy] = [s(u - i), s(v - j)];
    const at = (a: number, b: number): number => g[(b % cells) * cells + (a % cells)];
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
  };
  const [a, b, c, d] = [grid(8, 1), grid(16, 2), grid(32, 3), grid(64, 4)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = (y * n + x) * 4;
    data[o] = 255 * (layer(a, 8, x, y) * 0.55 + layer(b, 16, x, y) * 0.3 + layer(c, 32, x, y) * 0.15);
    data[o + 1] = 255 * (layer(c, 32, x, y) * 0.45 + layer(d, 64, x, y) * 0.55);
    data[o + 2] = 255 * layer(d, 64, x, y);
    data[o + 3] = 255;
  }
  shared = new THREE.DataTexture(data, n, n);
  shared.wrapS = shared.wrapT = THREE.RepeatWrapping;
  shared.magFilter = THREE.LinearFilter;
  shared.minFilter = THREE.LinearMipmapLinearFilter;
  shared.generateMipmaps = true;
  shared.anisotropy = 4;
  shared.needsUpdate = true;
  return shared;
}

/**
 * The land. Colours are worked out for every pixel from smooth maps, so roads, shores and
 * cliffs have clean edges however coarse the ground underneath is.
 */
export function groundMaterial(map: MapData, paint: Uint8Array): THREE.MeshLambertMaterial {
  const look: Look = LOOKS[map.theme];
  const tex = new THREE.DataTexture(paint as Uint8Array<ArrayBuffer>, CELLS + 1, CELLS + 1);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const list = (l: string[], n: number): THREE.Color[] => Array.from({ length: n }, (_, i) => new THREE.Color(l[Math.min(i, l.length - 1)]));
  const uniforms = {
    tPaint: { value: tex },
    tNoise: { value: noiseTexture() },
    uGrass: { value: list(look.grass, 4) },
    uDirt: { value: list(look.dirt, 3) },
    uRock: { value: list(look.rock, 3) },
    uSand: { value: list(look.sand, 2) },
    uStone: { value: new THREE.Color(look.homes.stone) },
    uHalf: { value: map.roadHalf },
  };
  const mat = new THREE.MeshLambertMaterial();
  mat.userData.dispose = () => tex.dispose();
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;\nvarying vec3 vUpright;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position;\nvUpright = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPlace;
        varying vec3 vUpright;
        uniform sampler2D tPaint, tNoise;
        uniform vec3 uGrass[4], uDirt[3], uRock[3], uSand[2], uStone;
        uniform float uHalf;
        float cliffness;
        vec3 groundColour() {
          vec2 p = vPlace.xz;
          vec4 m = texture2D(tPaint, ((p + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)} + 0.5) / ${(CELLS + 1).toFixed(1)});
          float broad = texture2D(tNoise, p / 420.0).r;
          float mid = texture2D(tNoise, p / 96.0 + 0.31).r;
          vec2 fine = texture2D(tNoise, p / 23.0).rg;
          float grain = texture2D(tNoise, p / 7.0).b;
          vec3 n = normalize(vUpright);

          // Grass in soft patches of a few greens
          float t = clamp((broad - 0.5) * 1.7 + (mid - 0.5) * 1.1 + 0.42 + vPlace.y * 0.004, 0.0, 0.999) * 3.0;
          float f = smoothstep(0.32, 0.68, fract(t) + (fine.x - 0.5) * 0.35);
          vec3 c = t < 1.0 ? mix(uGrass[0], uGrass[1], f) : t < 2.0 ? mix(uGrass[1], uGrass[2], f) : mix(uGrass[2], uGrass[3], f);
          c *= 0.93 + fine.y * 0.14;

          // Sand where it is wet
          float shore = smoothstep(0.34, 0.5, m.g + (fine.x - 0.5) * 0.22);
          c = mix(c, mix(uSand[0], uSand[1], fine.y) * (1.0 - 0.28 * smoothstep(0.86, 0.98, m.g)), shore);

          // Bare rock where it is steep, in bands
          cliffness = smoothstep(0.83, 0.72, n.y + (mid - 0.5) * 0.16);
          float band = vPlace.y * 0.34 + (mid - 0.5) * 2.4;
          float b = fract(band);
          vec3 rock = mix(uRock[2], uRock[0], smoothstep(0.08, 0.2, b));
          rock = mix(rock, uRock[1], smoothstep(0.52, 0.66, b) * smoothstep(1.0, 0.9, b));
          c = mix(c, rock * (0.9 + fine.y * 0.2), cliffness);

          // The road: packed dirt, two worn ruts, a crumbling edge
          float e = m.r * 15.9375 - 8.0;
          float side = max(0.0, uHalf + e);
          float road = smoothstep(0.55, -0.35, e + (fine.x - 0.5) * 1.9 + (grain - 0.5) * 0.5);
          float wander = (mid - 0.5) * 1.1;
          float rut = smoothstep(0.5, 0.12, abs(side - 1.35 - wander)) * 0.9 + smoothstep(0.42, 0.1, abs(side - 2.9 + wander)) * 0.45;
          vec3 dirt = mix(uDirt[1], uDirt[2], smoothstep(0.3, 0.7, fine.x));
          dirt = mix(dirt, uDirt[0], clamp(rut, 0.0, 1.0) * (0.45 + 0.4 * fine.y));
          dirt = mix(dirt, uDirt[0], smoothstep(-1.5, -0.2, e) * 0.45);
          dirt *= 0.92 + grain * 0.16;
          // Loose stones
          dirt = mix(dirt, uRock[1], smoothstep(0.80, 0.86, grain) * 0.55);

          // Villages pave their street and trample the ground beside it
          float town = m.b;
          if (town > 0.02) {
            c = mix(c, uDirt[2] * 0.96, town * smoothstep(0.62, 0.35, fine.x) * 0.85 * (1.0 - cliffness));
            vec2 q = p * 1.05 + (mid - 0.5) * 2.0;
            q.x += mod(floor(q.y), 2.0) * 0.5;
            vec2 g = abs(fract(q) - 0.5);
            float soft = clamp(length(fwidth(q)) * 1.2, 0.03, 0.5);
            float stone = 1.0 - smoothstep(0.40 - soft, 0.42 + soft, max(g.x, g.y));
            float tone = fract(sin(dot(floor(q), vec2(12.9, 78.2))) * 437.5);
            dirt = mix(dirt, mix(uDirt[0] * 0.8, uStone * (0.88 + tone * 0.26), stone), smoothstep(0.25, 0.6, town));
          }
          c = mix(c, dirt, road * (1.0 - cliffness * 0.6));

          // Hollows are darker, crowns are lighter
          c *= clamp(1.0 + (m.a - 0.502) * 1.25, 0.72, 1.13);
          return c;
        }`,
      )
      .replace('#include <color_fragment>', 'diffuseColor.rgb = groundColour();')
      // Smooth hills, chiselled cliffs
      .replace(
        '#include <normal_fragment_begin>',
        `vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        vec3 normal = normalize(mix(normalize(vNormal), facet, 0.16 + 0.74 * cliffness));
        vec3 nonPerturbedNormal = normal;`,
      );
  };
  mat.customProgramCacheKey = () => 'ground';
  return mat;
}
