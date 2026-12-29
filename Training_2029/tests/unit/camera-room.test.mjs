import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../static/vendor/three.min.js';
import { Director, insideHull } from '../../static/js/render/camera.js';
import { FUSELAGE } from '../../static/js/core/layout.js';
import { getTimeline } from '../../static/js/scenarios/index.js';

const element = () => ({ style: {}, clientWidth: 1200, clientHeight: 700, addEventListener() {}, removeEventListener() {}, getRootNode: () => ({ addEventListener() {}, removeEventListener() {} }), ownerDocument: { addEventListener() {}, removeEventListener() {} }, setPointerCapture() {}, releasePointerCapture() {} });

test('the free and follow cameras stay outside the airplane, above the floor', () => {
  const tl = getTimeline('level-2'), camera = new THREE.PerspectiveCamera(38, 12 / 7, 0.05, 300), director = new Director(camera, element(), tl);
  for (const t of [20, 70, 100, 170]) {
    director.setMode('director'); director.update(t);
    director.setMode('free');
    const { target } = director.controls, start = camera.position.clone().sub(target);
    // All the way round, at several heights and distances, in small steps as a hand would drag it.
    for (const lift of [0.1, 0.5, 1.2]) for (let a = 0; a < 360; a += 3) {
      const d = start.length() * (1 + 0.4 * Math.sin(a / 40));
      camera.position.copy(target).add(new THREE.Vector3(Math.sin(a * Math.PI / 180) * d, lift * d * 0.6, Math.cos(a * Math.PI / 180) * d));
      director.update(t);
      assert.ok(!insideHull(camera.position, 0.05), `inside the airplane at ${t} s, ${a}°`);
      assert.ok(camera.position.y > 0.2);
    }
    for (const id of ['red', 'orange']) {
      director.setMode('follow', id); director.update(t);
      assert.ok(!insideHull(camera.position, 0.05), `follow ${id} at ${t} s`);
      assert.ok(camera.position.distanceTo(director.controls.target) > 4, `follow ${id} at ${t} s starts too close`);
    }
  }
  assert.ok(insideHull(new THREE.Vector3(0, FUSELAGE.yc, 0)) && !insideHull(new THREE.Vector3(-14, 2.5, 4)));
});
