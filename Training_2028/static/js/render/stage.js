/**
 * The stage manager: everyone's skeleton and every tool's place at time t, without drawing
 * anything. The live view, the film renderer and the cloth simulation all ask it the same question.
 */
import * as THREE from '../../vendor/three.min.js';
import { Human } from './human.js';
import { buildHandling, placeTool } from './handling.js';
import { TOOL_META, TOTE_POSES } from './toolmeta.js';
import { samplePose, propState, panelFrame } from '../core/poses.js';

const { lerp } = THREE.MathUtils;
/** What the trunk does in a pose sample. */
const TRUNK = ['lean', 'crouch', 'side', 'twist', 'bob'];

export class Stage {
  /** rigs: { red, orange, qa } bind-pose skeletons. */
  constructor(tl, rigs) {
    this.tl = tl;
    this.actors = Object.keys(tl.actors);
    this.humans = Object.fromEntries(this.actors.map((id) => [id, new Human(rigs[id] || rigs.red)]));
    this.tools = {};
    for (const [id, p] of Object.entries(tl.props)) {
      const node = new THREE.Object3D();
      node.name = `tool:${p.kind}`;
      node.userData = { ...TOOL_META[p.kind], kind: p.kind };
      this.tools[id] = node;
    }
    // The tote moves first: anything in it uses the tote's transform from this same sample.
    this.order = Object.keys(this.tools).sort((a, b) => Number(b === 'tote') - Number(a === 'tote'));
    this.handling = buildHandling(tl, this.tools, TOTE_POSES);
    this.changes = this.findChanges();
    this.samples = {};
  }

  /**
   * When a hand takes something from a pouch or puts it back, its grip changes over a few tenths of
   * a second. (On and off a shelf, handling.js leads the hand along the actual handle.)
   */
  findChanges() {
    const all = [], HALF = 0.24;
    for (const [id, { keys }] of Object.entries(this.tl.props)) {
      const { handle } = this.tools[id].userData;
      if (!handle) continue;
      keys.forEach((k, i) => {
        if (k.mode !== 'hand') return;
        const prev = keys[i - 1], next = keys[i + 1], stowed = (q) => q && (q.mode === 'pouch' || q.mode === 'hidden');
        if (stowed(prev)) all.push({ actor: k.actor, side: k.hand, t: k.t, a: null, b: handle });
        if (stowed(next)) all.push({ actor: k.actor, side: k.hand, t: next.t, a: handle, b: null });
      });
    }
    all.sort((p, q) => p.t - q.t);
    // One tool away and the next one out in the same reach is a single change.
    const out = [];
    for (const e of all) {
      const last = out.findLast((o) => o.actor === e.actor && o.side === e.side);
      if (last && !last.b && !e.a && e.t - last.t < 2 * HALF) { last.b = e.b; last.t = (last.t + e.t) / 2; } else out.push({ ...e });
    }
    return out.map((e) => ({ ...e, t0: e.t - HALF, t1: e.t + HALF }));
  }

  /** The grip change each of someone's hands is in the middle of at t, if any. */
  changing(id, t) {
    let out = null;
    for (const e of this.changes) if (e.actor === id && t > e.t0 && t < e.t1) (out ??= {})[e.side] = { a: e.a, b: e.b, w: THREE.MathUtils.smootherstep(t, e.t0, e.t1) };
    return out;
  }

  /** How much each hand has turned to hang the tote from its bar: it gets ready before the lift. */
  bails(id, t) {
    const out = {}, { smoothstep } = THREE.MathUtils;
    const keys = this.tl.props.tote?.keys || [];
    keys.forEach((k, i) => {
      if (k.mode !== 'hand' || k.actor !== id) return;
      const end = keys[i + 1]?.t ?? Infinity;
      out[k.hand] = Math.max(out[k.hand] || 0, smoothstep(t, k.t - 0.4, k.t + 0.05) * (1 - smoothstep(t, end - 0.05, end + 0.4)));
    });
    return out;
  }

  setTime(t) {
    const held = {}, props = {}, tray = {}, contact = {};
    for (const id of this.order) {
      const st = propState(this.tl, id, t);
      props[id] = st;
      const { handle } = this.tools[id].userData;
      if (st?.mode === 'hand' && handle) (held[st.actor] ??= {})[st.hand] = handle;
      // A flashlight points at the work from a distance; every other hand tool has to touch it.
      if (st?.mode === 'hand' && handle && this.tools[id].userData.kind !== 'flashlight') (contact[st.actor] ??= {})[st.hand] = true;
      if (st?.mode === 'hand' && this.tools[id].userData.kind === 'tablet') tray[st.actor] = st.hand;
    }
    for (const id of this.actors) {
      const s = samplePose(this.tl, id, t);
      const root = { x: s.x, z: s.z };
      s.contact = contact[id];
      this.handling(s, id, t);
      this.easeBody(s, id, t, root);
      this.easeLook(s, id, t);
      this.samples[id] = s;
      this.humans[id].update(s, held[id], t, tray[id], this.holds(id, t), this.bails(id, t), this.changing(id, t));
    }
    this.placeTools(t, props);
    this.props = props;
    return this.samples;
  }

