/**
 * Stage tool transfers from the compiled prop keys. A prop changes owners on the
 * study tick. The hand approaches the actual handle, then takes its weight.
 * Only pose samples are modified, so the same frame works after a backward seek.
 */
import { Group, MathUtils, Matrix4, Quaternion, Vector3 } from '../../vendor/three.min.js';
import { BENCH, FIX, LEDGES } from '../core/layout.js';
import { propState, samplePose, skeleton, toteAt } from '../core/poses.js';
import { angleLerp } from '../core/vec.js';
import { HOLDS, ROOM, ridesAt, wayOut } from './toolmeta.js';

const { clamp, smoothstep: ease, lerp } = MathUtils;
const up = new Vector3(0, 1, 0);
const vec = p => new Vector3().copy(p);
const quarter = Math.PI / 2, NOWHERE = new Vector3();
/** On its pegs on the tool board a case shows its lid, its catch down between them. */
const onPegs = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, -1), new Vector3(1, 0, 0), new Vector3(0, -1, 0)));

// Both the static prop and the moving glove use this exact frame.
export function placeTool(mesh, id, st) {
  const rest = mesh.userData.rest || { y: 0 };
  mesh.position.copy(st.pos);
  if (st.pos === FIX.shadow[id]) {
    if (id === 'wrench') mesh.rotation.set(0, 0, 0); else mesh.quaternion.copy(onPegs);
    return;
  }
  mesh.position.y += rest.y;
  mesh.rotation.set(rest.rx || 0, st.pos.yaw ?? (st.rotY || 0), rest.rz || 0, 'YXZ');
}

/** The front edge of the shelves in the crib, and how far a thing has to come before it is clear of a shelf, a board, a table top or the tote. */
const SHELF = -27.395, OFF_BOARD = 0.1, OFF_TOP = 0.07;
/** So far a box or a wrench goes up once more over the rim of the tote and what lies in there, before it goes across. The long tools come in from the front, lower down. */
const OVER = 0.12;
/** What is drawn off a high shelf slides over its edge, the end in the hand going down first: by so much, tipped so far. */
const SLIDE = { down: 0.13, tip: 0.42 };

/** How much higher a thing has to be for all of it to pass over the edge of the bench or of the shelf the tote stands on. */
export function overEdge(kind, origin, rotation) {
  const at = new Vector3();
  let sum = 0;
  for (const { y, lip, edge, axis, out, from, to } of LEDGES) if (lip !== undefined) for (const [bx, by, bz, r] of ROOM[kind] || []) {
    at.set(bx, by, bz).applyQuaternion(rotation).add(origin);
    const past = (edge - at[axis]) * out, along = at[axis === 'x' ? 'z' : 'x'], low = y + lip + 0.012 + r - at.y;
    // What is well below the top and not over it yet goes by in front of it.
    const deep = lerp(0.14, 0.35, ease(past, -r - 0.02, r));
    if (low < 0 || low > deep) continue;
    const w = ease(past, -r - 0.09, -r - 0.01) * (1 - ease(past, r + 0.03, r + 0.12)) * ease(along, from - r - 0.06, from - r) * (1 - ease(along, to + r, to + r + 0.06)) * (1 - ease(low, deep * 0.6, deep));
    sum += (w * low) ** 6;
  }
  return sum ** (1 / 6);
}

