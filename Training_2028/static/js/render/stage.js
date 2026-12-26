/**
 * The stage manager: everyone's skeleton and every tool's place at time t, without drawing
 * anything. The live view, the film renderer and the cloth simulation all ask it the same question.
 */
import * as THREE from '../../vendor/three.min.js';
import { heldFast, Human } from './human.js';
import { buildHandling, overEdge, placeTool } from './handling.js';
import { HOLDS, RIM, ROOM, TOOL_META, ridesAt } from './toolmeta.js';
import { clearLedges, hanging, samplePose, propState, panelFrame } from '../core/poses.js';
import { FUSELAGE } from '../core/layout.js';
import { bell } from '../core/vec.js';

const { lerp } = THREE.MathUtils, UP = new THREE.Vector3(0, 1, 0);
/** What the trunk does in a pose sample. */
const TRUNK = ['x', 'z', 'lean', 'crouch', 'side', 'twist', 'bob', 'hipRoll', 'hipYaw'];

/** Where the body makes way for its own legs and arms, that is worked out for a grid of moments, and eased between them. */
const TICK = 1 / 48;
/** A leg is at full stretch for a moment only, as its toes leave the step below: a finer grid for that. */
const FINE = TICK / 2;
/** How hard the hips go down and come up for that, in m/s², and how wide the corners are rounded, in seconds. */
const HEAVE = 13, ROUND = 0.06;
/** How many grid moments ahead and back the legs' needs are looked up: a fall of 16 cm. */
const REACH = Math.ceil((Math.sqrt(0.32 / HEAVE) + ROUND / 2) / FINE);
/** What was worked out for a grid moment is kept for a while: the moments around it ask again. */
const kept = (map, n, find) => {
  if (!map.has(n)) {
    const found = find(n);
    if (map.size > 1000) map.clear();
    map.set(n, found);
  }
  return map.get(n);
};

const HULL = { a: new THREE.Vector3(FUSELAGE.xNose + 4, FUSELAGE.yc, 0), d: new THREE.Vector3(50, 0, 0), r: FUSELAGE.r, r2: FUSELAGE.r };
const PUPPET = Object.assign(new THREE.Object3D(), { userData: TOOL_META.tote });

