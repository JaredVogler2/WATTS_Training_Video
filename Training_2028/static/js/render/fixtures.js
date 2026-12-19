/** Work cell fixtures: work stand with stairs, job kiosk, tool crib, tool cart, panel rack, QA desk. */
import * as THREE from '../../vendor/three.min.js';
import { RoundedBoxGeometry } from '../../vendor/three.min.js';
import { std, MAT, cribGraffiti, shadowBoardTexture, signTexture, shelfBacking, railPaint } from './materials.js';
import { PLATFORM, STAIRS, KIOSK, CRIB, BENCH, PANEL_RACK, QA_DESK, FIX } from '../core/layout.js';

const box = (w, h, d, mat, x, y, z, parent, { cast = true, receive = true, radius = 0 } = {}) => {
  const geometry = radius ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(geometry, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
};

const cyl = (r0, r1, h, mat, parent, seg = 12) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat);
  m.castShadow = true;
  parent.add(m);
  return m;
};

/** A straight tube between two points. */
function tube(a, b, r, mat, parent) {
  const A = new THREE.Vector3(a[0], a[1], a[2]);
  const B = new THREE.Vector3(b[0], b[1], b[2]);
  const len = A.distanceTo(B);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** Staggered punched openings in a non-slip galvanized deck. The walking surface stays flat. */
function gripSteel(repeatX, repeatY) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#72777a';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 8; y < 128; y += 16) {
    const offset = y % 32 === 8 ? 0 : 8;
    for (let x = -8 + offset; x < 132; x += 16) {
      ctx.fillStyle = '#b0b5b5';
      ctx.beginPath();
      ctx.ellipse(x, y + 0.9, 4.7, 2.65, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a3e40';
      ctx.beginPath();
      ctx.ellipse(x, y, 3.6, 1.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.002, roughness: 0.66, metalness: 0.38 });
}

function wheelAssembly(x, y, z, radius, thickness, parent) {
  const caster = cyl(radius, radius, thickness, MAT.rubber(), parent, 18);
  const hub = cyl(radius * 0.42, radius * 0.42, thickness + 0.005, MAT.steelGray(), parent, 12);
  for (const part of [caster, hub]) {
    part.rotation.z = Math.PI / 2;
    part.position.set(x, y, z);
  }
}

function keyboard(parent, material, x, y, z, angle = 0) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.z = angle;
  parent.add(group);
  box(0.16, 0.018, 0.44, material, 0, 0, 0, group);
  const rows = 5, columns = 17;
  const keys = new THREE.InstancedMesh(new THREE.BoxGeometry(0.017, 0.005, 0.019), std('#464a4a', { roughness: 0.76 }), rows * columns);
  const transform = new THREE.Matrix4();
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    transform.makeTranslation((row - 2) * 0.024, 0.011, (column - 8) * 0.023);
    keys.setMatrixAt(row * columns + column, transform);
  }
  keys.receiveShadow = true;
  group.add(keys);
}

function wireMeshMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#888e93';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 32);
  ctx.lineTo(32, 0);
  ctx.lineTo(64, 32);
  ctx.lineTo(32, 64);
  ctx.closePath();
  ctx.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(21, 24);
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, alphaTest: 0.3, roughness: 0.58, metalness: 0.32, side: THREE.DoubleSide });
}

/** Scale a scanned fixture into the existing work-cell envelope and leave its textures intact. */
function fitFixture(template, parent, x, z, size, yaw = 0) {
  const fixture = new THREE.Group();
  const model = template.clone();
  model.rotation.y += yaw;
  fixture.add(model);
  const bounds = new THREE.Box3().setFromObject(fixture);
  const extent = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  fixture.scale.set(size[0] / extent.x, size[1] / extent.y, size[2] / extent.z);
  fixture.position.set(x - center.x * fixture.scale.x, -bounds.min.y * fixture.scale.y, z - center.z * fixture.scale.z);
  fixture.traverse((object) => {
    if (!object.isMesh) return;
    object.receiveShadow = true;
    object.castShadow = true;
    object.userData.keep = true;
  });
  parent.add(fixture);
}

