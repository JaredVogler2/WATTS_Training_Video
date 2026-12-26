/**
 * Scenario compiler: turns a scenario script (an ordered list of the primary mechanic's elements
 * plus the other actors' parallel actions) into a fully timed, seekable timeline:
 *
 *   elements   the answer key — WATTS task, category, lean type, start/end, sub-steps
 *   actors     contiguous pose/walk segments per person (sampled by poses.js)
 *   props      attachment keys for every tool, tote and panel
 *   work       hole / fastener / sealant state changes on the workpiece
 *   screen, tags, bubbles, overlays, sfx, loops, shots — everything else the player shows
 *
 * Element times are *derived* from the same data that drives the animation (walk routes, item
 * counts × per-item times), so the answer key can never drift from what is on screen.
 */
import { lookupTask, LEAN_ORDER } from './catalog.js';
import { NODES, FIX, groundHeight, insideWorkArea, holePoint, WORKPIECES, inTote } from './layout.js';
import { buildWalk, pointAt, distanceAt } from './path.js';
import { carryFrame, installedPanelFrame, rackPanelFrame } from './poses.js';

const round1 = (v) => Math.round(v * 10) / 10;

// ── Action constructors used by scenario scripts ──────────────────────────────

export const walk = (to, opts = {}) => ({ type: 'walk', to, ...opts });
export const act = (name, dur, params = {}) => ({ type: 'act', name, dur, params });

// ── Kiosk programs (screen states + hand items as fractions of the duration) ──

const KIOSK = {
  logon: {
    items: [['badge', 0.16], ['type', 0.3], ['mouse', 0.16], ['read', 0.38]],
    screens: [[0, 'login'], [0.12, 'badge-ok'], [0.42, 'job-list'], [0.6, 'job-open']],
    subs: [['Badge in', 0.16], ['Log on & open job', 0.46], ['Review job instructions', 0.38]],
    sfx: [[0.12, 'beep']],
  },
  callQA: {
    items: [['type', 0.35], ['mouse', 0.3], ['read', 0.35]],
    screens: [[0, 'job-open'], [0.15, 'qa-form'], [0.62, 'qa-sent']],
    subs: [['Open inspection request', 0.35], ['Submit QA call', 0.3], ['Confirm QA notified', 0.35]],
    sfx: [[0.62, 'chime']],
  },
  buyoff: {
    items: [['badge', 0.18], ['type', 0.3], ['mouse', 0.2], ['read', 0.32]],
    screens: [[0, 'job-open'], [0.12, 'buyoff-form'], [0.52, 'buyoff-done'], [0.82, 'logged-off']],
    subs: [['Badge / stamp for buy-off', 0.18], ['Record final buy-off', 0.5], ['Log off job', 0.32]],
    sfx: [[0.1, 'beep'], [0.52, 'chime']],
  },
};

const SHOT_FOR_POSE = {
  kiosk: 'kiosk', gather: 'crib', search: 'crib', setup: 'bench', pack: 'bench',
  drill: 'work-close', fasten: 'work-close', seal: 'work-close', rework: 'work-close',
  wait: 'stand-wide', cure: 'work', inspect: 'qa-close', alignPanel: 'panel', holdPanel: 'panel',
};

// ── Compiler ──────────────────────────────────────────────────────────────────

export function compileScenario(scn) {
  // Pass 1: primary actions only, to learn every step's start/end so other actors can anchor to
  // any step (e.g. "hold the panel until 1.2 s before fastening ends").
  const times = buildTimeline(scn, null).stepTimes;
  return buildTimeline(scn, times);
}

