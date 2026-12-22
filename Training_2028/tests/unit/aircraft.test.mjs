import test from 'node:test';
import assert from 'node:assert/strict';
import { FUSELAGE, NODES, QA_DESK, WORKPIECES, holePoint } from '../../static/js/core/layout.js';
import { json, readPack } from './live-pack.mjs';

const hall = readPack('hall'), names = json('materials.json').mats.map((m) => m.name);

/** Points of the hall in the given materials, in metres. */
function points(...materials) {
  const out = [];
  for (const c of hall.meta.chunks) {
    if (!materials.includes(names[c.m])) continue;
    for (let i = c.v0; i < c.v0 + c.nv; i++) out.push([0, 1, 2].map((k) => c.o[k] + hall.p[i * 4 + k] * c.s));
  }
  assert.ok(out.length, materials.join());
  return out;
}
const bounds = (pts) => [0, 1, 2].map((k) => pts.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]));

test('787 flight deck glass wraps the nose on both sides, below the crown', () => {
  const glass = points('cockpit_glass');
  for (const side of [1, -1]) {
    const [x, y, z] = bounds(glass.filter((p) => p[2] * side > 0));
    assert.ok(x[0] > FUSELAGE.xNose && x[1] < FUSELAGE.xNose + 5, 'on the nose');
    assert.ok(y[0] > FUSELAGE.yc + 0.2 && y[1] < FUSELAGE.yc + 1.15, 'below the crown');
    // Two panes: one looks forward, close to the center line, and one reaches round the side.
    assert.ok(Math.min(...z.map(Math.abs)) < 0.15 && Math.max(...z.map(Math.abs)) > 1.4, 'from the center post to the side');
  }
});

test('all three training workpieces still match the circular barrel at each contact', () => {
  for (const [id, wp] of Object.entries(WORKPIECES)) {
    for (let i = 0; i < wp.holes.length; i++) {
      const { y, z } = holePoint(id, i);
      assert.ok(Math.abs(Math.hypot(y - FUSELAGE.yc, z) - FUSELAGE.r) < 1e-6);
    }
  }
});

test('787-9 span, length and engine clearance fit the training cell', () => {
  const [x, , z] = bounds(points('skin', 'wing', 'fin', 'nacelle', 'cockpit_glass'));
  assert.ok(Math.abs(z[1] - z[0] - 60.12) < 0.15, `span ${(z[1] - z[0]).toFixed(2)} m`);
  assert.ok(Math.abs(x[1] - FUSELAGE.xNose - 62.81) < 0.15, `length ${(x[1] - FUSELAGE.xNose).toFixed(2)} m`);
  for (const side of [1, -1]) {
    const [ex, ey, ez] = bounds(points('lip', 'fan_liner').filter((p) => p[2] * side > 0));
    assert.ok(ey[0] > 0.2, 'the engine clears the floor');
    assert.ok(ex[0] > QA_DESK.x + 1, 'and the quality desk');
    if (side > 0) assert.ok(ez[1] < NODES.aisle_e.z - 1, 'and the aisle');
  }
});
