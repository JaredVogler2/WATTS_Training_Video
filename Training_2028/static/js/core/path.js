/**
 * Walk routing over the layout graph and constant-speed sampling of the resulting polylines.
 * Pure functions of their inputs, so a walk can be evaluated at any time (scrubbing, seeking).
 */
import { NODES, EDGES, BENCH, PANEL_RACK, WALK_SPEED, STAIR_SPEED, STAIRS, groundHeight } from './layout.js';

/** Full gait cycle (two steps) on the flat, and on stairs (two treads). */
export const STRIDE = 1.36;
export const STAIR_STRIDE = 2 * ((STAIRS.x1 - STAIRS.x0) / STAIRS.risers);

const ADJ = new Map();
for (const [a, b, opts] of EDGES) {
  if (!NODES[a] || !NODES[b]) throw new Error(`Edge references unknown node ${a}–${b}`);
  const stairs = !!(opts && opts.stairs);
  const len = Math.hypot(NODES[a].x - NODES[b].x, NODES[a].z - NODES[b].z);
  const cost = len / (stairs ? STAIR_SPEED : WALK_SPEED);
  for (const [p, q] of [[a, b], [b, a]]) {
    if (!ADJ.has(p)) ADJ.set(p, []);
    ADJ.get(p).push({ to: q, cost, stairs });
  }
}

/** Fastest node route (Dijkstra; the graph is tiny). */
export function route(from, to) {
  if (!NODES[from]) throw new Error(`Unknown node "${from}"`);
  if (!NODES[to]) throw new Error(`Unknown node "${to}"`);
  if (from === to) return [from];
  const dist = new Map([[from, 0]]);
  const prev = new Map();
  const open = new Set([from]);
  while (open.size) {
    let cur = null;
    for (const n of open) if (cur === null || dist.get(n) < dist.get(cur)) cur = n;
    open.delete(cur);
    if (cur === to) break;
    for (const e of ADJ.get(cur) || []) {
      const d = dist.get(cur) + e.cost;
      if (d < (dist.has(e.to) ? dist.get(e.to) : Infinity)) {
        dist.set(e.to, d);
        prev.set(e.to, cur);
        open.add(e.to);
      }
    }
  }
  if (!prev.has(to)) throw new Error(`No route from ${from} to ${to}`);
  const out = [to];
  while (out[0] !== from) out.unshift(prev.get(out[0]));
  return out;
}

function isStairs(a, b) {
  return (ADJ.get(a) || []).some((e) => e.to === b && e.stairs);
}

/**
 * Build a walk: polyline points with cumulative "time-distance" so stair legs take longer.
 * Corners are softened with a short fillet so heading changes read naturally. `end` moves the last
 * point a little off its node. `study` is the plain route over the graph, which the times come from.
 */
export function buildWalk(from, to, end = { x: 0, z: 0 }) {
  const names = route(from, to);
  const way = floorPath(names), last = way[way.length - 1];
  way[way.length - 1] = { ...last, x: last.x + end.x, z: last.z + end.z };
  const plain = filletCorners(names.map((n, i) => ({ x: NODES[n].x, z: NODES[n].z, stairs: i > 0 && isStairs(names[i - 1], n) })), 0.55);
  const poly = filletCorners(way, 0.55);
  // Going round something takes no longer than the straight line of the study: every stretch of
  // floor between stairs is mapped to its original distance, so travel time, step count and the
  // sound of each landing stay as they were.
  return { from, to, nodes: names, ...measure(poly, stretches(plain)), study: measure(plain, stretches(plain)) };
}

/** Distance, time and gait phase along a path whose stretches count as long as `studied` says. */
function measure(poly, studied) {
  const drawn = stretches(poly);
  let length = 0;
  let natural = 0;
  let phase = 0;
  let part = 0;
  const cum = [{ s: 0, tn: 0, ph: 0 }];
  for (let i = 1; i < poly.length; i++) {
    if (i > 1 && poly[i].stairs !== poly[i - 1].stairs) part++;
    const seg = Math.hypot(poly[i].x - poly[i - 1].x, poly[i].z - poly[i - 1].z) * studied[part] / drawn[part];
    length += seg;
    natural += seg / (poly[i].stairs ? STAIR_SPEED : WALK_SPEED);
    phase += seg / (poly[i].stairs ? STAIR_STRIDE : STRIDE);
    cum.push({ s: length, tn: natural, ph: phase });
  }
  return { points: poly, cum, length, natural, phase };
}