function buildTimeline(scn, times) {
  const tl = {
    id: scn.id, level: scn.level, title: scn.title, subtitle: scn.subtitle, summary: scn.summary,
    difficulty: scn.difficulty, soi: scn.soi, line: scn.line, objectives: scn.objectives || [],
    observations: scn.observations || [], workpiece: scn.workpiece, preroll: scn.preroll ?? 6,
    postroll: scn.postroll ?? 8, primary: scn.primary,
    elements: [], actors: {}, props: {}, work: { wp: scn.workpiece, holes: [], cure: null, panel: null },
    screen: [{ t: -Infinity, state: 'login' }], tags: [], bubbles: [], overlays: [], sfx: [], loops: [],
    shots: [], phases: [], mechanics: [],
  };
  const wp = WORKPIECES[scn.workpiece];
  if (wp) tl.work.holes = wp.holes.map(() => ({}));

  for (const a of scn.actors) {
    const n = NODES[a.start];
    if (!n) throw new Error(`Actor ${a.id} starts at unknown node ${a.start}`);
    tl.actors[a.id] = { ...a, segs: [], node: a.start, yaw: a.facing ?? n.facing ?? 0, cursor: -tl.preroll - 2 };
  }
  for (const p of scn.props || []) tl.props[p.id] = { id: p.id, kind: p.kind || p.id, keys: [{ t: -Infinity, ...p.init }] };

  const ctx = makeCtx(tl);
  ctx.times = times;
  tl.stepTimes = [];
  let t = 0;
  scn.steps.forEach((step, idx) => {
    const info = lookupTask(step.task);
    const t0 = t;
    ctx.subs = [];
    ctx.shotList = [];
    let cursor = t0;
    for (const a of step.do) cursor = runAction(ctx, scn.primary, a, cursor);
    const t1 = cursor;
    if (t1 - t0 < 0.5) throw new Error(`Step ${idx + 1} (${step.element}) has no duration`);
    tl.stepTimes.push({ id: step.id || `e${idx + 1}`, t0, t1 });
    if (times) for (const w of step.with || []) runWith(ctx, w, idx);
    for (const [off, actor, text, dur] of step.say || []) tl.bubbles.push({ actor, t0: t0 + off, t1: t0 + off + (dur || 3.2), text });
    for (const o of step.overlays || []) tl.overlays.push({ ...o, t0: t0 + (o.from || 0), t1: o.to != null ? t0 + o.to : t1 });

    // Camera: explicit shots win, otherwise the default shot of each primary action.
    if (step.shot) {
      const list = typeof step.shot === 'string' ? [[0, step.shot]] : step.shot;
      for (const [off, shot] of list) tl.shots.push({ t: t0 + off, shot });
    } else {
      for (const s of ctx.shotList) tl.shots.push(s);
    }

    const subs = ctx.subs.length ? ctx.subs : [];
    tl.elements.push({
      seq: idx + 1, id: step.id || `e${idx + 1}`, t0: round1(t0), t1: round1(t1), dur: round1(t1 - t0),
      task: info.task, category: info.category, lean: info.lean,
      element: step.element, detail: step.detail || '', phase: step.phase || '',
      cue: step.cue || '', note: step.note || '',
      alt: (step.alt || []).map((a) => lookupTask(a)),
      altLean: step.altLean || [],
      altLeanNote: step.altLeanNote || '',
      subs: subs.map((s) => ({ label: s.label, t0: round1(s.t0), t1: round1(s.t1), dur: round1(s.t1 - s.t0) })),
    });
    t = t1;
  });
  tl.duration = t;

  if (!times) return tl;
  for (const a of scn.post || []) runWith(ctx, { ...a, ref: { step: tl.stepTimes[tl.stepTimes.length - 1].id, edge: 'end' } }, tl.stepTimes.length - 1);

  // Close every actor's track with an idle hold past the post-roll.
  const end = tl.duration + tl.postroll + 30;
  for (const id of Object.keys(tl.actors)) pushIdle(ctx, id, end);
  restTablet(tl);
  for (const p of Object.values(tl.props)) p.keys.sort((a, b) => a.t - b.t);
  for (const a of Object.values(tl.actors)) unhurry(a.segs);
  for (const a of Object.values(tl.actors)) a.segs.forEach((s) => { if (s.kind === 'walk') s.hold = holdAt(tl, a.id, (s.t0 + s.t1) / 2); else if (!s.hold) s.hold = holdAt(tl, a.id, (s.t0 + s.t1) / 2); });
  tl.shots.sort((a, b) => a.t - b.t);
  if (!tl.shots.length || tl.shots[0].t > -tl.preroll) tl.shots.unshift({ t: -tl.preroll - 1, shot: 'overview' });
  tl.shots.push({ t: tl.duration + 0.5, shot: 'outro' });
  tl.sfx.sort((a, b) => a.t - b.t);
  tl.screen.sort((a, b) => a.t - b.t);

  // The script's own element list; the configuration layer (mapping.js) derives `elements`.
  tl.baseElements = tl.elements;
  tl.phases = phaseSummary(tl.elements);
  tl.mechanics = mechanicsSummary(tl, scn);
  tl.totals = leanTotals(tl.elements);
  return tl;
}

/** At the desk the inspector types with both hands: the tablet lies beside the keyboard until they leave again. */
function restTablet(tl) {
  const init = tl.props.tablet?.keys[0];
  if (init?.mode !== 'hand') return;
  const segs = tl.actors[init.actor].segs, last = segs[segs.length - 1];
  for (const s of segs) {
    if (s.pose !== 'desk' || s.t1 - s.t0 < 4) continue;
    const put = s === segs[0] ? -Infinity : s.t0 + 1.35, take = s === last ? Infinity : s.t1 - 1.15;
    const lie = { t: put, mode: 'at', pos: FIX.qaTablet, rotY: -Math.PI / 2 };
    if (s === segs[0]) tl.props.tablet.keys[0] = lie; else tl.props.tablet.keys.push(lie);
    if (s !== last) tl.props.tablet.keys.push({ ...init, t: take });
    s.params.tablet = [put - s.t0, take - s.t0];
  }
}

function makeCtx(tl) {
  return {
    tl, subs: [], shotList: [],
    prop(id, t, attach) {
      if (!tl.props[id]) throw new Error(`Unknown prop ${id}`);
      tl.props[id].keys.push({ t, ...attach });
    },
    sub(label, t0, t1) { this.subs.push({ label, t0, t1 }); },
    sfx(t, kind) { tl.sfx.push({ t, kind }); },
    loop(t0, t1, kind) { tl.loops.push({ t0, t1, kind }); },
    screen(t, state, label) { tl.screen.push({ t, state, label: label || '' }); },
    hole(i, patch) { Object.assign(tl.work.holes[i], patch); },
    shot(t, shot) { this.shotList.push({ t, shot }); },
  };
}

function pushSeg(ctx, actorId, seg) {
  const a = ctx.tl.actors[actorId];
  if (seg.t0 < a.cursor - 1e-6) {
    throw new Error(`Actor ${actorId}: action at ${seg.t0.toFixed(2)}s overlaps previous action ending ${a.cursor.toFixed(2)}s`);
  }
  if (seg.t0 > a.cursor + 1e-6) pushIdle(ctx, actorId, seg.t0);
  a.segs.push(seg);
  a.cursor = seg.t1;
}

