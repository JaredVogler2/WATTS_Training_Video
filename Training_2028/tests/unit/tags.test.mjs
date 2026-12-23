import test from 'node:test';
import assert from 'node:assert/strict';
import { spreadTags } from '../../static/js/ui/tags.js';

const tag = (x, y) => ({ x, y, w: 140, h: 24 });

test('name tags of people side by side do not cover each other', () => {
  const [a, b] = spreadTags([tag(500, 200), tag(520, 194)]);
  assert.equal(a.y, 200);
  assert.ok(a.y - b.y >= 24);
});

test('name tags with room between them stay where they are', () => {
  assert.deepEqual(spreadTags([tag(200, 200), tag(400, 200)]).map((t) => t.y), [200, 200]);
  assert.deepEqual(spreadTags([tag(200, 200), tag(210, 120)]).map((t) => t.y), [200, 120]);
});

test('a tag rises smoothly as two people pass', () => {
  let last = null;
  for (let x = 700; x >= 300; x -= 2) {
    const y = spreadTags([tag(500, 200), tag(x, 198)])[1].y;
    if (last !== null) assert.ok(Math.abs(y - last) < 3, `jumped ${y - last} px at ${x}`);
    last = y;
  }
});
