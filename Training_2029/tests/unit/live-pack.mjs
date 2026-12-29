import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Stage } from '../../static/js/render/stage.js';

// Read the files the browser loads, straight from disk.
const LIVE = new URL('../../static/assets/live/', import.meta.url);
const TYPES = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, i2: Int16Array, u4: Uint32Array, i4: Int32Array, f4: Float32Array };

export const json = (name) => JSON.parse(fs.readFileSync(new URL(name, LIVE)));

/** Same layout as pack() in static/js/render/assets.js. */
export function readPack(name) {
  const raw = gunzipSync(fs.readFileSync(new URL(`${name}.pack`, LIVE)));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const n = new DataView(buf).getUint32(0, true);
  const { meta, ...arrays } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const out = { meta };
  for (const [k, [type, shape, at]] of Object.entries(arrays)) out[k] = new TYPES[type](buf, 4 + n + at, shape.reduce((a, b) => a * b, 1));
  return out;
}

/** Everyone's skeleton and every tool, as the live view and the film pose them. */
export const stageFor = (tl) => new Stage(tl, json('rigs.json'));
