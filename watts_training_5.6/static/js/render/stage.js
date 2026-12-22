/**
 * The stage manager: everyone's skeleton and every tool's place at time t, without drawing
 * anything. The live view, the film renderer and the cloth simulation all ask it the same question.
 */
import * as THREE from '../../vendor/three.min.js';
import { Human } from './human.js';
import { buildHandling, placeTool } from './handling.js';
import { TOOL_META, TOTE_POSES } from './toolmeta.js';
import { samplePose, propState, panelFrame } from '../core/poses.js';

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
    this.samples = {};
  }

  setTime(t) {
    const held = {}, props = {}, tray = {}, bail = {};
    for (const id of this.order) {
      const st = propState(this.tl, id, t);
      props[id] = st;
      const { handle } = this.tools[id].userData;
      if (st?.mode === 'hand' && handle) (held[st.actor] ??= {})[st.hand] = handle;
      if (st?.mode === 'hand' && this.tools[id].userData.kind === 'tablet') tray[st.actor] = st.hand;
      if (st?.mode === 'hand' && id === 'tote') bail[st.actor] = st.hand;
    }
    for (const id of this.actors) {
      const s = samplePose(this.tl, id, t);
      this.handling(s, id, t);
      this.easeLook(s, id, t);
      this.samples[id] = s;
      this.humans[id].update(s, held[id], t, tray[id], this.holds(id, t), bail[id]);
    }
    this.placeTools(t, props);
    this.props = props;
    return this.samples;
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
    const out = { L: 0, R: 0 }, w = [0.08, 0.17, 0.25, 0.25, 0.17, 0.08];
    for (const tool of this.order) {
      if (!this.tools[tool].userData.handle) continue;
      w.forEach((k, i) => {
        const st = propState(this.tl, tool, t + (i - 2.5) * 0.055);
        if (st?.mode === 'hand' && st.actor === id) out[st.hand] = Math.min(1, out[st.hand] + k);
      });
    }
    return out;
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
          // Screen (+Y) faces the holder's eyes; the long edge points up.
          const n = human.trayN?.clone() || human.headPos.clone().sub(hand.pos).normalize();
          const z = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
          const x = new THREE.Vector3().crossVectors(n, z);
          node.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, n, z));
          node.position.copy(hand.pos).addScaledVector(n, 0.021).addScaledVector(z, 0.03);
        } else {
          node.position.copy(hand.pos);
          node.quaternion.copy(hand.quat);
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
