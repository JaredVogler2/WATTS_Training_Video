import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../static/vendor/three.min.js';
import { SCENARIOS, getTimeline } from '../../static/js/scenarios/index.js';
import { FUSELAGE, HANDRAIL, LEDGES } from '../../static/js/core/layout.js';
import { ROOM } from '../../static/js/render/toolmeta.js';
import { stageFor } from './live-pack.mjs';

/**
 * The clothes are simulated on these bodies, and cloth shows every jolt: a hip that drops two centimetres from one
 * frame to the next makes a shirt flutter as if in the wind. So nobody jolts, at any moment of any study, and no arm
 * goes through the body it hangs from or through the skin of the aircraft. What is carried passes over the edge of the
 * bench and of the shelf under the tote, and a hand on the stair rail is closed round it.
 */
const LIMITS = { jolt: [70, 'm/s²'], hips: [25, 'm/s²'], forearm: [0.012, 'm deep in the body'], skin: [0, 'm inside the aircraft'], edge: [0.012, 'm into the edge of a table or shelf'], rail: [0.066, 'm from the middle of the rail'] };

/** How far the balls that fill a thing reach into the edge of the bench or of the shelf under the tote. */
function inEdge({ userData: { kind }, position, quaternion }) {
  const at = new THREE.Vector3();
  let deep = 0;
  for (const { y, lip, edge, axis, out, from, to } of LEDGES) if (lip !== undefined) for (const [bx, by, bz, r] of ROOM[kind] || []) {
    at.set(bx, by, bz).applyQuaternion(quaternion).add(position);
    const along = at[axis === 'x' ? 'z' : 'x'], past = (edge - at[axis]) * out;
    // The raised strip is at the edge only; behind it things lie on the top.
    if (along > from && along < to) deep = Math.max(deep, Math.min(past + r, y + (past - r > 0.03 ? 0 : lip) + r - at.y));
  }
  return deep;
}

for (const { id } of SCENARIOS) {
  test(`${id}: hips and arms move with weight, and arms go round the body`, () => {
    const dt = 1 / 60, tl = getTimeline(id), stage = stageFor(tl), past = {}, most = {}, V = () => new THREE.Vector3();
    const note = (kind, what, v, t) => { const n = `${kind} ${what}`; if (!(most[n]?.v >= v)) most[n] = { kind, v, t }; };
    for (let f = 0; f <= tl.duration * 60; f++) {
      const t = f * dt;
      const poses = stage.setTime(t);
      for (const name of stage.order) {
        if (stage.props[name]?.mode === 'hand') note('edge', name, inEdge(stage.tools[name]), t);
      }
      for (const who of stage.actors) {
        const h = stage.humans[who], at = (n) => h.pos[h.index.get(n)], p = (past[who] ??= []);
        const now = Object.fromEntries(['root', ...['L', 'R'].flatMap((s) => [`lowerarm01.${s}`, `wrist.${s}`])].map((n) => [n, at(n).clone()]));
        if (p.length === 2) {
          for (const n of Object.keys(now)) note(n === 'root' ? 'hips' : 'jolt', `${who} ${n}`, V().copy(now[n]).addScaledVector(p[1][n], -2).add(p[0][n]).length() / dt / dt, t);
          p.shift();
        }
        p.push(now);
        for (const s of ['L', 'R']) {
          const along = (part) => V().copy(now[`lowerarm01.${s}`]).lerp(now[`wrist.${s}`], part);
          for (const part of [0.3, 0.55, 0.8, 1]) note('forearm', `${who} ${s}`, h.depth(along(part)), t);
          for (const part of [0, 0.5, 1]) { const { x, y, z } = along(part); if (x > FUSELAGE.xNose + 4) note('skin', `${who} ${s}`, FUSELAGE.r - Math.hypot(y - FUSELAGE.yc, z), t); }
          if (poses[who].rail?.[s] > 0.99) {
            // The middle of the palm, on the way from the wrist to the middle knuckle.
            const palm = at(`finger3-1.${s}`).clone().sub(at(`wrist.${s}`)).setLength(h.arms.find((arm) => arm.side === s).palmLen * 0.84).add(at(`wrist.${s}`));
            const { x, y, z } = palm, rail = HANDRAIL.y0 + HANDRAIL.slope * (x - HANDRAIL.x0), side = Math.min(Math.abs(z - HANDRAIL.z0), Math.abs(z - HANDRAIL.z1));
            note('rail', `${who} ${s}`, Math.hypot(side, (y - rail) / Math.hypot(1, HANDRAIL.slope)), t);
          }
        }
      }
    }
    if (process.env.SHOW) for (const [n, { v, t }] of Object.entries(most)) console.log(id, n.padEnd(24), v.toFixed(3), '@', t.toFixed(2));
    for (const [n, { kind, v, t }] of Object.entries(most)) {
      const [limit, unit] = LIMITS[kind];
      assert.ok(v < limit, `${id} ${n} at ${t.toFixed(2)} s: ${v.toFixed(3)} ${unit}`);
    }
  });
}
