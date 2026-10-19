/** Hangar / factory building: floor, painted lines, walls, columns, roof trusses, lights, crane. */
import * as THREE from '../../vendor/three.min.js';
import { std, MAT, floorTexture, hazardTexture, wallTexture, signTexture } from './materials.js';
import { WORK_AREA } from '../core/layout.js';

const H = { x0: -62, x1: 44, z0: -36, z1: 34, roof: 21 };

export function buildFactory(quality) {
  const g = new THREE.Group();
  g.name = 'factory';

  // Floor
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.42, metalness: 0.05, color: '#d5dade' });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(H.x1 - H.x0, H.z1 - H.z0), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((H.x0 + H.x1) / 2, 0, (H.z0 + H.z1) / 2);
  floor.receiveShadow = true;
  g.add(floor);

  // Aisle lines (walkway) and work-area hazard tape.
  const lineMat = std('#f4f1e6', { roughness: 0.5 });
  const yellow = std('#f2c200', { roughness: 0.5 });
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
    g.add(c);
    const d = c.clone();
    d.rotation.z = -0.5;
    d.position.set(x, 0.004, 13.85);
    g.add(d);
  }
  const hz = hazardTexture();
  const tape = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const t = hz.clone();
    t.needsUpdate = true;
    t.repeat.set(len / 1.2, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.1), new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 }));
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
  const stencil = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshBasicMaterial({
    map: signTexture('WORK AREA', { bg: 'rgba(0,0,0,0)', fg: 'rgba(255,214,0,0.85)', w: 512, h: 128, font: 'bold 92px' }), transparent: true, depthWrite: false,
  }));
  stencil.rotation.set(-Math.PI / 2, 0, 0);
  stencil.position.set(-13.2, 0.007, 7.9);
  g.add(stencil);

  // Walls
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(), color: '#dfe5ec', roughness: 0.7 });
  const wall = (w, h, x, z, ry) => {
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
  const front = wall(H.x1 - H.x0, H.roof, (H.x0 + H.x1) / 2, H.z1, Math.PI);
  front.material = std('#d3dae2', { roughness: 0.8 });
  // Lower wall wainscot (blue band) and clerestory windows.
  const band = std('#25467a', { roughness: 0.6 });
  const bandMesh = new THREE.Mesh(new THREE.BoxGeometry(H.x1 - H.x0, 2.4, 0.1), band);
  bandMesh.position.set((H.x0 + H.x1) / 2, 1.2, H.z0 + 0.06);
  g.add(bandMesh);
  const winMat = new THREE.MeshStandardMaterial({ color: '#cfe6ff', emissive: '#b9d8ff', emissiveIntensity: 0.9, roughness: 0.2 });
  for (let x = H.x0 + 6; x < H.x1 - 4; x += 8) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 2.4), winMat);
    w.position.set(x, 16.5, H.z0 + 0.08);
    g.add(w);
  }
  const sideWin = new THREE.Mesh(new THREE.PlaneGeometry(H.z1 - H.z0 - 8, 2.4), winMat);
  sideWin.position.set(H.x0 + 0.08, 16.5, 0);
  sideWin.rotation.y = Math.PI / 2;
  g.add(sideWin);

  // Columns along the back and side walls.
  const colMat = std('#8b96a3', { roughness: 0.5, metalness: 0.3 });
  const colGeo = new THREE.BoxGeometry(0.6, H.roof, 0.6);
  for (let x = H.x0 + 2; x < H.x1; x += 12) {
    const c = new THREE.Mesh(colGeo, colMat);
    c.position.set(x, H.roof / 2, H.z0 + 0.4);
    c.castShadow = quality !== 'low';
    g.add(c);
  }
  for (let z = H.z0 + 10; z < H.z1; z += 12) {
    const c = new THREE.Mesh(colGeo, colMat);
    c.position.set(H.x0 + 0.4, H.roof / 2, z);
    g.add(c);
  }

  // Roof: deck plus repeated steel trusses and high-bay lights.
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(H.x1 - H.x0, H.z1 - H.z0), std('#c8ced6', { roughness: 0.9, side: THREE.DoubleSide }));
  roof.rotation.x = Math.PI / 2;
  roof.position.set((H.x0 + H.x1) / 2, H.roof, (H.z0 + H.z1) / 2);
  g.add(roof);
  const truss = buildTruss(H.z1 - H.z0);
  const lampGeo = new THREE.CylinderGeometry(0.55, 0.7, 0.35, 20);
  const lampMat = new THREE.MeshStandardMaterial({ color: '#f7f7f2', emissive: '#fffbe8', emissiveIntensity: 2.2 });
  const lampHousing = std('#4b525b', { roughness: 0.5, metalness: 0.5 });
  for (let x = H.x0 + 4; x < H.x1; x += 10) {
    const tr = truss.clone();
    tr.position.set(x, H.roof - 2.4, (H.z0 + H.z1) / 2);
    g.add(tr);
    for (let z = H.z0 + 7; z < H.z1 - 2; z += 9) {
      const lamp = new THREE.Group();
      const hsg = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.75, 0.6, 20, 1, true), lampHousing);
      const lens = new THREE.Mesh(lampGeo, lampMat);
      lens.position.y = -0.3;
      lens.scale.set(0.9, 0.2, 0.9);
      lamp.add(hsg, lens);
      lamp.position.set(x, H.roof - 4.2, z);
      g.add(lamp);
    }
  }

  // Overhead crane bridge across the hangar.
  const crane = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.2, H.z1 - H.z0 - 2), MAT.steelYellow());
  beam.position.set(0, 15.5, (H.z0 + H.z1) / 2);
  const trolley = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 1.8), std('#2e3a48', { metalness: 0.4, roughness: 0.5 }));
  trolley.position.set(0, 14.6, -12);
  const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 6, 6), MAT.darkSteel());
  hook.position.set(0, 11.2, -12);
  crane.add(beam, trolley, hook);
  crane.position.x = 8;
  g.add(crane);
  for (const z of [H.z0 + 1, H.z1 - 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(H.x1 - H.x0, 0.6, 0.5), MAT.steelYellow());
    rail.position.set((H.x0 + H.x1) / 2, 16.4, z);
    g.add(rail);
  }

  // Wall signage.
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 3), new THREE.MeshStandardMaterial({
    map: signTexture(['TIME STUDY TRAINING CELL', 'Work Analysis · Tracking · Time Standards'], { w: 1024, h: 220, font: 'bold 84px' }), roughness: 0.6,
  }));
  sign.position.set(-14, 11.5, H.z0 + 0.12);
  g.add(sign);
  const safety = new THREE.Mesh(new THREE.PlaneGeometry(7, 2), new THREE.MeshStandardMaterial({
    map: signTexture(['SAFETY GLASSES REQUIRED', 'Hearing protection near drilling'], { bg: '#1A7A4A', w: 1024, h: 290, font: 'bold 80px' }), roughness: 0.6,
  }));
  safety.position.set(H.x0 + 0.14, 6, 8);
  safety.rotation.y = Math.PI / 2;
  g.add(safety);

  // Background clutter: racking along the back wall.
  const rackMat = std('#e06a1b', { roughness: 0.5, metalness: 0.2 });
  const shelfMat = std('#5d6a78', { roughness: 0.6, metalness: 0.2 });
  const boxMat = [std('#c9a26b'), std('#8a9bb0'), std('#6b7f5b'), std('#b54a3a')];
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
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.7 + ((i + k) % 3) * 0.12, 0.6 + ((i * k) % 4) * 0.12, 0.8), boxMat[(i + k) % 4]);
        b.position.set(-0.9 + k * 0.9, y + 0.36, 0);
        rack.add(b);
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
