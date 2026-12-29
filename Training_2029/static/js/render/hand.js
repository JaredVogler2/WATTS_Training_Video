/**
 * Finger poses that depend on the hand's own bones: hanging relaxed, open for something it is about to
 * take, closed round a handle, a bar or a torch, holding a thin wall or a tablet by its edge, and spanning a case.
 * Each is worked out once per hand, by closing every joint until it touches. A pose is a rotation per
 * joint in the hand's bind frame, so poses can be mixed.
 *
 * Positions are measured from the wrist along three directions: `dir` to the knuckles, `side`
 * toward the index finger, `normal` out of the palm.
 */
import { MathUtils, Quaternion as Q4, Vector3 as V3 } from '../../vendor/three.min.js';
import { MOUSE } from '../core/layout.js';

const { clamp } = MathUtils;
export const PALM = 0.106; // the hand these numbers were measured on: wrist to knuckles
const FLESH = [0.0098, 0.0089, 0.0076]; // half the thickness of a gloved finger at each bone
const SKIN = 0.0172; // from the bones of the palm to where a thing pressed into it lies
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
  const value = (x) => { const L = thumbBy(arm, F, x), k = { ...chain(arm, F, L), L }; return cost(k) + 0.35 * (x[0] ** 2 + x[1] ** 2) + 0.9 * x[2] ** 2 + 0.25 * ((x[3] - 0.15) ** 2 + (x[4] - 0.2) ** 2); };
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

/** Where the middle of a handle or a bar lies in the closed hand, measured from the wrist: along the palm, and out of it. */
export const seat = (arm, grip) => ({ along: 0.9 * arm.palmLen, normal: SKIN * arm.palmLen / PALM + grip.side });

/** The angles with the lowest cost, by small steps from a start. */
function settle(cost, x, low, high, step = 0.24) {
  let v = cost(x);
  while (step > 0.004) {
    let moved = false;
    for (let i = 0; i < x.length; i++) {
      for (const d of [step, -step]) {
        const y = x.slice(); y[i] = clamp(y[i] + d, low[i], high[i]);
        const w = cost(y);
        if (w < v - 1e-9) { x = y; v = w; moved = true; break; }
      }
    }
    if (!moved) step *= 0.5;
  }
  return x;
}

/** How fingers that are spread in the bind pose come side by side when they close. */
const CLOSED = [0, 0, 0.16, 0, -0.17, -0.26];

/**
 * Closed round a handle or a bar that runs across the palm. grip: half its width (side), how far it reaches behind and
 * before its middle, how round its corners are, and for the fingers on a trigger how far the front of that stands off.
 */
