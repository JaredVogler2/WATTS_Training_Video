/**
 * Character pose sampling — a pure function of (timeline, actor, t).
 *
 * A pose sample is a small set of world-space targets: root position and yaw, crouch, torso lean
 * and twist, both feet, both hands and a head look-at point. The renderer turns those into limbs
 * with two-bone IK. Because nothing here is stateful, the player can seek, scrub, rewind or run at
 * any speed and always show exactly the same frame for a given time.
 */
import {
  v3, add, sub, mul, madd, lerp, norm, cross, dot, dist, UP, clamp, smooth, lerpN, fwdOf, rightOf,
  angleLerp, arcLerp, bell, keyArc, keyLerp, keyLerpN, wobble,
} from './vec.js';
import { HANDRAIL, LEDGES, MOUSE, groundHeight, holePoint, fastenerOffset, fuselageArcPoint, FUSELAGE, WORKPIECES, PART_FACE, FIX, BENCH } from './layout.js';
import { sampleGait } from './gait.js';

export const BODY = {
  hip: 0.992, // pelvis center above the ground when standing tall, in work boots
  spine: 0.5, // pelvis → shoulder line
  neck: 0.58,
  head: 0.71, // pelvis → head center
  shoulderHalf: 0.19,
  hipHalf: 0.095,
  upperArm: 0.29,
  foreArm: 0.29, // elbow → palm center
  elbowToWrist: 0.27, // elbow → wrist joint for a closed grip
  thigh: 0.45,
  shin: 0.44,
  ankle: 0.098, // includes the boot sole
  stance: 0.11, // half distance between the feet
};

const BLEND = 0.4; // seconds to blend from the previous segment's final pose
// Grip-to-tip lengths of the tools as modelled (scripts/build/props.py).
const TOOL = { drill: 0.3, wrench: 0.15, sealgun: 0.37, flashlight: 0.4, driver: 0.27, cutter: 0.2 };

// ── Skeleton forward kinematics (shared with the renderer) ───────────────────

/** Joint positions implied by a sample's body parameters (everything except the limbs). */
export function skeleton(s) {
  const fwd = fwdOf(s.yaw);
  const tyaw = s.yaw + (s.twist || 0);
  const fwdT = fwdOf(tyaw);
  const rightT = rightOf(tyaw);
  const lean = s.lean || 0;
  const side = s.side || 0; // sideways lean (+ = toward the right)
  let spineDir = add(mul(UP, Math.cos(lean)), mul(fwdT, Math.sin(lean)));
  spineDir = norm(madd(spineDir, rightT, Math.sin(side)));
  const pelvis = v3(s.x, s.y + BODY.hip - (s.crouch || 0) + (s.bob || 0) - (s.sink || 0), s.z);
  const chestC = madd(pelvis, spineDir, BODY.spine);
  const right = rightOf(s.yaw);
  const hipRight = rightOf(s.yaw + (s.hipYaw || 0));
  const roll = s.hipRoll || 0;
  const hipAxis = madd(mul(hipRight, Math.cos(roll)), UP, Math.sin(roll));
  return {
    fwd, fwdT, rightT, right, spineDir, pelvis,
    chest: madd(pelvis, spineDir, BODY.spine * 0.62),
    shoulderC: chestC,
    shoulderL: madd(chestC, rightT, -BODY.shoulderHalf),
    shoulderR: madd(chestC, rightT, BODY.shoulderHalf),
    neck: madd(pelvis, spineDir, BODY.neck),
    head: madd(pelvis, spineDir, BODY.head),
    hipL: madd(madd(pelvis, hipAxis, -BODY.hipHalf), UP, -0.04),
    hipR: madd(madd(pelvis, hipAxis, BODY.hipHalf), UP, -0.04),
  };
}

function base(x, z, yaw) {
  const y = groundHeight(x, z);
  return {
    x, y, z, yaw, crouch: 0, lean: 0.04, twist: 0, side: 0, bob: 0,
    feet: stanceFeet(x, y, z, yaw),
    hands: { L: null, R: null },
    look: null,
    grip: { L: 0, R: 0 },
    tool: { L: null, R: null },
  };
}

function stanceFeet(x, y, z, yaw, width = BODY.stance, toe = 0.02) {
  const r = rightOf(yaw);
  const f = fwdOf(yaw);
  return {
    L: v3(x - r.x * width + f.x * toe, y, z - r.z * width + f.z * toe),
    R: v3(x + r.x * width - f.x * toe, y, z + r.z * width - f.z * toe),
  };
}

/** How far a hand hangs loose at the side (1) rather than being on its way somewhere (0), and where it is in its swing. */
export function hanging(s, side, k = skeleton(s)) {
  const p = sub(s.hands[side], k['shoulder' + side]), sign = side === 'L' ? -1 : 1;
  const ahead = p.x * k.fwdT.x + p.z * k.fwdT.z, out = sign * (p.x * k.rightT.x + p.z * k.rightT.z);
  const swing = clamp((ahead - 0.05) / 0.19, -1, 1);
  const off = Math.hypot(ahead - 0.05 - 0.19 * swing, out - 0.035, p.y + 0.56 - swing * swing * 0.035 - swing * 0.019);
  // A closed hand has business there: something in it, or in the pouch it is reaching into.
  return { w: (1 - smooth((off - 0.02) / 0.12)) * (1 - smooth(((s.grip[side] || 0) - 0.3) / 0.35)), swing };
}

/** Where an empty hand hangs, and how far it has swung out in front (1) or behind (-1). */
function hangAt(k, side, swing = 0) {
  const p = madd(madd(madd(k['shoulder' + side], UP, -0.56), k.fwdT, 0.05 + swing * 0.19), k.rightT, (side === 'L' ? -1 : 1) * 0.035);
  p.y += swing * swing * 0.035 + swing * 0.019;
  return p;
}
const CUPPED = 0.21;

/** Fill unset hands with a relaxed hanging position (plus optional walk swing). */
function relaxHands(s, swingL = 0, swingR = 0) {
  const k = skeleton(s);
  // Slightly cupped fingers on a free hand. Keep every existing grip.
  for (const side of ['L', 'R']) {
    if (s.hands[side]) continue;
    const swing = side === 'L' ? swingL : swingR;
    s.hands[side] = hangAt(k, side, swing);
    s.grip[side] ||= CUPPED + 0.035 * swing;
  }
  return s;
}

/** Point in front of the body: right (x), up (y, from ground) and forward (z) in the body frame. */
function bodyPoint(s, rx, uy, fz, useTwist = false) {
  const yaw = useTwist ? s.yaw + (s.twist || 0) : s.yaw;
  const f = fwdOf(yaw);
  const r = rightOf(yaw);
  return v3(s.x + r.x * rx + f.x * fz, s.y + uy, s.z + r.z * rx + f.z * fz);
}

function lookAhead(s, far = 3, h = 1.5) {
  return bodyPoint(s, 0, h, far);
}

/** Lean and crouch so the torso approaches a hand target that is low or far in front. */
function reachBody(s, target, { maxLean = 0.5, easy = 0.35 } = {}) {
  const k = skeleton(s);
  const d = sub(target, k.shoulderC);
  const fwdDist = dot(d, k.fwd);
  const below = -d.y;
  s.lean = clamp(0.06 + Math.max(0, fwdDist - easy) * 0.9 + Math.max(0, below - 0.45) * 0.55, 0, maxLean);
  s.crouch = clamp(Math.max(0, below - 0.75) * 0.6, 0, 0.32);
  const lateral = dot(d, k.right);
  s.twist = clamp(-Math.atan2(lateral, Math.max(0.25, fwdDist)) * 0.45, -0.5, 0.5);
}

/** Shift the root along keys (local offsets), with little lifted steps while it moves. */
function shuffle(s, keys, tau) {
  if (!keys || keys.length < 2) return;
  const off = keyLerp(keys, tau);
  s.x += off.x;
  s.z += off.z;
  s.y = groundHeight(s.x, s.z);
  s.feet = stanceFeet(s.x, s.y, s.z, s.yaw);

  // Lead with the foot nearest the destination. Bring the other foot in
  // after the weight transfer, with both feet settled at each work stop.
  const i = keys.findIndex((key) => key.t > tau);
  if (i < 1) return;
  const a = keys[i - 1], b = keys[i];
  const delta = sub(b.p, a.p);
  const distance = Math.hypot(delta.x, delta.z);
  if (distance < 1e-6) return;
  const pairs = Math.ceil(distance / 0.56);
  const progress = (tau - a.t) / (b.t - a.t) * pairs;
  const step = Math.floor(progress);
  const u = progress - step;
  const lead = dot(delta, rightOf(s.yaw)) > 0 ? 'R' : 'L';
  for (const side of ['L', 'R']) {
    const f = smooth(2 * u - (side === lead ? 0 : 1));
    const shift = lerpN(smooth(step / pairs), smooth((step + 1) / pairs), f);
    const foot = madd(s.feet[side], delta, shift - smooth(progress / pairs));
    foot.y += Math.min(0.055, distance * 0.18) * Math.sin(Math.PI * f);
    s.feet[side] = foot;
  }
}

/** Find the schedule item active at tau and its 0..1 progress. */
function itemAt(items, tau) {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (tau < it.t1 || i === items.length - 1) return { it, i, u: clamp((tau - it.t0) / Math.max(1e-6, it.t1 - it.t0), 0, 1) };
  }
  return null;
}

function breathe(s, tau, seed = 0) {
  s.lean += Math.sin(tau * 1.6 + seed) * 0.008;
  s.twist += wobble(tau * 0.25, seed) * 0.03;
}

/**
 * Nobody stands on both legs alike for long. The weight goes to one side, that hip rises and the shoulder over
 * it drops, the other knee gives; every ten seconds or so it changes over. Level again before the first step.
 */
/** Where the fist hangs with a tote: a box this wide only clears the thigh with the arm held out. */
export const toteAt = (k) => madd(madd(madd(k.shoulderR, UP, -0.52), k.rightT, 0.21), k.fwdT, 0.025);

/** Where a hand tool hangs in the fist: with room between it and the belt, especially during turns. */
const toolAt = (k) => madd(madd(madd(k.shoulderR, UP, -0.52), k.rightT, 0.097), k.fwdT, 0.09);

/** Where a tablet is held to be read. */
const tabletAt = (s, k = skeleton(s)) => madd(madd(madd(k.shoulderC, UP, -0.29), k.fwdT, 0.335), k.rightT, -0.08);

/** Which fingers are down on a key, 0..1 each: a few strokes a second, one finger at a time. */
function keystrokes(tau, side, busy) {
  const out = [0, 0, 0, 0];
  if (!busy) return out;
  for (let n = 0; n < 2; n++) {
    const q = tau * 2.9 + side * 0.53 + n * 0.5, i = Math.floor(q), h = Math.abs(Math.sin(i * 12.9898 + side * 78.233 + n * 37.7) * 43758.5453) % 1;
    if (h < 0.85) out[Math.floor(h / 0.85 * 4)] = Math.max(out[Math.floor(h / 0.85 * 4)], Math.sin(Math.PI * clamp((q - i) * 1.7, 0, 1)));
  }
  return out;
}

/** The right hand on the mouse: where the palm is, and how it lies. */
function mouseHand() {
  const { ahead, up } = FIX.mouse, c = Math.cos(MOUSE.slope), n = Math.sin(MOUSE.slope), wrist = madd(madd(FIX.mouse, ahead, -MOUSE.ahead), up, MOUSE.wrist);
  const along = madd(mul(ahead, c), up, n);
  return { along, normal: madd(mul(ahead, n), up, -c), center: madd(wrist, along, 0.0894) };
}

/** Hips back from a tray or a cart while the boots stay where they are, eased in and out over a stay. */
function leanBack(s, by, tau, dur) {
  const f = fwdOf(s.yaw), w = by * smooth(tau / 0.7) * smooth((dur - tau - 0.44) / 0.6);
  s.x -= f.x * w; s.z -= f.z * w;
}