function shelfBin(parent, color, x, y, z) {
  const plastic = std(color, { roughness: 0.54 });
  const inner = std('#30312e', { roughness: 0.82 });
  box(0.32, 0.015, 0.28, plastic, x, y + 0.01, z, parent);
  box(0.012, 0.144, 0.28, plastic, x - 0.154, y + 0.076, z, parent);
  for (const offset of [-0.134, 0.134]) {
    box(0.319, 0.135, 0.012, plastic, x, y + 0.078, z + offset, parent);
    box(0.32, 0.013, 0.023, plastic, x, y + 0.149, z + offset, parent);
  }
  box(0.014, 0.061, 0.278, plastic, x + 0.155, y + 0.035, z, parent);
  box(0.019, 0.013, 0.281, plastic, x + 0.155, y + 0.068, z, parent);
  box(0.232, 0.001, 0.24, inner, x - 0.02, y + 0.018, z, parent, { cast: false });
  box(0.002, 0.026, 0.075, std('#cec9bb', { roughness: 0.88 }), x + 0.163, y + 0.035, z, parent, { cast: false });
}

export function buildWorkStand() {
  const g = new THREE.Group();
  g.name = 'workstand';
  const P = PLATFORM;
  const yellow = railPaint();
  const w = P.x1 - P.x0, d = P.z1 - P.z0;
  const deckMat = gripSteel(w / 0.34, d / 0.34);
  const galvanized = MAT.steelGray();
  const panelSeam = std('#424648', { metalness: 0.25, roughness: 0.77 });
  box(w, 0.06, d, deckMat, (P.x0 + P.x1) / 2, P.h - 0.03, (P.z0 + P.z1) / 2, g);
  for (let i = 1; i < 5; i++) {
    box(0.009, 0.001, d - 0.04, panelSeam, P.x0 + (i * w) / 5, P.h + 0.0007, (P.z0 + P.z1) / 2, g, { cast: false });
  }
  // deck frame + toe boards
  box(w, 0.14, 0.06, yellow, (P.x0 + P.x1) / 2, P.h - 0.07, P.z1, g);
  box(w, 0.14, 0.06, yellow, (P.x0 + P.x1) / 2, P.h - 0.07, P.z0, g);
  box(w, 0.12, 0.02, yellow, (P.x0 + P.x1) / 2, P.h + 0.06, P.z1 - 0.02, g);
  // legs + cross bracing
  for (const x of [P.x0 + 0.1, (P.x0 + P.x1) / 2, P.x1 - 0.1]) for (const z of [P.z0 + 0.1, P.z1 - 0.1]) {
    box(0.08, P.h, 0.08, yellow, x, P.h / 2, z, g);
    box(0.12, 0.025, 0.11, galvanized, x, 0.15, z, g);
    wheelAssembly(x, 0.07, z, 0.07, 0.05, g);
  }
  for (const z of [P.z0 + 0.1, P.z1 - 0.1]) {
    tube([P.x0 + 0.1, 0.25, z], [(P.x0 + P.x1) / 2, P.h - 0.15, z], 0.025, yellow, g);
    tube([(P.x0 + P.x1) / 2, 0.25, z], [P.x1 - 0.1, P.h - 0.15, z], 0.025, yellow, g);
  }
  // Guard rails on the aisle side and the far end; the stair end is open where the stairs land.
  const rh = P.h + 1.07;
  const railX = [];
  for (let x = P.x0 + 0.05; x <= P.x1 - 0.04; x += (w - 0.1) / 4) railX.push(x);
  for (const x of railX) {
    // Clamps and black plugs break up the long rails.
    tube([x, P.h + 0.11, P.z1 - 0.04], [x, P.h + 0.18, P.z1 - 0.04], 0.026, galvanized, g);
    tube([x, rh - 0.054, P.z1 - 0.04], [x, rh - 0.034, P.z1 - 0.04], 0.024, galvanized, g);
    tube([x, P.h, P.z1 - 0.04], [x, rh, P.z1 - 0.04], 0.022, yellow, g);
    box(0.07, 0.01, 0.075, yellow, x, P.h + 0.005, P.z1 - 0.048, g);
    for (const dx of [-0.025, 0.025]) {
      const bolt = cyl(0.0045, 0.005, 0.006, galvanized, g, 6);
      bolt.position.set(x + dx, P.h + 0.012, P.z1 - 0.048);
      bolt.castShadow = false;
    }
  }
  tube([P.x0 + 0.05, rh, P.z1 - 0.04], [P.x1 - 0.05, rh, P.z1 - 0.04], 0.025, yellow, g);
  tube([P.x0 + 0.05, P.h + 0.55, P.z1 - 0.04], [P.x1 - 0.05, P.h + 0.55, P.z1 - 0.04], 0.02, yellow, g);
  for (const z of [P.z0 + 0.05, P.z1 - 0.05]) tube([P.x1 - 0.05, P.h, z], [P.x1 - 0.05, rh, z], 0.022, yellow, g);
  tube([P.x1 - 0.05, rh, P.z0 + 0.05], [P.x1 - 0.05, rh, P.z1 - 0.05], 0.025, yellow, g);
  tube([P.x1 - 0.05, P.h + 0.55, P.z0 + 0.05], [P.x1 - 0.05, P.h + 0.55, P.z1 - 0.05], 0.02, yellow, g);
  for (const x of [railX[0], railX[railX.length - 1]]) {
    tube([x - 0.034, rh, P.z1 - 0.04], [x + 0.034, rh, P.z1 - 0.04], 0.027, MAT.rubber(), g);
  }
  // Stair-end rail stops at the stair opening.
  tube([P.x0 + 0.05, P.h, P.z0 + 0.05], [P.x0 + 0.05, rh, P.z0 + 0.05], 0.022, yellow, g);
  tube([P.x0 + 0.05, rh, P.z0 + 0.05], [P.x0 + 0.05, rh, STAIRS.z0 - 0.02], 0.025, yellow, g);

  // Stairs
  const S = STAIRS;
  const run = (S.x1 - S.x0) / S.risers;
  const treadMat = gripSteel(run / 0.34, (S.z1 - S.z0) / 0.34);
  // The highest tread is flush with the platform and ends at the deck edge.
  for (let k = 1; k <= S.risers; k++) {
    const top = (k / S.risers) * P.h;
    const width = run + (k === S.risers ? 0.01 : 0.02);
    const x = S.x0 + (k - 1) * run - 0.01 + width / 2;
    box(width, 0.05, S.z1 - S.z0, treadMat, x, top - 0.025, (S.z0 + S.z1) / 2, g);
    box(width, 0.012, 0.06, yellow, x, top + 0.003, S.z1 - 0.06, g, { cast: false });
    box(0.025, 0.013, S.z1 - S.z0 - 0.13, galvanized, S.x0 + (k - 1) * run + 0.013, top - 0.006, (S.z0 + S.z1) / 2, g, { cast: false });
  }
  for (const z of [S.z0 - 0.03, S.z1 + 0.03]) {
    // stringer
    const len = Math.hypot(S.x1 - S.x0, P.h);
    const str = box(len, 0.18, 0.04, yellow, (S.x0 + S.x1) / 2, P.h / 2 - 0.02, z, g);
    str.rotation.z = Math.atan2(P.h, S.x1 - S.x0);
    // handrail
    tube([S.x0 + 0.05, 0.95, z], [S.x1, P.h + 1.0, z], 0.022, yellow, g);
    tube([S.x0 + 0.05, 0, z], [S.x0 + 0.05, 0.95, z], 0.022, yellow, g);
    tube([S.x1 - 0.02, P.h, z], [S.x1 - 0.02, P.h + 1.0, z], 0.022, yellow, g);
  }
  // Stand ID plate
  box(1.22, 0.32, 0.015, MAT.darkSteel(), -14.6, P.h - 0.07, P.z1 + 0.026, g);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshStandardMaterial({ map: signTexture(['STAND 14'], { bg: '#1a1a1a', fg: '#f2b705', w: 512, h: 128, font: 'bold 80px' }) }));
  plate.position.set(-14.6, P.h - 0.07, P.z1 + 0.037);
  g.add(plate);
  return g;
}

