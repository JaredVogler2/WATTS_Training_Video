import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, getTimeline } from '../../static/js/scenarios/index.js';
import { TASKS, LEAN_ORDER } from '../../static/js/core/catalog.js';
import { samplePose, skeleton, BODY, panelFrame } from '../../static/js/core/poses.js';
import { dist } from '../../static/js/core/vec.js';

const finite = (v) => Number.isFinite(v);
const finiteVec = (p) => p && finite(p.x) && finite(p.y) && finite(p.z);

for (const scn of SCENARIOS) {
  test(`${scn.id}: compiles with contiguous elements`, () => {
    const tl = getTimeline(scn.id);
    assert.ok(tl.elements.length >= 10);
    let t = 0;
    for (const e of tl.elements) {
      assert.ok(Math.abs(e.t0 - t) < 0.11, `element ${e.seq} starts at ${e.t0}, expected ${t}`);
      assert.ok(e.dur >= 1, `element ${e.seq} is too short to capture (${e.dur}s)`);
      t = e.t1;
    }
    assert.ok(Math.abs(t - tl.duration) < 0.11);
  });

  test(`${scn.id}: every element is a real WATTS button with its fixed lean type`, () => {
    const tl = getTimeline(scn.id);
    for (const e of tl.elements) {
      const t = TASKS.get(e.task);
      assert.ok(t, `unknown task ${e.task}`);
      assert.equal(t.lean, e.lean);
      assert.equal(t.category, e.category);
      for (const a of e.alt) assert.ok(TASKS.get(a.task));
    }
  });

  test(`${scn.id}: consecutive elements never repeat the same WATTS task`, () => {
    // Two identical taps in a row would merge in a trainee's study and make the key ambiguous.
    const tl = getTimeline(scn.id);
    for (let i = 1; i < tl.elements.length; i++) {
      assert.notEqual(tl.elements[i].task, tl.elements[i - 1].task, `elements ${i} and ${i + 1}`);
    }
  });

  test(`${scn.id}: lean totals add up to the flow time`, () => {
    const tl = getTimeline(scn.id);
    const sum = LEAN_ORDER.reduce((s, k) => s + tl.totals[k], 0);
    assert.ok(Math.abs(sum - tl.duration) < 0.6);
    assert.ok(tl.totals.VA > 0 && tl.totals.NVAN > 0 && tl.totals.NVAW > 0 && tl.totals.NVAD > 0);
  });

  test(`${scn.id}: actor tracks are contiguous and poses are finite and reachable`, () => {
    const tl = getTimeline(scn.id);
    for (const [id, a] of Object.entries(tl.actors)) {
      for (let i = 1; i < a.segs.length; i++) assert.ok(Math.abs(a.segs[i].t0 - a.segs[i - 1].t1) < 1e-6, `${id} gap at seg ${i}`);
      const reach = BODY.upperArm + BODY.foreArm + 0.6; // IK clamps; this only catches gross errors
      for (let t = -tl.preroll; t < tl.duration + tl.postroll; t += 0.25) {
        const s = samplePose(tl, id, t);
        assert.ok(finite(s.x) && finite(s.y) && finite(s.z) && finite(s.yaw), `${id} root NaN at ${t}`);
        for (const h of ['L', 'R']) {
          assert.ok(finiteVec(s.hands[h]), `${id} hand ${h} NaN at ${t}`);
          assert.ok(finiteVec(s.feet[h]), `${id} foot ${h} NaN at ${t}`);
          const k = skeleton(s);
          const d = dist(s.hands[h], h === 'L' ? k.shoulderL : k.shoulderR);
          assert.ok(d < reach, `${id} hand ${h} out of reach (${d.toFixed(2)} m) at t=${t.toFixed(2)}`);
        }
      }
    }
  });

  test(`${scn.id}: element sub-steps sit inside their element`, () => {
    const tl = getTimeline(scn.id);
    for (const e of tl.elements) for (const s of e.subs) {
      assert.ok(s.t0 >= e.t0 - 0.11 && s.t1 <= e.t1 + 0.11, `sub ${s.label} of element ${e.seq}`);
    }
  });
}

test('level-1: matches the requested storyline', () => {
  const tl = getTimeline('level-1');
  const cure = tl.elements.find((e) => /cure/i.test(e.element));
  assert.equal(cure.dur, 60);
  const waits = tl.elements.filter((e) => e.task === 'Waiting for QA');
  assert.equal(waits.length, 2);
  assert.equal(waits[1].dur, 10);
  assert.equal(tl.elements[0].task, 'Walking/Travel');
  assert.equal(tl.elements[tl.elements.length - 1].task, 'MES/System Entry');
  assert.ok(tl.overlays.some((o) => o.kind === 'cure' && /1:00/.test(o.sub)));
});

test('level-2: orange is a partial assist present only around the panel work', () => {
  const tl = getTimeline('level-2');
  const orange = tl.mechanics.rows.find((r) => r.actor === 'orange');
  assert.equal(orange.role, 'Partial Assist');
  assert.equal(orange.intervals.length, 1);
  const pos = tl.elements.find((e) => e.task === 'Panel Installation');
  const fasten = tl.elements.find((e) => e.task === 'Installing Bolt');
  assert.ok(orange.intervals[0].t0 < pos.t0);
  assert.ok(orange.intervals[0].t1 > fasten.t1);
  assert.ok(tl.mechanics.laborMin > tl.mechanics.flowMin);
  // Panel ends up installed on the fuselage.
  const fr = panelFrame(tl, fasten.t1);
  assert.ok(fr.o.z > 2.5 && fr.o.z < 3.0);
});

test('level-3: contains search and rework (NVAW) elements', () => {
  const tl = getTimeline('level-3');
  const tasks = tl.elements.map((e) => e.task);
  assert.ok(tasks.includes('Searching for Tools'));
  assert.ok(tasks.includes('Rework - Fastener'));
  assert.ok(tasks.includes('Rework - Drilling'));
  assert.ok(tl.tags.some((t) => t.kind === 'reject'));
});
