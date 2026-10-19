/**
 * Procedural widebody airliner sitting on assembly cradles: fuselage with nose and upswept tail
 * cone, swept wings with raked tips, high-bypass engines, vertical and horizontal tails.
 * Proportions follow a generic 787-class twin; no livery or logos.
 */
import * as THREE from '../../vendor/three.min.js';
import { std, MAT, fuselageTexture } from './materials.js';
import { FUSELAGE, WORKPIECES, fuselageArcPoint } from '../core/layout.js';

const R = FUSELAGE.r;
const YC = FUSELAGE.yc;
const X0 = FUSELAGE.xNose;
const X1 = FUSELAGE.xTail;

/** Fuselage radius and centre height along x (nose ellipse, constant section, tail cone). */
export function fuselageSection(x) {
  const noseLen = 6.5;
  const tailStart = 11.5;
  if (x <= X0) return { r: 0.02, yc: YC - 0.55 };
  if (x < X0 + noseLen) {
    const u = (x - X0) / noseLen;
    const r = R * Math.pow(Math.sin((u * Math.PI) / 2), 0.62);
    return { r: Math.max(0.02, r), yc: YC - 0.55 * Math.pow(1 - u, 1.6) };
  }
  if (x <= tailStart) return { r: R, yc: YC };
  const u = Math.min(1, (x - tailStart) / (X1 - tailStart));
  const r = R * (1 - 0.86 * Math.pow(u, 1.35));
  return { r: Math.max(0.12, r), yc: YC + 1.6 * Math.pow(u, 1.6) };
}

function fuselageGeometry() {
  const nx = 120;
  const nt = 64;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= nx; i++) {
    const x = X0 + ((X1 - X0) * i) / nx;
    const { r, yc } = fuselageSection(x);
    for (let j = 0; j <= nt; j++) {
      const th = (j / nt) * Math.PI * 2;
      pos.push(x, yc + r * Math.cos(th), r * Math.sin(th));
      uv.push((x - X0) / (X1 - X0) * 4, j / nt);
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nt; j++) {
      const a = i * (nt + 1) + j, b = a + nt + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  // Caps
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Extruded airfoil surface between spanwise stations. */
function liftingSurface(stations, { thickness = 0.12, vertical = false } = {}) {
  const m = 26;
  const pos = [];
  const idx = [];
  const uv = [];
  const foil = [];
  for (let k = 0; k <= m; k++) {
    // cosine spacing round the section: upper surface 0..m/2, lower m/2..m
    const a = (k / m) * Math.PI * 2;
    const xc = 0.5 + 0.5 * Math.cos(a); // 1 → 0 → 1
    const yt = 5 * thickness * (0.2969 * Math.sqrt(xc) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ** 3 - 0.1036 * xc ** 4);
    foil.push([1 - xc, (a < Math.PI ? 1 : -1) * yt * (a < Math.PI ? 1 : 0.7)]);
  }
  stations.forEach((s, i) => {
    for (let k = 0; k <= m; k++) {
      const [fx, fy] = foil[k];
      const x = s.le + fx * s.chord;
      const t = fy * s.chord * (s.tScale ?? 1);
      if (vertical) pos.push(x, s.y, s.z + t);
      else pos.push(x, s.y + t, s.z);
      uv.push(fx, i / (stations.length - 1));
    }
  });
  for (let i = 0; i < stations.length - 1; i++) {
    for (let k = 0; k < m; k++) {
      const a = i * (m + 1) + k, b = a + m + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function wingStations(side) {
  const sweep = Math.tan(THREE.MathUtils.degToRad(31));
  const dihedral = Math.tan(THREE.MathUtils.degToRad(6));
  const out = [];
  const zRoot = 1.2;
  const span = 29.0;
  for (let i = 0; i <= 14; i++) {
    const s = i / 14;
    const z = zRoot + s * span;
    const kink = Math.min(s, 0.32) / 0.32;
    const chord = s < 0.32 ? 10.5 - kink * 4.2 : 6.3 - ((s - 0.32) / 0.68) * 4.4;
    const rake = s > 0.9 ? ((s - 0.9) / 0.1) ** 2 * 2.2 : 0;
    out.push({ le: -3.4 + (z - zRoot) * sweep + rake, chord: chord - rake * 0.6, y: 2.25 + (z - zRoot) * dihedral, z: side * z, tScale: 1 - s * 0.35 });
  }
  return out;
}

function nacelle() {
  const g = new THREE.Group();
  const pts = [];
  const prof = [[0, 1.1], [0.15, 1.36], [0.6, 1.42], [2.6, 1.38], [4.2, 1.16], [5.4, 0.86], [6.2, 0.62]];
  for (const [x, r] of prof) pts.push(new THREE.Vector2(r, x));
  const shell = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), std('#eef0f2', { roughness: 0.3, side: THREE.DoubleSide }));
  shell.rotation.z = -Math.PI / 2;
  g.add(shell);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.12, 12, 40), MAT.aluminium());
  lip.rotation.y = Math.PI / 2;
  lip.position.x = 0.05;
  g.add(lip);
  const fan = new THREE.Mesh(new THREE.CircleGeometry(1.15, 40), std('#20262e', { roughness: 0.4, metalness: 0.6 }));
  fan.rotation.y = -Math.PI / 2;
  fan.position.x = 0.45;
  g.add(fan);
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.7, 24), MAT.chrome());
  spinner.rotation.z = Math.PI / 2;
  spinner.position.x = 0.3;
  g.add(spinner);
  const core = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.6, 24), std('#9097a0', { metalness: 0.6, roughness: 0.4 }));
  core.rotation.z = -Math.PI / 2;
  core.position.x = 6.8;
  g.add(core);
  return g;
}