/** Job kiosk with a live screen (canvas texture supplied by the caller). */
export function buildKiosk(screenTexture) {
  const g = new THREE.Group();
  g.name = 'kiosk';
  const gray = std('#525957', { roughness: 0.56, metalness: 0.24 });
  const dark = std('#252929', { roughness: 0.58 });
  const x = KIOSK.x, z = KIOSK.z;
  box(0.55, 0.054, 0.7, gray, x, 0.027, z, g, { radius: 0.017 });
  box(0.18, 0.07, 0.18, gray, x - 0.06, 0.08, z, g, { radius: 0.008 });
  box(0.12, 1.25, 0.12, gray, x - 0.06, 0.65, z, g, { radius: 0.009 });
  for (const dx of [-0.19, 0.19]) for (const dz of [-0.27, 0.27]) {
    const bolt = cyl(0.015, 0.015, 0.009, MAT.steelGray(), g, 8);
    bolt.position.set(x + dx, 0.058, z + dz);
  }
  box(0.23, 0.38, 0.3, gray, x - 0.13, 0.67, z - 0.13, g, { radius: 0.012 });
  box(0.012, 0.35, 0.27, dark, x - 0.246, 0.67, z - 0.13, g, { radius: 0.003 });
  const conduit = MAT.rubber();
  tube([x - 0.129, 0.84, z - 0.22], [x - 0.129, 1.35, z - 0.22], 0.009, conduit, g);
  tube([x - 0.129, 1.35, z - 0.22], [x, 1.35, z - 0.16], 0.009, conduit, g);
  // keyboard tray
  const tray = box(0.34, 0.03, 0.6, gray, FIX.keyboard.x + 0.02, FIX.keyboard.y - 0.03, z, g, { radius: 0.006 });
  tray.rotation.z = 0.12;
  keyboard(g, dark, FIX.keyboard.x, FIX.keyboard.y - 0.006, z, 0.12);
  const mouse = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.025, 0.05, 2, 0.01), dark);
  mouse.position.set(FIX.mouse.x, FIX.mouse.y - 0.01, FIX.mouse.z);
  mouse.castShadow = true;
  g.add(mouse);
  // monitor
  box(0.061, 0.4, 0.62, dark, x + 0.016, FIX.monitor.y, z, g, { radius: 0.010 });
  box(0.12, 0.163, 0.196, gray, x - 0.062, FIX.monitor.y - 0.045, z, g, { radius: 0.011 });
  for (let i = 0; i < 8; i++) {
    box(0.006, 0.004, 0.027, MAT.rubber(), x - 0.016, FIX.monitor.y + 0.162, z + (i - 3.5) * 0.045, g, { cast: false });
  }
  box(0.005, 0.005, 0.016, std('#829186'), x + 0.0476, FIX.monitor.y - 0.185, z + 0.22, g, { cast: false });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.35), new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false }));
  screen.position.set(x + 0.05, FIX.monitor.y, z);
  screen.rotation.y = Math.PI / 2;
  g.add(screen);
  // badge reader
  box(0.06, 0.1, 0.07, std('#2c3440'), FIX.badge.x - 0.02, FIX.badge.y, FIX.badge.z, g);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshBasicMaterial({ color: '#36d36b' }));
  led.position.set(FIX.badge.x + 0.015, FIX.badge.y + 0.03, FIX.badge.z);
  led.name = 'badgeLed';
  g.add(led);
  // A solid back keeps the legend from showing through in reverse in the film.
  box(0.018, 0.26, 0.92, gray, x - 0.031, 2.05, z, g);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.24), new THREE.MeshStandardMaterial({ map: signTexture(['JOB KIOSK'], { w: 512, h: 128, font: 'bold 76px' }) }));
  sign.position.set(x - 0.019, 2.05, z);
  sign.rotation.y = Math.PI / 2;
  g.add(sign);
  box(0.04, 0.6, 0.04, gray, x - 0.06, 1.75, z, g);
  return { group: g, screen };
}

