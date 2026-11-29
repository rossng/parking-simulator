import * as THREE from 'three';
import { CarSpec } from './config';
import type { CarMesh } from './carMesh';
import { STYLE, mirrorX } from './footprint';

/**
 * Live door-mirror views. Each mirror is its own small renderer looking back
 * from the wing mirror, flipped horizontally with CSS like a real mirror.
 * They sit either side of the steering panel, roughly where they'd be in a
 * car, so reference points like "the kerb in the left mirror" are visible.
 */
export class MirrorViews {
  readonly left: HTMLDivElement;
  readonly right: HTMLDivElement;
  private views: { el: HTMLDivElement; renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; side: 1 | -1 }[] = [];
  visible = false;

  constructor(parent: HTMLElement) {
    const make = (side: 1 | -1, cls: string) => {
      const el = document.createElement('div');
      el.className = `mirror ${cls}`;
      const canvas = document.createElement('canvas');
      const label = document.createElement('span');
      label.textContent = cls === 'left' ? 'Left mirror' : 'Right mirror';
      el.append(canvas, label);
      parent.append(el);
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      const camera = new THREE.PerspectiveCamera(32, 1.7, 0.05, 150);
      this.views.push({ el, renderer, camera, side });
      return el;
    };
    // side: -1 = car's left (-z in the model's local frame), +1 = right.
    this.left = make(-1, 'left');
    this.right = make(1, 'right');
    this.setVisible(false);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    for (const m of this.views) m.el.style.display = v ? '' : 'none';
  }

  render(scene: THREE.Scene, car: CarMesh, spec: CarSpec): void {
    if (!this.visible) return;
    car.group.updateMatrixWorld();
    const belt = Math.min(spec.height * STYLE[spec.body].belt, 1.1);
    for (const m of this.views) {
      const w = m.el.clientWidth;
      const h = m.el.clientHeight;
      if (!w || !h) continue;
      const size = m.renderer.getSize(new THREE.Vector2());
      if (size.x !== w || size.y !== h) {
        m.renderer.setSize(w, h, false);
        m.camera.aspect = w / h;
        m.camera.updateProjectionMatrix();
      }
      // Eye at the mirror glass, looking back, slightly outwards and down at the kerb.
      const z = m.side * (spec.width / 2 + 0.08);
      const eye = car.group.localToWorld(new THREE.Vector3(mirrorX(spec), belt + 0.08, z));
      const look = car.group.localToWorld(new THREE.Vector3(mirrorX(spec) - 6, belt - 0.75, z + m.side * 1.7));
      m.camera.position.copy(eye);
      m.camera.lookAt(look);
      m.renderer.render(scene, m.camera);
    }
  }
}
