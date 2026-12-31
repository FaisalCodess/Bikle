import * as THREE from 'three';
import { FINISHES, type Item } from '../items';
import { paletteOf } from './bikeRig';
import { solid } from './post';
import type { RigMesh } from './rig';
import { wind } from './plants';

/** Which parts take a pattern, by paint group. Group 5 is everything that stays plain, 6 shines by itself, 7 and 8 are chrome and brass, 9 is the glass of the rider's goggles. */
const GROUP: Record<string, number> = { body: 0, accent: 0, rim: 1, spoke: 1, jersey: 2, pants: 2, helmet: 3, tyre: 4, lamp: 6, tail: 6, fire: 6, neon: 6, chrome: 7, brass: 8, lens: 9 };
const PLAIN = 5;

const PATTERNS = `
  varying vec3 vRest;
  varying float vGroup;
  uniform float uSolid, uTime;
  uniform int uKind[5];
  uniform vec3 uA[5], uB[5], uC[5];
  float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float lump(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  // A step with a soft edge exactly one pixel wide, so patterns never crawl.
  float cut(float at, float v) { float w = fwidth(v) * 0.75 + 1e-5; return smoothstep(at - w, at + w, v); }

  vec3 pattern(int kind, int g, vec3 p, vec3 a, vec3 b, vec3 c, out vec3 glow) {
    glow = vec3(0.0);
    vec3 o = a;
    float fine = g == 0 ? 1.0 : g == 2 ? 1.25 : g == 3 ? 2.0 : 1.5;
    bool wheel = g == 1 || g == 4;
    vec2 q;
    if (wheel) {
      // Round the hub, so the pattern turns with the wheel.
      vec2 h = vec2(p.z - (p.z > 0.0 ? 0.76 : -0.72), p.y - 0.36);
      q = vec2(atan(h.y, h.x) * 0.3183, length(h));
    } else {
      // Look at each face straight on, so dots stay round.
      vec3 n = abs(cross(dFdx(p), dFdy(p)));
      q = (n.x >= n.y * 0.8 && n.x >= n.z * 0.8 ? p.zy : n.z >= n.y ? p.xy : p.zx) * fine;
    }
    vec3 s = p * fine;
    if (kind == 1) o = mix(b, a, cut(0.0, p.x));
    else if (kind == 2) o = mix(b, a, g == 0 ? smoothstep(-0.8, 0.75, p.z) : g == 3 ? smoothstep(1.78, 2.0, p.y) : smoothstep(0.7, 1.6, p.y));
    else if (kind == 3) o = wheel ? mix(a, b, cut(0.5, abs(fract(q.x * 4.0 + q.y * 2.5) * 2.0 - 1.0))) : mix(a, b, cut(0.62, abs(fract((s.z * 0.75 + s.y) * 3.6) * 2.0 - 1.0)));
    else if (kind == 4) o = mix(a, b, wheel ? abs(cut(0.0, sin(q.x * 25.1327)) - cut(0.29, q.y)) : abs(cut(0.0, sin(q.x * 27.0)) - cut(0.0, sin(q.y * 27.0))));
    else if (kind == 5) {
      vec2 d = q * 9.0;
      d.x += mod(floor(d.y), 2.0) * 0.5;
      o = mix(b, a, cut(0.3, length(fract(d) - 0.5)));
    } else if (kind == 6) {
      float n = lump(s * 7.0) * 0.7 + lump(s * 15.0) * 0.3;
      o = mix(mix(a, b, cut(0.52, n)), c, cut(0.62, lump(s * 7.5 + 40.0)));
    } else if (kind == 7) {
      float n = lump(s * 5.0);
      float w = abs(fract((g == 2 ? s.y : s.z) * 5.0 + n * 1.5 + (g == 2 ? s.z : s.y) * 0.8) * 2.0 - 1.0);
      o = mix(a, b, cut(0.5 + 0.35 * lump(s * 6.0 + 9.0), w));
    } else if (kind == 8) o = mix(mix(a, b, cut(0.56, lump(s * 8.0) * 0.75 + lump(s * 22.0) * 0.25)), c, cut(0.6, lump(s * 8.0 + 31.0) * 0.75 + lump(s * 22.0 + 31.0) * 0.25));
    else if (kind == 10) {
      float t = g == 2 ? (1.5 - p.y) * 1.5 : p.z * 0.75 + 0.35;
      t += (lump(vec3(s.x * 6.0, s.y * 7.0 - (g == 2 ? uTime * 1.6 : 0.0), s.z * 7.0 + (g == 2 ? 0.0 : uTime * 1.6))) - 0.5) * 0.9;
      o = mix(mix(a, b, cut(0.42, t)), c, cut(0.78, t));
      glow = o * cut(0.42, t) * 0.4;
    } else if (kind == 11) {
      float r = abs(lump(s * 6.5 + vec3(0.0, uTime * 0.12, 0.0)) * 0.7 + lump(s * 13.0) * 0.3 - 0.5);
      float k = 1.0 - smoothstep(0.015, 0.085, r);
      glow = mix(b, c, smoothstep(0.5, 1.0, k)) * k * (1.15 + 0.35 * sin(uTime * 2.2 + p.z * 4.0));
      o = a * (0.7 + lump(s * 20.0) * 0.7);
    } else if (kind == 12) {
      o = mix(a, b, smoothstep(0.35, 0.8, lump(s * 3.5 + uTime * 0.06)));
      float r = hash3(floor(s * 20.0));
      float star = step(0.86, r) * smoothstep(0.42, 0.1, length(fract(s * 20.0) - 0.5)) * (0.55 + 0.45 * sin(uTime * 3.0 + r * 300.0));
      glow = o * 0.35 + c * pow(lump(s * 6.0 - uTime * 0.08 + 20.0), 3.0) * 0.6 + vec3(1.0, 0.95, 1.0) * star * 1.3;
    } else if (kind == 13) {
      vec3 n = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
      float h = abs(dot(n, normalize(vViewPosition))) * 0.9 + p.z * 0.45 + p.y * 0.55 + uTime * 0.12;
      vec3 k = 0.55 + 0.45 * cos(6.2832 * (h + vec3(0.0, 0.33, 0.67)));
      glow = k * 0.22;
      o = mix(k, a, 0.16);
    } else if (kind == 14) {
      vec2 d = abs(fract(wheel ? vec2(q.x * 8.0, q.y * 7.0) : q * 7.0) * 2.0 - 1.0);
      float line = smoothstep(0.74, 0.92, max(d.x, d.y));
      glow = mix(b, c, sin(q.x * 6.2832 + uTime * 2.0) * 0.5 + 0.5) * line * 1.25;
    }
    return o;
  }`;

