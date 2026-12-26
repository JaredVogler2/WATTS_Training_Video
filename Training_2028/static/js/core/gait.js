/** Seekable walking. Each integer step is the instant the hips pass a planted boot. */
import { FLOOR_LINES, insideWorkArea, PLATFORM, STAIRS } from './layout.js';
import { distanceAt, pointAt, STAIR_STRIDE, STRIDE } from './path.js';
import { angleLerp, bell, clamp, fwdOf, lerp, lerpN, madd, rightOf, smooth, yawToward } from './vec.js';

// In units of one step. The overlap between landing and push-off is double support.
const STRIKE = 0.48;
const PUSH = 0.7;
const plans = new WeakMap();
const RISER = PLATFORM.h / STAIRS.risers;
const DOWN_SETBACK = 0.114;
// Going down, the boot points its toes and stays this much above the straight line between two treads, to clear the edges of the steps.
const CLEAR = 0.055;
const POINTED = 0.42;
// A step on a flight takes this much longer than one on the floor, unless someone would have to hurry for that: at most so much faster.
const CLIMB = 1.03, HURRY = 1.15;
// Who holds on to a rail walks this much nearer to it.
const ASIDE = 0.13;
const TOE = 0.204;
// The hip joints lie ahead of the point that travels along the path. On the move they belong midway between the boots.
const HIPS_AHEAD = 0.07;

function heading(w, distance, turn, at = pointAt) {
  const yaw = yawToward(at(w, distance - 0.24), at(w, distance + 0.38));
  // Spread a large final pivot over more than one stride. Reserve room for
  // the departing step on short routes between neighboring workstations.
  const arc = Math.min(0.85 * w.length, Math.max(1.16, 0.67 * Math.abs(turn)));
  return yaw + turn * smooth(1 - (w.length - distance) / arc);
}

/** Where a route crosses the lines on the floor, as distances along it. */
function crossings({ points, cum }) {
  const out = [];
  for (const line of FLOOR_LINES) for (let j = 1; j < line.length; j++) for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], [cx, cz] = line[j - 1], ux = points[i].x - a.x, uz = points[i].z - a.z, vx = line[j][0] - cx, vz = line[j][1] - cz;
    const det = vx * uz - ux * vz, p = (vx * (cz - a.z) - vz * (cx - a.x)) / det, q = (ux * (cz - a.z) - uz * (cx - a.x)) / det;
    if (p >= 0 && p < 1 && q >= 0 && q < 1) out.push(cum[i - 1].s + p * (cum[i].s - cum[i - 1].s));
  }
  return out;
}

/** Room between a planted boot and the nearest line on the floor, in meters. */
function besideLines(p, yaw, sign) {
  const f = fwdOf(yaw), r = rightOf(yaw);
  let room = Infinity;
  for (let k = -0.08; k < 0.22; k += 0.02) {
    const x = p.x + r.x * 0.074 * sign + f.x * k, z = p.z + r.z * 0.074 * sign + f.z * k;
    for (const line of FLOOR_LINES) for (let j = 1; j < line.length; j++) {
      const [ax, az] = line[j - 1], vx = line[j][0] - ax, vz = line[j][1] - az, u = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
      room = Math.min(room, Math.hypot(x - ax - u * vx, z - az - u * vz) - 0.062);
    }
  }
  return room;
}

/**
 * Nobody treads on an air line: the strides on the way over it are a little longer or shorter, so that the boots
 * come down beside it. Takes the smallest change that leaves 3 cm of room, or else the one that leaves the most.
 */