function atEase(s, tau, dur, seed = 0, amount = 1) {
  const cyc = 10.5 + 1.7 * Math.sin(seed * 2.7), q = (tau + 6.1 + seed * 3.7) / cyc, i = Math.floor(q), into = (q - i) * cyc;
  const size = (n) => (n % 2 ? 1 : -1) * (0.8 + 0.2 * Math.sin(n * 5.1 + seed));
  const shift = lerpN(size(i - 1), size(i), smooth(into / 1.5)) * amount * smooth(tau / 1.8) * smooth((dur - tau - 0.5) / 1.1);
  const r = rightOf(s.yaw), sway = 0.0035 * Math.sin(tau * 0.83 + seed) + 0.0022 * Math.sin(tau * 1.71 + 2 * seed);
  s.x += r.x * (0.046 * shift + sway); s.z += r.z * (0.046 * shift + sway);
  s.hipRoll = 0.082 * shift;
  s.hipYaw = -0.05 * shift;
  s.side += 0.04 * shift;
  s.twist += 0.03 * shift;
  s.bob -= 0.004 * Math.abs(shift);
}

/**
 * What a waiting person does with empty hands: folds the arms, looks at the watch, rests the hands on the belt.
 * Each gesture gives a place for the hand, the way fingers and palm face, and where the elbow points.
 */
function passTime(s, tau, phase, look, left, slow = 1) {
  const k = skeleton(s), cyc = (tau + phase) % (13 * slow), take = 0.7 * slow ** 0.4;
  // No two rounds alike: every other one has no look at the watch, and sometimes only one hand goes to the belt.
  const round = Math.floor((tau + phase) / (13 * slow)), often = (n, of) => (round % of === n ? 0 : 1);
  const gate = smooth(tau / 0.8) * smooth((left - 0.1) / 0.8);
  const span = (a, b, late = 0, early = 0) => smooth((cyc - a * slow - late) / take) * (1 - smooth((cyc - b * slow + take + early) / take)) * gate;
  const at = (x, y, z) => madd(madd(madd(k.shoulderC, k.spineDir, y), k.rightT, x), k.fwdT, z);
  const dir = (x, y, z) => norm(madd(madd(mul(k.rightT, x), k.spineDir, y), k.fwdT, z));
  const watch = span(6, 8.4) * often(1, 2);
  // The left arm lies against the chest and the right one over it, so the left goes in first and comes out last.
  const pose = {
    L: [[span(1.2, 6), at(0.135, -0.255, 0.165), dir(0.94, 0.12, -0.2), dir(0.2, 0, -1), dir(-0.9, -0.62, 0.06), 0.13],
      [watch, at(0.02, -0.17, 0.31), dir(0.86, 0.3, 0.12), dir(0, -0.9, -0.42), dir(-0.75, -0.7, 0), 0.05],
      [span(8.4, 10.6) * often(1, 3), madd(madd(k.pelvis, k.rightT, -0.205), k.fwdT, 0.045), dir(0.2, -0.55, 0.8), dir(1, 0, 0), dir(-0.85, 0, -0.55), 0]],
    R: [[span(1.2, 6, 0.28, 0.25), at(-0.165, -0.2, 0.205), dir(-0.9, 0.2, -0.36), dir(-0.35, -0.1, -0.93), dir(0.86, -0.66, 0.1), 0.15],
      [span(8.4, 10.6, 0.12, 0.1) * often(2, 3), madd(madd(k.pelvis, k.rightT, 0.205), k.fwdT, 0.045), dir(-0.2, -0.55, 0.8), dir(-1, 0, 0), dir(0.85, 0, -0.55), 0]],
  };
  s.pose = {};
  for (const side of ['L', 'R']) {
    for (const [w, p, along, normal, elbow, bow] of pose[side]) {
      if (w <= 0) continue;
      // Hands come up in front of the belly, not through it.
      s.hands[side] = madd(lerp(s.hands[side], p, w), k.fwdT, bow * Math.sin(Math.PI * w));
      const had = s.pose[side], mix = had && had.w > w ? had : null;
      s.pose[side] = mix || { along, normal, elbow, w };
    }
  }
  s.look = lerp(look, madd(s.hands.L, k.rightT, -0.08), watch);
}

// ── Walking ───────────────────────────────────────────────────────────────────

function sampleWalk(seg, tau, ctx, lead) {
  const gait = sampleGait(seg, tau, BODY, lead);
  const s = Object.assign(base(gait.x, gait.z, gait.yaw), gait);

  supportLegs(s);
  s.look = madd(v3(s.x, s.y + 1.45 - gait.lookDown, s.z), fwdOf(gait.lookYaw), 4);
  // The arms join in over the first two steps.
  const free = smooth(tau / 0.95);
  holdStyle(s, seg.hold || {}, ctx, { swingL: -gait.swing * free, swingR: gait.swing * free });
  for (const hand of ['L', 'R']) if (!seg.hold?.[hand]) s.hands[hand] = clearShelf(s.hands[hand], 1);
  if (gait.rail) holdRail(s, gait);
  if (seg.hold?.L === 'tablet' && gait.onStairs > 0) lowerTablet(s, gait.onStairs, -gait.swing);
  return s;
}

/** Nobody reads on the stairs: the tablet hangs at the side from the hand that has it, and the eyes are on the steps. */
function lowerTablet(s, w, swing) {
  const k = skeleton(s), low = madd(madd(madd(hangAt(k, 'L', 0.35 * swing), k.rightT, -0.05), UP, -0.06), k.fwdT, 0.03);
  s.hands.L = lerp(s.hands.L, low, w);
  s.tray = { ...s.tray, hang: w };
}

/**
 * On the stairs a free hand goes to the rail, slides along with the steps, and lets go when the rail ends. Going up it takes
 * hold ahead of the body; going down the rail falls away from the shoulder, so the hand is beside the body, where the arm
 * reaches. Palm on top, thumb on the near side, fingers over the far one.
 */
function holdRail(s, { rail, beat, onStairs }) {
  const { hand, up, sign } = rail, way = up ? 1 : -1, { x0, x1, y0, slope } = HANDRAIL;
  const w = smooth((onStairs - 0.5) / 0.3) * (up ? smooth((s.x + 20.16) / 0.42) * (1 - smooth((s.x + 18) / 0.4)) : smooth((-17.1 - s.x) / 0.4) * (1 - smooth((-19.52 - s.x) / 0.45)));
  if (w <= 0) return;
  const x = clamp(s.x + (up ? 0.33 : 0) + 0.03 * Math.sin(beat), x0, x1), c = 1 / Math.hypot(1, slope), n = slope * c;
  // Along the rail the way someone goes, out over it, and square to both.
  const f = v3(way * c, way * n, 0), top = v3(-n, c, 0), out = v3(0, 0, sign);
  const palm = norm(madd(mul(top, -1), out, 0.38)), across = norm(madd(out, top, 0.38));
  const p = v3(x, y0 + (x - x0) * slope, sign > 0 ? HANDRAIL.z1 : HANDRAIL.z0);
  s.hands[hand] = madd(lerp(s.hands[hand], p, w), UP, 0.09 * Math.sin(Math.PI * w));
  s.pose = { ...s.pose, [hand]: { along: norm(madd(mul(f, 0.8), across, 0.6)), normal: palm, elbow: norm(v3(-way * 0.55, -0.8, sign * 0.4)), w } };
  s.grip[hand] = lerpN(s.grip[hand], 0.72, w);
  s.rail = { [hand]: w };
  s.anchor = { ...s.anchor, [hand]: w };
}

function supportLegs(s) {
  // Keep a little bend in both knees, even on the outside of a tight turn.
  // Lower the hips before the IK solver has to pull a planted boot off the floor. (The stage eases this in time.)
  s.sink = 0;
  const k = skeleton(s);
  const reach = BODY.thigh + BODY.shin - 0.006;
  for (const side of ['L', 'R']) {
    const hip = k['hip' + side];
    const foot = s.feet[side];
    const horizontal2 = (hip.x - foot.x) ** 2 + (hip.z - foot.z) ** 2;
    const top = foot.y + BODY.ankle + Math.sqrt(Math.max(0, reach ** 2 - horizontal2));
    s.sink = Math.max(s.sink, hip.y - top);
  }
  return s;
}

/** Arm positions for whatever the actor is holding while walking or standing. */
function holdStyle(s, hold, ctx, { swingL = 0, swingR = 0 } = {}) {
  if (hold.R === 'tote') s.side -= 0.065; // balance the weight on the right
  const k = skeleton(s);
  if (hold.carry === 'panel') {
    carryPanelGrip(s, carryFrame(s));
    s.lean += 0.04;
    return;
  }
  if (hold.R === 'tote') {
    // A small pendulum motion and a soft elbow keep the load close.
    s.hands.R = madd(toteAt(k), k.fwdT, swingR * 0.05);
    s.grip.R = 1;
  } else if (hold.R) {
    s.hands.R = madd(toolAt(k), k.fwdT, swingR * 0.032);
    s.grip.R = 1;
  }
  if (hold.L === 'tablet') {
    s.hands.L = madd(tabletAt(s, k), k.fwdT, 0.018 * swingL);
    s.grip.L = 1;
    swingL = 0;
  } else if (hold.L) {
    swingL *= 0.4;
    s.grip.L = 1;
  }
  relaxHands(s, swingL, swingR);
}

// ── Panel frames (Level 2) ────────────────────────────────────────────────────

const PANEL_EDGE = WORKPIECES.panel8.w / 2 + 0.012;

function carryPanelGrip(s, frame) {
  s.hands.L = panelPoint(frame, -PANEL_EDGE, 0.04, 0.015);
  s.hands.R = panelPoint(frame, PANEL_EDGE, 0.04, 0.015);
  s.grip.L = s.grip.R = 0.8;
}

/** When red starts the nth screw on the panel's left edge, seconds into orange's hold. */
function leftEdgeTime(seg, tl, n) {
  const work = tl.actors[tl.primary].segs.find((o) => o.pose === 'fasten');
  const item = work?.params.items.filter(({ i }) => WORKPIECES[work.params.wp].holes[i].u < -0.3)[n];
  return item ? work.t0 + item.t0 - seg.t0 - 0.35 : Infinity;
}

/** Step from one offset to another, one foot planted throughout; the foot nearest the goal leads. */
function stepOver(s, from, to, progress) {
  const lead = dot(sub(to, from), rightOf(s.yaw)) > 0 ? 'R' : 'L';
  const first = smooth(progress * 2), second = smooth(progress * 2 - 1);
  for (const side of ['R', 'L']) {
    const amount = side === lead ? first : second;
    const foot = add(s.feet[side], lerp(from, to, amount));
    foot.y = groundHeight(foot.x, foot.z) + 0.07 * Math.sin(Math.PI * amount);
    s.feet[side] = foot;
  }
  const at = lerp(from, to, (first + second) / 2);
  s.x += at.x;
  s.z += at.z;
}

/** Frame of the access panel while carried in front of an actor (outer face toward the carrier). */
export function carryFrame(s) {
  // Both hands follow one rigid frame. The elbows absorb some vertical
  // travel while the panel follows the shoulders through a turn.
  const yaw = s.yaw - 0.21 * (s.hipYaw || 0);
  const f = fwdOf(yaw);
  const r = rightOf(yaw);
  return { o: v3(s.x + f.x * 0.38, s.y + 1.12 + 0.8 * ((s.bob || 0) - (s.sink || 0)), s.z + f.z * 0.38), right: r, up: UP, n: mul(f, -1) };
}

export function installedPanelFrame(out = PART_FACE.panel) {
  const wp = WORKPIECES.panel8;
  const c = fuselageArcPoint(wp.cx, wp.cy, 0, out);
  const n = c.n;
  const up = norm(cross(n, v3(1, 0, 0)));
  return { o: v3(c.x, c.y, c.z), right: v3(1, 0, 0), up: dot(up, UP) < 0 ? mul(up, -1) : up, n };
}

export function rackPanelFrame() {
  const lean = 0.2;
  return { o: v3(FIX.rackPanel.x, FIX.rackPanel.y, FIX.rackPanel.z), right: v3(-1, 0, 0),
    up: v3(0, Math.cos(lean), Math.sin(lean)), n: v3(0, Math.sin(lean), -Math.cos(lean)) };
}