function pushIdle(ctx, actorId, until) {
  const a = ctx.tl.actors[actorId];
  if (until <= a.cursor + 1e-6) return;
  const n = NODES[a.node];
  const last = a.segs[a.segs.length - 1];
  // Desk work only makes sense at the desk; anywhere else an idle actor just stands.
  const idle = a.idle === 'desk' && a.node !== 'qa_desk' ? 'stand' : a.idle || 'stand';
  a.segs.push({ kind: 'pose', pose: idle, t0: a.cursor, t1: until, x: n.x, z: n.z, yaw: a.yaw, params: { dur: until - a.cursor, ...(n.look && { look: n.look }) }, actor: a.id, seed: a.segs.length, blend: last ? true : false });
  a.cursor = until;
}

/**
 * The study gives a short hop across the platform one second. It starts on the tick, since that is what
 * the trainee times, but takes the seconds it needs: whoever makes it still settles where he then stands,
 * or takes the last step while his hands already change tools for the next job.
 */
function unhurry(segs) {
  segs.forEach((s, i) => {
    if (s.kind !== 'walk' || s.t1 - s.t0 > 1.5) return;
    const next = segs[i + 1];
    if (next?.pose === 'stand' && next.t1 - next.t0 > 4) { s.t1 += 1.3; next.t0 = s.t1; next.params.dur = next.t1 - next.t0; }
    else if (next?.params?.swap) { s.t1 += 1.1; next.params.arrive = 1.1; }
  });
}

/** Time of an anchor: { step (id) | current step, edge 'start'|'end', offset }. */
function anchorTime(ctx, idx, ref, fallbackEdge, extra = 0) {
  const times = ctx.times;
  let st = times[idx];
  if (ref && ref.step) {
    st = times.find((s) => s.id === ref.step);
    if (!st) throw new Error(`Unknown step id ${ref.step}`);
  }
  const edge = (ref && ref.edge) || fallbackEdge || 'start';
  return (edge === 'end' ? st.t1 : st.t0) + ((ref && ref.offset) || 0) + extra;
}

/**
 * Schedule another actor's action(s) relative to a step. Supports
 *   from: 'start'|'end' of the current step, or ref: { step, edge, offset } for any step
 *   align: 'end' → the action (or chain) finishes at the anchor instead of starting there
 *   until: { step, edge, offset } → an activity lasts until that anchor
 *   chain: [actions] → run in sequence (durations of walks are computed from the route)
 */
function runWith(ctx, w, idx) {
  const anchor = anchorTime(ctx, idx, w.ref, w.from, w.offset || 0);
  const actions = w.chain || [w];
  const actor = ctx.tl.actors[w.actor];
  // Durations, simulating the actor's node through the chain.
  let node = actor.node;
  const durs = actions.map((a, k) => {
    if (a.type === 'walk') {
      const d = a.dur ?? Math.max(1, Math.round(buildWalk(node, a.to).natural));
      node = a.to;
      return d;
    }
    if (a.until || (k === actions.length - 1 && w.until)) return null;
    return a.dur;
  });
  const total = durs.reduce((s, d) => s + (d || 0), 0);
  let t = w.align === 'end' ? anchor - total : anchor;
  actions.forEach((a, k) => {
    let act = a;
    if (durs[k] == null) {
      const until = a.until || w.until;
      act = { ...a, dur: anchorTime(ctx, idx, until, 'end') - t };
      if (act.dur <= 0) throw new Error(`Actor ${w.actor}: "until" anchor is before the action starts`);
    }
    t = runAction(ctx, w.actor, act, t);
  });
  return t;
}

/** Run one action for an actor starting at `start`; returns its end time. */
function runAction(ctx, actorId, a, start) {
  const actor = ctx.tl.actors[actorId];
  if (!actor) throw new Error(`Unknown actor ${actorId}`);
  if (a.type === 'walk') {
    const w = buildWalk(actor.node, a.to, a.to === 'kiosk' && carriesTote(ctx.tl, actorId, start) ? AT_READER : undefined);
    const dur = a.dur ?? Math.max(1, Math.round(w.natural));
    const end = start + dur;
    const node = NODES[a.to];
    const endYaw = a.facing ?? node.facing ?? null;
    pushSeg(ctx, actorId, { kind: 'walk', t0: start, t1: end, walk: w, startYaw: actor.yaw, endYaw, actor: actorId });
    actor.node = a.to;
    if (endYaw != null) actor.yaw = endYaw;
    else { const p = w.points[w.points.length - 1], q = w.points[w.points.length - 2] || p; actor.yaw = Math.atan2(p.x - q.x, p.z - q.z); }
    if (actorId === ctx.tl.primary) ctx.shot(start, a.shot || `track:${actorId}`);
    for (const p of a.carry || []) ctx.prop(p.id, start, p.attach);
    return end;
  }
  if (a.type === 'act') {
    const fn = ACTIVITIES[a.name];
    if (!fn) throw new Error(`Unknown activity ${a.name}`);
    const node = NODES[actor.node];
    const seg = {
      kind: 'pose', pose: a.params.pose || a.name, t0: start, t1: start + a.dur, x: node.x, z: node.z,
      yaw: a.params.facing ?? NODES[actor.node].facing ?? actor.yaw, actor: actorId, params: { ...a.params, dur: a.dur },
    };
    const out = fn(ctx, { actorId, actor, start, dur: a.dur, end: start + a.dur, p: a.params, seg }) || {};
    if (out.dur != null) { seg.t1 = start + out.dur; seg.params.dur = out.dur; }
    pushSeg(ctx, actorId, seg);
    if (actorId === ctx.tl.primary) {
      const shot = a.params.shot || SHOT_FOR_POSE[seg.pose];
      if (shot) ctx.shot(start, shot);
      for (const [off, s] of a.params.shots || []) ctx.shot(start + off, s);
    }
    return seg.t1;
  }
  throw new Error(`Bad action ${JSON.stringify(a)}`);
}

