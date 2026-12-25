/**
 * Stage tool transfers from the compiled prop keys. A prop changes owners on the
 * study tick. The hand approaches the actual handle, then takes its weight.
 * Only pose samples are modified, so the same frame works after a backward seek.
 */
import { Group, MathUtils, Quaternion, Vector3 } from '../../vendor/three.min.js';
import { BENCH, FIX } from '../core/layout.js';
import { propState, samplePose, skeleton, toteAt } from '../core/poses.js';
import { angleLerp } from '../core/vec.js';

const { clamp, smoothstep: ease, lerp } = MathUtils;
const up = new Vector3(0, 1, 0);
const vec = p => new Vector3().copy(p);
const quarter = Math.PI / 2;

// Both the static prop and the moving glove use this exact frame.
export function placeTool(mesh, id, st) {
  const rest = mesh.userData.rest || { y: 0 };
  mesh.position.copy(st.pos);
  if (st.pos === FIX.shadow[id]) {
    mesh.rotation.set(0, 0, id === 'wrench' ? 0 : quarter);
    return;
  }
  mesh.position.y += rest.y;
  const right = id === 'drill' || id === 'driver';
  // Turn the grip toward the picking hand, with the palm above the shelf.
  const yaw = st.pos === FIX.cribShelf[id] && right ? -quarter : st.rotY || 0;
  mesh.rotation.set(rest.rx || 0, yaw, right ? -quarter : rest.rz || 0, 'YXZ');
}

function restFrame(tl, tools, slots, id, st, t) {
  if (!st || (st.mode !== 'at' && st.mode !== 'in')) return;
  const ref = new Group();
  if (st.mode === 'at') {
    ref.userData = tools[id].userData;
    placeTool(ref, id, st);
  } else {
    const box = propState(tl, st.container, t);
    if (box?.mode !== 'at') return;
    ref.userData = tools[st.container].userData;
    placeTool(ref, st.container, box);
    const [x, y, z, rx = 0, ry = 0, rz = 0] = slots[tl.props[id].kind] || [0, -0.12, 0];
    const slot = new Group();
    slot.rotation.set(rx, ry, rz, 'YXZ');
    ref.position.add(new Vector3(x, y, z).applyQuaternion(ref.quaternion));
    ref.quaternion.multiply(slot.quaternion);
  }
  const handle = tools[id].userData.handle;
  if (handle) ref.position.add(handle.clone().applyQuaternion(ref.quaternion));
  if (id === 'tote') ref.position.y += 0.01;
  return { center: ref.position, rotation: ref.quaternion };
}

// How far the hand goes from the shoulder before the trunk has to follow.
const REACH = 0.52;
// The trunk starts down before the hand goes, and comes back up well after it has let go.
const LEAD = 0.4, FOLLOW = 0.65;

// Take up the reach through the trunk and knees. Keep each boot planted,
// the elbow bent and both arm segments at their original lengths.
function reach(s, hand, goal, weight) {
  const front = BENCH.z - BENCH.d / 2, cart = Math.abs(s.x - BENCH.x) < BENCH.w / 2 + 0.25 && s.z < front && s.z > front - 0.5;
  const lack = () => { const d = vec(goal).sub(skeleton(s)['shoulder' + hand]); return [d, d.length() - (cart ? 0.555 : REACH)]; };
  // The back eases into its share before the arm is out straight, and out of it after.
  const soft = 0.05, first = lack()[1], share = !cart || first > soft ? first : first < -soft ? 0 : (first + soft) ** 2 / (4 * soft);
  const wanted = first - share * weight;
  if (share <= 0) return;
  for (let i = 0; i < (cart ? 4 : 1); i++) {
    const k = skeleton(s), [d, short] = lack();
    if (short <= wanted) return;
    d.multiplyScalar((short - wanted) / d.length());
    if (cart && !i) {
      // Along the cart the weight goes over onto the nearer foot first.
      const over = clamp(d.x * 1.3, -0.17, 0.17);
      s.x += over;
      continue;
    }
    const forward = d.dot(k.fwdT), right = d.dot(k.rightT);
    s.lean += forward * 1.56;
    s.side += right * 1.6;
    if (!cart) s.x += d.x * 0.27;
    if (cart) {
      // The knees would meet the drawers: bow from the hips instead and let the seat go back.
      const back = Math.max(0, forward) * 0.12;
      s.z -= back;
      s.lean += back * 1.8 + Math.max(0, -d.y) * 0.9;
      continue;
    }
    s.z += d.z * 0.27;
    const down = s.crouch - d.y;
    s.crouch = clamp(down, 0, 0.42);
    // What the knees cannot give on the way to the floor, the back does.
    if (down > 0.42) { s.lean += (down - 0.42) * 1.2; s.side += (hand === 'R' ? 1 : -1) * (down - 0.42) * 2.2; }
  }
}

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

/** How far a hand is at the thing it takes or gives: 0 before and after, 1 from the grasp to the release. */
const grasp = (t, { t0, t1, start, end }) => (t < t0 ? ease(t, start, t0) : t >= t1 ? 1 - ease(t, t1, end) : 1);

