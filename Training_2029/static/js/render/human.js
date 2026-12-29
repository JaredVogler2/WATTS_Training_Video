/**
 * One worker's body mechanics. A pose sample (core/poses.js) gives the targets the study needs:
 * where the hips, boots, hands, tools and eyes must be at time t. This solver turns them into a
 * full skeleton: a spine that curves instead of hinging, collarbones that follow a reach, elbows
 * and knees on their anatomical hinges, forearms that roll with the wrist, and fingers that close
 * on the actual tool.
 *
 * Every bone's result is one matrix that takes bind-pose world space to posed world space. The web
 * skin, the drape simulation and the film all read those same matrices. Nothing is stateful, so a
 * seek lands on exactly the frame that playback shows.
 */
import * as THREE from '../../vendor/three.min.js';
import { FUSELAGE as HULL } from '../core/layout.js';
import { hanging, skeleton, BODY } from '../core/poses.js';
import { LAID, PALM, handPoses, hinged, mix, seat, squeeze, together, torchIn } from './hand.js';
import { FIST, RAIL, TOOL_META } from './toolmeta.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
const Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);
const V = (p) => new V3(p.x, p.y, p.z);
const SIDES = ['L', 'R'];
const basisQ = (x, y, z) => new Q4().setFromRotationMatrix(new M4().makeBasis(x, y, z));
const between = (a, b) => new Q4().setFromUnitVectors(a, b);

/** Rotation that carries the pair (axis, hinge) to (axis2, hinge2). Both pairs are orthogonalized. */
function frameQ(axis, hinge) {
  const x = axis.clone().normalize();
  const z = new V3().crossVectors(x, hinge).normalize();
  const y = new V3().crossVectors(z, x);
  return basisQ(x, y, z);
}

/**
 * Turn a palm frame (along the fingers, out of the palm) part of the way toward another one. Via:
 * a frame [along, normal] to bend the path through, where the two ends are nearly opposite and the
 * shortest turn could flip from one side to the other.
 */
/** The palm turns once the arm is on its way up: from a hanging hand to raised fingers both ways round are equally long. */
const lifted = (w) => smoothstep(w, 0.12, 1);
function turnPalm(along, normal, along2, normal2, w, via = null) {
  const fr = (a, n) => { const x = new V3().crossVectors(a, n).normalize(); return basisQ(x, a, new V3().crossVectors(x, a)); };
  const q = fr(along.clone().normalize(), normal), q2 = fr(along2.clone().normalize(), normal2);
  if (via) { const m = fr(...via); q.slerp(m, w).slerp(m.slerp(q2, w), w); } else q.slerp(q2, w);
  along.set(0, 1, 0).applyQuaternion(q); normal.set(0, 0, 1).applyQuaternion(q);
}

/** Holding a tablet by its edge: half its width, how far below its middle, palm below glass, wrist to edge, how the hand turns in, finger bends. */
const TABLET = { half: 0.097, near: -0.025, under: 0.026, web: 0.062, turn: 0.75, top: 0.0147 };
/** Pointing at a tablet: from the middle of the palm to the fingertip (across, along, out of the palm), how steeply the hand comes down, how far it turns up the page and across it. */
const POINT = { tip: [0.0308, 0.0737, 0.0477], tilt: 0.35, turn: 0.5, slant: 0.55, glass: 0.0065 };
/** A hand on its own knee: how far short of the joint, and how high the middle of the palm lies over the skin of the thigh. */
const KNEE = { back: 0.085, over: 0.022 };
/** Arms around the body: the points that must stay outside, as [part, how far along it, half thickness with the sleeve], and how softly shapes blend and push. */
const ARM = [['upper', 0.62, 0.022], ['upper', 0.84, 0.034], ['fore', 0, 0.042], ['fore', 0.25, 0.046], ['fore', 0.5, 0.043], ['fore', 0.75, 0.036], ['fore', 1, 0.031]], HAND = [['palm', 0.02], ['fingers', 0.013], ['thumb', 0.011]];
const MELT = 0.01, SOFT = 0.012, DELTA = new V3(), SUM = new V3();
const LEG_EASE = 0.003, TALL = 0.018, TOES = 0.8; // metres short of a straight leg; how far the hips rise to stand tall on it; how much of a heel lift the toes give back

/** Analytic two-bone IK. Returns the middle joint and the reach-clamped end point. */
export function solveIK(a, target, l1, l2, poleDir, soft = 0.03) {
  const dir = target.clone().sub(a);
  let d = dir.length();
  if (d > 1e-6) dir.multiplyScalar(1 / d); else dir.set(0, -1, 0);
  // Ease into full extension: a limb never snaps straight.
  const max = l1 + l2;
  if (d > max - soft) d = max - soft + soft * (1 - Math.exp(-(d - max + soft) / soft)) * 0.93;
  d = Math.max(d, Math.abs(l1 - l2) + 0.02);
  const end = a.clone().addScaledVector(dir, d);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const pole = poleDir.clone().addScaledVector(dir, -poleDir.dot(dir));
  if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0).addScaledVector(dir, dir.y);
  pole.normalize();
  const mid = a.clone().addScaledVector(dir, x).addScaledVector(pole, h);
  return { mid, end, dir, pole };
}

/**
 * Solve to the wrist instead of treating the bit axis as the hand joint. In transit the sample
 * gives the grip center. At work the tool must aim at the scripted fastener, so move the hand onto
 * the handle without moving the tool tip. Limit wrist flexion by rolling the palm toward the
 * forearm and solving the elbow again.
 */
/** How firmly a hand has to be exactly where the script has it, 0..1: a tool on its hole, a palm on the panel, fingers at a shelf. */
export function heldFast(s, side) {
  return Math.max(s.tool?.[side] && s.contact?.[side] ? s.aimWeight?.[side] ?? 1 : 0, s.brace?.[side] || 0, s.anchor?.[side] || 0);
}

/** What a wrist gives before the hand turns on the handle, how far it then turns round the handle (a round one more easily) and how far it tips over along it. */
const WRIST = 0.55, ROUND = { pistol: 0.6, round: 1.5 }, TIP = 0.3;
const upTo = (x, most) => most * Math.tanh(x / most);

/** Which way the palm points on a handle: where the working axis has it, turned as far toward the forearm as a closed fist can. The handle stays across the palm. */
function onHandle(along, preferred, inward, fore, grip) {
  const y = new V3().crossVectors(preferred, inward).normalize(), x = new V3().crossVectors(y, preferred), angle = preferred.angleTo(fore);
  along.copy(preferred);
  if (angle <= WRIST) return;
  const to = preferred.clone().applyQuaternion(between(preferred, fore).rotateTowards(new Q4(), WRIST));
  const ahead = to.dot(preferred), aside = Math.atan2(to.dot(x), Math.hypot(ahead, 1e-3) * Math.sign(ahead || 1)), over = Math.asin(clamp(to.dot(y), -1, 1));
  const turn = upTo(aside * smoothstep(ahead / Math.hypot(ahead, to.dot(x), 1e-3), -1, -0.3), grip.side === grip.front || Math.abs(grip.back - grip.front) < 1e-4 ? ROUND.round : ROUND.pistol), tip = upTo(over, TIP);
  along.multiplyScalar(Math.cos(turn)).addScaledVector(x, Math.sin(turn)).multiplyScalar(Math.cos(tip)).addScaledVector(y, Math.sin(tip)).normalize();
}