/** Which props an actor holds at time t, for walk/stand arm styles. */
function holdAt(tl, actorId, t) {
  const hold = {};
  for (const p of Object.values(tl.props)) {
    let cur = p.keys[0];
    for (const k of p.keys) { if (k.t <= t) cur = k; else break; }
    if (cur.mode === 'hand' && cur.actor === actorId) hold[cur.hand] = p.kind;
    if (cur.mode === 'carry' && cur.actor === actorId) hold.carry = p.kind;
  }
  return hold;
}

// ── Activities ────────────────────────────────────────────────────────────────

/** Whether an actor has the tote in the hand at time t. */
function carriesTote(tl, actorId, t) {
  const at = tl.props.tote?.keys.reduce((a, k) => (k.t <= t && k.t >= a.t ? k : a));
  return at?.mode === 'hand' && at.actor === actorId;
}

const toteSlots = [
  { x: -0.13, y: 0.06, z: -0.07 }, { x: 0.12, y: 0.06, z: -0.07 }, { x: -0.12, y: 0.06, z: 0.08 },
  { x: 0.12, y: 0.06, z: 0.08 }, { x: 0, y: 0.1, z: 0 }, { x: 0, y: 0.12, z: 0.02 },
];

/** On the bench the tote stands with one end toward the mechanic, as it does in the crib. */
const ALONG = Math.PI / 2;

/** With a tote in the right hand a mechanic stops at the kiosk in front of the badge reader, off the node by this much. */
const AT_READER = { x: 0, z: -0.28 };

/** Where to stand to put something into the tote in the crib: with the shoulder of that arm before it, and further back with a long tool, whose handle comes out over the rim. */
const DROP = { L: { x: 0.03, z: -0.05 }, R: { x: 0.06, z: 0 }, long: { x: 0.14, z: 0.12 } };
const LONG = ['drill', 'driver', 'sealgun', 'cutter'];

/** Where along the crib to stand for a reach: to one side of the pull-out shelf in the middle, never against it. */
const besideShelf = (z) => Math.abs(z) < 0.5 ? 0.5 * (Math.sign(z) || 1) : z;

