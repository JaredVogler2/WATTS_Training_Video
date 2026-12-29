import test from 'node:test';
import assert from 'node:assert/strict';
import { getTimeline } from '../../static/js/scenarios/index.js';
import { json, readPack, stageFor } from './live-pack.mjs';

const mats = json('materials.json').mats.map((m) => m.name);
const drawsOf = (pk) => Object.fromEntries(pk.meta.draws.map((d) => [mats[d.m], d]));

for (const id of ['red', 'orange', 'qa']) {
  test(id + ' wears glasses, and nothing that belongs to the job', () => {
    const pk = readPack(id), draws = drawsOf(pk);
    // Tools come and go with the scenario. Clothing that carried its own would show two hammers.
    assert.ok(!Object.keys(draws).some((n) => /drill|wrench|hammer|tool/.test(n)), Object.keys(draws).join());
    const eyes = draws[id + '.eye'], range = (d, axis) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = d.i0; i < d.i0 + d.ni; i++) { const v = pk.meta.lo[axis] + (pk.pos[pk.idx[i] * 4 + axis] / 65535) * (pk.meta.hi[axis] - pk.meta.lo[axis]); lo = Math.min(lo, v); hi = Math.max(hi, v); }
      return [lo, hi];
    };
    for (const part of ['lens', 'frames']) assert.ok(draws[part]?.ni > 0, part);
    const [x0, x1] = range(draws.lens, 0), [y0, y1] = range(draws.lens, 1), z = range(draws.lens, 2)[1];
    const [ex0, ex1] = range(eyes, 0), [ey0, ey1] = range(eyes, 1);
    assert.ok(x0 < ex0 && x1 > ex1 && y0 < (ey0 + ey1) / 2 && y1 > (ey0 + ey1) / 2, 'the lenses cover both eyes');
    assert.ok(z > range(eyes, 2)[1], 'the lenses sit in front of the eyes');
  });

  test(id + ' looks at the work and blinks the same way after any seek', () => {
    const tl = getTimeline('level-1'), stage = stageFor(tl);
    if (!stage.humans[id]) return assert.equal(id, 'orange'); // level 1 is a solo job
    const h = stage.humans[id], lid = h.index.get('orbicularis03.L'), eye = h.index.get('eye.L');
    const at = (t) => { stage.setTime(t); return { eye: h.rot[eye].toArray(), lid: h.rot[lid].toArray() }; };
    const start = at(90);
    let widest = 0;
    for (let i = 1; i <= 8 * 60; i++) { at(90 + i / 60); widest = Math.max(widest, h.rot[lid].angleTo(h.rot[h.index.get('head')])); }
    assert.ok(widest > 0.2, 'the upper lid closes over the eye');
    assert.deepEqual(at(90), start, 'seeking back lands on the same face');
    assert.notDeepEqual(at(20).eye, start.eye, 'the eyes follow the work');
  });
}