function stepOverLines(w, distances, turn, support) {
  const at = crossings(w);
  if (!at.length) return distances;
  const middle = at.reduce((a, b) => a + b, 0) / at.length;
  const shifted = (by, spread) => distances.map((d) => d + (by + spread * (d - middle)) * Math.exp(-(((d - middle) / 1.1) ** 2)) * smooth(Math.min(d, w.length - d) / 0.6));
  const room = (list) => Math.min(...list.map((d, i) => (Math.abs(d - middle) > 2 ? Infinity : besideLines(pointAt(w, d), heading(w, d, turn), i % 2 ? -support : support))));
  let best = distances, most = room(distances);
  for (let n = 1; n <= 40 && most < 0.03; n++) for (let k = 0; k <= Math.min(n, 12); k++) for (const by of [(n - k) / 50, (k - n) / 50]) for (const spread of [k / 50, -k / 50]) {
    if (Math.abs(by) > 0.34) continue;
    const list = shifted(by, spread), r = room(list);
    if (r > most) { best = list; most = r; }
  }
  return best;
}

// Evenly divide each level stretch between landings. Anchor the flight to the actual
// tread edges, including a step on each landing, regardless of the approach length.
function landings(w, step) {
  const distances = [0];
  function level(end, finish = false) {
    const start = distances.at(-1);
    // Shorter strides on departure and arrival give the feet time to turn.
    const taper = w.length < 2.5 ? 0.14 : 0.32;
    const first = start === 0 ? taper : 0;
    const last = finish ? taper : 0;
    const count = Math.max(1, Math.round((end - start) / step + first + last),
      Math.ceil((end - start) / 0.76 + first + last));
    const span = count - first - last;
    for (let i = 1; i < count; i++) distances.push(lerpN(start, end, (i - first) / span));
    distances.push(end);
  }
  for (let i = 1; i < w.points.length; i++) {
    if (!w.points[i].stairs) continue;
    const start = w.points[i - 1].x;
    const up = w.points[i].x > start;
    const run = STAIR_STRIDE / 2;
    // Allow for the tread lip and the longer toe end of the boot. On descent
    // the heel faces the next riser and needs a different setback.
    const setback = up ? 0.036 : DOWN_SETBACK;
    const first = w.cum[i - 1].s + (up ? STAIRS.x0 - start : start - STAIRS.x1) - run + setback;
    level(first);
    distances.flight = { up, from: first, to: first + (STAIRS.risers + 1) * run };
    for (let n = 1; n <= STAIRS.risers + 1; n++) distances.push(first + n * run);
  }
  level(w.length, true);
  return distances;
}

/**
 * How a walk spreads its time. The study gives a flight of stairs less time than anyone takes for it, and has everyone at
 * full speed at once, right up to the end. So a walk makes some time on the floor, where it steps out a little, and spends
 * it on the treads, on getting going and stopping, and in a sharp turn. Both ends of the walk, and the moment someone
 * crosses the line round the work area, stay where the study has them. Returns the time in the walk for each moment of the study.
 */
function paceOf(w, dur, distances, bend) {
  if (dur < 3) return null;
  const { flight } = distances, study = w.study || w, n = Math.round(dur / TICK), way = Array.from({ length: n + 1 }, (_, i) => distanceAt(w, i * dur / n, dur));
  const inside = way.map((_, i) => { const p = pointAt(study, distanceAt(study, i * dur / n, dur)); return insideWorkArea(p.x, p.z); });
  const climbs = way.map((d) => !!flight && d > flight.from && d < flight.to);
  const slow = way.map((d, i) => { const t = i * dur / n; return climbs[i] ? 1 : 1 + 0.3 * (1 - smooth(t / 0.9)) + 0.3 * (1 - smooth((dur - t) / 0.9)) + 0.35 * smooth((bend(d) - 1.2) / 1.4); });
  const time = [0];
  let brisk = 1;
  for (let i = 0; i < n;) {
    // From one crossing of the line to the next.
    let j = i + 1;
    while (j < n && inside[j] === inside[j - 1]) j++;
    let floor = 0, up = 0;
    for (let k = i; k < j; k++) if (climbs[k]) up++; else floor += slow[k];
    if (up) {
      const steps = distances.filter((d) => d > way[i] && d < way[j]).length + 1, treads = STAIRS.risers + 1;
      const climb = clamp(CLIMB * treads * floor / (Math.max(1, steps - treads) * up), 1, 1.6);
      for (let k = i; k < j; k++) if (climbs[k]) slow[k] = climb;
      floor += climb * up;
    }
    const most = Math.min(1, (j - i) * (HURRY - 1) / Math.max(1e-6, floor - (j - i))), share = (j - i) / (j - i + most * (floor - (j - i)));
    for (let k = i; k < j; k++) time.push(time[k] + (1 + most * (slow[k] - 1)) * share * dur / n);
    if (up || j - i > n / 2) brisk = share;
    i = j;
  }
  return { time, brisk };
}
const TICK = 1 / 48;

