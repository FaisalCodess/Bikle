import * as THREE from 'three';
import type { Theme } from '../gen/spec';
import { Rng } from '../sim/rng';
import { wind } from './plants';

/** One kind of speck. Speeds in metres a second, sizes in metres. */
interface Speck { share: number; colours: string[]; size: number; fall: number; drift: number; sway: number; shape: 'dot' | 'leaf'; glow: number }
const fluff = (colour: string, share: number): Speck => ({ share, colours: [colour], size: 0.048, fall: -0.12, drift: 0.7, sway: 0.7, shape: 'dot', glow: 0.35 });

/** What floats in the air of each kind of island. */
const AIR: Record<Theme, Speck[]> = {
  meadow: [fluff('#fff4cf', 0.72), { share: 0.28, colours: ['#ffe066', '#fff2a0'], size: 0.075, fall: -0.05, drift: 0.35, sway: 1.2, shape: 'dot', glow: 1 }],
  copper: [{ share: 0.6, colours: ['#d8742f', '#b9502a', '#eaa53c', '#c9402c'], size: 0.21, fall: 0.85, drift: 1.6, sway: 1.1, shape: 'leaf', glow: 0 }, fluff('#ffe2ae', 0.4)],
  desert: [{ share: 1, colours: ['#ffe2b0', '#f6c98e', '#fff0d2'], size: 0.042, fall: 0.05, drift: 4.2, sway: 0.5, shape: 'dot', glow: 0.3 }],
  frost: [{ share: 1, colours: ['#ffffff', '#eaf4ff'], size: 0.055, fall: 1.15, drift: 0.9, sway: 0.7, shape: 'dot', glow: 0.2 }],
  ember: [{ share: 0.62, colours: ['#ff7a2a', '#ffb23a', '#ff4a1c'], size: 0.07, fall: -1.1, drift: 0.8, sway: 0.8, shape: 'dot', glow: 1 }, { share: 0.38, colours: ['#8d8290', '#6b616c'], size: 0.09, fall: 0.35, drift: 0.8, sway: 0.6, shape: 'leaf', glow: 0 }],
  blossom: [{ share: 0.8, colours: ['#ffc4d8', '#ff9fc0', '#ffe6ef'], size: 0.15, fall: 0.7, drift: 1.3, sway: 1, shape: 'leaf', glow: 0.1 }, fluff('#fff0f4', 0.2)],
  jungle: [{ share: 0.45, colours: ['#d6ff6a', '#fff27a'], size: 0.08, fall: -0.06, drift: 0.3, sway: 1.3, shape: 'dot', glow: 1 }, fluff('#f2ffd0', 0.45), { share: 0.1, colours: ['#58b052', '#8bb94f'], size: 0.2, fall: 0.7, drift: 0.8, sway: 1, shape: 'leaf', glow: 0 }],
  moor: [fluff('#ffffff', 0.55), { share: 0.45, colours: ['#d9a4e6', '#b97fd0'], size: 0.1, fall: 0.2, drift: 1.4, sway: 0.9, shape: 'leaf', glow: 0.1 }],
};

const MOST = 1000;
const BOX = new THREE.Vector3(52, 24, 52);

