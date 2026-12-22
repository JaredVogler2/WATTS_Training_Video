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
