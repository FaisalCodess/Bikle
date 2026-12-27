import * as THREE from 'three';

/**
 * Draws the scene, then smears it along the way the camera moved: motion blur. The bike
 * travels with the camera, so it marks itself in the alpha channel and stays sharp.
 */
export class Post {
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;
  private readonly last = new THREE.Matrix4();
  private readonly now = new THREE.Matrix4();
  private fresh = true;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { tScene: { value: null }, tDepth: { value: null }, back: { value: new THREE.Matrix4() }, amount: { value: 0 }, rush: { value: 0 }, warm: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tScene, tDepth;
        uniform mat4 back;
        uniform float amount, rush;
        uniform vec3 warm;
        #include <common>
        void main() {
          vec4 here = texture2D(tScene, vUv);
          vec3 c = here.rgb;
          if (amount > 0.0 && here.a > 0.5) {
            // Where was this spot one frame ago?
            float z = texture2D(tDepth, vUv).r;
            vec4 p = back * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0);
            vec2 v = (vUv - (p.xy / p.w * 0.5 + 0.5)) * amount;
            float l = length(v);
            v *= min(1.0, 0.032 / max(l, 1e-5));
            float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
            float sum = 1.0;
            for (int i = 0; i < 10; i++) {
              vec4 s = texture2D(tScene, vUv + v * ((float(i) + 0.5 + jitter) / 10.0 - 0.5));
              // Never drag the bike's own colours into the background.
              float w = step(0.5, s.a);
              c += s.rgb * w;
              sum += w;
            }
            c /= sum;
          }
          // Warm up the bright parts, and draw the eye to the middle.
          float light = dot(c, vec3(0.3, 0.55, 0.15));
          c = mix(c, c * (0.86 + 0.28 * warm / max(max(warm.r, warm.g), warm.b)), smoothstep(0.15, 0.8, light) * 0.55);
          vec2 q = vUv - 0.5;
          c *= 1.0 - dot(q, q) * (0.42 + rush * 0.35);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Forget the last camera position, so a cut doesn't smear. */
  cut(): void {
    this.fresh = true;
  }
  warm(c: string): void {
    (this.mat.uniforms.warm.value as THREE.Color).set(c);
  }

  /** `blur` is 0..1; `dt` is seconds since the last frame, so the blur looks the same at any frame rate. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, blur: number, dt: number, rush: number): void {
    const { renderer } = this;
    const size = renderer.getDrawingBufferSize(SIZE);
    if (!this.target || this.target.width !== size.x || this.target.height !== size.y) {
      this.free();
      const depth = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType);
      this.target = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, type: THREE.HalfFloatType, depthTexture: depth });
      this.fresh = true;
    }
    renderer.setRenderTarget(this.target);
    solid.value = 0;
    renderer.render(scene, camera);
    solid.value = 1;
    renderer.setRenderTarget(null);
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const u = this.mat.uniforms;
    (u.back.value as THREE.Matrix4).copy(this.now).invert().premultiply(this.fresh ? this.now : this.last);
    // As if the shutter stayed open for a ninetieth of a second.
    u.amount.value = dt > 0 ? (blur * 0.011) / Math.max(dt, 0.002) : 0;
    u.rush.value = rush;
    u.tScene.value = this.target.texture;
    u.tDepth.value = this.target.depthTexture;
    renderer.render(this.scene, this.camera);
    this.last.copy(this.now);
    this.fresh = false;
  }

  /** Give the memory back when effects are turned off. */
  free(): void {
    this.target?.depthTexture?.dispose();
    this.target?.dispose();
    this.target = null;
  }
}
const SIZE = new THREE.Vector2();

/** The mark is only for the blur; drawn straight to the screen it would leave a hole in the page. */
export const solid = { value: 1 };

/** Mark a material as part of the bike: motion blur leaves it alone. */
export function keepSharp(mat: THREE.Material): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSolid = solid;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSolid;').replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = uSolid;');
  };
  mat.customProgramCacheKey = () => 'sharp';
}
