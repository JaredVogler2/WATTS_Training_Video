/**
 * Hand tools and handled items. Each tool's origin is on its working axis, +Z is the working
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
  m.receiveShadow = true;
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

// Wrap the equipment ID around both sides of the housing. The patch follows the
// barrel radius, so it stays legible even at grazing angles in the close shot.
function inventoryBand(g, radius, z, color, model, number, y = 0) {
  const label = document.createElement('canvas');
  label.width = 384;
  label.height = 128;
  const c = label.getContext('2d');
  c.fillStyle = color;
  c.fillRect(0, 0, 384, 128);
  c.fillStyle = '#e7e4d8';
  c.fillRect(6, 6, 372, 116);
  c.fillStyle = '#21272a';
  c.font = 'bold 42px Arial';
  c.fillText(model, 20, 52);
  c.font = 'bold 31px monospace';
  c.fillText(number, 20, 101);
  for (let i = 0; i < 23; i++) c.fillRect(233 + i * 6, 20, 1 + (i * 79 % 5), 79);
  const map = new THREE.CanvasTexture(label);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.48 });
  const patch = new THREE.PlaneGeometry(0.062, 0.021, 1, 8);
  const p = patch.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = p.getY(i) / radius;
    p.setXYZ(i, p.getX(i), Math.sin(a) * radius, Math.cos(a) * radius);
  }
  patch.computeVertexNormals();
  for (const side of [-1, 1]) add(g, patch, mat, 0, y, z, 0, side * Math.PI / 2);
}

function motor(g, driver) {
  const shell = std(driver ? '#186d61' : '#1e5269', { roughness: 0.39, metalness: 0.22 });
  const boot = MAT.rubber(), alloy = MAT.aluminum(), trim = std('#da701e', { roughness: 0.42 });
  add(g, cylZ(0.0315, 0.0315, 0.141, 32), shell, 0, 0, 0.011);
  add(g, cylZ(0.023, 0.034, 0.016, 24), boot, 0, 0, -0.065);
  add(g, gripSleeve(0.034, 0.027, 4), boot, 0, 0, -0.045);
  add(g, cylZ(0.032, 0.032, 0.004, 24), trim, 0, 0, -0.029);
  add(g, cylZ(0.033, 0.033, 0.009, 24), boot, 0, 0, 0.077);
  add(g, cylZ(0.033, 0.026, 0.035, 24), alloy, 0, 0, 0.099);
  add(g, cylZ(0.027, 0.021, 0.014, 12), alloy, 0, 0, 0.123);
  add(g, cylZ(0.032, 0.032, 0.004, 24), trim, 0, 0, 0.083);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const a = side * (0.59 + 0.17 * i);
      add(g, new THREE.BoxGeometry(0.002, 0.003, 0.037), boot, side * 0.031 * Math.cos(a), side * 0.031 * Math.sin(a), -0.001, 0, 0, a);
    }
    for (const z of [-0.016, 0.062]) add(g, cylZ(0.003, 0.003, 0.003, 8), alloy, side * 0.031, 0, z, 0, Math.PI / 2);
  }
  inventoryBand(g, 0.0319, 0.024, '#102b39', driver ? 'DRIVER' : 'AIR DRILL', driver ? 'AT-3156' : 'AT-1402');

  add(g, new RoundedBoxGeometry(0.037, 0.112, 0.045, 2, 0.011), boot, 0, -0.069, -0.041, 0.16);
  add(g, new RoundedBoxGeometry(0.043, 0.047, 0.062, 2, 0.012), shell, 0, -0.028, -0.035, 0.16);
  add(g, new RoundedBoxGeometry(0.016, 0.025, 0.015, 1, 0.004), trim, 0, -0.049, -0.012, 0.14);
  add(g, new RoundedBoxGeometry(0.043, 0.018, 0.053, 1, 0.005), shell, 0, -0.118, -0.049);
  g.userData.rest = { y: 0.034, rz: Math.PI / 2 };
}

function drill(asset) {
  const g = new THREE.Group();
  const spindle = 'AT1402_spindle';
  if (asset?.getObjectByName(spindle)?.isMesh && asset.getObjectByName('AT1402')?.isMesh) {
    const model = asset.clone();
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.userData.keep = true; // Preserve the pivot, indices and baked vertex colors in mergeStatic.
      node.userData.spindle = node.name === spindle;
      node.castShadow = node.receiveShadow = true;
    });
    g.add(model);
    g.userData.rest = { y: 0.034, rz: Math.PI / 2 };
    return g;
  }
  motor(g, false);
  const chuck = mergeGeometries([
    cylZ(0.021, 0.019, 0.039, 20).translate(0, 0, 0.146),
    gripSleeve(0.023, 0.03, 6).translate(0, 0, 0.145),
  ]);
  const moving = [
    add(g, chuck, MAT.darkSteel()),
    add(g, cylZ(0.0195, 0.008, 0.016, 16), MAT.chrome(), 0, 0, 0.173),
    add(g, drillBit(), std('#636b71', { metalness: 0.82, roughness: 0.28 }), 0, 0, 0.21),
  ];
  for (const node of moving) node.userData.keep = node.userData.spindle = true;
  // Short air fitting anchored to the heel.
  add(g, cylZ(0.011, 0.011, 0.012, 6), MAT.aluminum(), 0, -0.132, -0.049, Math.PI / 2);
  add(g, cylZ(0.007, 0.0065, 0.012), MAT.chrome(), 0, -0.144, -0.049, Math.PI / 2);
  return g;
}

/** Integrate motor time from the study clock so seeks and replays land at the same angle. */
export function createDrillSpin(drill, loops) {
  if (!drill) return null;
  const parts = [];
  drill.traverse((node) => { if (node.userData.spindle) parts.push(node); });
  const runs = loops.filter(({ kind }) => kind === 'drill' || kind === 'drill-test')
    .map(({ t0, t1, kind }) => ({ t0, t1, rps: kind === 'drill-test' ? 26.5 : 22.2 }));
  return (t) => {
    let turns = 0;
    for (const { t0, t1, rps } of runs) turns += Math.max(0, Math.min(t, t1) - t0) * rps;
    const angle = (turns % 1) * 2 * Math.PI;
    for (const part of parts) part.rotation.z = angle;
  };
}