/** The bike's paint: colours per corner, plus patterns and finishes worked out per pixel. One material for all of them. */
export class Skin {
  private readonly kind = [0, 0, 0, 0, 0];
  private readonly a = Array.from({ length: 5 }, () => new THREE.Color());
  private readonly b = Array.from({ length: 5 }, () => new THREE.Color());
  private readonly c = Array.from({ length: 5 }, () => new THREE.Color());

  constructor(private readonly rig: RigMesh) {
    this.sort();
    const mat = rig.mesh.material as THREE.MeshLambertMaterial;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uSolid: solid, uTime: wind, uKind: { value: this.kind }, uA: { value: this.a }, uB: { value: this.b }, uC: { value: this.c } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float paintGroup;\nvarying vec3 vRest;\nvarying float vGroup;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\nvGroup = paintGroup;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${PATTERNS}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          int group = int(vGroup + 0.5);
          int kind = group < 5 ? uKind[group] : 0;
          if (kind != 0 && kind != 9) {
            vec3 glow;
            diffuseColor.rgb = pattern(kind, group, vRest, uA[group], uB[group], uC[group], glow);
            totalEmissiveRadiance += glow;
          }
          if (group == 6) {
            totalEmissiveRadiance += diffuseColor.rgb * (0.9 + 0.14 * sin(uTime * 2.6 + vRest.z * 2.0));
            diffuseColor.rgb *= 0.12;
          }`)
        .replace('#include <opaque_fragment>', `
          if (group == 9) {
            // Smoked glass: nearly black, with the sky lying softly along its upper edge and one broad, faint gleam.
            vec3 r = reflect(-normalize(vViewPosition), normal);
            float h = dot(r, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
            float up = smoothstep(1.825, 1.935, vRest.y);
            vec3 m = mix(vec3(0.006, 0.007, 0.012), vec3(0.03, 0.038, 0.06), up);
            m += vec3(0.32, 0.42, 0.55) * smoothstep(0.1, 0.95, h) * 0.35;
            m += vec3(0.5, 0.62, 0.78) * smoothstep(0.55, 1.0, up) * 0.16;
            float s = vRest.x * 1.0 + vRest.y * 0.5;
            m += vec3(0.7, 0.8, 0.95) * 0.13 * (smoothstep(0.022, 0.019, abs(s - 0.992)) + 0.6 * smoothstep(0.007, 0.0045, abs(s - 1.03)));
            outgoingLight = m;
          } else if (kind == 9 || group > 6) {
            vec3 light = group == 7 ? vec3(0.79, 0.84, 0.92) : group == 8 ? vec3(1.0, 0.56, 0.12) : uA[min(group, 4)];
            vec3 dim = group == 7 ? vec3(0.13, 0.17, 0.26) : group == 8 ? vec3(0.36, 0.12, 0.03) : uB[min(group, 4)];
            // Polished metal mirrors a made-up sky, bright above a dark horizon.
            vec3 r = reflect(-normalize(vViewPosition), normal);
            float h = dot(r, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
            vec3 m = mix(dim * 0.9, light, smoothstep(-0.25, 0.1, h));
            m = mix(m, dim * 0.55, exp(-pow(h * 7.0, 2.0)) * 0.75);
            m += (light * 0.5 + 0.5) * smoothstep(0.35, 0.9, h) * 0.55;
            outgoingLight = m * (0.45 + 0.65 * dot(outgoingLight, vec3(0.33)) / max(0.05, dot(light, vec3(0.33))));
          }
          #include <opaque_fragment>`)
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = uSolid;');
    };
    mat.customProgramCacheKey = () => 'skin';
  }

  /** After the rig got another shape: which corner is in which group. */
  sort(): void {
    const { rig } = this;
    rig.mesh.geometry.setAttribute('paintGroup', new THREE.BufferAttribute(Float32Array.from(rig.slots, (s) => GROUP[rig.names[s]] ?? PLAIN), 1));
  }

  wear(worn: Record<'model' | 'bike' | 'wheels' | 'suit' | 'helmet', Item>): void {
    this.rig.paint(paletteOf(worn));
    const put = (g: number, i: Item): void => {
      this.kind[g] = FINISHES.indexOf(i.finish);
      this.a[g].set(i.colours[0]);
      this.b[g].set(i.colours[1]);
      this.c[g].set(i.colours[2] ?? i.colours[1]);
    };
    put(0, worn.bike);
    put(1, worn.wheels);
    put(2, worn.suit);
    put(3, worn.helmet);
    put(4, worn.wheels);
    // Rubber stays rubber on polished wheels.
    if (worn.wheels.finish === 'metal') this.kind[4] = 0;
  }
}
