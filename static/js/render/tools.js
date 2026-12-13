/**
 * Hand tools and handled items. Each tool's origin is on its working axis, +Z is the working
 * direction (drill bit, nozzle, light beam) and +Y is up. `rest` describes how the tool sits
 * when put down on a shelf or the cart (height of the origin above the surface and a rotation).
 */
import * as THREE from '../../vendor/three.min.js';
import { RoundedBoxGeometry } from '../../vendor/three.min.js';
import { std, MAT } from './materials.js';
import { WORKPIECES, FUSELAGE } from '../core/layout.js';

const add = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  parent.add(m);
  return m;
};
const cylZ = (r0, r1, len, seg = 14) => new THREE.CylinderGeometry(r1, r0, len, seg).rotateX(Math.PI / 2);

function drill() {
  const g = new THREE.Group();
  add(g, cylZ(0.033, 0.03, 0.22), std('#aeb5bd', { metalness: 0.7, roughness: 0.3 }), 0, 0, 0.04);
  add(g, cylZ(0.02, 0.018, 0.035), MAT.darkSteel(), 0, 0, 0.165);
  add(g, cylZ(0.0035, 0.003, 0.06, 8), std('#2a2a2a', { metalness: 0.8, roughness: 0.3 }), 0, 0, 0.21);
  add(g, new RoundedBoxGeometry(0.034, 0.12, 0.045, 2, 0.01), std('#2c3138', { roughness: 0.6 }), 0, -0.065, -0.04, -0.25);
  add(g, cylZ(0.008, 0.008, 0.05, 8), std('#c62828'), 0, -0.13, -0.06, Math.PI / 2 - 0.25);
  g.userData.rest = { y: 0.135, rx: 0, rz: 0 };
  return g;
}

function driver() {
  const g = new THREE.Group();
  add(g, cylZ(0.034, 0.03, 0.2), std('#1d6d6d', { roughness: 0.45 }), 0, 0, 0.03);
  add(g, cylZ(0.016, 0.014, 0.05), MAT.chrome(), 0, 0, 0.16);
  add(g, cylZ(0.009, 0.009, 0.03, 6), MAT.darkSteel(), 0, 0, 0.2);
  add(g, new RoundedBoxGeometry(0.036, 0.13, 0.05, 2, 0.012), std('#1d1f23', { roughness: 0.6 }), 0, -0.07, -0.04, -0.2);
  add(g, new RoundedBoxGeometry(0.05, 0.05, 0.07, 2, 0.01), std('#1d1f23', { roughness: 0.6 }), 0, -0.14, -0.05);
  g.userData.rest = { y: 0.165, rx: 0, rz: 0 };
  return g;
}

function wrench() {
  const g = new THREE.Group();
  add(g, cylZ(0.006, 0.006, 0.12, 6), MAT.chrome(), 0, 0, 0.06);
  add(g, new RoundedBoxGeometry(0.03, 0.11, 0.028, 2, 0.008), std('#d32f2f', { roughness: 0.6 }), 0, -0.05, 0);
  g.userData.rest = { y: 0.016, rx: Math.PI / 2, rz: 0 };
  return g;
}

function cutter() {
  const g = new THREE.Group();
  add(g, cylZ(0.02, 0.016, 0.12), std('#303841', { metalness: 0.5, roughness: 0.4 }), 0, 0, 0.07);
  add(g, new THREE.BoxGeometry(0.03, 0.02, 0.03), MAT.chrome(), 0, 0, 0.145);
  add(g, new RoundedBoxGeometry(0.03, 0.1, 0.035, 2, 0.008), std('#f9a825', { roughness: 0.6 }), 0, -0.05, -0.01);
  g.userData.rest = { y: 0.02, rx: Math.PI / 2, rz: 0 };
  return g;
}

