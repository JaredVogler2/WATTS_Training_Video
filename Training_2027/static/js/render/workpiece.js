/**
 * Workpiece state on the aircraft skin as a pure function of time: holes appear as they are
 * drilled, Hi-Lok pins and collars (or panel screws) run down, sealant domes grow and dull as
 * they cure, and QA tags are stuck on after each inspection. Drilling throws a little swarf.
 */
import * as THREE from '../../vendor/three.min.js';
import { mergeGeometries } from '../../vendor/three.min.js';
import { std } from './materials.js';
import { WORKPIECES, holePoint, fastenerOffset, fuselageArcPoint } from '../core/layout.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const prog = (iv, t) => (iv ? clamp01((t - iv[0]) / Math.max(1e-6, iv[1] - iv[0])) : 0);
const Z = new THREE.Vector3(0, 0, 1);

function boreFinish() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d');
  const finish = c.createRadialGradient(30, 29, 3, 32, 32, 32);
  for (const [at, color] of [
    [0, '#111416'], [0.6, '#222524'], [0.78, '#373936'],
    [0.88, '#a5a59c'], [0.95, '#b5b6a9'], [1, '#464b44'],
  ]) finish.addColorStop(at, color);
  c.fillStyle = finish;
  c.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.68, metalness: 0.25 });
}

function inspectionTag(kind) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const c = canvas.getContext('2d');
  const reject = kind === 'reject';
  c.fillStyle = reject ? '#a52f2a' : '#17633f';
  c.fillRect(0, 0, 512, 160);
  const stock = c.createLinearGradient(12, 12, 480, 144);
  stock.addColorStop(0, reject ? '#fff0e7' : '#eef4df');
  stock.addColorStop(1, reject ? '#f4d5cf' : '#d5e7cc');
  c.fillStyle = stock;
  c.fillRect(10, 10, 492, 140);
  c.fillStyle = reject ? '#8f2422' : '#145633';
  c.fillRect(17, 17, 18, 126);
  c.font = 'bold 25px Arial, sans-serif';
  c.fillText('QUALITY INSPECTION', 55, 49);
  c.font = 'bold 71px Arial, sans-serif';
  c.fillText(reject ? '✖ REJECT' : kind === 'final' ? '✔ FINAL OK' : '✔ IPI OK', 55, 124);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false });
}

function fastenerProfile(points, segments) {
  return new THREE.LatheGeometry(points.map(([radius, depth]) => new THREE.Vector2(radius, depth)), segments).rotateX(Math.PI / 2);
}

