/**
 * The people of the live view. Each one is about 60 000 points whose clothing was draped by a cloth
 * simulation. The graphics card does the work in small steps, each writing one 256 × 256 texture
 * with a texel per point: cloth shape → posed position → surface direction → light that reaches it.
 */
import * as THREE from '../../vendor/three.min.js';
import { COMMON, ENV } from './glsl.js';
import { pass, Pass } from './assets.js';

const N = 256;

const K = 48;

function data(array, w, h, format, type, internal) {
  const t = new THREE.DataTexture(array, w, h, format, type);
  if (internal) t.internalFormat = internal;
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
const pad = (src, n, T = src.constructor) => { const a = new T(n); a.set(src.subarray(0, Math.min(n, src.length))); return a; };
/** xyz lists to RGBA texels, `layers` deep. */
function widen(src, count, layers, texels, T) {
  const out = new T(texels * layers * 4);
  for (let l = 0; l < layers; l++) for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) out[(l * texels + i) * 4 + c] = src[(l * count + i) * 3 + c];
  return out;
}
function deep(array, w, h, d, type, internal) {
  const t = new THREE.DataArrayTexture(array, w, h, d);
  t.format = THREE.RGBAIntegerFormat; t.type = type; t.internalFormat = internal; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

/** Directions light arrives from: mostly from the lamps above, some from the floor. */
export function lightDirections(n) {
  const up = Math.round(n * 0.72), out = [];
  for (let i = 0; i < n; i++) {
    const over = i < up, m = over ? up : n - up, j = over ? i : i - up;
    const y = over ? 0.02 + (0.98 * (j + 0.5)) / m : -(0.05 + (0.95 * (j + 0.5)) / m), a = j * 2.39996 + (over ? 0.4 : 1.1), r = Math.sqrt(1 - y * y);
    out.push({ d: new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)), w: (2 * Math.PI) / m });
  }
  return out;
}

const CLOTH = /* glsl */`
uniform sampler2D tMean; uniform highp isampler2DArray tA, tB; uniform vec4 w[36]; uniform ivec2 split; out vec4 o;
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy); int i = id.y * ${N} + id.x, g = i < split.x ? 0 : i < split.y ? 12 : 24; vec3 s = vec3(0);
  for (int k = 0; k < 14; k++) s += vec3(texelFetch(tA, ivec3(id, k), 0).xyz) * w[g + (k >> 2)][k & 3] / 32767.;
  for (int k = 0; k < 34; k++) { int j = k + 14; s += vec3(texelFetch(tB, ivec3(id, k), 0).xyz) * w[g + (j >> 2)][j & 3] / 127.; }
  o = vec4(texelFetch(tMean, id, 0).xyz + s, 1.);
}`;

const POSE = /* glsl */`
uniform sampler2D tRest, tRestN, tCloth, tBones; uniform usampler2D tBind, tTrim; layout(location = 0) out vec4 o; layout(location = 1) out vec4 oN;
mat4 bone(uint b) { return mat4(texelFetch(tBones, ivec2(0, b), 0), texelFetch(tBones, ivec2(1, b), 0), texelFetch(tBones, ivec2(2, b), 0), texelFetch(tBones, ivec2(3, b), 0)); }
vec3 cloth(uint i) { return texelFetch(tCloth, ivec2(i & 255u, i >> 8), 0).xyz; }
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy); vec4 r = texelFetch(tRest, id, 0); vec3 p = r.xyz, n = texelFetch(tRestN, id, 0).xyz; uvec4 b = texelFetch(tBind, id, 0); uint f = b.w >> 30, q = b.w & 0x3fffffffu;
  if (f == 1u) p += cloth(q);
  if (f == 2u) { vec3 s = vec3(0); for (int k = 0; k < 3; k++) { uvec4 t = texelFetch(tTrim, ivec2(int(q % 256u) * 3 + k, q / 256u), 0); for (int j = 0; j < 4; j++) s += cloth(t[j] >> 16) * (float(t[j] & 0xffffu) / 65535.); } p += s; }
  mat4 m = mat4(0); for (int k = 0; k < 4; k++) { float w = float((b.y >> (8 * k)) & 255u); if (w > 0.) m += bone((b.x >> (8 * k)) & 255u) * (w / 255.); } for (int k = 0; k < 2; k++) { float w = float((b.z >> (16 + 8 * k)) & 255u); if (w > 0.) m += bone((b.z >> (8 * k)) & 255u) * (w / 255.); }
  o = vec4((m * vec4(p, 1.)).xyz, 1.); oN = vec4(normalize(mat3(m) * n), 0.);
}`;

