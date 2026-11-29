/**
 * SceneRenderer: builds the work cell for a compiled scenario and draws it at any time t.
 * Everything visible (people, tools, workpiece, screens, camera) is derived from the timeline at
 * t, so play / pause / seek / fast-forward / rewind need no extra state.
 */
import * as THREE from '../../vendor/three.min.js';
import { mergeGeometries } from '../../vendor/three.min.js';
import { buildFactory } from './factory.js';
import { buildActorContactShadows, buildFloorDecals } from './decals.js';
import { buildAircraft, buildWorkpieceBase } from './aircraft.js';
import { buildWorkStand, buildKiosk, buildCrib, buildBench, buildPanelRack, buildQADesk, buildNeighbourJob } from './fixtures.js';
import { buildTool } from './tools.js';
import { Character } from './character.js';
import { Workpiece } from './workpiece.js';
import { KioskScreen, QAScreen } from './screens.js';
import { Director } from './camera.js';
import { loadSceneAssets } from './sceneAssets.js';
import { samplePose, propState, panelFrame } from '../core/poses.js';
import { groundHeight, FIX } from '../core/layout.js';
import { toteSlots } from '../core/timeline.js';

export const QUALITY = {
  low: { dpr: 1, shadows: false, shadowSize: 0, antialias: false },
  medium: { dpr: 1.5, shadows: true, shadowSize: 2048, antialias: true },
  high: { dpr: 2, shadows: true, shadowSize: 4096, antialias: true },
};

const KEY_OFFSET = new THREE.Vector3(-14, 21, 16);
const SHADOW_SPAN = 26;

/** A compact, local reflection probe for the hangar's strip lights and large glazed openings. */
function hangarReflections(renderer, quality) {
  const probe = new THREE.Scene();
  probe.background = new THREE.Color('#59636c');
  const panel = new THREE.PlaneGeometry(1, 1);
  const sources = [
    ['#faf9ef', 4.8, 10, 0.56, -1, 9, -3.5, Math.PI / 2, 0],
    ['#faf9ef', 4.8, 10, 0.56, -1, 9, 0, Math.PI / 2, 0],
    ['#faf9ef', 4.8, 10, 0.56, -1, 9, 3.5, Math.PI / 2, 0],
    ['#e1ecfa', 1.65, 13, 3.2, 0, 4, 9, 0, Math.PI],
    ['#b9cce3', 1.4, 10, 2.2, -10, 3.5, 0, 0, Math.PI / 2],
    ['#c2c0ae', 0.64, 22, 22, 0, -4, 0, -Math.PI / 2, 0],
  ];
  for (const [color, intensity, width, height, x, y, z, pitch, yaw] of sources) {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: false,
    });
    const face = new THREE.Mesh(panel, material);
    face.position.set(x, y, z);
    face.rotation.set(pitch, yaw, 0);
    face.scale.set(width, height, 1);
    probe.add(face);
  }
  const generator = new THREE.PMREMGenerator(renderer);
  try {
    return generator.fromScene(probe, 0.035, 0.1, 30, { size: quality === 'high' ? 256 : 128 });
  } finally {
    generator.dispose();
    panel.dispose();
    for (const face of probe.children) face.material.dispose();
  }
}

