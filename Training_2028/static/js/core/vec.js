/** Tiny immutable 3-vector helpers on plain {x, y, z} objects (no three.js dependency). */
export const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const madd = (a, b, s) => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const len = (a) => Math.hypot(a.x, a.y, a.z);
export const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const UP = Object.freeze({ x: 0, y: 1, z: 0 });

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
export const lerpN = (a, b, t) => a + (b - a) * t;

/** Facing direction for a yaw (yaw 0 → +z, +π/2 → +x). */
export const fwdOf = (yaw) => ({ x: Math.sin(yaw), y: 0, z: Math.cos(yaw) });
/** The actor's right-hand side for a yaw (forward × up). */
export const rightOf = (yaw) => ({ x: -Math.cos(yaw), y: 0, z: Math.sin(yaw) });
export const yawToward = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

export function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * Interpolate a list of time keys [{t, p}] (p is a vector) with smoothstep between keys.
 * Before the first key / after the last, the end values hold.
 */
export function keyLerp(keys, t) {
  if (!keys.length) return null;
  if (t <= keys[0].t) return keys[0].p;
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].t) {
      const a = keys[i - 1], b = keys[i];
      const span = b.t - a.t;
      return span <= 1e-6 ? b.p : lerp(a.p, b.p, smooth((t - a.t) / span));
    }
  }
  return keys[keys.length - 1].p;
}

/**
 * From a to b around the shoulder c. A hand taken from the hip to overhead swings around the joint;
 * on a straight line it would graze the shoulder and the forearm would whip over. Short moves stay straight.
 */
export function arcLerp(a, b, w, c) {
  const p = lerp(a, b, w), u = sub(a, c), v = sub(b, c), ra = len(u), rb = len(v);
  if (ra < 0.15 || rb < 0.15) return p;
  const angle = Math.acos(Math.min(1, Math.max(-1, dot(u, v) / ra / rb)));
  const round = smooth((angle - 0.6) / 0.6) * (1 - smooth((angle - 2.6) / 0.4));
  if (round <= 0) return p;
  const k = Math.sin(angle), q = add(mul(u, Math.sin((1 - w) * angle) / k / ra), mul(v, Math.sin(w * angle) / k / rb));
  return lerp(p, madd(c, q, lerpN(ra, rb, w)), round);
}

/** keyLerp for a hand, around the shoulder c. */
export function keyArc(keys, t, c) {
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t > a.t && t <= b.t && b.t - a.t > 1e-6) return arcLerp(a.p, b.p, smooth((t - a.t) / (b.t - a.t)), c);
  }
  return keyLerp(keys, t);
}

/** Scalar version of keyLerp. */
export function keyLerpN(keys, t) {
  if (!keys.length) return 0;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].t) {
      const a = keys[i - 1], b = keys[i];
      const span = b.t - a.t;
      return span <= 1e-6 ? b.v : lerpN(a.v, b.v, smooth((t - a.t) / span));
    }
  }
  return keys[keys.length - 1].v;
}

/**
 * The moments n·step around t and their weights: a bell, `half` to each side. A mean taken this way, on moments that
 * stay put while t moves on, is smooth wherever what it is taken of has a corner.
 */
export function bell(t, half, step) {
  const out = [];
  let sum = 0;
  for (let n = Math.ceil((t - half) / step); n * step < t + half; n++) {
    const w = Math.cos((Math.PI / 2) * (n * step - t) / half) ** 2;
    out.push([n, w]); sum += w;
  }
  return out.map(([n, w]) => [n, w / sum]);
}

/** Cheap deterministic noise in -1..1 for tool vibration and idle sway. */
export function wobble(t, seed = 0) {
  return Math.sin(t * 2.1 + seed) * 0.5 + Math.sin(t * 3.7 + seed * 1.7) * 0.3 + Math.sin(t * 7.3 + seed * 2.3) * 0.2;
}