function wrapped(arm, grip) {
  const u = arm.palmLen / PALM, { along, normal } = seat(arm, grip), poses = {}, most = [1.5, 1.85, 1.25], far = normal + grip.side;
  const mid = along + (grip.front - grip.back) / 2, half = (grip.front + grip.back) / 2 - grip.round;
  const off = (p) => {
    const x = Math.abs(p.dot(arm.dir) - mid) - half, y = Math.abs(p.dot(arm.normal) - normal) - (grip.side - grip.round);
    return Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - grip.round;
  };
  const least = (a, b) => { let d = Infinity; for (let i = 0; i <= 6; i++) d = Math.min(d, off(a.clone().lerp(b, i / 6))); return d; };
  for (const F of arm.fingers) {
    if (F.i === 1) continue;
    let bend = [0, 0, 0];
    if (grip.trigger?.[F.i]) {
      // Beside the housing to the front, and back across the trigger with the last bone.
      const front = along + grip.trigger[F.i] + FLESH[2] * u;
      bend = settle((x) => {
        const { at } = chain(arm, F, bent(arm, F, CLOSED[F.i], x)), pad = at[2].clone().lerp(at[3], 0.55);
        const near = Math.max(0, FLESH[0] * u - least(at[0], at[1])) + Math.max(0, FLESH[1] * u - least(at[1], at[2]));
        return ((pad.dot(arm.dir) - front) / 0.002) ** 2 + ((pad.dot(arm.normal) - normal) / 0.004) ** 2 + (near / 0.002) ** 2 + 2 * (x[2] - 0.45 * x[1]) ** 2 + 0.3 * x[0] ** 2;
      }, [0.1, 1.2, 0.5], [-0.15, 0, 0], [1, 1.9, 1.1]);
    } else {
      for (let n = 0; n < 3; n++) {
        let last = 0;
        for (let b = 0; b <= most[n] * (F.i === 5 ? 0.9 : 1); b += 0.02) {
          bend[n] = b;
          const { at } = chain(arm, F, bent(arm, F, CLOSED[F.i], bend));
          if (least(at[n], at[n + 1]) < FLESH[n] * u && b > 0.02) break;
          last = b;
        }
        bend[n] = last;
      }
    }
    poses[F.i] = bent(arm, F, CLOSED[F.i], bend);
  }
  // The thumb crosses over behind the handle and lies along its far side, just above the fingertips.
  const F = arm.fingers.find((f) => f.i === 1), h = sideOf(arm), T = 0.0105 * u;
  const others = [2, 3, 4].map((i) => chain(arm, arm.fingers.find((f) => f.i === i), poses[i]).at);
  const goal = arm.dir.clone().multiplyScalar(0.94).addScaledVector(h, -0.22).normalize();
  poses[1] = solveThumb(arm, F, (k) => {
    const tip = k.at[2].clone().lerp(k.at[3], 0.6), d = k.at[3].clone().sub(k.at[2]).normalize();
    let near = 0;
    for (const o of others) for (let n = 0; n < 3; n++) for (const p of [k.at[2], k.at[3], k.at[2].clone().lerp(k.at[3], 0.5)]) near += Math.max(0, 0.0178 * u - gap(o[n], o[n + 1], p, new V3())) ** 2;
    return ((off(tip) - T) / 0.0025) ** 2 + (Math.max(0, T - least(k.at[1], k.at[2])) / 0.0025) ** 2 + (Math.max(0, T - off(k.at[3])) / 0.0025) ** 2
      + 4 * (1 - d.dot(goal)) + ((tip.dot(h) - 0.034 * u) / 0.009) ** 2 + near / 0.003 ** 2 + 2 * (1 + pad(F, k).dot(arm.normal)) + (Math.max(0, far - tip.dot(arm.normal)) / 0.004) ** 2;
  });
  return poses;
}

/** Open for something it is about to take: fingers a little bent and side by side, the thumb out opposite them. */
function open(arm) {
  const u = arm.palmLen / PALM, poses = {}, tip = point(arm, 0.092 * u, 0.046 * u, 0.062 * u);
  for (const F of arm.fingers) if (F.i > 1) poses[F.i] = bent(arm, F, TOGETHER[F.i] * 0.7, [0.24, 0.42, 0.22].map((b, n) => b + 0.03 * n * (F.i - 2)));
  poses[1] = solveThumb(arm, arm.fingers.find((f) => f.i === 1), (k) => k.at[3].distanceToSquared(tip) / 0.004 ** 2 + 2 * (1 + pad(arm.fingers.find((f) => f.i === 1), k).dot(arm.normal)));
  return poses;
}

/**
 * Over a flat case, from above: fingertips down its far side, the thumb down the near one. span: how wide it is, how high
 * the palm lies over its lid, how far from the wrist its middle is, and how deep the fingertips reach down.
 */
function over(arm, span) {
  const u = arm.palmLen / PALM, poses = {}, lid = span.over * u, mid = span.along * u, down = lid + span.deep * u;
  const reach = (F, L, edge, way) => {
    const { at } = chain(arm, F, L), tip = at[2].clone().lerp(at[3], 0.6), d = at[3].clone().sub(at[2]).normalize(), flesh = F.i === 1 ? 0.0105 * u : FLESH[2] * u;
    let sunk = 0;
    // Bones over the lid stay above it; the ones past its edge stay outside.
    for (let n = 0; n < 3; n++) for (let i = 0; i <= 4; i++) { const p = at[n].clone().lerp(at[n + 1], i / 4), out = way * (p.dot(arm.dir) - edge); sunk += Math.max(0, Math.min(flesh - out, p.dot(arm.normal) - lid + flesh)) ** 2; }
    return { cost: ((way * (tip.dot(arm.dir) - edge) - flesh) / 0.0015) ** 2 + ((tip.dot(arm.normal) - down) / 0.006) ** 2 + sunk / 0.002 ** 2 + 1.5 * (1 - d.dot(arm.normal)), tip };
  };
  for (const F of arm.fingers) {
    if (F.i === 1) {
      poses[1] = solveThumb(arm, F, (k) => {
        const L = reach(F, k.L, mid - span.wide / 2, -1);
        return L.cost + ((L.tip.dot(sideOf(arm)) - span.thumb * u) / 0.006) ** 2 + 2 * (1 - pad(F, k).dot(arm.dir));
      });
    } else {
      const x = settle((b) => reach(F, bent(arm, F, CLOSED[F.i] * 0.6, b), mid + span.wide / 2, 1).cost + 0.5 * (b[2] - 0.4 * b[1]) ** 2, [0.3, 0.8, 0.3], [-0.35, 0, 0], [1.2, 1.7, 0.9]);
      poses[F.i] = bent(arm, F, CLOSED[F.i] * 0.6, x);
    }
  }
  return poses;
}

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