export function buildAircraft() {
  const g = new THREE.Group();
  g.name = 'aircraft';
  const skin = new THREE.MeshStandardMaterial({ map: fuselageTexture(), roughness: 0.32, metalness: 0.05, color: '#ffffff' });
  const fus = new THREE.Mesh(fuselageGeometry(), skin);
  fus.castShadow = true;
  fus.receiveShadow = true;
  fus.name = 'fuselage';
  g.add(fus);

  // Windows (both sides) and cockpit glazing.
  const winGeo = new THREE.BoxGeometry(0.26, 0.42, 0.05);
  const winMat = std('#1e2a38', { roughness: 0.15, metalness: 0.5 });
  const wins = [];
  for (let x = -22.5; x < 10.5; x += 0.92) {
    if (Math.abs(x + 21) < 0.8 || Math.abs(x + 4.5) < 0.8 || Math.abs(x - 8.5) < 0.8) continue; // doors
    wins.push(x);
  }
  const inst = new THREE.InstancedMesh(winGeo, winMat, wins.length * 2);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  let k = 0;
  for (const x of wins) for (const side of [1, -1]) {
    const th = Math.acos(0.7 / R);
    const p = new THREE.Vector3(x, YC + R * Math.cos(th), side * R * Math.sin(th));
    const n = new THREE.Vector3(0, Math.cos(th), side * Math.sin(th));
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    m4.compose(p.addScaledVector(n, 0.005), q, new THREE.Vector3(1, 1, 1));
    inst.setMatrixAt(k++, m4);
  }
  g.add(inst);
  // Doors (outlines as thin dark frames)
  const doorMat = std('#9aa3ad', { roughness: 0.4 });
  for (const x of [-21, -4.5, 8.5]) {
    for (const side of [1]) {
      const frame = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.03, 6, 4), doorMat);
      const th = Math.acos(0.25 / R);
      frame.position.set(x, YC + 0.25, side * (R * Math.sin(th) + 0.01));
      frame.rotation.set(0, 0, Math.PI / 4);
      frame.scale.set(1.0, 1.45, 1);
      g.add(frame);
    }
  }
  // Cockpit glazing: a curved dark band wrapped over the nose.
  g.add(noseGlazing());

  // Wings with engines.
  const wingMat = std('#e8ebee', { roughness: 0.35, side: THREE.DoubleSide });
  for (const side of [1, -1]) {
    const w = new THREE.Mesh(liftingSurface(wingStations(side), { thickness: 0.13 }), wingMat);
    w.castShadow = true;
    w.receiveShadow = true;
    g.add(w);
    const n = nacelle();
    const zEng = side * 9.4;
    const st = wingStations(side)[4];
    n.position.set(-3.4 + (Math.abs(zEng) - 1.2) * Math.tan(THREE.MathUtils.degToRad(31)) - 3.2, st.y - 1.25, zEng);
    n.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.add(n);
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.9, 0.34), wingMat);
    pylon.position.set(n.position.x + 3.2, st.y - 0.45, zEng);
    g.add(pylon);
  }
  // Belly fairing
  const fairing = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), std('#e3e6ea', { roughness: 0.4 }));
  fairing.scale.set(9, 1.0, 3.0);
  fairing.position.set(2.0, YC - R + 0.55, 0);
  g.add(fairing);

  // Tail surfaces
  const tailMat = std('#123a73', { roughness: 0.35 });
  const fin = [];
  for (let i = 0; i <= 8; i++) {
    const s = i / 8;
    fin.push({ le: 17.6 + s * 6.8, chord: 7.6 - s * 4.6, y: YC + 2.3 + s * 8.6, z: 0, tScale: 1 - s * 0.3 });
  }
  const finMesh = new THREE.Mesh(liftingSurface(fin, { thickness: 0.1, vertical: true }), tailMat);
  finMesh.castShadow = true;
  g.add(finMesh);
  for (const side of [1, -1]) {
    const st = [];
    for (let i = 0; i <= 8; i++) {
      const s = i / 8;
      const z = 0.8 + s * 8.6;
      st.push({ le: 20.0 + s * 5.0, chord: 5.4 - s * 3.6, y: YC + 1.15 + s * 0.6, z: side * z, tScale: 1 - s * 0.3 });
    }
    const hs = new THREE.Mesh(liftingSurface(st, { thickness: 0.1 }), wingMat);
    hs.castShadow = true;
    g.add(hs);
  }

  // Assembly cradles under the fuselage and wing jacks.
  const cradleMat = std('#4e5966', { roughness: 0.55, metalness: 0.35 });
  for (const x of [-25.0, -1.5, 13]) {
    const c = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 4.6), cradleMat);
    base.position.y = 0.125;
    c.add(base);
    for (const z of [-1.4, 1.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.0, 0.35), cradleMat);
      post.position.set(0, 0.6, z);
      c.add(post);
    }
    const saddle = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.06, R + 0.06, 0.9, 32, 1, true, Math.PI * 0.72, Math.PI * 0.56), std('#2f3640', { roughness: 0.8, side: THREE.DoubleSide }));
    saddle.rotation.z = Math.PI / 2;
    saddle.position.set(0, YC, 0);
    c.add(saddle);
    c.position.x = x;
    c.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(c);
  }
  for (const side of [1, -1]) {
    const jack = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 2.9, 12), cradleMat);
    jack.position.set(9.5, 1.45, side * 17);
    jack.castShadow = true;
    g.add(jack);
  }
  return g;
}