export function solveGrip(arm, shoulder, target, pole, forward, aim, handle, side, aimWeight = 1, orientation = null) {
  if (handle.grip.slant && !orientation) return solveTorch(arm, shoulder, target, pole, forward, aim, handle, side, aimWeight);
  const smooth = smoothstep;
  const reach = target.clone().sub(shoulder);
  const carry = smooth(-reach.y, 0.4, 0.55) * (1 - smooth(reach.dot(forward), 0.055, 0.205));
  const axis = forward.clone().setY(-1.6 * carry).normalize(), place = seat(arm, handle.grip);
  if (aim) axis.lerp(aim, aimWeight).normalize();
  const x = new V3().crossVectors(Y, axis);
  if (x.lengthSq() < 1e-5) x.crossVectors(Y, forward);
  x.normalize();
  if (orientation) {
    axis.set(0, 0, 1).applyQuaternion(orientation);
    x.set(1, 0, 0).applyQuaternion(orientation);
  }
  const y = new V3().crossVectors(axis, x);
  const rotation = basisQ(x, y, axis);
  const offset = handle.clone().applyQuaternion(rotation);
  const center = target.clone();
  if (aim) center.addScaledVector(offset, aimWeight);
  const inward = x.clone().multiplyScalar(side === 'R' ? 1 : -1);
  const preferred = axis.clone().addScaledVector(inward, 0.16).addScaledVector(y, -0.14).normalize();
  const along = preferred.clone(), normal = new V3(), across = new V3(), wrist = new V3(), fore = new V3();
  let ik;
  for (let i = 0; i < 4; i++) {
    across.crossVectors(preferred, inward).normalize().applyQuaternion(between(preferred, along));
    normal.crossVectors(across, along);
    // The grip axis runs through the closed fist, in front of the knuckles' center.
    wrist.copy(center).addScaledVector(along, -place.along).addScaledVector(normal, -place.normal);
    ik = solveIK(shoulder, wrist, arm.l1, arm.l2, pole);
    if (i === 3) break;
    onHandle(along, preferred, inward, fore.subVectors(ik.end, ik.mid).normalize(), handle.grip);
  }
  center.add(ik.end).sub(wrist); // a clamped reach moves prop and glove together
  return { ...ik, across, along, normal, center, origin: center.clone().sub(offset), rotation, axis, handle, preferred };
}

/**
 * A torch lies slantwise across the palm, from the heel of the hand to the index finger, with the
 * hand under it. The hand may turn round the barrel, and does so until the wrist is as straight as can be.
 */
function solveTorch(arm, shoulder, target, pole, forward, aim, handle, side, aimWeight) {
  const axis = forward.clone().setY(-0.55).normalize();
  if (aim) axis.lerp(aim, aimWeight).normalize();
  const x = new V3().crossVectors(Y, axis).normalize(), y = new V3().crossVectors(axis, x), rotation = basisQ(x, y, axis);
  const center = target.clone().addScaledVector(handle.clone().applyQuaternion(rotation), aimWeight);
  const { c } = torchIn(arm, handle.grip), slant = handle.grip.slant, out = side === 'R' ? 1 : -1;
  const along = new V3(), across = new V3(), normal = new V3(), wrist = new V3();
  const top = y.clone().addScaledVector(x, 0.35 * out).normalize();
  let ik;
  for (let i = 0; i < 8; i++) {
    along.copy(axis).multiplyScalar(Math.cos(slant)).addScaledVector(top, -Math.sin(slant));
    across.copy(axis).multiplyScalar(Math.sin(slant)).addScaledVector(top, Math.cos(slant)).multiplyScalar(out);
    normal.crossVectors(across, along);
    wrist.copy(center).addScaledVector(along, -c.dot(arm.dir)).addScaledVector(across, -c.dot(arm.across)).addScaledVector(normal, -c.dot(arm.normal));
    ik = solveIK(shoulder, wrist, arm.l1, arm.l2, pole);
    if (i === 7) break;
    // The forearm comes from below the barrel: put the thumb side opposite it.
    const fore = ik.end.clone().sub(ik.mid).normalize();
    fore.addScaledVector(axis, -fore.dot(axis));
    top.addScaledVector(y, 0.3).addScaledVector(x, 0.1 * out).sub(fore).normalize(); // half of the last answer, or an arm folded short swings to and fro
  }
  center.add(ik.end).sub(wrist);
  return { ...ik, across, along, normal, center, origin: center.clone().sub(handle.clone().applyQuaternion(rotation)), rotation, axis, handle };
}

/** Part of the way from one grip to another. What is in the hand turns with it. */
function changeGrip(arm, shoulder, pole, a, b, w, held) {
  const qa = basisQ(a.across, a.along, a.normal), qb = basisQ(b.across, b.along, b.normal);
  const q = qa.clone().slerp(qb, w), wrist = a.end.clone().lerp(b.end, w);
  const ik = solveIK(shoulder, wrist, arm.l1, arm.l2, pole, 1e-6); // both ends are within reach already
  const res = { ...ik, across: new V3(1, 0, 0).applyQuaternion(q), along: new V3(0, 1, 0).applyQuaternion(q), normal: new V3(0, 0, 1).applyQuaternion(q) };
  const own = held && (a.handle === held ? [a, qa] : [b, qb]);
  if (!own) return { ...res, center: ik.end.clone().addScaledVector(res.along, arm.palmLen * 0.84), free: true };
  const [g, qg] = own, turn = q.clone().multiply(qg.invert());
  const carry = (p) => p.clone().sub(g.end).applyQuaternion(turn).add(ik.end);
  return { ...res, center: carry(g.center), origin: carry(g.origin), rotation: turn.clone().multiply(g.rotation), axis: g.axis.clone().applyQuaternion(turn), handle: held };
}

export class Human {
  /** rig: { bones: [name], heads: [[x,y,z]], tails: [[x,y,z]] } in the bind pose, facing +Z. */
  constructor(rig) {
    this.rig = rig;
    this.index = new Map(rig.bones.map((b, i) => [b, i]));
    this.n = rig.bones.length;
    this.pivot = rig.heads.map((p) => new V3(...p));
    this.tail = rig.tails.map((p) => new V3(...p));
    this.rot = rig.bones.map(() => new Q4());
    this.pos = rig.bones.map(() => new V3());
    this.scale = rig.bones.map(() => 1);
    this.matrices = new Float32Array(this.n * 16);
    this.headPos = new V3();
    this.hands = { L: { pos: new V3(), quat: new Q4(), dir: new V3() }, R: { pos: new V3(), quat: new Q4(), dir: new V3() } };
    const p = (b) => this.pivot[this.index.get(b)];
    this.p = p;
    this.arms = SIDES.map((side) => {
      const S = p(`upperarm01.${side}`), E = p(`lowerarm01.${side}`), W = p(`wrist.${side}`);
      const u = E.clone().sub(S), f = W.clone().sub(E);
      const hinge = new V3().crossVectors(u, f).normalize();
      const index = p(`finger2-1.${side}`), little = p(`finger5-1.${side}`), middle = p(`finger3-1.${side}`);
      const palm = index.clone().lerp(little, 0.45).sub(W);
      const dir = palm.clone().normalize();
      // Palm side: the fingers curl toward it. Find it from the thumb.
      const thumb = p(`finger1-2.${side}`).clone().sub(W);
      const acrossT = index.clone().sub(little); // little → index
      const normal = new V3().crossVectors(dir, acrossT).normalize().multiplyScalar(side === 'L' ? 1 : -1);
      if (normal.dot(thumb) < 0 && Math.abs(normal.dot(thumb)) > 0.02) normal.negate();
      const across = new V3().crossVectors(dir, normal).normalize();
      return {
        side, S, E, W, l1: u.length(), l2: f.length(), u: u.normalize(), f: f.normalize(), hinge,
        uq: frameQ(u, hinge).invert(), fq: frameQ(f, hinge).invert(),
        palm, palmLen: palm.length(), handQ: basisQ(across, dir, normal).invert(), normal, dir, across,
        fingers: this.fingerChain(side, normal, dir),
        middle, thumb: this.tail[this.index.get(`finger1-3.${side}`)].clone().sub(W),
      };
    });
    this.body = (rig.body || []).map(([bone, x, y, z, r, x2, y2, z2, r2]) => ({ bone, leg: bone.includes('leg') ? bone.at(-1) : null, high: y > p('spine05').y + 0.04, p: new V3(x, y, z), q: new V3(x2, y2, z2), r, r2, a: new V3(), d: new V3() }));
    for (const arm of this.arms) arm.poses = handPoses(arm, { web: TABLET.web, glass: TABLET.under + TABLET.top });
    this.legs = SIDES.map((side) => {
      const H = p(`upperleg01.${side}`), K = p(`lowerleg01.${side}`), A = p(`foot.${side}`);
      const u = K.clone().sub(H), f = A.clone().sub(K);
      const hinge = new V3(1, 0, 0), J = p(`toe1-1.${side}`);
      // The boot's sole, 25 mm under the bare foot, measured from the ankle: height, and how far heel, ball and tip lie ahead.
      const boot = { sole: A.y + 0.025, heel: -0.066, ball: J.z - A.z, tip: 0.045, joint: J.y - A.y, under: J.y + 0.025 };
      return { side, H, K, A, boot, l1: u.length(), l2: f.length(), u: u.normalize(), f: f.normalize(), uq: frameQ(u, hinge).invert(), fq: frameQ(f, hinge).invert() };
    });
    this.root = p('root');
    this.spine = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01'];
    this.shoulderC = this.arms[0].S.clone().lerp(this.arms[1].S, 0.5);
    this.legScale = (this.legs[0].l1 + this.legs[0].l2) / (BODY.thigh + BODY.shin);
    this.torsoLen = this.shoulderC.y - this.root.y;
    this.eyeMid = p('eye.L').clone().lerp(p('eye.R'), 0.5);
  }