const ACTIVITIES = {
  stand() {},
  desk() {},
  wait(ctx, { seg, p }) {
    if (p.look && typeof p.look === 'string') seg.params.look = { ...NODES[p.look], y: 1.6 };
  },

  kiosk(ctx, { actorId, start, dur, p, seg }) {
    const prog = KIOSK[p.program];
    if (!prog) throw new Error(`Unknown kiosk program ${p.program}`);
    let acc = 0;
    seg.params.items = prog.items.map(([a, f]) => { const it = { a, t0: acc * dur, t1: (acc + f) * dur }; acc += f; return it; });
    for (const [f, state] of prog.screens) ctx.screen(start + f * dur, state, p.inspection);
    acc = 0;
    for (const [label, f] of p.subs || prog.subs) { ctx.sub(label, start + acc * dur, start + (acc + f) * dur); acc += f; }
    for (const [f, kind] of prog.sfx) ctx.sfx(start + f * dur, kind);
    // Whoever comes with a full tote badges with the free hand. The tote goes on the floor before he types.
    if (carriesTote(ctx.tl, actorId, start)) {
      seg.params.tote = 4.1;
      seg.params.spot = AT_READER;
      ctx.prop('tote', start + seg.params.tote, { mode: 'at', pos: FIX.kioskFloor, rotY: 0 });
    }
    for (const it of seg.params.items) if (it.a === 'type') ctx.loop(start + Math.max(it.t0 + 0.3, (seg.params.tote ?? -9) + 1.4), start + it.t1 - 0.2, 'typing');
    seg.params.dur = dur;
    seg.params.program = p.program;
    seg.params.inspection = p.inspection;
  },

  /** Pick items from the crib into the tote; the tote is lifted at the end. */
  gather(ctx, { start, dur, p, seg, actorId }) {
    const items = p.items;
    const lift = p.lift === false ? 0.6 : 1.6;
    const per = (dur - lift) / items.length;
    seg.params.picks = items.map((id, i) => {
      const from = FIX.cribShelf[id] || FIX.shadow[id];
      if (!from) throw new Error(`No crib location for ${id}`);
      const t0 = i * per, t1 = (i + 1) * per;
      // Facing the shelves (−x), the left hand is toward +z.
      const hand = from.z > NODES.crib.z + 0.35 ? 'L' : 'R';
      ctx.prop(id, start + t0 + per * 0.5, { mode: 'hand', actor: actorId, hand });
      ctx.prop(id, start + t0 + per * 0.9, { mode: 'in', container: 'tote', slot: i, on: onTop(ctx.tl, id, start + t0) });
      ctx.sub(`Pick ${LABEL[id] || id}`, start + t0, start + t1);
      ctx.sfx(start + t0 + per * 0.9, 'clink');
      const dz = from.z - NODES.crib.z;
      const dx = from.y < 1.2 ? -0.33 : clamp(from.x - seg.x + 0.58, -0.26, 0);
      return { prop: id, hand, from: { ...from, y: from.y + 0.06 }, to: inTote(id, FIX.cribTote), t0, t1, drop: hand === 'R' && LONG.includes(id) ? DROP.long : DROP[hand], shift: { x: dx, y: 0, z: besideShelf(clamp(dz - Math.sign(dz) * 0.2, -0.75, 0.86)) } };
    });
    if (p.lift === false) return;
    seg.params.liftAt = dur - lift;
    ctx.prop('tote', start + dur - lift + 0.6, { mode: 'hand', actor: actorId, hand: 'R' });
    ctx.sub('Lift tote', start + dur - lift, start + dur);
  },

  /** Searching for a tool that is not on the shadow board (Level 3). */
  search(ctx, { start, dur, p, seg, actorId }) {
    const spots = [FIX.shadow.bitmissing, { ...FIX.cribShelf.drill, y: 1.5 }, { ...FIX.cribShelf.hikit, y: 1, z: 7 }, { ...FIX.shadow.drawer, y: 0.8 }];
    const per = dur / (spots.length + 2);
    seg.params.moves = spots.map((sp, i) => {
      const dz = sp.z - seg.z;
      return { hand: dz > 0.35 ? 'L' : 'R', from: sp, to: sp, returnFrac: 1, t0: (i + 0.6) * per, t1: (i + 1.5) * per, pick: 0.58,
        shift: { x: sp.y < 0.9 ? -0.03 : sp.y < 1.2 ? -0.33 : Math.max(-0.25, sp.x - seg.x + 0.6), y: 0, z: besideShelf(clamp(dz - Math.sign(dz) * 0.15, -0.85, 0.85)) } };
    });
    ctx.sub('Look for drill bit on shadow board', start, start + per * 1.6);
    ctx.sub('Search shelves and drawers', start + per * 1.6, start + dur - per);
    ctx.sub('Find bit in wrong drawer', start + dur - per, start + dur);
    if (p.found) {
      ctx.prop(p.found, start + dur - per * 1.2, { mode: 'hand', actor: actorId, hand: 'L' });
      ctx.prop(p.found, start + dur - per * 0.55, { mode: 'in', container: 'tote', slot: p.slot ?? 4, on: onTop(ctx.tl, p.found, start) });
      seg.params.moves.push({ hand: 'L', from: { ...FIX.shadow.drawer, y: 0.8 }, to: inTote(p.found, FIX.cribTote), drop: DROP.L, t0: dur - per * 1.5, t1: dur - per * 0.5, pick: 0.3, put: 0.95, shift: { x: -0.03, y: 0, z: 0.85 } });
    }
    // Lift the tote and go.
    seg.params.toteLiftAt = dur - 0.25;
    ctx.prop('tote', start + seg.params.toteLiftAt, { mode: 'hand', actor: actorId, hand: 'R' });
  },

  /** Lay tools out on the bench and prepare the drill (or driver). */
  setup(ctx, { start, dur, p, seg, actorId }) {
    const items = p.items;
    const place = 1.4;
    const assemble = p.assemble ?? 4;
    const grab = 1.2;
    const per = (dur - place - assemble - grab) / items.length;
    if (per < 0.8) throw new Error('setup: duration too short for items');
    ctx.prop('tote', start + place * 0.8, { mode: 'at', pos: FIX.bench.tote, rotY: ALONG });
    ctx.sfx(start + place * 0.8, 'thud');
    ctx.sub('Set tote on cart', start, start + place);
    const moves = [{ hand: 'R', from: { ...FIX.bench.tote, y: FIX.bench.tote.y + 0.1 }, to: { ...FIX.bench.tote, y: FIX.bench.tote.y + 0.1 }, t0: 0, t1: place }];
    // The kit goes along in the hand when he leaves; the small tools of the pouch go from the tote straight to the belt.
    const [kit, ...belt] = p.pouch || [];
    items.forEach((id, i) => {
      const t0 = place + i * per, stow = belt.includes(id);
      const to = stow ? bodyPouch(actorId, ctx.tl) : FIX.bench[id];
      const hand = to.x < NODES.bench.x - 0.05 ? 'R' : 'L';
      moves.push({ hand, from: inTote(id, FIX.bench.tote, ALONG), to: stow ? to : { ...to, y: to.y + 0.05 }, t0, t1: t0 + per, belt: stow && per * 0.9 });
      ctx.prop(id, start + t0 + per * 0.5, { mode: 'hand', actor: actorId, hand });
      ctx.prop(id, start + t0 + per * 0.9, stow ? { mode: 'pouch', actor: actorId } : { mode: 'at', pos: to, rotY: p.rot?.[id] ?? (id === kit ? Math.PI : 0) }); // a bin stands with its low side toward him
      ctx.sfx(start + t0 + per * 0.9, 'clink');
    });
    ctx.sub('Lay out tools & fasteners', start + place, start + place + items.length * per);
    const a0 = place + items.length * per;
    const main = p.mainTool || 'drill';
    // Pick the main tool up, assemble (bit / socket), keep it in hand.
    moves.push({ hand: 'R', from: { ...FIX.bench[main], y: FIX.bench[main].y + 0.05 }, to: null, t0: a0, t1: a0 + 0.9 });
    ctx.prop(main, start + a0 + 0.45, { mode: 'hand', actor: actorId, hand: 'R' });
    seg.params.assemble = [a0 + 0.9, a0 + 0.9 + assemble];
    ctx.sub(p.assembleLabel || 'Install drill bit & check drill', start + a0, start + a0 + 0.9 + assemble);
    ctx.loop(start + a0 + 0.9 + assemble * 0.65, start + a0 + 0.9 + assemble * 0.85, main === 'drill' ? 'drill-test' : 'driver-test');
    // Stow the hand tools in the belt pouch.
    const g0 = a0 + 0.9 + assemble;
    // The final sub-step is shorter than the pickup: the hand sets off as the drill test winds down, and has the kit at the belt as he turns to go.
    if (kit) {
      const spot = FIX.bench[kit];
      moves.push({ hand: 'L', from: { ...spot, y: spot.y + 0.05 }, to: null, t0: g0 - 0.3, t1: dur });
      ctx.prop(kit, start + g0 - 0.3, { mode: 'hand', actor: actorId, hand: 'L' });
      ctx.prop(kit, start + dur + 0.45, { mode: 'pouch', actor: actorId });
    }
    ctx.sub('Stow hand tools in pouch', start + g0, start + dur);
    seg.params.moves = moves;
    seg.params.endR = null;
  },

  /** Pack bench tools (and pouch tools) back into the tote, then lift it. */
  pack(ctx, { start, dur, p, seg, actorId }) {
    const items = p.items;
    const lift = 1.4;
    const per = (dur - lift) / items.length;
    const moves = [];
    items.forEach((id, i) => {
      const t0 = i * per;
      const st = currentProp(ctx.tl, id, start);
      const from = st.mode === 'at' ? { ...st.pos, y: st.pos.y + 0.05 } : null;
      const src = from || bodyPouch(actorId, ctx.tl);
      const hand = src.x > NODES[ctx.tl.actors[actorId].node].x + 0.05 ? 'L' : 'R';
      moves.push({ hand, from: src, to: inTote(id, FIX.bench.tote, ALONG), t0, t1: t0 + per, belt: !from && per * 0.5 });
      ctx.prop(id, start + t0 + per * 0.5, { mode: 'hand', actor: actorId, hand });
      ctx.prop(id, start + t0 + per * 0.9, { mode: 'in', container: 'tote', slot: i % toteSlots.length, on: onTop(ctx.tl, id, start + t0) });
      ctx.sfx(start + t0 + per * 0.9, 'clink');
      ctx.sub(`Pack ${LABEL[id] || id}`, start + t0, start + t0 + per);
    });
    moves.push({ hand: 'R', from: { ...FIX.bench.tote, y: FIX.bench.tote.y + 0.14 }, to: null, t0: dur - lift, t1: dur });
    ctx.prop('tote', start + dur - lift * 0.4, { mode: 'hand', actor: actorId, hand: 'R' });
    ctx.sub('Lift tote', start + dur - lift, start + dur);
    seg.params.moves = moves;
  },

  /** Drill holes: optional tool swap, then `per` seconds per hole. */
  drill(ctx, args) { return workRun(ctx, args, 'drill'); },
  fasten(ctx, args) { return workRun(ctx, args, 'fasten'); },
  seal(ctx, args) { return workRun(ctx, args, 'seal'); },
  rework(ctx, args) { return workRun(ctx, args, 'rework'); },

  /** Waiting for sealant cure, with a touch check of the bead at the end. */
  cure(ctx, { start, dur, p, seg }) {
    seg.pose = 'wait';
    seg.params.look = holePoint(p.wp, 2);
    seg.params.phase = 2;
    ctx.tl.work.cure = { t0: start, t1: start + dur };
    ctx.tl.overlays.push({ kind: 'cure', t0: start, t1: start + dur, label: p.label || 'Sealant curing', sub: p.sub || 'Accelerated cure — 1:00 for training' });
    ctx.sub('Sealant cure (accelerated 1:00)', start, start + dur);
  },

  /** QA inspection of each hole, then sign-off on the tablet and a tag on the part. */
  inspect(ctx, { start, dur, p, seg, actorId }) {
    const sign = p.sign ?? 4;
    if (ctx.tl.props.flashlight) {
      ctx.prop('flashlight', start + 0.3, { mode: 'hand', actor: actorId, hand: 'R' });
      ctx.prop('flashlight', start + dur - sign, { mode: 'pouch', actor: actorId });
    }
    const per = (dur - sign) / p.holes.length;
    seg.params.wp = p.wp;
    seg.params.items = p.holes.map((i, k) => ({ i, t0: k * per, t1: (k + 1) * per }));
    seg.params.sign = [dur - sign, dur];
    seg.params.dur = dur;
    if (p.reject != null) {
      ctx.tl.tags.push({ t: start + (p.holes.indexOf(p.reject) + 0.8) * per, kind: 'reject', hole: p.reject, text: p.rejectText || 'REJECT' });
      ctx.sfx(start + (p.holes.indexOf(p.reject) + 0.8) * per, 'buzz');
    }
    ctx.tl.tags.push({ t: start + dur - 0.4, kind: p.result || 'accept', text: p.text || 'ACCEPT', hole: p.tagHole });
    ctx.sfx(start + dur - 0.4, p.result === 'reject' ? 'buzz' : 'stamp');
    ctx.sub(p.inspectLabel || 'QA inspects fasteners', start, start + dur - sign);
    ctx.sub(p.signLabel || 'QA records result / stamps', start + dur - sign, start + dur);
  },

  /** Level 2 — orange lifts the panel from the rack. */
  pickPanel(ctx, { start, dur, seg, actorId }) {
    const grab = 1.4;
    const end = start + dur;
    const carried = carryFrame({ x: seg.x, z: seg.z, y: groundHeight(seg.x, seg.z), yaw: seg.yaw });
    seg.params.grab = grab;
    ctx.prop('panel', start + grab, { mode: 'install', from: rackPanelFrame(), to: carried, t1: end });
    ctx.prop('panel', end, { mode: 'carry', actor: actorId });
    ctx.sfx(start + grab, 'thud');
  },

  /** Level 2 — orange lifts the panel into the opening and holds it until `release`. */
  holdPanel(ctx, { start, dur, p, seg, actorId }) {
    const n = NODES[ctx.tl.actors[actorId].node];
    const from = carryFrame({ x: n.x, y: groundHeight(n.x, n.z), z: n.z, yaw: seg.yaw });
    const lift0 = start + (p.lift ?? 0.4);
    const lift1 = lift0 + (p.liftDur ?? 3.2);
    ctx.prop('panel', lift0, { mode: 'install', from, to: installedPanelFrame(), t1: lift1 });
    ctx.prop('panel', lift1, { mode: 'frame', frame: installedPanelFrame() });
    ctx.tl.work.panel = { lift0, lift1 };
    seg.params.settle = lift1 - start;
    seg.params.release = p.release != null ? p.release : dur - 1.4;
    ctx.sfx(lift1, 'thud');
  },

  alignPanel(ctx, { p, seg }) {
    seg.params.reach = p.reach ?? 1.6;
    seg.params.mark = p.mark ?? 5.5;
  },
};