export class SceneRenderer {
  constructor(canvas, tl, { quality = 'medium' } = {}) {
    this.canvas = canvas;
    this.tl = tl;
    this.qualityName = quality;
    this.q = QUALITY[quality] || QUALITY.medium;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.q.antialias, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.dpr));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = this.q.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#a2a7a8');
    this.scene.fog = new THREE.Fog('#a2a7a8', 34, 150);
    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 320);
    this.director = new Director(this.camera, canvas, tl);
    this.t = -tl.preroll;
    this.lastFrame = { t: NaN, view: new THREE.Matrix4(), lightTarget: new THREE.Vector3() };
    this.invalidateFrame = () => { this.lastFrame.t = NaN; };
    canvas.addEventListener('webglcontextrestored', this.invalidateFrame);
    this.ready = false;
    this.disposed = false;
  }

  /**
   * Get every shader ready before the first frame — including those of things that only appear
   * later (drill chips, sealant, QA tags, the flashlight beam, tools in a pouch) — so nothing
   * stalls mid-test. Shaders compile in parallel without blocking the page where the browser
   * supports it; then everything is drawn once into a single pixel, so the graphics driver's
   * own first-use work also happens now.
   */
  async prepare() {
    const assets = await loadSceneAssets(Object.keys(this.tl.actors), this.qualityName);
    if (this.disposed) return;
    const buildStart = performance.now();
    this.build(assets);
    this.buildMs = performance.now() - buildStart;
    const t0 = performance.now();
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    let compiling;
    try {
      compiling = this.renderer.compileAsync(this.scene, this.camera);
    } finally {
      for (const o of hidden) o.visible = false;
    }
    await compiling;
    if (this.disposed) return;
    this.warmUp();
    this.prepareMs = performance.now() - t0;
    this.ready = true;
  }

  warmUp() {
    const r = this.renderer;
    const saved = [];
    this.scene.traverse((o) => { saved.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
    const autoShadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setScissorTest(true);
    r.setScissor(0, 0, 1, 1);
    try {
      r.render(this.scene, this.camera);
    } finally {
      r.setScissorTest(false);
      r.shadowMap.autoUpdate = autoShadows;
      for (const [o, visible, culled] of saved) { o.visible = visible; o.frustumCulled = culled; }
    }
  }

  build(assets) {
    const s = this.scene;
    if (assets.environment) {
      const probe = new THREE.PMREMGenerator(this.renderer);
      this.reflections = probe.fromEquirectangular(assets.environment);
      probe.dispose();
    } else {
      this.reflections = hangarReflections(this.renderer, this.qualityName);
    }
    s.environment = this.reflections.texture;
    s.environmentRotation.y = -0.48;
    s.environmentIntensity = assets.environment ? 0.52 : 0.62;
    s.add(new THREE.HemisphereLight('#e8edf1', '#827a71', 0.22));
    const sun = new THREE.DirectionalLight('#fff3de', 2.4);
    sun.position.copy(KEY_OFFSET);
    sun.castShadow = this.q.shadows;
    if (this.q.shadows) {
      sun.shadow.mapSize.set(this.q.shadowSize, this.q.shadowSize);
      const c = sun.shadow.camera;
      c.left = c.bottom = -SHADOW_SPAN / 2;
      c.right = c.top = SHADOW_SPAN / 2;
      c.near = 1;
      c.far = 66;
      sun.shadow.bias = -0.00022;
      sun.shadow.normalBias = 0.014;
      sun.shadow.radius = this.qualityName === 'high' ? 3 : 2.2;
    }
    s.add(sun);
    s.add(sun.target);
    this.sun = sun;
    const fill = new THREE.DirectionalLight('#d7e7fa', 0.41);
    fill.position.set(21, 11, 12);
    s.add(fill);

    const quality = this.qualityName;
    s.add(mergeStatic(buildFactory(quality, assets)));
    s.add(buildFloorDecals(this.tl));
    const aircraft = buildAircraft(quality);
    s.add(aircraft);
    s.add(buildWorkpieceBase(this.tl.workpiece));
    s.add(mergeStatic(buildWorkStand()));
    const actorPrimary = this.tl.actors[this.tl.primary];
    this.kioskScreen = new KioskScreen({ soi: this.tl.soi, title: this.tl.subtitle, mechanic: actorPrimary.name, bemsid: actorPrimary.bemsid });
    const kiosk = buildKiosk(this.kioskScreen.texture);
    s.add(kiosk.group);
    s.add(mergeStatic(buildCrib(assets.cabinet)));
    s.add(mergeStatic(buildBench(assets.cart)));
    if (this.tl.props.panel) s.add(mergeStatic(buildPanelRack()));
    this.qaScreen = new QAScreen();
    s.add(buildQADesk(this.qaScreen.texture));
    if (this.tl.actors.orange) s.add(mergeStatic(buildNeighbourJob()));

    // People
    this.characters = {};
    for (const [id, a] of Object.entries(this.tl.actors)) {
      const c = new Character(a, { quality, asset: assets.actors[id] });
      c.groundUnder = (p) => groundHeight(p.x, p.z);
      this.characters[id] = c;
      s.add(c.group);
    }
    this.footShadows = buildActorContactShadows(Object.keys(this.characters));
    s.add(this.footShadows.mesh);
    // Tools / handled items
    this.tools = {};
    for (const [id, p] of Object.entries(this.tl.props)) {
      const mesh = buildTool(p.kind);
      this.tools[id] = mesh;
      s.add(mesh);
    }
    this.workpiece = new Workpiece(this.tl);
    s.add(this.workpiece.group);

    // QA desk screen shows a new request from the QA call until QA sets off.
    this.qaRequests = [];
    const qaSegs = this.tl.actors.qa ? this.tl.actors.qa.segs : [];
    for (const ev of this.tl.screen) {
      if (ev.state !== 'qa-sent') continue;
      const leave = qaSegs.find((g) => g.kind === 'walk' && g.t0 >= ev.t - 0.01);
      this.qaRequests.push({ t0: ev.t, t1: leave ? leave.t0 : ev.t + 30, label: ev.label });
    }
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.invalidateFrame();
  }

  /** Update everything for time t (seconds of study time; negative during the pre-roll). */
  setTime(t) {
    if (!this.samples || t !== this.t) {
      this.t = t;
      const samples = {};
      for (const [id, c] of Object.entries(this.characters)) {
        const s = samplePose(this.tl, id, t);
        samples[id] = s;
        c.update(s);
      }
      this.samples = samples;
      this.footShadows.update(samples);
      this.updateTools(t);
      this.workpiece.update(t);
      this.updateScreens(t);
    }
    this.director.update(t);
    // Keep the shadow frustum centered on what the camera is looking at.
    if (this.q.shadows) {
      const tg = this.director.controls.target;
      const snap = SHADOW_SPAN / this.q.shadowSize;
      const cx = Math.round(tg.x / snap) * snap, cz = Math.round(tg.z / snap) * snap;
      this.sun.target.position.set(cx, 0, cz);
      this.sun.position.copy(this.sun.target.position).add(KEY_OFFSET);
    }
  }

  updateTools(t) {
    const tl = this.tl;
    const order = Object.keys(this.tools).sort((a, b) => (a === 'tote' ? -1 : b === 'tote' ? 1 : 0));
    for (const id of order) {
      const mesh = this.tools[id];
      const st = propState(tl, id, t);
      mesh.visible = true;
      const rest = mesh.userData.rest || { y: 0 };
      const beam = mesh.getObjectByName('beam');
      if (beam) beam.visible = false;
      if (!st || st.mode === 'pouch' || st.mode === 'hidden') { mesh.visible = false; continue; }
      if (st.mode === 'at') {
        mesh.position.set(st.pos.x, st.pos.y + rest.y, st.pos.z);
        mesh.rotation.set(rest.rx || 0, st.rotY || 0, rest.rz || 0, 'YXZ');
      } else if (st.mode === 'hand') {
        const c = this.characters[st.actor];
        const h = c.hands[st.hand];
        const s = this.samples[st.actor];
        if (id === 'tote') {
          mesh.position.copy(h.pos).add(new THREE.Vector3(0, -0.01, 0));
          mesh.rotation.set(0, s.yaw + Math.PI / 2, 0);
        } else if (mesh.name === 'tool:tablet') {
          // Screen (+Y) faces the holder's head; the long edge points up.
          const n = c.headPos.clone().sub(h.pos).normalize();
          const z = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
          const x = new THREE.Vector3().crossVectors(n, z);
          mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, n, z));
          mesh.position.copy(h.pos);
        } else {
          mesh.position.copy(h.pos);
          mesh.quaternion.copy(h.quat);
          if (beam) beam.visible = true;
        }
      } else if (st.mode === 'in') {
        const box = this.tools[st.container];
        const slot = toteSlots[st.slot % toteSlots.length];
        const local = new THREE.Vector3(slot.x * 1.4, box.userData.floor + 0.06 + slot.y, slot.z);
        mesh.position.copy(local.applyMatrix4(box.matrixWorld));
        mesh.quaternion.copy(box.quaternion);
        mesh.rotateY(Math.PI / 2);
      } else if (st.mode === 'carry' || st.mode === 'frame' || st.mode === 'install') {
        const fr = panelFrame(tl, t);
        const m = new THREE.Matrix4().makeBasis(
          new THREE.Vector3(fr.right.x, fr.right.y, fr.right.z),
          new THREE.Vector3(fr.up.x, fr.up.y, fr.up.z),
          new THREE.Vector3(fr.n.x, fr.n.y, fr.n.z),
        );
        mesh.quaternion.setFromRotationMatrix(m);
        mesh.position.set(fr.o.x, fr.o.y, fr.o.z);
      }
      mesh.updateMatrixWorld();
    }
  }

  updateScreens(t) {
    const ev = this.tl.screen;
    let cur = ev[0];
    let next = null;
    for (let i = 0; i < ev.length; i++) { if (ev[i].t <= t) { cur = ev[i]; next = ev[i + 1] || null; } }
    const p = next ? (t - cur.t) / Math.max(0.1, next.t - cur.t) : 1;
    this.kioskScreen.set(cur.state, cur.label, cur.state === 'qa-form' ? p : 0);
    const req = this.qaRequests.find((r) => t >= r.t0 && t < r.t1);
    this.qaScreen.set(req ? 'request' : 'idle', req ? req.label : '', req ? Math.floor(t * 2) % 2 === 0 : false);
  }

  render() {
    // A paused scene keeps its last image until time, camera, lighting or canvas size changes.
    this.camera.updateMatrixWorld();
    const { matrixWorld } = this.camera;
    const lightTarget = this.sun.target.position;
    const last = this.lastFrame;
    if (last.t === this.t && last.view.equals(matrixWorld) && last.lightTarget.equals(lightTarget)) return;
    this.renderer.render(this.scene, this.camera);
    last.t = this.t;
    last.view.copy(matrixWorld);
    last.lightTarget.copy(lightTarget);
  }

  /** Screen position (CSS px, relative to the canvas) of a world point; null if behind camera. */
  project(p, out = { x: 0, y: 0, visible: false }) {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.camera);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    out.x = (v.x * 0.5 + 0.5) * w;
    out.y = (-v.y * 0.5 + 0.5) * h;
    out.visible = v.z > -1 && v.z < 1;
    return out;
  }

  headOf(id) {
    const c = this.characters[id];
    return c ? c.headPos : null;
  }

  dispose() {
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextrestored', this.invalidateFrame);
    this.director.controls.dispose();
    const materials = new Set();
    const textures = new Set();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.skeleton) o.skeleton.dispose();
      if (o.material) for (const material of [].concat(o.material)) materials.add(material);
    });
    for (const material of materials) {
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      material.dispose();
    }
    for (const texture of textures) texture.dispose();
    this.sun?.shadow.dispose();
    this.reflections?.dispose();
    this.renderer.dispose();
  }
}

/** Merge a static group's meshes by material (and shadow flags) to cut draw calls. */
export function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const buckets = new Map();
  const keep = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (o.isInstancedMesh || o.userData.keep || Array.isArray(o.material) || (o.material.map && o.material.map.isCanvasTexture && o.material.transparent)) { keep.push(o); return; }
    const key = `${o.material.uuid}|${o.castShadow}|${o.receiveShadow}`;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, receive: o.receiveShadow, geos: [] });
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((g.attributes.position.count) * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    buckets.get(key).geos.push(g);
  });
  const out = new THREE.Group();
  out.name = `${group.name}:merged`;
  for (const b of buckets.values()) {
    const geo = mergeGeometries(b.geos, false);
    if (!geo) continue;
    const m = new THREE.Mesh(geo, b.mat);
    m.castShadow = b.cast;
    m.receiveShadow = b.receive;
    out.add(m);
  }
  for (const o of keep) {
    const m = o.clone();
    o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    out.add(m);
  }
  return out;
}

export { FIX };