export function panelPoint(fr, u, v, out = 0) {
  const radius = FUSELAGE.r;
  const angle = v / radius;
  const across = madd(fr.o, fr.right, u);
  const up = madd(across, fr.up, (radius + out) * Math.sin(angle));
  return madd(up, fr.n, (radius + out) * Math.cos(angle) - radius);
}

function lerpFrame(a, b, t) {
  const n = norm(lerp(a.n, b.n, t));
  const up0 = norm(lerp(a.up, b.up, t));
  const right = norm(cross(up0, n));
  const up = norm(cross(n, right));
  return { o: lerp(a.o, b.o, t), right, up, n };
}

/**
 * Panel frame at time t from the panel prop's key list. `self` is the carrier's own base sample
 * when called from inside the carrier's pose (avoids sampling that pose recursively).
 */
export function panelFrame(tl, t, self = null) {
  const st = propState(tl, 'panel', t);
  if (!st) return installedPanelFrame();
  if (st.mode === 'frame') return st.frame;
  if (st.mode === 'carry') return carryFrame(self && self.actor === st.actor ? self : samplePose(tl, st.actor, t));
  if (st.mode === 'install') return lerpFrame(st.from, st.to, smooth((t - st.t) / Math.max(1e-6, st.t1 - st.t)));
  return installedPanelFrame();
}

// ── Props ─────────────────────────────────────────────────────────────────────

/** Latest attachment key of a prop at time t. */
export function propState(tl, id, t) {
  const p = tl.props[id];
  if (!p) return null;
  let cur = p.keys[0];
  for (const k of p.keys) { if (k.t <= t) cur = k; else break; }
  return cur;
}

// ── Pose library ──────────────────────────────────────────────────────────────

