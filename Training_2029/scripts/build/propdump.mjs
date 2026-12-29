// Dump every prop's place and state per frame for the film renderer.
//   node propdump.mjs <rigDir> <outDir> <level> <fps>
// Writes <out>/<level>_props.f32 (frames × slots × 16) and <level>_props.json (slots, screen states).
import fs from 'node:fs';
import { getBaseTimeline } from '../../static/js/scenarios/index.js';
import { Stage } from '../../static/js/render/stage.js';
import { WorkState, ROW } from '../../static/js/render/workstate.js';

const [rigDir, out, level, fpsArg] = process.argv.slice(2);
const fps = Number(fpsArg);
const tl = getBaseTimeline(level);
const rigs = Object.fromEntries(['red', 'orange', 'qa'].map((p) => [p, JSON.parse(fs.readFileSync(`${rigDir}/${p}_rig.json`))]));
const stage = new Stage(tl, rigs), work = new WorkState(tl, stage);
const n = Math.round((tl.duration + tl.preroll) * fps) + 1, S = work.slots.length;
const buf = new Float32Array(n * S * ROW), states = { kiosk: [], qa: [] }, keys = { kiosk: new Map(), qa: new Map() };
const head = new Float32Array(n * stage.actors.length * 3);
// What he packs from the belt slides out from behind the hip into the hand, instead of being there from one picture to the next.
const DRAW = 0.3, HIDE = 0.2, draws = Object.entries(tl.props).flatMap(([id, { keys }]) => keys.flatMap((k, i) => (k.mode === 'hand' && keys[i - 1]?.mode === 'pouch' && keys[i + 1]?.mode === 'in' ? [{ id, ...k }] : [])));
const draw = (t) => {
  for (const { id, t: t0, actor, hand } of draws) {
    const u = 1 - (t0 - t) / DRAW;
    if (u < 0 || u >= 1) continue;
    const { pos, quat } = stage.humans[actor].hands[hand], { yaw } = stage.samples[actor], far = HIDE * (1 - u * u * (3 - 2 * u)) * (hand === 'R' ? 1 : -1), at = pos.clone();
    at.x += Math.cos(yaw) * far; at.z -= Math.sin(yaw) * far;
    for (const slot of [work.tool[id].base, work.tool[id].spin]) if (slot != null) work.put(slot, at, quat);
  }
};
for (let f = 0; f < n; f++) {
  const t = -tl.preroll + f / fps;
  stage.setTime(t);
  const rows = work.update(t);
  draw(t);
  buf.set(rows, f * S * ROW);
  const scr = work.screens(t);
  for (const k of ['kiosk', 'qa']) {
    const id = JSON.stringify(scr[k]);
    if (!keys[k].has(id)) { keys[k].set(id, states[k].length); states[k].push(scr[k]); }
    const slot = k === 'kiosk' ? work.kiosk : work.desk;
    buf[(f * S + slot) * ROW] = 1; buf[(f * S + slot) * ROW + 13] = keys[k].get(id);
  }
  stage.actors.forEach((id, i) => stage.humans[id].headPos.toArray(head, (f * stage.actors.length + i) * 3));
}
const a = tl.actors[tl.primary];
fs.writeFileSync(`${out}/${level}_props.f32`, Buffer.from(buf.buffer));
fs.writeFileSync(`${out}/${level}_head.f32`, Buffer.from(head.buffer));
fs.writeFileSync(`${out}/${level}_props.json`, JSON.stringify({ level, fps, frames: n, t0: -tl.preroll, duration: tl.duration, workpiece: tl.workpiece, slots: work.slots, states, info: { soi: tl.soi, title: tl.subtitle, mechanic: a.name, bemsid: a.bemsid }, actors: stage.actors }));
console.log(level, 'frames', n, 'slots', S, 'screens', states.kiosk.length, states.qa.length);