const LABEL = {
  drill: 'drill motor', bitcase: 'drill bits / cutters', hikit: 'Hi-Lok fastener kit', sealgun: 'sealant gun & cartridge',
  wrench: 'Hi-Lok wrench', boltkit: 'bolt kit', driver: 'fastener driver', oversize: 'oversize fastener', tote: 'tote',
};

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

function currentProp(tl, id, t) {
  const p = tl.props[id];
  let cur = p.keys[0];
  for (const k of [...p.keys].sort((a, b) => a.t - b.t)) { if (k.t <= t) cur = k; else break; }
  return cur;
}

/** Where a tool hangs on the belt: at the right hip of an actor standing at their current node. */
function bodyPouch(actorId, tl) {
  const n = NODES[tl.actors[actorId].node], yaw = n.facing ?? tl.actors[actorId].yaw;
  return { x: n.x - Math.cos(yaw) * 0.21, y: 0.98, z: n.z + Math.sin(yaw) * 0.21 };
}

/** Flat things share one corner of the tote: whatever comes second lies on the first. */
const FLAT = ['bitcase', 'hikit', 'boltkit'];
const onTop = (tl, id, t) => FLAT.includes(id) && FLAT.some((q) => q !== id && tl.props[q] && currentProp(tl, q, t).mode === 'in');

