import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from '../../static/vendor/three.min.js';
import { RiggedActor } from '../../static/js/render/riggedActor.js';
import { loadModel } from './load-model.mjs';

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