/** Lengths of the alternating floor and stair parts of a path. */
function stretches(poly) {
  const out = [0];
  for (let i = 1; i < poly.length; i++) {
    if (i > 1 && poly[i].stairs !== poly[i - 1].stairs) out.push(0);
    out[out.length - 1] += Math.hypot(poly[i].x - poly[i - 1].x, poly[i].z - poly[i - 1].z);
  }
  return out;
}

/** Where a route really runs on the floor: round the furniture and cones that stand on the graph's straight lines. */
function floorPath(names) {
  const { x: kx, z: kz } = NODES.kiosk, { x: rx, z: rz } = PANEL_RACK, out = [];
  // The near corner of the tool cart, with room for a tote on that side; the corner of the panel rack.
  const cart = [{ x: BENCH.x - 1.55, z: BENCH.z - 0.5 }, { x: BENCH.x - 0.88, z: BENCH.z - 0.88 }], rack = { x: rx + 1.1, z: rz - 0.95 };
  names.forEach((name, i) => {
    const prev = names[i - 1], next = names[i + 1], beside = (n) => prev === n || next === n, node = NODES[name];
    let way = [node];
    if (name === 'wa_n' && beside('bench')) way = [...(beside('kiosk') ? [] : [node]), ...cart];
    else if (name === 'wa_ne') way = [beside('aisle_e') ? { x: node.x - 0.7, z: node.z - 0.5 } : { x: node.x - 0.2, z: node.z - 1.4 }];
    else if (name === 'rack' && prev && next) way = [rack];
    else if (name === 'rack' && beside('wa_ne')) way = [rack, node];
    // Come up to the cart square on, so a tote at the side does not graze the drawers.
    else if (name === 'stairs_appr' && prev === 'crib' && next === 'bench') way = [node, { x: BENCH.x - 0.6, z: BENCH.z - 1.15 }];
    // Round the foot of the stairs in one wide turn, until the way ahead is clear.
    else if (name === 'stairs_appr' && beside('stairs_bot')) way = aroundStairs(NODES[next === 'stairs_bot' ? prev : next] || node);
    // Step back from the keyboard before rounding its end.
    else if (name === 'kiosk' && beside('crib')) way = [node, { x: kx + 0.23, z: kz - 0.83 }, { x: kx - 0.66, z: kz - 1.09 }];
    // Written for one direction of travel; the other way round they are passed in reverse.
    const reversed = name === 'wa_n' ? prev === 'bench' : name === 'rack' ? !prev : name === 'kiosk' ? prev === 'crib' : name === 'stairs_appr' && next === 'stairs_bot';
    if (reversed) way.reverse();
    way.forEach((p, k) => out.push({ x: p.x, z: p.z, stairs: !k && i > 0 && isStairs(prev, name) }));
  });
  return out;
}

/** Off the stairs, heading -x, and round to the left until `to` lies straight ahead. */
function aroundStairs(to) {
  const { x, z } = NODES.stairs_bot, R = 0.72, out = [];
  for (let k = 1; k <= 12; k++) {
    const a = k * Math.PI / 12, p = { x: x - R * Math.sin(a), z: z + R * (1 - Math.cos(a)) };
    out.push(p);
    if (Math.cos(a) * (to.z - p.z) + Math.sin(a) * (to.x - p.x) < 0.02) break;
  }
  return out;
}