/** Where the study is at a moment of the walk. */
function studied(time, t, dur) {
  let lo = 0, hi = time.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (time[mid] <= t) lo = mid; else hi = mid; }
  return (lo + clamp((t - time[lo]) / (time[hi] - time[lo]), 0, 1)) * dur / (time.length - 1);
}

function planSteps(seg) {
  const w = seg.walk, dur = seg.t1 - seg.t0;
  const loaded = seg.hold?.carry || seg.hold?.R === 'tote';
  const step = loaded ? 0.62 : seg.actor === 'qa' ? 0.64 : STRIDE / 2;
  let laid = landings(w, step);
  const rail = railFor(seg, laid.flight);
  const stairs = laid.flight ? { ...laid.flight, before: laid.flight.up ? 2 : 1, after: laid.flight.up ? 1 : 2 } : null;
  const at = rail ? (walk, d) => { const p = pointAt(walk, d); p.z += rail.sign * ASIDE * beside(stairs, d); return p; } : pointAt;
  // Pick the turn direction once. A changing path tangent can otherwise flip
  // a near-180-degree turn from clockwise to counterclockwise mid-stride.
  const arrival = heading(w, w.length, 0);
  const turn = angleLerp(arrival, seg.endYaw ?? arrival, 1) - arrival;
  const departure = heading(w, 0, 0);
  const startYaw = seg.startYaw ?? departure;
  const startTurn = angleLerp(startYaw, departure, 1) - startYaw;
  // Who walks faster takes longer strides as well as quicker ones.
  const bend = (d) => Math.abs(angleLerp(heading(w, d - 0.2, turn, at), heading(w, d + 0.2, turn, at), 1) - heading(w, d - 0.2, turn, at)) / 0.4;
  let pace = paceOf(w, dur, laid, bend);
  if (pace) { laid = landings(w, step / pace.brisk ** 0.55); pace = paceOf(w, dur, laid, bend); }
  // Lead into a turn with the foot on the inside of it.
  const support = startTurn < -0.15 ? -1 : 1;
  const steps = stepOverLines(w, laid, turn, support).map((d) => ({ d, pos: at(w, d), yaw: heading(w, d, turn, at) }));
  // While the boot is flat it can pivot into the next turn. Leave it square
  // on the narrow stair treads, with heel and toe clear of the edges.
  for (const [i, step] of steps.entries()) {
    const prev = steps[i - 1], next = steps[i + 1];
    const onFlight = prev && next && prev.pos.y !== next.pos.y;
    step.landYaw = !prev || onFlight ? step.yaw : angleLerp(step.yaw, prev.yaw, 0.32);
    step.pushYaw = !next || onFlight ? step.yaw : angleLerp(step.yaw, next.yaw, 0.23);
    // Downhill the toe overhangs the edge. Pivot on the ball of the foot.
    step.pivot = next && step.pos.y > next.pos.y ? STAIR_STRIDE / 2 - DOWN_SETBACK : TOE;
    step.strike = !prev || !next ? 0 : step.pos.y > prev.pos.y ? 0 : step.pos.y < prev.pos.y ? POINTED : -0.22;
  }
  return { steps, support, startYaw, turn, loaded, pace: pace?.time, rail, stairs, track: trackOf(w, steps, turn, at) };
}

