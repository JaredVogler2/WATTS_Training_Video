/**
 * Camera director. Every shot is a pure function of time (it may sample actor poses), and shot
 * changes ease over a short window, so seeking or scrubbing lands on exactly the framing
 * the scenario intends. The viewer can take over at any time with orbit / pan / zoom (free
 * camera) or lock onto a person (follow), and hand control back to the director.
 */
import * as THREE from '../../vendor/three.min.js';
import { OrbitControls } from '../../vendor/three.min.js';
import { samplePose } from '../core/poses.js';
import { DOCKS, FUSELAGE, NODES, WORKPIECES } from '../core/layout.js';

const BLEND = 1.6;
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const smooth = (u) => { const t = Math.min(1, Math.max(0, u)); return t * t * (3 - 2 * t); };

function frame(target, x, y, z) {
  return { pos: target.clone().add(v(x, y, z)), target };
}

function blend(a, b, w) {
  return { pos: a.pos.clone().lerp(b.pos, w), target: a.target.clone().lerp(b.target, w) };
}

// Room for the viewer's camera: inside the walls, above the floor and outside the airplane.
const ROOM = new THREE.Box3(v(-58, 0.25, -42), v(70, 15, 88)), CLEAR = 0.32, NEAREST = 1.1;

/** Is this point inside the airplane's skin, or within a hand's width of it? */
export function insideHull(p, clear = CLEAR) {
  const { yc, r, xNose, xTail } = FUSELAGE;
  if (p.x < xNose - clear || p.x > xTail + clear) return false;
  const nose = Math.min(1, Math.max(0, 1 - (p.x - xNose) / 6.6)), tail = Math.min(1, Math.max(0, (p.x - 20) / (xTail - 20)));
  const radius = r * Math.sqrt(1 - nose * nose) * (1 - 0.8 * tail) + clear;
  return Math.hypot(p.y - yc - 0.9 * tail, p.z) < radius;
}

/** Does the view from pos to target start in, or pass through, one of the access docks? */
function inDock(target, pos) {
  const m = 0.5, q = v();
  for (let i = 0; i <= 12; i++) {
    q.lerpVectors(pos, target, i / 16);
    if (DOCKS.some((d) => q.x > d.x0 - m && q.x < d.x1 + m && q.z > d.z0 - m && q.z < d.z1 + m && q.y < d.top)) return true;
  }
  return false;
}

/** The farthest point toward pos that can be reached from target without passing through the airplane. */
function clearTo(target, pos) {
  const out = pos.clone(), n = 60;
  for (let i = 1; i <= n; i++) {
    out.lerpVectors(target, pos, i / n);
    if (insideHull(out)) return out.lerpVectors(target, pos, (i - 1) / n);
  }
  return out;
}

const FIXED = {
  // Aim at the cockpit so the instructor can orbit the four panes in review.
  nose: frame(v(FUSELAGE.xNose + 2.55, FUSELAGE.yc + 0.25, 0), -6.8, 1.6, 7.35),
  overview: { pos: v(-7.6, 8.6, 21.6), target: v(-16.4, 1.3, 7.0) },
  outro: { pos: v(-4.5, 12.5, 28), target: v(-18, 1.6, 6) },
  kiosk: frame(v(-22.1, 1.54, 9.4), 1.42, 0.39, 1.96),
  crib: frame(v(-27.21, 1.36, 7.8), 3.42, 0.88, 1.80),
  bench: frame(v(-17.62, 1.33, 6.57), -1.56, 0.78, 2.2),
  work: { pos: v(-11.4, 3.9, 8.6), target: v(-14.8, 2.4, 3.1) },
  'stand-wide': { pos: v(-8.5, 5.6, 15.5), target: v(-15.8, 1.7, 5.0) },
  'qa-close': frame(v(-14.07, 2.98, 3.18), 1.04, 0.68, 3.03),
  panel: frame(v(-14.65, 2.98, 3.07), 1.44, 0.61, 2.82),
};