  /**
   * A body has weight. The trunk gathers speed and slows down over about half a second, and the fingers
   * open and close over a few frames, even where a script changes from one instant to the next.
   */
  easeBody(s, id, t, root) {
    const W = [1, 0.88, 0.58, 0.24], grip = { L: 0, R: 0 }, mean = Object.fromEntries(TRUNK.map((k) => [k, 0]));
    let sum = 0, dx = 0, dz = 0;
    for (let i = -3; i <= 3; i++) {
      const at = t + i * 0.08, q = i ? samplePose(this.tl, id, at) : s, w = W[Math.abs(i)];
      const x = i ? q.x : root.x, z = i ? q.z : root.z;
      if (i) this.handling(q, id, at);
      for (const side of ['L', 'R']) grip[side] += (q.grip?.[side] || 0) * w;
      for (const k of TRUNK) mean[k] += (q[k] || 0) * w;
      dx += (q.x - x) * w; dz += (q.z - z) * w; sum += w;
    }
    s.fingers = { L: grip.L / sum, R: grip.R / sum };
    // Steps drive the trunk of someone who walks.
    let near = Infinity;
    for (const seg of this.tl.actors[id].segs) if (seg.kind === 'walk') near = Math.min(near, Math.max(seg.t0 - t, t - seg.t1, 0));
    const still = THREE.MathUtils.smoothstep(near, 0, 0.5);
    for (const k of TRUNK) s[k] = lerp(s[k] || 0, mean[k] / sum, still);
    s.x = lerp(s.x, root.x + dx / sum, still); s.z = lerp(s.z, root.z + dz / sum, still);
  }

  /** Attention moves from one thing to the next over about half a second; it does not teleport. */
  easeLook(s, id, t) {
    const dir = new THREE.Vector3(), d = new THREE.Vector3();
    let dist = 0, sum = 0;
    for (let i = -3; i <= 3; i++) {
      const q = i ? samplePose(this.tl, id, t + i * 0.1) : s, w = [1, 0.9, 0.62, 0.3][Math.abs(i)];
      if (!q.look) continue;
      const lean = q.lean || 0;
      d.set(q.look.x - q.x - Math.sin(q.yaw) * (0.12 + 0.6 * Math.sin(lean)), q.look.y - q.y - 1.62 + (q.crouch || 0) * 0.5 + 0.3 * lean, q.look.z - q.z - Math.cos(q.yaw) * (0.12 + 0.6 * Math.sin(lean)));
      const l = d.length();
      dist += l * w; dir.addScaledVector(d, w / Math.max(l, 0.3)); sum += w;
    }
    if (!sum) return;
    dir.normalize();
    s.gaze = { x: dir.x, y: dir.y, z: dir.z, dist: Math.max(0.35, dist / sum) };
  }

  /** How closed each hand is on a tool: fingers wrap over a quarter second around each pick-up. */
  holds(id, t) {
    const out = { L: 0, R: 0, torch: { L: 0, R: 0 } }, w = [0.08, 0.17, 0.25, 0.25, 0.17, 0.08];
    for (const tool of this.order) {
      const { handle } = this.tools[tool].userData;
      if (!handle) continue;
      w.forEach((k, i) => {
        const st = propState(this.tl, tool, t + (i - 2.5) * 0.055);
        if (st?.mode !== 'hand' || st.actor !== id) return;
        out[st.hand] = Math.min(1, out[st.hand] + k);
        if (handle.torch) { out.torch[st.hand] = Math.min(1, out.torch[st.hand] + k); out.torch.grip = handle.torch; }
      });
    }
    return out;
  }

  /** 0 at the moment something is picked up or put down, 1 once it has been in the hand for a fifth of a second. */
  settled(id, t) {
    const { keys } = this.tl.props[id];
    let near = Infinity;
    for (let i = 1; i < keys.length; i++) if (keys[i].mode !== keys[i - 1].mode) near = Math.min(near, Math.abs(t - keys[i].t));
    return THREE.MathUtils.smoothstep(near, 0, 0.2);
  }

  placeTools(t, props) {
    for (const id of this.order) {
      const node = this.tools[id], st = props[id];
      node.visible = !!st && st.mode !== 'pouch' && st.mode !== 'hidden';
      if (!node.visible) continue;
      if (st.mode === 'at') placeTool(node, id, st);
      else if (st.mode === 'hand') {
        const human = this.humans[st.actor], hand = human.hands[st.hand], s = this.samples[st.actor];
        if (id === 'tote') {
          node.position.copy(hand.pos).y -= 0.01;
          node.rotation.set(0, s.toteYaw ?? s.yaw + Math.PI / 2, 0);
        } else if (node.userData.kind === 'tablet') {
          // The screen (+Y) faces the holder's eyes; the head of the page is at -Z, away from them.
          const { x, n, z, center } = human.tablet;
          node.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.clone().negate(), n, z.clone().negate()));
          node.position.copy(center);
        } else {
          node.position.copy(hand.pos);
          node.quaternion.copy(hand.quat);
          // The fist closes a few millimetres off the scripted point: ease that in, so the thing does not hop as it leaves the shelf.
          if (!node.userData.handle) node.position.lerp(s.hands[st.hand], 1 - this.settled(id, t));
        }
      } else if (st.mode === 'in') {
        const box = this.tools[st.container];
        const [x, y, z, rx = 0, ry = 0, rz = 0] = TOTE_POSES[this.tl.props[id].kind] || [0, -0.12, 0];
        node.position.set(x, y, z).applyQuaternion(box.quaternion).add(box.position);
        node.rotation.set(rx, ry, rz, 'YXZ');
        node.quaternion.premultiply(box.quaternion);
      } else {
        const fr = panelFrame(this.tl, t);
        const v = (p) => new THREE.Vector3(p.x, p.y, p.z);
        node.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(v(fr.right), v(fr.up), v(fr.n)));
        node.position.set(fr.o.x, fr.o.y, fr.o.z);
      }
      node.updateMatrixWorld();
    }
  }
}