  fingerChain(side, normal, dir) {
    const out = [];
    for (let i = 1; i <= 5; i++) {
      const j = [1, 2, 3].map((k) => this.index.get(`finger${i}-${k}.${side}`));
      const pts = [...j.map((k) => this.pivot[k]), this.tail[j[2]]];
      const axes = [0, 1, 2].map((k) => {
        const d = pts[k + 1].clone().sub(pts[k]).normalize();
        return new V3().crossVectors(d, normal).normalize();
      });
      out.push({ i, j, pts, axes, dir });
    }
    return out;
  }

  /** Put a bone: rotation about its own pivot (bind world → posed world). */
  put(name, pos, q, s = 1) {
    const i = this.index.get(name);
    this.pos[i].copy(pos); this.rot[i].copy(q); this.scale[i] = s;
  }

  /** Posed position of a bind-pose point carried by a bone. */
  carry(name, rest, out = new V3()) {
    const i = this.index.get(name);
    return out.copy(rest).sub(this.pivot[i]).applyQuaternion(this.rot[i]).add(this.pos[i]);
  }

  /** handles: tool handle offsets per hand. tray: the hand that carries a flat tablet, if any.
   * hold: per hand, how far it has closed on what: [[grip, 0..1]]. bail: how much each hand hangs a tote
   * from its bar, and load: what hangs there. change: per hand, { a, b, w } while it goes from one grip (a handle, or null for an empty hand) to another. */
  update(s, handles = {}, t = 0, tray = null, hold = null, bail = null, change = null, load = null) {
    this.tray = tray;
    this.pinched = {}; // what thumb and index finger hold, per hand
    this.bail = bail; this.load = load;
    this.around = s.solid?.length ? [...this.body, ...s.solid] : this.body;
    this.hold = hold || Object.fromEntries(SIDES.map((side) => [side, handles[side] ? [[handles[side].grip, 1]] : []]));
    // Torso frame: Y along the spine, Z toward the torso's facing, X to the actor's left.
    const { k, pelvis, qPelvis } = this.hips(s), spine = V(k.spineDir), fwdT = V(k.fwdT), right = V(k.rightT);
    const zT = fwdT.clone().addScaledVector(spine, -fwdT.dot(spine)).normalize();
    const xT = new V3().crossVectors(spine, zT);
    const qTorso = basisQ(xT, spine, zT);
    this.settle(s, pelvis, qPelvis);
    this.solveSpine(pelvis, qPelvis, qTorso, spine, t);
    const qChest = this.rot[this.index.get('spine01')];
    this.solveLegs(s, k, pelvis, qPelvis);
    for (const b of this.body) { this.carry(b.bone, b.p, b.a); this.carry(b.bone, b.q, b.d).sub(b.a); }
    this.restOnKnees(s, fwdT, right);
    this.ways = {}; this.loose = { L: 0, R: 0 };
    this.solveArms(s, k, handles, qChest, spine, zT, right, t, change);
    this.solveHead(s, k, qChest, zT, t);
    this.writeMatrices();
  }

  /** Where the pelvis is and how it is turned. */
  hips(s) {
    const k = skeleton(s), pelvis = V(k.pelvis), lean = s.lean || 0, crouch = s.crouch || 0;
    pelvis.y = s.y + (pelvis.y - s.y) * this.legScale + TALL;
    // The hips take their share of a lean; the rest is a curve through the back.
    const tilt = clamp(lean * 0.52 + crouch * 0.25, -0.1, 0.55);
    return { k, pelvis, qPelvis: new Q4().setFromEuler(new THREE.Euler(tilt, s.yaw + (s.hipYaw || 0) + (s.twist || 0) * 0.18, -(s.hipRoll || 0) - (s.side || 0) * 0.25, 'YXZ')) };
  }

  /** How much lower than planned the hips have to be for both boots to stay where they are. */
  shortfall(s) {
    const { pelvis, qPelvis } = this.hips(s);
    this.settle(s, pelvis, qPelvis);
    return Math.max(0, this.over + 0.001) / this.legScale;
  }

  /** Where each ankle goes so that the boot rests where the planned one does, and hips low enough for both legs to get there. */
  settle(s, pelvis, qPelvis) {
    this.over = -1;
    this.ankles = this.legs.map((leg) => {
      const foot = s.feet[leg.side], b = leg.boot, p = foot.pitch ?? 0, pivot = foot.pivot ?? 0.204;
      const c = Math.cos(p), n = Math.sin(p), bent = p - clamp(p, 0, 0.75) * TOES;
      // The plan rolls a stiff sole; the drawn one bends at the toes.
      const plan = -BODY.ankle * c - Math.max(-0.069 * n, pivot * n);
      const low = [-b.sole * c - b.heel * n];
      if (pivot < b.ball - 0.02) low.push(-b.sole * c - pivot * n);
      else low.push(-b.sole * c - b.ball * n, b.joint * c - b.ball * n - b.under * Math.cos(bent) - b.tip * Math.sin(bent));
      const ankle = V(foot).addScaledVector(Y, BODY.ankle + plan - Math.min(...low));
      if (p > 0 && pivot > b.ball) ankle.addScaledVector(new V3(Math.sin(foot.yaw ?? s.yaw), 0, Math.cos(foot.yaw ?? s.yaw)), (b.ball - pivot) * (1 - c));
      const hip = leg.H.clone().sub(this.root).applyQuaternion(qPelvis).add(pelvis), reach = leg.l1 + leg.l2 - LEG_EASE;
      const flat = (hip.x - ankle.x) ** 2 + (hip.z - ankle.z) ** 2, over = hip.y - ankle.y - Math.sqrt(Math.max(0, reach ** 2 - flat));
      this.over = Math.max(this.over, over);
      return ankle;
    });
    pelvis.y -= Math.max(0, this.over);
  }

  solveSpine(pelvis, qPelvis, qTorso, spine, t) {
    const root = this.root;
    this.put('root', pelvis, qPelvis);
    const w = [0.08, 0.3, 0.58, 0.84, 1];
    // Overshoot the top a little so the chord, not the last bone, matches the sampled lean.
    const qTop = qPelvis.clone().slerp(qTorso, 1.22);
    const q = this.spine.map((_, i) => qPelvis.clone().slerp(qTop, w[i]));
    const at = [];
    const walk = () => {
      let pos = pelvis.clone(), prev = root;
      this.spine.forEach((name, i) => {
        const piv = this.p(name);
        pos = pos.clone().add(piv.clone().sub(prev).applyQuaternion(i ? q[i - 1] : qPelvis));
        at[i] = pos; prev = piv;
      });
      return pos.clone().add(this.shoulderC.clone().sub(prev).applyQuaternion(q[4]));
    };
    for (let n = 0; n < 2; n++) {
      const top = walk();
      const fix = between(top.sub(pelvis).normalize(), this.shoulderC.clone().sub(root).normalize().applyQuaternion(qTorso));
      q.forEach((x, i) => x.premultiply(new Q4().slerp(fix, 0.35 + 0.65 * w[i])));
    }
    walk();
    // Quiet breathing: the rib cage, not the shoulders.
    const breath = Math.sin(t * 1.55 + this.root.y * 40);
    this.spine.forEach((name, i) => this.put(name, at[i], q[i], i === 3 ? 1 + 0.006 * breath : i === 2 ? 1 + 0.0035 * breath : 1));
  }

