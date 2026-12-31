import * as THREE from 'three';
import { MOST } from '../rivals';
import { HALF } from '../gen/map';

const GHOSTS = MOST + 1; // and your own best
/**
 * The boost tank, drawn by one shader. Doing this in WebGL instead of
 * the page keeps the HUD free of per-frame layout work and memory churn.
 */
function quad(fragment: string, uniforms: Record<string, THREE.IUniform>): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { rect: { value: new THREE.Vector4() }, ...uniforms },
    vertexShader: 'uniform vec4 rect; varying vec2 p; void main(){ p = position.xy * 2.0; gl_Position = vec4(rect.xy + position.xy * 2.0 * rect.zw, 0.0, 1.0); }',
    fragmentShader: `varying vec2 p;
      float ring(float r, float w, float aa){ return smoothstep(w + aa, w - aa, abs(length(p) - r)); }
      ${fragment}`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 100;
  return mesh;
}

export class Gauges {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.Camera();
  private readonly tank;
  private readonly map;
  private flash = 0;
  private readonly flashColour = new THREE.Color();

  constructor() {
    this.tank = quad(
      `uniform float boost, firing, flash; uniform vec3 flashColour;
      void main(){
        float aa = fwidth(length(p));
        float disc = smoothstep(0.98 + aa, 0.98 - aa, length(p));
        vec4 c = vec4(0.10, 0.065, 0.12, disc * 0.62);
        float a = atan(p.x, p.y) / 6.2831853 + 0.5;            // 0 at the bottom, clockwise
        float bar = ring(0.78, 0.13, aa);
        float full = step(a, boost) * step(0.004, boost);
        vec3 hot = mix(vec3(1.0, 0.42, 0.17), vec3(1.0, 0.78, 0.2), a);
        hot = mix(hot, vec3(1.0, 0.96, 0.8), firing * 0.6);
        c = mix(c, vec4(mix(vec3(0.26, 0.2, 0.29), hot, full), 1.0), bar * mix(0.6, 1.0, full));
        float core = smoothstep(0.58 + aa, 0.58 - aa, length(p));
        c = mix(c, vec4(flashColour, 1.0), core * flash * 0.85);
        if (c.a < 0.01) discard;
        gl_FragColor = c;
      }`,
      { boost: { value: 0 }, firing: { value: 0 }, flash: { value: 0 }, flashColour: { value: this.flashColour } },
    );
    // A round window on the map. You are the arrow, and ahead is always up.
    this.map = quad(
      `uniform sampler2D tMap; uniform vec2 at, ahead, goal, ghosts[${GHOSTS}]; uniform float reach;
      const vec2 me = vec2(0.0, -0.32);
      vec4 over(vec4 a, vec3 c, float k){ return vec4(mix(a.rgb, c, k), 1.0); }
      // Signed distance to a dart pointing up
      float dart(vec2 q){ q.x = abs(q.x); return max(dot(q - vec2(0.0, 0.13), vec2(0.9, 0.42)), -dot(q - vec2(0.0, -0.045), vec2(-0.42, 0.9)) ); }
      void main(){
        float aa = fwidth(p.x) * 0.75;
        float r = length(p);
        if (r > 1.0) discard;
        vec2 side = vec2(-ahead.y, ahead.x);                    // to your right, in map axes
        vec2 q = p - me;
        vec2 w = at + (side * q.x + ahead * q.y) * reach;       // metres
        vec2 uv = 0.5 - w / ${(HALF * 2).toFixed(1)};
        vec4 c = vec4(texture2D(tMap, clamp(uv, 0.002, 0.998)).rgb, 1.0);
        float d = 9.0;
        for (int i = 0; i < ${GHOSTS}; i++) d = min(d, length(p - ghosts[i]));
        c = over(c, vec3(0.03, 0.16, 0.75), smoothstep(aa, -aa, d - 0.085));
        c = over(c, vec3(0.55, 0.85, 1.0), smoothstep(aa, -aa, d - 0.05));
        d = length(p - goal);
        c = over(c, vec3(0.141, 0.102, 0.165), smoothstep(aa, -aa, d - 0.115));
        c = over(c, vec3(1.0, 0.71, 0.2), smoothstep(aa, -aa, d - 0.075));
        d = dart(q);
        c = over(c, vec3(0.141, 0.102, 0.165), smoothstep(aa, -aa, d - 0.045));
        c = over(c, vec3(1.0, 0.953, 0.863), smoothstep(aa, -aa, d));
        c.rgb *= 1.0 - smoothstep(0.86, 1.0, r) * 0.35;
        gl_FragColor = c;
      }`,
      { tMap: { value: null }, at: { value: new THREE.Vector2() }, ahead: { value: new THREE.Vector2(0, 1) }, goal: { value: new THREE.Vector2() }, ghosts: { value: Array.from({ length: GHOSTS }, () => new THREE.Vector2(9, 9)) }, reach: { value: 170 } },
    );
    this.map.visible = false;
    this.scene.add(this.tank, this.map);
  }