function sealgun() {
  const g = new THREE.Group();
  add(g, cylZ(0.026, 0.026, 0.22), std('#e9ecef', { roughness: 0.5 }), 0, 0.01, 0.05);
  add(g, cylZ(0.012, 0.0025, 0.14, 10), std('#f4f1e8', { roughness: 0.4, transparent: true, opacity: 0.85 }), 0, 0.01, 0.23);
  add(g, cylZ(0.005, 0.005, 0.12, 6), MAT.chrome(), 0, 0.01, -0.12);
  add(g, new RoundedBoxGeometry(0.03, 0.11, 0.04, 2, 0.01), std('#1f6fd1', { roughness: 0.5 }), 0, -0.06, -0.04, -0.2);
  add(g, new THREE.BoxGeometry(0.012, 0.06, 0.015), MAT.darkSteel(), 0, -0.04, 0.0, 0.3);
  g.userData.rest = { y: 0.12, rx: 0, rz: 0 };
  return g;
}

function flashlight() {
  const g = new THREE.Group();
  add(g, cylZ(0.016, 0.019, 0.18), std('#22262c', { roughness: 0.4, metalness: 0.5 }), 0, 0, 0.05);
  const lens = add(g, new THREE.CircleGeometry(0.017, 16), new THREE.MeshBasicMaterial({ color: '#fff7d6' }), 0, 0, 0.141);
  lens.castShadow = false;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.5, 24, 1, true).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    color: '#fff3c4', transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  cone.position.z = 0.39;
  cone.name = 'beam';
  g.add(cone);
  g.userData.rest = { y: 0.02, rx: 0, rz: Math.PI / 2 };
  return g;
}

function tablet() {
  const g = new THREE.Group();
  add(g, new RoundedBoxGeometry(0.2, 0.012, 0.27, 2, 0.006), std('#1d2127', { roughness: 0.4 }), 0, 0, 0.0);
  const scr = add(g, new THREE.PlaneGeometry(0.175, 0.24), new THREE.MeshBasicMaterial({ color: '#cfe0f5', toneMapped: false }), 0, 0.007, 0, -Math.PI / 2);
  scr.castShadow = false;
  scr.name = 'screen';
  g.userData.rest = { y: 0.006, rx: 0, rz: 0 };
  return g;
}

function tote() {
  const g = new THREE.Group();
  const mat = std('#1f5fbf', { roughness: 0.55 });
  const w = 0.48, h = 0.17, d = 0.32, t = 0.012, b = -0.23;
  add(g, new THREE.BoxGeometry(w, t, d), mat, 0, b + t / 2, 0);
  add(g, new THREE.BoxGeometry(w, h, t), mat, 0, b + h / 2, d / 2 - t / 2);
  add(g, new THREE.BoxGeometry(w, h, t), mat, 0, b + h / 2, -d / 2 + t / 2);
  add(g, new THREE.BoxGeometry(t, h, d), mat, w / 2 - t / 2, b + h / 2, 0);
  add(g, new THREE.BoxGeometry(t, h, d), mat, -w / 2 + t / 2, b + h / 2, 0);
  // carry handle (center bar)
  add(g, new THREE.BoxGeometry(t, 0.06, d - 0.02), mat, 0, b + h + 0.03 - 0.01, 0);
  add(g, cylZ(0.012, 0.012, d - 0.04, 8), std('#16457f'), 0, 0, 0);
  for (const z of [-d / 2 + 0.02, d / 2 - 0.02]) add(g, new THREE.BoxGeometry(0.02, 0.06, 0.02), mat, 0, -0.03, z);
  g.userData.rest = { y: -b, rx: 0, rz: 0 };
  g.userData.floor = b;
  return g;
}

function smallCase(color) {
  const g = new THREE.Group();
  add(g, new RoundedBoxGeometry(0.17, 0.04, 0.1, 2, 0.008), std(color, { roughness: 0.55 }), 0, 0, 0);
  add(g, new THREE.BoxGeometry(0.172, 0.003, 0.102), std('#111'), 0, 0.006, 0);
  g.userData.rest = { y: 0.02, rx: 0, rz: 0 };
  return g;
}