/**
 * Shared runner for work at the skin. Params: wp, holes (indices), per (s per item), tool,
 * swapFrom/swapTo (props to exchange first), lead (s before the first item), tail (s after).
 */
function workRun(ctx, { start, p, seg, actorId }, kind) {
  const holes = p.holes;
  const swap = p.swapTo ? (p.swapDur ?? 1.4) : 0;
  const lead = p.lead ?? 0.3;
  const per = p.per;
  // The tail absorbs rounding so every element lasts a whole number of seconds.
  const dur = Math.ceil(lead + swap + holes.length * per + (p.tail ?? 0.6) - 1e-6);
  const tail = dur - (lead + swap + holes.length * per);
  seg.params.wp = p.wp;
  seg.params.tool = p.tool;
  seg.params.items = holes.map((i, k) => ({ i, bad: p.bad === i, t0: lead + swap + k * per, t1: lead + swap + (k + 1) * per }));
  if (swap) {
    seg.params.swap = [lead, lead + swap];
    if (p.swapFrom) ctx.prop(p.swapFrom, start + lead + swap * 0.35, { mode: 'pouch', actor: actorId });
    ctx.prop(p.swapTo, start + lead + swap * 0.4, { mode: 'hand', actor: actorId, hand: 'R' });
    ctx.sub(`Swap to ${LABEL[p.swapTo] || p.swapTo}`, start, start + lead + swap);
  }
  const label = p.itemLabel || (kind === 'drill' ? 'Drill hole' : kind === 'fasten' ? 'Install fastener' : kind === 'seal' ? 'Seal fastener' : 'Rework');
  const sub = p.subLabel || label;
  seg.params.items.forEach((it, k) => {
    const a = start + it.t0, d = per;
    const i = it.i;
    const hp = i + 1;
    if (kind === 'drill') {
      ctx.hole(i, p.ream ? { ream: [a + d * 0.22, a + d * 0.78] } : { drill: [a + d * 0.22, a + d * 0.78] });
      ctx.loop(a + d * 0.22, a + d * 0.78, 'drill');
    } else if (kind === 'fasten') {
      ctx.hole(i, p.second ? { pin2: a + d * 0.4, collar2: [a + d * 0.5, a + d * 0.88] } : { pin: a + d * 0.4, collar: [a + d * 0.5, a + d * 0.88], bad: p.bad === i });
      ctx.loop(a + d * 0.52, a + d * 0.86, p.tool === 'driver' ? 'driver' : 'ratchet');
      ctx.sfx(a + d * 0.4, 'click');
    } else if (kind === 'seal') {
      ctx.hole(i, { seal: [a + d * 0.32, a + d * 0.8] });
      ctx.loop(a + d * 0.32, a + d * 0.8, 'seal');
    } else if (kind === 'rework') {
      if (p.tool === 'cutter') {
        ctx.hole(i, { remove: [a + d * 0.3, a + d * 0.86] });
        ctx.loop(a + d * 0.3, a + d * 0.78, 'ratchet');
        ctx.sfx(a + d * 0.86, 'clink');
      } else if (p.tool === 'drill') {
        ctx.hole(i, { ream: [a + d * 0.22, a + d * 0.78] });
        ctx.loop(a + d * 0.22, a + d * 0.78, 'drill');
      } else {
        ctx.hole(i, { pin2: a + d * 0.4, collar2: [a + d * 0.5, a + d * 0.88] });
        ctx.loop(a + d * 0.52, a + d * 0.86, 'ratchet');
      }
      seg.pose = 'rework';
    }
    if (holes.length > 1 || p.forceSubs) ctx.sub(`${sub} ${p.numberFrom ? p.numberFrom + k : hp}`, a, a + d);
    else ctx.sub(sub, a, a + d);
  });
  // Finish the return to the belt before typing, folding arms or packing a different tool.
  const stow = kind === 'fasten' || kind === 'seal' || (kind === 'rework' && p.tool === 'wrench');
  if (stow && (p.tool || p.swapTo)) ctx.prop(p.tool || p.swapTo, start + dur, { mode: 'pouch', actor: actorId });
  if (seg.params.items.length && p.tail && p.tailLabel) ctx.sub(p.tailLabel, start + dur - tail, start + dur);
  seg.params.reach = p.reach;
  seg.params.minShift = p.minShift;
  seg.params.maxShift = p.maxShift;
  return { dur };
}