/**
 * A tablet lies on the open fingers with its edge against the web of the thumb, and the thumb holds it down; the wall of a box
 * is held the same way. T: the edge's distance from the wrist, its angle to the palm, and how high the thumb's side lies over the bones.
 */
function plate(arm, T) {
  const u = arm.palmLen / PALM, poses = {}, swing = [0, 0, 0.07, 0, -0.12, -0.2];
  for (const F of arm.fingers) if (F.i > 1) poses[F.i] = bent(arm, F, swing[F.i], [-0.1, 0, 0].map((b, n) => b + [0.06, 0.05, 0.04][n] * (F.i - 2) * 0.5));
  const F = arm.fingers.find((f) => f.i === 1), a = T.angle ?? Math.PI / 4, e = [Math.cos(a), Math.sin(a)], q = [Math.sin(a), -Math.cos(a)];
  const tip = point(arm, T.web + 0.03 * u * e[0] + 0.017 * q[0], 0.03 * u * e[1] + 0.017 * q[1], T.glass + 0.0085 * u);
  poses[1] = solveThumb(arm, F, (k) => {
    const t = k.at[2].clone().lerp(k.at[3], 0.65), joint = k.at[2].dot(arm.normal);
    return t.distanceToSquared(tip) / 0.003 ** 2 + 2.5 * (1 + pad(F, k).dot(arm.normal)) + (Math.max(0, T.glass + 0.011 * u - joint) / 0.003) ** 2;
  });
  return poses;
}

/** Laid on a surface that the palm touches: every fingertip comes down to it, the thumb lies beside the hand. LAID: from the bones of the palm to that surface. */
export const LAID = 0.02;
function flat(arm) {
  const u = arm.palmLen / PALM, poses = {}, out = arm.dir.clone().multiplyScalar(0.74).addScaledVector(sideOf(arm), 0.67).normalize();
  for (const F of arm.fingers) {
    // How far a bone sinks below the surface, with the flesh around it.
    const sunk = (p, flesh) => p.dot(arm.normal) - (LAID - flesh) * u;
    if (F.i === 1) {
      poses[1] = solveThumb(arm, F, (k) => {
        const way = (n) => k.at[n + 1].clone().sub(k.at[n]).normalize().dot(out);
        let deep = 0;
        for (let n = 1; n < 4; n++) for (const p of [k.at[n], k.at[n].clone().lerp(k.at[n - 1], 0.4)]) deep += Math.max(0, sunk(p, 0.0112)) ** 2;
        return deep / 0.001 ** 2 + (sunk(k.at[3], 0.0095) / 0.004) ** 2 + 3 * (1 - way(1)) + 4 * (1 - way(2)) + 0.8 * (1 - pad(F, k).dot(arm.normal));
      });
    } else {
      const x = settle((b) => {
        const { at } = chain(arm, F, bent(arm, F, TOGETHER[F.i] * 0.35, b));
        return (sunk(at[3], FLESH[2]) / 0.001) ** 2 + (Math.max(0, sunk(at[2], FLESH[1])) / 0.001) ** 2 + (b[1] - 0.09) ** 2 + (b[2] - 0.05) ** 2;
      }, [0.1, 0.09, 0.05], [-0.35, 0, 0], [0.8, 0.6, 0.4]);
      poses[F.i] = bent(arm, F, TOGETHER[F.i] * 0.35, x);
    }
  }
  return poses;
}

