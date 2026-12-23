/**
 * Finger poses that depend on the hand's own bones: hanging relaxed, closed round a torch, and
 * holding a tablet by its edge. Each is worked out once per hand, by closing every joint until it
 * touches. A pose is a rotation per joint in the hand's bind frame, so poses can be mixed.
 *
 * Positions are measured from the wrist along three directions: `dir` to the knuckles, `side`
 * toward the index finger, `normal` out of the palm.
 */
import { MathUtils, Quaternion as Q4, Vector3 as V3 } from '../../vendor/three.min.js';

const { clamp } = MathUtils;
const PALM = 0.106; // the hand these numbers were measured on: wrist to knuckles
const FLESH = [0.0095, 0.0085, 0.0072]; // half the thickness of a finger at each bone
const turn = (axis, a) => new Q4().setFromAxisAngle(axis, a);

/** Joints of a finger posed by local rotations, in the bind frame, measured from the wrist. */
function chain(arm, F, L) {
  const q = new Q4(), at = [F.pts[0].clone().sub(arm.W)], rot = [];
  for (let n = 0; n < 3; n++) {
    q.multiply(L[n]); rot.push(q.clone());
    at.push(F.pts[n + 1].clone().sub(F.pts[n]).applyQuaternion(q).add(at[n]));
  }
  return { at, rot };
}

/** Swings a finger sideways about the palm's normal, then bends it in its own plane. swing > 0 goes toward the little finger. */
function bent(arm, F, swing, bend) {
  const s = arm.side === 'L' ? 1 : -1;
  return [turn(arm.normal, -s * swing).multiply(turn(F.axes[0], bend[0])), turn(F.axes[1], bend[1]), turn(F.axes[2], bend[2])];
}

/** The thumb's own hinge: its bones already lie a little bent, and that shows which way they bend. */
function thumbAxis(F) {
  const d = [1, 2].map((n) => F.pts[n + 1].clone().sub(F.pts[n]).normalize());
  return new V3().crossVectors(d[0], d[1]).normalize();
}

/** x: swing about the palm's normal, lift about the sideways axis, roll about the thumb itself, two bends. */
function thumbBy(arm, F, x) {
  const hinge = thumbAxis(F), own = F.pts[1].clone().sub(F.pts[0]).normalize();
  return [turn(arm.normal, x[0]).multiply(turn(sideOf(arm), x[1])).multiply(turn(own, x[2])), turn(hinge, x[3]), turn(hinge, x[4])];
}

export const sideOf = (arm) => arm.across.clone().multiplyScalar(arm.side === 'R' ? 1 : -1);

/** The thumb pose with the lowest cost. Same start, same steps: same answer every time. */
function solveThumb(arm, F, cost) {
  const low = [-1.3, -1.3, -0.9, -0.35, -0.3], high = [1.3, 1.3, 0.9, 0.9, 1.1];
  let best = [0, 0, 0, 0.1, 0.1], c = Infinity;
  const value = (x) => { const L = thumbBy(arm, F, x), k = chain(arm, F, L); return cost(k) + 0.35 * (x[0] ** 2 + x[1] ** 2) + 0.9 * x[2] ** 2 + 0.25 * ((x[3] - 0.15) ** 2 + (x[4] - 0.2) ** 2); };
  for (const start of [[0, 0, 0, 0.1, 0.1], [0.5, 0, 0, 0.2, 0.2], [-0.5, 0, 0, 0.2, 0.2], [0.4, 0.4, 0, 0.2, 0.2], [-0.4, 0.4, 0, 0.2, 0.2], [0.4, -0.4, 0, 0.2, 0.2], [-0.4, -0.4, 0, 0.2, 0.2]]) {
    let x = start.slice(), v = value(x), step = 0.3;
    while (step > 0.002) {
      let moved = false;
      for (let i = 0; i < 5; i++) {
        for (const d of [step, -step]) {
          const y = x.slice(); y[i] = clamp(y[i] + d, low[i], high[i]);
          const w = value(y);
          if (w < v - 1e-9) { x = y; v = w; moved = true; break; }
        }
      }
      if (!moved) step *= 0.5;
    }
    if (v < c) { c = v; best = x; }
  }
  return thumbBy(arm, F, best);
}

const point = (arm, a, s, n) => arm.dir.clone().multiplyScalar(a).addScaledVector(sideOf(arm), s).addScaledVector(arm.normal, n);
const pad = (F, k) => new V3().crossVectors(thumbAxis(F), F.pts[3].clone().sub(F.pts[2]).normalize()).applyQuaternion(k.rot[2]);

/** How far each finger of a hand at ease turns to lie beside the next. In the bind pose they are spread. */
const TOGETHER = [0, 0, 0.2, -0.03, -0.25, -0.36];

