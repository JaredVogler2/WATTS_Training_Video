import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from '../../static/vendor/three.min.js';
import { getTimeline, SCENARIOS } from '../../static/js/scenarios/index.js';
import { samplePose, skeleton } from '../../static/js/core/poses.js';
import { holePoint } from '../../static/js/core/layout.js';
import { Director } from '../../static/js/render/camera.js';

// OrbitControls installs listeners even when Auto is driving the camera.
function director(tl, aspect) {
  const dom = { style: {}, addEventListener() {}, removeEventListener() {}, getRootNode() { return this; } };
  dom.ownerDocument = dom;
  return new Director(new PerspectiveCamera(40, aspect, 0.05, 320), dom, tl);
}

for (const { id } of SCENARIOS) {
  const tl = getTimeline(id);
  test(`${id} keeps footwork, contact points, and speaking workers in Auto`, () => {
    for (const aspect of [16 / 9, 1.1]) {
      const d = director(tl, aspect);
      function check(t, point, label, height = 0, top = 0.04) {
        const p = new Vector3(point.x, point.y + height, point.z).project(d.camera);
        assert.ok(Math.abs(p.x) < 0.91 && p.y < 1 - 2 * top && p.y > -0.98 && Math.abs(p.z) < 1,
          `${label} outside the frame at ${t} s, aspect ${aspect}`);
      }
      for (let t = 0; t < tl.duration; t += 0.25) {
        d.update(t);
        d.camera.updateMatrixWorld();
        const s = samplePose(tl, tl.primary, t);
        check(t, skeleton(s).head, 'Primary label', 0.36);
        const seg = tl.actors[tl.primary].segs.find((a) => t >= a.t0 && t < a.t1);
        if (seg?.kind === 'walk' && t - seg.t0 > 0.7 && seg.t1 - t > 0.7) {
          for (const foot of Object.values(s.feet)) check(t, foot, 'Boot');
        }
        for (const [i, hole] of tl.work.holes.entries()) {
          const active = Object.values(hole).some((a) => Array.isArray(a) && t >= a[0] && t < a[1]);
          if (!active) continue;
          check(t, holePoint(tl.work.wp, i), 'Tool contact');
          check(t, s.hands.R, 'Tool grip');
        }
        for (const b of tl.bubbles) {
          if (t >= b.t0 && t < b.t1) {
            check(t, skeleton(samplePose(tl, b.actor, t)).head, 'Speech bubble', 0.3, 0.17);
          }
        }
      }
    }
  });

  test(`${id} keeps transitions continuous and framing independent of seek order`, () => {
    const d = director(tl, 16 / 9);
    const expected = tl.shots.map(({ t }) => d.framing(t));
    for (let i = tl.shots.length - 1; i >= 0; i--) {
      const { t, start, end } = d.shots[i];
      assert.deepEqual(d.framing(t), expected[i]);
      for (const time of [start, t, end]) {
        const a = d.framing(time - 0.0001), b = d.framing(time + 0.0001);
        assert.ok(a.pos.distanceTo(b.pos) < 0.01 && a.target.distanceTo(b.target) < 0.01,
          `Abrupt camera change at ${time}`);
      }
    }
  });
}

test('rebuilding the renderer preserves Auto zoom, Free and Follow framing', () => {
  const tl = getTimeline('level-1');
  for (const mode of ['director', 'free', 'follow']) {
    const a = director(tl, 16 / 9), b = director(tl, 16 / 9);
    a.update(2);
    a.dolly(0.8);
    a.setMode(mode, mode === 'follow' ? tl.primary : null);
    a.update(2);
    a.dolly(0.9);
    b.restoreView(a);
    for (const t of [2, 2.25]) {
      a.update(t);
      b.update(t);
      assert.equal(b.mode, a.mode);
      assert.equal(b.followId, a.followId);
      assert.equal(b.zoom, a.zoom);
      assert.ok(b.camera.position.distanceTo(a.camera.position) < 1e-6);
      assert.ok(b.controls.target.distanceTo(a.controls.target) < 1e-6);
    }
  }
});

test('the whole kiosk and crib signs stay in view during their operations', () => {
  const tl = getTimeline('level-1');
  for (const aspect of [16 / 9, 1.1, 0.9]) {
    const d = director(tl, aspect);
    for (const [t, x, y, z, w, h] of [
      [10, -22.469, 2.05, 9.4, 0.90, 0.24],
      [29, -27.42, 2.45, 7.6, 1.60, 0.36],
      [36, -27.42, 2.45, 7.6, 1.60, 0.36],
    ]) {
      d.update(t);
      d.camera.updateMatrixWorld();
      for (const i of [-0.5, 0.5]) for (const j of [-0.5, 0.5]) {
        const p = new Vector3(x, y + i*h, z + j*w).project(d.camera);
        assert.ok(Math.abs(p.x) < 0.98 && Math.abs(p.y) < 0.98 && Math.abs(p.z) < 1);
      }
    }
  }
});