export class Director {
  constructor(camera, dom, tl) {
    this.camera = camera;
    this.tl = tl;
    this.fastening = tl.actors[tl.primary].segs.find((s) => s.pose === 'fasten');
    this.setup = tl.actors[tl.primary].segs.find((s) => s.pose === 'setup');
    this.pickup = tl.actors.orange?.segs.find((s) => s.pose === 'pickPanel');
    this.align = tl.actors[tl.primary].segs.find((s) => s.pose === 'alignPanel');
    // Finish each transition before starting another, even on very short
    // walks. Open the frame early for the inspector approaching the stand.
    this.shots = tl.shots.map((s, i, shots) => {
      let before = BLEND / 2, after = BLEND / 2;
      if (shots[i - 1]?.shot === 'overview') before = 2.6;
      if (s.shot === 'crib') { before = 1.05; after = 0.23; }
      if (s.shot === 'stand-wide') { before = 2.4; after = 0; }
      if (s.shot === 'outro') { before = 0; after = 2.6; }
      // Go in on a job only when the mechanic has got there, boots and all.
      const arrive = tl.actors[tl.primary].segs.find((g) => g.t0 === s.t && g.params?.arrive)?.params.arrive || 0;
      before -= arrive; after += arrive;
      const start = Math.max(s.t - before, ((shots[i - 1]?.t ?? -Infinity) + s.t) / 2);
      const end = Math.min(s.t + after, ((shots[i + 1]?.t ?? Infinity) + s.t) / 2);
      return { ...s, start, end };
    });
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
    // Capture, so that the controls are already on when the same press or scroll reaches them.
    dom.addEventListener('pointerdown', (e) => { if (e.button === 0 || e.button === 2 || e.pointerType === 'touch') takeover(); }, { capture: true });
    dom.addEventListener('wheel', takeover, { passive: true, capture: true });
  }

  setMode(mode, followId = null) {
    this.mode = mode;
    this.followId = followId;
    this.controls.enabled = mode !== 'director';
    this._lastFollow = null;
    if (mode !== 'director') this.controls.update();
  }

  /** Restore a viewer's framing after a quality change rebuilds the renderer. */
  restoreView(previous) {
    this.camera.position.copy(previous.camera.position);
    this.controls.target.copy(previous.controls.target);
    this.zoom = previous.zoom;
    this.setMode(previous.mode, previous.followId);
    this._lastFollow = previous._lastFollow?.clone() ?? null;
  }

  /** Find the current blend independently of playback direction. */
  shotsAt(t) {
    const shots = this.shots;
    let i = 0;
    while (i + 1 < shots.length && shots[i + 1].start <= t) i++;
    return { cur: shots[i], prev: shots[i - 1] };
  }

  evaluate(shot, t) {
    const name = shot.shot;
    if (name === 'bench' && this.setup?.params.assemble && shot.t === this.setup.t0) {
      // Ease toward the hand that fits the bit/socket, without losing the cart.
      const start = this.setup.t0 + this.setup.params.assemble[0];
      const assembly = frame(v(-17.66, 1.42, 6.61), -1.81, 0.32, 1.4);
      return blend(FIXED.bench, assembly, smooth((t - start + 0.55) / 1.6));
    }
    if (name === 'panel' && this.fastening && shot.t >= this.fastening.t0) {
      // Look over the driver's shoulder to keep both workers and the point
      // of contact distinct as the mechanic reaches across the panel.
      // Drift left with them for the last screws, on the panel's far edge.
      const near = (x, y, k) => frame(v(x, y, 3.04), 1.65 * k, 1.7 * k, 1.38 * k);
      const { t0, params } = this.fastening, { holes } = WORKPIECES[params.wp];
      const edge = params.items.find(({ i }) => holes[i].u < -0.3);
      return blend(near(-14.65, 2.99, 1), near(-14.86, 3.02, 1.07), smooth((t - t0 - (edge?.t0 ?? Infinity)) / 3));
    }
    if (name === 'stand-wide' && this.tl.actors.qa) {
      return pairShot(this.tl, 'qa', t);
    }
    if (name === 'qa-close' && this.tl.actors.qa && t < shot.t + 1.55) {
      // On a recheck the inspector is still approaching as the mechanic
      // steps aside. Ease in only after there is room for both workers.
      return blend(pairShot(this.tl, 'qa', t), FIXED[name], smooth((t - shot.t) / 1.55));
    }
    if (FIXED[name]) return FIXED[name];
    const [kind, arg] = name.split(':');
    if (kind === 'track') {
      // A small lead leaves room in the direction of travel. Keep the view
      // broadside on stairs and clear the cart and kiosk on the floor.
      const route = this.tl.actors[arg].segs.find((s) => s.t0 === shot.t)?.walk;
      if (route?.to === 'standby' && route.from === 'work') return pairShot(this.tl, 'qa', t);
      const cart = route?.from === 'bench' || route?.to === 'bench';
      const crib = route?.from === 'crib' || route?.to === 'crib';
      const p = avgRoot(this.tl, arg, t + 0.1, 1.05);
      const floor = smooth((p.z - 3.9) / 2.2);
      // Stay on the aisle side of the wire cage as the mechanic approaches.
      const side = crib ? 2.62 : cart ? -1.25 : 1.75;
      const dx = 0.28 + floor * (side - 0.28);
      return frame(p.add(v(0, 1.07, 0)), dx, 0.69 + (crib ? 0.76 : 0.21) * floor, Math.sqrt(3.9 ** 2 - dx * dx));
    }
    if (kind === 'work-close') {
      // The right-side profile separates the bit from the glove. Track the
      // mechanic's stance, never the vibrating hand, as they change holes.
      const p = avgRoot(this.tl, this.tl.primary, t, 1.2);
      const wide = frame(v(p.x + 0.04, 2.985, 3.02), 2.19, 0.18, 0.76);
      if (this.tl.workpiece === 'panel8') return wide;
      const close = frame(v(p.x + 0.04, 3.06, 3.02), 1.91, 0.21, 0.76);
      return blend(wide, close, smooth((this.camera.aspect - 1.2) / 0.5));
    }
    return FIXED.overview;
  }