export class Stage {
  /** rigs: { red, orange, qa } bind-pose skeletons. */
  constructor(tl, rigs) {
    this.tl = tl;
    this.actors = Object.keys(tl.actors);
    this.humans = Object.fromEntries(this.actors.map((id) => [id, new Human(rigs[id] || rigs.red)]));
    // The same people again, to try a moment other than the one on show, and what was found out that way.
    this.trials = Object.fromEntries(this.actors.map((id) => [id, { human: new Human(rigs[id] || rigs.red), script: new Map(), sinks: new Map(), ledges: new Map(), ways: new Map() }]));
    this.tools = {};
    for (const [id, p] of Object.entries(tl.props)) {
      const node = new THREE.Object3D();
      node.name = `tool:${p.kind}`;
      node.userData = { ...TOOL_META[p.kind], kind: p.kind };
      this.tools[id] = node;
    }
    // The tote moves first: anything in it uses the tote's transform from this same sample.
    this.order = Object.keys(this.tools).sort((a, b) => Number(b === 'tote') - Number(a === 'tote'));
    this.handling = buildHandling(tl, this.tools);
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
        // On its way from the pouch to a shelf or a tote, handling.js has the hand on the handle from the start.
        if (stowed(prev) && next?.mode !== 'at' && next?.mode !== 'in') all.push({ actor: k.actor, side: k.hand, t: k.t, a: null, b: handle });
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
      out[k.hand] = Math.max(out[k.hand] || 0, smoothstep(t, k.t - 0.45, k.t) * (1 - smoothstep(t, end, end + 0.45)));
    });
    return out;
  }

  setTime(t) {
    const props = Object.fromEntries(this.order.map((id) => [id, propState(this.tl, id, t)]));
    for (const id of this.actors) {
      const s = this.body(id, t);
      this.easeLook(s, id, t);
      s.ways = this.ways(id, t);
      for (const side of ['L', 'R']) {
        const lift = s.ways[side].up * s.away[side], given = s.release?.[side];
        s.hands[side] = { ...s.hands[side], y: s.hands[side].y + lift };
        if (given) given.center.y += lift; // the same for the handle an empty hand comes to or leaves
      }
      this.samples[id] = s;
      this.pose(this.humans[id], id, s, t);
    }
    this.placeTools(t, props);
    this.props = props;
    return this.samples;
  }

  /** What elbows go round: the fuselage, and the rim of the tote where it stands, so that a forearm reaches in over it. */
  solid(s, t) {
    const st = propState(this.tl, 'tote', t), out = s.z < FUSELAGE.r + 1.2 ? [HULL] : [];
    if (st?.mode !== 'at' || Math.hypot(st.pos.x - s.x, st.pos.z - s.z) > 1.6) return out;
    placeTool(PUPPET, 'tote', st);
    const { x, y, z, r } = RIM, at = [[-x, -z], [x, -z], [x, z], [-x, z]].map(([a, b]) => new THREE.Vector3(a, y, b).applyQuaternion(PUPPET.quaternion).add(PUPPET.position));
    return [...out, ...at.map((a, i) => ({ a, d: at[(i + 1) % 4].clone().sub(a), r, r2: r }))];
  }

  /** What someone has in each hand at t: the handle, whether it has to touch the work, how a box is held, and which hand has a tablet. */
  inHand(id, t) {
    const out = { held: undefined, contact: undefined, tray: undefined, boxes: undefined, room: undefined };
    for (const tool of this.order) {
      const st = propState(this.tl, tool, t), { handle, kind, hold } = this.tools[tool].userData;
      if (st?.mode !== 'hand' || st.actor !== id) continue;
      if (ROOM[kind]) (out.room ??= {})[st.hand] = ROOM[kind];
      if (handle) (out.held ??= {})[st.hand] = handle;
      // A flashlight points at the work from a distance; every other hand tool has to touch it.
      if (handle && kind !== 'flashlight') (out.contact ??= {})[st.hand] = true;
      if (kind === 'tablet') out.tray = st.hand;
      if (HOLDS[hold]) (out.boxes ??= {})[st.hand] = hold;
    }
    return out;
  }

  /** What someone's body is asked to do at t: by the script, by the things they take and put down, and by its own weight. */
  plan(id, t) {
    const s = this.script(id, t);
    this.easeHands(s, id, t);
    this.easeBody(s, id, t);
    return s;
  }

  /** What the script asks for, taking and putting down included; as if the legs were long enough for any stride. */
  script(id, t) {
    const s = samplePose(this.tl, id, t);
    s.inHand = this.inHand(id, t);
    s.contact = s.inHand.contact;
    s.room = s.inHand.room;
    s.solid = this.solid(s, t);
    s.toteYaw = s.yaw + Math.PI / 2; // at the side: the long way of the tote is the way he goes, its bar across
    this.handling(s, id, t);
    this.clear(s);
    // Steps drive the trunk of someone who walks.
    let near = Infinity;
    for (const seg of this.tl.actors[id].segs) if (seg.kind === 'walk') near = Math.min(near, Math.max(seg.t0 - t, t - seg.t1, 0));
    s.still = THREE.MathUtils.smoothstep(near, 0, 0.5);
    this.sink(s, 0);
    return s;
  }

  /** Lower the hips by so much, and with them the hands that hang from the shoulders or carry something on a walk. */
  sink(s, by) {
    const down = by - (s.sink || 0);
    for (const side of ['L', 'R']) s.hands[side] = { ...s.hands[side], y: s.hands[side].y - down * this.along(s, side) };
    s.sink = by;
  }

  /** How far a hand goes along with the body, 0..1, rather than being somewhere in the world. */
  along(s, side) { return Math.max(1 - s.still, hanging(s, side).w * (1 - (s.engaged?.[side] || 0))) * (1 - heldFast(s, side)); }

  /** How much a hand has to do where it is, 0..1. */
  busy(s, side) {
    const { held, tray, boxes } = s.inHand;
    return Math.max(...[s.engaged, s.brace, s.knee, s.rail].map((w) => w?.[side] || 0), s.pose?.[side]?.w || 0, s.typing?.w || 0, held?.[side] || boxes?.[side] || tray === side ? 1 : 0);
  }

  /** Hands with no business there keep clear of benches and shelves. */
  clear(s) { clearLedges(s, (side) => this.busy(s, side)); }

  /** How much higher each hand has to be for what it holds, as it holds it, to pass over the edge of the bench or the tote's shelf. */
  edges(human, s, id, t) {
    const out = { L: 0, R: 0 };
    for (const tool of this.order) {
      const st = propState(this.tl, tool, t);
      if (st?.mode !== 'hand' || st.actor !== id) continue;
      const { pos, quat } = human.hands[st.hand];
      out[st.hand] = overEdge(this.tools[tool].userData.kind, pos, tool === 'tote' ? new THREE.Quaternion().setFromAxisAngle(UP, s.toteYaw) : quat);
    }
    return out;
  }

  /** The script at a grid moment. */
  scripted(id, n) { return kept(this.trials[id].script, n, () => this.script(id, n * TICK)); }

  /** The same as the legs allow it, with free hands clear of benches and shelves: a hand sets off round an edge before it gets there. */
  body(id, t) {
    const s = this.lowered(id, t), { ledges } = this.trials[id], around = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
    const off = (n) => kept(ledges, n, () => {
      const q = this.lowered(id, n * TICK), at = { ...q.hands };
      this.clear(q);
      return { L: new THREE.Vector3().copy(q.hands.L).sub(at.L), R: new THREE.Vector3().copy(q.hands.R).sub(at.R) };
    });
    for (const side of ['L', 'R']) {
      const by = new THREE.Vector3();
      for (const [n, w] of bell(t, 0.27, TICK)) by.addScaledVector(around.map((k) => off(n + k)[side]).reduce((a, b) => (b.lengthSq() > a.lengthSq() ? b : a)), w);
      s.hands[side] = by.multiplyScalar(1 - this.busy(s, side)).add(s.hands[side]);
    }
    return s;
  }

  /** The script with the hips as low as the legs need them: on the way down before a leg runs out of length, and in no hurry up again. */
  lowered(id, t) {
    const s = this.plan(id, t), { human, sinks } = this.trials[id];
    const sink = (n) => kept(sinks, n, () => human.shortfall(this.plan(id, n * FINE)));
    // The least that is never less than the legs need, with nothing steeper in it than a body falls or rises on a stride.
    let by = 0;
    for (const [n, w] of bell(t, ROUND, FINE)) {
      let most = 0;
      for (let i = -REACH; i <= REACH; i++) most = Math.max(most, sink(n + i) - (HEAVE / 2) * Math.max(0, Math.abs(i * FINE) - ROUND / 2) ** 2);
      by += w * most;
    }
    this.sink(s, by);
    return s;
  }

  /** How the arms go round the body at t, eased between the moments around it: too many ways out lie close together to pick one anew each time. */
  ways(id, t) {
    const { human, ways } = this.trials[id], out = {}, pick = (list, size) => list.reduce((a, b) => (size(b) > size(a) ? b : a));
    const way = (n) => kept(ways, n, () => {
      const at = n * TICK, s = this.body(id, at);
      this.pose(human, id, s, at);
      return { L: human.ways.L, R: human.ways.R, up: this.edges(human, s, id, at) };
    });
    for (const side of ['L', 'R']) {
      const now = { hand: new THREE.Vector3(), turn: 0, loose: 0, lift: 0, up: 0 };
      for (const [n, w] of bell(t, 0.14, TICK)) for (const k of ['loose', 'lift']) now[k] += w * way(n)[side][k];
      for (const [n, w] of bell(t, 0.1, TICK)) {
        now.hand.addScaledVector(pick([-2, -1, 0, 1, 2].map((i) => way(n + i)[side].hand), (v) => v.length()), w);
      }
      // An elbow has further to go.
      for (const [n, w] of bell(t, 0.17, TICK)) now.turn += w * pick([-3, -2, -1, 0, 1, 2, 3].map((i) => way(n + i)[side].turn), Math.abs);
      // Up in good time before an edge, and down only behind it.
      for (const [n, w] of bell(t, 0.27, TICK)) now.up += w * Math.max(...[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((i) => way(n + i).up[side]));
      out[side] = now;
    }
    return out;
  }

  pose(human, id, s, t) {
    human.update(s, s.inHand.held, t, s.inHand.tray, this.holds(id, t), this.bails(id, t), this.changing(id, t), TOOL_META.tote);
  }

  /**
   * A body has weight. The trunk gathers speed and slows down over about half a second, and the fingers
   * open and close over a few frames, even where a script changes from one instant to the next.
   */
  easeBody(s, id, t) {
    const mean = Object.fromEntries(TRUNK.map((k) => [k, 0]));
    s.fingers = { L: 0, R: 0 };
    for (const [n, w] of bell(t, 0.35, TICK)) {
      const q = this.scripted(id, n);
      for (const side of ['L', 'R']) s.fingers[side] += (q.grip?.[side] || 0) * w;
      for (const k of TRUNK) mean[k] += (q[k] || 0) * w;
    }
    const { x, z, still } = s, loose = { L: this.along(s, 'L'), R: this.along(s, 'R') };
    for (const k of TRUNK) s[k] = lerp(s[k] || 0, mean[k], still);
    // Arms that just hang go along with the body.
    for (const side of ['L', 'R']) s.hands[side] = { ...s.hands[side], x: s.hands[side].x + (s.x - x) * loose[side], z: s.hands[side].z + (s.z - z) * loose[side] };
  }

  /** A hand on its way has weight as well: seen from the body, its path has no corners. One that has to be somewhere exactly, is there. */
  easeHands(s, id, t) {
    const mean = { L: new THREE.Vector3(), R: new THREE.Vector3() }, turn = (v, yaw) => v.applyAxisAngle(UP, yaw);
    for (const [n, w] of bell(t, 0.12, TICK)) {
      const q = this.scripted(id, n);
      for (const side of ['L', 'R']) mean[side].addScaledVector(turn(new THREE.Vector3(q.hands[side].x - q.x, q.hands[side].y - q.y, q.hands[side].z - q.z), -q.yaw), w);
    }
    for (const side of ['L', 'R']) {
      const free = (1 - heldFast(s, side)) * (1 - (s.typing?.w || 0));
      s.hands[side] = new THREE.Vector3().copy(s.hands[side]).lerp(turn(mean[side], s.yaw).add(s), free);
    }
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

  /** What each hand is closed on, and how far: fingers wrap over a quarter second around each pick-up. */
  holds(id, t) {
    const out = { L: [], R: [] }, w = [0.08, 0.17, 0.25, 0.25, 0.17, 0.08];
    for (const tool of this.order) {
      const { handle, bar, hold } = this.tools[tool].userData, grip = handle?.grip || bar || HOLDS[hold]?.grip;
      if (!grip) continue;
      const share = { L: 0, R: 0 };
      w.forEach((k, i) => {
        const st = propState(this.tl, tool, t + (i - 2.5) * 0.055);
        if (st?.mode === 'hand' && st.actor === id) share[st.hand] += k;
      });
      for (const side of ['L', 'R']) if (share[side]) out[side].push([grip, share[side]]);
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
          node.position.copy(hand.pos);
          node.rotation.set(0, s.toteYaw, 0);
        } else if (node.userData.kind === 'tablet') {
          // The screen (+Y) faces the holder's eyes; the head of the page is at -Z, away from them.
          const { x, n, z, center } = human.tablet;
          node.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.clone().negate(), n, z.clone().negate()));
          node.position.copy(center);
        } else {
          node.position.copy(hand.pos);
          node.quaternion.copy(hand.quat);
          // The hand may be a few millimetres off the scripted point: ease that in, so the thing does not hop as it leaves the shelf.
          if (!node.userData.handle) node.position.lerp(s.hands[st.hand], 1 - this.settled(id, t));
        }
      } else if (st.mode === 'in') {
        const box = this.tools[st.container];
        const [x, y, z, rx = 0, ry = 0, rz = 0] = ridesAt(this.tl.props[id].kind, st);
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