const NORMAL = /* glsl */`
uniform sampler2D tPos, tSkinN; uniform usampler2D tBind, tRing; out vec4 o;
vec3 at(uint i) { return texelFetch(tPos, ivec2(i & 255u, i >> 8), 0).xyz; }
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy); vec3 n = texelFetch(tSkinN, id, 0).xyz; uint f = texelFetch(tBind, id, 0).w >> 30;
  if (f == 1u) { uvec4 a = texelFetch(tRing, ivec2(id.x * 2, id.y), 0), b = texelFetch(tRing, ivec2(id.x * 2 + 1, id.y), 0); vec3 c = texelFetch(tPos, id, 0).xyz, s = vec3(0), p = at(a[0]) - c; for (int k = 1; k < 8; k++) { vec3 q = at(k < 4 ? a[k] : b[k - 4]) - c; s += cross(p, q); p = q; } float l = length(s); if (l > 1e-12) n = s / l; }
  o = vec4(n, 0.);
}`;

const LIGHT = COMMON + /* glsl */`
precision highp sampler2DShadow;
uniform sampler2D tPos, tNrm; uniform vec3 sh[27]; uniform vec3 levels; out vec4 o;
#if DIRS > 0
uniform sampler2DShadow tShade; uniform mat4 view[DIRS]; uniform vec4 dir[DIRS]; uniform float tiles, texel;
#endif
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy); vec4 p = texelFetch(tPos, id, 0); vec3 n = texelFetch(tNrm, id, 0).xyz; if (p.w < .5) { o = vec4(0); return; }
  float h = clamp(p.y, levels.x, levels.z), k = h < levels.y ? (h - levels.x) / (levels.y - levels.x) : 1. + (h - levels.y) / (levels.z - levels.y); int a = k < 1. ? 0 : 9; float m = k < 1. ? k : k - 1.; vec3 c[9]; for (int i = 0; i < 9; i++) c[i] = mix(sh[a + i], sh[a + 9 + i], m);
  vec3 e = shIrr(c, n); float v = 1.;
#if DIRS > 0
  vec3 s0 = vec3(0); float s1 = 0.; float yn = 0.;
  for (int i = 0; i < DIRS; i++) {
    vec3 d = dir[i].xyz; float nl = dot(n, d) + .08; if (nl <= 0.) continue;
    float L = max(.01, .282095 * c[0].y + .488603 * (c[1].y * d.y + c[2].y * d.z + c[3].y * d.x) + 1.092548 * (c[4].y * d.x * d.y + c[5].y * d.y * d.z + c[7].y * d.x * d.z) + .315392 * c[6].y * (3. * d.z * d.z - 1.) + .546274 * c[8].y * (d.x * d.x - d.y * d.y)) * nl * dir[i].w;
    vec4 q = view[i] * vec4(p.xyz + n * .009 + d * .006, 1.); float t = 0.; for (int j = 0; j < 4; j++) t += texture(tShade, vec3(q.xy + (vec2(j & 1, j >> 1) * 2. - 1.) * texel * 1.1, q.z)); s1 += L * t * .25; yn += L;
  }
  v = yn > 0. ? s1 / yn : 1.; v = v + (1. - v) * .10;
#endif
  o = vec4(e * v, v);
}`;

const SOFT = /* glsl */`
uniform sampler2D tLit, tRest; uniform usampler2D tRing; out vec4 o;
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(tLit, id, 0), s = vec4(0); uvec4 a = texelFetch(tRing, ivec2(id.x * 2, id.y), 0), b = texelFetch(tRing, ivec2(id.x * 2 + 1, id.y), 0); for (int k = 0; k < 8; k++) { uint i = k < 4 ? a[k] : b[k - 4]; s += texelFetch(tLit, ivec2(i & 255u, i >> 8), 0); }
  s /= 8.; float skin = texelFetch(tRest, id, 0).w; o = mix(c, s, skin > .5 ? vec4(.85, .6, .5, .6) : vec4(.55));
}`;

