/**
 * Workpiece state on the aircraft skin as a pure function of time: holes appear as they are
 * drilled, Hi-Lok pins and collars (or panel screws) run down, sealant domes grow and dull as
 * they cure, and QA tags are stuck on after each inspection. Drilling throws a little swarf.
 */
import * as THREE from '../../vendor/three.min.js';
import { std, labelTexture } from './materials.js';
import { WORKPIECES, holePoint, fuselageArcPoint } from '../core/layout.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const prog = (iv, t) => (iv ? clamp01((t - iv[0]) / Math.max(1e-6, iv[1] - iv[0])) : 0);
const Z = new THREE.Vector3(0, 0, 1);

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
    const holeMat = std('#141619', { roughness: 0.9 });
    const pinMat = std('#d9dde2', { roughness: 0.25, metalness: 0.9 });
    const collarMat = std('#c9a227', { roughness: 0.3, metalness: 0.85 });
    const screwMat = std('#b8bec6', { roughness: 0.3, metalness: 0.85 });
    this.sealMat = new THREE.MeshStandardMaterial({ color: '#7d7768', roughness: 0.15, metalness: 0.0 });
    const holeGeo = new THREE.CircleGeometry(1, 18);
    const pinGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.024, 12).rotateX(Math.PI / 2).translate(0, 0, 0.012);
    const collarGeo = new THREE.CylinderGeometry(0.0125, 0.0125, 0.01, 6).rotateX(Math.PI / 2);
    const screwGeo = new THREE.CylinderGeometry(0.0135, 0.015, 0.007, 16).rotateX(Math.PI / 2);
    const slotGeo = new THREE.BoxGeometry(0.02, 0.003, 0.002);
    const sealGeo = new THREE.SphereGeometry(0.022, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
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
        item.slot = mk(slotGeo, std('#40464d'));
      } else {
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
      const color = tag.kind === 'reject' ? '#C0392B' : '#1A7A4A';
      const text = tag.kind === 'reject' ? '✖ REJECT' : tag.kind === 'final' ? '✔ FINAL OK' : '✔ IPI OK';
      const mat = new THREE.MeshBasicMaterial({ map: labelTexture(text, { bg: color, w: 512, h: 160, font: 'bold 70px' }), toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.05), mat);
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
      if (it.collar) it.collar.visible = on && collarIv && t >= collarIv[0];
      if (on) {
        const bad = first && s.bad;
        if (it.collar) {
          // Hi-Lok: pin protrudes, collar spins down from the tip to the skin.
          it.pin.scale.set(big, big, 1);
          it.pin.position.copy(it.base).addScaledVector(it.n, -0.004 + removing * 0.02);
          const stop = bad ? 0.55 : 1;
          const travel = Math.min(cp, stop);
          const outC = 0.02 - travel * 0.0155 + removing * 0.03;
          it.collar.position.copy(it.base).addScaledVector(it.n, outC);
          it.collar.quaternion.copy(it.q);
          it.collar.rotateZ(cp * 18);
          if (bad && cp >= stop) it.collar.rotateX(0.32);
          it.collar.scale.setScalar(big * (1 - removing * 0.6));
        } else {
          // Panel screw: head drives down while turning.
          const outS = 0.016 - cp * 0.013;
          it.pin.position.copy(it.base).addScaledVector(it.n, outS);
          it.slot.position.copy(it.base).addScaledVector(it.n, outS + 0.0035);
          it.slot.quaternion.copy(it.q);
          it.slot.rotateZ(cp * 14);
        }
      }
      // Sealant dome
      const sp = prog(s.seal, t);
      it.seal.visible = s.seal && t >= s.seal[0] && on;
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
  centre() {
    if (!this.wp) return new THREE.Vector3(-14.6, 2.9, 2.8);
    const p = fuselageArcPoint(this.wp.cx, this.wp.cy, 0, 0);
    return new THREE.Vector3(p.x, p.y, p.z);
  }
}
