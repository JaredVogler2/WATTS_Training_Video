/**
 * The live 3D view. It draws the same hall, people and tools as the film, from the same study time
 * t, and nothing depends on what was drawn before, so play, pause and seek need no extra state.
 * The hall's light was worked out in advance by the film renderer; people and tools are lit here.
 */
import * as THREE from '../../vendor/three.min.js';
import { Director } from './camera.js';
import { ROOM } from './toolmeta.js';
import { Stage } from './stage.js';
import { WorkState, ROW } from './workstate.js';
import { SIGNATURE, SIGNATURE_AT, drawSignature } from './signature.js';
import { KioskScreen, QAScreen, TabletScreen } from './screens.js';
import { COMMON, VS, FS, FS_GLASS, FS_LIVE } from './glsl.js';
import { CrewMember } from './crew.js';
import { pack, materials, Textures, LightField, Pass, pass } from './assets.js';

export const QUALITY = {
  low: { dpr: 1, pixels: 1024 * 640, samples: 0, dirs: 0, mirror: 0, hair: 3, bloom: true, still: 0 },
  medium: { dpr: 1.5, pixels: 1920 * 1080, samples: 4, dirs: 12, mirror: 0.5, hair: 1, bloom: true, still: 16 },
  high: { dpr: 2, pixels: 2560 * 1440, samples: 4, dirs: 20, mirror: 0.5, hair: 1, bloom: true, still: 32 },
};
const KIND = { SKIN: 1, CLOTH: 2, HAIR: 3, EYE: 4, GLASS: 5, LIVE: 6, DECAL: 7, GLOVE: 8 };
// CrewMember supplies 13 capsules. Two per hand follow the articulated
// knuckles, giving the fingers a shadow on the work and on the tool.
const LIMB_COUNT = 13 + 4;

const V3 = THREE.Vector3;
const val = (value) => ({ value });

const POST = COMMON + /* glsl */`
precision highp sampler3D; uniform sampler2D tHdr, tBloom; uniform sampler3D tAgx; uniform float exposure, glare, vignette, aspect, seed; in vec2 p; out vec4 o;
#ifdef FILM_LENS
uniform sampler2D tDepth;
uniform vec4 lens; // reciprocal near and far planes, focus diopters, aperture radius in pixels
float invDistance(vec2 xy) { return mix(lens.x, lens.y, texture(tDepth, xy).r); }
vec3 defocus() {
  vec3 color = texture(tHdr, p).rgb;
  float center = invDistance(p);
  // Keep the actor and the work plane sharp. Reject foreground samples at
  // depth boundaries so an out-of-focus wall cannot spread the red shirt.
  float radius = clamp((lens.z - center - .09) * lens.w, 0., 6.);
  if (radius < .45) return color;
  vec2 px = radius / vec2(textureSize(tHdr, 0));
  float w = 1.;
  for (int j = 0; j < 24; j++) {
    float t = float(j) + .5;
    vec2 q = p + px * sqrt(t / 24.) * vec2(cos(2.39996*t), sin(2.39996*t));
    float a = 1. - smoothstep(.035, .12, invDistance(q) - center);
    color += a * texture(tHdr, q).rgb;
    w += a;
  }
  return color / w;
}
#endif
void main() {
#ifdef FILM_LENS
  vec3 imageColor = defocus();
#else
  vec3 imageColor = texture(tHdr, p).rgb;
#endif
  vec3 c = mix(imageColor, texture(tBloom, p).rgb, glare); vec2 q = p * 2. - 1.; q.x *= aspect; float r = dot(q, q) / (1. + aspect * aspect); c *= 1. - vignette * r * r;
  vec3 l = clamp((log2(max(c * exposure, vec3(1e-6))) + 10.) / 17., 0., 1.); c = texture(tAgx, (l * 47. + .5) / 48.).rgb; o = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + seed) * 43758.5453) - .5) / 255., 1.);
}`;
const RESOLVE = COMMON + 'uniform sampler2D tSrc; uniform float weight; in vec2 p; out vec4 o; void main() { vec3 c = texture(tSrc, p).rgb; float l = min(lum(c), 3.98); o = vec4(c / (1. - l * .25), weight); }';
const DOWN = COMMON + 'uniform sampler2D tSrc; uniform vec2 px; in vec2 p; out vec4 o; void main() { vec3 s = vec3(0); for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { float w = float((2 - abs(x)) * (2 - abs(y))); s += min(texture(tSrc, p + vec2(x, y) * px).rgb, vec3(40)) * w; } o = vec4(s / 16., 1.); }';
const UP = COMMON + 'uniform sampler2D tSrc, tLow; uniform vec2 px; uniform float k; in vec2 p; out vec4 o; void main() { vec3 s = vec3(0); for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) s += texture(tLow, p + vec2(x, y) * px).rgb * float((2 - abs(x)) * (2 - abs(y))); o = vec4(mix(texture(tSrc, p).rgb, s / 16., k), 1.); }';