/** Round the corners of a path; each point says whether the leg that leads to it is a stair flight. */
function filletCorners(pts, radius) {
  const legStairs = pts.slice(1).map((p) => p.stairs);
  if (pts.length < 3) return pts.map((p) => ({ ...p }));
  const out = [{ ...pts[0], stairs: false }];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.z - a.z), l2 = Math.hypot(c.x - b.x, c.z - b.z);
    // Never fillet into or out of a stair flight — feet must stay on the treads.
    const r = (legStairs[i - 1] || legStairs[i]) ? 0 : Math.min(radius, l1 * 0.45, l2 * 0.45);
    if (r < 0.05) { out.push({ ...b, stairs: legStairs[i - 1] }); continue; }
    const p = { x: b.x + ((a.x - b.x) / l1) * r, z: b.z + ((a.z - b.z) / l1) * r };
    const q = { x: b.x + ((c.x - b.x) / l2) * r, z: b.z + ((c.z - b.z) / l2) * r };
    out.push({ ...p, stairs: legStairs[i - 1] });
    for (let k = 1; k <= 4; k++) {
      const t = k / 5;
      const m1 = { x: p.x + (b.x - p.x) * t, z: p.z + (b.z - p.z) * t };
      const m2 = { x: b.x + (q.x - b.x) * t, z: b.z + (q.z - b.z) * t };
      out.push({ x: m1.x + (m2.x - m1.x) * t, z: m1.z + (m2.z - m1.z) * t, stairs: false });
    }
    out.push({ ...q, stairs: false });
  }
  out.push({ ...pts[pts.length - 1], stairs: legStairs[legStairs.length - 1] });
  return out;
}

/** Point at path distance s (clamped), with unit tangent. */
export function pointAt(walk, s) {
  const { points, cum } = walk;
  if (s <= 0) return withTangent(points, 1, 0);
  if (s >= walk.length) return withTangent(points, points.length - 1, 1);
  let lo = 1;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid].s < s) lo = mid + 1; else hi = mid;
  }
  const seg = cum[lo].s - cum[lo - 1].s || 1e-6;
  return withTangent(points, lo, (s - cum[lo - 1].s) / seg);
}

function withTangent(points, i, f) {
  const a = points[i - 1], b = points[i];
  const dx = b.x - a.x, dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  const x = a.x + dx * f, z = a.z + dz * f;
  return { x, z, y: groundHeight(x, z), tx: dx / l, tz: dz / l };
}

/**
 * Distance traveled at local time tau of a walk lasting `dur` seconds. Time is spent in
 * proportion to each leg's natural time (stairs are slower), with gentle accelerate/settle.
 */
export function distanceAt(walk, tau, dur) {
  if (dur <= 0) return walk.length;
  const u = Math.min(1, Math.max(0, tau / dur));
  const e = easeWalk(u, Math.min(0.18, 0.45 / dur));
  const tn = e * walk.natural;
  const { cum } = walk;
  if (tn <= 0) return 0;
  if (tn >= walk.natural) return walk.length;
  let i = 1;
  while (i < cum.length - 1 && cum[i].tn < tn) i++;
  const f = (tn - cum[i - 1].tn) / Math.max(1e-6, cum[i].tn - cum[i - 1].tn);
  return cum[i - 1].s + (cum[i].s - cum[i - 1].s) * f;
}

/** Constant speed with a short smooth ramp of fraction `r` at each end; maps 0..1 → 0..1. */
function easeWalk(u, r) {
  if (r <= 0) return u;
  const v = 1 / (1 - r); // peak speed so that the area is 1
  if (u < r) return (v * u * u) / (2 * r);
  if (u > 1 - r) { const w = 1 - u; return 1 - (v * w * w) / (2 * r); }
  return v * (u - r / 2);
}

/** Gait phase (cycles) at path distance s, and its inverse. Feet plant at fixed phases. */
export function phaseAtS(walk, s) {
  return interp(walk.cum, 's', 'ph', s);
}

export function sAtPhase(walk, ph) {
  return interp(walk.cum, 'ph', 's', ph);
}

function interp(cum, kIn, kOut, v) {
  if (v <= cum[0][kIn]) return cum[0][kOut] + (v - cum[0][kIn]) * slope(cum, 1, kIn, kOut);
  const last = cum.length - 1;
  if (v >= cum[last][kIn]) return cum[last][kOut] + (v - cum[last][kIn]) * slope(cum, last, kIn, kOut);
  let lo = 1;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid][kIn] < v) lo = mid + 1; else hi = mid;
  }
  const a = cum[lo - 1], b = cum[lo];
  const d = b[kIn] - a[kIn];
  return d <= 1e-9 ? b[kOut] : a[kOut] + ((v - a[kIn]) / d) * (b[kOut] - a[kOut]);
}

function slope(cum, i, kIn, kOut) {
  if (cum.length < 2) return 1;
  const a = cum[Math.max(0, i - 1)], b = cum[Math.max(1, i)];
  const d = b[kIn] - a[kIn];
  return d <= 1e-9 ? 0 : (b[kOut] - a[kOut]) / d;
}
