import test from 'node:test';
import assert from 'node:assert/strict';
import { usedNames } from '../../scripts/build-vendor.mjs';
import * as THREE from '../../static/vendor/three.min.js';

test('the trimmed three.js bundle exports every name the app uses (else: npm run vendor)', () => {
  const names = usedNames();
  assert.ok(names.length > 30 && names.includes('WebGLRenderer') && names.includes('OrbitControls'));
  const missing = names.filter((n) => !(n in THREE));
  assert.deepEqual(missing, []);
});
