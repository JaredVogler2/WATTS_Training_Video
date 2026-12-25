import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../static/vendor/three.min.js';
import { SCENARIOS, getTimeline } from '../../static/js/scenarios/index.js';
import { stageFor } from './live-pack.mjs';

/**
 * The clothes are simulated on these bodies, and cloth shows every jolt: a hip that drops two centimetres from one
 * frame to the next makes a shirt flutter as if in the wind. So nobody jolts, at any moment of any study, and no arm
 * goes through the body it hangs from.
 */
const HIPS = 25, ARMS = 70, DEEP = 0.012; // m/s², m/s² and m

for (const { id } of SCENARIOS) {
  test(`${id}: hips and arms move with weight, and arms go round the body`, () => {
    const dt = 1 / 60, tl = getTimeline(id), stage = stageFor(tl), past = {}, most = {}, V = () => new THREE.Vector3();
    const note = (what, v, t) => { if (!(most[what]?.v >= v)) most[what] = { v, t }; };
    for (let f = 0; f <= tl.duration * 60; f++) {
      const t = f * dt;
      stage.setTime(t);
      for (const who of stage.actors) {
        const h = stage.humans[who], at = (n) => h.pos[h.index.get(n)], p = (past[who] ??= []);
        const now = Object.fromEntries(['root', ...['L', 'R'].flatMap((s) => [`lowerarm01.${s}`, `wrist.${s}`])].map((n) => [n, at(n).clone()]));
        if (p.length === 2) {
          for (const n of Object.keys(now)) note(`${who} ${n}`, V().copy(now[n]).addScaledVector(p[1][n], -2).add(p[0][n]).length() / dt / dt, t);
          p.shift();
        }
        p.push(now);
        for (const s of ['L', 'R']) {
          for (const part of [0.3, 0.55, 0.8, 1]) note(`${who} forearm ${s}`, h.depth(V().copy(now[`lowerarm01.${s}`]).lerp(now[`wrist.${s}`], part)), t);
        }
      }
    }
    if (process.env.SHOW) for (const [n, { v, t }] of Object.entries(most)) console.log(id, n.padEnd(24), v.toFixed(3), '@', t.toFixed(2));
    for (const [n, { v, t }] of Object.entries(most)) {
      const [limit, unit] = n.includes('forearm') ? [DEEP, 'm deep in the body'] : [n.endsWith('root') ? HIPS : ARMS, 'm/s²'];
      assert.ok(v < limit, `${id} ${n} at ${t.toFixed(2)} s: ${v.toFixed(3)} ${unit}`);
    }
  });
}