const POSES = {
  stand(seg, tau) {
    const s = base(seg.x, seg.z, seg.yaw);
    breathe(s, tau, seg.seed || 0);
    const dur = seg.params?.dur ?? seg.t1 - seg.t0;
    s.look = seg.params?.look || lookAhead(s);
    atEase(s, tau, dur, seg.seed || 0);
    holdStyle(s, seg.hold || {}, null);
    if (dur > 40 && !seg.hold?.R && !seg.hold?.L) passTime(s, tau, 9 + (seg.seed || 0), s.look, dur - tau, 2.4);
    return s;
  },

  /** Waiting: arms crossed, checks the watch, hands on hips — cycles deterministically. */
  wait(seg, tau) {
    const s = base(seg.x, seg.z, seg.yaw);
    breathe(s, tau, 1.3);
    const look = seg.params?.look || lookAhead(s, 5, 1.4);
    s.look = look;
    atEase(s, tau, seg.params?.dur ?? seg.t1 - seg.t0, 1.3);
    relaxHands(s);
    passTime(s, tau, seg.params?.phase || 0, look, (seg.params?.dur ?? seg.t1 - seg.t0) - tau, seg.params?.dur > 40 ? 1.7 : 1);
    return s;
  },

  /** At the job kiosk: badge, type, read, use the mouse. */
  kiosk(seg, tau) {
    const s = base(seg.x, seg.z, seg.yaw), { tote, spot } = seg.params;
    // With a tote he stops in front of the reader, and steps across to the keys once it is on the floor.
    if (tote) shuffle(s, [{ t: 0, p: { ...spot, y: 0 } }, { t: tote + 0.35, p: { ...spot, y: 0 } }, { t: tote + 1.15, p: v3() }], tau);
    s.lean = 0.16;
    s.crouch = 0.01;
    breathe(s, tau, 0.4);
    const r = rightOf(s.yaw);
    leanBack(s, 0.075, tau, seg.params.dur);
    // Down to the floor with the tote the hips go well back, or the chin would meet the keyboard tray.
    if (tote) leanBack(s, 0.17 * smooth((tau - tote + 2) / 1.2) * (1 - smooth((tau - tote) / 1.1)), tau, seg.params.dur);
    const kb = FIX.keyboard;
    const keyL = v3(kb.x - r.x * 0.1, kb.y, kb.z - r.z * 0.1);
    const keyR = v3(kb.x + r.x * 0.1, kb.y, kb.z + r.z * 0.1);
    const { it, i, u } = itemAt(seg.params.items, tau), onMouse = mouseHand();
    const typing = (side) => 0.004 * Math.sin(tau * 4.3 + side * 2.1) + 0.003 * Math.sin(tau * 7.1 + side);
    s.typing = { w: smooth(tau / 0.4) * smooth((seg.params.dur - tau - 0.5) / 0.4), L: keystrokes(tau, 0, it.a === 'type'), R: it.a === 'type' || it.a === 'badge' ? keystrokes(tau, 1, it.a === 'type') : null };
    // Where the hands and the eyes are during each action, `part` of the way through it.
    const during = (action, part) => {
      const swipe = action === 'badge' ? smooth(part / 0.3) * (1 - smooth((part - 0.7) / 0.3)) : 0;
      return {
        L: madd(keyL, UP, action === 'type' ? typing(0) : 0.006),
        R: action === 'badge' ? lerp(madd(keyR, UP, 0.02), FIX.badge, swipe) : action === 'type' ? madd(keyR, UP, typing(1))
          : onMouse.center,
        look: action === 'badge' ? lerp(FIX.monitor, FIX.badge, swipe) : action === 'read' ? add(FIX.monitor, v3(0, Math.sin(tau * 0.8) * 0.06, Math.sin(tau * 1.3) * 0.12)) : FIX.monitor,
      };
    };
    const now = during(it.a, u);
    if (i && tau - it.t0 < 0.5) {
      // From wherever the last action left the hand, low over the desk to the next one.
      const last = during(seg.params.items[i - 1].a, 1), w = smooth((tau - it.t0) / 0.5), far = Math.min(1, dist(last.R, now.R) / 0.25);
      now.L = lerp(last.L, now.L, w);
      now.R = madd(lerp(last.R, now.R, w), UP, 0.018 * far * Math.sin(Math.PI * w));
      now.look = lerp(last.look, now.look, w);
    }
    Object.assign(s.hands, { L: now.L, R: now.R });
    s.look = now.look;
    // The palm settles on the mouse and stays there while he clicks and reads.
    const rests = (q) => Number(q.a === 'mouse' || q.a === 'read'), there = i ? lerpN(rests(seg.params.items[i - 1]), rests(it), smooth((tau - it.t0) / 0.5)) : rests(it);
    if (there) {
      s.pose = { R: { along: onMouse.along, normal: onMouse.normal, elbow: madd(mul(r, 0.8), UP, -0.6), w: there } };
      s.mouse = { R: there, lift: it.a === 'mouse' ? keystrokes(tau * 0.6, 1, true)[0] : 0 };
    }
    if (tote && tau < tote + 1.6) {
      // The free hand holds the badge to the reader, with the left shoulder turned to it.
      const badge = smooth((tau - 0.35) / 1.05) * (1 - smooth((tau - 2) / 0.7)), up = smooth((tau - tote - 0.3) / 0.9);
      s.twist -= 0.36 * badge;
      const k = skeleton(s), hang = madd(madd(k.shoulderL, UP, -0.54), k.fwdT, 0.06);
      s.hands.L = arcLerp(lerp(hang, s.hands.L, up), madd(FIX.badge, r, -0.03), badge, k.shoulderL);
      s.grip.L = lerpN(0.24, 0.5, badge);
      // His eyes go from the reader to the screen that answers it, then down to the floor with the tote.
      s.look = lerp(lerp(FIX.monitor, FIX.badge, smooth((tau + 0.1) / 0.7) * (1 - smooth((tau - 1.95) / 0.35))), FIX.kioskFloor, smooth((tau - tote + 1.7) / 0.6) * (1 - smooth((tau - tote - 0.1) / 0.7)));
      // The working hand lets go and stays by the thigh until he is nearly up, then goes to the keys.
      s.hands.R = arcLerp(toteAt(k), s.hands.R, smooth((tau - tote - 0.15) / 1.35), k.shoulderR);
      if (tau < tote) s.grip.R = 1;
      s.typing.w *= up;
    }
    return s;
  },

  /** QA at their desk between calls. */
  desk(seg, tau) {
    const s = base(seg.x, seg.z, seg.yaw);
    s.lean = 0.1;
    breathe(s, tau, 2.2);
    atEase(s, tau, seg.params?.dur ?? seg.t1 - seg.t0, 2.2, 0.8);
    const r = rightOf(s.yaw);
    const kb = FIX.qaKeyboard;
    const t = tau % 9;
    const dur = seg.params?.dur ?? seg.t1 - seg.t0, busy = smooth(t / 0.4) * (1 - smooth((t - 5) / 0.4));
    const typing = (side) => busy * (0.004 * Math.sin(tau * 4.1 + side * 2.3) + 0.003 * Math.sin(tau * 6.7 + side));
    s.typing = { w: smooth(tau / 0.4) * smooth((dur - tau - 0.5) / 0.4), L: keystrokes(tau, 0, busy > 0.5), R: keystrokes(tau, 1, busy > 0.5) };
    s.hands.L = v3(kb.x - r.x * 0.1, kb.y + typing(0), kb.z - r.z * 0.1);
    s.hands.R = v3(kb.x + r.x * 0.1, kb.y + typing(1), kb.z + r.z * 0.1);
    s.look = FIX.qaMonitor;
    if (seg.params?.tablet) {
      const [put, take] = seg.params.tablet, holding = Math.max(1 - smooth((tau - put) / 0.4), smooth((tau - take) / 0.5));
      if (holding) { s.hands.L = lerp(s.hands.L, tabletAt(s), holding); s.grip.L = holding; s.typing.full = { L: holding }; }
    }
    return s;
  },

  /** Pick items from shelves into a tote, then lift the tote. */
  gather(seg, tau) {
    const keys = seg._keys || (seg._keys = gatherKeys(seg));
    const s = cribPose(seg, tau, keys);
    liftCribTote(s, tau, seg.params.liftAt + 0.6);
    return s;
  },

  /** Lay tools out on the bench, prepare the drill. */
  setup(seg, tau) {
    const s = base(seg.x, seg.z, seg.yaw);
    const keys = seg._keys || (seg._keys = moveKeys(seg));
    shuffle(s, keys.root, tau);
    s.hands.R = keyLerp(keys.handR, tau);
    s.hands.L = keyLerp(keys.handL, tau);
    s.look = keyLerp(keys.look, tau);
    reachBody(s, lerp(s.hands.R, s.hands.L, 0.5), { maxLean: 0.35 });
    const P = seg.params;
    leanOnBench(s, seg, keys, tau);
    roomAtBelt(s, keys.moves, tau);
    if (Math.abs(seg.x - BENCH.x) < BENCH.w / 2) leanBack(s, 0.045, tau, P.dur);
    if (P.assemble && tau >= P.assemble[0]) {
      // Reach for the kit as the drill test winds down. The short stow beat
      // is for bringing it to the belt, not a second full out-and-back reach.
      const stow = P.pouch?.length && P.moves.at(-1);
      const reach = stow ? smooth((tau - stow.t0 + 0.55) / 0.5) : 0;
      const back = stow ? smooth((tau - stow.t0) / (stow.t1 - stow.t0)) : 0;
      const overTray = reach * (1 - back);
      if (reach) {
        s.twist = 0.11 * overTray;
        s.side = -0.16 * overTray;
        s.crouch = 0.05 * overTray;
      }
      const k = skeleton(s);
      const c = madd(madd(k.shoulderC, UP, -0.33), k.fwdT, 0.32);
      const w = smooth((tau - P.assemble[0]) / 0.55);
      const lift = smooth((tau - P.assemble[1] + 0.3) / 0.6);
      const hold = madd(c, k.rightT, 0.125);
      // Keep the bit above the tray until the mechanic has turned away.
      s.hands.R = lerp(s.hands.R, madd(hold, k.rightT, lift * 0.155), w);
      const chuck = madd(madd(c, k.fwdT, 0.175), k.rightT, 0.076);
      const support = madd(chuck, UP, 0.086 + Math.sin(tau * 9) * 0.009);
      s.cradle = w * (1 - reach);
      s.grip.L = 0.42 * s.cradle + overTray;
      if (reach) {
        const belt = bodyPoint(s, -0.23, 0.99, 0.11);
        s.hands.L = lerp(lerp(support, stow.from, reach), belt, back);
      } else {
        s.hands.L = lerp(s.hands.L, support, w * (stow ? 1 : 1 - lift));
      }
      s.look = lerp(s.look, c, w);
      s.lean = lerpN(s.lean, 0.18 + 0.14 * overTray, w);
    }
    s.grip.R = 1;
    return s;
  },

  /** Drill a sequence of holes. */
  drill(seg, tau, ctx) {
    return workPose(seg, tau, 'drill', ctx);
  },

  fasten(seg, tau, ctx) {
    return workPose(seg, tau, 'fasten', ctx);
  },

  seal(seg, tau, ctx) {
    return workPose(seg, tau, 'seal', ctx);
  },

  rework(seg, tau, ctx) {
    return workPose(seg, tau, workKind(seg), ctx);
  },

  /** QA inspects each hole with a flashlight, then signs on the tablet. */
  inspect(seg, tau) {
    const s = base(seg.x, seg.z, seg.yaw);
    const P = seg.params;
    const keys = seg._keys || (seg._keys = inspectKeys(seg));
    shuffle(s, keys.root, tau);
    const signWeight = P.sign ? smooth((tau - P.sign[0]) / 0.55) : 0;
    s.hands.R = keyLerp(keys.handR, tau);
    s.look = keyLerp(keys.look, tau);
    reachBody(s, s.look, { maxLean: 0.3 });
    s.lean = lerpN(Math.max(s.lean, 0.16), 0.12, signWeight);
    s.twist *= 1 - signWeight;
    const k = skeleton(s);
    s.hands.L = madd(madd(madd(k.shoulderC, UP, -0.33), k.fwdT, 0.32), k.rightT, -0.12);
    // The light comes out of a hip pocket and goes back into it; the hand waits there for the moment
    // the light changes hands with the pocket.
    const stow = P.sign ? P.sign[0] : Infinity;
    const pocket = madd(madd(v3(s.x, s.y + 0.94, s.z), k.rightT, 0.22), k.fwdT, 0.03);
    const away = 1 - smooth((tau - 0.3) / 0.8) + smooth((tau - stow + 0.8) / 0.75);
    s.hands.R = arcLerp(s.hands.R, pocket, Math.min(1, away), k.shoulderR);
    const writing = P.sign ? smooth((tau - stow - 0.06) / 0.7) : 0;
    // The light keeps pointing at the work until it is out of the hand.
    if (!P.sign || tau < P.sign[0] + 0.3) s.tool.R = norm(sub(keyLerp(keys.aim, tau), s.hands.R));
    // Out of the pouch it swings up to the work, and it drops from there on its way back.
    s.aimWeight = { R: smooth((tau - 0.4) / 0.65) * (P.sign ? 1 - smooth((tau - stow + 0.75) / 0.5) : 1) };
    if (P.sign && tau >= P.sign[0]) {
      const u = clamp((tau - P.sign[0]) / Math.max(0.5, P.sign[1] - P.sign[0]), 0, 1);
      const pad = madd(madd(madd(k.shoulderC, UP, -0.32), k.fwdT, 0.345), k.rightT, -0.05);
      s.hands.L = lerp(s.hands.L, pad, signWeight);
      // Down the checklist with the fingertip, then a signature near the foot of the page.
      // Metres on the glass: to the right of its middle, above it, up the page.
      const q = (tau - P.sign[0]) / 0.62, n = Math.floor(q), sign = smooth((u - 0.5) / 0.08), lift = smooth((u - 0.86) / 0.14);
      const tick = v3(0.045, 0.014 * (1 - smooth((q - n - 0.15) / 0.2)) + 0.014 * smooth((q - n - 0.6) / 0.25), 0.05 - 0.02 * (n + smooth((q - n) / 0.35)));
      const write = v3(-0.03 + 0.075 * clamp((u - 0.55) / 0.3, 0, 1) + 0.005 * Math.sin(tau * 11), 0.001, -0.06 + 0.007 * Math.sin(tau * 14));
      const tip = lerp(lerp(tick, write, sign), v3(0.09, 0.07, -0.05), lift);
      s.point = { R: { ...tip, w: writing } };
      s.hands.R = lerp(s.hands.R, madd(madd(pad, k.rightT, 0.13), UP, 0.05), writing);
      s.look = lerp(s.look, pad, signWeight);
    }
    s.grip.R = 1 - 0.65 * writing; s.grip.L = 1;
    return s;
  },

  /** Pack tools from the bench back into the tote, then lift it. */
  pack(seg, tau) {
    return POSES.setup(seg, tau);
  },

  /** Searching for a missing tool: scan the shadow board, open a drawer, check bins. */
  search(seg, tau, ctx) {
    const keys = seg._keys || (seg._keys = moveKeys(seg));
    const s = cribPose(seg, tau, keys);
    const found = propState(ctx.tl, seg.params.found, ctx.t);
    if (found?.mode === 'hand') s.grip.L = 1;
    liftCribTote(s, tau, seg.params.toteLiftAt);
    return s;
  },

  /** Orange teammate lifts the panel off the rack. */
  pickPanel(seg, tau, ctx) {
    const s = base(seg.x, seg.z, seg.yaw);
    const { dur, grab } = seg.params;
    const down = smooth(tau / (grab * 0.72)) * (1 - smooth((tau - grab) / (dur - grab)));
    s.crouch = 0.36 * down;
    s.lean = 0.08 + 0.42 * down;
    const frame = panelFrame(ctx.tl, ctx.t, { ...s, actor: ctx.actor });
    const { L, R } = relaxHands(s).hands;
    const reach = smooth((tau - grab * 0.2) / (grab * 0.8));
    carryPanelGrip(s, frame);
    s.hands.L = lerp(L, s.hands.L, reach);
    s.hands.R = lerp(R, s.hands.R, reach);
    s.grip.L *= reach;
    s.grip.R *= reach;
    s.look = lerp(frame.o, lookAhead(s), smooth((tau - grab) / (dur - grab)));
    return s;
  },

  /** Orange raises the panel into the opening and holds it while red fastens. */
  holdPanel(seg, tau, ctx) {
    const s = base(seg.x, seg.z, seg.yaw);
    const fr = panelFrame(ctx.tl, ctx.t, { ...s, actor: ctx.actor });
    const { dur, release, settle } = seg.params;
    const retreat = clamp((tau - release) / (dur - release), 0, 1);
    const advance = clamp((tau - 0.75) / (settle - 0.9), 0, 1);
    // Five screws in, the panel holds itself: turn aside to clear the left edge, one hand still steadying the frame.
    const asideAt = leftEdgeTime(seg, ctx.tl, 0), aside = smooth((tau - asideAt) / 1.5);
    const home = v3(), close = v3(0.45, 0, -0.25), clear = v3(-0.05, 0, -0.22);
    if (retreat > 0) stepOver(s, clear, home, retreat);
    else if (tau > asideAt) stepOver(s, close, clear, clamp((tau - asideAt) / 1.5, 0, 1));
    else stepOver(s, home, close, advance);
    s.yaw -= 0.36 * aside * (1 - smooth(retreat));
    // Slide the hands onto the left half of the panel and leave the fasteners open for red.
    const moved = smooth((tau - 0.55) / (settle - 0.55));
    const holdL = panelPoint(fr, lerpN(-PANEL_EDGE, -0.4, moved), lerpN(0.04, 0.13, moved), 0.018);
    const heldR = panelPoint(fr, lerpN(PANEL_EDGE, -0.31, moved), lerpN(0.04, -0.1, moved), 0.018);
    // Lift the hand clear of the surface while it moves over to the edge, then onto the corner whose screws are in, away from the next one.
    const higher = smooth((tau - leftEdgeTime(seg, ctx.tl, 1)) / 0.9);
    const holdR = lerp(heldR, panelPoint(fr, lerpN(-0.5, -0.45, higher), lerpN(-0.05, 0.19, higher), 0.012 + 0.05 * Math.sin(Math.PI * aside) + 0.08 * Math.sin(Math.PI * higher)), aside);
    const released = smooth(retreat);
    reachBody(s, lerp(holdL, holdR, 0.5), { maxLean: 0.26 });
    s.lean = lerpN(s.lean, 0.04, released);
    s.twist *= 1 - released;
    // The weight goes over toward the panel to keep a palm on it, the face well off the skin.
    const over = higher * (1 - released);
    s.x += 0.04 * over; s.twist += 0.15 * over; s.side = 0.08 * over;
    relaxHands(s);
    const letGo = Math.max(released, aside);
    // The left arm comes down along the skin, where it curves away, and only then back to the side: straight across there is no room for the elbow.
    const under = add(s.hands.L, v3(0.28, -0.06, -0.12));
    s.hands.L = lerp(lerp(holdL, under, letGo), lerp(under, s.hands.L, letGo), letGo);
    // The arm draws back toward its own shoulder before it drops, clear of red's.
    const via = add(holdR, v3(-0.33, -0.02, 0.2));
    s.hands.R = lerp(lerp(holdR, via, released), lerp(via, s.hands.R, released), released);
    const brace = smooth((tau - settle + 0.4) / 0.8) * (1 - released);
    s.brace = { up: fr.up, normal: fr.n, L: brace * (1 - aside), R: brace };
    // From the edge to the flat of the panel the hands never leave it.
    const kept = 1 - released;
    s.anchor = { L: kept * (1 - aside), R: kept };
    // With the palm up at the corner the elbow hangs on its own side, out of the way of the hands at the last screw.
    const own = add(add(mul(fr.up, -1), mul(rightOf(s.yaw), -1.3)), mul(fr.n, 0.5));
    s.pose = { ...s.pose, R: { along: fr.up, normal: mul(fr.n, -1), elbow: own, w: higher * (1 - released) } };
    s.grip.L = lerpN(lerpN(0.8, 0.08, brace) * (1 - released), 0.22, letGo);
    s.grip.R = lerpN(0.8, 0.08, brace) * (1 - released);
    s.look = lerp(panelPoint(fr, lerpN(-0.16, -0.36, aside), 0, 0), lookAhead(s), released);
    return s;
  },

  /** Red helps align the panel as it goes into the opening. */
  alignPanel(seg, tau, ctx) {
    const s = base(seg.x, seg.z, seg.yaw);
    const P = seg.params;
    const fr = panelFrame(ctx.tl, ctx.t);
    // Check the edge with the free left hand while the driver stays down at the right hip.
    const edge = smooth((tau - P.mark) / 0.65);
    const target = panelPoint(fr, lerpN(0.32, 0.43, edge), lerpN(0.16, -0.18, edge), 0.018);
    const reach = smooth((tau - P.reach) / 1.0) * (1 - smooth((tau - P.dur + 0.65) / 0.65));
    reachBody(s, target, { maxLean: 0.3 });
    s.lean = lerpN(0.04, s.lean, reach);
    s.twist *= reach;
    relaxHands(s);
    s.hands.L = lerp(s.hands.L, target, reach);
    s.hands.R = toolAt(skeleton(s));
    s.grip.R = 1;
    s.brace = { up: fr.up, normal: fr.n, L: reach };
    s.look = target;
    return s;
  },
};

// ── Work at the aircraft (drilling, fastening, sealing, rework) ───────────────

// Contact phases mirror workRun in timeline.js. Keep the eyes on the
// current fastener through release. Only the body follows the applied force.
const CONTACT = {
  drill: { start: 0.22, end: 0.78, effort: 1 },
  fasten: { start: 0.5, end: 0.88, effort: 0.6 },
  seal: { start: 0.32, end: 0.8, effort: 0.3 },
  remove: { start: 0.3, end: 0.86, effort: 0.8 },
};

