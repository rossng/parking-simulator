import * as THREE from 'three';
import { CarSpec } from './config';
import type { CarMesh } from './carMesh';
import { STYLE, mirrorX } from './footprint';

/** Draws a render target flipped left-right (like a mirror) inside a rounded rectangle. */
const compositeMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, size: { value: new THREE.Vector2() }, radii: { value: new THREE.Vector2() } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D map; uniform vec2 size; uniform vec2 radii; varying vec2 vUv;
    void main() {
      vec2 p = vUv * size;
      float r = p.y > size.y * 0.5 ? radii.x : radii.y;
      vec2 q = abs(p - size * 0.5) - size * 0.5 + r;
      float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
      gl_FragColor = vec4(texture2D(map, vec2(1.0 - vUv.x, vUv.y)).rgb, clamp(0.5 - d, 0.0, 1.0));
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthTest: false,
  depthWrite: false,
});

interface View {
  el: HTMLDivElement;
  side: 1 | -1;
  camera: THREE.PerspectiveCamera;
  rt: THREE.WebGLRenderTarget;
  /** Inner (inside the border) rectangle in CSS px, and top / bottom corner radii. */
  rect?: { x: number; y: number; w: number; h: number; top: number; bottom: number };
}

/**
 * Live door-mirror views, either side of the steering panel, so reference
 * points like "the kerb in the left mirror" are visible. Each mirror renders
 * into an offscreen target on the main renderer (one GL context, one copy of
 * the scene), then is composited into the main canvas under its DOM frame.
 */
export class MirrorViews {
  private views: View[] = [];
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), compositeMat);
  private quadCam = new THREE.Camera();
  /** Starts true so the constructor's setVisible(false) actually hides the frames. */
  visible = true;

  constructor(
    parent: HTMLElement,
    private renderer: THREE.WebGLRenderer,
  ) {
    for (const [side, cls] of [
      [-1, 'left'],
      [1, 'right'],
    ] as const) {
      const el = document.createElement('div');
      el.className = `mirror ${cls}`;
      el.innerHTML = `<span>${cls === 'left' ? 'Left' : 'Right'} mirror</span>`;
      parent.append(el);
      const rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4 });
      // side: -1 = car's left (-z in the model's local frame), +1 = right.
      this.views.push({ el, side, camera: new THREE.PerspectiveCamera(32, 1.7, 0.05, 150), rt });
    }
    this.quad.frustumCulled = false;
    addEventListener('resize', () => this.invalidate());
    this.setVisible(false);
  }

  /** Re-measure the frames (call after a layout change). */
  invalidate(): void {
    for (const m of this.views) m.rect = undefined;
  }

  setVisible(v: boolean): void {
    if (v === this.visible) return;
    this.visible = v;
    for (const m of this.views) {
      m.el.style.display = v ? '' : 'none';
      m.rect = undefined;
    }
  }

  /** Layout is only read when it can have changed (shown, resized), not every frame. */
  private measure(m: View): View['rect'] {
    const r = m.el.getBoundingClientRect();
    const cs = getComputedStyle(m.el);
    const b = parseFloat(cs.borderTopWidth) || 0;
    const w = r.width - 2 * b;
    const h = r.height - 2 * b;
    if (w <= 0 || h <= 0) return undefined;
    const dpr = this.renderer.getPixelRatio();
    m.rt.setSize(Math.round(w * dpr), Math.round(h * dpr));
    m.camera.aspect = w / h;
    m.camera.updateProjectionMatrix();
    return { x: r.left + b, y: r.top + b, w, h, top: parseFloat(cs.borderTopLeftRadius) - b, bottom: parseFloat(cs.borderBottomLeftRadius) - b };
  }

  render(scene: THREE.Scene, car: CarMesh, spec: CarSpec): void {
    if (!this.visible) return;
    const R = this.renderer;
    car.group.updateMatrixWorld();
    const belt = Math.min(spec.height * STYLE[spec.body].belt, 1.1);
    const mx = mirrorX(spec);
    for (const m of this.views) {
      m.rect ??= this.measure(m);
      if (!m.rect) continue;
      // Eye at the mirror glass, looking back, slightly outwards and down at the kerb.
      const z = m.side * (spec.width / 2 + 0.08);
      m.camera.position.copy(car.group.localToWorld(new THREE.Vector3(mx, belt + 0.08, z)));
      m.camera.lookAt(car.group.localToWorld(new THREE.Vector3(mx - 6, belt - 0.75, z + m.side * 1.7)));
      R.setRenderTarget(m.rt);
      R.render(scene, m.camera);
    }
    R.setRenderTarget(null);
    R.autoClear = false;
    R.setScissorTest(true);
    for (const m of this.views) {
      const r = m.rect;
      if (!r) continue;
      const y = innerHeight - r.y - r.h;
      R.setViewport(r.x, y, r.w, r.h);
      R.setScissor(r.x, y, r.w, r.h);
      compositeMat.uniforms.map.value = m.rt.texture;
      const dpr = R.getPixelRatio();
      compositeMat.uniforms.size.value.set(r.w * dpr, r.h * dpr);
      compositeMat.uniforms.radii.value.set(r.top * dpr, r.bottom * dpr);
      R.render(this.quad, this.quadCam);
    }
    R.setScissorTest(false);
    R.setViewport(0, 0, innerWidth, innerHeight);
    R.autoClear = true;
  }
}