export class Workpiece {
  constructor(tl) {
    this.tl = tl;
    this.wpId = tl.workpiece;
    this.wp = WORKPIECES[this.wpId];
    this.group = new THREE.Group();
    this.group.name = 'workpiece';
    if (!this.wp) return;
    const isPanel = this.wp.kind === 'panel';
    const out0 = isPanel ? 0.02 : 0.0065; // skin surface (or panel face) offset
    this.out0 = out0;
    const holeMat = boreFinish();
    const pinMat = std('#ced3d3', { roughness: 0.29, metalness: 0.85 });
    const collarMat = std('#ba9b42', { roughness: 0.32, metalness: 0.78 });
    const screwMat = std('#b8bebc', { roughness: 0.26, metalness: 0.83 });
    this.sealMat = new THREE.MeshStandardMaterial({ color: '#7d7768', roughness: 0.15, metalness: 0.0, envMapIntensity: 1.18 });
    const holeGeo = new THREE.CircleGeometry(1, 24);
    const pinGeo = fastenerProfile([[0, 0], [0.0065, 0], [0.0065, 0.0205], [0.0049, 0.024], [0, 0.024]], 16);
    const collarGeo = fastenerProfile([[0, -0.005], [0.0115, -0.005], [0.0125, -0.004], [0.0125, 0.0029], [0.0101, 0.005], [0, 0.005]], 6);
    const screwGeo = fastenerProfile([[0, -0.0035], [0.012, -0.0035], [0.015, -0.001], [0.0135, 0.0025], [0.011, 0.0035], [0, 0.0035]], 24);
    const slotGeo = mergeGeometries([
      new THREE.BoxGeometry(0.019, 0.003, 0.001),
      new THREE.BoxGeometry(0.017, 0.003, 0.001).rotateZ(Math.PI / 2),
    ]);
    const sealGeo = new THREE.SphereGeometry(0.022, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
    const sealSurface = sealGeo.attributes.position;
    for (let i = 0; i < sealSurface.count; i++) {
      const x = sealSurface.getX(i), y = sealSurface.getY(i), z = sealSurface.getZ(i);
      const ripple = 1 + Math.sin(x * 310 + y * 430) * Math.cos(x * 127 - y * 225) * 0.045;
      sealSurface.setXYZ(i, x * ripple, y * ripple, z * ripple);
    }
    sealGeo.computeVertexNormals();
    this.items = this.wp.holes.map((h, i) => {
      const p = holePoint(this.wpId, i, out0);
      const n = new THREE.Vector3(p.n.x, p.n.y, p.n.z);
      const q = new THREE.Quaternion().setFromUnitVectors(Z, n);
      const base = new THREE.Vector3(p.x, p.y, p.z);
      const mk = (geo, mat, cast = false) => {
        const m = new THREE.Mesh(geo, mat);
        m.quaternion.copy(q);
        m.position.copy(base);
        m.castShadow = cast;
        m.visible = false;
        this.group.add(m);
        return m;
      };
      const hole = mk(holeGeo, holeMat);
      hole.position.addScaledVector(n, 0.0004);
      const item = { i, base, n, q, hole, state: tl.work.holes[i] || {} };
      if (isPanel) {
        item.pin = mk(screwGeo, screwMat, true);
        item.slot = mk(slotGeo, std('#303638', { roughness: 0.76, metalness: 0.27 }));
      } else {
        item.pilot = mk(slotGeo, std('#2b3330', { roughness: 0.7 }));
        item.pilot.position.addScaledVector(n, 0.00065);
        item.pin = mk(pinGeo, pinMat, true);
        item.collar = mk(collarGeo, collarMat, true);
      }
      item.seal = mk(sealGeo, this.sealMat, false);
      return item;
    });
    // Swarf (drill chips): one small point cloud reused for whichever hole is being drilled.
    const n = 40;
    this.chipSeeds = Array.from({ length: n }, (_, k) => [Math.sin(k * 12.9898) * 43758.5453 % 1, Math.sin(k * 78.233) * 12543.1 % 1, Math.sin(k * 3.1) * 9154.7 % 1].map((v) => Math.abs(v)));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    this.chips = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#d8dde3', size: 0.006, sizeAttenuation: true, transparent: true, opacity: 0.95 }));
    this.chips.frustumCulled = false;
    this.chips.visible = false;
    this.group.add(this.chips);

    // QA tags: accept/final (green) near the end of the work; reject (red) at the bad hole.
    this.tags = tl.tags.map((tag, k) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.05), inspectionTag(tag.kind));
      let p;
      if (tag.kind === 'reject' && tag.hole != null) {
        const h = this.wp.holes[tag.hole];
        p = fuselageArcPoint(this.wp.cx + h.u, this.wp.cy, h.v - 0.07, out0 + 0.002);
      } else {
        const right = isPanel ? this.wp.w / 2 + 0.12 : this.wp.len / 2 + 0.11;
        p = fuselageArcPoint(this.wp.cx + right, this.wp.cy, (k % 2) * 0.06 - 0.02, 0.004);
      }
      mesh.position.set(p.x, p.y, p.z);
      mesh.quaternion.setFromUnitVectors(Z, new THREE.Vector3(p.n.x, p.n.y, p.n.z));
      mesh.visible = false;
      this.group.add(mesh);
      // A reject tag comes off when the next accept tag goes on.
      const until = tag.kind === 'reject' ? (tl.tags.find((x) => x.t > tag.t && x.kind !== 'reject') || { t: Infinity }).t : Infinity;
      return { tag, mesh, until };
    });
  }

  update(t) {
    if (!this.wp) return;
    const cure = this.tl.work.cure;
    const cured = cure ? clamp01((t - cure.t0) / (cure.t1 - cure.t0)) : 0;
    this.sealMat.roughness = 0.12 + cured * 0.68;
    this.sealMat.color.setRGB(0.49 - cured * 0.06, 0.465 - cured * 0.05, 0.41 - cured * 0.05);
    let chipsAt = null;
    let chipU = 0;
    for (const it of this.items) {
      const s = it.state;
      // Hole
      const dp = prog(s.drill, t);
      const rp = prog(s.ream, t);
      const holeOn = s.drill && t >= s.drill[0];
      it.hole.visible = !!holeOn;
      if (it.pilot) it.pilot.visible = !holeOn;
      const r = 0.0095 * (0.2 + 0.8 * dp) + 0.0025 * rp;
      it.hole.scale.setScalar(Math.max(0.0005, r));
      if (s.drill && t > s.drill[0] && t < s.drill[1]) { chipsAt = it; chipU = dp; }
      if (s.ream && t > s.ream[0] && t < s.ream[1]) { chipsAt = it; chipU = rp; }

      // Fastener (first install, possibly bad, possibly removed; then the oversize replacement)
      const removed = s.remove && t >= s.remove[1];
      const removing = s.remove && t >= s.remove[0] && t < s.remove[1] ? prog(s.remove, t) : 0;
      const first = s.pin != null && t >= s.pin && !removed;
      const second = s.pin2 != null && t >= s.pin2;
      const on = first || second;
      const collarIv = second ? s.collar2 : s.collar;
      const cp = prog(collarIv, t);
      const big = second ? 1.18 : 1;
      it.pin.visible = on;
      if (it.slot) it.slot.visible = on;
      if (it.collar) it.collar.visible = on && !!collarIv && t >= collarIv[0];
      if (on) {
        const bad = first && s.bad;
        if (it.collar) {
          // Hi-Lok: pin protrudes, collar spins down from the tip to the skin.
          it.pin.scale.set(big, big, 1);
          it.pin.position.copy(it.base).addScaledVector(it.n, -0.004 + removing * 0.02);
          const stop = bad ? 0.55 : 1;
          const outC = fastenerOffset(false, cp, bad) + removing * 0.03;
          it.collar.position.copy(it.base).addScaledVector(it.n, outC);
          it.collar.quaternion.copy(it.q);
          it.collar.rotateZ(cp * 18);
          if (bad && cp >= stop) it.collar.rotateX(0.32);
          it.collar.scale.setScalar(big * (1 - removing * 0.6));
        } else {
          // Panel screw: head drives down while turning.
          const outS = fastenerOffset(true, cp);
          it.pin.position.copy(it.base).addScaledVector(it.n, outS);
          it.slot.position.copy(it.base).addScaledVector(it.n, outS + 0.0035);
          it.slot.quaternion.copy(it.q);
          it.slot.rotateZ(cp * 14);
        }
      }
      // Sealant dome
      const sp = prog(s.seal, t);
      it.seal.visible = !!s.seal && t >= s.seal[0] && on;
      if (it.seal.visible) {
        const g = 0.25 + 0.75 * sp;
        it.seal.scale.set(g, g, g * 0.75);
        it.seal.position.copy(it.base).addScaledVector(it.n, -0.001);
      }
    }
    // Swarf
    this.chips.visible = !!chipsAt;
    if (chipsAt) {
      const pos = this.chips.geometry.attributes.position;
      const tc = t * 3;
      for (let k = 0; k < this.chipSeeds.length; k++) {
        const [a, b, c] = this.chipSeeds[k];
        const life = (tc + a) % 1;
        const spread = 0.02 + life * 0.09;
        const x = chipsAt.base.x + (b - 0.5) * spread * 1.6;
        const y = chipsAt.base.y - life * life * 0.12 + (c - 0.5) * 0.01;
        const z = chipsAt.base.z + chipsAt.n.z * (0.01 + life * 0.05) + (c - 0.5) * spread;
        pos.setXYZ(k, x, y, z);
      }
      pos.needsUpdate = true;
      this.chips.material.opacity = 0.9 * Math.sin(Math.PI * Math.min(1, chipU * 1.05));
    }
    for (const tg of this.tags) tg.mesh.visible = t >= tg.tag.t && t < tg.until;
  }

  /** World point at the center of the work (for cameras). */
  center() {
    if (!this.wp) return new THREE.Vector3(-14.6, 2.9, 2.8);
    const p = fuselageArcPoint(this.wp.cx, this.wp.cy, 0, 0);
    return new THREE.Vector3(p.x, p.y, p.z);
  }
}