function restFrame(tl, tools, id, st, t) {
  if (!st || (st.mode !== 'at' && st.mode !== 'in')) return;
  const ref = new Group(), clear = new Vector3(0, OFF_TOP, 0), { handle } = tools[id].userData;
  let slides = false;
  if (st.mode === 'at') {
    ref.userData = tools[id].userData;
    placeTool(ref, id, st);
    if (st.pos === FIX.shadow[id]) clear.set(handle ? OFF_BOARD : OFF_BOARD + 0.05, 0.02, 0);
    else if (st.pos.x < SHELF) {
      // Off a shelf it comes straight out, all of it.
      const back = (ROOM[tl.props[id].kind] || []).map(([x, y, z, r]) => new Vector3(x, y, z).applyQuaternion(ref.quaternion).x - r);
      clear.set(Math.max(0.1, SHELF - ref.position.x - Math.min(0, ...back)), 0.01, 0);
      slides = Boolean(handle);
      if (slides) clear.y = -SLIDE.down;
    }
  } else {
    const box = propState(tl, st.container, t);
    if (box?.mode !== 'at') return;
    ref.userData = tools[st.container].userData;
    placeTool(ref, st.container, box);
    const turn = ref.quaternion.clone(), [x, y, z, rx = 0, ry = 0, rz = 0] = ridesAt(tl.props[id].kind, st);
    const slot = new Group();
    slot.rotation.set(rx, ry, rz, 'YXZ');
    ref.position.add(new Vector3(x, y, z).applyQuaternion(ref.quaternion));
    ref.quaternion.multiply(slot.quaternion);
    clear.set(...wayOut(tl.props[id].kind, st), 0).applyQuaternion(turn);
  }
  if (handle) ref.position.add(handle.clone().applyQuaternion(ref.quaternion));
  return { center: ref.position, rotation: ref.quaternion, yaw: st.rotY || 0, clear, slides, over: st.mode === 'in', high: !handle || id === 'wrench' };
}

// How far the hand goes from the shoulder before the trunk has to follow. Over the tote the arm is nearly straight by then, or the chest would hang over the tools in it.
const REACH = 0.57, OVER_TOTE = 0.66;
// The trunk starts down before the hand goes, and comes back up well after it has let go.
const LEAD = 0.4, FOLLOW = 0.65;

// To the belt and from it a tool passes beside the hip, not through the chest: a long one further out and back, or its nose would dip into the bench.
const atSide = (yaw, long) => new Vector3(...(long ? [-0.25, 0.26, -0.1] : [-0.15, 0.26, 0.02])).applyAxisAngle(up, yaw);

// Take up the reach through the trunk and knees. Keep each boot planted,
// the elbow bent and both arm segments at their original lengths.
function reach(s, hand, goal, weight, far = REACH) {
  const front = BENCH.z - BENCH.d / 2, cart = Math.abs(s.x - BENCH.x) < BENCH.w / 2 + 0.25 && s.z < front && s.z > front - 0.5;
  const lack = () => { const d = vec(goal).sub(skeleton(s)['shoulder' + hand]); return [d, d.length() - far]; };
  // The back eases into its share before the arm is out straight, and out of it after.
  const soft = 0.05, first = lack()[1], share = first > soft ? first : first < -soft ? 0 : (first + soft) ** 2 / (4 * soft);
  const wanted = first - share * weight;
  if (share <= 0) return;
  // Over a cart, and over the tote on its shelf, the knees have no room: there he bows from the hips.
  const crib = FIX.cribTote, bow = cart ? 1 : (1 - ease(Math.hypot(goal.x - crib.x, (goal.z - crib.z) * 1.4), 0.22, 0.42)) * ease(goal.y, crib.y - 0.1, crib.y);
  for (let i = 0; i < 4; i++) {
    const k = skeleton(s), [d, short] = lack();
    if (short <= wanted) return;
    d.multiplyScalar((short - wanted) / d.length());
    if (cart && !i) {
      // Along the cart the weight goes over onto the nearer foot first.
      const over = clamp(d.x * 1.3, -0.17, 0.17);
      s.x += over;
      continue;
    }
    const forward = d.dot(k.fwdT), right = d.dot(k.rightT), stand = 0.27 * (1 - bow), back = Math.max(0, forward) * 0.12 * bow;
    s.lean += forward * 1.56 + back * 1.8 + Math.max(0, -d.y) * 0.9 * bow;
    s.side += right * 1.6;
    // The seat goes back as the shoulders go forward.
    s.x += d.x * (cart ? 0 : stand) - k.fwd.x * back;
    s.z += d.z * stand - k.fwd.z * back;
    const down = s.crouch - d.y * (1 - bow);
    if (bow < 1) s.crouch = clamp(down, 0, 0.42);
    // What the knees cannot give on the way to the floor, the back does.
    if (down > 0.42) { s.lean += (down - 0.42) * 1.2; s.side += (hand === 'R' ? 1 : -1) * (down - 0.42) * 2.2; }
  }
}