function driver() {
  const g = new THREE.Group();
  motor(g, true);
  add(g, gripSleeve(0.026, 0.026, 4), MAT.rubber(), 0, 0, 0.124);
  add(g, cylZ(0.016, 0.014, 0.055, 20), MAT.chrome(), 0, 0, 0.158);
  add(g, cylZ(0.009, 0.009, 0.03, 6), MAT.darkSteel(), 0, 0, 0.2);
  add(g, new RoundedBoxGeometry(0.056, 0.043, 0.082, 2, 0.008), MAT.rubber(), 0, -0.144, -0.041);
  add(g, new RoundedBoxGeometry(0.058, 0.006, 0.083, 1, 0.002), MAT.darkSteel(), 0, -0.151, -0.041);
  return g;
}

function wrench() {
  const g = new THREE.Group();
  const alloy = MAT.chrome();
  add(g, cylZ(0.018, 0.018, 0.026, 20), MAT.aluminum());
  add(g, cylZ(0.013, 0.013, 0.006, 12), MAT.darkSteel(), 0, 0, -0.015);
  add(g, cylZ(0.007, 0.007, 0.09, 12), alloy, 0, 0, 0.056);
  add(g, cylZ(0.012, 0.012, 0.021, 12), alloy, 0, 0, 0.1095);
  add(g, cylZ(0.0122, 0.0122, 0.004, 12), MAT.darkSteel(), 0, 0, 0.105);
  add(g, new RoundedBoxGeometry(0.022, 0.108, 0.019, 1, 0.006), alloy, 0, -0.056, 0);
  add(g, new RoundedBoxGeometry(0.031, 0.094, 0.03, 2, 0.009), std('#b82c1b', { roughness: 0.52 }), 0, -0.075, 0);
  for (const y of [-0.116, -0.035]) add(g, new RoundedBoxGeometry(0.032, 0.01, 0.031, 1, 0.004), MAT.rubber(), 0, y, 0);
  g.userData.rest = { y: 0.018, rz: Math.PI / 2 };
  return g;
}

function cutter() {
  const g = new THREE.Group();
  add(g, cylZ(0.02, 0.016, 0.12), std('#303841', { metalness: 0.5, roughness: 0.4 }), 0, 0, 0.07);
  add(g, new THREE.BoxGeometry(0.03, 0.02, 0.03), MAT.chrome(), 0, 0, 0.145);
  add(g, new RoundedBoxGeometry(0.03, 0.1, 0.035, 2, 0.008), std('#f9a825', { roughness: 0.6 }), 0, -0.05, -0.01);
  g.userData.rest = { y: 0.02, rz: Math.PI / 2 };
  return g;
}

