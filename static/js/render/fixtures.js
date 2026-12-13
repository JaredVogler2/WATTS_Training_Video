/** Work cell fixtures: work stand with stairs, job kiosk, tool crib, tool cart, panel rack, QA desk. */
import * as THREE from '../../vendor/three.min.js';
import { RoundedBoxGeometry } from '../../vendor/three.min.js';
import { std, MAT, shadowBoardTexture, signTexture } from './materials.js';
import { PLATFORM, STAIRS, KIOSK, CRIB, BENCH, PANEL_RACK, QA_DESK, FIX } from '../core/layout.js';

const box = (w, h, d, mat, x, y, z, parent, { cast = true, receive = true } = {}) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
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

export function buildWorkStand() {
  const g = new THREE.Group();
  g.name = 'workstand';
  const P = PLATFORM;
  const yellow = MAT.steelYellow();
  const deckMat = std('#4c535c', { roughness: 0.85, metalness: 0.3 });
  const w = P.x1 - P.x0, d = P.z1 - P.z0;
  box(w, 0.06, d, deckMat, (P.x0 + P.x1) / 2, P.h - 0.03, (P.z0 + P.z1) / 2, g);
  // deck frame + toe boards
  box(w, 0.14, 0.06, yellow, (P.x0 + P.x1) / 2, P.h - 0.07, P.z1, g);
  box(w, 0.14, 0.06, yellow, (P.x0 + P.x1) / 2, P.h - 0.07, P.z0, g);
  box(w, 0.12, 0.02, yellow, (P.x0 + P.x1) / 2, P.h + 0.06, P.z1 - 0.02, g);
  // legs + cross bracing
  for (const x of [P.x0 + 0.1, (P.x0 + P.x1) / 2, P.x1 - 0.1]) for (const z of [P.z0 + 0.1, P.z1 - 0.1]) {
    box(0.08, P.h, 0.08, yellow, x, P.h / 2, z, g);
    const caster = cyl(0.07, 0.07, 0.05, MAT.rubber(), g);
    caster.rotation.z = Math.PI / 2;
    caster.position.set(x, 0.07, z);
  }
  for (const z of [P.z0 + 0.1, P.z1 - 0.1]) {
    tube([P.x0 + 0.1, 0.25, z], [(P.x0 + P.x1) / 2, P.h - 0.15, z], 0.025, yellow, g);
    tube([(P.x0 + P.x1) / 2, 0.25, z], [P.x1 - 0.1, P.h - 0.15, z], 0.025, yellow, g);
  }
  // Guard rails on the aisle side and the far end; the stair end is open where the stairs land.
  const rh = P.h + 1.07;
  const railX = [];
  for (let x = P.x0 + 0.05; x <= P.x1 - 0.04; x += (w - 0.1) / 4) railX.push(x);
  for (const x of railX) tube([x, P.h, P.z1 - 0.04], [x, rh, P.z1 - 0.04], 0.022, yellow, g);
  tube([P.x0 + 0.05, rh, P.z1 - 0.04], [P.x1 - 0.05, rh, P.z1 - 0.04], 0.025, yellow, g);
  tube([P.x0 + 0.05, P.h + 0.55, P.z1 - 0.04], [P.x1 - 0.05, P.h + 0.55, P.z1 - 0.04], 0.02, yellow, g);
  for (const z of [P.z0 + 0.05, P.z1 - 0.05]) tube([P.x1 - 0.05, P.h, z], [P.x1 - 0.05, rh, z], 0.022, yellow, g);
  tube([P.x1 - 0.05, rh, P.z0 + 0.05], [P.x1 - 0.05, rh, P.z1 - 0.05], 0.025, yellow, g);
  tube([P.x1 - 0.05, P.h + 0.55, P.z0 + 0.05], [P.x1 - 0.05, P.h + 0.55, P.z1 - 0.05], 0.02, yellow, g);
  // Stair-end rail stops at the stair opening.
  tube([P.x0 + 0.05, P.h, P.z0 + 0.05], [P.x0 + 0.05, rh, P.z0 + 0.05], 0.022, yellow, g);
  tube([P.x0 + 0.05, rh, P.z0 + 0.05], [P.x0 + 0.05, rh, STAIRS.z0 - 0.02], 0.025, yellow, g);

  // Stairs
  const S = STAIRS;
  const run = (S.x1 - S.x0) / S.risers;
  const treadMat = std('#5c636d', { roughness: 0.85, metalness: 0.3 });
  // The highest tread is flush with the platform and ends at the deck edge.
  for (let k = 1; k <= S.risers; k++) {
    const top = (k / S.risers) * P.h;
    const width = run + (k === S.risers ? 0.01 : 0.02);
    const x = S.x0 + (k - 1) * run - 0.01 + width / 2;
    box(width, 0.05, S.z1 - S.z0, treadMat, x, top - 0.025, (S.z0 + S.z1) / 2, g);
    box(width, 0.012, 0.06, yellow, x, top + 0.003, S.z1 - 0.06, g, { cast: false });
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
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshStandardMaterial({ map: signTexture(['STAND 14'], { bg: '#1a1a1a', fg: '#f2b705', w: 512, h: 128, font: 'bold 80px' }) }));
  plate.position.set(-14.6, P.h - 0.07, P.z1 + 0.035);
  g.add(plate);
  return g;
}