/** On a computer mouse: the palm on its hump, two fingers on the buttons, thumb and ring finger down its sides. */
/** How high the shell of mouse() in set.py stands over its pad, x ahead of its middle and z beside it. */
function shell(x, z) {
  const a = Math.sign(x) * (Math.abs(x) / 0.053) ** 1.25;
  if (Math.abs(a) >= 1) return 0;
  const wide = 0.03 * Math.sqrt(1 - Math.abs(a) ** 3.4) * (1 - 0.07 * Math.exp(-((a * 2.2) ** 2))), b = (Math.abs(z) / wide) ** 1.25;
  return b >= 1 ? 0 : 0.0035 + 0.037 * Math.sqrt(Math.max(0, 1 - Math.abs(a + 0.18) ** 3)) * (1 - 0.16 * a) * (1 - b ** 2.6) ** 0.6;
}
function mouse(arm) {
  const u = arm.palmLen / PALM, poses = {}, c = Math.cos(MOUSE.slope), s = Math.sin(MOUSE.slope);
  const over = (p) => { const a = p.dot(arm.dir), n = p.dot(arm.normal); return [a * c + n * s - MOUSE.ahead * u, p.dot(sideOf(arm)), MOUSE.wrist * u + a * s - n * c]; };
  const goal = { 1: [0.004, 0.039, 0.013], 2: [0.037, 0.011, null], 3: [0.039, -0.011, null], 4: [0.02, -0.038, 0.012], 5: [-0.004, -0.044, 0.011] };
  const cost = (F, at) => {
    const flesh = F.i === 1 ? 0.0105 * u : FLESH[2] * u, [x, z, h] = goal[F.i], tip = over(at[2].clone().lerp(at[3], 0.6));
    let sunk = 0;
    for (let n = 1; n < 3; n++) for (let i = 1; i <= 4; i++) { const p = over(at[n].clone().lerp(at[n + 1], i / 4)); sunk += Math.max(0, Math.max(shell(p[0], p[1]), 0) + flesh - p[2]) ** 2; }
    return ((tip[0] - x) / 0.004) ** 2 + ((tip[1] - z) / 0.003) ** 2 + ((tip[2] - (h ?? shell(tip[0], tip[1]) + flesh)) / 0.0015) ** 2 + sunk / 0.002 ** 2;
  };
  for (const F of arm.fingers) {
    if (F.i === 1) poses[1] = solveThumb(arm, F, (k) => cost(F, k.at) + 1.5 * (1 + pad(F, k).dot(sideOf(arm))));
    else {
      const by = ([w, ...b]) => bent(arm, F, w, b);
      poses[F.i] = by(settle((x) => cost(F, chain(arm, F, by(x)).at) + 2 * (x[0] - TOGETHER[F.i]) ** 2 + 0.6 * (x[3] - 0.5 * x[2]) ** 2, [TOGETHER[F.i], 0.3, 0.4, 0.2], [-0.6, -0.4, 0, 0], [0.6, 1.2, 1.4, 0.9]));
    }
  }
  return poses;
}

/** Bends about the hinges alone, as a cradling hand uses them. */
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

// Angles (radians) fitted to the stationary, tapered motor in props.py.
// Each digit has a different axial station. The index stops short of the chuck.
// Rows give MCP, PIP and DIP flexion followed by sideways swing.
function motor(arm) {
  const shape = [
    null, null, [0.64, 0.26, 0.375, 0.5], [0.745, 0.56, 0.37, 0.125],
    [0.775, 0.62, 0.235, -0.207], [0.722, 0.545, 0.235, -0.5],
  ];
  const poses = {};
  for (const F of arm.fingers) {
    poses[F.i] = F.i === 1 ? thumbBy(arm, F, [-0.083, -0.263, -0.457, 0.652, 0.08])
      : bent(arm, F, shape[F.i][3], shape[F.i]);
  }
  return poses;
}

// Put the distal pad across the trigger. The middle phalanx takes up the
// clearance first. The distal joint then flexes against the spring.
export function squeeze(arm, F, pressure) {
  return bent(arm, F, -0.02, [-0.32, 0.75 + 0.162 * pressure, 0.85 + 0.25 * pressure ** 2]);
}

/** The poses of one hand, worked out when first asked for. A grip says what is held: a torch, a wall, a case, or else a handle or a bar. */
export function handPoses(arm, tablet) {
  const made = {}, held = new Map();
  return {
    get motor() { return (made.motor ??= motor(arm)); },
    get relaxed() { return (made.relaxed ??= relaxed(arm)); },
    get open() { return (made.open ??= open(arm)); },
    get pinch() { return (made.pinch ??= pinch(arm, 0.0052)); },
    get plate() { return (made.plate ??= plate(arm, tablet)); },
    get flat() { return (made.flat ??= flat(arm)); },
    get mouse() { return (made.mouse ??= mouse(arm)); },
    on(grip) {
      if (!held.has(grip)) held.set(grip, grip.slant ? round(arm, grip) : grip.web ? plate(arm, grip) : grip.wide ? over(arm, grip) : wrapped(arm, grip));
      return held.get(grip);
    },
  };
}
