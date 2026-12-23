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
for (let f = 0; f < n; f++) {
  const t = -tl.preroll + f / fps;
  stage.setTime(t);
  buf.set(work.update(t), f * S * ROW);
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