  /** The picture of the map being ridden. */
  chart(picture: Uint8ClampedArray, renderer: THREE.WebGLRenderer): void {
    const u = this.map.material.uniforms;
    (u.tMap.value as THREE.Texture | null)?.dispose();
    const size = Math.sqrt(picture.length / 4);
    const t = new THREE.DataTexture(picture as Uint8ClampedArray<ArrayBuffer>, size, size);
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    renderer.initTexture(t);
    u.tMap.value = t;
  }

  /** Where on the page the minimap goes, or null to hide it. */
  place(box: { left: number; top: number; width: number } | null, w: number, h: number): void {
    this.map.visible = box !== null && box.width > 0;
    if (!box) return;
    const r = box.width / 2;
    (this.map.material.uniforms.rect.value as THREE.Vector4).set(((box.left + r) / w) * 2 - 1, 1 - ((box.top + r) / h) * 2, (r * 2) / w, (r * 2) / h);
  }

  /** `ghosts` are the places of everyone you ride against. */
  steer(x: number, z: number, heading: number, goal: { x: number; z: number }, ghosts: readonly THREE.Vector3[]): void {
    if (!this.map.visible) return;
    const u = this.map.material.uniforms;
    const s = Math.sin(heading);
    const c = Math.cos(heading);
    u.at.value.set(x, z);
    u.ahead.value.set(s, c);
    const reach = u.reach.value as number;
    const spot = (to: { x: number; z: number }, out: THREE.Vector2): number => {
      const dx = (to.x - x) / reach;
      const dz = (to.z - z) / reach;
      out.set(-c * dx + s * dz, s * dx + c * dz - 0.32);
      return out.length();
    };
    // The goal waits at the rim until it is close.
    const far = spot(goal, u.goal.value);
    if (far > 0.86) u.goal.value.multiplyScalar(0.86 / far);
    (u.ghosts.value as THREE.Vector2[]).forEach((v, i) => (ghosts[i] ? spot(ghosts[i], v) : v.set(9, 9)));
  }

  /** Lights up the middle of the gauge. */
  pulse(colour: string): void {
    this.flash = 1;
    this.flashColour.set(colour).convertLinearToSRGB();
  }

  update(dt: number, w: number, h: number, boost: number, boosting: number, atTop: boolean, size = 1): void {
    const small = Math.min(w, h) < 520;
    const px = (small ? 40 : 54) * size;
    const u = this.tank.material.uniforms;
    // Phones keep the bottom of the screen for thumbs, so the gauge moves to the top.
    if (atTop) u.rect.value.set(-(px + 6 * size) / (w / 2), 1 - ((px + 12 * size) * 2) / h, (px * 2) / w, (px * 2) / h);
    else u.rect.value.set(((w * 0.5 > 420 ? 250 : 150) * size) / (w / 2), -1 + ((px + 26 * size) * 2) / h, (px * 2) / w, (px * 2) / h);
    u.boost.value = boost;
    u.firing.value = boosting;
    this.flash = Math.max(0, this.flash - dt * 2.5);
    u.flash.value = this.flash;
  }
}