export function buildCrib(cabinet, { offline = false } = {}) {
  const g = new THREE.Group();
  g.name = 'crib';
  const steel = std('#344f64', { roughness: 0.54, metalness: 0.25 });
  const shelfMat = std('#a8acaa', { roughness: 0.54, metalness: 0.44 });
  const x0 = -27.95, x1 = -27.45, z0 = CRIB.z - 1.7, z1 = CRIB.z + 1.7;
  for (const z of [z0, (z0 + z1) / 2 - 0.25, z1]) {
    // Recess the end post behind the shadow board without moving the tool hooks.
    for (const x of [x0 - 0.023, z === z1 ? x1 - 0.01 : x1]) box(0.05, 2.25, 0.05, steel, x, 1.125, z, g);
  }
  for (const y of [0.45, 0.95, 1.45, 1.95]) {
    box(x1 - x0, 0.03, (z1 - z0) - 1.0, shelfMat, (x0 + x1) / 2, y - 0.015, z0 + ((z1 - z0) - 1.0) / 2, g);
    box(0.023, 0.065, (z1 - z0) - 0.96, steel, x1, y - 0.034, z0 + ((z1 - z0) - 1.0) / 2, g);
    for (let i = 0; i < 4; i++) box(0.003, 0.021, 0.09, std('#dddcd1'), x1 + 0.012, y - 0.031, z0 + 0.28 + i * 0.61, g, { cast: false });
  }
  // back panel
  box(0.02, 2.2, z1 - z0, std('#9aa6b4', { roughness: 0.8 }), x0 - 0.01, 1.1, (z0 + z1) / 2, g);
  const backing = new THREE.MeshStandardMaterial({ map: shelfBacking(), roughness: 0.7 });
  for (const y of [0.7, 1.2, 1.7]) {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.5), backing);
    sheet.position.set(x0 + 0.004, y, z0 + 1.2);
    sheet.rotation.y = Math.PI / 2;
    g.add(sheet);
  }
  // Hidden behind the solid backing, reachable by orbiting around the cage.
  // Omit the decal altogether when sampling the fixed camera films.
  if (!offline) {
    const signature = new THREE.Mesh(new THREE.PlaneGeometry(0.80, 0.35),
      new THREE.MeshBasicMaterial({ map: cribGraffiti(), transparent: true, depthWrite: false }));
    signature.rotation.y = -Math.PI / 2;
    signature.position.set(x0 - 0.023, 1.36, 6.64);
    g.add(signature);
  }
  // Slide-out shelf under the tote and hanging pegs on the shadow board.
  box(0.455, 0.04, 0.52, shelfMat, x1 + 0.215, 0.93, FIX.cribTote.z, g);
  for (const z of [7.38, 7.82]) {
    tube([x1, 0.68, z], [x1 + 0.397, 0.91, z], 0.017, steel, g);
    box(0.043, 0.31, 0.043, steel, x1 - 0.024, 0.79, z, g);
  }
  for (const [z, y] of [[8.86, 1.61], [8.8, 1.59], [8.51, 1.211], [8.59, 1.211]]) {
    tube([x1 + 0.02, y, z], [x1 + 0.08, y, z], 0.006, MAT.aluminum(), g);
    tube([x1 + 0.08, y, z], [x1 + 0.08, y + 0.018, z], 0.006, MAT.aluminum(), g);
  }
  // shadow board section
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.1), new THREE.MeshStandardMaterial({ map: shadowBoardTexture(), roughness: 0.75 }));
  board.position.set(x1 + 0.02, 1.45, z1 - 0.5);
  board.rotation.y = Math.PI / 2;
  board.receiveShadow = true;
  g.add(board);
  box(0.025, 1.13, 1.03, steel, x1 + 0.006, 1.45, z1 - 0.5, g);
  // drawers below the shadow board
  if (cabinet) {
    fitFixture(cabinet, g, (x0 + x1) / 2, z1 - 0.5, [0.48, 0.74, 0.96], Math.PI / 2);
    box(0.48, 0.029, 0.96, shelfMat, (x0 + x1) / 2, 0.742, z1 - 0.5, g);
  } else {
    for (let i = 0; i < 3; i++) {
      box(0.48, 0.18, 0.95, steel, (x0 + x1) / 2, 0.15 + i * 0.2, z1 - 0.5, g);
      box(0.02, 0.03, 0.3, MAT.aluminum(), x1 + 0.01, 0.17 + i * 0.2, z1 - 0.5, g);
    }
  }
  // Open picking bins with recessed interiors and replaceable paper labels.
  const binCols = ['#b18b44', '#384f68', '#8a8f91', '#526465'];
  let k = 0;
  for (const y of [0.45, 1.95]) for (let z = z0 + 0.25; z < z1 - 1.1; z += 0.42) {
    shelfBin(g, binCols[k++ % 4], (x0 + x1) / 2 + 0.05, y, z);
  }
  // Mesh side panels with galvanized frames.
  const mesh = wireMeshMaterial();
  for (const z of [z0 - 0.4, z1 + 0.4]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.4), mesh);
    p.position.set(x0 + 0.8, 1.2, z);
    g.add(p);
    for (const dx of [-1, 1]) box(0.04, 2.42, 0.04, shelfMat, x0 + 0.8 + dx, 1.21, z, g);
    for (const y of [0.025, 2.4]) box(2.02, 0.04, 0.04, shelfMat, x0 + 0.8, y, z, g);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.36), new THREE.MeshStandardMaterial({ map: signTexture(['TOOL CRIB'], { w: 512, h: 128, font: 'bold 80px' }) }));
  box(0.045, 0.41, 1.65, steel, x1 + 0.004, 2.45, CRIB.z, g);
  for (const z of [7.04, 8.16]) box(0.032, 0.36, 0.038, steel, x1, 2.115, z, g);
  sign.position.set(x1 + 0.03, 2.45, CRIB.z);
  sign.rotation.y = Math.PI / 2;
  g.add(sign);
  return g;
}