/** Wrap-around windscreen: a dark glossy band over the upper nose, just behind the radome. */
function noseGlazing() {
  const nx = 6, nt = 24;
  const pos = [], idx = [];
  const xa = X0 + 2.6, xb = X0 + 3.55;
  for (let i = 0; i <= nx; i++) {
    const x = xa + ((xb - xa) * i) / nx;
    const { r, yc } = fuselageSection(x);
    const half = 1.15 + 0.12 * (i / nx); // azimuth half-width (0 = top of the nose)
    for (let j = 0; j <= nt; j++) {
      const th = -half + (2 * half * j) / nt;
      const rr = r + 0.012;
      pos.push(x, yc + rr * Math.cos(th), rr * Math.sin(th));
    }
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nt; j++) {
    const a = i * (nt + 1) + j, b = a + nt + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, std('#1b2531', { roughness: 0.08, metalness: 0.6 }));
  m.name = 'glazing';
  return m;
}

/** Workpiece geometry on the skin: the splice strap or the access-panel opening. */
export function buildWorkpieceBase(wpId) {
  const wp = WORKPIECES[wpId];
  const g = new THREE.Group();
  if (!wp) return g;
  if (wp.kind === 'strap') {
    g.add(skinPatch(wp.cx, wp.cy, wp.len, wp.width, 0.006, MAT.primer(), 'strap'));
    // pilot marks
    const markMat = std('#2b3330', { roughness: 0.7 });
    for (const h of wp.holes) {
      const p = fuselageArcPoint(wp.cx + h.u, wp.cy, h.v, 0.0075);
      for (const rot of [0, Math.PI / 2]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.003, 0.0012), markMat);
        m.position.set(p.x, p.y, p.z);
        m.lookAt(p.x + p.n.x, p.y + p.n.y, p.z + p.n.z);
        m.rotateZ(rot);
        g.add(m);
      }
    }
  } else if (wp.kind === 'panel') {
    // Dark opening (cut-out) behind where the panel goes.
    g.add(skinPatch(wp.cx, wp.cy, wp.w - 0.08, wp.h - 0.08, 0.002, std('#1b1f24', { roughness: 0.9 }), 'opening'));
    // Doubler frame around the opening with nut-plate holes.
    g.add(skinPatch(wp.cx, wp.cy, wp.w + 0.08, wp.h + 0.08, 0.001, std('#c7cdd2', { roughness: 0.5, metalness: 0.4 }), 'frame'));
  }
  return g;
}

/** A curved patch on the fuselage skin (u along x, v along the arc). */
export function skinPatch(cx, cy, w, h, out, mat, name = '') {
  const nu = 8, nv = 10;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = -w / 2 + (w * i) / nu;
    const v = -h / 2 + (h * j) / nv;
    const p = fuselageArcPoint(cx + u, cy, v, out);
    pos.push(p.x, p.y, p.z);
    uv.push(i / nu, j / nv);
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * (nv + 1) + j, b = a + nv + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.receiveShadow = true;
  return m;
}
