import * as THREE from 'three';
import { LOOKS, type Look } from '../gen/looks';
import { CELL, CELLS, HALF, SEA, type MapData, type Pond } from '../gen/map';
import { wind } from './plants';
import { SUN } from './sky';

export interface Glow { low: string; glow: string }

/** The sea, the rivers, or the lava: one flat sheet that knows how deep the ground below it is. */
export function makeWater(depth: Uint8Array, look: Look, sky: Glow): THREE.Mesh {
  const n = CELLS + 1;
  const tex = new THREE.DataTexture(depth as Uint8Array<ArrayBuffer>, n, n, THREE.RedFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200).rotateX(-Math.PI / 2), material(look, sky, tex));
  mesh.position.y = SEA;
  mesh.frustumCulled = false;
  return mesh;
}

/** Grid points under a lake, found from its middle outwards: low ground on the far side of the bank stays dry. */
export function lakeBed(p: Pond, map: MapData): Set<number> {
  const row = CELLS + 1;
  const bed = new Set<number>();
  const todo: number[] = [];
  const wet = (i: number, j: number, r: number): void => {
    const k = j * row + i;
    if (i < 0 || j < 0 || i > CELLS || j > CELLS || bed.has(k) || map.heights[k] >= p.level) return;
    if ((i * CELL - HALF - p.x) ** 2 + (j * CELL - HALF - p.z) ** 2 >= r * r) return;
    bed.add(k);
    todo.push(k);
  };
  // The middle can be an island, or split the lake in two, so start from everything well inside the bank
  const [ci, cj, n] = [Math.round((p.x + HALF) / CELL), Math.round((p.z + HALF) / CELL), Math.ceil(p.r / CELL)];
  for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) wet(i, j, p.r * 0.9);
  while (todo.length > 0) {
    const k = todo.pop()!;
    const [i, j] = [k % row, Math.floor(k / row)];
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) wet(i + a, j + b, p.r + 3);
  }
  return bed;
}

/** A lake up in the hills. Its depth is stored in the mesh, because the sea's map stops at sea level. */
export function makePond(p: Pond, map: MapData, look: Look, sky: Glow): THREE.Mesh {
  const row = CELLS + 1;
  const pos: number[] = [];
  const depth: number[] = [];
  const bed = lakeBed(p, map);
  const cells = new Set<number>();
  for (const k of bed) for (const c of [k, k - 1, k - row, k - row - 1]) cells.add(c);
  const put = (k: number): void => {
    pos.push((k % row) * CELL - HALF, 0, Math.floor(k / row) * CELL - HALF);
    // Across a thin bank the ground may be low again: no water there
    depth.push(bed.has(k) ? p.level - map.heights[k] : Math.min(0, p.level - map.heights[k]));
  };
  for (const k of cells) {
    // Only triangles that touch the lake
    for (const t of [[k, k + row, k + 1], [k + row + 1, k + 1, k + row]]) if (t.some((q) => bed.has(q))) t.forEach(put);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
  // Clear enough to see what grows and swims in it
  const mat = material(p.fire ? LOOKS.ember : look, sky, null);
  mat.transparent = !(p.fire || look.lava);
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.y = p.level;
  return mesh;
}

function material(look: Look, sky: Glow, tex: THREE.Texture | null): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    defines: tex ? {} : { POND: 1 },
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      depths: { value: tex },
      time: wind,
      deep: { value: new THREE.Color(look.water) },
      shallow: { value: new THREE.Color(look.shallow) },
      foam: { value: new THREE.Color(look.foam) },
      lava: { value: look.lava ? 1 : 0 },
      sun: { value: SUN },
      skyLow: { value: new THREE.Color(sky.low) },
      glow: { value: new THREE.Color(sky.glow) },
    },
    vertexShader: `
      varying vec3 vPos;
      #ifdef POND
        attribute float depth;
        varying float vDepth;
      #endif
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vPos = w.xyz;
        #ifdef POND
          vDepth = depth;
        #endif
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vPos;
      uniform sampler2D depths;
      uniform float time, lava;
      uniform vec3 deep, shallow, foam, sun, skyLow, glow;
      #ifdef POND
        varying float vDepth;
      #endif
      #include <common>
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 4371.5); }
      // Brightness of one flat facet, slowly rocking
      float facet(vec2 p) {
        vec2 c = floor(p), f = fract(p);
        c += f.x + f.y > 1.0 ? 0.5 : 0.0;
        float h = hash(c);
        return sin(time * (0.7 + h) + h * 40.0);
      }
      void main() {
        #ifdef POND
          float d = vDepth;
        #else
        vec2 uv = ((vPos.xz + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)} + 0.5) / ${(CELLS + 1).toFixed(1)};
        float d = 6.0 - texture2D(depths, uv).r * 255.0 / 32.0 + ${SEA.toFixed(1)};
        #endif
        float dist = length(vPos - cameraPosition);
        float calm = 1.0 - smoothstep(60.0, 260.0, dist);
        float swell = sin(vPos.x * 0.31 + time * 1.1) * sin(vPos.z * 0.27 - time * 0.8);
        float big = facet(vPos.xz / 13.0), small = facet(vPos.xz / 4.2 + 7.3);
        vec3 c = mix(shallow, deep, smoothstep(0.1, 3.4, d + swell * 0.35));
        c *= 1.0 + (big * 0.05 + small * 0.05) * (0.35 + 0.65 * calm);
        // Broken white line where it meets the land, and a second one drifting in.
        float edge = smoothstep(0.36 + swell * 0.12, 0.22 + swell * 0.12, d);
        float wave = fract(d * 0.42 + time * 0.12 + swell * 0.12);
        edge = max(edge, smoothstep(0.86, 0.93, wave) * smoothstep(2.6, 1.0, d) * step(-0.25, small + big) * calm * 0.7);
        float solid = mix(0.34, 0.8, smoothstep(0.1, 2.4, d)) + 0.16 * smoothstep(3.0, 7.0, d);
        if (lava < 0.5) {
          // It mirrors the sunset: more the flatter you look at it, with a road of light under the sun.
          vec3 v = (cameraPosition - vPos) / dist;
          vec3 n = normalize(vec3((small * 0.09 + swell * 0.03) * calm + big * 0.035, 1.0, (big * 0.06 - small * 0.05) * calm + small * 0.03));
          float fresnel = pow(1.0 - max(dot(v, n), 0.0), 3.0);
          vec3 r = reflect(-v, n);
          float to = max(dot(normalize(r.xz), normalize(sun.xz)), 0.0);
          c = mix(c, mix(skyLow, glow, pow(to, 6.0) * 0.7), fresnel * 0.62);
          solid = max(solid, fresnel);
          c += glow * pow(to, 40.0) * smoothstep(0.55, 0.0, abs(r.y - sun.y)) * (0.25 + 0.5 * step(0.2, small)) * fresnel;
        }
        c = mix(c, foam, edge);
        if (lava > 0.5) {
          float crust = smoothstep(0.15, 0.5, big * 0.6 + sin(vPos.x * 0.11 + time * 0.13) * sin(vPos.z * 0.13 - time * 0.1)) * smoothstep(0.8, 2.6, d);
          c = mix(c, vec3(0.085, 0.03, 0.035), crust * 0.8);
          c *= 1.15;
        } else {
          c += foam * step(0.985, small * 0.5 + 0.5) * step(0.9, facet(vPos.xz / 1.4)) * calm * 0.5;
        }
        #ifdef POND
          gl_FragColor = vec4(c, lava > 0.5 ? 1.0 : max(solid, edge));
        #else
          gl_FragColor = vec4(c, 1.0);
        #endif
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}