/** An arm folds only so far: when a long thing is drawn out of the tote toward the shoulder, the trunk goes back to make room, in good time. */
const NEAR = 0.37;
function leanAway(s, hand, spot, weight) {
  const k = skeleton(s), d = vec(spot).sub(k['shoulder' + hand]), ahead = d.dot(k.fwd), aside = Math.sqrt(Math.max(0, d.lengthSq() - ahead * ahead));
  const lack = Math.sqrt(Math.max(0, NEAR * NEAR - aside * aside)) - ahead, back = weight * (lack + Math.hypot(lack, 0.03)) / 2;
  s.lean -= back * 1.1;
  s.x -= k.fwd.x * back * 0.45;
  s.z -= k.fwd.z * back * 0.45;
}

/** A palm on the edge of the bench slides along it when the body goes further away than the arm is long. */
function slide(s, side, most = 0.545) {
  const w = s.brace?.[side] || 0;
  if (!w || s.brace.normal.y < 0.9) return;
  const k = skeleton(s), hand = vec(s.hands[side]), d = hand.clone().sub(k['shoulder' + side]), across = d.dot(k.right);
  const left = most * most - d.y * d.y - d.dot(k.fwd) ** 2, room = Math.sqrt((left + Math.hypot(left, 0.04)) / 2), past = Math.abs(across) - room;
  s.hands[side] = hand.addScaledVector(k.right, -Math.sign(across) * w * (past + Math.hypot(past, 0.03)) / 2);
}

/** A box in the hand has its low side toward whoever carries it. */
const facing = (yaw) => new Quaternion().setFromAxisAngle(up, yaw + Math.PI);
/** At the belt a small tool hangs in its loop with its head forward and down, the way the forearm above it points. */
const atBelt = (yaw, kind) => new Quaternion().setFromAxisAngle(up, yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), kind === 'sealgun' ? 1.05 : 0.8));
/** When a tote leaves its shelf to swing round to the side, and when it is over the place it is set down on, as parts of the action. */
const OFF = 0.12, ON = 0.88;
// How long a tote takes on its way from a shelf to the side, from the side onto the cart while still walking up to it, and down to the floor (s).
const AWAY = 1.5, ONTO = 2.6, DOWN = 2;
const CLEAR = 0.39; // metres from the middle of the body to the middle of a tote at the side

/** A resting place seen from the body as it stands at time t, so that a load in the hand turns with its carrier. */
function heldFrom(tl, actor, t, rest) {
  const at = samplePose(tl, actor, t), rel = rest.center.clone().sub(at).setY(0), turn = new Vector3(0, 1, 0);
  return (s) => ({ center: rel.clone().applyAxisAngle(turn, s.yaw - at.yaw).add(new Vector3(s.x, rest.center.y, s.z)), yaw: rest.yaw + s.yaw - at.yaw });
}

/** How far a hand is at the thing it takes or gives: 0 before and after, 1 from the grasp to the release (which comes later than the arrival for what he puts in the pouch as he goes). */
const grasp = (t, { t0, t1, start, end, release = t1 }) => (t < t0 ? ease(t, start, t0) : t >= release ? 1 - ease(t, release, end) : 1);

