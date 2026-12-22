import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Quaternion, Vector3 } from '../../static/vendor/three.min.js';
import { RiggedActor } from '../../static/js/render/riggedActor.js';
import { loadModel } from './load-model.mjs';

for (const id of ['red', 'orange']) {
  test(id + ' wears an empty belt without the construction hammer', async () => {
    const model = await loadModel('actors/' + id + '.glb');
    model.updateMatrixWorld(true);
    // The original construction avatar has tools skinned into its belt. Its
    // hammer hangs to 0.61 m in the bind pose, well below the empty pouches.
    const belt = new Box3();
    const point = new Vector3();
    model.traverse((node) => {
      if (!node.isSkinnedMesh) return;
      assert.ok(!node.material.name.endsWith('_tools'), 'tools belong to the scenario, not the skin');
      if (!node.material.name.endsWith('_belt')) return;
      for (let i = 0; i < node.geometry.attributes.position.count; i++) {
        belt.expandByPoint(node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld));
      }
    });
    assert.ok(!belt.isEmpty(), 'preserve the belt and pouches');
    assert.ok(belt.min.y > 0.83 && belt.max.y < 1.10, 'nothing projects above or below the belt');
  });
}

for (const id of ['red', 'orange', 'qa']) {
  test(id + ' has fitted eye protection and reproducible gaze and blinks', async () => {
    const rig = new RiggedActor(await loadModel('actors/' + id + '.glb'), 'medium');
    const glasses = [];
    rig.head.node.traverse((node) => { if (node.isMesh) glasses.push(node); });
    // Only the lenses and frames add draw calls. Mesh batching must preserve both.
    assert.equal(glasses.length, 2);
    for (const { geometry } of glasses) assert.ok(geometry.attributes.position.count > 0);

    const head = new Quaternion();
    const face = rig.face[0];
    const look = new Vector3(0, -0.15, 0.6);
    const at = (t) => {
      rig.expression(t, { look }, head, id);
      return {
        eye: face.eye.quaternion.toArray(),
        lid: face.upper.node.position.clone().sub(face.upper.rest).length() / rig.localUp.length(),
      };
    };
    const start = at(0);
    let closure = 0;
    for (let i = 1; i <= 5 * 60; i++) closure = Math.max(closure, at(i / 60).lid);
    assert.ok(closure > 0.007 && closure < 0.012, 'upper eyelid travel in meters');
    assert.deepEqual(at(0), start, 'seeking back restores joints without drift');
    look.x = 0.25;
    assert.notDeepEqual(at(0).eye, start.eye, 'the eyes follow the work');
  });
}
