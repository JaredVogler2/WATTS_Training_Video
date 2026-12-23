// Dump every bone matrix (bind world → posed world) for the cloth simulation.
//   node poses.mjs <rigDir> <outDir> <level|crew> <fps> [t0 t1]
// Writes <out>/<level>_<actor>.f32 (frames × bones × 12, row-major 3×4) and a small JSON header.
import fs from 'node:fs';
import { getBaseTimeline } from '../../static/js/scenarios/index.js';
import { Stage } from '../../static/js/render/stage.js';

const [rigDir, out, level, fpsArg, a, b] = process.argv.slice(2);
const fps = Number(fpsArg);
const tl = level === 'crew' ? (await import('./crew.js')).default : getBaseTimeline(level);
const rigs = Object.fromEntries(['red', 'orange', 'qa'].map((p) => [p, JSON.parse(fs.readFileSync(`${rigDir}/${p}_rig.json`))]));
const stage = new Stage(tl, rigs);
const t0 = a != null ? Number(a) : -tl.preroll, t1 = b != null ? Number(b) : tl.duration;
const n = Math.max(1, Math.round((t1 - t0) * fps) + 1);
const bufs = Object.fromEntries(stage.actors.map((id) => [id, new Float32Array(n * stage.humans[id].n * 12)]));
const tools = {};
for (let f = 0; f < n; f++) {
  stage.setTime(t0 + f / fps);
  for (const id of stage.actors) {
    const h = stage.humans[id], m = h.matrices, o = bufs[id];
    for (let i = 0; i < h.n; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[(f * h.n + i) * 12 + r * 4 + c] = m[i * 16 + c * 4 + r];
  }
  if (n < 20) for (const [id, node] of Object.entries(stage.tools)) if (node.visible) (tools[id] ??= []).push({ f, kind: node.userData.kind, p: node.position.toArray(), q: node.quaternion.toArray() });
}
fs.mkdirSync(out, { recursive: true });
for (const id of stage.actors) fs.writeFileSync(`${out}/${level}_${id}.f32`, Buffer.from(bufs[id].buffer));
fs.writeFileSync(`${out}/${level}.json`, JSON.stringify({ level, fps, t0, frames: n, bones: stage.humans[stage.actors[0]].n, actors: stage.actors, segs: Object.fromEntries(stage.actors.map((id) => [id, tl.actors[id].segs.map((g) => [g.kind, g.pose || '', g.t0, g.t1])])), tools }));
console.log(level, 'frames', n, 'actors', stage.actors.join(','));
