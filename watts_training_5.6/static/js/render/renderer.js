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
import { buildWorkStand, buildKiosk, buildCrib, buildBench, buildPanelRack, buildQADesk, buildNeighborJob } from './fixtures.js';
import { makeAirLine } from './airLine.js';
import { buildTool, createDrillSpin } from './tools.js';
import { buildHandling, placeTool } from './handling.js';
import { Character } from './character.js';
import { Workpiece } from './workpiece.js';
import { KioskScreen, QAScreen } from './screens.js';
import { Director } from './camera.js';
import { KEY_OFFSET, lightShop } from './lighting.js';
import { loadSceneAssets } from './sceneAssets.js';
import { samplePose, propState, panelFrame } from '../core/poses.js';
import { FIX } from '../core/layout.js';

export const QUALITY = {
  low: { dpr: 1, pixels: 1024 * 640, shadows: false, shadowSize: 0, antialias: false },
  medium: { dpr: 1.5, pixels: 1920 * 1080, shadows: true, shadowSize: 2048, antialias: true },
  high: { dpr: 2, pixels: 2560 * 1440, shadows: true, shadowSize: 3072, antialias: true },
};

const SHADOW_SPAN = 24;

// Tote coordinates relative to the carry bar. Roll large grips onto their sides
// and tilt the long nozzle up out of the bin instead of through its end wall.
export const TOTE_POSES = {
  drill: [0.106, -0.158, 0.058, 0, -Math.PI / 2, -Math.PI / 2],
  driver: [0.101, -0.158, 0.073, 0, -Math.PI / 2, -Math.PI / 2],
  sealgun: [0.043, -0.018, 0.098, -0.8, -Math.PI / 2, -Math.PI / 2],
  bitcase: [-0.105, -0.181, -0.067],
  hikit: [-0.104, -0.089, -0.07],
  boltkit: [-0.104, -0.151, -0.07],
  wrench: [0.044, -0.062, -0.102, 0, Math.PI / 2, 0],
  cutter: [0.186, -0.066, 0.09, 0, -Math.PI / 2, -Math.PI / 2],
};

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
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = this.q.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#a2a7a8');
    this.scene.fog = new THREE.Fog('#9cacba', 10, 102);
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
   * later (sealant, QA tags, the flashlight beam, tools in a pouch) — so nothing
   * stalls mid-test. Shaders compile in parallel without blocking the page where the browser
   * supports it; then everything is drawn once into a single pixel, so the graphics driver's
   * own first-use work also happens now.
   */
  async prepare() {
    const includeDrill = Object.values(this.tl.props).some((p) => p.kind === 'drill');
    const assets = await loadSceneAssets(Object.keys(this.tl.actors), this.qualityName, includeDrill);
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
    // Initialize the comparison sampler before the first PCF draw.
    r.setScissorTest(true);
    r.setScissor(0, 0, 1, 1);
    try {
      r.render(this.scene, this.camera);
    } finally {
      r.setScissorTest(false);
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
    s.environmentIntensity = assets.environment ? 0.48 : 0.61;
    s.add(new THREE.HemisphereLight('#e2efff', '#b5a08b', 0.31));
    const sun = new THREE.DirectionalLight('#fff0d8', 3.05);
    sun.position.copy(KEY_OFFSET);
    sun.castShadow = this.q.shadows;
    if (this.q.shadows) {
      sun.shadow.mapSize.set(this.q.shadowSize, this.q.shadowSize);
      const c = sun.shadow.camera;
      c.left = c.bottom = -SHADOW_SPAN / 2;
      c.right = c.top = SHADOW_SPAN / 2;
      c.near = 1;
      c.far = 66;
      sun.shadow.bias = -0.00012;
      sun.shadow.normalBias = 0.009;
      sun.shadow.radius = this.qualityName === 'high' ? 4 : 2.8;
    }
    s.add(sun);
    s.add(sun.target);
    this.sun = sun;
    const fill = new THREE.DirectionalLight('#cee4ff', 0.96);
    fill.position.set(21, 15, -9);
    s.add(fill);

    const quality = this.qualityName;
    // Draw opaque foreground meshes first. Early depth testing can then skip
    // shading the hangar walls, floor and fuselage behind people and fixtures.
    const factory = mergeStatic(buildFactory(quality, assets));
    factory.renderOrder = 3;
    s.add(factory);
    s.add(buildFloorDecals(this.tl, !!assets.slab));
    const aircraft = buildAircraft(quality);
    s.add(aircraft);
    s.add(mergeStatic(buildWorkpieceBase(this.tl.workpiece)));
    s.add(mergeStatic(buildWorkStand()));
    const actorPrimary = this.tl.actors[this.tl.primary];
    this.kioskScreen = new KioskScreen({ soi: this.tl.soi, title: this.tl.subtitle, mechanic: actorPrimary.name, bemsid: actorPrimary.bemsid });
    const kiosk = buildKiosk(this.kioskScreen.texture);
    s.add(mergeStatic(kiosk.group));
    s.add(mergeStatic(buildCrib(assets.cabinet, { offline: this.offline })));
    s.add(mergeStatic(buildBench(assets.cart)));
    if (this.tl.props.panel) s.add(mergeStatic(buildPanelRack()));
    this.qaScreen = new QAScreen();
    s.add(mergeStatic(buildQADesk(this.qaScreen.texture)));
    if (this.tl.actors.orange) s.add(mergeStatic(buildNeighborJob()));

    // People
    this.characters = {};
    for (const [id, a] of Object.entries(this.tl.actors)) {
      const c = new Character(a, { quality, asset: assets.actors[id] });
      this.characters[id] = c;
      s.add(c.group);
    }
    this.footShadows = buildActorContactShadows(Object.keys(this.characters));
    s.add(this.footShadows.mesh);
    // Tools / handled items
    this.tools = {};
    for (const [id, p] of Object.entries(this.tl.props)) {
      const model = buildTool(p.kind, assets.drill);
      const mesh = mergeStatic(model);
      mesh.name = model.name;
      mesh.userData = model.userData;
      this.tools[id] = mesh;
      s.add(mesh);
    }
    // A tool in the tote uses the tote transform from this same sample.
    this.toolOrder = Object.keys(this.tools).sort((a, b) => Number(b === 'tote') - Number(a === 'tote'));
    if (this.tools.drill && !this.offline) {
      this.line = makeAirLine();
      s.add(this.line.hose);
      this.connected = this.tl.actors[this.tl.primary].segs.filter(seg =>
        seg.pose === 'setup' || seg.pose === 'drill' || (seg.pose === 'rework' && seg.params.tool === 'drill'));
    }
    this.spinDrill = createDrillSpin(this.tools.drill, this.tl.loops);
    this.stageHandling = buildHandling(this.tl, this.tools, TOTE_POSES);
    this.workpiece = new Workpiece(this.tl);
    s.add(this.workpiece.group);
    this.slabMap = assets.slab;
    this.updateLighting = lightShop(s, this.characters, this.slabMap, this.tools.flashlight);

    // QA desk screen shows a new request from the QA call until QA sets off.
    this.qaRequests = [];
    const qaSegs = this.tl.actors.qa ? this.tl.actors.qa.segs : [];
    for (const ev of this.tl.screen) {
      if (ev.state !== 'qa-sent') continue;
      const leave = qaSegs.find((g) => g.kind === 'walk' && g.t0 >= ev.t - 0.01);
      this.qaRequests.push({ t0: ev.t, t1: leave ? leave.t0 : ev.t + 30, label: ev.label });
    }
  }

  resize(w, h, scale = 1) {
    // Avoid multiplying a laptop's native pixels by the OS scaling factor again.
    const ratio = Math.min(window.devicePixelRatio || 1, this.q.dpr, Math.sqrt(this.q.pixels / (w * h))) * scale;
    this.renderer.setDrawingBufferSize(w, h, ratio);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.invalidateFrame();
  }

  /** Update everything for time t (seconds of study time; negative during the pre-roll). */
  setTime(t) {
    if (!this.samples || t !== this.t) {
      this.t = t;
      const samples = {};
      const held = {};
      const props = {};
      for (const id of this.toolOrder) {
        const st = propState(this.tl, id, t);
        props[id] = st;
        const handle = this.tools[id].userData.handle;
        if (st?.mode !== 'hand' || !handle) continue;
        held[st.actor] ??= {};
        held[st.actor][st.hand] = handle;
      }
      for (const [id, c] of Object.entries(this.characters)) {
        const s = samplePose(this.tl, id, t);
        this.stageHandling(s, id, t);
        samples[id] = s;
        c.update(s, held[id]);
        c.skin?.expression(t, s, c.b.head.quaternion, id);
      }
      this.samples = samples;
      this.footShadows.update(samples);
      this.updateTools(t, props);
      this.line?.update(this.tools.drill, props.drill?.mode === 'hand' && this.connected.some(seg => t >= seg.t0 && t < seg.t1));
      this.updateLighting();
      this.workpiece.update(t);
      this.updateScreens(t);
    }
    this.director.update(t);
    // Keep the shadow frustum centered on what the camera is looking at.
    if (this.q.shadows) {
      const tg = this.director.controls.target;
      const detail = this.closeView && tg.y > 2.2 && tg.z < 4.5;
      const span = detail ? 4 : SHADOW_SPAN;
      const sc = this.sun.shadow.camera;
      if (sc.right !== span / 2) {
        sc.right = sc.top = span / 2;
        sc.left = sc.bottom = -span / 2;
        sc.updateProjectionMatrix();
        this.sun.shadow.normalBias = detail ? 0.0018 : 0.009;
        this.sun.shadow.bias = detail ? -0.000035 : -0.00012;
      }
      const snap = span / this.q.shadowSize;
      const cx = Math.round(tg.x / snap) * snap, cz = Math.round(tg.z / snap) * snap;
      this.sun.target.position.set(cx, detail ? Math.round(tg.y / snap) * snap : 0, cz);
      this.sun.position.copy(this.sun.target.position).add(KEY_OFFSET);
    }
  }

  updateTools(t, props) {
    this.spinDrill?.(t);
    const tl = this.tl;
    for (const id of this.toolOrder) {
      const mesh = this.tools[id];
      const st = props[id];
      mesh.visible = true;
      if (!st || st.mode === 'pouch' || st.mode === 'hidden') { mesh.visible = false; continue; }
      if (st.mode === 'at') {
        placeTool(mesh, id, st);
      } else if (st.mode === 'hand') {
        const c = this.characters[st.actor];
        const h = c.hands[st.hand];
        const s = this.samples[st.actor];
        if (id === 'tote') {
          mesh.position.copy(h.pos).add(new THREE.Vector3(0, -0.01, 0));
          mesh.rotation.set(0, s.toteYaw ?? s.yaw + Math.PI / 2, 0);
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
        }
      } else if (st.mode === 'in') {
        const box = this.tools[st.container];
        const [x, y, z, rx = 0, ry = 0, rz = 0] = TOTE_POSES[tl.props[id].kind] || [0, -0.12, 0];
        mesh.position.set(x, y, z).applyMatrix4(box.matrixWorld);
        mesh.rotation.set(rx, ry, rz, 'YXZ');
        mesh.quaternion.premultiply(box.quaternion);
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
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry) o.geometry.dispose();
      if (o.skeleton) o.skeleton.dispose();
      if (o.material) for (const material of [].concat(o.material)) materials.add(material);
    });
    for (const material of materials) {
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      material.dispose();
    }
    for (const texture of textures) texture.dispose();
    this.slabMap?.dispose();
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
    // Draw detailed foreground objects before shading the slab behind them.
    if (b.mat.userData.slab) m.renderOrder = 2;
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
