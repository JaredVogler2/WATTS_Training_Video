import test from 'node:test';
import assert from 'node:assert/strict';
import { readPack } from './live-pack.mjs';

// Work clothes hang and settle; they do not flutter as if a fan were blowing on them.
//
// The live view stores how each garment moves against the body, twelve times a second. The measure is how far cloth
// strays from a straight path between three moments: typical over the whole level, and the worst moment. A stride swings
// the trousers a good deal, a shirt little. The first clothes of 2028 had two to four times these numbers.
const K = 48; // numbers per garment and moment, see static/js/render/crew.js
const LIMITS = { // millimetres: typical, worst
  red_shirt: [4.5, 20], red_trousers: [11, 36], orange_shirt: [4.5, 25], orange_trousers: [9.5, 36],
  qa_shirt: [1.7, 14], qa_trousers: [7, 34], qa_vest: [2.9, 25],
};

function restlessness(level, key, points) {
  const src = level[key];
  const n = src.length / K;
  const scale = level.meta.scale[key];
  const w = new Float64Array(src.length);
  for (let k = 0; k < K; k++) {
    let s = 0;
    for (let i = 0; i < n; i++) { s = (s + src[k * n + i]) << 16 >> 16; w[i * K + k] = (s / 32767) * scale[k]; }
  }
  let sum = 0, worst = 0;
  for (let i = 2; i < n; i++) {
    let e = 0;
    for (let k = 0; k < K; k++) e += (w[i * K + k] - 2 * w[(i - 1) * K + k] + w[(i - 2) * K + k]) ** 2;
    sum += e / points;
    worst = Math.max(worst, Math.sqrt(e / points));
  }
  return [Math.sqrt(sum / (n - 2)) * 1000, worst * 1000];
}

const garments = Object.fromEntries(['red', 'orange', 'qa'].flatMap((who) => readPack(who).meta.garments.map((g) => [`${who}_${g.name}`, g.count])));

for (const id of ['level-1', 'level-2', 'level-3']) {
  test(`${id}: clothes hang and settle, they do not flutter`, () => {
    const level = readPack(id);
    for (const key of Object.keys(level.meta.scale)) {
      const [typical, worst] = restlessness(level, key, garments[key]);
      assert.ok(typical <= LIMITS[key][0], `${key} moves ${typical.toFixed(1)} mm between moments, at most ${LIMITS[key][0]}`);
      assert.ok(worst <= LIMITS[key][1], `${key} jumps ${worst.toFixed(1)} mm at its worst, at most ${LIMITS[key][1]}`);
    }
  });
}