  solveArms(s, k, handles, qChest, spine, zT, right, t, change) {
    // Right first: a supporting left hand needs to know where the tool is.
    this.toolR = null;
    // Except when it points at what the left one holds.
    this.tablet = null;
    for (const arm of s.point ? this.arms : [this.arms[1], this.arms[0]]) {
      const { side } = arm;
      const out = side === 'L' ? -1 : 1;
      const target = V(s.hands[side]);
      const collar = this.carry('spine01', this.p(`clavicle.${side}`));
      const rest = this.carry('spine01', arm.S);
      const transition = s.release?.[side];
      const orientation = s.transport?.[side] || null;
      const toolDir = s.tool?.[side] ? V(s.tool[side]).normalize() : null;
      // Nobody can hold a hand against their own armpit: a path that cuts through the chest bows out.
      // An empty hand below or behind the shoulder hangs from a nearly straight arm, or the elbow would stick out like a wing.
      // A tool on its hole, or a palm on the panel, stays where the work is.
      const from = target.clone().sub(rest), len = from.length(), pinned = heldFast(s, side), empty = 1 - smoothstep(s.grip?.[side] || 0, 0.4, 0.8);
      const room = 0.36 + 0.11 * empty * smoothstep(-from.dot(zT) / Math.max(len, 1e-3), -0.45, 0.15), near = 1 - len / room;
      if (near > 0 && pinned < 1) target.lerp(from.multiplyScalar(1 / Math.max(len, 1e-3)).addScaledVector(zT, 2.7 * near * near / (near + 0.2)).normalize().multiplyScalar(room / 2 + (len * len) / (2 * room)).add(rest), 1 - pinned);
      let shoulder = rest.clone(), res, qCollar = qChest.clone(), solve;
      const give = new V3(); // how far the hand is off its way, for the body's sake
      const pole = new V3(), swap = change?.[side];
      const run = () => (swap ? changeGrip(arm, shoulder, pole, solve(swap.a), solve(swap.b), swap.w, handles[side]) : solve(handles[side]));
      for (let pass = 0; pass < 2; pass++) {
        // The elbow's direction turns with the arm from one natural carry (hands in front of the
        // waist, elbows back, down and a little out), so no reach can flip it over.
        const reach = target.clone();
        if (transition) reach.lerp(transition.center, transition.weight);
        const high = smoothstep(reach.y - shoulder.y, -0.3, 0.2);
        reach.sub(shoulder).normalize();
        const neutral = zT.clone().multiplyScalar(0.55).addScaledVector(spine, -0.835).normalize();
        pole.set(0, 0, 0).addScaledVector(spine, -0.5).addScaledVector(zT, -0.75).addScaledVector(right, out * (0.36 + 0.5 * high));
        pole.applyQuaternion(between(neutral, reach));
        const own = s.pose?.[side];
        if (own) pole.normalize().lerp(V(own.elbow), own.w);
        solve = (handle) => (handle ? solveGrip(arm, shoulder, target, pole, zT, toolDir, handle, side, s.aimWeight?.[side], orientation)
          : this.freeHand(arm, s, shoulder, target, pole, zT, right, out, transition, handles, give));
        res = run();
        if (pass) break;
        // Collarbone: lift with elevation, swing forward with a long reach.
        const u = res.mid.clone().sub(shoulder).normalize();
        const up = u.dot(spine), fw = u.dot(zT);
        const lift = 0.05 + 0.36 * smoothstep(up, -0.75, 0.6);
        const swing = 0.26 * smoothstep(fw, 0.1, 0.95) - 0.06 * smoothstep(-fw, 0.1, 0.7);
        const inner = new Q4().setFromEuler(new THREE.Euler(0, -out * swing * -1, -out * lift * 1, 'XYZ'));
        qCollar = qChest.clone().multiply(inner);
        shoulder = arm.S.clone().sub(this.p(`clavicle.${side}`)).applyQuaternion(qCollar).add(collar);
      }
      // Then around the body, not through it: the hand and the elbow give way together.
      const free = 1 - Math.max(pinned, s.typing?.w || 0), wide = right.clone().multiplyScalar(out), natural = pole.clone(), frame = [V(k.right), Y, V(k.fwd)];
      const swing = (angle) => { pole.copy(natural).addScaledVector(res.dir, -natural.dot(res.dir)).normalize().applyAxisAngle(res.dir, angle); res = run(); };
      const planned = target.clone(), move = (by) => { give.set(0, 0, 0); frame.forEach((axis, i) => give.addScaledVector(axis, by.getComponent(i) * free)); target.copy(planned).add(give); res = run(); };
      let way = s.ways?.[side];
      // Whoever turns a tool in the hand lifts the elbow out to the side before the wrist has to bend far.
      const lift = way ? way.lift : orientation && res.preferred ? this.liftElbow(arm, res, shoulder, wide) : 0;
      if (lift) { natural.copy(res.pole).applyAxisAngle(res.dir, lift); pole.copy(natural); res = run(); }
      if (!way) {
        // On its own a moment only says how far to go; the stage eases that between the moments around it.
        way = { hand: new V3(), turn: 0, loose: this.loose[side], lift };
        for (let n = 0; n < 3; n++) {
          const hand = this.giveWay(arm, res, wide, zT, s);
          if (hand) { give.add(hand); target.add(hand); res = run(); }
          way.turn = this.swivel(arm, res, shoulder, natural, wide, zT, spine);
          if (way.turn) swing(way.turn);
          if (!hand && !way.turn) break;
        }
        way.hand.set(...frame.map((axis) => give.dot(axis)));
        if (free < 1 && way.hand.lengthSq()) {
          pole.copy(natural); move(way.hand);
          way.turn = this.swivel(arm, res, shoulder, natural, wide, zT, spine);
        }
      }
      this.ways[side] = way;
      if (s.ways || free < 1) { pole.copy(natural); move(way.hand); if (way.turn) for (let n = 0; n < 2; n++) swing(way.turn); }
      this.placeArm(arm, qChest, qCollar, collar, shoulder, res, s, side, handles, t);
    }
  }

  /** How far the elbow comes up on its outer side, so that the forearm points more the way the hand has to. */
  liftElbow(arm, res, shoulder, wide) {
    const elbow = res.end.clone().addScaledVector(res.preferred, -arm.l2).sub(shoulder), off = elbow.addScaledVector(res.dir, -elbow.dot(res.dir)).length();
    const round = new V3().crossVectors(res.dir, res.pole), free = round.dot(wide), way = Math.sign(free) || 1;
    // The angle to where the elbow would be best, counted outward.
    const far = (Math.atan2(round.dot(elbow), res.pole.dot(elbow)) * way + 2 * Math.PI) % (2 * Math.PI);
    const bend = (mid) => res.preferred.angleTo(res.end.clone().sub(mid)), now = bend(res.mid), sure = smoothstep(off, 0.03, 0.12) * smoothstep(Math.abs(free), 0, 0.35);
    const turn = way * 0.8 * smoothstep(now, 0.7, 1.3) * sure * smoothstep(far, 0, 0.8) * (1 - smoothstep(far, 3.4, 4.4));
    // Only as far as it does the wrist good.
    return turn && turn * smoothstep(now - bend(res.mid.clone().sub(shoulder).applyAxisAngle(res.dir, turn).add(shoulder)), 0, 0.12);
  }

  /** A hand that takes some of the weight in a deep crouch lies on the thigh, just above the knee. */
  restOnKnees(s, fwd, right) {
    for (const side of SIDES) {
      const w = s.knee?.[side] || 0;
      if (!w || !this.body.length) continue;
      const out = side === 'L' ? -1 : 1, hip = this.pos[this.index.get(`upperleg01.${side}`)], knee = this.pos[this.index.get(`lowerleg01.${side}`)];
      const along = knee.clone().sub(hip), far = along.length(), top = new V3();
      along.multiplyScalar(1 / far);
      top.copy(Y).addScaledVector(along, -along.y).addScaledVector(right, 0.12 * out).normalize();
      const thick = this.body.findLast((b) => b.leg === side && b.bone.startsWith('upper')), r = lerp(thick.r, thick.r2, 0.7);
      const at = knee.clone().addScaledVector(along, -KNEE.back).addScaledVector(top, r + KNEE.over);
      s.hands[side] = V(s.hands[side]).lerp(at, w);
      const elbow = right.clone().multiplyScalar(0.8 * out).addScaledVector(fwd, -0.5).addScaledVector(Y, -0.25).normalize();
      s.pose = { ...s.pose, [side]: { along: along.clone().addScaledVector(right, -0.22 * out).normalize(), normal: top.negate(), elbow, w } };
    }
  }

  /** Where the thing in a hand is: its middle and how it is turned. */
  carried(arm, res, s) {
    const { side } = arm;
    if (this.tray === side && this.tablet) { const { x, n, z, center } = this.tablet; return { pos: center, q: basisQ(x.clone().negate(), n, z.clone().negate()) }; }
    if (this.bail?.[side] && res.place) return { pos: res.place, q: new Q4().setFromAxisAngle(Y, s.toteYaw) };
    if (res.origin) return { pos: res.origin, q: res.rotation };
    return s.box?.[side] && res.place ? { pos: res.place, q: s.box[side].rotation } : null;
  }

