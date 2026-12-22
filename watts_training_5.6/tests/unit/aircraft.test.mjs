import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Group } from '../../static/vendor/three.min.js';
import { FUSELAGE, WORKPIECES, holePoint, NODES, QA_DESK } from '../../static/js/core/layout.js';
import { fuselageSection, noseGlazing } from '../../static/js/render/aircraft.js';
import { addFlyingSurfaces } from '../../static/js/render/dreamlinerWings.js';

test('787 flight deck has two forward and two aft panes following the tapered nose', () => {
  const cockpit = noseGlazing();
  const panes = cockpit.children.filter(m => m.name);
  assert.equal(panes.length, 4);
  for (const side of ['LH', 'RH']) {
    const front = cockpit.getObjectByName(side + ' windshield');
    const rear = cockpit.getObjectByName(side + ' side window');
    const f = new Box3().setFromObject(front);
    const r = new Box3().setFromObject(rear);
    assert.ok(f.min.x < r.min.x && f.max.x < r.max.x);
    assert.ok(side === 'LH' ? f.min.z > 0 && f.max.z < r.min.z : f.max.z < 0 && f.min.z > r.max.z);
  }
  for (const pane of panes) {
    const pos = pane.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const { yc, r, width } = fuselageSection(x);
      const radius = Math.hypot((y - yc) / r, z / width);
      assert.ok(radius > 1 && radius < 1.025, 'glazing stays just outside the shell');
      assert.ok(y - FUSELAGE.yc > 0.25 && y - FUSELAGE.yc < 1.1, 'glass stays below crown');
    }
  }
});

test('all three training workpieces still match the circular barrel at each contact', () => {
  for (const [id, wp] of Object.entries(WORKPIECES)) {
    for (let i = 0; i < wp.holes.length; i++) {
      const { x, y, z } = holePoint(id, i);
      const { yc, r, width } = fuselageSection(x);
      assert.ok(Math.abs(Math.hypot((y - yc) / r, z / width) - 1) < 1e-6);
    }
  }
});

test('787-9 span, length and engine clearance fit the training cell', () => {
  const assembly = new Group();
  addFlyingSurfaces(assembly);
  const bounds = new Box3().setFromObject(assembly);
  assert.ok(Math.abs(bounds.max.z - bounds.min.z - 60.12) < 0.01);
  assert.ok(Math.abs(bounds.max.x - FUSELAGE.xNose - 62.81) < 0.01);
  const engines = assembly.children.filter(m => m.name === '787 nacelle');
  assert.equal(engines.length, 2);
  for (const engine of engines) {
    const b = new Box3().setFromObject(engine);
    assert.ok(b.min.y > 0.20);
    assert.ok(b.min.x > QA_DESK.x + 1);
    assert.ok(b.max.z < NODES.aisle_e.z - 1);
    assert.ok(engine.getObjectByName('fan cowl chevrons'));
  }
});