/** Hanging, nothing in it: fingers side by side, each a little more bent than the one before, the thumb beside the index. */
function relaxed(arm) {
  const u = arm.palmLen / PALM, poses = {};
  for (const F of arm.fingers) {
    if (F.i === 1) {
      const tip = point(arm, 0.116 * u, 0.041 * u, 0.034 * u), inner = sideOf(arm).multiplyScalar(-1).addScaledVector(arm.normal, 0.25).normalize();
      poses[1] = solveThumb(arm, F, (k) => k.at[3].distanceToSquared(tip) / (0.006 * u) ** 2 + 1.5 * (1 - pad(F, k).dot(inner)));
    } else poses[F.i] = bent(arm, F, TOGETHER[F.i], [0.13 + 0.07 * (F.i - 2), 0.3 + 0.07 * (F.i - 2), 0.17 + 0.03 * (F.i - 2)]);
  }
  return poses;
}

/** Shortest distance from a bone to a line. */
function gap(a, b, c, h) {
  let least = Infinity;
  for (let i = 0; i <= 6; i++) { const p = a.clone().lerp(b, i / 6).sub(c); least = Math.min(least, p.addScaledVector(h, -p.dot(h)).length()); }
  return least;
}

/** Where a torch lies in the palm: its middle, and the direction of its beam. It crosses from the heel to the index finger. */
export function torchIn(arm, grip) {
  const u = arm.palmLen / PALM;
  return { c: point(arm, 0.071 * u, 0.004 * u, grip.r + 0.0145 * u), h: arm.dir.clone().multiplyScalar(Math.cos(grip.slant)).addScaledVector(sideOf(arm), Math.sin(grip.slant)) };
}

function round(arm, grip) {
  const u = arm.palmLen / PALM, { c, h } = torchIn(arm, grip), poses = {}, swing = [0, 0, 0.16, 0, -0.17, -0.26], most = [1.45, 1.65, 0.95];
  for (const F of arm.fingers) {
    if (F.i === 1) continue;
    const bend = [0, 0, 0];
    for (let n = 0; n < 3; n++) {
      // Close the joint until the bone beyond it, or for the first two the next joint's reach, meets the barrel.
      let last = 0;
      for (let b = 0; b <= most[n] * (F.i === 5 ? 0.82 : 1); b += 0.02) {
        bend[n] = b;
        const { at } = chain(arm, F, bent(arm, F, swing[F.i], bend));
        if (gap(at[n], at[n + 1], c, h) < grip.r + FLESH[n] * u && b > 0.02) break;
        last = b;
      }
      bend[n] = last;
    }
    poses[F.i] = bent(arm, F, swing[F.i], bend);
  }
  // The thumb lies along the barrel, opposite the fingertips, and points where the light goes.
  const index = chain(arm, arm.fingers.find((F) => F.i === 2), poses[2]).at, F = arm.fingers.find((f) => f.i === 1), R = grip.r + 0.0088 * u;
  poses[1] = solveThumb(arm, F, (k) => {
    const tip = k.at[2].clone().lerp(k.at[3], 0.6).sub(c), along = tip.dot(h), off = tip.clone().addScaledVector(h, -along), d = k.at[3].clone().sub(k.at[2]).normalize();
    let near = 0;
    for (let n = 0; n < 3; n++) for (const p of [k.at[2], k.at[3], k.at[2].clone().lerp(k.at[3], 0.5)]) near += Math.max(0, 0.0175 * u - gap(index[n], index[n + 1], p, new V3())) ** 2;
    return ((off.length() - R) / 0.0015) ** 2 + (Math.max(0, R + 0.002 - gap(k.at[1], k.at[2], c, h)) / 0.002) ** 2 + 3 * (1 - d.dot(h)) + ((along - 0.045 * u) / 0.012) ** 2 + near / 0.002 ** 2 + 1.5 * (1 + pad(F, k).dot(off.normalize()));
  });
  return poses;
}

/** A fist round a handle, r thick: the thumb crosses over on the far side and lies on it, just above the index finger. */
function clasp(arm, r) {
  const u = arm.palmLen / PALM, F = arm.fingers.find((f) => f.i === 1), h = sideOf(arm), c = point(arm, arm.fist.along, 0, arm.fist.normal), R = r + 0.0098 * u;
  const others = [2, 3].map((i) => { const f = arm.fingers.find((g) => g.i === i); return chain(arm, f, hinged(arm, f, FIST(i), (3.5 - i) * -0.06)).at; });
  const goal = arm.dir.clone().multiplyScalar(0.92).addScaledVector(h, -0.3).normalize();
  return solveThumb(arm, F, (k) => {
    const tip = k.at[2].clone().lerp(k.at[3], 0.6).sub(c), up = tip.dot(h), off = tip.clone().addScaledVector(h, -up), d = k.at[3].clone().sub(k.at[2]).normalize();
    let near = 0;
    for (const o of others) for (let n = 0; n < 3; n++) for (const p of [k.at[2], k.at[3], k.at[2].clone().lerp(k.at[3], 0.5)]) near += Math.max(0, 0.0165 * u - gap(o[n], o[n + 1], p, new V3())) ** 2;
    return ((off.length() - R) / 0.003) ** 2 + (Math.max(0, R - gap(k.at[1], k.at[2], c, h)) / 0.003) ** 2 + 4 * (1 - d.dot(goal)) + ((up - 0.036 * u) / 0.008) ** 2 + near / 0.003 ** 2 + 2 * (1 + pad(F, k).dot(off.normalize())) + 3 * (1 - off.dot(arm.normal));
  });
}