export function buildBench(cart) {
  const g = new THREE.Group();
  g.name = 'bench';
  const body = std('#34495e', { roughness: 0.5, metalness: 0.3 });
  const top = std('#b8c0c8', { roughness: 0.35, metalness: 0.7 });
  const B = BENCH;
  if (cart) {
    fitFixture(cart, g, B.x, B.z, [B.w, B.h - 0.016, B.d + 0.02], Math.PI);
    // Tools still rest on the original bench height and stay within reach.
    box(B.w - 0.15, 0.022, B.d - 0.1, std('#535a53', { roughness: 0.85 }), B.x, B.h - 0.011, B.z, g);
    return g;
  }
  box(B.w, 0.04, B.d, top, B.x, B.h - 0.02, B.z, g);
  box(B.w - 0.06, 0.03, B.d - 0.06, body, B.x, 0.32, B.z, g);
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
    box(0.04, B.h - 0.12, 0.04, body, B.x + dx * (B.w / 2 - 0.04), (B.h - 0.12) / 2 + 0.1, B.z + dz * (B.d / 2 - 0.04), g);
    wheelAssembly(B.x + dx * (B.w / 2 - 0.06), 0.05, B.z + dz * (B.d / 2 - 0.06), 0.05, 0.04, g);
  }
  for (const dz of [-1, 1]) {
    box(B.w, 0.055, 0.02, body, B.x, B.h - 0.055, B.z + dz * (B.d / 2 - 0.01), g);
    box(B.w - 0.06, 0.053, 0.015, body, B.x, 0.33, B.z + dz * (B.d / 2 - 0.04), g);
  }
  box(B.w - 0.15, 0.1, 0.4, body, B.x, B.h - 0.133, B.z, g);
  box(0.47, 0.018, 0.025, top, B.x, B.h - 0.119, B.z - 0.21, g);
  // push handle on the left end
  tube([B.x + B.w / 2 + 0.02, B.h - 0.05, B.z - 0.25], [B.x + B.w / 2 + 0.14, B.h + 0.1, B.z - 0.25], 0.015, MAT.aluminum(), g);
  tube([B.x + B.w / 2 + 0.02, B.h - 0.05, B.z + 0.25], [B.x + B.w / 2 + 0.14, B.h + 0.1, B.z + 0.25], 0.015, MAT.aluminum(), g);
  tube([B.x + B.w / 2 + 0.14, B.h + 0.1, B.z - 0.25], [B.x + B.w / 2 + 0.14, B.h + 0.1, B.z + 0.25], 0.017, MAT.aluminum(), g);
  return g;
}