/** Job kiosk with a live screen (canvas texture supplied by the caller). */
export function buildKiosk(screenTexture) {
  const g = new THREE.Group();
  g.name = 'kiosk';
  const gray = std('#55606c', { roughness: 0.5, metalness: 0.3 });
  const dark = std('#23282f', { roughness: 0.5 });
  const x = KIOSK.x, z = KIOSK.z;
  box(0.55, 0.06, 0.7, gray, x, 0.03, z, g);
  box(0.12, 1.25, 0.12, gray, x - 0.06, 0.65, z, g);
  // keyboard tray
  const tray = box(0.34, 0.03, 0.6, gray, FIX.keyboard.x + 0.02, FIX.keyboard.y - 0.03, z, g);
  tray.rotation.z = 0.12;
  const kb = box(0.16, 0.018, 0.44, dark, FIX.keyboard.x, FIX.keyboard.y - 0.006, z, g);
  kb.rotation.z = 0.12;
  box(0.08, 0.025, 0.05, dark, FIX.mouse.x, FIX.mouse.y - 0.01, FIX.mouse.z, g);
  // monitor
  box(0.05, 0.4, 0.62, dark, x + 0.02, FIX.monitor.y, z, g);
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
  // sign
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.24), new THREE.MeshStandardMaterial({ map: signTexture(['JOB KIOSK'], { w: 512, h: 128, font: 'bold 76px' }) }));
  sign.position.set(x - 0.02, 2.05, z);
  sign.rotation.y = Math.PI / 2;
  g.add(sign);
  box(0.04, 0.6, 0.04, gray, x - 0.06, 1.75, z, g);
  return { group: g, screen };
}

