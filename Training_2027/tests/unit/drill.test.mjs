import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModel } from './load-model.mjs';
import { Vector3 } from '../../static/vendor/three.min.js';
import { TOOL } from '../../static/js/core/poses.js';
import { getTimeline } from '../../static/js/scenarios/index.js';
import { mergeStatic } from '../../static/js/render/renderer.js';
import { buildTool, createDrillSpin, handleOffset } from '../../static/js/render/tools.js';

function exercise(model) {
  assert.ok(model.userData.handle.equals(handleOffset('drill')));
  const drill = mergeStatic(model);
  const moving = drill.children.filter((m) => m.userData.spindle);
  const fixed = drill.children.filter((m) => !m.userData.spindle);
  assert.ok(moving.length && fixed.length);
  for (const id of ['level-1', 'level-3']) {
    const { loops } = getTimeline(id);
    const spin = createDrillSpin(drill, loops);
    const angle = (t) => {
      spin(t);
      const z = moving[0].rotation.z;
      assert.ok(moving.every((m) => m.rotation.z === z));
      assert.ok(fixed.every((m) => m.rotation.z === 0));
      return z;
    };
    let last = 0;
    for (const { t0, t1, kind } of loops) {
      if (kind !== 'drill' && kind !== 'drill-test') continue;
      assert.equal(angle(t0), last, 'held between runs');
      const mid = angle(t0 + 0.01);
      assert.notEqual(mid, last, kind);
      last = angle(t1);
      assert.equal(angle(t0 + 0.01), mid, 'seeking preserves phase');
    }
    assert.equal(angle(0), 0);
  }
  // The center of the tip stays on the animated +Z axis in both models.
  const tip = new Vector3();
  for (const m of moving) {
    m.geometry.computeBoundingBox();
    const end = m.localToWorld(new Vector3(0, 0, m.geometry.boundingBox.max.z));
    if (end.z > tip.z) tip.copy(end);
  }
  assert.ok(tip.distanceTo(new Vector3(0, 0, TOOL.drill)) < 1e-6);
  return drill;
}

test('the Blender drill retains its two indexed meshes and shares one baked material', async () => {
  const scene = await loadModel('tools/air-drill.glb');
  const drill = exercise(buildTool('drill', scene));
  assert.equal(drill.children.length, 2);
  const housing = drill.getObjectByName('AT1402');
  const spindle = drill.getObjectByName('AT1402_spindle');
  assert.ok(spindle.userData.spindle && !housing.userData.spindle);
  assert.equal(spindle.material, housing.material);
  assert.ok(spindle.material.map && spindle.material.normalMap && spindle.material.roughnessMap);
  for (const m of drill.children) {
    assert.equal(m.geometry, scene.getObjectByName(m.name).geometry);
    assert.ok(m.geometry.index && m.geometry.attributes.color);
  }
});

test('the procedural drill keeps the same grip, length and motor timing', () => {
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillText() {}, fillRect() {} }) }) };
  try {
    exercise(buildTool('drill'));
    assert.equal(createDrillSpin(undefined, getTimeline('level-2').loops), null);
  } finally {
    delete globalThis.document;
  }
});