export function buildPanelRack() {
  const g = new THREE.Group();
  g.name = 'panelRack';
  const mat = std('#2e7d32', { roughness: 0.5, metalness: 0.2 });
  const x = PANEL_RACK.x, z = PANEL_RACK.z;
  box(1.3, 0.06, 0.7, mat, x, 0.03, z, g);
  for (const dx of [-0.55, 0.55]) {
    tube([x + dx, 0.05, z + 0.25], [x + dx, 1.05, z + 0.08], 0.02, mat, g);
    tube([x + dx, 0.05, z - 0.2], [x + dx, 0.12, z - 0.16], 0.02, mat, g);
  }
  tube([x - 0.55, 0.15, z - 0.16], [x + 0.55, 0.15, z - 0.16], 0.02, mat, g);
  return g;
}

export function buildQADesk(screenTexture) {
  const g = new THREE.Group();
  g.name = 'qaDesk';
  const x = QA_DESK.x, z = QA_DESK.z;
  const gray = std('#cfd5dc', { roughness: 0.5 });
  const dark = std('#23282f', { roughness: 0.5 });
  box(0.7, 0.04, 1.4, gray, x, 1.0, z, g);
  for (const dz of [-0.6, 0.6]) box(0.06, 1.0, 0.06, dark, x, 0.5, z + dz, g);
  keyboard(g, dark, FIX.qaKeyboard.x, 1.03, z);
  box(0.04, 0.38, 0.6, dark, FIX.qaMonitor.x + 0.02, FIX.qaMonitor.y, z, g);
  box(0.16, 0.02, 0.35, dark, FIX.qaMonitor.x + 0.035, 1.031, z, g);
  box(0.06, 0.23, 0.075, dark, FIX.qaMonitor.x + 0.055, 1.145, z, g);
  if (screenTexture) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.32), new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false }));
    s.position.set(FIX.qaMonitor.x - 0.005, FIX.qaMonitor.y, z);
    s.rotation.y = -Math.PI / 2;
    g.add(s);
  }
  // The QA operator looks toward +X, so the sign must sit on the -X side of the post.
  box(0.02, 0.36, 1.42, dark, x + 0.30, 2.2, z, g);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.34), new THREE.MeshStandardMaterial({ map: signTexture(['QUALITY'], { bg: '#1f5fbf', w: 512, h: 128, font: 'bold 80px' }) }));
  sign.position.set(x + 0.287, 2.2, z);
  sign.rotation.y = -Math.PI / 2;
  g.add(sign);
  box(0.04, 1.2, 0.04, dark, x + 0.33, 1.6, z, g);
  // binder shelf
  box(0.3, 0.3, 0.5, std('#f2b705'), x + 0.1, 1.17, z + 0.45, g);
  return g;
}

/** Neighboring job where the orange teammate starts (Level 2): parts cart and a small stand. */
export function buildNeighborJob() {
  const g = new THREE.Group();
  const cart = std('#607d8b', { roughness: 0.5, metalness: 0.3 });
  box(1.2, 0.04, 0.6, cart, -1.0, 0.9, 15.6, g);
  box(1.2, 0.04, 0.6, cart, -1.0, 0.35, 15.6, g);
  for (const dx of [-0.55, 0.55]) for (const dz of [-0.25, 0.25]) box(0.04, 0.9, 0.04, cart, -1.0 + dx, 0.45, 15.6 + dz, g);
  box(0.4, 0.25, 0.3, std('#c9a26b'), -1.2, 1.05, 15.6, g);
  box(0.3, 0.2, 0.3, std('#8a9bb0'), -0.75, 1.02, 15.5, g);
  return g;
}

export { RoundedBoxGeometry };