// ── Summaries for the answer key ──────────────────────────────────────────────

export function leanTotals(elements) {
  const out = { VA: 0, NVAN: 0, NVAW: 0, NVAD: 0 };
  for (const e of elements) out[e.lean] += e.dur;
  const total = elements.reduce((s, e) => s + e.dur, 0);
  return { ...out, total, pct: Object.fromEntries(LEAN_ORDER.map((k) => [k, total ? out[k] / total : 0])) };
}

export function phaseSummary(elements) {
  const phases = [];
  for (const e of elements) {
    let p = phases[phases.length - 1];
    if (!p || p.name !== e.phase) { p = { name: e.phase, t0: e.t0, t1: e.t1, elements: [], lean: { VA: 0, NVAN: 0, NVAW: 0, NVAD: 0 } }; phases.push(p); }
    p.t1 = e.t1;
    p.elements.push(e.seq);
    p.lean[e.lean] += e.dur;
  }
  for (const p of phases) p.dur = round1(p.t1 - p.t0);
  return phases;
}

/** Work-area presence intervals of an actor, from its walk segments and their routes in the study. */
export function presenceIntervals(tl, actorId) {
  const a = tl.actors[actorId];
  const out = [];
  let inside = null;
  let t = a.segs[0].t0;
  const end = tl.duration + tl.postroll;
  const dt = 0.05;
  let enteredAt = null;
  for (t = Math.max(-tl.preroll, a.segs[0].t0); t <= end; t += dt) {
    const p = rootAt(a, t);
    const isIn = insideWorkArea(p.x, p.z);
    if (inside === null) { inside = isIn; if (isIn) enteredAt = t; continue; }
    if (isIn && !inside) enteredAt = t;
    if (!isIn && inside) out.push({ t0: round1(enteredAt), t1: round1(t) });
    inside = isIn;
  }
  if (inside && enteredAt != null) out.push({ t0: round1(enteredAt), t1: null });
  return out;
}

function rootAt(actor, t) {
  const segs = actor.segs;
  let seg = segs[0];
  for (const s of segs) { if (s.t0 <= t) seg = s; else break; }
  if (seg.kind === 'walk') {
    const tau = Math.min(seg.t1 - seg.t0, Math.max(0, t - seg.t0));
    return pointAt(seg.walk.study, distanceAt(seg.walk.study, tau, seg.t1 - seg.t0));
  }
  return { x: seg.x, z: seg.z };
}

function mechanicsSummary(tl, scn) {
  const flowMin = tl.duration / 60;
  const rows = [];
  for (const a of scn.actors) {
    if (!a.wattsRole) continue;
    const row = { actor: a.id, name: a.name, shirt: a.shirtName, role: a.wattsRole, bemsid: a.bemsid || '' };
    if (a.wattsRole === 'Partial Assist') {
      const ivs = presenceIntervals(tl, a.id).filter((iv) => iv.t1 == null || iv.t1 > 0);
      row.intervals = ivs;
      row.assistSecs = round1(ivs.reduce((s, iv) => s + ((iv.t1 ?? tl.duration) - Math.max(0, iv.t0)), 0));
      row.assistMins = Math.round((row.assistSecs / 60) * 100) / 100;
    }
    rows.push(row);
  }
  const critical = rows.filter((r) => r.role === 'Primary Mechanic' || r.role === 'Full Duration Assist').length;
  const partialMins = rows.filter((r) => r.role === 'Partial Assist').reduce((s, r) => s + r.assistMins, 0);
  return {
    rows, critical, flowMin: Math.round(flowMin * 100) / 100,
    laborMin: Math.round((flowMin * critical + partialMins) * 100) / 100,
    others: scn.actors.filter((a) => !a.wattsRole).map((a) => ({ actor: a.id, name: a.name, role: a.roleLabel || a.role })),
  };
}

export { toteSlots, KIOSK };