function workPose(seg, tau, kind, ctx) {
  const s = base(seg.x, seg.z, seg.yaw);
  const keys = seg._keys || (seg._keys = workKeys(seg, kind, linkStance(seg, ctx)));
  shuffle(s, keys.root, tau);
  const hr = keyLerp(keys.handR, tau);
  s.hands.R = add(hr, keys.vib ? vibration(keys.vib, tau) : v3());
  const hl = keyArc(keys.handL, tau, skeleton(s).shoulderL);
  s.hands.L = hl;
  // Slide the support glove with the barrel as it advances and retracts.
  if (kind === 'drill' || kind === 'seal') {
    const weight = keyLerpN(keys.gripL, tau);
    const barrel = madd(s.hands.R, keyLerp(keys.aim, tau), kind === 'drill' ? 0.06 : 0.115);
    const support = v3(-0.035, kind === 'drill' ? -0.054 : -0.04, 0);
    s.hands.L = lerp(hl, add(barrel, support), weight);
  }
  s.look = keyLerp(keys.look, tau);
  const focus = lerp(s.hands.R, s.look, 0.5);
  // Lean toward the left hand during pin placement, when it reaches past the driver.
  const leftReach = kind === 'fasten' ? smooth(dot(sub(hl, hr), fwdOf(s.yaw)) / 0.23) : 0;
  reachBody(s, lerp(focus, hl, leftReach), { maxLean: 0.35, easy: lerpN(0.47, 0.35, leftReach) });
  if (kind === 'fasten') s.crouch = Math.max(s.crouch, clamp((s.y + 1.38 - hr.y) * 0.4, 0, 0.1));
  s.tool.R = keyLerp(keys.aim, tau);
  // The tool comes up to the work for the first item and hangs in the hand again after the last.
  const [up, down] = [keys.ready, keys.done].map(([a, b]) => smooth((tau - a) / (b - a)));
  s.aimWeight = { R: Math.min(up, 1 - down) };
  s.grip.R = 1;
  s.grip.L = keyLerpN(keys.gripL, tau);
  s.cradle = kind === 'fasten' ? keyLerpN(keys.cradle, tau) : kind === 'remove' ? 0 : s.grip.L;
  if (kind === 'seal') Object.assign(s, { cradleZ: 0.055, cradleY: 0.016 }); // a slimmer barrel, set higher over the handle
  // A fastener travels between thumb and finger; the wrist turns to it when it is nearly there.
  const small = kind === 'fasten' && keys.pinch.find((k) => tau > k.t0 && tau < k.t0 + k.d * 0.42);
  if (small) {
    const u = (tau - small.t0) / small.d;
    s.pinch = { L: { w: smooth(u / 0.11) * (1 - smooth((u - 0.28) / 0.1)), turn: smooth((u - 0.13) / 0.08) * (1 - smooth((u - 0.28) / 0.14)), low: small.low, into: keyLerp(keys.aim, tau) } };
  }
  const rest = keyLerpN(keys.brace, tau);
  if (rest > 0) {
    // The free hand lies flat beside the work, fingers up and a little toward it.
    const n = keyLerp(keys.braceN, tau), r = rightOf(s.yaw);
    s.brace = { up: norm(madd(sub(UP, mul(n, n.y)), r, 0.4)), normal: norm(n), L: rest };
    s.grip.L = lerpN(s.grip.L, 0.08, rest);
  }
  const { u } = itemAt(seg.params.items, tau);
  const { start, end, effort } = CONTACT[kind];
  const press = effort * smooth((u - start + 0.05) / 0.16) * (1 - smooth((u - end + 0.07) / 0.16));
  const breath = Math.sin(tau * 1.53) * smooth(Math.min(tau, seg.params.dur - tau) / 0.6);
  const shift = 0.012 * press;
  s.x += Math.sin(s.yaw) * shift;
  s.z += Math.cos(s.yaw) * shift;
  s.lean += 0.018 * press + 0.007 * breath;
  s.bob += 0.004 * breath - 0.008 * press;
  supportLegs(s);
  // Before the first item, while the tools change over and after the last one, the left arm just hangs, and the tool in the right hand.
  const k = skeleton(s), idle = keyLerpN(keys.idle, tau);
  s.hands.L = lerp(s.hands.L, hangAt(k, 'L'), idle);
  s.grip.L = lerpN(s.grip.L, CUPPED, idle);
  s.hands.R = lerp(s.hands.R, toolAt(k), keyLerpN(keys.low, tau));
  return s;
}

function vibration(windows, tau) {
  for (const [a, b] of windows) {
    if (tau >= a && tau <= b) {
      const amplitude = 0.00045 * smooth(Math.min(tau - a, b - tau) / 0.08);
      return mul(v3(Math.sin(tau * 97), Math.sin(tau * 83 + 1), Math.sin(tau * 71 + 2)), amplitude);
    }
  }
  return v3();
}

const workKind = (seg) => (seg.pose !== 'rework' ? seg.pose : seg.params.tool === 'drill' ? 'drill' : seg.params.tool === 'cutter' ? 'remove' : 'fasten');
const toolLength = (seg) => TOOL[seg.params.tool || { drill: 'drill', seal: 'sealgun' }[workKind(seg)] || 'wrench'];

/** Where to stand for one hole, relative to the segment's node: so the arm that holds the tool is comfortably bent. */
function stanceFor(seg, i) {
  const P = seg.params, hp = holePoint(P.wp, i), tool = toolLength(seg);
  const want = hp.x - seg.x - (workKind(seg) === 'fasten' ? 0 : 0.1), lim = P.reach ?? 0.65;
  // Farther back for a hole at chest height than for one at the waist.
  const grip = { y: hp.y + hp.n.y * tool - 0.08, z: hp.z + hp.n.z * (tool + 0.045) };
  const shoulder = groundHeight(seg.x, seg.z) + 1.45, reach = 0.4;
  const back = grip.z + Math.sqrt(Math.max(0.0025, reach * reach - (grip.y - shoulder) ** 2 - 0.01)) + 0.17 - seg.z;
  return v3(clamp(want, P.minShift ?? -lim, P.maxShift ?? lim), 0, clamp(back, 0.04, 0.36));
}

/** Work steps in the same spot run on from each other: the stance at the end of one is the start of the next. */
function linkStance(seg, ctx) {
  const { segs } = ctx.tl.actors[ctx.actor], at = segs.indexOf(seg);
  const joins = (o) => o?.params?.items?.length && o.params.wp && WORK_POSES.has(o.pose) && o.x === seg.x && o.z === seg.z;
  const before = segs[at - 1], after = segs[at + 1];
  return {
    start: joins(before) ? stanceFor(before, before.params.items.at(-1).i) : v3(),
    end: joins(after) ? stanceFor(seg, seg.params.items.at(-1).i) : v3(),
  };
}
const WORK_POSES = new Set(['drill', 'fasten', 'seal', 'rework']);