/** Joint angles of a fist, for hinged(). */
export const FIST = (i) => (i === 1 ? [0.42, 0.62, 0.5] : i === 2 ? [0.5, 0.95, 0.55] : [0.98 + 0.05 * (i - 3), 1.12, 0.62]);

/** Something small between thumb and index finger, r thick: the pose, where the thing is, and which way the two fingertips point (in the plane of dir and normal). */
function pinch(arm, r) {
  const u = arm.palmLen / PALM, poses = {}, bend = { 2: [0.62, 0.62, 0.2], 3: [0.7, 0.72, 0.26], 4: [0.74, 0.82, 0.32], 5: [0.72, 0.85, 0.34] };
  for (const F of arm.fingers) if (F.i > 1) poses[F.i] = together(arm, F, bend[F.i], F.i === 2 ? 0.7 : 1);
  const index = arm.fingers.find((f) => f.i === 2), k2 = chain(arm, index, poses[2]), d = k2.at[3].clone().sub(k2.at[2]).normalize();
  const face = new V3().crossVectors(index.axes[2], index.pts[3].clone().sub(index.pts[2]).normalize()).applyQuaternion(k2.rot[2]);
  const at = k2.at[2].clone().lerp(k2.at[3], 0.72).addScaledVector(face, FLESH[2] * u + r), tip = at.clone().addScaledVector(face, r + 0.0085 * u);
  const F = arm.fingers.find((f) => f.i === 1);
  poses[1] = solveThumb(arm, F, (k) => {
    const t = k.at[2].clone().lerp(k.at[3], 0.7), own = k.at[3].clone().sub(k.at[2]).normalize();
    return t.distanceToSquared(tip) / 0.0015 ** 2 + 3 * (1 + pad(F, k).dot(face)) + 2 * (1 - own.dot(d));
  });
  const thumb = chain(arm, F, poses[1]), both = d.add(thumb.at[3].clone().sub(thumb.at[2]).normalize());
  return { poses, at, angle: Math.atan2(both.dot(arm.normal), both.dot(arm.dir)) };
}

/** A tablet lies on the open fingers with its edge against the web of the thumb, and the thumb holds it down. T: the edge's distance from the wrist, and the glass's height over the palm. */
function plate(arm, T) {
  const u = arm.palmLen / PALM, poses = {}, swing = [0, 0, 0.07, 0, -0.12, -0.2];
  for (const F of arm.fingers) if (F.i > 1) poses[F.i] = bent(arm, F, swing[F.i], [-0.1, 0, 0].map((b, n) => b + [0.06, 0.05, 0.04][n] * (F.i - 2) * 0.5));
  const F = arm.fingers.find((f) => f.i === 1), a = Math.PI / 4, e = [Math.cos(a), Math.sin(a)], q = [Math.sin(a), -Math.cos(a)];
  const tip = point(arm, T.web + 0.03 * u * e[0] + 0.017 * q[0], 0.03 * u * e[1] + 0.017 * q[1], T.glass + 0.0085 * u);
  poses[1] = solveThumb(arm, F, (k) => {
    const t = k.at[2].clone().lerp(k.at[3], 0.65), joint = k.at[2].dot(arm.normal);
    return t.distanceToSquared(tip) / 0.003 ** 2 + 2.5 * (1 + pad(F, k).dot(arm.normal)) + (Math.max(0, T.glass + 0.011 * u - joint) / 0.003) ** 2;
  });
  return poses;
}

/** Bends about the hinges alone, as the closing fist and the flat hand use them. */
export function hinged(arm, F, bend, spread = 0, roll = 0) {
  const thumb = F.i === 1, s = arm.side === 'L' ? 1 : -1;
  const L = [0, 1, 2].map((n) => turn(F.axes[n], thumb ? bend[n] * 0.9 : bend[n] - [0.1, 0.12, 0.08][n]));
  if (spread) L[0].multiply(turn(arm.normal, spread * s));
  if (roll) L[0].multiply(turn(F.dir, -s * roll));
  return L;
}

/** Fingers bent by the given angles, closed up sideways by the given share. */
export const together = (arm, F, bend, share = 1) => bent(arm, F, TOGETHER[F.i] * share, bend);

export function mix(a, b, w) { return w <= 0 ? a : w >= 1 ? b : a.map((q, n) => q.clone().slerp(b[n], w)); }

/** The poses of one hand, worked out when first asked for. */
export function handPoses(arm, tablet) {
  const made = {};
  return {
    get relaxed() { return (made.relaxed ??= relaxed(arm)); },
    get thumb() { return (made.thumb ??= clasp(arm, 0.0165)); },
    get pinch() { return (made.pinch ??= pinch(arm, 0.0052)); },
    get plate() { return (made.plate ??= plate(arm, tablet)); },
    torch(grip) { return (made.torch ??= round(arm, grip)); },
  };
}