/** Specks in the air around the camera. They never run out: one that leaves the box on one side comes back on the other. All the moving happens on the graphics card. */
export class Air {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly seed = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly move = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly centre = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seed', this.seed);
    g.setAttribute('tint', this.tint);
    g.setAttribute('move', this.move);
    g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      // Colour is multiplied by its own strength, so one pass can draw both solid leaves and glowing sparks. Alpha is left for the motion blur.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uTime: wind, uCentre: { value: this.centre }, uBox: { value: BOX }, uSun: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `
        attribute vec4 seed, tint, move;
        uniform float uTime;
        uniform vec3 uCentre, uBox, uSun;
        varying vec2 vUv;
        varying vec4 vTint;
        varying float vSeen, vLeaf;
        void main() {
          float t = uTime, turn = seed.w * 6.2832;
          vec3 p = seed.xyz * uBox + vec3(move.y * t * (0.7 + seed.w * 0.6), -move.x * t * (0.7 + seed.y * 0.6), move.y * t * 0.45);
          p += move.z * vec3(sin(t * 0.7 + turn), sin(t * 0.9 + turn * 3.0) * 0.4, cos(t * 0.6 + turn * 2.0));
          vec3 d = mod(p - uCentre + uBox * 0.5, uBox) - uBox * 0.5;
          p = d + uCentre;
          vLeaf = step(0.0, move.w);
          float size = abs(move.w);
          float far = distance(p, cameraPosition);
          // Never thinner than about a pixel and a half: further away they fade instead.
          float least = far * 0.0016;
          vec3 edge = smoothstep(vec3(0.5), vec3(0.36), abs(d) / uBox);
          vSeen = edge.x * edge.y * edge.z * smoothstep(1.6, 4.5, far) * mix(1.0, clamp(size / least, 0.0, 1.0), 0.6);
          size = max(size, least);
          if (vLeaf > 0.5) {
            float a = turn + t * (1.2 + seed.x * 1.6), b = turn * 2.0 + t * (0.8 + seed.z);
            vec3 q = vec3(position.x, position.y * 0.55, 0.0) * size;
            q = vec3(q.x, q.y * cos(a) , q.y * sin(a));
            q = vec3(q.x * cos(b) - q.z * sin(b), q.y + q.x * 0.35, q.x * sin(b) + q.z * cos(b));
            gl_Position = projectionMatrix * viewMatrix * vec4(p + q, 1.0);
            vTint = vec4(tint.rgb * uSun * (0.75 + 0.35 * abs(cos(a))), tint.a);
          } else {
            vec4 v = viewMatrix * vec4(p, 1.0);
            v.xy += position.xy * size * (1.0 + tint.a);
            gl_Position = projectionMatrix * v;
            // Fireflies and sparks breathe.
            vTint = vec4(tint.rgb, tint.a);
            vSeen *= mix(1.0, 0.55 + 0.45 * sin(t * (1.5 + seed.x * 2.0) + turn * 5.0), step(0.9, tint.a));
          }
          vUv = position.xy;
        }`,
      fragmentShader: `
        varying vec2 vUv;
        varying vec4 vTint;
        varying float vSeen, vLeaf;
        void main() {
          float r = length(vUv);
          float a = vLeaf > 0.5 ? step(abs(vUv.y), 1.0 - vUv.x * vUv.x) : mix(smoothstep(1.0, 0.55, r), smoothstep(1.0, 0.0, r) * 0.55 + smoothstep(0.5, 0.3, r), step(0.9, vTint.a));
          a = min(1.0, a) * vSeen;
          if (a < 0.01) discard;
          gl_FragColor = linearToOutputTexel(vec4(vTint.rgb, 1.0));
          gl_FragColor = vec4(gl_FragColor.rgb * a * (1.0 + vTint.a * 0.35), a * (1.0 - vTint.a * 0.75));
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  /** A new island: other specks. */
  fill(theme: Theme, sun: string): void {
    const rng = new Rng(77);
    const c = new THREE.Color();
    const kinds = AIR[theme];
    for (let i = 0; i < MOST; i++) {
      let left = rng.next();
      const k = kinds.find((q) => (left -= q.share) < 0) ?? kinds[0];
      c.set(k.colours[Math.floor(rng.next() * k.colours.length)]);
      this.seed.setXYZW(i, rng.next(), rng.next(), rng.next(), rng.next());
      this.tint.setXYZW(i, c.r, c.g, c.b, k.glow);
      // The sign of the size says which shape it is.
      this.move.setXYZW(i, k.fall, k.drift, k.sway, k.size * (0.7 + rng.next() * 0.6) * (k.shape === 'leaf' ? 1 : -1));
    }
    this.seed.needsUpdate = this.tint.needsUpdate = this.move.needsUpdate = true;
    const u = this.mesh.material.uniforms.uSun.value as THREE.Color;
    u.set(sun).lerp(c.set('#ffffff'), 0.45);
  }

  /** `amount` is 0..1, from the detail setting. */
  update(camera: THREE.Camera, amount: number): void {
    this.mesh.geometry.instanceCount = Math.round(MOST * Math.min(1, 0.12 + amount * 0.88));
    camera.getWorldDirection(this.ahead);
    this.centre.copy(camera.position).addScaledVector(this.ahead, 19);
    this.centre.y = camera.position.y + 4;
  }
}