/** Keyframes for a run of work items at the skin (one item per hole/fastener). */
function workKeys(seg, kind, link) {
  const P = seg.params;
  const wp = P.wp;
  const node = { x: seg.x, z: seg.z };
  const yaw = seg.yaw;
  const r = rightOf(yaw);
  const tool = toolLength(seg);
  const handR = [];
  const handL = [];
  const look = [];
  const root = [];
  const aim = [];
  const gripL = [];
  const vib = [];
  const brace = [{ t: 0, v: 0 }], braceN = [], pinch = [], cradle = [{ t: 0, v: 0 }];
  const pouch = (sideSign, off = v3()) => v3(node.x + off.x + r.x * 0.2 * sideSign, groundHeight(node.x, node.z) + 0.98, node.z + off.z + r.z * 0.2 * sideSign + (sideSign < 0 ? 0.07 : -0.04)); // fasteners from the pouch at the back of the left hip
  const restR = v3(node.x + r.x * 0.18, groundHeight(node.x, node.z) + 0.93, node.z + r.z * 0.18 - 0.14);
  const restL = v3(node.x - r.x * 0.18, groundHeight(node.x, node.z) + 1.0, node.z - r.z * 0.18 - 0.12);
  const rootFor = (i) => stanceFor(seg, i);
  // Steps in the same spot run on from each other; the first and last meet the walk at its node.
  const startOffset = link.start;
  const t0 = 0;
  root.push({ t: t0, p: startOffset });
  handR.push({ t: t0, p: P.startHand || add(restR, startOffset) });
  handL.push({ t: t0, p: add(restL, startOffset) });
  gripL.push({ t: t0, v: 0 });
  const first = holePoint(wp, P.items[0].i, 0);
  look.push({ t: t0, p: first });
  aim.push({ t: t0, p: mul(first.n, -1) });
  // The first item's stance: with a tool to change on the way, there is time to stroll over.
  const opening = P.items[0], arrive = opening.t0 + (opening.t1 - opening.t0) * 0.22;
  root.push({ t: P.swap ? Math.max(P.swap[0] + 0.25, P.arrive || 0) : opening.t0, p: startOffset }, { t: arrive, p: rootFor(opening.i) });
  // The tool goes over with him, not ahead of him.
  const go = lerpN(opening.t0, arrive, 0.3);
  if (!P.swap) handR.push({ t: go, p: P.startHand || add(restR, keyLerp(root, go)) });
  if (P.swap) {
    const [a, b] = P.swap, drop = a + (b - a) * 0.35;
    const so = keyLerp(root, drop);
    handR.push({ t: drop, p: pouch(1, so) });
    handR.push({ t: b, p: add(restR, keyLerp(root, b)) });
    handL.push({ t: b, p: add(restL, keyLerp(root, b)) });
    // The left hand has nothing to support until the new tool is out.
    gripL.push({ t: b, v: 0 });
    // Watch the approach to the belt. Looking straight down at the hip
    // would send the gaze through the head's vertical axis during a swap.
    const glance = madd(pouch(1, so), fwdOf(yaw), 0.29);
    look[0].p = glance;
    look.push({ t: a + (b - a) * 0.4, p: glance });
  }
  /** Palm on the skin above the strap, left of the hole, between two fractions of an item. */
  function rest(it, from, to) {
    const d = it.t1 - it.t0, hole = holePoint(wp, it.i);
    const q = fuselageArcPoint(hole.x - 0.2, WORKPIECES[wp].cy, WORKPIECES[wp].holes[it.i].v + 0.15, 0.004);
    handL.push({ t: it.t0 + d * from, p: q }, { t: it.t0 + d * to, p: q });
    brace.push({ t: it.t0 + d * (from - 0.07), v: 0 }, { t: it.t0 + d * (from + 0.02), v: 1 }, { t: it.t0 + d * (to - 0.01), v: 1 }, { t: it.t0 + d * (to + 0.07), v: 0 });
    braceN.push({ t: it.t0 + d * from, p: q.n });
  }
  for (const it of P.items) {
    const d = it.t1 - it.t0;
    const hp = holePoint(wp, it.i, PART_FACE[WORKPIECES[wp].kind]);
    const n = hp.n;
    const into = mul(n, -1);
    const off = (d) => madd(hp, n, d);
    if (it !== opening) root.push({ t: it.t0 + d * 0.02, p: root[root.length - 1].p }, { t: it.t0 + d * 0.22, p: rootFor(it.i) });
    look.push({ t: it.t0 + d * 0.2, p: hp });
    look.push({ t: it.t0 + d * CONTACT[kind].end, p: hp });
    // Hold the surface normal through contact. Start turning toward the next
    // hole only after the tool has backed off the curved panel.
    aim.push({ t: it.t0 + d * 0.15, p: into }, { t: it.t0 + d * 0.92, p: into });
    const ro = rootFor(it.i);
    if (kind === 'drill') {
      handR.push({ t: it.t0 + d * 0.18, p: off(tool + 0.06) });
      const start = it.t0 + d * CONTACT.drill.start, stop = it.t0 + d * CONTACT.drill.end;
      handR.push({ t: start, p: off(tool) });
      handR.push({ t: stop, p: off(tool - 0.01) });
      handR.push({ t: it.t0 + d * 0.92, p: off(tool + 0.07) });
      vib.push([start, stop]);
      // Left hand braces the drill motor.
      handL.push({ t: it.t0 + d * 0.2, p: add(off(tool + 0.045), v3(-0.14, -0.13, 0)) });
      handL.push({ t: it.t0 + d * 0.9, p: add(off(tool + 0.045), v3(-0.14, -0.13, 0)) });
      gripL.push({ t: it.t0 + d * 0.2, v: 1 });
      gripL.push({ t: it.t0 + d * 0.92, v: 1 });
    } else if (kind === 'fasten') {
      // Left hand takes a pin from the pouch and pushes it in; right hand runs the collar down.
      handL.push({ t: it.t0 + d * 0.2, p: pouch(-1, ro) });
      // Meanwhile the driver waits before the chest: at a high hole its back end would be in the mechanic's face.
      const sunk = Math.min(0.24, Math.max(0, hp.y - groundHeight(node.x, node.z) - 1.16) * 0.75);
      if (sunk > 0.02) for (const at of [0.17, 0.33]) handR.push({ t: it.t0 + d * at, p: add(off(tool + 0.09), v3(0.09, -sunk, 0)) });
      handR.push({ t: it.t0 + d * 0.42, p: add(off(tool + 0.08), v3(0.05, -0.04, 0)) });
      const panel = WORKPIECES[wp].kind === 'panel';
      // Between thumb and index finger: up to the hole, in, and away to the side as the tool comes.
      for (const [at, out] of panel ? [[0.35, 0.034], [0.4, 0.0165], [0.445, 0.0165]] : [[0.35, 0.036], [0.4, 0.0235], [0.445, 0.0125]]) handL.push({ t: it.t0 + d * at, p: off(out) });
      handL.push({ t: it.t0 + d * 0.485, p: add(off(0.06), v3(-0.09, -0.035, 0)) });
      pinch.push({ t0: it.t0 + d * 0.17, d, low: holePoint(wp, it.i, 0).y < groundHeight(node.x, node.z) + 1.26 });
      if (panel) {
        // Then it steadies the nose of the driver.
        for (const at of [0.55, 0.9]) handL.push({ t: it.t0 + d * at, p: add(off(tool + 0.02), v3(-0.12, -0.1, 0)) });
        cradle.push({ t: it.t0 + d * 0.47, v: 0 }, { t: it.t0 + d * 0.64, v: 1 }, { t: it.t0 + d * 0.85, v: 1 }, { t: it.t0 + d * 0.99, v: 0 });
      } else rest(it, 0.57, 0.92);
      // Keep the socket on the moving collar for the whole drive interval.
      for (let q = 0; q <= 6; q++) {
        const progress = q / 6;
        const tq = it.t0 + d * (0.5 + 0.38 * progress);
        const contact = fastenerOffset(panel, progress, it.bad) + (panel ? 0.002 : 0);
        handR.push({ t: tq, p: off(tool + contact) });
      }
      handR.push({ t: it.t0 + d * 0.96, p: off(tool + 0.07) });
      gripL.push({ t: it.t0 + d * 0.22, v: 1 });
      gripL.push({ t: it.t0 + d * 0.5, v: 0 });
    } else if (kind === 'seal') {
      handR.push({ t: it.t0 + d * 0.25, p: off(tool + 0.04) });
      handR.push({ t: it.t0 + d * 0.32, p: off(tool + 0.005) });
      handR.push({ t: it.t0 + d * 0.8, p: add(off(tool + 0.008), v3(0.004, 0.004, 0)) });
      handR.push({ t: it.t0 + d * 0.95, p: off(tool + 0.06) });
      handL.push({ t: it.t0 + d * 0.25, p: add(off(tool * 0.55), v3(-0.02, -0.05, 0)) });
      handL.push({ t: it.t0 + d * 0.95, p: add(off(tool * 0.55), v3(-0.02, -0.05, 0)) });
      gripL.push({ t: it.t0 + d * 0.25, v: 1 });
      gripL.push({ t: it.t0 + d * 0.95, v: 1 });
    } else if (kind === 'remove') {
      handR.push({ t: it.t0 + d * 0.2, p: off(tool + 0.05) });
      handR.push({ t: it.t0 + d * 0.28, p: off(tool) });
      for (let q = 0; q < 8; q++) handR.push({ t: it.t0 + d * (0.3 + q * 0.06), p: add(off(tool + 0.005 * (q % 2)), v3(0.01 * Math.cos(q * 2), 0.01 * Math.sin(q * 2), 0)) });
      handR.push({ t: it.t0 + d * 0.86, p: off(tool + 0.04) });
      rest(it, 0.26, 0.68);
      handL.push({ t: it.t0 + d * 0.78, p: off(0.06) });
      handL.push({ t: it.t0 + d * 0.92, p: pouch(-1, ro) });
      gripL.push({ t: it.t0 + d * 0.78, v: 1 });
      gripL.push({ t: it.t0 + d * 0.95, v: 0 });
    }
  }
  const last = P.items[P.items.length - 1];
  const end = P.dur;
  const idle = [{ t: t0, v: 1 }, { t: opening.t0, v: 1 }, { t: opening.t0 + (opening.t1 - opening.t0) * 0.17, v: 0 }];
  const low = P.swap ? [{ t: t0, v: 1 }, { t: P.swap[0], v: 1 }, { t: P.swap[0] + (P.swap[1] - P.swap[0]) * 0.35, v: 0 }] : idle.slice();
  // A mechanic who is done straightens up and steps back to the walkway in his own time.
  const returnAt = Math.max(last.t0 + (last.t1 - last.t0) * 0.98, end - 1.5);
  const holdOffset = root[root.length - 1].p;
  const endOffset = link.end;
  root.push({ t: returnAt, p: holdOffset }, { t: end, p: endOffset });
  // The hands come down while he steps back, not in a snap before it.
  const settled = lerpN(returnAt, end, 0.62), there = keyLerp(root, settled);
  handR.push({ t: settled, p: add(restR, there) }, { t: end, p: add(restR, endOffset) });
  handL.push({ t: settled, p: add(restL, there) }, { t: end, p: add(restL, endOffset) });
  gripL.push({ t: settled, v: 0 });
  for (const list of [idle, low]) list.push({ t: returnAt, v: 0 }, { t: Math.max(settled, Math.min(end, returnAt + 0.8)), v: 1 });
  look.push({ t: end, p: look[look.length - 1].p });
  aim.push({ t: end, p: aim[aim.length - 1].p });
  const byT = (a, b) => a.t - b.t;
  return { ready: [P.swap ? P.swap[1] - 0.2 : go, opening.t0 + (opening.t1 - opening.t0) * 0.2], done: [returnAt, settled], handR: handR.sort(byT), handL: handL.sort(byT), look: look.sort(byT), root: root.sort(byT), aim: aim.sort(byT), gripL: gripL.sort(byT), idle, low, brace: brace.sort(byT), braceN: braceN.length ? braceN : [{ t: 0, p: v3(0, 0, 1) }], cradle: cradle.sort(byT), pinch, vib };
}

/** While one hand does the work, the other takes some weight on the edge of the bench, if it has time enough to settle there. */
function leanOnBench(s, seg, keys, tau) {
  const ahead = (BENCH.z - BENCH.d / 2 - seg.z) * Math.cos(seg.yaw);
  if (Math.abs(seg.x - BENCH.x) > BENCH.w / 2 || ahead < 0 || ahead > 0.4) return;
  const { dur, assemble } = seg.params, end = assemble ? assemble[0] - 0.1 : dur - 0.6, f = fwdOf(seg.yaw), r = rightOf(seg.yaw);
  for (const side of ['L', 'R']) {
    const out = side === 'L' ? -1 : 1, own = keys.moves.filter((m) => m.hand === side);
    // From a move on until the hand is on its way to the next one.
    const off = (m) => lerpN(m.t0, m.t1, 0.4), from = own.reduce((late, m) => (off(m) <= tau ? Math.max(late, m.t1 + 0.2) : late), 0.3), to = own.reduce((soon, m) => (off(m) > tau ? Math.min(soon, off(m)) : soon), end);
    if (to - from < 2.6) continue;
    const idle = add(keys.rest[side], keyLerp(keys.root, tau));
    const w = (1 - smooth((dist(s.hands[side], idle) - 0.02) / 0.2)) * smooth((tau - from) / 0.8) * smooth((to - tau) / 0.8);
    if (w <= 0) continue;
    const edge = v3(s.x + out * r.x * 0.23 + f.x * (ahead + 0.055), BENCH.h + 0.02, s.z + out * r.z * 0.23 + f.z * (ahead + 0.055));
    s.hands[side] = madd(lerp(s.hands[side], edge, w), UP, 0.06 * Math.sin(Math.PI * w));
    s.brace = { ...s.brace, up: f, spread: 0.25, normal: UP, [side]: w };
    s.grip[side] = lerpN(s.grip[side], 0.1, w);
    s.side += out * 0.035 * w;
  }
}

/** A long tool on its way to the belt or from it needs room in front of the hip: the seat goes back from the bench, the shoulders stay. */
function roomAtBelt(s, moves, tau) {
  const f = fwdOf(s.yaw);
  for (const m of moves) {
    if (!m.belt) continue;
    const t = tau - m.t0 - m.belt, w = smooth((t + 0.75) / 0.5) * (1 - smooth((t - 0.2) / 0.5)), back = -0.13 * w;
    s.x += f.x * back; s.z += f.z * back;
    s.lean += 0.25 * w;
    s.hands[m.hand] = madd(s.hands[m.hand], f, back);
  }
}

/** A hand with nothing in it goes round the edge of a bench or a shelf: from far below it stays out in front, nearer the top it goes over. */
export function clearLedges(s, busy) {
  for (const { y, edge, axis, out, from, to } of LEDGES) {
    const across = axis === 'x' ? 'z' : 'x';
    if ((s[axis] - edge) * out < 0) continue;
    for (const side of ['L', 'R']) {
      // Fingers of a bent arm point ahead, those of a hanging one down.
      const h = s.hands[side], room = lerpN(0.2, 0.09, hanging(s, side).w), lack = room - (h[axis] - edge) * out, low = y + 0.085 - h.y;
      const beside = smooth((h[across] - from + 0.1) / 0.1) * smooth((to + 0.1 - h[across]) / 0.1), w = beside * (1 - busy(side)), climb = smooth((0.42 - low) / 0.32);
      if (low > 0 && lack > 0 && w > 0) s.hands[side] = { ...h, y: h.y + low * climb * w * smooth(lack / (room * 0.75)), [axis]: h[axis] + out * lack * (1 - climb) * w * smooth(lack / 0.04) };
    }
  }
}

/**
 * Generic move list: items [{t0, t1, hand: 'R'|'L', from, to, shift, pick, put}] (shelf → tote, tote →
 * bench …). `pick` and `put` say at which part of the move the hand takes the thing and lets go of it. Between its moves a hand returns to a rest position in front of the body, and the
 * root side-steps (`shift`, local offset) at the start of a move so the hand stays in reach.
 */