  /** Director framing at time t, before any viewer zoom. */
  framing(t) {
    const { cur, prev } = this.shotsAt(t);
    let view = this.evaluate(cur, t);
    if (prev && t < cur.end) {
      view = blend(this.evaluate(prev, t), view, smooth((t - cur.start) / (cur.end - cur.start)));
    }
    // Keep the assist in view for the panel pickup, climb and departure.
    if (this.pickup && this.align && this.fastening) {
      const pickup = smooth((t - this.pickup.t0 + 1.7) / 1.7) * smooth((this.align.t0 + 1 - t) / 1.8);
      const exit = t - this.fastening.t1;
      const departure = smooth((exit + 1.18) / 1.6) * smooth((3.5 - exit) / 2.5);
      const weight = Math.max(pickup, departure);
      if (weight) view = blend(view, pairShot(this.tl, 'orange', t), weight);
    }
    // The review sidebar can narrow the canvas substantially. Make room for
    // both labels and hands without changing the lens or the user's zoom.
    if (this.camera.aspect < 1.5) {
      const scale = Math.min(2.25, 1.5 / this.camera.aspect);
      return { pos: view.target.clone().lerp(view.pos, scale), target: view.target };
    }
    return view;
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
        // Swing round to the open side if the airplane or a dock is in the way.
        const flat = dir.clone().setY(Math.min(0.5, Math.max(0.12, dir.y))).normalize();
        for (let k = 0; k <= 24; k++) {
          const turn = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 12;
          this.camera.position.copy(p).addScaledVector(k ? flat.clone().applyAxisAngle(v(0, 1, 0), turn) : dir, 6);
          if (!inDock(p, this.camera.position) && clearTo(p, this.camera.position).distanceTo(this.camera.position) < 0.01) break;
        }
      }
      this._lastFollow = p;
    }
    this.controls.update();
    this.stayOutside();
  }

  /** Nobody can put a camera inside the airplane, under the floor or behind a wall. */
  stayOutside() {
    const { position } = this.camera, { target } = this.controls;
    ROOM.clampPoint(position, position);
    if (insideHull(position)) {
      const free = insideHull(target) ? target : clearTo(target, position);
      if (free.distanceTo(target) >= NEAREST) position.copy(free);
      else if (this._outside) { position.copy(this._outside.position); target.copy(this._outside.target); } else {
        const { yc, r } = FUSELAGE, out = v(0, position.y - yc, position.z || 1).setLength(r + CLEAR + 0.02);
        position.set(position.x, Math.max(ROOM.min.y, yc + out.y), out.z);
      }
    }
    this.camera.lookAt(target);
    this._outside = { position: position.clone(), target: target.clone() };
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

// Keep both people in view as they approach. Distance follows their separation,
// so a handoff stays legible without cutting away from a walk.
function pairShot(tl, partner, t) {
  const a = avgRoot(tl, tl.primary, t, 1.4);
  const b = avgRoot(tl, partner, t, 1.4);
  const span = a.distanceTo(b);
  const depth = Math.abs(a.z - b.z);
  const target = a.lerp(b, 0.5).add(v(0, 1.12 - 0.08 * depth, 0));
  // At the stair turn one mechanic passes behind the other. Gain enough
  // elevation to separate their silhouettes without swinging around them.
  const rise = partner === 'orange' ? 1.44 * smooth(depth / 1.6) : 0;
  return frame(target, 0.65, 0.96 + 0.28 * span + rise, 3.79 + 0.84 * span + 0.23 * depth);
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
  nose: '787 nose', overview: 'Overview', kiosk: 'Kiosk', crib: 'Tool crib', bench: 'Tool cart', work: 'Work stand', 'work-close': 'Close-up',
};

export { NODES };
