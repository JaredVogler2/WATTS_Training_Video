/**
 * Hand tools and handled items. Each tool's origin is the grip point, +Z is the working
 * direction (drill bit, nozzle, light beam) and +Y is up. `rest` describes how the tool sits
 * when put down on a shelf or the cart (height of the origin above the surface and a rotation).
 */
import * as THREE from '../../vendor/three.min.js';
import { RoundedBoxGeometry, mergeGeometries } from '../../vendor/three.min.js';
import { std, MAT } from './materials.js';
import { primerFinish } from './aircraft.js';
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

/** A lathed sleeve with recessed grip bands on the working axis. */
function gripSleeve(radius, length, rings) {
  const points = [new THREE.Vector2(radius * 0.91, -length / 2)];
  for (let i = 0; i < rings; i++) {
    const step = length / rings, z = -length / 2 + i * step;
    points.push(new THREE.Vector2(radius, z + step * 0.19), new THREE.Vector2(radius, z + step * 0.61),
      new THREE.Vector2(radius * 0.91, z + step * 0.85));
  }
  points.push(new THREE.Vector2(radius * 0.91, length / 2));
  return new THREE.LatheGeometry(points, 20).rotateX(Math.PI / 2);
}

function drillBit() {
  const pos = [], indices = [];
  const radial = 12, axial = 28;
  for (let i = 0; i <= axial; i++) {
    const u = i / axial;
    const radius = (0.0035 - u * 0.0005) * Math.min(1, 0.09 + (1 - u) * 12);
    for (let j = 0; j < radial; j++) {
      const a = j / radial * Math.PI * 2;
      const flute = u > 0.18 && (j % 6 === 1 || j % 6 === 2) ? 0.62 : 1;
      const twist = a + u * Math.PI * 4.5;
      pos.push(Math.cos(twist) * radius * flute, Math.sin(twist) * radius * flute, (u - 0.5) * 0.06);
      if (i < axial) {
        const here = i * radial + j, next = i * radial + (j + 1) % radial;
        indices.push(here, next, here + radial, next, next + radial, here + radial);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function drill() {
  const g = new THREE.Group();
  add(g, cylZ(0.033, 0.03, 0.22, 24), std('#aeb5b5', { metalness: 0.67, roughness: 0.36 }), 0, 0, 0.04);
  add(g, gripSleeve(0.034, 0.036, 5), MAT.darkSteel(), 0, 0, -0.047);
  add(g, cylZ(0.027, 0.021, 0.027), MAT.aluminium(), 0, 0, 0.143);
  add(g, gripSleeve(0.0205, 0.034, 6), MAT.darkSteel(), 0, 0, 0.165);
  add(g, drillBit(), std('#636b71', { metalness: 0.82, roughness: 0.28 }), 0, 0, 0.21);
  add(g, new RoundedBoxGeometry(0.034, 0.12, 0.045, 3, 0.01), MAT.rubber(), 0, -0.065, -0.04, -0.25);
  add(g, new RoundedBoxGeometry(0.019, 0.027, 0.011, 2, 0.005), std('#95352d'), 0, -0.033, -0.014, 0.18);
  add(g, cylZ(0.008, 0.008, 0.05, 12), std('#94312a', { roughness: 0.5 }), 0, -0.13, -0.06, Math.PI / 2 - 0.25);
  g.userData.rest = { y: 0.135, rx: 0, rz: 0 };
  return g;
}

function driver() {
  const g = new THREE.Group();
  add(g, cylZ(0.034, 0.03, 0.2, 24), std('#21605c', { roughness: 0.43, metalness: 0.16 }), 0, 0, 0.03);
  add(g, gripSleeve(0.032, 0.026, 4), MAT.rubber(), 0, 0, 0.125);
  add(g, cylZ(0.016, 0.014, 0.05, 20), MAT.chrome(), 0, 0, 0.16);
  add(g, cylZ(0.009, 0.009, 0.03, 6), MAT.darkSteel(), 0, 0, 0.2);
  add(g, new RoundedBoxGeometry(0.036, 0.13, 0.05, 2, 0.012), MAT.rubber(), 0, -0.07, -0.04, -0.2);
  add(g, new RoundedBoxGeometry(0.05, 0.05, 0.07, 2, 0.01), MAT.rubber(), 0, -0.14, -0.05);
  add(g, new RoundedBoxGeometry(0.052, 0.008, 0.064, 2, 0.0035), MAT.darkSteel(), 0, -0.147, -0.05);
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
  const caps = mergeGeometries([-0.06, 0.16].map((z) => cylZ(0.028, 0.028, 0.014, 20).translate(0, 0.01, z)));
  add(g, caps, MAT.aluminium());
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
  add(g, gripSleeve(0.0175, 0.088, 7), MAT.darkSteel(), 0, 0, 0.023);
  add(g, gripSleeve(0.021, 0.025, 3), MAT.darkSteel(), 0, 0, 0.128);
  const lens = add(g, new THREE.CircleGeometry(0.017, 24), new THREE.MeshBasicMaterial({ color: '#fff7d6' }), 0, 0, 0.141);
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
  const face = new THREE.Mesh(geo, primerFinish(true));
  face.castShadow = true;
  face.receiveShadow = true;
  g.add(face);
  const lipPos = [], lipIdx = [];
  const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]];
  for (let edge = 0; edge < 4; edge++) {
    const [x0, y0] = corners[edge], [x1, y1] = corners[edge + 1];
    for (let i = 0; i <= 10; i++) {
      const x = x0 + (x1 - x0) * i / 10, v = y0 + (y1 - y0) * i / 10;
      const y = R * Math.sin(v / R), z = R * Math.cos(v / R) - R;
      lipPos.push(x, y, z, x, y, z - 0.005);
      if (i < 10) {
        const a = (edge * 11 + i) * 2;
        lipIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const lip = new THREE.BufferGeometry();
  lip.setAttribute('position', new THREE.Float32BufferAttribute(lipPos, 3));
  lip.setIndex(lipIdx);
  lip.computeVertexNormals();
  g.add(new THREE.Mesh(lip, std('#7b8069', { roughness: 0.44, metalness: 0.35, side: THREE.DoubleSide })));

  const holeMat = std('#272e24', { roughness: 0.83 });
  const hole = new THREE.CircleGeometry(0.009, 16);
  for (const hp of wp.holes) {
    const m = add(g, hole, holeMat, hp.u, R * Math.sin(hp.v / R), R * Math.cos(hp.v / R) - R + 0.0015);
    m.rotation.x = -hp.v / R;
    m.castShadow = false;
  }
  g.userData.rest = { y: 0, rx: 0, rz: 0 };
  return g;
}

const BUILDERS = {
  drill, driver, wrench, cutter, sealgun, flashlight, tablet, tote, panel,
  bitcase: () => smallCase('#6d7782'), hikit: () => kit('#f2b705'), boltkit: () => kit('#43a047'), oversize: () => smallCase('#c62828'),
};

export function buildTool(kind) {
  const fn = BUILDERS[kind];
  if (!fn) throw new Error(`No mesh for tool ${kind}`);
  const g = fn();
  g.name = `tool:${kind}`;
  // Hand tools are drawn ~25% oversize so they read clearly at training-video distances.
  if (!['tote', 'panel', 'tablet'].includes(kind)) {
    g.scale.setScalar(1.25);
    g.userData.rest = { ...g.userData.rest, y: g.userData.rest.y * 1.25 };
  }
  return g;
}
