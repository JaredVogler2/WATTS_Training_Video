import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getTimeline } from '../../static/js/scenarios/index.js';

// A trainee stops the watch where an element ends, so the film has to show that moment: the mechanic is in the picture,
// and the camera does not cut there. The label track that goes with each film knows both.
const HANDS = ['side', 'sidel', 'over']; // so close to the hands that the head is out of the picture
const CLEAR = 0.4; // seconds without a cut on either side of an element's end

for (const id of ['level-1', 'level-2', 'level-3']) {
  const tl = getTimeline(id);
  const track = JSON.parse(readFileSync(new URL(`../../static/film/${id}.json`, import.meta.url)));
  const { fps, tags, cuts } = track;
  const red = track.actors.indexOf('red') * 2;
  const last = tags.length - 1;
  const inPicture = (f) => {
    const x = tags[f][red], y = tags[f][red + 1]; // thousandths of the picture; the label hangs just over the cap
    return x > 0 && x < 1000 && y > -16 && y < 1000;
  };
  const camera = (f) => cuts.findLast(([first]) => first <= f)[1];

  test(`${id}: no cut where an element ends`, () => {
    for (const e of tl.elements) {
      const near = cuts.slice(1).find(([f]) => Math.abs(f / fps - e.t1) < CLEAR);
      assert.ok(!near, `${e.id} ends at ${e.t1} s and the film cuts at ${near?.[0] / fps} s`);
    }
  });

  test(`${id}: the mechanic is in the picture where an element ends`, () => {
    for (const e of tl.elements) {
      for (let f = Math.round((e.t1 - 0.5) * fps); f <= Math.min(last, Math.round((e.t1 + 0.5) * fps)); f++) {
        assert.ok(inPicture(f), `${e.id} ends at ${e.t1} s, but at ${(f / fps).toFixed(2)} s the mechanic is out of the picture`);
      }
    }
  });

  test(`${id}: every element shows the mechanic at work`, () => {
    for (const e of tl.elements) {
      const from = Math.round(e.t0 * fps), to = Math.round(e.t1 * fps);
      let seen = 0;
      for (let f = from; f < to; f++) if (inPicture(f) || HANDS.includes(camera(f))) seen++;
      assert.ok(seen / (to - from) > 0.95, `${e.id}: the mechanic is in the picture ${Math.round((100 * seen) / (to - from))} % of the time`);
    }
  });
}
