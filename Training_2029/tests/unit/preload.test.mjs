import test from 'node:test';
import assert from 'node:assert/strict';
import { preloadBlock, currentBlock, staticImports } from '../../scripts/preload.mjs';

test('index.html preloads every module main.js imports (else: node scripts/preload.mjs)', () => {
  const mods = staticImports();
  assert.ok(mods.includes('js/scenarios/index.js') && mods.includes('js/core/mapping.js'));
  assert.ok(!mods.some((m) => m.startsWith('js/render/')), 'the 3D player is loaded on demand, not preloaded');
  assert.equal(currentBlock(), preloadBlock());
});
