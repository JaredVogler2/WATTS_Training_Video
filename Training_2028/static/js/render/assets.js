/**
 * Loads the live view's asset packs (static/assets/live, built by scripts/build/web.py) and keeps
 * the raw data between views, so changing quality or camera does not download anything twice.
 */
import * as THREE from '../../vendor/three.min.js';

const BASE = new URL('../../assets/live/', import.meta.url);
const TYPES = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, i2: Int16Array, u4: Uint32Array, i4: Int32Array, f4: Float32Array };
const cache = new Map();
const once = (key, make) => {
  if (!cache.has(key)) cache.set(key, make().catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
};

async function get(name) {
  const res = await fetch(new URL(name, BASE));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res;
}

/** A pack: gzip of a JSON header and typed arrays. Returns { meta, [name]: TypedArray }. */
export const pack = (name) => once(name, async () => {
  const res = await get(`${name}.pack`);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const out = { meta: head.meta };
  for (const [k, v] of Object.entries(head)) {
    if (k === 'meta') continue;
    const [type, shape, at] = v;
    out[k] = new TYPES[type](buf, 4 + n + at, shape.reduce((a, b) => a * b, 1));
  }
  return out;
});

export const materials = () => once('materials', async () => (await get('materials.json')).json());
const bitmap = (name) => once(`tex/${name}`, async () => createImageBitmap(await (await get(`tex/${name}.webp`)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'none' }));

const COPY_VS = 'out vec2 p; void main() { p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }';
/** One triangle that covers the target; used for every off-screen pass. */
export class Pass {
  constructor() {
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.mesh = new THREE.Mesh(this.geo);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.mesh);
    this.cam = new THREE.Camera();
  }

  draw(renderer, material, target) {
    this.mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.cam);
  }

  dispose() { this.geo.dispose(); }
}
export const pass = (fragmentShader, uniforms, extra = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: COPY_VS, fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D; precision highp isampler2D; precision highp sampler3D;\n${fragmentShader}`, uniforms, depthTest: false, depthWrite: false, ...extra });

/**
 * Textures for one renderer. Colour pictures go up as they are. Data pictures are stored as grey
 * planes or heights, which compress without colour bleeding, and are put back together on the
 * graphics card.
 */
export class Textures {
  constructor(renderer, info, quality) {
    this.r = renderer; this.info = info; this.max = quality === 'low' ? 512 : quality === 'medium' ? 2048 : 4096;
    this.aniso = quality === 'low' ? 1 : Math.min(quality === 'high' ? 8 : 4, renderer.capabilities.getMaxAnisotropy());
    this.map = new Map(); this.pass = new Pass(); this.targets = [];
    const src = { value: null }, size = { value: new THREE.Vector2() };
    this.planes = pass('uniform sampler2D src; in vec2 p; out vec4 o; float k(float i) { return texture(src, vec2(p.x, (p.y + i) / 3.)).r; } void main() { o = vec4(k(0.), k(1.), k(2.), 1.); }', { src });
    this.height = pass('uniform sampler2D src; uniform vec2 size; in vec2 p; out vec4 o; float h(float x, float y) { return texture(src, fract(p + vec2(x, y) / size)).r; } void main() { o = vec4(clamp(vec2(h(-1., 0.) - h(1., 0.), h(0., 1.) - h(0., -1.)) + 128. / 255., 0., 1.), h(0., 0.), 1.); }', { src, size });
  }

  async load(name) {
    if (!this.map.has(name)) this.map.set(name, this.make(name));
    return this.map.get(name);
  }

  async make(name) {
    const info = this.info[name], img = await bitmap(name);
    const k = Math.min(1, this.max / Math.max(info.w, info.h));
    const w = Math.max(4, Math.round(info.w * k)), h = Math.max(4, Math.round(info.h * k));
    const t = new THREE.Texture(img);
    t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
    const direct = !info.planes && !info.height && k === 1;
    // Pictures are stored top row first; every shader here samples with v measured from the top.
    if (direct) {
      t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
      return t;
    }
    t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
    const colour = !info.planes && !info.height;
    const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: this.aniso, colorSpace: THREE.NoColorSpace });
    const m = colour ? (this.plain ??= pass('uniform sampler2D src; in vec2 p; out vec4 o; void main() { o = texture(src, p); }', { src: { value: null } })) : info.planes ? this.planes : this.height;
    m.uniforms.src.value = t;
    if (m.uniforms.size) m.uniforms.size.value.set(info.w, info.h);
    const old = this.r.getRenderTarget();
    this.pass.draw(this.r, m, rt);
    this.r.setRenderTarget(old);
    t.dispose();
    this.targets.push(rt);
    rt.texture.userData.linear = colour; // colour kept in display encoding: the shader decodes it
    return rt.texture;
  }

  async dispose() {
    for (const p of this.map.values()) p.then((t) => t.dispose(), () => {});
    for (const rt of this.targets) rt.dispose();
    this.pass.dispose(); this.planes.dispose(); this.height.dispose(); this.plain?.dispose();
  }
}

/** Light in the air: radiance harmonics on a grid through the work area, read on the CPU. */
export class LightField {
  constructor(p) { this.m = p.meta; this.d = p.sh; this.tmp = new Float32Array(27); }

  /** Harmonics (27 numbers) at a point. */
  at(x, y, z, out = this.tmp) {
    const { lo, step, n, scale } = this.m, q = [x, y, z].map((v, i) => Math.min(n[i] - 1.001, Math.max(0, (v - lo[i]) / step[i])));
    const i0 = q.map(Math.floor), f = q.map((v, i) => v - i0[i]);
    out.fill(0);
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, d = c >> 2, w = (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (d ? f[2] : 1 - f[2]);
      const o = (((i0[0] + a) * n[1] + i0[1] + b) * n[2] + i0[2] + d) * 27;
      for (let k = 0; k < 27; k++) out[k] += this.d[o + k] * w;
    }
    for (let k = 0; k < 27; k++) out[k] *= scale[k] / 32767;
    return out;
  }
}