export class SceneRenderer {
  constructor(canvas, tl, { quality = 'medium', filmLens = false, automatic = false } = {}) {
    this.filmLens = filmLens;
    this.q = QUALITY[quality] || QUALITY.medium; this.qualityName = quality; this.tl = tl; this.canvas = canvas; this.gone = false;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false });
    const gl = r.getContext(); let name = gl.getParameter(gl.RENDERER);
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This graphics card cannot draw the 3D view');
    if (/^WebKit/.test(name)) { const real = gl.getExtension('WEBGL_debug_renderer_info'); if (real) name = gl.getParameter(real.UNMASKED_RENDERER_WEBGL); }
    this.software = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name);
    // Software rasterizers can spend the entire countdown compiling the
    // reflection and multisampling passes. Honor explicit quality choices.
    if (this.software && automatic) {
      this.qualityName = 'low';
      this.q = QUALITY.low;
    }
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.autoClear = false; r.setPixelRatio(1); r.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.08, 220);
    this.director = new Director(this.camera, canvas, tl);
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.pass = new Pass(); this.samples = {}; this.disposers = [];
    this.w = this.h = 0; this.t = null; this.still = 0; this.ready = false; this.lastFrame = { t: NaN };
    this.invalidateFrame = () => { this.dirty = true; this.still = 0; };
    canvas.addEventListener('webglcontextrestored', this.invalidateFrame);
  }

  async prepare() {
    const wp = this.tl.workpiece, ids = Object.keys(this.tl.actors);
    const [mats, hall, part, floor, env, light, props, level, ...people] = await Promise.all([materials(), pack('hall'), pack(wp), pack('floor'), pack('env'), pack('light'), pack('props'), pack(this.tl.id), ...ids.map((id) => pack(id))]);
    const rigs = await (await fetch(new URL('../../assets/live/rigs.json', import.meta.url))).json();
    if (this.gone) return;
    this.mats = mats.mats; this.level = level; this.field = new LightField(light);
    this.stage = new Stage(this.tl, rigs); this.work = new WorkState(this.tl, this.stage);
    this.textures = new Textures(this.renderer, mats.tex, this.qualityName);
    this.shared(env, floor, ids);
    this.jobs = [];
    this.buildHall(hall, false); this.buildHall(part, true); this.buildSignature(hall);
    this.buildCrew(ids, people); this.buildProps(props); this.buildPost(props);
    await Promise.all(this.jobs);
    if (this.gone) return;
    await this.compile();
    this.ready = true;
    this.fit();
  }

  /** Values every material reads. */
  shared(env, floor, ids) {
    const mips = (a) => { let o = 0; return Array.from({ length: env.meta.levels }, (_, i) => { const n = env.meta.size >> i, d = a.subarray(o, o + n * n); o += n * n; return { data: new Uint32Array(d), width: n, height: n }; }); };
    this.probes = env.meta.probes.map((p) => {
      const m = mips(env[p.name]), t = new THREE.DataTexture(m[0].data, env.meta.size, env.meta.size, THREE.RGBFormat, THREE.UnsignedInt5999Type);
      t.mipmaps = m; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; this.disposers.push(t);
      return { t, pos: new V3(...p.pos), sh: p.sh.map((c) => new V3(...c)) };
    });
    const [nx, nz] = floor.meta.size, half = new Uint16Array(floor.e.length); for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(floor.e[i] / 65535);
    const ft = new THREE.DataTexture(half, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType); ft.minFilter = ft.magFilter = THREE.LinearFilter; ft.needsUpdate = true; this.disposers.push(ft);
    const bodies = ids.length, caps = bodies * LIMB_COUNT; this.bodies = bodies;
    const list = (n, T = THREE.Vector4) => Array.from({ length: n }, () => new T());
    this.u = {
      haze: val(0.0016), beamP: val(new THREE.Vector4()), beamD: val(new V3(0, 0, 1)), tFloor: val(ft), floorRect: val(new THREE.Vector4(...floor.meta.rect)), floorMax: val(floor.meta.emax),
      toolShadows: val(list(6)), toolCount: val(0), capA: val(list(caps)), capB: val(list(caps)), capBound: val(list(bodies)), capRange: val(Int32Array.from({ length: bodies * 2 }, (_, i) => ((i >> 1) + (i & 1)) * LIMB_COUNT)), screen: val(new THREE.Vector2(1, 1)), tMirror: val(null), mirrorLod: val(5),
    };
  }

  envFor(pos) {
    let best = this.probes[0]; for (const p of this.probes) if (p.pos.distanceTo(pos) < best.pos.distanceTo(pos)) best = p;
    return { envA: val(best.t), envB: val(best.t), envMix: val(0), envSH: val(best.sh), key: best };
  }

  /** All reflections at once, for what is too big to have a nearest one. The shader fades from set to set by place. */
  envSpread() {
    const [a, b, c] = this.probes;
    return this.spread ??= { envA: val(a.t), envB: val(b.t), envC: val(c.t), envMix: val(0), envAt: val(this.probes.map((p) => p.pos)), envSH: val(a.sh.map((q, i) => q.clone().add(b.sh[i]).add(c.sh[i]).divideScalar(3))), key: null };
  }

  /** A material from its film record. where: HALL, PERSON or PROP. */
  material(i, where, env, extra = {}, defs = {}) {
    const a = this.mats[i], r = a.r, kind = extra.kind ?? r[8], U = this.u, e = { ...env };
    delete e.key;
    const defines = { [where]: 1, CAPS: where !== 'PERSON' ? this.bodies * LIMB_COUNT : 0, BODIES: this.bodies, ...defs }, blend = kind === KIND.DECAL || (kind === KIND.HAIR && where === 'PERSON') || kind === KIND.GLASS;
    if (a.name === 'skin_work') defines.BARREL = 1;
    if (!blend && this.q.samples) defines.SQUASH = 1;
    if (where === 'HALL' && this.software) defines.THIN = 1;
    const u = { ...e, ...extra.uniforms, haze: U.haze, beamP: U.beamP, beamD: U.beamD, col: val(new V3(r[0], r[1], r[2])), tint2: val(new V3(r[24], r[25], r[26])), rough: val(r[3]), metal: val(r[4]), clearc: val(r[5]), spec: val(r[6]), emit: val(r[7]), mscale: val(r[15]), tscale: val(r[16]), tvar: val(r[17]), wear: val(r[20]), sheen: val(r[21]), mstr: val(r[22]), nstr: val(r[23]), nhk: val(0), stitched: val(r[27]) };
    if (where !== 'PERSON') Object.assign(u, { capA: U.capA, capB: U.capB, capBound: U.capBound, capRange: U.capRange, emax: val(12) });
    if (['skin_work', 'skin_flat', 'strap_primer', 'rib_primer', 'panel_face', 'bore_wall', 'sealant'].includes(a.name) || kind === KIND.GLOVE) {
      defines.TOOL_SHADOW = 1;
      Object.assign(u, { toolShadows: U.toolShadows, toolCount: U.toolCount });
    }
    if (r[18] > 0.5 && where !== 'HALL') defines.TRI = 1;
    if (defines.FLOORMAP) Object.assign(u, { tFloor: U.tFloor, floorRect: U.floorRect, floorMax: U.floorMax });
    if (defines.MIRROR) Object.assign(u, { tMirror: U.tMirror, screen: U.screen, mirrorLod: U.mirrorLod });
    let fs = FS;
    if (kind === KIND.SKIN) defines.SKIN = 1; else if (kind === KIND.CLOTH) defines.CLOTH = 1; else if (kind === KIND.EYE) defines.EYE = 1; else if (kind === KIND.GLOVE) defines.GLOVE = 1;
    if (kind === KIND.DECAL || (kind === KIND.HAIR && where === 'PERSON')) defines.DECAL = 1;
    if (kind === KIND.GLASS) fs = FS_GLASS;
    if (kind === KIND.LIVE) fs = FS_LIVE;
    if (r[7] > 0 && kind !== KIND.LIVE) defines.EMIT = 1;
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms: u, defines, side: THREE.DoubleSide, name: a.name });
    if (blend) Object.assign(m, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, depthWrite: false });
    if (blend && where !== 'PERSON') Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const tex = (slot, name, def) => {
      if (!name) return; defines[def] = 1; u[`t${slot}`] = val(null);
      this.jobs.push(this.textures.load(name).then((t) => { u[`t${slot}`].value = t; if (slot === 'Base' && t.userData.linear) { m.defines.BASE_ENC = 1; m.needsUpdate = true; } }));
    };
    if (kind === KIND.LIVE) u.tBase = extra.screen; else if (extra.map) { defines.BASE = defines.BASE_ENC = 1; u.tBase = val(extra.map); } else tex('Base', a.base, 'BASE');
    if (fs === FS) { tex('Tile', a.tile, 'TILE'); if (a.name === 'grating') tex('Macro', 'metal_d', 'MACRO'); if (a.nh) { tex('NH', a.nh[0], 'NH'); u.nhk.value = a.nh[1]; } tex('Trough', a.trough, 'TROUGH'); tex('Nor', a.nor, 'NOR'); tex('Micro', a.micro, 'MICRO'); }
    this.disposers.push(m);
    return m;
  }

  /** The hall, or the part of the aircraft being worked on: one set of points, drawn in many pieces so that what is out of sight costs nothing. */
  buildHall(pk, part) {
    const n = pk.p.length / 4, pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = new Uint32Array(pk.i.length), B = (a, k, norm) => new THREE.BufferAttribute(a, k, norm);
    for (const c of pk.meta.chunks) {
      for (let i = c.v0; i < c.v0 + c.nv; i++) { for (let k = 0; k < 3; k++) pos[i * 3 + k] = c.o[k] + pk.p[i * 4 + k] * c.s; for (let k = 0; k < 2; k++) uv[i * 2 + k] = c.uo[k] + pk.uv[i * 2 + k] * c.us[k]; }
      for (let i = c.i0; i < c.i0 + c.ni; i++) idx[i] = pk.i[i] + c.v0;
    }
    const at = { position: B(pos, 3), aOct: B(new Int16Array(pk.n), 2, true), uv: B(uv, 2), aE: B(new Uint16Array(pk.e), 4, true) }, index = B(idx, 1), made = new Map(), rect = this.u.floorRect.value;
    for (const c of pk.meta.chunks) {
      const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(at)) g.setAttribute(k, a);
      g.setIndex(index); g.setDrawRange(c.i0, c.ni);
      const box = new THREE.Box3(), p = new V3(); for (let i = c.v0; i < c.v0 + c.nv; i++) box.expandByPoint(p.fromArray(pos, i * 3));
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      // One set of reflections for the whole floor: neighbouring pieces must not differ.
      const a = this.mats[c.m], flat = box.max.y < 0.02, on = flat && box.max.x > rect.x && box.min.x < rect.x + rect.z && box.max.z > rect.y && box.min.z < rect.y + rect.w;
      const env = flat ? this.envFor(new V3(-17, 0.5, 9)) : this.envSpread(), wet = flat && a.r[5] > 0.2 && this.q.mirror > 0, key = `${c.m}/${this.probes.indexOf(env.key)}/${on}/${wet}`;
      if (!made.has(key)) { const m = this.material(c.m, 'HALL', env, {}, { ...(flat ? {} : { SPREAD: 1 }), ...(on ? { FLOORMAP: 1 } : {}), ...(wet ? { MIRROR: 1 } : {}) }); if (flat && a.name !== 'floor') Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }); made.set(key, m); }
      const mesh = new THREE.Mesh(g, made.get(key)); mesh.matrixAutoUpdate = false; mesh.renderOrder = flat ? 1 : part ? -1 : 0; mesh.userData.flat = flat; if (flat) mesh.layers.set(1);
      this.scene.add(mesh); this.disposers.push(g);
    }
  }

  /** The pen signature on the back of the crib, lit like the panel it is written on. */
  buildSignature(pk) {
    const { x, y, z, w, h } = SIGNATURE_AT, corners = [[0, 0], [1, 0], [1, 1], [0, 1]], light = [];
    for (const [u, v] of corners) {
      const cy = y + (v - 0.5) * h, cz = z + (u - 0.5) * w; let best = 0, near = Infinity;
      for (const c of pk.meta.chunks) for (let i = c.v0; i < c.v0 + c.nv; i++) {
        const px = c.o[0] + pk.p[i * 4] * c.s; if (px > x + 0.01 || px < x - 0.01) continue;
        const d = Math.hypot(c.o[1] + pk.p[i * 4 + 1] * c.s - cy, c.o[2] + pk.p[i * 4 + 2] * c.s - cz); if (d < near) { near = d; best = i; }
      }
      light.push(...pk.e.slice(best * 4, best * 4 + 4));
    }
    const t = new THREE.CanvasTexture(drawSignature()); t.name = SIGNATURE; t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
    const m = this.material(this.mats.findIndex((a) => a.name === 'panel_text'), 'HALL', this.envFor(new V3(x - 0.5, y, z)), { map: t }), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners.flatMap(([u, v]) => [x, y + (v - 0.5) * h, z + (u - 0.5) * w])), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(corners.flat()), 2));
    // −X in the octahedral code the shader reads.
    g.setAttribute('aOct', new THREE.BufferAttribute(new Int16Array([-32767, 0, -32767, 0, -32767, 0, -32767, 0]), 2, true));
    g.setAttribute('aE', new THREE.BufferAttribute(new Uint16Array(light), 4, true)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.signature = new THREE.Mesh(g, m); this.signature.name = SIGNATURE; this.signature.matrixAutoUpdate = false; this.signature.renderOrder = 2;
    this.scene.add(this.signature); this.disposers.push(g, t);
  }

  buildCrew(ids, packs) {
    const kinds = this.mats.map((m) => m.r[8]), ms = this.q.samples > 0; this.crew = {};
    ids.forEach((id, k) => {
      const env = this.envFor(new V3(-14, 2, 5)), e = { ...env };
      delete e.key;
      const c = this.crew[id] = new CrewMember(this.renderer, id, packs[k], this.level, { dirs: this.q.dirs, kinds, hair: { step: this.q.hair, env: e, haze: this.u.haze, squash: ms } });
      c.env = e; const list = [];
      for (const d of c.meta.draws) list.push(this.material(d.m, 'PERSON', env, { uniforms: c.uniforms }));
      const body = new THREE.Mesh(c.geo, list); body.frustumCulled = false; body.matrixAutoUpdate = false; c.root.add(body);
      // The clear front of each eye.
      const eye = c.meta.draws.findIndex((d) => kinds[d.m] === KIND.EYE), g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(c.geo.attributes)) g.setAttribute(n, a);
      g.setIndex(c.geo.index); g.setDrawRange(c.meta.draws[eye].i0, c.meta.draws[eye].ni); const em = this.material(c.meta.draws[eye].m, 'PERSON', env, { uniforms: c.uniforms, kind: KIND.GLASS }, { EYE: 1 }); const front = new THREE.Mesh(g, em); front.frustumCulled = false; front.matrixAutoUpdate = false; c.root.add(front); this.disposers.push(g);
      this.scene.add(c.root);
    });
  }

  buildProps(pk) {
    const slots = this.work.slots, n = slots.length, kinds = this.mats.map((m) => m.r[8]);
    this.slotData = new Float32Array(n * 13 * 4); this.tSlot = new THREE.DataTexture(this.slotData, 13, n, THREE.RGBAFormat, THREE.FloatType); this.tSlot.minFilter = this.tSlot.magFilter = THREE.NearestFilter; this.disposers.push(this.tSlot);
    const lead = this.tl.actors[this.tl.primary], env = this.envFor(new V3(-14.4, 2.75, 4.6)), screens = this.screens = { kiosk: new KioskScreen({ soi: this.tl.soi, title: this.tl.subtitle, mechanic: lead.name, bemsid: lead.bemsid }, this.qualityName === 'low' ? 1 : 2), qa: new QAScreen(this.qualityName === 'low' ? 1 : 2), tablet: new TabletScreen(1.5) };
    for (const s of Object.values(screens)) this.disposers.push(s.texture);
    const made = new Map(), mat = (m, screen) => { const key = `${m}/${screen || ''}`; if (!made.has(key)) made.set(key, this.material(m, 'PROP', env, { uniforms: { tSlot: val(this.tSlot) }, screen: screen && val(screens[screen].texture) })); return made.get(key); };
    const models = new Map(); slots.forEach((s, i) => { if (!models.has(s.model)) models.set(s.model, []); models.get(s.model).push(i); });
    const B = (a, k, norm) => new THREE.BufferAttribute(a, k, norm), live = kinds.indexOf(KIND.LIVE);
    const place = (name, geo, mats, list) => { geo.setAttribute('slot', new THREE.InstancedBufferAttribute(new Float32Array(list), 1)); geo.instanceCount = list.length; const mesh = new THREE.Mesh(geo, mats); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.name = name; this.scene.add(mesh); this.disposers.push(geo); return mesh; };
    for (const p of pk.meta.props) {
      const list = models.get(p.name); if (!list) continue;
      const v0 = p.v0, v1 = v0 + p.nv, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', B(pk.pos.slice(v0 * 3, v1 * 3), 3)); g.setAttribute('normal', B(pk.nrm.slice(v0 * 3, v1 * 3), 3, true)); g.setAttribute('uv', B(pk.uv.slice(v0 * 2, v1 * 2), 2)); g.setAttribute('aC', B(pk.c.slice(v0 * 2, v1 * 2), 2, true));
      const a = p.draws[0][1], z = p.draws.reduce((m, d) => Math.max(m, d[1] + d[2]), 0); g.setIndex(B(pk.idx.slice(a, z), 1)); p.draws.forEach((d, i) => g.addGroup(d[1] - a, d[2], i));
      place(p.name, g, p.draws.map((d) => mat(d[0], kinds[d[0]] === KIND.LIVE ? 'tablet' : null)), list);
    }
    for (const [name, c, x, w, h] of [['kiosk', [-22.3965, 1.45, 9.4], [0, 0, -1], 0.56, 0.35], ['qa', [-6.3675, 1.42, 10.4], [0, 0, 1], 0.54, 0.32]]) {
      const list = models.get(`${name}_screen`); if (!list) continue;
      const g = new THREE.InstancedBufferGeometry(), p = [], nr = [], xv = new V3(...x), nn = xv.clone().cross(new V3(0, 1, 0)); for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { p.push(c[0] + xv.x * (u - 0.5) * w, c[1] + (v - 0.5) * h, c[2] + xv.z * (u - 0.5) * w); nr.push(nn.x, nn.y, nn.z); }
      g.setAttribute('position', B(new Float32Array(p), 3)); g.setAttribute('normal', B(new Float32Array(nr), 3)); g.setAttribute('uv', B(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); g.setAttribute('aC', B(new Float32Array(8).fill(0.5), 2)); g.setIndex([0, 1, 2, 0, 2, 3]); place(`${name}_screen`, g, mat(live, name), list);
    }
    const hose = models.get('hose');
    if (hose) {
      const g = new THREE.InstancedBufferGeometry(), KN = 72, G = 10, idx = [], uv = new Float32Array(KN * G * 2), ac = new Float32Array(KN * G * 2); for (let i = 0; i < KN; i++) for (let j = 0; j < G; j++) { uv.set([(j / G) * 0.04, i * 0.02], (i * G + j) * 2); ac.set([0.5, 1], (i * G + j) * 2); if (i < KN - 1) { const a = i * G + j, b = i * G + ((j + 1) % G); idx.push(a, b, a + G, b, b + G, a + G); } }
      g.setAttribute('position', B(new Float32Array(KN * G * 3), 3)); g.setAttribute('normal', B(new Float32Array(KN * G * 3), 3)); g.setAttribute('uv', B(uv, 2)); g.setAttribute('aC', B(ac, 2)); g.setIndex(idx); this.hose = place('hose', g, mat(this.mats.findIndex((m) => m.name === 'hose')), hose); this.hoseSlot = hose[0];
    }
    this.modelMid = Object.fromEntries(pk.meta.props.map((p) => [p.name, p.lo.map((x, i) => (x + p.hi[i]) / 2)]));
  }

  buildPost(pk) {
    const n = pk.meta.agx, a = new Uint8Array(n * n * n * 4).fill(255); for (let i = 0; i < n * n * n; i++) for (let k = 0; k < 3; k++) a[i * 4 + k] = pk.agx[i * 3 + k];
    const t = new THREE.Data3DTexture(a, n, n, n); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; this.disposers.push(t);
    this.post = {
      out: pass(this.filmLens ? '#define FILM_LENS 1\n' + POST : POST, { tDepth: val(null), lens: val(new THREE.Vector4()), tHdr: val(null), tBloom: val(null), tAgx: val(t), exposure: val(1.62), glare: val(0.035), vignette: val(0.1), aspect: val(1.78), seed: val(0) }),
      resolve: pass(RESOLVE, { tSrc: val(null), weight: val(1) }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
      down: pass(DOWN, { tSrc: val(null), px: val(new THREE.Vector2()) }), up: pass(UP, { tSrc: val(null), tLow: val(null), px: val(new THREE.Vector2()), k: val(0.6) }),
    };
    this.disposers.push(...Object.values(this.post));
  }

  /** Have the browser build every shader before the first frame, without freezing the page where it can. */
  async compile() {
    this.setTime(this.t ?? 0); this.camera.layers.enable(1);
    if (this.renderer.compileAsync && this.qualityName !== 'low') await this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
  }

  resize(w, h, scale = 1) { this.view = { w, h, scale }; this.camera.aspect = w / h; this.fit(); }

  fit() {
    if (!this.view || !this.u) return;
    const { w, h, scale } = this.view, q = this.q, d = Math.min(q.dpr, globalThis.devicePixelRatio || 1), k = Math.min(1, Math.sqrt(q.pixels / (w * d * h * d))) * d * scale, W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k));
    this.camera.updateProjectionMatrix(); if (W === this.w && H === this.h && this.rt) return;
    this.w = W; this.h = H; this.renderer.setSize(W, H, false); this.freeTargets(); this.still = 0;
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, colorSpace: THREE.NoColorSpace }, rt = (a, b, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(a)), Math.max(1, Math.round(b)), { ...opt, ...o });
    this.rt = { main: rt(W, H, { depthBuffer: true, samples: q.samples, depthTexture: this.filmLens ? new THREE.DepthTexture(W, H) : null }), hdr: rt(W, H) };
    if (q.mirror) { this.rt.mirror = rt(W * q.mirror, H * q.mirror, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.u.tMirror.value = this.rt.mirror.texture; this.u.mirrorLod.value = Math.log2(H * q.mirror / 540) + 5; }
    this.u.screen.value.set(W, H); this.chain = []; this.chainUp = []; for (let i = 1; i < 7; i++) { this.chain.push(rt(W >> i, H >> i)); if (i < 6) this.chainUp.push(rt(W >> i, H >> i)); }
  }

  freeTargets() { for (const t of [...Object.values(this.rt || {}), ...(this.chain || []), ...(this.chainUp || [])]) t.dispose(); this.rt = null; }

  setTime(t) {
    const moved = t !== this.t; this.t = t;
    if (!this.stage) return;
    if (moved || !this.posed) {
      this.samples = this.stage.setTime(t); this.work.update(t); this.posed = true; this.dirty = true; this.still = 0;
    }
    this.director.update(t);
  }

  /** Send this moment's poses, tools and screens to the graphics card. */
  upload() {
    if (!this.dirty) return; this.dirty = false;
    const t = this.t, caps = [];
    for (const [id, c] of Object.entries(this.crew)) {
      const human = this.stage.humans[id]; c.update(human, t, this.level, this.field); c.capsules(caps);
      for (const side of ['L', 'R']) {
        const at = (bone) => human.pos[human.index.get(bone + '.' + side)];
        const palm = at('wrist'), knuckle = at('finger3-1'), tip = at('finger3-3');
        for (const [a, b, r] of [[palm, knuckle, .029], [knuckle, tip, .019]]) {
          caps.push([a.x, a.y, a.z, r, b.x, b.y, b.z, a.distanceTo(b) + 2 * r]);
        }
      }
      const at = human.headPos, near = this.probes.map((p) => ({ p, d: p.pos.distanceTo(at) })).sort((a, b) => a.d - b.d), k = near[0].d / (near[0].d + near[1].d);
      c.env.envA.value = near[0].p.t; c.env.envB.value = near[1].p.t; c.env.envMix.value = Math.max(0, (k - 0.35) / 0.3) ; if (c.env.envMix.value > 0.5) c.env.envMix.value = 0.5;
    }
    const A = this.u.capA.value, B = this.u.capB.value; caps.forEach((c, i) => { A[i].set(c[0], c[1], c[2], c[3]); B[i].set(c[4], c[5], c[6], c[7]); });
    Object.values(this.crew).forEach((c, i) => { const p = c.joints(c.human).hips; this.u.capBound.value[i].set(p.x, p.y, p.z, 2.4 ** 2); });
    // Tool volumes are in local metres, so a seek moves shadows and mesh
    // together, including during pickup. Use only the barrel and working end.
    const shadows = this.u.toolShadows.value, center = new V3();
    let count = 0;
    for (const [id, tool] of Object.entries(this.stage.tools)) {
      const { kind, handle } = tool.userData;
      if (!tool.visible || !handle || !ROOM[kind] || this.stage.props[id]?.mode !== 'hand') continue;
      const weight = this.stage.settled(id, t);
      if (!weight) continue;
      const spine = ROOM[kind].filter(([, y]) => y >= 0);
      const samples = Math.min(spine.length, shadows.length - count);
      for (let i = 0; i < samples; ++i) {
        // Include the tip even when the barrel has more samples than fit.
        const [x, y, z, r] = spine[Math.round(i * (spine.length - 1) / Math.max(1, samples - 1))];
        center.set(x, y, z).applyMatrix4(tool.matrixWorld);
        shadows[count++].set(center.x, center.y, center.z, r * weight);
      }
    }
    this.u.toolCount.value = count;
    // Tools and parts.
    const rows = this.work.data, d = this.slotData; let beam = false;
    this.work.slots.forEach((s, i) => {
      const o = i * ROW, q = i * 52; const fixed = s.model === 'kiosk_screen' || s.model === 'qa_screen'; d[q + 15] = 0; if (rows[o] < 0.5 && !fixed) return;
      if (s.model === 'beam') { beam = true; const f = new V3(rows[o + 3], rows[o + 7], rows[o + 11]).normalize(); this.u.beamD.value.copy(f); this.u.beamP.value.set(rows[o + 4] + f.x * 0.172, rows[o + 8] + f.y * 0.172, rows[o + 12] + f.z * 0.172, 1); return; }
      let p;
      if (i === this.hoseSlot) { this.drawHose(rows, o); d.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], q); p = [rows[o + 4], rows[o + 5], rows[o + 6]]; }
      else if (fixed) { d.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], q); p = [-14, 2, 5]; }
      else { for (let k = 0; k < 12; k++) d[q + k] = rows[o + 1 + k]; const m = this.modelMid[s.model] || [0, 0, 0]; p = [0, 1, 2].map((r) => rows[o + 1 + r * 4] * m[0] + rows[o + 2 + r * 4] * m[1] + rows[o + 3 + r * 4] * m[2] + rows[o + 4 + r * 4]); }
      d[q + 12] = rows[o + 13]; d[q + 13] = rows[o + 14]; d[q + 14] = rows[o + 15]; d[q + 15] = 1; const sh = this.field.at(p[0], p[1], p[2]); for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) d[q + 16 + k * 4 + c] = sh[k * 3 + c];
    });
    if (!beam) this.u.beamP.value.w = 0;
    this.tSlot.needsUpdate = true; const s = this.work.screens(t); this.screens.kiosk.set(s.kiosk); this.screens.qa.set(s.qa);
  }

  drawHose(rows, o) {
    const g = this.hose.geometry, P = g.attributes.position, N = g.attributes.normal, Q = [0, 1, 2, 3].map((i) => new V3(rows[o + 1 + i * 3], rows[o + 2 + i * 3], rows[o + 3 + i * 3])), e = new V3(0.75 * (Q[0].x - Q[2].x), 0, 0.75 * (Q[0].z - Q[2].z)), K = 72, G = 10, d = Q[3].clone().sub(Q[2]), side = new V3(-d.z, 0, d.x).normalize();
    const at = (x) => { if (x < 0.55) { const t = x / 0.55, s = 1 - t; return new V3().addScaledVector(Q[0], s ** 3).addScaledVector(Q[1], 3 * s * s * t).addScaledVector(Q[2].clone().add(e), 3 * s * t * t).addScaledVector(Q[2], t ** 3); } const t = (x - 0.55) / 0.45; return Q[2].clone().addScaledVector(e, -0.55 * t * (1 - t) * (1 - t)).addScaledVector(d, t * t * (3 - 2 * t)).addScaledVector(side, 0.1 * Math.sin(t * Math.PI * 2) * (1 - t)); };
    let u = null; for (let i = 0; i < K; i++) { const x = i / (K - 1), p = at(x), f = at(Math.min(1, x + 0.01)).sub(at(Math.max(0, x - 0.01))).normalize(); u ??= f.clone().cross(new V3(0.2, 0.3, 0.9)).normalize(); u.addScaledVector(f, -u.dot(f)).normalize(); const w = f.clone().cross(u); for (let j = 0; j < G; j++) { const a = (j * 2 * Math.PI) / G, n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)); N.setXYZ(i * G + j, n.x, n.y, n.z); P.setXYZ(i * G + j, p.x + n.x * 0.0068, p.y + n.y * 0.0068 + 0.0068, p.z + n.z * 0.0068); } } P.needsUpdate = N.needsUpdate = true;
  }

  render() {
    if (!this.ready || !this.rt) return;
    const { renderer: r, camera: cam, rt, post } = this; r.info.reset(); cam.updateMatrixWorld();
    // A paused picture sharpens over a few frames: each adds the scene from a slightly shifted pixel grid.
    const key = [...cam.matrixWorld.elements, cam.fov, cam.aspect].join(); if (key !== this.key) { this.key = key; this.still = 0; }
    const n = this.still; if (n > this.q.still) return; this.upload();
    const hal = (i, b) => { let f = 1, x = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; x += f * (i % b); } return x; };
    if (n) cam.setViewOffset(this.w, this.h, hal(n, 2) - 0.5, hal(n, 3) - 0.5, this.w, this.h); else if (cam.view?.enabled) cam.clearViewOffset();
    const px = Math.tan((cam.fov * Math.PI) / 360) / (this.h / 2); for (const c of Object.values(this.crew)) if (c.hair) c.hairU.pixel.value = px * 0.42;
    if (rt.mirror) this.reflect(px);
    cam.layers.enable(1); r.setRenderTarget(rt.main); r.setClearColor(0x59636c, 1); r.clear(true, true, false); r.render(this.scene, cam);
    const src = this.q.samples ? post.resolve : null;
    if (src) { src.uniforms.tSrc.value = rt.main.texture; src.uniforms.weight.value = 1 / (n + 1); this.pass.draw(r, src, rt.hdr); }
    const hdr = src ? rt.hdr : rt.main; this.bloom(hdr); const o = post.out.uniforms; o.tHdr.value = hdr.texture;
    if (this.filmLens) {
      o.tDepth.value = rt.main.depthTexture;
      const focalPixels = this.h / (2 * Math.tan(cam.fov * Math.PI / 360));
      o.lens.value.set(1 / cam.near, 1 / cam.far, 1 / this.focusDistance, .006 * focalPixels);
    }
    o.aspect.value = this.w / this.h; o.seed.value = n % 7; this.pass.draw(r, post.out, null); this.still++; this.lastFrame.t = this.t;
  }

  /** The polished floor: the scene seen from below it, softened with distance. */
  reflect(px) {
    const c = this.camera, m = this.mirrorCam ??= new THREE.PerspectiveCamera(), flip = new THREE.Matrix4().makeScale(1, -1, 1); m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false; m.layers.set(0);
    m.projectionMatrix.copy(c.projectionMatrix); m.projectionMatrixInverse.copy(c.projectionMatrixInverse); m.matrixWorld.multiplyMatrices(flip, c.matrixWorld); m.matrixWorldInverse.copy(c.matrixWorldInverse).multiply(flip);
    for (const p of Object.values(this.crew)) if (p.hair) p.hairU.pixel.value = px * 0.84;
    this.renderer.setRenderTarget(this.rt.mirror); this.renderer.setClearColor(0x59636c, 1); this.renderer.clear(true, true, false); this.renderer.render(this.scene, m);
    for (const p of Object.values(this.crew)) if (p.hair) p.hairU.pixel.value = px * 0.42;
  }

  bloom(hdr) {
    const { chain, chainUp, post, renderer: r } = this; let src = hdr;
    for (const t of chain) { post.down.uniforms.tSrc.value = src.texture; post.down.uniforms.px.value.set(1 / src.width, 1 / src.height); this.pass.draw(r, post.down, t); src = t; }
    let low = chain[chain.length - 1]; for (let i = chainUp.length - 1; i >= 0; i--) { const u = post.up.uniforms; u.tSrc.value = chain[i].texture; u.tLow.value = low.texture; u.px.value.set(1 / low.width, 1 / low.height); this.pass.draw(r, post.up, chainUp[i]); low = chainUp[i]; }
    post.out.uniforms.tBloom.value = low.texture;
  }

  project(p, out = { x: 0, y: 0, visible: false }) {
    const v = (this.tmp ??= new V3()).set(p.x, p.y, p.z).project(this.camera); out.visible = v.z > -1 && v.z < 1; out.x = (v.x * 0.5 + 0.5) * this.view.w; out.y = (0.5 - v.y * 0.5) * this.view.h; return out;
  }

  headOf(id) { return this.stage?.humans[id]?.headPos ?? null; }

  dispose() {
    this.gone = true; this.ready = false; this.freeTargets(); for (const c of Object.values(this.crew || {})) c.dispose(); for (const d of this.disposers) d.dispose(); this.textures?.dispose(); this.pass.dispose(); this.director.controls.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}