function transfer(s, t, event, busy) {
  const { side, a, b, t0, t1, start, end, handle, tote, tablet, prep } = event;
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
  // A short acceleration and deceleration leave most of the transfer for
  // rolling a side-lying tool, even on the shortest stow actions.
  const edge = 0.14;
  const tail = Math.min(u, 1 - u);
  const turn = (tail < edge ? tail * tail / (2 * edge) : tail - edge / 2) / (1 - edge);
  const rotation = a.rotation.clone().slerp(b.rotation, u < 0.5 ? turn : 1 - turn);
  // Clear the cart and tote rim before moving laterally.
  const arc = event.down ? 0 : ease(u, 0, 0.47) * (1 - ease(u, 0.53, 1));
  // Over the rim, but not past the face: what comes from low down stays in front of the chest until the trunk is up.
  const chest = skeleton(s).shoulderC.y - 0.05, over = (event.clearance + chest - Math.hypot(event.clearance - chest, 0.03)) / 2;
  const peak = Math.max(a.center.y, b.center.y, over);
  center.y = lift ? lerp(lerp(p.center.y, event.clearance, a.rest ? ease(u, 0, 0.26) : ease(u, 0, 0.36)), q.center.y, a.rest ? ease(u, 0.32 + far, 0.88 + far) : ease(u, 0.8, 1)) : lerp(center.y, peak, arc);
  const through = tote || tablet ? (a.rest ? 1 - move : move) : prep ? 1 - move : 1;
  s.handling = Math.max(s.handling || 0, weight * through);
  // An arm with nothing to do goes where its shoulder goes.
  const other = side === 'R' ? 'L' : 'R', from = skeleton(s), free = 1 - (s.typing?.w || 0);
  reach(s, side, center, trunk * through);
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
  if (inHand || !handle) {
    s.hands[side] = vec(s.hands[side]).lerp(center, weight);
    if (tote) s.toteYaw = lerp(p.yaw, q.yaw, move);
    else if (tablet) s.tray = { side, w: weight, flat: a.rest ? 1 - move : move, along: new Vector3(0, 0, -1).applyQuaternion((a.rest ? a : b).rotation) };
    else (s.transport ??= {})[side] = rotation;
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

export function buildHandling(tl, tools, slots) {
  const events = [];
  const base = (actor, side, t) => {
    const s = samplePose(tl, actor, t);
    return { center: vec(s.hands[side]), rotation: new Quaternion().setFromAxisAngle(up, s.yaw), yaw: s.yaw + quarter };
  };
  for (const [id, { keys, kind }] of Object.entries(tl.props)) {
    for (const [i, key] of keys.entries()) {
      if (key.mode !== 'hand' || !Number.isFinite(key.t)) continue;
      const { actor, hand: side, t: t0 } = key;
      const next = keys[i + 1];
      const a = restFrame(tl, tools, slots, id, keys[i - 1], t0);
      const b = restFrame(tl, tools, slots, id, next, next?.t);
      if (!(a || b)) continue;
      const handle = tools[id].userData.handle;
      const stage = (from, to, start, end, peak, prep = false) => {
        events.push({ actor, side, a: from, b: to, t0: start, t1: end, handle, prep,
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
          stage(from, to, start, start + last, rest.center.y + 0.055);
          // From the shelf in the crib it has further to go before it may come down.
          Object.assign(events.at(-1), { held: heldFrom(tl, actor, start + at * last, { ...rest, yaw: 0 }), deep: rest === a && keys[i - 1].pos === FIX.cribTote });
        };
        if (a) load({ ...a, yaw: 0 }, base(actor, side, t0 + take), t0, take, a, OFF);
        if (b) load(base(actor, side, next.t - give), { ...b, yaw: 0 }, next.t - give, give, b, ON);
        continue;
      }
      if (b) {
        const rim = Math.max(keys[i - 1].mode === 'in' ? a.center.y : 0, next.mode === 'in' ? b.center.y : 0);
        stage(a || base(actor, side, t0), b, t0, next.t, rim + 0.31);
      } else if (a) {
        const seg = tl.actors[actor].segs.find(g => g.params?.assemble && t0 >= g.t0 && t0 < g.t1);
        if (!seg) continue;
        const [begin, stop] = seg.params.assemble.map(offset => seg.t0 + offset);
        const test = tl.loops.find(l => l.kind === id + '-test' && l.t0 >= begin && l.t1 <= stop);
        const ready = begin + 0.55;
        stage(a, base(actor, side, ready), t0, ready, a.center.y + 0.15, true);
        if (test) events.push({ actor, side, start: begin, end: stop, t0: begin, finish: stop, test });
      }
    }
  }
  return (s, actor, t) => {
    const load = tl.props.tote && propState(tl, 'tote', t);
    if (load?.mode === 'hand' && load.actor === actor) {
      // Between two poses, in a quick turn above all, the tote still goes round the hip and not through it.
      const h = s.hands[load.hand], x = h.x - s.x, z = h.z - s.z, r = Math.hypot(x, z), out = (r + CLEAR + Math.sqrt((r - CLEAR) ** 2 + 4e-4)) / 2 / Math.max(r, 1e-3);
      s.hands[load.hand] = { x: s.x + x * out, y: h.y, z: s.z + z * out };
    }
    const now = events.filter((e) => e.actor === actor && t >= e.start - LEAD && t < e.end + FOLLOW), busy = { L: 0, R: 0 };
    for (const event of now) if (!event.test) busy[event.side] = Math.max(busy[event.side], grasp(t, event));
    for (const event of now) {
      if (event.test && (t < event.start || t >= event.end)) continue;
      if (event.test) assemble(s, t, event);
      else transfer(s, t, event, busy);
    }
  };
}