function moveKeys(seg) {
  const P = seg.params;
  const node = { x: seg.x, z: seg.z };
  const y0 = groundHeight(node.x, node.z);
  const s0 = base(node.x, node.z, seg.yaw);
  const k = skeleton(s0);
  const restR = madd(madd(k.shoulderR, UP, -0.5), k.fwdT, 0.2);
  const restL = madd(madd(k.shoulderL, UP, -0.5), k.fwdT, 0.2);
  const rest = (hand, off) => add(hand === 'L' ? restL : restR, off);
  const handR = [{ t: 0, p: P.startR || restR }];
  const handL = [{ t: 0, p: P.startL || restL }];
  const look = [{ t: 0, p: v3(node.x + k.fwd.x * 0.6, y0 + 0.95, node.z + k.fwd.z * 0.6) }];
  const root = [{ t: 0, p: v3() }];
  let off = v3();
  const moves = [...(P.moves || [])].sort((a, b) => a.t0 - b.t0);
  moves.forEach((m, idx) => {
    const keys = m.hand === 'L' ? handL : handR;
    const d = m.t1 - m.t0, at = (part) => m.t0 + d * part, { pick = 0.5, put = 0.9 } = m;
    const prevOff = off;
    if (m.shift) {
      const reachOff = v3(m.shift.x || 0, 0, m.shift.z || 0);
      m.far = Math.abs(reachOff.z - off.z) > 0.7; // walk there first, then reach
      // A long way along the shelves takes time: set off as soon as the last reach is over.
      const way = Math.hypot(reachOff.x - off.x, reachOff.z - off.z);
      const free = idx ? lerpN(moves[idx - 1].t0, moves[idx - 1].t1, 0.9) : 0;
      root.push({ t: Math.min(m.t0, Math.max(free, at(pick - 0.18) - way / 0.9)), p: off });
      root.push({ t: at(pick - 0.18), p: reachOff });
      // Step back toward the drop point (tote / bench) for the second half of the move.
      off = m.drop ? v3(m.drop.x, 0, m.drop.z) : m.to ? mul(reachOff, m.returnFrac ?? 0.15) : reachOff;
      root.push({ t: at(m.drop ? pick : pick + 0.06), p: reachOff });
      root.push({ t: at(put - 0.04), p: off });
    }
    const last = keys[keys.length - 1];
    // A hand that is out already goes straight on to the next thing.
    const before = moves.slice(0, idx).reverse().find((q) => q.hand === m.hand);
    if (last.t < m.t0 - 0.05 && !(before && m.t0 - before.t1 < 0.3)) keys.push({ t: m.t0, p: rest(m.hand, prevOff) });
    keys.push({ t: at(pick - 0.12), p: m.from });
    keys.push({ t: at(pick), p: m.from });
    keys.push({ t: at(put), p: m.to || rest(m.hand, off) });
    // Return to rest unless this hand is busy again right away.
    const next = moves.slice(idx + 1).find((q) => q.hand === m.hand);
    const back = at(put) + (next ? Math.min(0.8, next.t0 - 0.1 - at(put)) : 0.8);
    if (m.to && back > at(put) + 0.5) keys.push({ t: back, p: rest(m.hand, off) });
    look.push({ t: at(pick - 0.2), p: m.from });
    look.push({ t: at(put - 0.05), p: m.to || m.from });
  });
  const end = P.dur;
  for (const [keys, hand] of [[handR, 'R'], [handL, 'L']]) {
    const last = keys[keys.length - 1];
    if (last.t < end - 0.5) keys.push({ t: Math.min(end, last.t + 0.6), p: rest(hand, off) });
  }
  handR.push({ t: end, p: P.endR || restR });
  handL.push({ t: end, p: P.endL || restL });
  // Both boots are back in place before the walk that follows takes over their positions.
  const home = Math.max(end - 0.26, root[root.length - 1].t + 0.1);
  root.push({ t: Math.max(home - 0.8, root[root.length - 1].t), p: off });
  root.push({ t: home, p: v3() });
  const byT = (a, b) => a.t - b.t;
  return { handR: handR.sort(byT), handL: handL.sort(byT), look: look.sort(byT), root: root.sort(byT), moves, rest: { L: restL, R: restR } };
}

function gatherKeys(seg) {
  const P = seg.params;
  const m = moveKeys({ ...seg, params: { ...P, moves: P.picks } });
  return m;
}

/** Keep the free hand with the body when stepping between shelves or crouching at a drawer. */
/**
 * The hips go round the pull-out shelf, not through it: back from it a little ahead of its corner, in one easy bend.
 * How far, is worked out once for the whole stay at the shelves.
 */
const BEND = 1 / 24;
function roundShelf(seg, keys, tau) {
  keys.bend ??= Array.from({ length: Math.ceil(seg.params.dur / BEND) + 1 }, (_, n) => {
    const off = keyLerp(keys.root, n * BEND), aside = Math.abs(seg.z + off.z - FIX.cribTote.z);
    return Math.max(0, FIX.cribTote.x + lerpN(0.47, 0.2, smooth((aside - 0.32) / 0.14)) - seg.x - off.x);
  });
  let out = 0;
  for (const [n, w] of bell(tau, 0.34, BEND)) out += w * Math.max(...[-3, -2, -1, 0, 1, 2, 3].map((i) => keys.bend[n + i] || 0));
  return out;
}

function cribPose(seg, tau, keys) {
  const s = base(seg.x, seg.z, seg.yaw);
  shuffle(s, keys.root, tau);
  s.x += roundShelf(seg, keys, tau);
  const hands = { L: keyLerp(keys.handL, tau), R: keyLerp(keys.handR, tau) };
  const engaged = { L: 0, R: 0 };
  for (const m of keys.moves) {
    const { hand, t0, t1, far } = m;
    const on = keys.moves.some((q) => q !== m && q.hand === hand && q.t0 >= t1 - 0.01 && q.t0 - t1 < 0.3 && tau < q.t0 + 0.6);
    const from = keys.moves.some((q) => q !== m && q.hand === hand && q.t1 <= t0 + 0.01 && t0 - q.t1 < 0.3);
    const phase = (tau - t0) / (t1 - t0);
    // An arm takes most of a second to come back from a shelf.
    const weight = (from ? Number(tau >= t0) : smooth((phase - (far ? 0.05 : 0)) / (far ? (m.pick ?? 0.5) - 0.14 : 0.22))) * (on ? 1 : 1 - smooth((tau - lerpN(t0, t1, (m.put ?? 0.9) + 0.01)) / Math.max(0.12 * (t1 - t0), 0.85)));
    engaged[hand] = Math.max(engaged[hand], weight);
  }
  const side = engaged.L > engaged.R ? 'L' : 'R';
  s.look = keyLerp(keys.look, tau);
  // With a thing in his hand he comes up at once to where it goes, not at the height the hand happens to pass.
  const aim = { ...hands[side] };
  for (const { hand, t0, t1, from, to, pick = 0.5, put = 0.9 } of keys.moves) {
    const way = (tau - lerpN(t0, t1, pick)) / ((put - pick) * (t1 - t0));
    if (hand !== side || !to || way <= 0 || way > 1) continue;
    const up = smooth(way * 2);
    Object.assign(aim, { y: Math.max(aim.y, lerpN(from.y, to.y, up)), z: lerpN(from.z, to.z, up) });
  }
  const target = lerp(s.look, { ...hands[side], y: aim.y }, engaged[side]);
  leanBack(s, 0.055, tau, seg.params.dur);
  // Under the tool board and under a shelf edge he sinks at the knees rather than bows: both are right in front of his face.
  const aside = lerpN(s.look.z, aim.z, engaged[side]) - FIX.cribTote.z;
  const low = smooth((s.y + 1.25 - target.y) / 0.25) * engaged[side] * smooth((aside - 0.1) / 0.3);
  const under = smooth((s.y + 1.3 - target.y) / 0.2) * engaged[side] * smooth((-aside - 0.2) / 0.2);
  // In front of the tote his back stays up: a belly over its rim would be a belly in the tote.
  const tote = 1 - smooth((Math.abs(s.z - FIX.cribTote.z) - 0.3) / 0.2);
  reachBody(s, target, { maxLean: lerpN(lerpN(lerpN(0.5, 0.36, low), 0.02, under), 0.16, tote), easy: lerpN(0.35, 0.5, smooth((target.y - s.y - 1) / 0.3)) });
  s.crouch = Math.max(s.crouch, clamp(s.y + 1.04 + 0.14 * low + 0.16 * under - target.y, 0, 0.43) * engaged[side]);
  // For a thing on the other arm's side the shoulder comes round with the hand.
  const own = skeleton(s), over = dot(sub(hands[side], own['shoulder' + side]), own.right) * (side === 'R' ? -1 : 1);
  s.twist = clamp(s.twist + (side === 'R' ? 1 : -1) * 1.5 * Math.max(0, over - 0.12) * engaged[side], -0.6, 0.6);
  // Whatever the arm still lacks comes from the back and the knees; in front of the tote from the knees alone.
  for (let i = 0; i < 2; i++) {
    const { shoulderL, shoulderR } = skeleton(s), from = side === 'L' ? shoulderL : shoulderR;
    const lack = Math.max(0, dist(from, { ...hands[side], y: aim.y }) - BODY.upperArm - BODY.foreArm + 0.02) * engaged[side];
    s.lean += Math.min(0.12, lack) * 0.9 * (1 - low) * (1 - under) * (1 - tote);
    s.crouch += Math.min(0.1, lack) * smooth((from.y - aim.y - 0.15) / 0.2) * 0.8;
  }
  relaxHands(s);
  for (const hand of ['L', 'R']) {
    const at = lerp(clearShelf(s.hands[hand], 1), hands[hand], engaged[hand]);
    // Up in front of a high shelf first, then in.
    at.y = lerpN(at.y, Math.max(at.y, hands[hand].y), smooth((hands[hand].y - 1.05) / 0.5) * smooth(engaged[hand] / 0.6));
    s.hands[hand] = lerp(at, clearShelf(at, 0), smooth(engaged[hand] / 0.25));
    s.grip[hand] = engaged[hand] * 0.7;
  }
  // Down at a low shelf the free hand rests on its knee.
  const deep = smooth((s.crouch - 0.2) / 0.16);
  if (deep) s.knee = { L: deep * (1 - smooth(engaged.L / 0.4)), R: deep * (1 - smooth(engaged.R / 0.4)) };
  return s;
}

/**
 * Keep a hand off the pull-out shelf under the tote: an idle one hangs in
 * front of its edge, one that reaches passes over the top.
 */
function clearShelf(p, idle) {
  const beside = 1 - smooth((Math.abs(p.z - FIX.cribTote.z) - 0.3) / 0.24);
  if (!beside) return p;
  const edge = FIX.cribTote.x + 0.275;
  if (idle) return { ...p, x: lerpN(p.x, Math.max(p.x, edge + 0.1), beside) };
  const over = smooth((edge + 0.12 - p.x) / 0.1) * beside;
  return { ...p, y: lerpN(p.y, Math.max(p.y, FIX.cribTote.y + 0.075), over) };
}

function liftCribTote(s, tau, attachedAt) {
  if (!Number.isFinite(attachedAt) || tau < attachedAt - 0.6) return;
  const k = skeleton(s);
  const handle = { ...FIX.cribTote, y: FIX.cribTote.y + 0.14 };
  const carry = madd(madd(k.shoulderR, UP, -0.54), k.rightT, 0.09);
  const grab = smooth((tau - attachedAt + 0.6) / 0.6);
  const raised = smooth((tau - attachedAt) / 0.8);
  s.hands.R = lerp(s.hands.R, lerp(handle, carry, raised), grab);
  if (s.knee) s.knee.R *= 1 - grab;
  s.grip.R = Math.max(s.grip.R, grab);
}

function inspectKeys(seg) {
  const P = seg.params;
  const node = { x: seg.x, z: seg.z };
  const yaw = seg.yaw;
  const r = rightOf(yaw);
  const handR = [];
  const look = [];
  const aim = [];
  const root = [{ t: 0, p: v3() }];
  const rest = v3(node.x + r.x * 0.2, groundHeight(node.x, node.z) + 1.15, node.z + r.z * 0.2 - 0.25);
  handR.push({ t: 0, p: rest });
  look.push({ t: 0, p: holePoint(P.wp, P.items[0].i) });
  aim.push({ t: 0, p: holePoint(P.wp, P.items[0].i) });
  for (const it of P.items) {
    const d = it.t1 - it.t0;
    const hp = holePoint(P.wp, it.i, 0);
    // From below and one side, so a raised head throws a shadow. For a high one the hand stays under
    // shoulder height, clear of the face, and goes nearer the skin.
    const light = add(madd(hp, hp.n, 0.25), v3(0.2, -0.1, 0)), most = groundHeight(node.x, node.z) + 1.3;
    const over = clamp((light.y - most) / 0.3, 0, 1);
    Object.assign(light, { y: Math.min(light.y, most), z: light.z - 0.12 * over });
    handR.push({ t: it.t0 + d * 0.3, p: light });
    handR.push({ t: it.t0 + d * 0.85, p: add(light, v3(0.01, -0.01, 0)) });
    look.push({ t: it.t0 + d * 0.25, p: hp });
    aim.push({ t: it.t0 + d * 0.25, p: hp });
    look.push({ t: it.t0 + d * 0.82, p: hp });
    aim.push({ t: it.t0 + d * 0.82, p: hp });
    const want = clamp(hp.x - node.x - 0.08, -0.6, 0.6);
    root.push({ t: it.t0, p: root[root.length - 1].p });
    root.push({ t: it.t0 + d * 0.3, p: v3(want, 0, 0) });
  }
  const end = P.sign ? P.sign[0] : P.dur;
  handR.push({ t: end, p: add(rest, root[root.length - 1].p) });
  root.push({ t: end, p: root[root.length - 1].p });
  root.push({ t: end + 0.8, p: v3() });
  return { handR, look, aim, root };
}