/** The rail a free hand goes to on a flight, if there is one: the one on the right, unless that hand is full. */
function railFor(seg, flight) {
  if (!flight || seg.hold?.carry || (seg.hold?.R && seg.hold?.L)) return null;
  const hand = seg.hold?.R ? 'L' : 'R', sign = (hand === 'R') === flight.up ? 1 : -1;
  return { hand, up: flight.up, sign };
}

/** 1 on the stairs, going up to that over the last meter or two before them and down again after. There is a corner at the bottom: more room there. */
const beside = ({ from, to, before, after }, d) => smooth(1 - (from - d) / before) * smooth(1 - (d - to) / after);

/** The value of something on the way from step to step, `q` steps along. */
function along(steps, q, of) {
  const at = clamp(q, 0, steps.length - 1), i = Math.min(Math.floor(at), steps.length - 2);
  return lerpN(of(steps[i]), of(steps[i + 1]), at - i);
}
const height = (steps, q) => along(steps, q, (step) => step.pos.y);

/**
 * The way the body goes, at every sixteenth of a step: place, height, facing, slope, distance. On a flight the weight
 * goes onto the higher leg before it straightens; going down it stays high until the lower one has it. Taken from the
 * steps, independent of the height of the swinging boot.
 */
const TRACK = 1 / 16;
function trackOf(w, steps, turn, at = pointAt) {
  const out = [];
  let yaw = heading(w, 0, turn);
  for (let n = 0; n * TRACK <= steps.length - 1; n++) {
    const q = n * TRACK, d = along(steps, q, (step) => step.d), p = at(w, d);
    const slope = clamp((height(steps, q + 1) - height(steps, q - 1)) / (2 * RISER), -1, 1);
    yaw = angleLerp(yaw, heading(w, d, turn, at), 1);
    out.push([p.x, height(steps, q - (slope < 0 ? 0.13 : 0.31) * slope), p.z, yaw, slope, d]);
  }
  return out;
}

/**
 * A body does not turn corners on the spot or change its pace from one instant to the next: it swings into a bend and
 * onto a flight over a step or so. Mirrored at either end, so that a walk starts and stops exactly where it should.
 */
function onTrack(track, phase) {
  const out = [0, 0, 0, 0, 0, 0], last = track.length - 1;
  for (const [n, w] of bell(phase, 0.625, TRACK)) {
    const over = n < 0 ? 0 : n > last ? last : -1;
    for (let k = 0; k < out.length; k++) out[k] += w * (over < 0 ? track[n][k] : 2 * track[over][k] - track[2 * over - n][k]);
  }
  const [x, y, z, yaw, slope, d] = out;
  return { x, y, z, yaw, slope, d };
}

function progress(seg, tau) {
  if (!plans.has(seg)) plans.set(seg, planSteps(seg));
  const plan = plans.get(seg), { steps } = plan, dur = seg.t1 - seg.t0;
  const phaseAt = (time) => {
    const d = distanceAt(seg.walk, plan.pace ? studied(plan.pace, time, dur) : time, dur);
    let i = 0;
    while (i < steps.length - 2 && d > steps[i + 1].d) i++;
    return i + (d - steps[i].d) / (steps[i + 1].d - steps[i].d);
  };
  // The beat of the steps goes over evenly from the floor to a flight and from long strides to short ones.
  const half = Math.min(plan.pace ? 0.34 : 0.2, tau, dur - tau);
  if (half <= 0) return { ...plan, phase: phaseAt(tau) };
  let phase = 0, sum = 0;
  for (let k = -4; k <= 4; k++) { const w = Math.cos(Math.PI * k / 10) ** 2; phase += w * phaseAt(tau + half * k / 5); sum += w; }
  return { ...plan, phase: phase / sum };
}