export function buildCrib() {
  const g = new THREE.Group();
  g.name = 'crib';
  const steel = std('#3f6fa8', { roughness: 0.5, metalness: 0.3 });
  const shelfMat = std('#c9cfd6', { roughness: 0.5, metalness: 0.4 });
  const x0 = -27.95, x1 = -27.45, z0 = CRIB.z - 1.7, z1 = CRIB.z + 1.7;
  for (const z of [z0, (z0 + z1) / 2 - 0.25, z1]) for (const x of [x0, x1]) box(0.05, 2.25, 0.05, steel, x, 1.125, z, g);
  for (const y of [0.45, 0.95, 1.45, 1.95]) box(x1 - x0, 0.03, (z1 - z0) - 1.0, shelfMat, (x0 + x1) / 2, y - 0.015, z0 + ((z1 - z0) - 1.0) / 2, g);
  // back panel
  box(0.02, 2.2, z1 - z0, std('#9aa6b4', { roughness: 0.8 }), x0 - 0.01, 1.1, (z0 + z1) / 2, g);
  // shadow board section
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.1), new THREE.MeshStandardMaterial({ map: shadowBoardTexture(), roughness: 0.75 }));
  board.position.set(x1 + 0.02, 1.45, z1 - 0.5);
  board.rotation.y = Math.PI / 2;
  board.receiveShadow = true;
  g.add(board);
  // drawers below the shadow board
  for (let i = 0; i < 3; i++) {
    box(0.48, 0.18, 0.95, std('#2f5d92', { roughness: 0.5, metalness: 0.2 }), (x0 + x1) / 2, 0.15 + i * 0.2, z1 - 0.5, g);
    box(0.02, 0.03, 0.3, MAT.aluminum(), x1 + 0.01, 0.17 + i * 0.2, z1 - 0.5, g);
  }
  // bins
  const binCols = ['#e8b21e', '#2e7dd1', '#d8462f', '#3d9b55'];
  let k = 0;
  for (const y of [0.45, 1.95]) for (let z = z0 + 0.25; z < z1 - 1.1; z += 0.42) {
    box(0.36, 0.18, 0.32, std(binCols[k++ % 4], { roughness: 0.6 }), (x0 + x1) / 2 + 0.05, y + 0.09, z, g);
  }
  // cage side panels (mesh look via low-opacity material)
  const mesh = new THREE.MeshStandardMaterial({ color: '#6c7a89', transparent: true, opacity: 0.22, roughness: 0.6, side: THREE.DoubleSide, depthWrite: false });
  for (const z of [z0 - 0.4, z1 + 0.4]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.4), mesh);
    p.position.set(x0 + 0.8, 1.2, z);
    g.add(p);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.36), new THREE.MeshStandardMaterial({ map: signTexture(['TOOL CRIB'], { w: 512, h: 128, font: 'bold 80px' }) }));
  sign.position.set(x1 + 0.03, 2.45, CRIB.z);
  sign.rotation.y = Math.PI / 2;
  g.add(sign);
  return g;
}

export function buildBench() {
  const g = new THREE.Group();
  g.name = 'bench';
  const body = std('#34495e', { roughness: 0.5, metalness: 0.3 });
  const top = std('#b8c0c8', { roughness: 0.35, metalness: 0.7 });
  const B = BENCH;
  box(B.w, 0.04, B.d, top, B.x, B.h - 0.02, B.z, g);
  box(B.w - 0.06, 0.03, B.d - 0.06, body, B.x, 0.32, B.z, g);
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
    box(0.04, B.h - 0.12, 0.04, body, B.x + dx * (B.w / 2 - 0.04), (B.h - 0.12) / 2 + 0.1, B.z + dz * (B.d / 2 - 0.04), g);
    const c = cyl(0.05, 0.05, 0.04, MAT.rubber(), g);
    c.rotation.z = Math.PI / 2;
    c.position.set(B.x + dx * (B.w / 2 - 0.06), 0.05, B.z + dz * (B.d / 2 - 0.06));
  }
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
  box(0.16, 0.018, 0.44, dark, FIX.qaKeyboard.x, 1.03, z, g);
  box(0.04, 0.38, 0.6, dark, FIX.qaMonitor.x + 0.02, FIX.qaMonitor.y, z, g);
  if (screenTexture) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.32), new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false }));
    s.position.set(FIX.qaMonitor.x - 0.005, FIX.qaMonitor.y, z);
    s.rotation.y = -Math.PI / 2;
    g.add(s);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.34), new THREE.MeshStandardMaterial({ map: signTexture(['QUALITY'], { bg: '#1f5fbf', w: 512, h: 128, font: 'bold 80px' }) }));
  sign.position.set(x + 0.35, 2.2, z);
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