// ── Sampling entry points ─────────────────────────────────────────────────────

function sampleSeg(seg, t, ctx) {
  const tau = clamp(t - seg.t0, 0, seg.t1 - seg.t0);
  if (seg.kind === 'walk') return sampleWalk(seg, tau, ctx);
  const fn = POSES[seg.pose] || POSES.stand;
  const s = fn(seg, tau, { ...ctx, t: seg.t0 + tau });
  return s;
}

/** Index of the segment covering t (segments are contiguous and sorted). */
function segIndex(segs, t) {
  let lo = 0;
  let hi = segs.length - 1;
  if (t <= segs[0].t0) return 0;
  if (t >= segs[hi].t0) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid].t0 <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Gestures and braced palms fade like the rest of the body; where both poses have one, the stronger leads. */
function blendHold(a, b, w) {
  const out = {};
  const faded = (h, f) => (h ? { ...h, w: h.w * f } : null);
  if (a.pose || b.pose) {
    out.pose = {};
    for (const side of ['L', 'R']) {
      const [p, q] = [faded(a.pose?.[side], 1 - w), faded(b.pose?.[side], w)];
      if (p || q) out.pose[side] = (p?.w || 0) > (q?.w || 0) ? p : q || p;
    }
  }
  const point = faded(a.point?.R, 1 - w) || faded(b.point?.R, w);
  if (point) out.point = { R: point };
  if (a.brace || b.brace) {
    const reach = (h, f) => Math.max(h?.L || 0, h?.R || 0) * f;
    const lead = reach(a.brace, 1 - w) > reach(b.brace, w) ? a.brace : b.brace || a.brace;
    out.brace = { ...lead };
    for (const side of ['L', 'R']) out.brace[side] = lerpN(a.brace?.[side] || 0, b.brace?.[side] || 0, w);
  }
  if (a.knee || b.knee) out.knee = { L: lerpN(a.knee?.L || 0, b.knee?.L || 0, w), R: lerpN(a.knee?.R || 0, b.knee?.R || 0, w) };
  if (a.mouse || b.mouse) out.mouse = { R: lerpN(a.mouse?.R || 0, b.mouse?.R || 0, w), lift: (a.mouse || b.mouse).lift };
  if (a.typing || b.typing) out.typing = b.typing ? { ...b.typing, w: b.typing.w * w } : { ...a.typing, w: a.typing.w * (1 - w) };
  for (const key of ['cradleZ', 'cradleY', 'cradleRoll']) if (a[key] != null || b[key] != null) out[key] = b[key] ?? a[key];
  return out;
}

/** How far a tool follows its scripted aim (1) rather than hanging in the hand (0). */
const aimed = (s, side) => (s.tool[side] ? s.aimWeight?.[side] ?? 1 : 0);

export function blendSamples(a, b, w, gazeWeight = w) {
  if (w >= 1) return b;
  if (w <= 0) {
    if (gazeWeight) turnGaze(a, b, a, gazeWeight);
    return a;
  }
  const L = (p, q) => (p && q ? lerp(p, q, w) : q || p);
  const yaw = angleLerp(a.yaw, b.yaw, w);
  // Interpolate in body space so the hands travel around the hips on a turn.
  const rotated = (s, hand) => {
    const dx = hand.x - s.x, dz = hand.z - s.z;
    const c = Math.cos(yaw - s.yaw), sn = Math.sin(yaw - s.yaw);
    return v3(s.x + dx * c + dz * sn, hand.y, s.z + dz * c - dx * sn);
  };
  const sa = skeleton(a), sb = skeleton(b);
  const hand = (side) => {
    const p = a.hands[side], q = b.hands[side];
    if (!p || !q) return L(p && rotated(a, p), q && rotated(b, q));
    return arcLerp(rotated(a, p), rotated(b, q), w, lerp(rotated(a, sa[`shoulder${side}`]), rotated(b, sb[`shoulder${side}`]), w));
  };
  const leaving = b.feet.L.pitch != null;
  const pose = {
    x: leaving ? b.x : lerpN(a.x, b.x, w), y: lerpN(a.y, b.y, w), z: leaving ? b.z : lerpN(a.z, b.z, w),
    yaw,
    crouch: lerpN(a.crouch, b.crouch, w), lean: lerpN(a.lean, b.lean, w), twist: lerpN(a.twist, b.twist, w),
    side: lerpN(a.side || 0, b.side || 0, w), bob: lerpN(a.bob || 0, b.bob || 0, w), sink: lerpN(a.sink || 0, b.sink || 0, w),
    hipYaw: lerpN(a.hipYaw || 0, b.hipYaw || 0, w), hipRoll: lerpN(a.hipRoll || 0, b.hipRoll || 0, w),
    // The first stride already starts at the previous facing and stance.
    feet: leaving ? b.feet : { L: L(a.feet.L, b.feet.L), R: L(a.feet.R, b.feet.R) },
    hands: { L: hand('L'), R: hand('R') },
    grip: { L: lerpN(a.grip.L, b.grip.L, w), R: lerpN(a.grip.R, b.grip.R, w) },
    cradle: lerpN(a.cradle || 0, b.cradle || 0, w),
    // A walking target is a grip center, a working target is the tool axis.
    // Cross-fade both the orientation and the offset when raising or lowering it.
    tool: { L: L(a.tool.L, b.tool.L), R: L(a.tool.R, b.tool.R) },
    aimWeight: { L: lerpN(aimed(a, 'L'), aimed(b, 'L'), w), R: lerpN(aimed(a, 'R'), aimed(b, 'R'), w) },
    ...blendHold(a, b, w),
  };
  if (leaving) supportLegs(pose);
  turnGaze(a, b, pose, gazeWeight);
  return pose;
}

// A nearby chuck and a distant point down the aisle cannot be blended as
// world positions: the distant point would pull the head around in one frame.
function turnGaze(a, b, pose, w) {
  const direction = (s) => {
    const v = norm(sub(s.look, skeleton(s).head));
    const heading = angleLerp(s.yaw, Math.atan2(v.x, v.z), 1);
    return { offset: heading - s.yaw, pitch: clamp(Math.asin(v.y), -0.75, 0.6) };
  };
  const from = direction(a), to = direction(b);
  const pitch = lerpN(from.pitch, to.pitch, w);
  // A near reversal must follow the same side as the body, even when
  // the route crosses ±π while approaching a corner.
  const forward = fwdOf(angleLerp(a.yaw, b.yaw, w) + lerpN(from.offset, to.offset, w));
  pose.look = madd(madd(skeleton(pose).head, forward, Math.cos(pitch)), UP, Math.sin(pitch));
}

// Lead the turn with the eyes, then the shoulders and hips. Keep the
// scheduled departure, foot positions and first heel strike unchanged.
const TURN_LEAD = 0.44;
const TURN_END = 0.68;
function startWalk(previous, walk, t, ctx) {
  const tau = t - walk.t0;
  // Complete a panel lift or stow before moving its attachment frame.
  const busy = ['pickPanel', 'holdPanel', 'fasten', 'rework'].includes(previous.pose);
  const lead = busy ? 0 : 0.24;
  const a = sampleSeg(previous, t, ctx);
  const b = sampleWalk(walk, tau, ctx, lead * 0.7);
  const body = smooth((tau + lead) / (TURN_END + lead));
  const eyes = smooth((tau + TURN_LEAD) / (0.34 + TURN_LEAD));
  const pose = blendSamples(a, b, body, eyes);
  // Weight that was on one leg goes back over both in the same time.
  if (body > 0) { const [from] = walk.walk.points; pose.x += (a.x - from.x) * (1 - body); pose.z += (a.z - from.z) * (1 - body); }
  if (['kiosk', 'desk', 'setup', 'pack'].includes(previous.pose)) {
    // The hands come just off the keys, or the cart, and stay level until the body has stepped clear;
    // only then do the arms drop into their first swing.
    const lift = smooth((tau + 0.28) / 0.28) * (1 - smooth((tau - 0.2) / 0.5));
    const stepBack = 0.09 * smooth((tau + TURN_LEAD) / TURN_LEAD) * (1 - smooth((tau - 0.27) / 0.25));
    const away = mul(fwdOf(previous.yaw), -stepBack);
    pose.x += away.x;
    pose.z += away.z;
    for (const side of ['L', 'R']) {
      pose.hands[side] = add(pose.hands[side], away);
      if (walk.hold?.[side]) continue;
      const from = sub(a.hands[side], a);
      const over = lift * smooth(dot(from, fwdOf(a.yaw)) / 0.14); // a hand already back at the side just hangs
      const turned = add(mul(fwdOf(pose.yaw), dot(from, fwdOf(a.yaw))), mul(rightOf(pose.yaw), dot(from, rightOf(a.yaw))));
      const level = v3(pose.x + turned.x, a.hands[side].y + 0.07 * over, pose.z + turned.z);
      pose.hands[side] = lerp(pose.hands[side], level, over);
    }
    supportLegs(pose);
  }
  return pose;
}

/**
 * Still on the last step when the next job starts: the legs and the hips finish the walk, while the arms and the
 * trunk already do what the job asks of them, as seen from the body on its way.
 */
function arrive(walk, seg, t, ctx) {
  const a = sampleWalk(walk, t - walk.t0, ctx), b = sampleSeg(seg, t, ctx), turn = a.yaw - b.yaw, c = Math.cos(turn), n = Math.sin(turn);
  const along = (p) => v3(a.x + (p.x - b.x) * c + (p.z - b.z) * n, p.y - b.y + a.y, a.z + (p.z - b.z) * c - (p.x - b.x) * n);
  const { x, y, z, yaw, feet, hipYaw, hipRoll } = a, w = smooth((t - seg.t0) / 0.7);
  return supportLegs(blendSamples(a, { ...b, x, y, z, yaw, bob: a.bob + b.bob, feet, hipYaw, hipRoll, hands: { L: along(b.hands.L), R: along(b.hands.R) } }, w));
}

/** Full pose of an actor at time t. */
export function samplePose(tl, actorId, t) {
  const actor = tl.actors[actorId];
  const segs = actor.segs;
  const i = segIndex(segs, t);
  const seg = segs[i];
  const ctx = { tl, actor: actorId };
  const walkIndex = seg.kind === 'walk' ? i : i + 1;
  const walk = segs[walkIndex], previous = segs[walkIndex - 1];
  const tau = t - seg.t0;
  let pose;
  if (previous?.kind === 'pose' && walk?.kind === 'walk' && walk.blend !== false &&
      t >= walk.t0 - TURN_LEAD && t < walk.t0 + TURN_END) {
    pose = startWalk(previous, walk, t, ctx);
  } else if (segs[i - 1]?.kind === 'walk' && t < segs[i - 1].t1) {
    pose = arrive(segs[i - 1], seg, t, ctx);
  } else {
    pose = sampleSeg(seg, t, ctx);
    if (i > 0 && tau < BLEND && seg.blend !== false && !seg.params?.arrive) {
      const prev = sampleSeg(segs[i - 1], segs[i - 1].t1, ctx);
      pose = blendSamples(prev, pose, smooth(tau / BLEND));
    }
  }
  const panel = propState(tl, 'panel', t);
  if (panel?.mode === 'carry' && panel.actor === actorId) carryPanelGrip(pose, carryFrame(pose));
  return pose;
}

export { POSES, TOOL };