const SHADE_VS = COMMON + /* glsl */`
uniform sampler2D tPos; uniform mat4 view[DIRS]; in vec3 position; void main() { vec4 p = texelFetch(tPos, ivec2(gl_VertexID & 255, gl_VertexID >> 8), 0); vec4 q = view[gl_InstanceID] * vec4(p.xyz, 1.); gl_Position = vec4(q.xyz * 2. - 1., 1.); }`;

const HAIR_VS = COMMON + /* glsl */`
uniform mat4 viewMatrix, projectionMatrix, head; uniform vec3 cameraPosition, hlo, hspan; uniform highp usampler2D tHP; uniform sampler2D tHN; uniform highp usampler2D tHS; uniform sampler2D tLit, tPos, tRest; uniform float radMax, pixel, thick; uniform ivec2 grid; uniform int first; in vec3 position;
out vec3 vP, vN, vT, vE; out vec4 vH;
vec3 foot, slip;
vec3 rest(int s, int j) { int i = s * grid.y + j; return hlo + vec3(texelFetch(tHP, ivec2(i & 511, i >> 9), 0).xyz) / 65535. * hspan; }
vec3 pt(int s, int j) { vec3 p = rest(s, j); return (head * vec4(p, 1.)).xyz + slip * exp(-14. * distance(p, foot)); }
void main() {
  int j = gl_VertexID >> 1, s = first + gl_InstanceID * grid.x, i = s * grid.y + j; float side = float(gl_VertexID & 1) * 2. - 1.;
  // The skull carries the hair, but a strand on the neck stays where the skin takes its root.
  uvec4 h = texelFetch(tHS, ivec2(s & 255, s >> 8), 0); ivec2 at = ivec2(int(h.x) & 255, int(h.x) >> 8); slip = h.w > 0u ? (texelFetch(tPos, at, 0).xyz - (head * vec4(texelFetch(tRest, at, 0).xyz, 1.)).xyz) * (float(h.w) / 65535.) : vec3(0); foot = rest(s, 0); vec3 p = pt(s, j), a = pt(s, max(0, j - 1)), b = pt(s, min(grid.y - 1, j + 1)); vec3 T = normalize(b - a + 1e-7), v = normalize(cameraPosition - p), w = normalize(cross(T, v) + 1e-7);
  float r = float(h.y) / 65535. * radMax * thick * (1. - .55 * float(j) / float(grid.y - 1)), px = pixel * distance(cameraPosition, p), R = max(r, px); vec4 q = texelFetch(tHN, ivec2(i & 511, i >> 9), 0); vec3 n = normalize(mat3(head) * (q.xyz * 2. - 1.0039));
  vP = p; vT = T; vN = normalize(n + w * side * .35); vE = texelFetch(tLit, at, 0).rgb; vH = vec4(pow(min(1., r / px), .75), float(h.z) / 65535. * 2., q.w, float(s)); gl_Position = projectionMatrix * viewMatrix * vec4(p + w * (side * R), 1.);
}`;
const HAIR_FS = COMMON + ENV + /* glsl */`
in vec3 vP, vN, vT, vE; in vec4 vH; out vec4 o; uniform vec3 cameraPosition, col; uniform float haze; uniform vec3 bodySH[9];
void main() {
  vec3 v = normalize(cameraPosition - vP), T = normalize(vT), n = normalize(vN); float nv0 = dot(n, v); if (nv0 < .05) n = normalize(n + v * (.05 - nv0)); vec3 base = col * (vH.y * (.12 + .95 * vH.z));
  // Strands shade each other: hair in full light stays darker than the skin beside it.
  vec3 E = vE * (1.6 / (1. + 1.2 * lum(vE) / max(.001, lum(shIrr(bodySH, n) + shIrr(bodySH, -n)))));
  // Two highlights along the strand, one from its surface and a wider coloured one from inside it.
  vec3 L1 = vec3(bodySH[3].y, bodySH[1].y, bodySH[2].y) + vec3(0, .35, 0); vec3 l = normalize(L1); vec3 L = (base + .005 * vH.z) * E * (1.2 / PI);
  for (int i = 0; i < 3; i++) { vec3 d = normalize(l + (i == 0 ? vec3(0) : i == 1 ? vec3(.7, .1, .5) : vec3(-.6, .15, .6))); vec3 h = normalize(d + v); float th = dot(T, h), a = th + .10, b = th - .14, k = clamp(dot(n, d) * .7 + .45, 0., 1.), s1 = pow(max(0., 1. - a * a), 40.), s2 = pow(max(0., 1. - b * b), 12.); L += E * k * (i == 0 ? 1. : .5) * (base * s2 * .29 + s1 * .009); }
  float f = exp(-haze * length(cameraPosition - vP)); L = L * f + vec3(.40, .43, .455) * (1. - f); o = vec4(L, .4);
#ifdef SQUASH
  o.rgb /= 1. + lum(o.rgb) * .25;
#endif
#ifdef FINE
  o = vec4(o.rgb * vH.x, vH.x);   // finer than a pixel: as faint as its share of it
#endif
}`;

