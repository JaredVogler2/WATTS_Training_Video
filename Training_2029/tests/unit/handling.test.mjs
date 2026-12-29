import assert from 'node:assert/strict';
import test from 'node:test';
import { getTimeline, SCENARIOS } from '../../static/js/scenarios/index.js';
import { stageFor } from './live-pack.mjs';

// The stage that the live view and the film use, without drawing anything.
function sampler(tl) {
  const stage = stageFor(tl), actor = stage.humans[tl.primary];
  return (id, t) => {
    const sample = stage.setTime(t)[tl.primary], node = stage.tools[id];
    return { position: node.position.clone(), rotation: node.quaternion.clone(), sample, actor };
  };
}

for (const { id } of SCENARIOS) {
  test(id + ' keeps shelf, cart and tote handoffs continuous in either seek direction', () => {
    const tl = getTimeline(id);
    const at = sampler(tl);
    let count = 0;
    for (const [name, { keys }] of Object.entries(tl.props)) {
      for (let i = 1; i < keys.length; i++) {
        const pair = [keys[i - 1], keys[i]];
        if (!pair.some(k => k.mode === 'hand') || !pair.some(k => k.mode === 'at' || k.mode === 'in')) continue;
        const t = keys[i].t;
        const after = at(name, t);
        const before = at(name, t - 1e-5);
        const again = at(name, t);
        const label = name + ' at ' + t;
        assert.ok(after.position.distanceTo(before.position) < 0.0001, 'Position jump on ' + label);
        assert.ok(after.rotation.angleTo(before.rotation) < 0.001, 'Rotation jump on ' + label);
        assert.ok(after.position.equals(again.position) && after.rotation.equals(again.rotation), 'Seek drift on ' + label);
        count++;
      }
    }
    assert.ok(count >= 12);
  });

  test(id + ' keeps the glove on the handle, then clear of the chuck during the motor test', () => {
    const tl = getTimeline(id);
    const at = sampler(tl);
    const check = tl.loops.find(loop => loop.kind.endsWith('-test'));
    const tool = check.kind.split('-')[0];
    const pickup = tl.props[tool].keys.filter(k => k.mode === 'hand' && k.t < check.t0).at(-1);
    let last;
    for (let frame = 0; frame <= (check.t1 - pickup.t) * 60; frame++) {
      const t = pickup.t + frame / 60;
      const { rotation, position, sample, actor } = at(tool, t);
      const grip = actor.hands.R.grip;
      // The scripted path may cut close to the chest; the arm goes round it, never far.
      assert.ok(grip && grip.center.distanceTo(sample.hands.R) < 0.04, 'Handle missed at ' + t);
      assert.ok(grip.end.distanceTo(grip.mid) < actor.arms[1].l2 + 0.001, 'Forearm overstretched at ' + t);
      if (last) {
        assert.ok(last.rotation.angleTo(rotation) < 0.1, 'Tool snapped at ' + t);
        assert.ok(last.position.distanceTo(position) < 0.04, 'Tool jumped at ' + t);
      }
      if (t >= check.t0) {
        assert.ok(sample.cradleZ <= 0.019);
        assert.equal(Math.abs(sample.cradleRoll), 0);
      }
      last = { position, rotation };
    }
  });
}
