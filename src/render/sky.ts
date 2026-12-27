import * as THREE from 'three';
import type { SkyLook } from '../gen/looks';
import { noiseTexture } from './ground';
import { wind } from './plants';

/** Towards the sun you see, and towards the light it casts: a little higher, or shadows would never end. */
export const SUN = new THREE.Vector3(0.3, 0.14, 0.94).normalize();
export const LIGHT = new THREE.Vector3(0.3, 0.4, 0.86).normalize();

export class Sky {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const colour = (): { value: THREE.Color } => ({ value: new THREE.Color() });
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: colour(), mid: colour(), low: colour(), glow: colour(), fogc: colour(), cloud: colour(), dark: colour(), sun: { value: SUN }, time: wind, tNoise: { value: noiseTexture() } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 vDir; uniform vec3 top, mid, low, glow, fogc, cloud, dark, sun; uniform float time; uniform sampler2D tNoise;
        float puffs(vec2 q) { return texture2D(tNoise, q * 0.045 + vec2(time * 0.0009, 0.0)).r * 0.68 + texture2D(tNoise, q * 0.16 + vec2(time * 0.002, 0.3)).r * 0.32; }
        void main(){
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 c = mix(low, mid, smoothstep(0.01, 0.2, h));
          c = mix(c, top, smoothstep(0.12, 0.7, h));
          // The whole side of the sky towards the sun catches fire.
          float side = pow(max(dot(normalize(d.xz), normalize(sun.xz)), 0.0), 4.0);
          c = mix(c, glow, side * exp(-h * 6.5) * 0.7);
          float s = max(dot(d, sun), 0.0);
          c += glow * (pow(s, 12.0) * 0.22 + pow(s, 90.0) * 0.35);

          // The sun: large, low and flat, sliced by thin haze
          float disc = smoothstep(0.99795, 0.99835, s);
          float haze = smoothstep(0.35, 0.65, texture2D(tNoise, vec2(d.x * 1.3, d.y * 14.0)).r);
          c = mix(c, mix(vec3(1.0, 0.9, 0.62), vec3(1.0, 0.62, 0.32), smoothstep(sun.y + 0.05, sun.y - 0.06, d.y)) * 1.35, disc * (1.0 - haze * 0.25));

          // Clouds, lit from below on the sunny side
          vec2 q = d.xz / (h + 0.13) * 2.6;
          float n = puffs(q);
          float cover = smoothstep(0.5, 0.56, n) * smoothstep(0.02, 0.12, h) * smoothstep(0.95, 0.4, h);
          float lit = smoothstep(-0.03, 0.07, n - puffs(q + normalize(sun.xz) * 0.9) + side * 0.03);
          vec3 cc = mix(dark, mix(cloud, glow * 1.15, side * exp(-h * 3.0) * 0.6), lit);
          c = mix(c, cc, cover * (0.86 - disc * 0.5));

          c = mix(fogc, c, smoothstep(-0.02, 0.045, d.y));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  /** `turn` is where along the horizon the sun sits: 0 is straight ahead at the start. */
  set(look: SkyLook, turn: number): void {
    const u = this.mesh.material.uniforms as Record<string, { value: THREE.Color }>;
    u.top.value.set(look.top);
    u.mid.value.set(look.mid);
    u.low.value.set(look.low);
    u.glow.value.set(look.glow);
    u.fogc.value.set(look.fog);
    u.cloud.value.set(look.cloud);
    u.dark.value.set(look.cloudDark);
    SUN.set(Math.sin(turn), look.high, Math.cos(turn)).normalize();
    LIGHT.set(Math.sin(turn), 0.42 + look.high * 0.5, Math.cos(turn)).normalize();
  }
}
