import * as THREE from 'three';
import type { BoxKind } from '../items';
import { Mesher } from './mesher';

const LOOK: Record<BoxKind, { side: string; plank: string; strap: string; lock: string }> = {
  daily: { side: '#c98a55', plank: '#a86d40', strap: '#ff6a2b', lock: '#ffc224' },
  rare: { side: '#2f7fe0', plank: '#2363b8', strap: '#dfeaf6', lock: '#ffd24a' },
  legendary: { side: '#5a2c96', plank: '#432076', strap: '#ffbe2e', lock: '#ff4f81' },
};
const W = 0.82; // half width
const H = 1.02; // height without the lid
const SHAKE = 1.05;

/** The box you open, standing where the bike is parked. */
export class Crate {
  readonly group = new THREE.Group();
  private readonly mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private readonly body = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
  private readonly lid = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
  private readonly beam: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pivot = new THREE.Group();
  private kind: BoxKind | '' = '';
  private time = 0;
  /** Seconds since it was opened, or -1 while closed. */
  private since = -1;
  private popped = false;
  private bounce = 0;
  private onPop: (() => void) | null = null;

  constructor() {
    // A little light of its own: the sun is always behind it.
    this.mat.onBeforeCompile = (s) => (s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.4;'));
    this.mat.customProgramCacheKey = () => 'crate';
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 0.62, 4.6, 20, 1, true).translate(0, 2.3, 0),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        uniforms: { uColour: { value: new THREE.Color() }, uOn: { value: 0 }, uTime: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vUv; uniform vec3 uColour; uniform float uOn, uTime;
          void main(){
            float ray = 0.6 + 0.4 * sin(vUv.x * 50.265 + uTime * 1.3) * sin(vUv.x * 31.416 - uTime * 0.9);
            gl_FragColor = linearToOutputTexel(vec4(uColour, 1.0));
            gl_FragColor.a = pow(1.0 - vUv.y, 1.6) * ray * uOn * 0.95;
          }`,
      }),
    );
    this.beam.position.y = H * 0.7;
    this.pivot.position.set(0, H, -W);
    this.pivot.add(this.lid);
    this.body.castShadow = this.lid.castShadow = this.body.receiveShadow = this.lid.receiveShadow = true;
    this.group.add(this.body, this.pivot, this.beam);
    this.group.visible = false;
  }

  /** Put a closed box of this kind on show. */
  show(kind: BoxKind): void {
    if (kind !== this.kind) {
      this.kind = kind;
      this.bounce = 1;
      this.build(kind);
    }
    if (this.since >= 0) this.bounce = 1;
    this.since = -1;
    this.popped = false;
    this.onPop = null;
    this.beam.material.uniforms.uOn.value = 0;
    this.lid.visible = true;
  }

  /** Shake, then burst open in this colour. The promise ends when the lid flies off. */
  open(colour: string): Promise<void> {
    (this.beam.material.uniforms.uColour.value as THREE.Color).set(colour);
    this.since = 0;
    return new Promise((r) => (this.onPop = r));
  }

  update(dt: number): void {
    if (!this.group.visible) return;
    this.time += dt;
    this.bounce = Math.max(0, this.bounce - dt * 2.2);
    const drop = this.bounce > 0 ? Math.abs(Math.cos((1 - this.bounce) * Math.PI * 1.5)) * this.bounce * 0.55 : 0;
    const p = this.pivot;
    const g = this.group;
    let squash = Math.sin(this.time * 2) * 0.012 - (this.bounce > 0 && drop < 0.05 ? this.bounce * 0.1 : 0);
    let lean = 0;
    p.rotation.set(0, 0, 0);
    p.position.set(0, H, -W);
    if (this.since >= 0) {
      this.since += dt;
      const s = this.since;
      if (s < SHAKE) {
        const k = s / SHAKE;
        lean = Math.sin(s * 34) * 0.055 * k;
        squash += Math.sin(s * 27) * 0.05 * k - k * 0.1;
        p.rotation.x = -Math.abs(Math.sin(s * 17)) * 0.16 * k;
      } else {
        if (!this.popped) {
          this.popped = true;
          this.onPop?.();
          this.onPop = null;
        }
        const f = s - SHAKE;
        squash += 0.2 * Math.exp(-f * 6) * Math.cos(f * 22);
        p.rotation.set(-f * 6.5, 0, f * 1.4);
        p.position.set(f * 1.6, H + f * 8 - f * f * 8, -W - f * 3);
        this.lid.visible = f < 1.5;
        this.beam.material.uniforms.uOn.value = Math.min(1, f * 6) * (0.75 + 0.25 * Math.exp(-f * 1.5));
      }
    }
    this.beam.material.uniforms.uTime.value = this.time;
    for (const m of [this.body, p]) m.scale.set(1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
    if (this.since < SHAKE) p.position.y = H * (1 + squash);
    g.children[0].rotation.z = lean;
    if (this.since < SHAKE) p.rotation.z = lean;
    this.body.position.y = drop;
    p.position.y += drop;
  }

  private build(kind: BoxKind): void {
    const c = LOOK[kind];
    const m = new Mesher();
    // Boards with dark gaps, an open top, and a dark floor inside.
    const T = 0.09;
    for (const [x, z, yaw] of [[0, W, 0], [0, -W, 0], [W, 0, Math.PI / 2], [-W, 0, Math.PI / 2]] as const) {
      const [sx, sz] = [Math.sign(x), Math.sign(z)];
      m.paint(c.plank).box(x - sx * T * 0.7, H / 2, z - sz * T * 0.7, W * 2 - 0.1, H - 0.06, T, yaw);
      for (let i = 0; i < 4; i++) m.paint(c.side, 0.07).box(x - sx * T * 0.35, 0.14 + i * 0.245, z - sz * T * 0.35, W * 2 - 0.12, 0.215, T, yaw);
    }
    m.paint('#1a1220').box(0, 0.05, 0, W * 2 - 0.2, 0.06, W * 2 - 0.2);
    // Corner posts and a band round the bottom
    m.paint(c.strap, 0.06);
    for (const x of [-W, W]) for (const z of [-W, W]) m.box(x, H / 2, z, 0.17, H + 0.02, 0.17);
    for (const s of [-1, 1]) m.box(0, 0.075, s * W, W * 2, 0.13, 0.13).box(s * W, 0.075, 0, 0.13, 0.13, W * 2);
    // A wheel for a badge, front and back
    for (const s of [1, -1]) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        m.paint(c.lock).box(Math.cos(a) * 0.235, 0.5 + Math.sin(a) * 0.235, s * (W + 0.045), 0.14, 0.085, 0.07, 0, 0, a + Math.PI / 2);
      }
      for (let i = 0; i < 3; i++) m.box(0, 0.5, s * (W + 0.03), 0.44, 0.045, 0.05, 0, 0, (i / 3) * Math.PI + 0.3);
      m.box(0, 0.5, s * (W + 0.045), 0.11, 0.11, 0.07);
    }
    // The lid is built round its hinge at the back
    const l = new Mesher();
    const z = W;
    l.paint(c.side, 0.07).box(0, 0.08, z, W * 2 + 0.12, 0.16, W * 2 + 0.12);
    const [r0, r1, y0, y1] = [W + 0.02, W * 0.62, 0.16, 0.36];
    const q = (r: number, y: number, i: number): number[] => [[-r, y, z + r], [r, y, z + r], [r, y, z - r], [-r, y, z - r]][i & 3];
    l.paint(c.plank, 0.08);
    for (let i = 0; i < 4; i++) l.quad(q(r0, y0, i), q(r0, y0, i + 1), q(r1, y1, i + 1), q(r1, y1, i));
    l.paint(c.side).quad(q(r1, y1, 0), q(r1, y1, 1), q(r1, y1, 2), q(r1, y1, 3));
    l.paint(c.strap, 0.06);
    for (const x of [-1, 1]) for (const k of [-1, 1]) l.box(x * W, 0.08, z + k * W, 0.21, 0.21, 0.21);
    l.box(0, 0.372, z, 0.2, 0.05, W * 1.24).box(0, 0.08, z + W + 0.05, 0.2, 0.2, 0.07);
    l.paint(c.lock).box(0, -0.03, z + W + 0.075, 0.24, 0.23, 0.11);
    this.body.geometry.dispose();
    this.lid.geometry.dispose();
    this.body.geometry = m.geometry();
    this.lid.geometry = l.geometry();
  }
}