/** Sound and animation share the same contact times, including on stairs. */
export function footfall(seg, tau) {
  return Math.floor(progress(seg, tau).phase + STRIKE);
}

function plant(steps, i, sign, body, startYaw) {
  const end = steps.length - 1;
  const step = steps[clamp(i, 0, end)];
  const yaw = i <= 0 ? startYaw : step.yaw;
  const atRest = i <= 0 || i >= end;
  const width = atRest ? body.stance : 0.074;
  const p = madd(step.pos, rightOf(yaw), width * sign);
  if (atRest) return { ...madd(p, fwdOf(yaw), -sign * 0.02), yaw };
  return { ...p, yaw };
}

// Rotate the boot around the point of contact, keeping the heel or toe stationary.
// A foot target is the ankle minus the fixed vertical ankle offset used by leg IK.
function roll(pos, yaw, pitch, ankle, toe) {
  const pivot = pitch < 0 ? -0.069 : toe;
  const sin = Math.sin(pitch), oneMinusCos = 1 - Math.cos(pitch);
  const foot = madd(pos, fwdOf(yaw), pivot * oneMinusCos + ankle * sin);
  foot.y += pivot * sin - ankle * oneMinusCos;
  return { ...foot, pitch, yaw, pivot: toe };
}

function sampleFoot(plan, sign, body) {
  const { steps, phase, support, startYaw } = plan;
  const end = steps.length - 1;
  const parity = sign === support ? 0 : 1;
  const i = 2 * Math.floor((phase + STRIKE - parity) / 2) + parity;
  const a = plant(steps, i, sign, body, startYaw);
  const b = plant(steps, i + 2, sign, body, startYaw);
  const from = steps[Math.max(i, 0)];
  const to = steps[Math.min(i + 2, end)];
  const rise = b.y - a.y;
  let push = 0.68;
  if (i < 0 || i >= end) push = 0;
  else if (rise) push = rise < 0 ? 0.52 : 0.54;
  else if (i === end - 1) push = 0.33;
  const age = phase - i;
  if (age <= PUSH || i >= end) {
    const lift = rise ? smooth((age - 0.25) / (PUSH - 0.25)) : smooth((age - 0.27) / 0.67) / smooth((PUSH - 0.27) / 0.67);
    // Toes first on the way down: the heel follows as the weight comes onto it.
    const pitch = from.strike * (1 - smooth((age + STRIKE) / (from.strike > 0 ? 0.3 : 0.2))) + push * lift;
    const yaw = i === 0 ? angleLerp(plan.pivotYaw, from.pushYaw, smooth(age / PUSH))
      : angleLerp(from.landYaw, from.pushYaw, smooth((age + 0.28) / (i === end ? 0.28 : 0.53)));
    return roll(a, yaw, pitch, body.ankle, from.pivot);
  }

  // Undo the route's quadratic acceleration/deceleration for the two half strides.
  const closing = i + 2 > end;
  const u = i < 0 ? Math.sqrt(phase / (1 - STRIKE))
    : closing ? 1 - Math.sqrt((end - phase) / (1 - PUSH))
      : (age - PUSH) / (2 - STRIKE - PUSH);
  const arc = Math.sin(Math.PI * u) ** 2;
  const across = rise > 0 ? smooth((u - 0.25) / 0.75) : rise < 0 ? smooth(u / 0.9) : smooth(u);
  let pos = lerp(a, b, across);
  // On a side-on finish the trailing boot arcs behind the supporting heel.
  if (closing) pos = madd(pos, fwdOf(b.yaw), -0.155 * arc * Math.max(0, sign * Math.sin(plan.turn)));
  if (rise > 0) {
    // Lift before advancing uphill.
    const landingStep = steps[i + 1].pos.y === b.y;
    pos.y = lerpN(a.y, b.y, smooth(u / (landingStep ? 0.37 : 0.63))) + 0.06 * arc;
  } else if (rise < 0) {
    // Downhill the boot sinks along with the body, past the edge of the step it leaves and of the one the other boot is on.
    // Off a landing it first goes level as far as the edge.
    if (steps[i + 1].pos.y === a.y) pos.y = lerpN(a.y, b.y, smooth((u - 0.4) / 0.6)) + 0.06 * arc;
    else pos.y += CLEAR * smooth(u / 0.3) * (1 - smooth((u - 0.62) / 0.38));
  } else {
    pos.y += (i < 0 || closing ? 0.042 : 0.054) * arc;
  }
  const yaw = angleLerp(i < 0 ? plan.pivotYaw : from.pushYaw, closing ? b.yaw : to.landYaw, smooth(u));
  // Continue pointing the toe after it leaves the ground, then lead with the heel.
  const curl = Math.min(1, u / 0.55);
  const peak = rise ? 0.07 : 0.115;
  const pitch = lerpN(push, to.strike, smooth((u - 0.2) / 0.72)) + peak * 6.75 * curl * (1 - curl) ** 2;
  return roll(pos, yaw, pitch, body.ankle, lerpN(from.pivot, to.pivot, across));
}

