// Thin out a person for the background: every kept vertex is one of the original ones, so the same bones and
// cloth still move it.   node lite.mjs <in> <out>
//   in:  int32 parts, then per part [vertices, triangles, target triangles], float32 xyz, uint32 indices
//   out: per part int32 count, uint32 indices
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { MeshoptSimplifier: S } = await import(createRequire(process.env.MESHOPT || import.meta.url).resolve('meshoptimizer'));
await S.ready;
const b = fs.readFileSync(process.argv[2]), out = [];
let o = 4;
for (let p = 0; p < b.readInt32LE(0); p++) {
  const [nv, nt, want] = [0, 4, 8].map((k) => b.readInt32LE(o + k)); o += 12;
  const v = new Float32Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + nv * 12)); o += nv * 12;
  const t = new Uint32Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + nt * 12)); o += nt * 12;
  const r = S.simplify(t, v, 3, Math.min(want, nt) * 3, 0.05, ['Permissive', 'Prune'])[0];
  out.push(Buffer.from(new Int32Array([r.length / 3]).buffer), Buffer.from(r.buffer, r.byteOffset, r.byteLength));
}
fs.writeFileSync(process.argv[3], Buffer.concat(out));