  /** How far a hand has to go for hand, forearm and what is in the hand to lie on the body and not in it, or null when they are clear. */
  giveWay(arm, res, wide, zT, s) {
    if (!this.body.length) return null;
    const move = new V3(), at = new V3(), out = new V3();
    let any = false;
    const room = s.room?.[arm.side], load = room && this.carried(arm, res, s);
    if (load) for (const [x, y, z, r] of room) {
      at.set(x, y, z).applyQuaternion(load.q).add(load.pos).add(move);
      if (this.inside(at, r, arm.side, false, wide, zT, out) > 0) { any = true; move.add(out); }
    }
    for (const [part, r] of HAND) {
      at.copy(res.end).add(move);
      if (part === 'palm') at.addScaledVector(res.along, arm.palmLen * 0.84);
      else if (part === 'fingers') at.addScaledVector(res.along, arm.palmLen * 0.84 + 0.055).addScaledVector(res.normal, 0.018);
      else at.addScaledVector(res.across, arm.thumb.dot(arm.across)).addScaledVector(res.along, arm.thumb.dot(arm.dir)).addScaledVector(res.normal, arm.thumb.dot(arm.normal));
      if (this.inside(at, r, arm.side, false, wide, zT, out) > 0) { any = true; move.add(out); }
    }
    for (const [part, f, r] of ARM) {
      if (part !== 'fore' || f < 0.4) continue;
      at.copy(res.mid).lerp(res.end, f).addScaledVector(move, f);
      if (this.inside(at, r, arm.side, false, wide, zT, out) > 0) { any = true; move.addScaledVector(out, f); }
    }
    return any ? move : null;
  }

  /**
   * How far the elbow turns on its circle round the line from shoulder to wrist when the body is in its natural place:
   * always outward, by just as much of the circle as is blocked. A sum over that circle, so it changes as smoothly as
   * the pose does and never flips from one way out to another.
   */
  swivel(arm, res, shoulder, natural, wide, zT, spine) {
    if (!this.body.length) return 0;
    const { dir, mid, end } = res, foot = shoulder.clone().addScaledVector(dir, mid.clone().sub(shoulder).dot(dir)), h = mid.distanceTo(foot);
    const p = natural.clone().addScaledVector(dir, -natural.dot(dir)).normalize(), q = new V3().crossVectors(dir, p), elbow = new V3(), at = new V3();
    const x = q.dot(wide) + 0.8 * q.dot(zT) + 0.3 * q.dot(spine), way = Math.sign(x) || 1, STEPS = 20, STEP = 0.1, deep = [];
    for (let i = 0, open = 0; i < STEPS && open < 0.55; i++) {
      const turn = (i + 0.5) * STEP * way;
      elbow.copy(foot).addScaledVector(p, h * Math.cos(turn)).addScaledVector(q, h * Math.sin(turn));
      const row = ARM.map(([part, f, r]) => (f === 1 ? 0 : this.inside(part === 'upper' ? at.copy(shoulder).lerp(elbow, f) : at.copy(elbow).lerp(end, f), r, arm.side, true, wide, zT)));
      deep.push(row);
      open += STEP * (1 - smoothstep(Math.max(...row), 0, 0.012));
    }
    // What no turn of the arm can change is no reason to turn it.
    const always = ARM.map((_, k) => Math.min(...deep.map((row) => row[k])));
    let angle = 0, open = 0;
    for (const row of deep) {
      const blocked = smoothstep(Math.hypot(...row.map((d, k) => d - always[k])), 0, 0.012);
      angle += STEP * blocked * Math.exp(-open / 0.08);
      open += STEP * (1 - blocked);
    }
    // Where every way round is blocked, none of them is better than staying.
    return angle * smoothstep(open, 0, 0.2) * (x / Math.hypot(x, 0.14)) * smoothstep(h, 0.004, 0.04);
  }

  /** Depth of a round point inside the trunk and legs, melted together, and for an elbow also inside what stands around; `out`, if given, receives the push that brings it out. */
  inside(p, r, side, elbow, wide, zT, out = null) {
    const d = DELTA, sum = SUM.set(0, 0, 0);
    let W = 0;
    for (const b of elbow ? this.around : this.body) {
      d.copy(p).sub(b.a);
      const u = clamp(d.dot(b.d) / b.d.lengthSq(), 0, 1), R = lerp(b.r, b.r2, u) + r;
      d.addScaledVector(b.d, -u);
      const l = d.length(), gap = l - R;
      if (gap > 0.07) continue;
      W += Math.exp(-gap / MELT);
      if (!out) continue;
      // Deep inside, the way out is round the side for an elbow or beside a leg, and to the front for a hand before the belly.
      const deep = Math.max(0, -gap) * 0.7, front = b.leg ? (b.leg === side ? 0.25 : 1) : b.high && !elbow ? 0.9 : 0;
      d.addScaledVector(wide, deep * (b.leg && b.leg !== side ? 0 : front > 0.5 ? 0.35 : 1)).addScaledVector(zT, deep * front).normalize();
      sum.addScaledVector(d, Math.exp(-gap / MELT));
    }
    const q = MELT * Math.log(Math.max(W, 1e-9));
    if (q <= -SOFT) return 0;
    const push = q < SOFT ? (q + SOFT) ** 2 / (4 * SOFT) : q;
    out?.copy(sum).normalize().multiplyScalar(push);
    return push;
  }

  /** How deep a point is inside the trunk, the head or a leg. */
  depth(p) {
    let deep = 0;
    for (const b of this.body) {
      const d = DELTA.copy(p).sub(b.a), u = clamp(d.dot(b.d) / b.d.lengthSq(), 0, 1);
      deep = Math.max(deep, lerp(b.r, b.r2, u) - d.addScaledVector(b.d, -u).length());
    }
    return deep;
  }

  /** How far a hand has a flat tablet: all the way while it carries one, partly on the way to it or just after letting go. */
  trayWeight(s, side) { return this.tray === side ? 1 : s.tray?.side === side ? s.tray.w : 0; }