function sealgun() {
  const g = new THREE.Group();
  add(g, cylZ(0.026, 0.026, 0.22, 32), std('#e9ecef', { roughness: 0.5 }), 0, 0.01, 0.05);
  inventoryBand(g, 0.0264, 0.052, '#3a4349', 'SEALANT', 'B-2  212', 0.01);
  for (const z of [-0.039, 0.138]) add(g, cylZ(0.0266, 0.0266, 0.012, 24), std('#365269'), 0, 0.01, z);
  const caps = mergeGeometries([-0.06, 0.16].map((z) => cylZ(0.028, 0.028, 0.014, 20).translate(0, 0.01, z)));
  add(g, caps, MAT.aluminum());
  add(g, cylZ(0.012, 0.0025, 0.14, 10), std('#f4f1e8', { roughness: 0.4, transparent: true, opacity: 0.85 }), 0, 0.01, 0.23);
  add(g, cylZ(0.005, 0.005, 0.12, 6), MAT.chrome(), 0, 0.01, -0.12);
  add(g, new RoundedBoxGeometry(0.03, 0.11, 0.04, 2, 0.01), std('#1f6fd1', { roughness: 0.5 }), 0, -0.06, -0.04, 0.2);
  add(g, new THREE.BoxGeometry(0.012, 0.06, 0.015), MAT.darkSteel(), 0, -0.04, 0.0, 0.3);
  g.userData.rest = { y: 0.028, rz: Math.PI / 2 };
  return g;
}

function flashlight() {
  const g = new THREE.Group();
  add(g, cylZ(0.016, 0.019, 0.18), std('#22262c', { roughness: 0.4, metalness: 0.5 }), 0, 0, 0.05);
  add(g, gripSleeve(0.0175, 0.088, 7), MAT.darkSteel(), 0, 0, 0.023);
  add(g, gripSleeve(0.021, 0.025, 3), MAT.darkSteel(), 0, 0, 0.128);
  const lens = add(g, new THREE.CircleGeometry(0.017, 24), new THREE.MeshBasicMaterial({ color: '#fff7d6' }), 0, 0, 0.141);
  lens.castShadow = false;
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
  const mat = std('#23577a', { roughness: 0.49 });
  const w = 0.48, h = 0.17, d = 0.32, t = 0.012, b = -0.23;
  add(g, new THREE.BoxGeometry(w, t, d), mat, 0, b + t / 2, 0);
  add(g, new THREE.BoxGeometry(w, h, t), mat, 0, b + h / 2, d / 2 - t / 2);
  add(g, new THREE.BoxGeometry(w, h, t), mat, 0, b + h / 2, -d / 2 + t / 2);
  add(g, new THREE.BoxGeometry(t, h, d), mat, w / 2 - t / 2, b + h / 2, 0);
  add(g, new THREE.BoxGeometry(t, h, d), mat, -w / 2 + t / 2, b + h / 2, 0);
  const rim = std('#173549', { roughness: 0.56 });
  const lid = b + h;
  for (const side of [-1, 1]) {
    add(g, new RoundedBoxGeometry(w + 0.02, 0.022, 0.023, 1, 0.004), rim, 0, lid, side * d / 2);
    add(g, new RoundedBoxGeometry(0.023, 0.022, d, 1, 0.004), rim, side * w / 2, lid, 0);
    for (const x of [-0.2, -0.17, 0.17, 0.2]) add(g, new THREE.BoxGeometry(0.008, 0.15, 0.01), mat, x, b + 0.09, side * d / 2);
    add(g, new RoundedBoxGeometry(0.043, 0.104, 0.018, 1, 0.008), mat, 0, -0.04, side * d / 2);
    add(g, cylZ(0.008, 0.008, 0.004), MAT.aluminum(), 0, -0.081, side * (d / 2 + 0.009));
  }
  add(g, cylZ(0.015, 0.015, d, 14), rim);
  add(g, gripSleeve(0.018, 0.136, 9), MAT.rubber());
  add(g, new THREE.BoxGeometry(w - 0.024, 0.005, d - 0.024), rim, 0, b + t, 0);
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

export function buildTool(kind, drillAsset) {
  const fn = BUILDERS[kind];
  if (!fn) throw new Error(`No mesh for tool ${kind}`);
  const g = kind === 'drill' ? drill(drillAsset) : fn();
  g.name = `tool:${kind}`;
  // Hand tools are drawn ~25% oversize so they read clearly at training-video distances.
  g.scale.setScalar(scaleFor(kind));
  g.userData.rest.y *= g.scale.x;
  g.userData.handle = handleOffset(kind);
  return g;
}