/** Capsules that stand in for a body where it shades the deck, the floor and the aircraft. */
const LIMBS = [
  ['foot', 'foot', 0.05], ['lowerleg01', 'lowerleg02', 0.06], ['upperleg01', 'upperleg02', 0.086], ['upperarm01', 'upperarm02', 0.054], ['lowerarm01', 'lowerarm02', 0.044],
].flatMap(([a, b, r]) => ['L', 'R'].map((s) => [`${a}.${s}`, `${b}.${s}`, r]));

export class CrewMember {
  constructor(renderer, who, pk, level, { dirs, hair, kinds }) {
    this.r = renderer; this.who = who; this.meta = pk.meta; const m = pk.meta, nv = m.nv, texels = N * N;
    this.pass = new Pass();
    // Points.
    const rest = new Float32Array(texels * 4), nrm = new Float32Array(texels * 4), span = m.hi.map((h, i) => h - m.lo[i]);
    for (let i = 0; i < nv; i++) for (let c = 0; c < 3; c++) { rest[i * 4 + c] = m.lo[c] + (pk.pos[i * 4 + c] / 65535) * span[c]; nrm[i * 4 + c] = pk.nrm[i * 4 + c] / 32767; }
    for (const d of m.draws) if (kinds[d.m] === 1) for (let i = d.i0; i < d.i0 + d.ni; i++) rest[pk.idx[i] * 4 + 3] = 1;
    const F = THREE.RGBAFormat, U = THREE.RGBAIntegerFormat, cloth = m.cloth, ch = Math.max(1, Math.ceil(cloth / N)), ct = ch * N, th = Math.max(1, Math.ceil(m.trims / N));
    this.tex = {
      rest: data(rest, N, N, F, THREE.FloatType), restN: data(nrm, N, N, F, THREE.FloatType), bind: data(pad(pk.bind, texels * 4), N, N, U, THREE.UnsignedIntType, 'RGBA32UI'), ring: data(pad(pk.ring, texels * 8), N * 2, N, U, THREE.UnsignedShortType, 'RGBA16UI'),
      trim: data(pad(pk.trim, th * N * 12), N * 3, th, U, THREE.UnsignedIntType, 'RGBA32UI'), mean: data(widen(pk.mean, cloth, 1, ct, Float32Array), N, ch, F, THREE.FloatType),
      a: deep(widen(pk.c16, cloth, 14, ct, Int16Array), N, ch, 14, THREE.ShortType, 'RGBA16I'), b: deep(widen(pk.c8, cloth, 34, ct, Int8Array), N, ch, 34, THREE.ByteType, 'RGBA8I'),
      bones: data(new Float32Array(m.bones * 16), 4, m.bones, F, THREE.FloatType),
    };
    const rt = (w, h, type, count = 1) => new THREE.WebGLRenderTarget(w, h, { type, count, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, colorSpace: THREE.NoColorSpace });
    this.rt = { cloth: rt(N, ch, THREE.FloatType), pose: rt(N, N, THREE.FloatType, 2), nrm: rt(N, N, THREE.HalfFloatType), lit: rt(N, N, THREE.HalfFloatType), soft: rt(N, N, THREE.HalfFloatType) };
    this.weights = this.unpack(level, m);
    this.w = Array.from({ length: 36 }, () => new THREE.Vector4());
    const T = this.tex, R = this.rt, v = (value) => ({ value });
    this.sh = Array.from({ length: 27 }, () => new THREE.Vector3()); this.mid = Array.from({ length: 9 }, () => new THREE.Vector3()); this.levels = new THREE.Vector3(0.2, 1, 1.8);
    this.dirs = dirs ? lightDirections(dirs) : []; this.views = this.dirs.map(() => new THREE.Matrix4());
    const [g0, g1] = m.garments; const split = [g0 ? g0.count : 0, g0 && g1 ? g0.count + g1.count : 1e9];
    this.m = {
      cloth: pass(CLOTH, { tMean: v(T.mean), tA: v(T.a), tB: v(T.b), w: v(this.w), split: v(new THREE.Vector2(...split)) }),
      pose: pass(POSE, { tRest: v(T.rest), tRestN: v(T.restN), tCloth: v(R.cloth.texture), tBones: v(T.bones), tBind: v(T.bind), tTrim: v(T.trim) }),
      nrm: pass(NORMAL, { tPos: v(R.pose.textures[0]), tSkinN: v(R.pose.textures[1]), tBind: v(T.bind), tRing: v(T.ring) }),
      lit: pass(LIGHT, { tPos: v(R.pose.textures[0]), tNrm: v(R.nrm.texture), sh: v(this.sh), levels: v(this.levels), tShade: v(null), view: v(this.views), dir: v(this.dirs.map((d) => new THREE.Vector4(d.d.x, d.d.y, d.d.z, d.w))), texel: v(0), tiles: v(4) }, { defines: { DIRS: this.dirs.length } }),
      soft: pass(SOFT, { tLit: v(R.lit.texture), tRest: v(T.rest), tRing: v(T.ring) }),
    };
    if (this.dirs.length) this.buildShade(pk);
    this.geometry(pk, span);
    this.root = new THREE.Group();
    if (hair) this.buildHair(pk, hair);
  }