export function sampleGait(seg, tau, body, lead = 0) {
  const plan = progress(seg, tau);
  const { steps, phase, support } = plan;
  const end = steps.length - 1;
  const strength = smooth(Math.min(phase, end - phase) / 0.65);
  const way = onTrack(plan.track, phase), { y, yaw, slope, d } = way;
  // Start the pivot on the planted boots before pushing off. The ankle
  // anchors, stride distances and contact phases are independent of yaw.
  plan.pivotYaw = angleLerp(plan.startYaw, steps[0].yaw, smooth((tau + lead) / (0.5 + lead)));
  const stance = support * Math.cos(Math.PI * phase) * strength;
  const swing = support * Math.sin(Math.PI * phase) * strength;
  const p = madd(madd(way, rightOf(yaw), 0.031 * stance), fwdOf(yaw), -HIPS_AHEAD * strength);
  const stairs = Math.abs(slope);
  // Look around corners before turning the shoulders, then check the next
  // two treads on a flight. Use path distance, including the slower descent.
  const ahead = heading(seg.walk, Math.min(seg.walk.length, d + 0.48), plan.turn);
  const lookYaw = angleLerp(yaw, ahead, 0.58);
  const flight = (height(steps, phase + 2.5) - height(steps, phase - 0.5)) / (2 * RISER);
  const lookDown = smooth(Math.abs(flight)) * (flight < 0 ? 1.65 : 1.24);
  const { loaded } = plan;
  // On a flight the knees stay bent and the hips low: nearly a straight line from landing to landing.
  const bob = strength * (0.022 - 0.043 * Math.sin(Math.PI * phase) ** 2) * (1 - 0.61 * stairs) - (slope < 0 ? 0.008 : 0.026) * stairs;
  const feet = {
    L: sampleFoot(plan, -1, body),
    R: sampleFoot(plan, 1, body),
  };
  return {
    x: p.x, y, z: p.z, yaw, feet, bob, lookYaw, lookDown, beat: Math.PI * phase, rail: plan.rail, onStairs: plan.stairs ? beside(plan.stairs, d) : 0,
    hipYaw: -0.092 * swing, hipRoll: 0.043 * stance,
    twist: (loaded ? 0.035 : 0.096) * swing,
    lean: 0.04 + strength * (0.038 + slope * 0.061),
    side: -0.024 * stance,
    // A relaxed forearm lags the shoulder a little, especially under load.
    swing: support * Math.sin(Math.PI * phase - (loaded ? 0.25 : 0.15)) *
      strength * (1 - 0.36 * stairs) * (loaded ? 0.73 : 1),
  };
}
