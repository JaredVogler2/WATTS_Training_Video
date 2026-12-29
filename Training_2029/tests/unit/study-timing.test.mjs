import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SCENARIOS, getTimeline } from '../../static/js/scenarios/index.js';
import { samplePose } from '../../static/js/core/poses.js';

// Every time that makes up the study, as the edition before the graphics overhaul had them. Trainees are graded
// against these, so a change to how people move may never change them.
const STUDY = JSON.parse(fs.readFileSync(new URL('../fixtures/study-timing.json', import.meta.url)));
const r = (x) => Math.round(x * 1e4) / 1e4;

for (const { id } of SCENARIOS) {
  test(`${id}: every element, sub-step, sound and screen keeps its original time`, () => {
    const t = getTimeline(id), was = STUDY[id];
    const now = {
      duration: t.duration, steps: t.stepTimes.map((s) => [r(s.t0), r(s.t1)]),
      elements: t.elements.map((e) => [e.t0, e.t1, e.dur, e.lean, e.task, e.subs.map((q) => [q.label, q.t0, q.t1])]),
      totals: t.totals, mechanics: t.mechanics, phases: t.phases.map((p) => [p.name, p.t0, p.t1]),
      screens: t.screen.filter((q) => Number.isFinite(q.t)).map((q) => [q.state, r(q.t)]), sounds: t.sfx.map((q) => [q.kind, r(q.t)]),
      bubbles: t.bubbles.map((b) => [b.actor, r(b.t0), r(b.t1)]), tags: t.tags.map((q) => [q.kind, r(q.t)]), cure: t.work.cure && [t.work.cure.t0, t.work.cure.t1],
      holes: t.work.holes.map((h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, Array.isArray(v) ? v.map(r) : typeof v === 'number' ? r(v) : v]))),
    };
    const plain = JSON.parse(JSON.stringify(now));
    for (const key of Object.keys(was)) assert.deepEqual(plain[key], was[key], `${id}: ${key}`);
  });

  test(`${id}: the mechanic sets off on the tick on which a walk begins, not before it`, () => {
    const tl = getTimeline(id), { segs } = tl.actors[tl.primary], starts = tl.stepTimes.map((s) => s.t0);
    for (const seg of segs.filter((s) => s.kind === 'walk' && s.t0 >= 0 && s.t0 < tl.duration)) {
      assert.ok(starts.some((t) => Math.abs(t - seg.t0) < 1e-6), `a walk starts at ${seg.t0}, between two elements`);
      const [start] = seg.walk.points, away = (t) => { const s = samplePose(tl, tl.primary, t); return Math.hypot(s.x - start.x, s.z - start.z); };
      assert.ok(away(seg.t0) < 0.12, `already under way before ${seg.t0}`);
      assert.ok(away(seg.t0 + 0.6) > 0.2, `still standing after ${seg.t0}`);
    }
  });
}