  /** The level's cloth motion: 48 numbers per garment, twelve times a second. */
  unpack(level, m) {
    return m.garments.map((g) => {
      const src = level[`${this.who}_${g.name}`]; if (!src) return null;
      const n = src.length / K, a = new Int16Array(src.length);
      for (let k = 0; k < K; k++) { let s = 0; for (let i = 0; i < n; i++) { s = (s + src[k * n + i]) << 16 >> 16; a[i * K + k] = s; } }
      return { a, n, scale: level.meta.scale[`${this.who}_${g.name}`], amp: m.scale };
    });
  }

  buildShade(pk) {
    const n = this.dirs.length, tiles = Math.ceil(Math.sqrt(n)), px = 176, size = tiles * px;
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType); depth.compareFunction = THREE.LessEqualCompare; depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.shade = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(pk.sidx), 1)); g.instanceCount = n;
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SHADE_VS, fragmentShader: 'precision mediump float; out vec4 o; void main() { o = vec4(0.); }', uniforms: { tPos: { value: this.rt.pose.textures[0] }, view: { value: this.views } }, defines: { DIRS: n }, side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false;
    this.shadeScene = new THREE.Scene(); this.shadeScene.add(mesh); this.shadeCam = new THREE.Camera(); this.tiles = tiles; this.shadeGeo = g; this.shadeMat = mat;
    this.m.lit.uniforms.tShade.value = depth; this.m.lit.uniforms.texel.value = 1 / size; this.m.lit.uniforms.tiles.value = tiles;
  }

  geometry(pk, span) {
    const g = new THREE.BufferGeometry(), A = (a, n, norm) => new THREE.BufferAttribute(a, n, norm);
    g.setAttribute('position', A(new Uint16Array(pk.pos), 4, true)); g.setAttribute('normal', A(new Int16Array(pk.nrm), 4, true)); g.setAttribute('uv', A(new Int16Array(pk.uv), 2, true)); g.setAttribute('color', A(new Uint8Array(pk.col), 4, true)); g.setIndex(A(new Uint16Array(pk.idx), 1));
    this.meta.draws.forEach((d, i) => g.addGroup(d.i0, d.ni, i));
    this.geo = g; this.uniforms = { tPos: { value: this.rt.pose.textures[0] }, tNrm: { value: this.rt.nrm.texture }, tLit: { value: this.rt.soft.texture }, lo: { value: new THREE.Vector3(...this.meta.lo) }, span: { value: new THREE.Vector3(...span) }, uvs: { value: this.meta.uvs }, bodySH: { value: this.mid } };
  }

  buildHair(pk, { step, env, haze, squash }) {
    const h = this.meta.hair, U = THREE.RGBAIntegerFormat, total = h.n * h.k, rows = Math.ceil(total / 512), hr = Math.ceil(h.n / N);
    const wide = (src, n, c, size, T) => { const o = new T(size * 4); for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) o[i * 4 + j] = src[i * c + j]; return o; };
    this.tex.hp = data(wide(pk.hp, total, 3, rows * 512, Uint16Array), 512, rows, U, THREE.UnsignedShortType, 'RGBA16UI');
    this.tex.hn = data(pad(pk.hn, rows * 512 * 4), 512, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.hs = data(wide(pk.hs, h.n, pk.hs.length / h.n, hr * N, Uint16Array), N, hr, U, THREE.UnsignedShortType, 'RGBA16UI');
    const idx = []; for (let j = 0; j < h.k - 1; j++) idx.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
    this.hairU = { head: { value: new THREE.Matrix4() }, hlo: { value: new THREE.Vector3(...h.lo) }, hspan: { value: new THREE.Vector3(...h.hi.map((x, i) => x - h.lo[i])) }, tHP: { value: this.tex.hp }, tHN: { value: this.tex.hn }, tHS: { value: this.tex.hs }, tLit: { value: this.rt.soft.texture }, tPos: { value: this.rt.pose.textures[0] }, tRest: { value: this.tex.rest }, radMax: { value: h.rad }, pixel: { value: 0.0005 }, thick: { value: step ** 0.6 }, grid: { value: new THREE.Vector2(step, h.k) }, col: { value: new THREE.Vector3(...h.col) }, bodySH: { value: this.mid }, haze, ...env };
    // The mass of the hair hides what is behind it. Loose strands and brows come after it and let it shine through.
    const fine = h.fine || 0, glass = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    this.hair = [[0, h.n - fine], [h.n - fine, fine]].filter(([, n]) => n).map(([first, n]) => {
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(h.k * 6), 3)); g.setIndex(idx); g.instanceCount = Math.floor(n / step);
      const mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: HAIR_VS, fragmentShader: HAIR_FS, uniforms: { ...this.hairU, first: { value: first } }, side: THREE.DoubleSide, defines: { ...(squash && { SQUASH: 1 }), ...(first && { FINE: 1 }) }, ...(first ? glass : {}) }));
      mesh.frustumCulled = false; this.root.add(mesh); return mesh;
    });
  }

  /** Cloth shape at time t: a smooth curve through the four nearest stored moments. */
  shape(t, level) {
    const { fps, t0 } = level.meta;
    this.weights.forEach((g, j) => {
      if (!g) return;
      const x = Math.min(g.n - 1.001, Math.max(0, (t - t0) * fps)), i = Math.floor(x), f = x - i, f2 = f * f, f3 = f2 * f;
      const c = [-0.5 * f3 + f2 - 0.5 * f, 1.5 * f3 - 2.5 * f2 + 1, -1.5 * f3 + 2 * f2 + 0.5 * f, 0.5 * f3 - 0.5 * f2], at = [Math.max(0, i - 1), i, Math.min(g.n - 1, i + 1), Math.min(g.n - 1, i + 2)];
      for (let k = 0; k < K; k++) { let s = 0; for (let q = 0; q < 4; q++) s += c[q] * g.a[at[q] * K + k]; this.w[j * 12 + (k >> 2)].setComponent(k & 3, (s / 32767) * g.scale[k] * g.amp[j][k]); }
    });
  }

  /** Move to the pose in `human` and light every point. field: LightField. */
  update(human, t, level, field) {
    const { r, rt, m } = this, bones = this.tex.bones; this.human = human;
    this.shape(t, level);
    bones.image.data.set(human.matrices.subarray(0, this.meta.bones * 16)); bones.needsUpdate = true;
    this.pass.draw(r, m.cloth, rt.cloth); this.pass.draw(r, m.pose, rt.pose); this.pass.draw(r, m.nrm, rt.nrm);
    // Light at three heights beside the body.
    const J = this.joints(human), c = J.hips, y0 = c.y - 0.75, ys = [y0, c.y + 0.05, c.y + 0.75]; this.levels.set(...ys);
    ys.forEach((y, k) => { const s = field.at(c.x, y, c.z + (k === 2 ? 0 : 0)); for (let i = 0; i < 9; i++) this.sh[k * 9 + i].set(s[i * 3], s[i * 3 + 1], s[i * 3 + 2]); });
    for (let i = 0; i < 9; i++) this.mid[i].copy(this.sh[9 + i]).lerp(this.sh[18 + i], 0.5);
    if (this.shade) this.shadows(J);
    this.pass.draw(r, m.lit, rt.lit); this.pass.draw(r, m.soft, rt.soft);
    if (this.hair) this.hairU.head.value.fromArray(human.matrices, this.meta.head * 16);
  }

  joints(human) {
    const hips = human.carry('spine05', human.pivot[human.index.get('spine05')].clone());
    return { hips, head: human.headPos };
  }

  shadows(J) {
    const c = J.hips.clone().lerp(J.head, 0.32), R = this.reach || 1.18, k = this.tiles, x = new THREE.Vector3(), y = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), alt = new THREE.Vector3(1, 0, 0);
    c.y = Math.max(c.y - 0.12, 0);
    this.dirs.forEach(({ d }, i) => {
      x.crossVectors(Math.abs(d.y) > 0.95 ? alt : up, d).normalize(); y.crossVectors(d, x);
      // World to this direction's tile in the atlas; nearest the light is depth 0.
      const s = 1 / (2 * R * k), ox = ((i % k) + 0.5) / k, oy = (Math.floor(i / k) + 0.5) / k, z = 1 / (2 * R);
      this.views[i].set(x.x * s, x.y * s, x.z * s, ox - x.dot(c) * s, y.x * s, y.y * s, y.z * s, oy - y.dot(c) * s, -d.x * z, -d.y * z, -d.z * z, 0.5 + d.dot(c) * z, 0, 0, 0, 1);
    });
    this.r.setRenderTarget(this.shade); this.r.clear(true, true, false); this.r.render(this.shadeScene, this.shadeCam);
  }

  /** Capsules (ax ay az r, bx by bz length) for shading what is near this person. */
  capsules(out) {
    const h = this.human, at = (b, end) => h.carry(b, (end ? h.tail : h.pivot)[h.index.get(b)].clone());
    const add = (a, b, r) => out.push([a.x, a.y, a.z, r, b.x, b.y, b.z, a.distanceTo(b) + 2 * r]);
    for (const [a, b, r] of LIMBS) add(at(a, 0), at(b, 1), r);
    const hip = at('spine05', 0), neck = at('head', 0), side = new THREE.Vector3().subVectors(at('upperleg01.L', 0), at('upperleg01.R', 0)).normalize().multiplyScalar(0.07);
    const chest = neck.clone().lerp(hip, 0.3), low = hip.clone();
    for (const s of [-1, 1]) add(low.clone().addScaledVector(side, s), chest.clone().addScaledVector(side, s), 0.125);
    add(h.headPos, h.headPos.clone().add(new THREE.Vector3(0, 0.05, 0)), 0.1);
    return out;
  }

  dispose() {
    for (const t of Object.values(this.tex)) t.dispose(); for (const t of Object.values(this.rt)) t.dispose(); for (const x of Object.values(this.m)) x.dispose();
    this.geo.dispose(); this.pass.dispose(); this.shade?.dispose(); this.shadeGeo?.dispose(); this.shadeMat?.dispose(); this.hair?.forEach((q) => { q.geometry.dispose(); q.material.dispose(); });
  }
}
