import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL } from '../../static/js/core/poses.js';
import { getTimeline } from '../../static/js/scenarios/index.js';
import { TOOL_META } from '../../static/js/render/toolmeta.js';
import { ROW, WorkState, spindleTurns } from '../../static/js/render/workstate.js';
import { readPack, stageFor } from './live-pack.mjs';

const props = readPack('props'), part = (name) => props.meta.props.find((p) => p.name === name);

test('the drill body and its spindle are separate models on one axis, as long as the job expects', () => {
  const body = part('drill'), bit = part('drill_spin');
  assert.ok(body && bit);
  // The tip of the bit is what the choreography puts on the hole.
  assert.ok(Math.abs(bit.hi[2] - TOOL.drill) < 1e-3);
  assert.ok(Math.abs(bit.lo[0] + bit.hi[0]) < 1e-3 && Math.abs(bit.lo[1] + bit.hi[1]) < 1e-3, 'the bit turns about its own center');
  const { handle } = TOOL_META.drill;
  assert.ok(handle.y > body.lo[1] && handle.y < body.hi[1] && handle.z > body.lo[2] && handle.z < body.hi[2], 'the palm closes on the grip');
});

for (const id of ['level-1', 'level-3']) {
  test(id + ' turns the bit only while the trigger is held, and lands on the same angle after a seek', () => {
    const tl = getTimeline(id), stage = stageFor(tl), work = new WorkState(tl, stage);
    const row = (key) => work.slots.findIndex((s) => s.key === key) * ROW;
    const draw = (t) => { stage.setTime(t); work.update(t); return [row('drill'), row('drill:spin')].map((o) => [...work.data.slice(o, o + 13)]); };
    const runs = tl.loops.filter(({ kind }) => kind === 'drill' || kind === 'drill-test');
    assert.ok(runs.length > 1);
    for (const { t0, t1 } of runs) {
      const rest = spindleTurns(tl.loops, t0);
      assert.equal(spindleTurns(tl.loops, t0 - 0.02), rest, 'still before the trigger');
      assert.ok(spindleTurns(tl.loops, t0 + 0.1) > rest, 'turning');
      assert.ok(spindleTurns(tl.loops, t1 + 0.4) > spindleTurns(tl.loops, t1), 'coasting down');
      assert.equal(spindleTurns(tl.loops, t1 + 0.5), spindleTurns(tl.loops, Math.min(t1 + 0.6, ...runs.filter((r) => r.t0 > t1).map((r) => r.t0))), 'stopped');
      const before = draw(t0 + 0.05), [body, spin] = before;
      draw(1); assert.deepEqual(draw(t0 + 0.05), before, 'seeking preserves phase');
      assert.deepEqual([body[4], body[8], body[12]], [spin[4], spin[8], spin[12]], 'body and bit stay together');
      for (const r of [3, 7, 11]) assert.ok(Math.abs(body[r] - spin[r]) < 1e-5, 'on the same axis');
    }
  });
}

test('level 2 has no drill and draws none', () => {
  const tl = getTimeline('level-2');
  assert.ok(!new WorkState(tl, stageFor(tl)).slots.some((s) => s.model === 'drill' || s.model === 'drill_spin'));
});

test('the support glove cups the stationary motor and the index finger releases between holes', () => {
  const tl = getTimeline('level-1'), stage = stageFor(tl);
  const h = stage.humans[tl.primary], drill = stage.tools.drill;
  function sample(t) {
    stage.setTime(t);
    const inv = drill.quaternion.clone().invert();
    const local = p => p.clone().sub(drill.position).applyQuaternion(inv);
    const tip = name => local(h.carry(name, h.tail[h.index.get(name)]));
    return { support: [1, 2, 3, 4, 5].map(i => tip(`finger${i}-3.L`)), trigger: tip('finger2-3.R') };
  }
  const first = sample(99);
  assert.ok(sample(101).trigger.z > first.trigger.z + 0.01, 'trigger finger takes up at least 10 mm of slack');
  assert.deepEqual(sample(99), first);
  for (let f = 98 * 24; f <= 107.5 * 24; f++) {
    const t = f / 24;
    if (!tl.loops.some(l => l.kind === 'drill' && t >= l.t0 && t < l.t1)) continue;
    for (const [i, p] of sample(t).support.entries()) {
      // Approximate the two slopes of the cast housing in props.py.
      const radius = 0.030 - Math.max(0, p.z - 0.078) * 0.12 - Math.max(0, p.z - 0.099) * 0.16;
      const gap = Math.hypot(p.x, p.y) - radius;
      assert.ok(p.z < 0.126, `digit ${i + 1} reached chuck at ${t}`);
      assert.ok(gap > 0.003 && gap < 0.019, `digit ${i + 1} at ${t} has ${gap} clearance`);
    }
  }
});