function kit(color) {
  const g = new THREE.Group();
  const mat = std(color, { roughness: 0.6 });
  add(g, new THREE.BoxGeometry(0.15, 0.012, 0.11), mat, 0, -0.04, 0);
  add(g, new THREE.BoxGeometry(0.15, 0.08, 0.008), mat, 0, 0, 0.051);
  add(g, new THREE.BoxGeometry(0.15, 0.05, 0.008), mat, 0, -0.015, -0.051);
  add(g, new THREE.BoxGeometry(0.008, 0.08, 0.11), mat, 0.071, 0, 0);
  add(g, new THREE.BoxGeometry(0.008, 0.08, 0.11), mat, -0.071, 0, 0);
  const pin = cylZ(0.004, 0.004, 0.03, 6).rotateX(Math.PI / 2);
  for (let i = 0; i < 10; i++) add(g, pin, MAT.chrome(), -0.05 + (i % 5) * 0.025, -0.02, i < 5 ? -0.02 : 0.02);
  g.userData.rest = { y: 0.045, rx: 0, rz: 0 };
  return g;
}

/** Curved access panel (Level 2) — origin at the panel center, +Z = outer face normal. */
function panel() {
  const wp = WORKPIECES.panel8;
  const g = new THREE.Group();
  const R = FUSELAGE.r;
  const nu = 10, nv = 10, w = wp.w, h = wp.h;
  const pos = [], idx = [], uv = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = -w / 2 + (w * i) / nu, v = -h / 2 + (h * j) / nv;
    pos.push(u, R * Math.sin(v / R), R * Math.cos(v / R) - R);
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
  const face = new THREE.Mesh(geo, std('#b9c9a0', { roughness: 0.5, side: THREE.DoubleSide }));
  face.castShadow = true;
  face.receiveShadow = true;
  g.add(face);
  // edge rim + holes
  const holeMat = std('#2b2f33', { roughness: 0.8 });
  for (const hp of wp.holes) {
    const m = add(g, new THREE.CircleGeometry(0.009, 12), holeMat, hp.u, R * Math.sin(hp.v / R), R * Math.cos(hp.v / R) - R + 0.0015);
    m.rotation.x = -hp.v / R;
    m.castShadow = false;
  }
  const label = add(g, new THREE.PlaneGeometry(0.22, 0.06), new THREE.MeshBasicMaterial({ color: '#2d3a24' }), 0.18, -0.05, 0.002);
  label.castShadow = false;
  g.userData.rest = { y: 0, rx: 0, rz: 0 };
  return g;
}

// Centers of the molded handles in model space, measured from the working axis.
// The timeline drives that axis (so the bit lands on the hole), not the wrist.
const HANDLES = {
  drill: [-0.069, -0.041], driver: [-0.071, -0.04], sealgun: [-0.065, -0.041],
  wrench: [-0.051, 0], cutter: [-0.05, -0.01], flashlight: [0, 0.018],
};

const BUILDERS = {
  drill, driver, wrench, cutter, sealgun, flashlight, tablet, tote, panel,
  bitcase: () => smallCase('#6d7782'), hikit: () => kit('#f2b705'), boltkit: () => kit('#43a047'), oversize: () => smallCase('#c62828'),
};

const scaleFor = (kind) => ['tote', 'panel', 'tablet'].includes(kind) ? 1 : 1.25;
export function handleOffset(kind) {
  return HANDLES[kind] && new THREE.Vector3(0, ...HANDLES[kind]).multiplyScalar(scaleFor(kind));
}

export function buildTool(kind) {
  const fn = BUILDERS[kind];
  if (!fn) throw new Error(`No mesh for tool ${kind}`);
  const g = fn();
  g.name = `tool:${kind}`;
  // Hand tools are drawn ~25% oversize so they read clearly at training-video distances.
  g.scale.setScalar(scaleFor(kind));
  g.userData.rest.y *= g.scale.x;
  g.userData.handle = handleOffset(kind);
  return g;
}
