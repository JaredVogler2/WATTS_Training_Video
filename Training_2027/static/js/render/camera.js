/**
 * Camera director. Every shot is a pure function of time (it may sample actor poses), and shot
 * changes cross-fade over a short window, so seeking or scrubbing lands on exactly the framing
 * the scenario intends. The viewer can take over at any time with orbit / pan / zoom (free
 * camera) or lock onto a person (follow), and hand control back to the director.
 */
import * as THREE from '../../vendor/three.min.js';
import { OrbitControls } from '../../vendor/three.min.js';
import { samplePose } from '../core/poses.js';
import { NODES } from '../core/layout.js';

const BLEND = 1.6;
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const smooth = (u) => { const t = Math.min(1, Math.max(0, u)); return t * t * (3 - 2 * t); };

const FIXED = {
  overview: { pos: v(-7.6, 8.6, 21.6), target: v(-16.4, 1.3, 7.0) },
  outro: { pos: v(-4.5, 12.5, 28), target: v(-18, 1.6, 6) },
  kiosk: { pos: v(-21.00, 1.79, 10.57), target: v(-22.15, 1.31, 9.4) },
  crib: { pos: v(-23.7, 2.02, 9.38), target: v(-27.3, 1.25, 7.6) },
  bench: { pos: v(-16.48, 1.98, 9.04), target: v(-17.65, 1.0, 6.55) },
  work: { pos: v(-11.4, 3.9, 8.6), target: v(-14.8, 2.4, 3.1) },
  'stand-wide': { pos: v(-8.5, 5.6, 15.5), target: v(-15.8, 1.7, 5.0) },
  'qa-close': { pos: v(-12.8, 4.02, 5.67), target: v(-14.44, 2.70, 3.14) },
  panel: { pos: v(-13.09, 3.75, 5.16), target: v(-14.6, 2.82, 3.0) },
};

export class Director {
  constructor(camera, dom, tl) {
    this.camera = camera;
    this.tl = tl;
    this.fastening = tl.actors[tl.primary].segs.find((s) => s.pose === 'fasten');
    this.mode = 'director'; // 'director' | 'free' | 'follow'
    this.followId = null;
    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 70;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.enabled = false;
    this.controls.zoomToCursor = true;
    this.zoom = 1; // extra dolly factor the viewer can apply while the director drives
    this._lastFollow = null;
    this.onUserTakeover = null;
    const takeover = () => {
      if (this.mode === 'director') {
        this.setMode('free');
        if (this.onUserTakeover) this.onUserTakeover();
      }
    };
    dom.addEventListener('pointerdown', (e) => { if (e.button === 0 || e.button === 2 || e.pointerType === 'touch') takeover(); });
    dom.addEventListener('wheel', takeover, { passive: true });
  }

  setMode(mode, followId = null) {
    this.mode = mode;
    this.followId = followId;
    this.controls.enabled = mode !== 'director';
    this._lastFollow = null;
    if (mode !== 'director') this.controls.update();
  }

  /** Shot active at time t and the one before it (for cross-fades). */
  shotsAt(t) {
    const shots = this.tl.shots;
    let i = 0;
    for (let k = 0; k < shots.length; k++) if (shots[k].t <= t) i = k;
    return { cur: shots[i], prev: i > 0 ? shots[i - 1] : null };
  }

  evaluate(shot, t) {
    const name = shot.shot;
    if (name === 'panel' && this.fastening && shot.t >= this.fastening.t0) {
      return { pos: v(-13.15, 3.42, 3.94), target: v(-14.58, 2.92, 3.05) };
    }
    if (FIXED[name]) return FIXED[name];
    const [kind, arg] = name.split(':');
    if (kind === 'track') {
      // Side-on tracking shot, softened by averaging the actor's position over ±0.6 s.
      const p = avgRoot(this.tl, arg, t, 0.6);
      const target = p.clone().add(v(0, 1.05, 0));
      const pos = p.clone().add(v(2.6, 2.7, 7.4));
      return { pos, target };
    }
    if (kind === 'work-close') {
      // Close-up from just below the work, right of the mechanic, looking up at the skin: the
      // strap faces slightly downward, so this sees holes and fasteners almost face-on while the
      // mechanic's body stays clear of the line of sight.
      const p = avgRoot(this.tl, this.tl.primary, t, 0.8);
      const target = v(p.x + 0.08, 2.86, 2.83);
      return { pos: target.clone().add(v(0.93, -0.29, 0.85)), target };
    }
    return FIXED.overview;
  }

  /** Director framing at time t (with cross-fade), before any viewer zoom. */
  framing(t) {
    const { cur, prev } = this.shotsAt(t);
    const a = this.evaluate(cur, t);
    if (!prev) return a;
    const w = smooth((t - cur.t) / BLEND);
    if (w >= 1) return a;
    const b = this.evaluate(prev, t);
    return { pos: b.pos.clone().lerp(a.pos, w), target: b.target.clone().lerp(a.target, w) };
  }

  update(t) {
    if (this.mode === 'director') {
      const f = this.framing(t);
      const dir = f.pos.clone().sub(f.target);
      this.camera.position.copy(f.target).addScaledVector(dir, this.zoom);
      this.camera.lookAt(f.target);
      this.controls.target.copy(f.target);
      return;
    }
    if (this.mode === 'follow' && this.followId) {
      const p = avgRoot(this.tl, this.followId, t, 0.3).add(v(0, 1.1, 0));
      if (this._lastFollow) {
        const d = p.clone().sub(this._lastFollow);
        this.controls.target.add(d);
        this.camera.position.add(d);
      } else {
        // Frame the person from a little above, keeping the current view direction.
        const dir = this.camera.position.clone().sub(this.controls.target).normalize();
        this.controls.target.copy(p);
        this.camera.position.copy(p).addScaledVector(dir, 6);
      }
      this._lastFollow = p;
    }
    this.controls.update();
  }

  /** Jump the free camera to a preset framing. */
  preset(name, t) {
    const f = name === 'auto' ? this.framing(t) : FIXED[name] || this.evaluate({ shot: name }, t);
    this.camera.position.copy(f.pos);
    this.controls.target.copy(f.target);
    this.camera.lookAt(f.target);
    this.controls.update();
  }

  dolly(factor) {
    if (this.mode === 'director') {
      this.zoom = THREE.MathUtils.clamp(this.zoom * factor, 0.35, 3);
      return;
    }
    const dir = this.camera.position.clone().sub(this.controls.target);
    const len = THREE.MathUtils.clamp(dir.length() * factor, this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).addScaledVector(dir.normalize(), len);
    this.controls.update();
  }
}

function avgRoot(tl, id, t, span) {
  const acc = new THREE.Vector3();
  const n = 5;
  for (let k = 0; k < n; k++) {
    const s = samplePose(tl, id, t + span * (k / (n - 1) - 0.5));
    acc.x += s.x; acc.y += s.y; acc.z += s.z;
  }
  return acc.multiplyScalar(1 / n);
}

export const SHOT_PRESETS = {
  overview: 'Overview', kiosk: 'Kiosk', crib: 'Tool crib', bench: 'Tool cart', work: 'Work stand', 'work-close': 'Close-up',
};

export { NODES };
