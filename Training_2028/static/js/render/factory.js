/** Hangar / factory building: floor, painted lines, walls, columns, roof trusses, lights, crane. */
import * as THREE from '../../vendor/three.min.js';
import { std, MAT, floorTexture, hazardTexture, wallTexture, signTexture } from './materials.js';
import { WORK_AREA } from '../core/layout.js';

const H = { x0: -62, x1: 44, z0: -36, z1: 34, roof: 21 };

function solid(parent, material, size, position) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function clerestory(parent, glass, frame, position, rotation = 0) {
  const window = new THREE.Group();
  window.position.set(...position);
  window.rotation.y = rotation;
  parent.add(window);
  solid(window, frame, [6.32, 2.52, 0.11], [0, 0, 0]);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(6.15, 2.34), glass);
  pane.position.z = 0.061;
  window.add(pane);
  for (const x of [-2.05, 0, 2.05]) solid(window, frame, [0.065, 2.37, 0.05], [x, 0, 0.085]);
  solid(window, frame, [6.17, 0.061, 0.05], [0, -0.48, 0.085]);
}

function tiled(texture, across, along) {
  if (!texture) return null;
  const map = texture.clone();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(across, along);
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

function floorJoints(width, depth) {
  const spans = [];
  for (let x = H.x0 + 5.2; x < H.x1; x += 5.2) spans.push([x, (H.z0 + H.z1) / 2, 0.014, depth]);
  for (let z = H.z0 + 4.8; z < H.z1; z += 4.8) spans.push([(H.x0 + H.x1) / 2, z, width, 0.014]);
  const geom = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const joints = new THREE.InstancedMesh(geom, new THREE.MeshStandardMaterial({ color: '#595651', roughness: 0.9 }), spans.length);
  const transform = new THREE.Matrix4();
  spans.forEach(([x, z, w, d], index) => {
    joints.setMatrixAt(index, transform.makeScale(w, 1, d).setPosition(x, 0.001, z));
  });
  joints.receiveShadow = true;
  return joints;
}

export function buildFactory(quality, surfaces = {}) {
  const g = new THREE.Group();
  g.name = 'factory';
  const width = H.x1 - H.x0, depth = H.z1 - H.z0;
  const centerX = (H.x0 + H.x1) / 2, centerZ = (H.z0 + H.z1) / 2;

  // Floor
  const made = !surfaces.floor && floorTexture();
  const repeats = [width / 3.1, depth / 3.1];
  const floorMat = new THREE.MeshStandardMaterial({
    map: made || tiled(surfaces.floor, ...repeats),
    ...(made && { bumpMap: made, bumpScale: 0.014 }),
    normalMap: tiled(surfaces.floorNormal, ...repeats),
    normalScale: new THREE.Vector2(0.29, 0.29),
    roughnessMap: tiled(surfaces.floorRoughness, ...repeats),
    roughness: surfaces.floorRoughness ? 0.49 : 0.43,
    color: '#d4dce4', metalness: 0.13, envMapIntensity: 1.45,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(centerX, 0, centerZ);
  floor.receiveShadow = true;
  g.add(floor);
  if (surfaces.floor) g.add(floorJoints(width, depth));

  // Aisle lines (walkway) and work-area hazard tape.
  const lineMat = new THREE.MeshStandardMaterial({ color: '#ccc9bb', roughness: 0.47 });
  const yellow = new THREE.MeshStandardMaterial({ color: '#dea51c', roughness: 0.48 });
  const strip = (x0, x1, z0, z1, mat, y = 0.004) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0)), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  strip(H.x0 + 2, H.x1 - 2, 12.2, 12.32, yellow);
  strip(H.x0 + 2, H.x1 - 2, 14.88, 15.0, yellow);
  // pedestrian chevrons in the aisle
  for (let x = -44; x < 30; x += 6) {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.14), lineMat);
    c.rotation.x = -Math.PI / 2;
    c.rotation.z = 0.5;
    c.position.set(x, 0.004, 13.25);
    c.receiveShadow = true;
    g.add(c);
    const d = c.clone();
    d.rotation.z = -0.5;
    d.position.set(x, 0.004, 13.85);
    g.add(d);
  }
  const hazardMat = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.49 });
  const tape = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const geo = new THREE.PlaneGeometry(len, 0.1);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 1.2);
    const m = new THREE.Mesh(geo, hazardMat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -Math.atan2(z1 - z0, x1 - x0);
    m.position.set((x0 + x1) / 2, 0.006, (z0 + z1) / 2);
    m.receiveShadow = true;
    g.add(m);
  };
  const wa = WORK_AREA;
  tape(wa.x0, wa.z0, wa.x1, wa.z0);
  tape(wa.x1, wa.z0, wa.x1, wa.z1);
  tape(wa.x0, wa.z1, wa.x1, wa.z1);
  tape(wa.x0, wa.z0, wa.x0, wa.z1);
  // Floor stencil inside the work area.
  const stencil = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshStandardMaterial({
    map: signTexture('WORK AREA', { bg: 'rgba(0,0,0,0)', fg: 'rgba(255,214,0,0.85)', w: 512, h: 128, font: 'bold 92px' }), transparent: true, depthWrite: false,
  }));
  stencil.receiveShadow = true;
  stencil.rotation.set(-Math.PI / 2, 0, 0);
  stencil.position.set(-13.2, 0.007, 7.9);
  g.add(stencil);

  g.traverse((o) => {
    if (o.material?.isMeshStandardMaterial) o.material.userData.slab = true;
  });

  // Walls
  const wallMaterials = new Map();
  const wall = (w, h, x, z, ry) => {
    if (!wallMaterials.has(w)) {
      const cladding = !surfaces.wall && wallTexture();
      wallMaterials.set(w, new THREE.MeshStandardMaterial({
        map: cladding || tiled(surfaces.wall, w / 2.7, h / 2.7),
        ...(cladding && { bumpMap: cladding, bumpScale: 0.045 }),
        normalMap: tiled(surfaces.wallNormal, w / 2.7, h / 2.7),
        color: '#ecebe6', roughness: 0.68, metalness: 0.12,
      }));
    }
    const wallMat = wallMaterials.get(w);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
    m.position.set(x, h / 2, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  wall(H.x1 - H.x0, H.roof, (H.x0 + H.x1) / 2, H.z0, 0);
  wall(H.z1 - H.z0, H.roof, H.x0, (H.z0 + H.z1) / 2, Math.PI / 2);
  wall(H.z1 - H.z0, H.roof, H.x1, (H.z0 + H.z1) / 2, -Math.PI / 2);
  wall(H.x1 - H.x0, H.roof, (H.x0 + H.x1) / 2, H.z1, Math.PI);
  // Lower wall wainscot (blue band) and clerestory windows.
  const band = std('#2d4962', { roughness: 0.68 });
  const windowFrame = std('#60676a', { roughness: 0.58, metalness: 0.23 });
  for (const z of [H.z0 + 0.06, H.z1 - 0.06]) solid(g, band, [width, 2.4, 0.10], [centerX, 1.2, z]);
  for (const x of [H.x0 + 0.06, H.x1 - 0.06]) solid(g, band, [0.10, 2.4, depth], [x, 1.2, centerZ]);
  const winMat = new THREE.MeshStandardMaterial({ color: '#abbfcb', emissive: '#bbd5e7', emissiveIntensity: 1.18, roughness: 0.3 });
  for (let x = H.x0 + 6; x < H.x1 - 4; x += 8) {
    clerestory(g, winMat, windowFrame, [x, 16.5, H.z0 + 0.08]);
  }
  for (let z = H.z0 + 6; z < H.z1 - 4; z += 8) {
    clerestory(g, winMat, windowFrame, [H.x0 + 0.08, 16.5, z], Math.PI / 2);
  }
  // Service conduit and impact guards below the high windows.
  for (const y of [3.1, 3.35, 6.55]) {
    solid(g, windowFrame, [width, 0.085, 0.11], [centerX, y, H.z0 + 0.91]);
    solid(g, windowFrame, [0.11, 0.085, depth], [H.x0 + 0.91, y, centerZ]);
  }
  for (let z = H.z0 + 10; z < H.z1; z += 12) {
    for (const y of [0.4, 1.04]) solid(g, MAT.steelYellow(), [0.76, 0.43, 0.76], [H.x0 + 0.44, y, z]);
    solid(g, windowFrame, [0.76, 0.21, 0.76], [H.x0 + 0.44, 0.72, z]);
    solid(g, windowFrame, [0.32, 2.5, 1.34], [H.x0 + 0.21, 1.25, z + 4]);
    solid(g, band, [0.32, 2.39, 1.2], [H.x0 + 0.24, 1.195, z + 4]);
    solid(g, winMat, [0.06, 0.23, 0.55], [H.x0 + 0.4, 2.8, z + 4]);
  }
  // Closed, segmented hangar doors on the east wall.
  const door = std('#787b77', { roughness: 0.63, metalness: 0.36 });
  const track = std('#555a5a', { roughness: 0.51, metalness: 0.46 });
  for (let i = 0; i < 14; i++) solid(g, door, [0.17, 0.90, 37.8], [H.x1 - 0.15, 0.49 + i * 0.955, -0.9]);
  for (const z of [-20, -10.5, -1, 8.5, 18]) solid(g, track, [0.32, 13.60, 0.12], [H.x1 - 0.20, 6.8, z]);
  solid(g, track, [0.41, 0.27, 38.6], [H.x1 - 0.22, 13.55, -0.9]);

  // Columns along the back and side walls.
  const colMat = std('#8b96a3', { roughness: 0.5, metalness: 0.3 });
  const colGeo = new THREE.BoxGeometry(0.6, H.roof, 0.6);
  for (let x = H.x0 + 2; x < H.x1; x += 12) {
    const c = new THREE.Mesh(colGeo, colMat);
    c.position.set(x, H.roof / 2, H.z0 + 0.4);
    c.castShadow = quality !== 'low';
    g.add(c);
    solid(g, windowFrame, [0.92, 0.16, 0.92], [x, 0.08, H.z0 + 0.54]);
    solid(g, windowFrame, [0.67, 0.54, 0.79], [x, 14.63, H.z0 + 0.43]);
  }
  for (let z = H.z0 + 10; z < H.z1; z += 12) {
    const c = new THREE.Mesh(colGeo, colMat);
    c.position.set(H.x0 + 0.4, H.roof / 2, z);
    g.add(c);
  }

  // Roof: deck plus repeated steel trusses and high-bay lights.
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(H.x1 - H.x0, H.z1 - H.z0), std('#b6b8b5', { roughness: 0.82, side: THREE.DoubleSide }));
  roof.rotation.x = Math.PI / 2;
  roof.position.set((H.x0 + H.x1) / 2, H.roof, (H.z0 + H.z1) / 2);
  g.add(roof);
  // Roof glazing aligned with the light projected onto the slab in lighting.js.
  const sky = new THREE.MeshBasicMaterial({ color: '#edf8ff', toneMapped: false });
  const mullion = std('#657283', { metalness: 0.28 });
  for (let x = -3 - 0.62 * H.roof - 40; x < H.x1 - 4; x += 10) {
    for (let z = 1.05 * H.roof - 54; z < H.z1 - 2; z += 9) {
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 3.8), sky);
      glass.rotation.x = Math.PI / 2;
      glass.position.set(x, H.roof - 0.05, z);
      g.add(glass);
      for (const dx of [-2, 0, 2]) solid(g, mullion, [0.12, 0.12, 3.81], [x + dx, H.roof - 0.12, z]);
    }
  }
  const truss = buildTruss(H.z1 - H.z0);
  const lampGeo = new THREE.CylinderGeometry(0.55, 0.7, 0.35, 20);
  const housingGeo = new THREE.CylinderGeometry(0.42, 0.75, 0.6, 20, 1, true);
  const lampMat = new THREE.MeshStandardMaterial({ color: '#f7f7f2', emissive: '#fffbe8', emissiveIntensity: 2.6 });
  const lampHousing = std('#4b525b', { roughness: 0.5, metalness: 0.5 });
  for (let x = H.x0 + 4; x < H.x1; x += 10) {
    const tr = truss.clone();
    tr.position.set(x, H.roof - 2.4, (H.z0 + H.z1) / 2);
    g.add(tr);
    for (let z = H.z0 + 7; z < H.z1 - 2; z += 9) {
      const lamp = new THREE.Group();
      const hsg = new THREE.Mesh(housingGeo, lampHousing);
      const lens = new THREE.Mesh(lampGeo, lampMat);
      lens.position.y = -0.3;
      lens.scale.set(0.9, 0.2, 0.9);
      lamp.add(hsg, lens);
      solid(lamp, lampHousing, [0.043, 2.1, 0.043], [0, 1.25, 0]);
      lamp.position.set(x, H.roof - 4.2, z);
      g.add(lamp);
    }
  }
  for (let z = H.z0 + 8; z < H.z1; z += 9) {
    solid(g, windowFrame, [width, 0.22, 0.12], [centerX, H.roof - 0.28, z]);
  }

  // Overhead crane bridge across the hangar.
  const crane = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.2, H.z1 - H.z0 - 2), MAT.steelYellow());
  beam.position.set(0, 15.5, (H.z0 + H.z1) / 2);
  for (const y of [14.96, 16.04]) solid(crane, MAT.steelYellow(), [1.23, 0.13, depth - 2], [0, y, centerZ]);
  const trolley = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 1.8), std('#2e3a48', { metalness: 0.4, roughness: 0.5 }));
  trolley.position.set(0, 14.6, -12);
  const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 6, 6), MAT.darkSteel());
  hook.position.set(0, 11.2, -12);
  solid(crane, MAT.steelYellow(), [0.51, 0.32, 0.34], [0, 8.10, -12]);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.048, 7, 12, Math.PI * 1.62), MAT.darkSteel());
  shackle.rotation.z = Math.PI * 0.19;
  shackle.position.set(0, 7.88, -12);
  crane.add(shackle);
  crane.add(beam, trolley, hook);
  crane.position.x = 8;
  g.add(crane);
  for (const z of [H.z0 + 1, H.z1 - 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(H.x1 - H.x0, 0.6, 0.5), MAT.steelYellow());
    rail.position.set((H.x0 + H.x1) / 2, 16.4, z);
    g.add(rail);
  }

  // Center each sign in a clear bay, in front of the uprights and above
  // the conduit. Use a bold subtitle with a separate baseline.
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.75), new THREE.MeshBasicMaterial({
    map: signTexture(['TIME STUDY TRAINING CELL', 'Work Analysis · Tracking · Time Standards'], { w: 1536, h: 384, font: 'bold 112px' }), fog: false,
  }));
  sign.position.set(-18, 10.2, H.z0 + 0.83);
  g.add(sign);
  const safety = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 2.95), new THREE.MeshBasicMaterial({
    map: signTexture(['SAFETY GLASSES REQUIRED', 'Hearing protection near drilling'], { bg: '#12603d', w: 1536, h: 416, font: 'bold 112px' }), fog: false,
  }));
  safety.position.set(H.x0 + 0.83, 9.2, 4);
  safety.rotation.y = Math.PI / 2;
  g.add(safety);

  // Background clutter: racking along the back wall.
  const rackMat = std('#8c6741', { roughness: 0.56, metalness: 0.22 });
  const shelfMat = std('#4d5659', { roughness: 0.62, metalness: 0.25 });
  const boxMat = ['#a98f70', '#998064', '#68767a', '#7d8279'].map((color) => std(color, { roughness: 0.89 }));
  const tapeMat = std('#b8aa89', { roughness: 0.71 });
  const labelMat = std('#cbc6b8', { roughness: 0.91 });
  for (let i = 0; i < 9; i++) {
    const rack = new THREE.Group();
    for (const dx of [-1.4, 1.4]) for (const dz of [-0.5, 0.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 5, 0.1), rackMat);
      post.position.set(dx, 2.5, dz);
      rack.add(post);
    }
    for (let y = 0.4; y < 5; y += 1.5) {
      const sh = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.08, 1.1), shelfMat);
      sh.position.y = y;
      rack.add(sh);
      for (let k = 0; k < 3; k++) {
        const x = -0.9 + k * 0.9;
        const width = 0.65 + ((i + k) % 3) * 0.102;
        const height = 0.6 + ((i * k) % 4) * 0.12;
        solid(rack, boxMat[(i + k) % 4], [width, height, 0.8], [x, y + 0.04 + height / 2, 0]);
        solid(rack, tapeMat, [0.09, 0.009, 0.801], [x, y + height + 0.045, 0]);
        solid(rack, labelMat, [0.15, 0.095, 0.008], [x - width * 0.24, y + height * 0.60, 0.402]);
      }
    }
    rack.position.set(-50 + i * 3.2, 0, H.z0 + 1.8);
    g.add(rack);
  }
  return g;
}

function buildTruss(span) {
  const g = new THREE.Group();
  const mat = std('#9aa5b1', { roughness: 0.5, metalness: 0.4 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, span), mat);
  top.position.y = 2.0;
  const bot = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, span), mat);
  g.add(top, bot);
  const n = Math.floor(span / 2.4);
  for (let i = 0; i <= n; i++) {
    const z = -span / 2 + i * (span / n);
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 0.12), mat);
    v.position.set(0, 1.0, z);
    g.add(v);
    if (i < n) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.1, Math.hypot(2.0, span / n), 0.1), mat);
      d.position.set(0, 1.0, z + span / n / 2);
      d.rotation.x = (i % 2 ? 1 : -1) * Math.atan2(span / n, 2.0);
      g.add(d);
    }
  }
  return g;
}

export const HANGAR = H;
