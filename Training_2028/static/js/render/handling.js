/**
 * Stage tool transfers from the compiled prop keys. A prop changes owners on the
 * study tick. The hand approaches the actual handle, then takes its weight.
 * Only pose samples are modified, so the same frame works after a backward seek.
 */
import { Group, MathUtils, Quaternion, Vector3 } from '../../vendor/three.min.js';
import { FIX } from '../core/layout.js';
import { propState, samplePose, skeleton } from '../core/poses.js';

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
  const k = skeleton(s);
  const d = vec(goal).sub(k['shoulder' + hand]);
  const length = d.length();
  if (length <= REACH) return;
  d.multiplyScalar(weight * (1 - REACH / length));
  const forward = d.dot(k.fwdT), right = d.dot(k.rightT);
  s.lean += forward * 1.56;
  s.side += right * 1.6;
  s.x += d.x * 0.27;
  s.z += d.z * 0.27;
  const down = s.crouch - d.y;
  s.crouch = clamp(down, 0, 0.42);
  // What the knees cannot give on the way to the floor, the back does.
  if (down > 0.42) { s.lean += (down - 0.42) * 1.2; s.side += (hand === 'R' ? 1 : -1) * (down - 0.42) * 2.2; }
}

function transfer(s, t, event) {
  const { side, a, b, t0, t1, start, end, handle, tote, tablet, prep } = event;
  const u = clamp((t - t0) / (t1 - t0), 0, 1);
  const inHand = t >= t0 && t < t1;
  const weight = t < t0 ? ease(t, start, t0) : t >= t1 ? 1 - ease(t, t1, end) : 1;
  const trunk = t < t0 ? ease(t, start - (start < t0 ? LEAD : 0), t0) : t >= t1 ? 1 - ease(t, t1, end + (end > t1 ? FOLLOW : 0)) : 1;
  const move = ease(u, 0.1, 0.9);
  const center = a.center.clone().lerp(b.center, move);
  // A short acceleration and deceleration leave most of the transfer for
  // rolling a side-lying tool, even on the shortest stow actions.
  const edge = 0.14;
  const tail = Math.min(u, 1 - u);
  const turn = (tail < edge ? tail * tail / (2 * edge) : tail - edge / 2) / (1 - edge);
  const rotation = a.rotation.clone().slerp(b.rotation, u < 0.5 ? turn : 1 - turn);
  // Clear the cart and tote rim before moving laterally.
  const arc = event.down ? 0 : ease(u, 0, 0.47) * (1 - ease(u, 0.53, 1));
  const peak = Math.max(a.center.y, b.center.y, event.clearance);
  center.y = lerp(center.y, peak, arc);
  const through = tote || tablet ? (a.rest ? 1 - move : move) : prep ? 1 - move : 1;
  s.handling = Math.max(s.handling || 0, weight * through);
  reach(s, side, center, trunk * through);
  if (event.down) {
    // Going down to the floor the free hand comes along, over the thigh.
    const other = side === 'R' ? 'L' : 'R', k = skeleton(s), knee = vec(k['shoulder' + other]).addScaledVector(up, -0.46).addScaledVector(vec(k.fwdT), 0.2);
    s.hands[other] = vec(s.hands[other]).lerp(knee, trunk * through);
  }
  if (!weight) return;
  if (inHand || !handle) {
    s.hands[side] = vec(s.hands[side]).lerp(center, weight);
    if (tote) s.toteYaw = lerp(a.yaw, b.yaw, move);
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
          start: start - (from.rest || !a ? 0.55 : 0), end: end + (to.rest ? 0.45 : 0),
          clearance: peak, down: to.floor, tote: id === 'tote', tablet: kind === 'tablet' });
      };
      if (a) a.rest = true;
      if (b) b.rest = true;
      if (b) b.floor = next.pos === FIX.kioskFloor;
      if (id === 'tote' || kind === 'tablet') {
        // The carry bar meets the palm at both ends of a walk. Do not
        // interpolate across the intervening walking segment.
        const hold = kind === 'tablet' ? 0.95 : b?.floor ? 1.6 : 0.72;
        if (a) stage({ ...a, yaw: 0 }, base(actor, side, t0 + hold), t0, t0 + hold, a.center.y + 0.055);
        if (b) stage(base(actor, side, next.t - hold), { ...b, yaw: 0 }, next.t - hold, next.t, b.center.y + 0.055);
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
    for (const event of events) {
      if (event.actor !== actor || t < event.start - LEAD || t >= event.end + FOLLOW) continue;
      if (event.test && (t < event.start || t >= event.end)) continue;
      if (event.test) assemble(s, t, event);
      else transfer(s, t, event);
    }
  };
}