function transfer(s, t, event, busy) {
  const { side, a, b, t0, t1, start, end, handle, hold, tote, tablet, prep } = event;
  const u = clamp((t - t0) / (t1 - t0), 0, 1);
  const inHand = t >= t0 && t < t1;
  const weight = grasp(t, event);
  const trunk = t < t0 ? ease(t, start - (start < t0 ? LEAD : 0), t0) : t >= t1 ? 1 - ease(t, t1, end + (end > t1 ? FOLLOW : 0)) : 1;
  // Up before it goes across, and down as it swings round to the side: a load at the hip on a bent arm would push
  // the elbow up behind the back. The end that is carried follows the body, which may still be walking.
  const lift = tote && !event.down, live = { center: vec(lift ? toteAt(skeleton(s)) : s.hands[side]), yaw: s.yaw + quarter };
  const far = 0.12 * Boolean(event.deep), move = lift ? (a.rest ? ease(u, OFF, 0.76 + far * 1.7) : ease(u, 0, 0.8)) : ease(u, 0.1, 0.9);
  const [p, q] = lift ? (a.rest ? [u < OFF ? a : event.held(s), live] : [live, u > ON ? b : event.held(s)]) : [a, b];
  const center = p.center.clone().lerp(q.center, move);
  if (lift) {
    // Around the body, not through the hip.
    const polar = (c) => [Math.hypot(c.x - s.x, c.z - s.z), Math.atan2(c.x - s.x, c.z - s.z)], [r0, a0] = polar(p.center), [r1, a1] = polar(q.center);
    const angle = angleLerp(a0, a1, move), r = lerp(r0, r1, move);
    center.x = s.x + r * Math.sin(angle); center.z = s.z + r * Math.cos(angle);
  }
  // Over the tote it turns while it is up there, so that no nose swings into what lies inside; to the belt its nose drops with the hand.
  const rotation = a.rotation.clone().slerp(b.rotation, b.low ? ease(u, 0.5, 0.95) : a.low ? ease(u, 0.05, 0.5) : a.over ? ease(u, 0.2, 0.56) : b.over ? (b.high ? ease(u, 0.26, 0.72) : ease(u, 0.45, 0.81)) : ease(u, 0.1, 0.9));
  if (lift) center.y = lerp(lerp(p.center.y, event.clearance, a.rest ? ease(u, 0, 0.26) : ease(u, 0, 0.36)), q.center.y, a.rest ? ease(u, 0.32 + far, 0.88 + far) : ease(u, 0.8, 1));
  else if (tablet) center.y = lerp(center.y, Math.max(a.center.y, b.center.y, event.clearance), ease(u, 0, 0.47) * (1 - ease(u, 0.53, 1)));
  else if (!tote) {
    // Clear of its place first, then across, then into the next one: three moves that run into each other. Not past the
    // face: what comes from low down stays in front of the chest until the trunk is up.
    const chest = skeleton(s).shoulderC.y - 0.05, below = (y) => (y + chest - Math.hypot(y - chest, 0.03)) / 2;
    const via = (end) => { const at = end.center.clone().add(end.clear || NOWHERE); at.y = end.over ? at.y : Math.max(end.slides ? 0 : end.center.y, below(at.y)); return at; };
    const rise = (end, at) => ease(at.y - end.center.y, 0.2, 0.5);
    const from = via(a), to = via(b), rim = Math.max(a.over ? from.y : 0, b.over ? to.y : 0);
    // Into and out of the tote the three keep further apart.
    const [out, across, near] = rim ? [ease(u, 0, 0.36), ease(u, a.low ? 0.36 : 0.26 + 0.1 * rise(a, from), a.low ? 0.76 : 0.7), ease(u, 0.68, 1)] : [ease(u, 0, 0.42), ease(u, 0.2, 0.8), ease(u, 0.58, 1)];
    if (!a.low) from.y = Math.max(from.y, rim);
    if (!b.low) to.y = Math.max(to.y, rim);
    center.copy(a.center).addScaledVector(from.clone().sub(a.center), out).addScaledVector(to.clone().sub(from), across).addScaledVector(b.center.clone().sub(to), near);
    // A box for the far end of the tote on its shelf passes in front of the uprights first; then it goes in under the board above, and over the bar.
    if (hold && a.rest && b.over && b.center.x < SHELF + 0.4) {
      center.x += (to.x - from.x) * (ease(u, 0.46, 0.76) - across);
      center.y += 0.03 * ease(u, 0.4, 0.6) * (1 - ease(u, 0.72, 0.9));
    }
    // Between belt and tote the long gun is up before it comes over the end of the tote, and down only after.
    if (a.low || b.low) center.y += (to.y - from.y) * ((b.low ? ease(u, 0.52, 0.84) : ease(u, 0.12, 0.44)) - across);
    else if (rim && (a.high || b.high)) center.y += (Math.max(rim, below(rim + OVER)) - rim) * ease(u, 0.24, 0.44) * (1 - ease(u, 0.54, 0.74));
    for (const [end, at, part] of [[a, from, 0.36], [b, to, 0.68]]) if (end.over) leanAway(s, side, at, ease(t, lerp(t0, t1, part) - 0.55, lerp(t0, t1, part) - 0.05) * (1 - ease(t, lerp(t0, t1, part) + 0.08, lerp(t0, t1, part) + 0.65)));
    if (a.slides) center.y += (from.y - a.center.y) * (ease(u, 0.16, 0.48) - out);
    // The nose comes up a little over the edge of a shelf.
    const tip = a.slides ? SLIDE.tip * ease(u, 0.02, 0.36) * (1 - ease(u, 0.4, 0.76)) : 0;
    if (tip) rotation.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1).applyQuaternion(rotation).setY(0).normalize().cross(up), tip));
  }
  // At the belt the hand lets go while he already goes on.
  const gone = b.belt && t >= t1;
  if (gone) { center.copy(s.hands[side]); rotation.copy(b.rotation).premultiply(new Quaternion().setFromAxisAngle(up, s.yaw + quarter - b.yaw)); }
  const through = gone ? 0 : tote || tablet ? (a.rest ? 1 - move : move) : prep ? 1 - move : 1;
  s.handling = Math.max(s.handling || 0, weight * through);
  // An arm with nothing to do goes where its shoulder goes.
  const other = side === 'R' ? 'L' : 'R', from = skeleton(s), free = 1 - (s.typing?.w || 0);
  reach(s, side, center, trunk * through, lerp(REACH, OVER_TOTE, Math.max(a.over ? 1 - ease(u, 0.4, 0.85) : 0, b.over ? ease(u, 0.15, 0.6) : 0)));
  const along = (hand, part) => { s.hands[hand] = vec(s.hands[hand]).add(vec(skeleton(s)['shoulder' + hand]).sub(from['shoulder' + hand]).multiplyScalar(part * free)); };
  along(other, (1 - busy[other]) * (1 - (s.brace?.[other] || 0)));
  // Coming up from the floor so does the hand that has let go.
  if (event.down && !inHand) along(side, 1);
  // Going down to the floor it takes some of the weight, on the knee.
  if (event.down) (s.knee ??= {})[other] = trunk * through;
  // At the shelf the hand is where the thing is; only on the way does it give way to the body.
  const still = Math.max(a.rest ? (t < t0 ? weight : 1 - ease(t, t0, t0 + 0.4)) : 0, b.rest ? (t >= t1 ? weight : ease(t, t1 - 0.4, t1)) : 0);
  if (still) (s.anchor ??= {})[side] = Math.max(s.anchor?.[side] || 0, still);
  if (!weight) return;
  (s.engaged ??= {})[side] = weight;
  // The hand opens on the way to a thing, and once more to let go of it.
  if (!tablet) (s.open ??= {})[side] = Math.max(s.open[side] || 0, inHand ? 1 : ease(weight, 0, 0.7));
  if (gone && !hold) {
    // Until its grip has changed the hand is turned the way it had the tool.
    s.transport = { ...s.transport, [side]: rotation };
    return;
  }
  if (hold) {
    // Over the edge first, then down onto the box; and up again before it goes away.
    const near = ease(weight, 0, 0.85);
    s.hands[side] = vec(s.hands[side]).lerp(center, near).addScaledVector(up.clone().applyQuaternion(rotation), 0.1 * near * (1 - ease(weight, 0.5, 1)));
    (s.box ??= {})[side] = { hold, rotation, w: weight, away: event.away };
  } else if (inHand || !handle) {
    s.hands[side] = vec(s.hands[side]).lerp(center, weight);
    if (tote) s.toteYaw = lerp(p.yaw, q.yaw, move);
    else if (tablet) s.tray = { side, w: weight, flat: a.rest ? 1 - move : move, along: new Vector3(0, 0, -1).applyQuaternion((a.rest ? a : b).rotation) };
    else s.transport = { ...s.transport, [side]: rotation };
  } else {
    // Lift off the handle before sweeping across to the next item.
    center.y += 0.066 * Math.sin(Math.PI * weight);
    (s.release ??= {})[side] = { handle, center, rotation, weight };
    s.grip[side] = lerp(s.grip[side], 1.14, weight);
  }
}