  /** A hand with no tool in it: relaxed, bracing, typing, or closing on something. */
  freeHand(arm, s, shoulder, target, pole, zT, right, out, transition, handles, give) {
    const { side } = arm;
    // An arm with nothing to do hangs by its own weight: nearly straight behind the hip, a little bent in front.
    const { w, swing } = hanging(s, side), used = [this.trayWeight(s, side), s.pose?.[side]?.w, s.brace?.[side], side === 'L' && s.cradle, transition?.weight].reduce((rest, by) => rest * (1 - (by || 0)), 1);
    const loose = this.loose[side] = (s.ways ? s.ways[side].loose : w) * used;
    if (loose > 0) {
      const a = arm.l1, b = arm.l2 + arm.palmLen * 0.84, bend = 0.33 + 0.17 * swing + 0.05 * swing * swing;
      const away = target.clone().sub(shoulder), far = Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(bend));
      target = target.clone().lerp(shoulder.clone().addScaledVector(away, far / away.length()), loose);
    }
    let ik = solveIK(shoulder, target, arm.l1, arm.l2 + arm.palmLen * 0.84, pole);
    const dir = ik.end.clone().sub(ik.mid).normalize();
    // Palm frame: along the forearm, palm facing the thigh when hanging, facing down over a bench.
    const along = dir.clone();
    const level = smoothstep(dir.y, -0.98, 0.05);
    const inward = right.clone().multiplyScalar(-out);
    // The elbow's hinge says which way an unturned palm looks; it is square to the forearm in every
    // pose, so the hand never spins. Raising the forearm turns the palm down from there.
    const normal = new V3().crossVectors(ik.dir, ik.pole).multiplyScalar(out);
    normal.applyAxisAngle(along, -out * THREE.MathUtils.lerp(-0.18, 0.84, level)).normalize();
    // Over a keyboard or bench the wrist levels out.
    const flat = level * (1 - smoothstep(s.grip?.[side] || 0, 0.3, 0.7));
    if (flat > 0) {
      const level2 = along.clone(); level2.y *= 1 - 0.62 * flat; along.copy(level2.normalize());
      normal.addScaledVector(along, -normal.dot(along)).normalize();
    }
    const own = s.pose?.[side];
    if (own) turnPalm(along, normal, V(own.along), V(own.normal), lifted(own.w));
    const contact = transition?.frame || s.brace;
    const brace = s.brace?.[side] || 0;
    if (brace > 0) {
      const up = V(contact.up).addScaledVector(right, out * (contact.spread || 0)).normalize(), n = V(contact.normal).negate();
      // Reach out palm down, then tip the fingers up onto the surface; and back the same way.
      turnPalm(along, normal, up, n, lifted(brace), [n, up.clone().negate()]);
    }
    const tray = this.trayWeight(s, side);
    let edge = null;
    if (tray > 0) {
      // The hand has the tablet by its outer edge: fingers spread under it, thumb over the frame. The glass faces the eyes,
      // and turns flat on its way to the desk.
      const flat = s.tray?.flat || 0, eyes = this.carry('spine01', this.eyeMid).addScaledVector(zT, 0.05);
      const n = eyes.sub(target).normalize().lerp(Y, flat).normalize();
      const z = zT.clone().lerp(s.tray?.along || zT, flat); z.addScaledVector(n, -z.dot(n)).normalize();
      const x = new V3().crossVectors(n, z), in2 = x.clone().multiplyScalar(Math.sign(x.dot(inward)) || 1);
      // Lowered to the side it hangs from its edge, the glass toward the leg.
      if (s.tray?.hang) for (const v of [n, x, in2]) v.applyAxisAngle(z, (side === 'L' ? 1 : -1) * s.tray.hang * (Math.PI / 2 - Math.asin(clamp(n.dot(inward), -1, 1))));
      if (this.tray === side) this.tablet = { n, x, z, center: target.clone() };
      const a = dir.clone().addScaledVector(n, -dir.dot(n)).normalize().addScaledVector(in2, TABLET.turn).normalize();
      turnPalm(along, normal, a, n, tray);
      edge = target.clone().addScaledVector(in2, -TABLET.half - 0.07 * flat).addScaledVector(z, TABLET.near).addScaledVector(n, -TABLET.under)
        .addScaledVector(along, arm.palmLen * 0.84 - TABLET.web);
    }
    let center = edge ? target.clone().lerp(edge, tray) : target.clone();
    // Closed round a bar the hand is where the bar is, not the other way round. A load hangs straight down from it, wherever the elbow is.
    const round = (grip, w) => { const at = seat(arm, grip); center.lerp(target.clone().addScaledVector(along, arm.palmLen * 0.84 - at.along).addScaledVector(normal, -at.normal), w); };
    let place = null; // from the wrist to the middle of what hangs or lies in the hand
    if (this.bail?.[side]) {
      const bar = Z.clone().applyAxisAngle(Y, s.toteYaw), hang = new V3(0, -1, 0).addScaledVector(dir, 0.3);
      hang.addScaledVector(bar, -hang.dot(bar)).normalize();
      turnPalm(along, normal, hang, new V3().crossVectors(bar, hang), this.bail[side]);
      round(this.load.bar, this.bail[side]);
      place = () => { const at = seat(arm, this.load.bar); return along.clone().multiplyScalar(at.along).addScaledVector(normal, at.normal); };
    }
    if (s.rail?.[side]) round(RAIL, s.rail[side]);
    // A box has its place in the hand as well: turn the palm to it, and come down over its edge.
    const box = s.box?.[side];
    if (box) {
      const { hold, rotation, w } = box, u = arm.palmLen / PALM, f = box.away ? -1 : 1, to = (v) => new V3(v[0] * out * f, v[1], v[2] * f).applyQuaternion(rotation), near = smoothstep(w, 0, 0.85);
      const at = to(hold.at), inPalm = (a, n) => a.clone().multiplyScalar(hold.palm[0] * u).addScaledVector(new V3().crossVectors(a, n), out * hold.palm[1] * u).addScaledVector(n, hold.palm[2] * u);
      const a = to(hold.along), n = to(hold.normal);
      // Half a turn away the shorter way round would change from one moment to the next. By a side wall it always goes with the fingers ahead, palm down and in.
      const via = hold.grip.web && [new V3().crossVectors(Y, right).addScaledVector(Y, -0.3).normalize(), inward.clone().sub(Y)];
      turnPalm(along, normal, a, n, near, via);
      center.lerp(target.clone().add(at).sub(inPalm(a, n)).addScaledVector(a, arm.palmLen * 0.84), near);
      place = () => inPalm(along, normal).sub(at);
    }
    const cradle = side === 'L' && handles.R ? s.cradle || 0 : 0;
    if (cradle > 0 && this.toolR) {
      const { origin, rotation } = this.toolR;
      const roll = new Q4().setFromAxisAngle(Z, s.cradleRoll || 0).premultiply(rotation);
      const a2 = new V3(-0.817, -0.111, 0.565).normalize().applyQuaternion(roll);
      const n2 = new V3(-0.057, 0.992, 0.112).normalize().applyQuaternion(roll);
      // From palm down to palm up a hand passes thumb up, never the other way round.
      const mid = along.clone().add(a2).normalize();
      turnPalm(along, normal, a2, n2, cradle, [mid, new V3().crossVectors(mid, new V3(0, 1, 0))]);
      const c2 = new V3(-0.004, (s.cradleY ?? 0) - 0.047, (s.cradleZ ?? 0.018) + 0.05).applyQuaternion(roll).add(origin);
      center.lerp(c2, smoothstep(cradle, 0.35, 1));
      center.y -= 0.046 * Math.sin(Math.PI * cradle);
    }
    const point = this.tablet && s.point?.[side];
    if (point) {
      const { n, x, z, center: glass } = this.tablet, tip = glass.clone().addScaledVector(x, -point.x).addScaledVector(n, point.y + POINT.glass).addScaledVector(z, point.z);
      // The writing hand comes from its own side, not from in front of the chest.
      const a = dir.clone().addScaledVector(n, -dir.dot(n)).normalize().multiplyScalar(0.5).addScaledVector(z, POINT.turn).addScaledVector(inward, POINT.slant).normalize().addScaledVector(n, -POINT.tilt).normalize();
      const down = n.clone().negate(); down.addScaledVector(a, -down.dot(a)).normalize();
      turnPalm(along, normal, a, down, point.w);
      const palm = tip.addScaledVector(new V3().crossVectors(a, down), -POINT.tip[0]).addScaledVector(a, -POINT.tip[1]).addScaledVector(down, -POINT.tip[2]);
      center.lerp(palm, point.w);
    }
    const small = s.pinch?.[side];
    if (small?.turn > 0) {
      // Thumb and index finger bring a small thing to its place: fingers up to a high one, down to a low one, never more askew than a wrist allows.
      const { at } = arm.poses.pinch, angle = arm.poses.pinch.angle - (small.low ? 0.9 : 0.6), into = V(small.into).normalize(), c = Math.cos(angle), n = Math.sin(angle);
      const a = Y.clone().multiplyScalar(small.low ? -1 : 1).addScaledVector(inward, small.low ? 0 : 0.12); a.addScaledVector(into, -a.dot(into)).normalize();
      const a2 = into.clone().multiplyScalar(c).addScaledVector(a, n), n2 = into.clone().multiplyScalar(n).addScaledVector(a, -c);
      turnPalm(along, normal, a2, n2, small.turn);
      const tip = target.clone().addScaledVector(new V3().crossVectors(a2, n2), -at.dot(arm.across)).addScaledVector(a2, arm.palmLen * 0.84 - at.dot(arm.dir)).addScaledVector(n2, -at.dot(arm.normal));
      center.lerp(tip, small.turn);
    }
    if (transition) {
      const { center: c, rotation, handle, weight } = transition;
      const g = solveGrip(arm, shoulder, c.clone().add(give), pole, zT, null, handle, side, 1, rotation);
      turnPalm(along, normal, g.along, g.normal, weight);
      const palmC = g.end.clone().addScaledVector(g.along, arm.palmLen * 0.84);
      center.lerp(palmC, weight);
    }
    // Onto a surface it comes from off it, and leaves it the same way.
    if (brace) center.addScaledVector(V(contact.normal), 0.04 * Math.sin(Math.PI * brace));
    const wrist = center.addScaledVector(along, -arm.palmLen * 0.84).addScaledVector(normal, -LAID * (arm.palmLen / PALM) * brace);
    this.offHull(arm, wrist, along, normal, brace);
    ik = solveIK(shoulder, wrist, arm.l1, arm.l2, pole);
    const across = new V3().crossVectors(along, normal);
    if (small) {
      const { at, angle } = arm.poses.pinch, k = angle - (small.low ? 0.9 : 0.6);
      this.pinched[side] = { at: ik.end.clone().addScaledVector(across, at.dot(arm.across)).addScaledVector(along, at.dot(arm.dir)).addScaledVector(normal, at.dot(arm.normal)), into: along.clone().multiplyScalar(Math.cos(k)).addScaledVector(normal, Math.sin(k)) };
    }
    return { ...ik, across, along, normal, center: ik.end.clone().addScaledVector(along, arm.palmLen * 0.84), place: place?.().add(ik.end), free: true };
  }

  /** Knuckles and fingertips stay outside the fuselage, also while a hand turns from holding something to lying flat on it. */
  offHull(arm, wrist, along, normal, flat) {
    if (wrist.x < HULL.xNose + 4 || wrist.z < 0) return;
    const u = arm.palmLen / PALM, up = wrist.y - HULL.yc, far = Math.hypot(up, wrist.z), y = up / far, z = wrist.z / far;
    let deep = 0;
    for (const [a, n, r] of [[0.114, 0, 0.013], [lerp(0.165, 0.198, flat), lerp(0.045, 0, flat), 0.009]]) {
      const at = Math.hypot(up + along.y * a * u + normal.y * n * u, wrist.z + along.z * a * u + normal.z * n * u);
      deep += Math.exp((HULL.r + r - at) / 0.004);
    }
    const push = 0.004 * Math.log(1 + deep);
    wrist.y += y * push; wrist.z += z * push;
  }

  placeArm(arm, qChest, qCollar, collar, shoulder, res, s, side, handles, t) {
    const { mid: elbow, end: wrist } = res;
    const u = elbow.clone().sub(shoulder).normalize(), f = wrist.clone().sub(elbow).normalize();
    const hinge = new V3().crossVectors(u, f);
    if (hinge.lengthSq() < 1e-7) hinge.crossVectors(u, res.pole).negate();
    hinge.normalize();
    const qUpper = frameQ(u, hinge).multiply(arm.uq), qFore = frameQ(f, hinge).multiply(arm.fq);
    // Without axial roll the shoulder cap only swings; roll builds up toward the elbow.
    const base = qCollar.clone();
    const swing = between(arm.u.clone().applyQuaternion(base), u).multiply(base);
    const qTop = swing.clone().slerp(qUpper, 0.42);
    this.put(`clavicle.${side}`, collar, qCollar);
    this.put(`shoulder01.${side}`, this.carry(`clavicle.${side}`, this.p(`shoulder01.${side}`)), qCollar.clone().slerp(qTop, 0.4));
    this.put(`upperarm01.${side}`, shoulder, qTop);
    const midU = this.p(`upperarm02.${side}`);
    this.put(`upperarm02.${side}`, midU.clone().sub(arm.S).applyQuaternion(qUpper).add(shoulder), qUpper);
    const qHand = basisQ(res.across, res.along, res.normal).multiply(arm.handQ);
    // Forearm roll (pronation) is spread from the elbow to the wrist.
    const rel = qHand.clone().multiply(qFore.clone().invert());
    const twist = 2 * Math.atan2(rel.x * f.x + rel.y * f.y + rel.z * f.z, rel.w);
    const roll = Math.atan2(Math.sin(twist), Math.cos(twist));
    this.put(`lowerarm01.${side}`, elbow, new Q4().setFromAxisAngle(f, roll * 0.22).multiply(qFore));
    const fm = this.p(`lowerarm02.${side}`);
    this.put(`lowerarm02.${side}`, fm.clone().sub(arm.E).applyQuaternion(qFore).add(elbow), new Q4().setFromAxisAngle(f, roll * 0.7).multiply(qFore));
    this.put(`wrist.${side}`, wrist, qHand);
    const H = this.hands[side];
    if (res.origin) {
      H.pos.copy(res.origin); H.quat.copy(res.rotation); H.dir.copy(res.axis); H.grip = res;
      if (side === 'R') this.toolR = res;
    } else {
      H.grip = null;
      H.pos.copy(res.place || res.center);
      const zA = s.tool?.[side] ? V(s.tool[side]).normalize() : res.along.clone();
      const yA = Y.clone().addScaledVector(zA, -zA.dot(Y)); if (yA.lengthSq() < 1e-4) yA.copy(res.normal).negate(); yA.normalize();
      H.quat.copy(s.box?.[side]?.rotation || basisQ(new V3().crossVectors(yA, zA), yA, zA)); H.dir.copy(zA);
      if (side === 'R') this.toolR = null;
    }
    this.solveFingers(arm, qHand, wrist, s, side, t);
  }

  solveFingers(arm, qHand, wrist, s, side, t) {
    const g = clamp((s.fingers || s.grip)?.[side] || 0, 0, 1.14), { poses } = arm;
    const cradle = side === 'L' ? smoothstep(s.cradle || 0, 0, 1) : 0;
    const motor = this.toolR?.handle === TOOL_META.drill.handle ? 1 - smoothstep(s.cradleZ ?? 0.018, 0.018, 0.075) : 0;
    const brace = s.brace?.[side] || 0;
    const typing = s.typing?.[side], keys = typing ? s.typing.w * (1 - (s.typing.full?.[side] || 0)) : 0, tray = this.trayWeight(s, side);
    const point = s.point?.[side]?.w || 0, small = s.pinch?.[side]?.w || 0, ready = s.open?.[side] || 0;
    const w = smoothstep(g, 0.25, 1.1), closed = s.rail?.[side] ? [...this.hold[side], [RAIL, s.rail[side]]] : this.hold[side], hold = closed.reduce((sum, [, k]) => sum + k, 0);
    for (const F of arm.fingers) {
      const thumb = F.i === 1, k = F.i - 2, like = (bend) => hinged(arm, F, bend);
      const ease = poses.relaxed[F.i];
      let L = mix(ease, thumb ? poses.on(FIST)[1] : together(arm, F, [0.8, 1.02, 0.55], 0.8), w);
      if (tray) L = mix(L, poses.plate[F.i], tray);
      if (cradle) L = mix(L, thumb ? like([0.15, 0.35, 0.3]) : together(arm, F, [0.4, 0.38, 0.22], 0.6), cradle);
      if (cradle && motor) L = mix(L, poses.motor[F.i], cradle * motor);
      if (brace) L = mix(L, poses.flat[F.i], brace);
      if (point) L = mix(L, thumb ? ease : together(arm, F, k ? [0.62 + 0.08 * (k - 1), 0.83, 0.42] : [0.24, 0.12, 0.06], k ? 0.9 : 0.35), point);
      if (small) L = mix(L, poses.pinch.poses[F.i], small);
      if (keys) L = mix(L, thumb ? ease : together(arm, F, [0.2 + typing[k] * 0.12, 0.46, 0.34], 0.8), keys);
      if (ready) L = mix(L, poses.open[F.i], ready);
      if (s.mouse?.[side]) {
        const on = poses.mouse[F.i].slice();
        if (F.i === 2) on[0] = on[0].clone().multiply(new Q4().setFromAxisAngle(F.axes[0], -0.11 * s.mouse.lift));
        L = mix(L, on, s.mouse[side]);
      }
      // Each grip gets its own share, whatever the order they come in.
      let left = hold;
      for (const [grip, share] of closed) {
        left -= share;
        const trigger = side === 'R' && F.i === 2 && (grip === TOOL_META.drill.handle.grip || grip === TOOL_META.driver.handle.grip);
        const carry = poses.on(grip)[F.i];
        const pose = trigger && s.triggerReach ? mix(carry, squeeze(arm, F, s.pressure || 0), s.triggerReach) : carry;
        L = mix(L, pose, Math.min(1, share / Math.max(1 - left, 1e-6)));
      }
      const q = qHand.clone();
      // Nobody's hand is a mitten: tiny independent drift.
      if (!thumb) q.multiply(new Q4().setFromAxisAngle(F.axes[0], 0.025 * (1 - hold) * (1 - Math.max(cradle, brace, small, point, tray, keys)) * Math.sin(t * 0.61 + F.i * 1.9 + (side === 'L' ? 0 : 2.4))));
      let pos = F.pts[0].clone().sub(arm.W).applyQuaternion(qHand).add(wrist);
      for (let n = 0; n < 3; n++) {
        q.multiply(L[n]);
        const i = F.j[n];
        this.pos[i].copy(pos); this.rot[i].copy(q); this.scale[i] = 1;
        pos = F.pts[n + 1].clone().sub(F.pts[n]).applyQuaternion(q).add(pos);
      }
    }
  }

  solveHead(s, k, qChest, zT, t) {
    // Estimate the eye position first, then aim within what a neck can do.
    const base = this.carry('spine01', this.p('neck01'));
    const eyes = this.eyeMid.clone().sub(this.p('neck01')).applyQuaternion(qChest).add(base);
    const look = s.gaze ? V(s.gaze) : s.look ? V(s.look).sub(eyes) : zT.clone();
    if (look.lengthSq() < 1e-4) look.copy(zT);
    const dist = s.gaze?.dist ?? look.length();
    look.normalize();
    const yawT = Math.atan2(zT.x, zT.z);
    let dy = Math.atan2(look.x, look.z) - yawT;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    // Eyes lead by a few degrees; the head never pins itself exactly on the target.
    // Something behind the shoulders: turn as far as is comfortable, never flip from side to side.
    const behind = 1 - smoothstep(Math.abs(dy), 1.7, 2.9);
    const headYaw = 1.12 * Math.tanh(dy * 0.92 / 1.12) * behind * smoothstep(dist, 0.05, 0.35);
    const pitchLook = Math.asin(clamp(look.y, -1, 1));
    const headPitch = clamp(pitchLook * 0.8, -0.72, 0.5) * (0.3 + 0.7 * behind) * smoothstep(dist, 0.05, 0.35) - 0.02;
    const close = 1 - smoothstep(dist, 0.45, 1.3);
    const roll = -0.1 * close * Math.sign(headYaw || 1) * smoothstep(Math.abs(headYaw), 0.05, 0.6) + 0.018 * Math.sin(t * 0.43 + 1) - (s.side || 0) * 0.35;
    const nod = 0.008 * Math.sin(t * 0.9) + 0.006 * Math.sin(t * 1.7 + 2);
    const qHead = new Q4().setFromEuler(new THREE.Euler(-headPitch + nod, yawT + headYaw + 0.012 * Math.sin(t * 0.55), roll, 'YXZ'));
    const chain = ['neck01', 'neck02', 'neck03', 'head'];
    const w = [0.22, 0.46, 0.72, 1];
    let pos = base.clone();
    chain.forEach((name, i) => {
      const q = qChest.clone().slerp(qHead, w[i]);
      this.put(name, pos, q);
      const next = chain[i + 1];
      if (next) pos = this.carry(name, this.p(next));
    });
    this.qHead = qHead;
    // A slight parting on exhale, with the jaw setting under load.
    const exhale = 0.5 + 0.5 * Math.sin(t * 1.53 + this.root.y * 100);
    const opening = (0.004 + 0.014 * exhale) * (1 - (s.pressure || 0));
    this.put('jaw', this.carry('head', this.p('jaw')), qHead.clone().multiply(new Q4().setFromAxisAngle(new V3(1, 0, 0), opening)));
    this.headPos.copy(this.carry('head', this.eyeMid.clone().add(new V3(0, 0, -0.06))));
    this.solveEyes(s, qHead, t);
  }

  solveEyes(s, qHead, t) {
    const inv = qHead.clone().invert();
    const seed = this.root.y * 100;
    const time = t + seed;
    // Blinks every few seconds, at irregular but reproducible times.
    const cyc = Math.floor(time / 3.7), age = time - cyc * 3.7 - (1.7 + 1.1 * Math.sin(cyc * 2.37));
    const effort = s.pressure || 0;
    const duration = 1 + 0.15 * Math.sin(cyc * 3.19 + seed);
    const close = a => smoothstep(a, -0.07, 0) * (1 - smoothstep(a, 0.025, 0.165));
    const blink = close(age / duration) + (Math.sin(cyc * 1.73 + seed) > 0.88 ? 0.7 * close((age - 0.32) / 0.85) : 0);
    // Saccades: small steps between points of interest, not a slow scan.
    const sac = (r, k2) => { const n = Math.floor(time * r); const h = (x) => { const v = Math.sin(x * 127.1 + k2) * 43758.5453; return v - Math.floor(v) - 0.5; }; const f2 = smoothstep(time * r - n, 0, 0.09); return lerp(h(n - 1), h(n), f2); };
    for (const side of SIDES) {
      const name = `eye.${side}`;
      const pos = this.carry('head', this.p(name));
      const g = (s.look ? V(s.look) : pos.clone().add(new V3(0, 0, 4).applyQuaternion(qHead))).sub(pos).applyQuaternion(inv);
      const d = g.length() || 1;
      const amp = 0.05 * (1 - 0.75 * effort) / Math.max(0.8, Math.min(d, 2.5));
      const yaw = clamp(Math.atan2(g.x, g.z), -0.42, 0.42) + sac(1.3, 1.7) * amp;
      const pitch = clamp(Math.asin(clamp(g.y / d, -1, 1)), -0.45, 0.3) + sac(1.3, 9.2) * amp * 0.6;
      const q = qHead.clone().multiply(new Q4().setFromEuler(new THREE.Euler(-pitch, yaw, 0, 'YXZ')));
      this.put(name, pos, q);
      const lid = clamp(-pitch * 0.55, -0.12, 0.3) + 0.035 * effort;
      const upper = lid + blink * (0.62 - lid), lower = -0.05 * blink - 0.025 * effort * (1 - blink);
      for (const [bone, a] of [['orbicularis03', upper], ['orbicularis04', lower]]) {
        const b = `${bone}.${side}`;
        this.put(b, this.carry('head', this.p(b)), qHead.clone().multiply(new Q4().setFromAxisAngle(new V3(1, 0, 0), a)));
      }
    }
  }

  solveLegs(s, k, pelvis, qPelvis) {
    for (const leg of this.legs) {
      const { side } = leg;
      const foot = s.feet[side];
      const yaw = foot.yaw ?? s.yaw + (side === 'L' ? 0.1 : -0.1);
      const pitch = foot.pitch ?? 0;
      const hip = this.carry('root', leg.H);
      const qFoot = new Q4().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      const ankle = this.ankles[side === 'L' ? 0 : 1];
      const fwd = V(k.fwd), toe = new V3(Math.sin(yaw), 0, Math.cos(yaw));
      const pole = fwd.lerp(toe, 0.55).addScaledVector(V(k.right), side === 'L' ? -0.09 : 0.09);
      const ik = solveIK(hip, ankle, leg.l1, leg.l2, pole, LEG_EASE);
      const u = ik.mid.clone().sub(hip).normalize(), f = ik.end.clone().sub(ik.mid).normalize();
      const hinge = new V3().crossVectors(Y, ik.pole).normalize();
      const qThigh = frameQ(u, hinge).multiply(leg.uq), qShin = frameQ(f, hinge).multiply(leg.fq);
      const swing = between(leg.u.clone().applyQuaternion(qPelvis), u).multiply(qPelvis);
      this.put(`upperleg01.${side}`, hip, swing.slerp(qThigh, 0.45));
      this.put(`upperleg02.${side}`, this.p(`upperleg02.${side}`).clone().sub(leg.H).applyQuaternion(qThigh).add(hip), qThigh);
      this.put(`lowerleg01.${side}`, ik.mid, qShin);
      const flat = qFoot.clone();
      const rel = flat.clone().multiply(qShin.clone().invert());
      const tw = Math.atan2(Math.sin(2 * Math.atan2(rel.x * f.x + rel.y * f.y + rel.z * f.z, rel.w)), Math.cos(2 * Math.atan2(rel.x * f.x + rel.y * f.y + rel.z * f.z, rel.w)));
      this.put(`lowerleg02.${side}`, this.p(`lowerleg02.${side}`).clone().sub(leg.K).applyQuaternion(qShin).add(ik.mid), new Q4().setFromAxisAngle(f, tw * 0.5).multiply(qShin));
      this.put(`foot.${side}`, ik.end, qFoot);
      // Heel off the floor: the toes stay flat on it.
      const bend = clamp(pitch, 0, 0.75) * TOES;
      const toeBone = `toe1-1.${side}`;
      this.put(toeBone, this.carry(`foot.${side}`, this.p(toeBone)), qFoot.clone().multiply(new Q4().setFromAxisAngle(new V3(1, 0, 0), -bend)));
    }
  }

  writeMatrices() {
    const m = new M4(), one = new V3(), piv = new V3();
    for (let i = 0; i < this.n; i++) {
      one.setScalar(this.scale[i]);
      piv.copy(this.pivot[i]).multiplyScalar(this.scale[i]).applyQuaternion(this.rot[i]);
      m.compose(piv.negate().add(this.pos[i]), this.rot[i], one);
      m.toArray(this.matrices, i * 16);
    }
  }
}