function assemble(s, t, { side, test, t0, finish }) {
  const supporting = ease(t, t0, t0 + 0.55) * (1 - ease(t, test.t1, finish));
  const motor = ease(t, test.t0 - 0.26, test.t0);
  const turn = Math.sin((t - t0) * 9) * (1 - motor);
  const trigger = ease(t, test.t0, test.t0 + 0.08) * (1 - ease(t, test.t1, test.t1 + 0.12));
  const breath = supporting * Math.sin((t - t0) * 1.84);
  // Twist the chuck, then slide the glove back onto the stationary housing
  // before testing the motor. Keep the chuck clear while it spins.
  s.cradleZ = 0.075 - 0.057 * motor;
  s.cradleRoll = 0.235 * turn * supporting;
  s.lean += 0.011 * breath + 0.009 * supporting * turn;
  s.side += 0.012 * breath;
  s.hands[side].y += supporting * (0.004 * turn + trigger * (0.004 + 0.0008 * Math.sin(t * 56))) + 0.004 * breath;
  const chuck = vec(s.hands[side]).add(new Vector3(0, 0.088, 0.204));
  s.look = vec(s.look).lerp(chuck, supporting);
}

export function buildHandling(tl, tools) {
  const events = [];
  const runs = (tl.loops ?? []).filter(l => /^(drill|driver)(-test)?$/.test(l.kind));
  const base = (actor, side, t) => {
    const s = samplePose(tl, actor, t);
    return { center: vec(s.hands[side]), rotation: new Quaternion().setFromAxisAngle(up, s.yaw), yaw: s.yaw + quarter };
  };
  /** How a thing is held where it comes from the belt or goes there. */
  const atHip = (actor, side, t, id, hold) => { const { hands, yaw } = samplePose(tl, actor, t); return { center: vec(hands[side]), rotation: hold ? facing(yaw) : atBelt(yaw, id), yaw: yaw + quarter, clear: atSide(yaw, id === 'sealgun'), belt: true, low: id === 'sealgun' }; };
  // Whether a box stands with its front away from whoever takes it. (What comes out of a drawer, or goes into a hand, has it toward them.)
  const front = (rest, actor, t) => { const { yaw } = samplePose(tl, actor, t); return new Vector3(0, 0, 1).applyQuaternion(rest.rotation).dot(new Vector3(Math.sin(yaw), 0, Math.cos(yaw))) > 0.5; };
  for (const [id, { keys, kind }] of Object.entries(tl.props)) {
    for (const [i, key] of keys.entries()) {
      if (key.mode !== 'hand' || !Number.isFinite(key.t)) continue;
      const { actor, hand: side, t: t0 } = key;
      const next = keys[i + 1];
      const { handle, hold } = tools[id].userData;
      const a = restFrame(tl, tools, id, keys[i - 1], t0), b = restFrame(tl, tools, id, next, next?.t);
      if (!(a || b)) continue;
      // A drill or driver that is put together and tried first stays in the hand until the work is done.
      const tried = tl.loops.some((l) => l.kind === id + '-test' && l.t0 > t0 && l.t0 < (next?.t ?? Infinity));
      if (next?.mode === 'pouch' && a && !tried) {
        // From the tote or the bench to the belt; what goes along on a walk is there before it starts.
        const seg = tl.actors[actor].segs.find((g) => g.kind !== 'walk' && t0 >= g.t0 && t0 < g.t1), last = Math.min(next.t, seg?.t1 ?? next.t);
        events.push({ actor, side, a: { ...a, rest: true }, b: atHip(actor, side, last - 1e-3, id, hold), t0, t1: last, handle, prep: false, hold: HOLDS[hold], away: false, start: t0 - 0.45, release: next.t, end: next.t + 0.35, tote: false, tablet: false });
        continue;
      }
      const own = [keys[i - 1]?.mode === 'at' && a, next?.mode === 'at' && b].find(Boolean);
      const stage = (from, to, start, end, { peak, prep = false } = {}) => {
        if (hold && !from.rest) from.rotation = facing(from.yaw - quarter);
        events.push({ actor, side, a: from, b: to, t0: start, t1: end, handle, prep, hold: HOLDS[hold], away: Boolean(own && front(own, actor, t0)),
          start: start - (from.rest || !a ? 0.55 : 0), end: end + (to.rest ? (to.floor ? 0.85 : 0.45) : 0),
          clearance: peak, down: to.floor, tote: id === 'tote', tablet: kind === 'tablet' });
      };
      if (a) a.rest = true;
      if (b) b.rest = true;
      if (b) b.floor = next.pos === FIX.kioskFloor;
      if (id === 'tote' || kind === 'tablet') {
        // The carry bar meets the palm at both ends of a walk. Do not
        // interpolate across the intervening walking segment.
        const [take, give] = kind === 'tablet' ? [0.95, 0.95] : [AWAY, b?.floor ? DOWN : ONTO];
        const load = (from, to, start, last, rest, at) => {
          stage(from, to, start, start + last, { peak: rest.center.y + 0.055 });
          // From the shelf in the crib it has further to go before it may come down.
          Object.assign(events.at(-1), { held: heldFrom(tl, actor, start + at * last, rest), deep: rest === a && keys[i - 1].pos === FIX.cribTote });
        };
        if (a) load(a, base(actor, side, t0 + take), t0, take, a, OFF);
        if (b) load(base(actor, side, next.t - give), b, next.t - give, give, b, ON);
        continue;
      }
      if (b) {
        const belt = !a && keys[i - 1]?.mode === 'pouch' && atHip(actor, side, t0, id, hold);
        stage(a || belt || base(actor, side, t0), b, t0, next.t);
      } else if (a) {
        const seg = tl.actors[actor].segs.find(g => g.params?.assemble && t0 >= g.t0 && t0 < g.t1);
        if (!seg) continue;
        const [begin, stop] = seg.params.assemble.map(offset => seg.t0 + offset);
        const test = tl.loops.find(l => l.kind === id + '-test' && l.t0 >= begin && l.t1 <= stop);
        const ready = begin + 0.55;
        stage(a, base(actor, side, ready), t0, ready, { prep: true });
        if (test) events.push({ actor, side, start: begin, end: stop, t0: begin, finish: stop, test });
      }
    }
  }
  return (s, actor, t) => {
    // Finger travel follows the same trigger windows as sound and bit rotation.
    // Take up slack just before start, unload the glove just after stop.
    if (actor === tl.primary) {
      s.pressure = 0;
      s.triggerReach = 0;
      for (const { t0, t1 } of runs) {
        // Slide onto the trigger before pressing it. Return to a carrying
        // grip before handing the tool off, so the index does not snap open.
        const reach = ease(t, t0 - 1.7, t0 - 1) * (1 - ease(t, t1 + 1, t1 + 1.7));
        s.triggerReach = Math.max(s.triggerReach, reach);
        if (t >= t0 - 0.15 && t <= t1 + 0.18) {
          s.pressure = Math.max(s.pressure, ease(t, t0 - 0.15, t0) * (1 - ease(t, t1, t1 + 0.18)));
        }
      }
    }
    const load = tl.props.tote && propState(tl, 'tote', t);
    if (load?.mode === 'hand' && load.actor === actor) {
      // Between two poses, in a quick turn above all, the tote still goes round the hip and not through it.
      const h = s.hands[load.hand], x = h.x - s.x, z = h.z - s.z, r = Math.hypot(x, z), out = (r + CLEAR + Math.sqrt((r - CLEAR) ** 2 + 4e-4)) / 2 / Math.max(r, 1e-3);
      s.hands[load.hand] = { x: s.x + x * out, y: h.y, z: s.z + z * out };
    }
    const now = events.filter((e) => e.actor === actor && t >= e.start - LEAD && t < e.end + FOLLOW), busy = { L: 0, R: 0 };
    for (const event of now) if (!event.test) busy[event.side] = Math.max(busy[event.side], grasp(t, event));
    for (const side of ['L', 'R']) {
      // On a walk, too, a box is held by its wall and level.
      const hold = s.inHand?.boxes?.[side];
      if (hold) (s.box ??= {})[side] = { hold: HOLDS[hold], rotation: facing(s.yaw), w: 1, away: false };
    }
    for (const event of now) {
      if (event.test && (t < event.start || t >= event.end)) continue;
      if (event.test) assemble(s, t, event);
      else transfer(s, t, event, busy);
    }
    // Where a thing lies it lies: how far each hand is from there, and free to lift it over an edge.
    s.away = Object.fromEntries(['L', 'R'].map((side) => [side, Math.min(1, ...now.flatMap((e) => (e.side === side && !e.test ? [e.a, e.b] : [])).map((q) => (q.rest ? ease(vec(s.hands[side]).distanceTo(q.center), 0.02, 0.08) : 1)))]));
    for (const side of ['L', 'R']) slide(s, side);
  };
}
