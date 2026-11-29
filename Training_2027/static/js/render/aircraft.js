/**
 * Procedural widebody airliner sitting on assembly cradles: fuselage with nose and upswept tail
 * cone, swept wings with raked tips, high-bypass engines, vertical and horizontal tails.
 * Proportions follow a generic 787-class twin; no livery or logos.
 */
import * as THREE from '../../vendor/three.min.js';
import { mergeGeometries } from '../../vendor/three.min.js';
import { std, MAT } from './materials.js';
import { FUSELAGE, WORKPIECES, fuselageArcPoint } from '../core/layout.js';

const R = FUSELAGE.r;
const YC = FUSELAGE.yc;
const X0 = FUSELAGE.xNose;
const X1 = FUSELAGE.xTail;

/** Paint, flush rivets and shallow seams share the same UVs on the curved skins. */
function skinFinish(withRelief) {
  const w = 2048, h = 1024;
  const paint = document.createElement('canvas');
  paint.width = w;
  paint.height = h;
  const c = paint.getContext('2d');
  const relief = withRelief ? document.createElement('canvas') : null;
  const bump = relief?.getContext('2d');
  if (relief) {
    relief.width = w;
    relief.height = h;
    bump.fillStyle = '#aaaaaa';
    bump.fillRect(0, 0, w, h);
  }
  const base = c.createLinearGradient(0, 0, 0, h);
  for (const [at, color] of [[0, '#e4e6e4'], [0.22, '#e9e8e2'], [0.44, '#dddeda'], [0.5, '#c8cdd0'], [0.78, '#d9deda'], [1, '#e4e6e4']]) {
    base.addColorStop(at, color);
  }
  c.fillStyle = base;
  c.fillRect(0, 0, w, h);
  for (let column = 0; column < 14; column++) {
    const x = column * w / 14;
    // Adjacent sheet batches have a slightly different finish.
    c.fillStyle = `rgba(91,101,106,${(column * 3 % 7) / 170})`;
    c.fillRect(x, 0, w / 14, h);
    c.fillStyle = 'rgba(88,101,107,0.24)';
    c.fillRect(x, 0, 1.6, h);
    if (bump) {
      bump.fillStyle = '#686868';
      bump.fillRect(x, 0, 2, h);
    }
    for (let y = 3; y < h; y += 8) {
      c.fillStyle = 'rgba(74,86,88,0.23)';
      c.fillRect(x + 4, y, 1.6, 1.6);
      c.fillStyle = 'rgba(255,255,252,0.6)';
      c.fillRect(x + 4, y + 1, 1.2, 0.7);
    }
  }
  for (const y of [156, 353, 476, 548, 671, 868]) {
    c.fillStyle = 'rgba(88,101,107,0.24)';
    c.fillRect(0, y, w, 1.6);
    if (bump) {
      bump.fillStyle = '#787878';
      bump.fillRect(0, y, w, 1.6);
    }
  }

  let seed = 417;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Fine paint variation and faint cleaning streaks break up reflected hangar lighting.
  for (let i = 0; i < 10000; i++) {
    const x = noise() * w, y = noise() * h;
    c.fillStyle = noise() < 0.5 ? 'rgba(255,255,250,0.09)' : 'rgba(91,95,93,0.07)';
    c.fillRect(x, y, 1 + noise() * 3, 1 + noise() * 2);
  }
  for (let i = 0; i < 165; i++) {
    const x = noise() * w, y = noise() * h, length = 10 + noise() * 52;
    const streak = c.createLinearGradient(x, y, x + length, y);
    streak.addColorStop(0, 'rgba(78,87,91,0)');
    streak.addColorStop(0.5, 'rgba(78,87,91,0.065)');
    streak.addColorStop(1, 'rgba(78,87,91,0)');
    c.fillStyle = streak;
    c.fillRect(x, y, length, 1 + noise() * 3);
  }
  const map = new THREE.CanvasTexture(paint);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = relief ? new THREE.CanvasTexture(relief) : null;
  for (const texture of [map, bumpMap]) {
    if (!texture) continue;
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = 8;
  }
  const paintProps = { map, bumpMap, bumpScale: 0.0021, roughness: 0.30, metalness: 0.07, envMapIntensity: 1.14 };
  return withRelief
    ? new THREE.MeshPhysicalMaterial({ ...paintProps, clearcoat: 0.42, clearcoatRoughness: 0.22 })
    : new THREE.MeshStandardMaterial(paintProps);
}

function doorFinish() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 448;
  const c = canvas.getContext('2d');
  c.strokeStyle = 'rgba(79,89,92,0.95)';
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(5, 5, 246, 438, 25);
  c.stroke();
  c.strokeStyle = 'rgba(248,248,242,0.8)';
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(9, 9, 238, 430, 22);
  c.stroke();
  c.fillStyle = '#636a68';
  c.beginPath();
  c.roundRect(180, 198, 48, 15, 6);
  c.fill();
  c.fillStyle = '#c2c6c4';
  c.fillRect(186, 201, 35, 5);
  c.fillStyle = '#792d29';
  c.font = 'bold 17px Arial, sans-serif';
  c.fillText('EXIT', 171, 187);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.42, metalness: 0.18 });
}

/** Zinc-rich primer over machined aluminum with a narrow break at the finished edge. */
export function primerFinish(panel = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = panel ? 512 : 128;
  const c = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const paint = c.createLinearGradient(0, 0, 0, h);
  paint.addColorStop(0, '#6d794c');
  paint.addColorStop(0.06, '#a7ae7a');
  paint.addColorStop(0.49, panel ? '#aeb28a' : '#a0ad73');
  paint.addColorStop(0.95, '#889660');
  paint.addColorStop(1, '#697649');
  c.fillStyle = paint;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 210; i++) {
    const x = (i * 619 % 771), y = (i * 211 % (h - 3)) + 1;
    c.fillStyle = i % 3 ? 'rgba(51,61,39,0.09)' : 'rgba(238,234,205,0.12)';
    c.fillRect(x, y, 6 + i * 13 % 137, 1);
  }
  c.strokeStyle = 'rgba(217,218,195,0.66)';
  c.lineWidth = panel ? 3 : 2;
  c.strokeRect(2, 2, w - 4, h - 4);
  if (panel) {
    c.fillStyle = 'rgba(44,51,36,0.65)';
    c.font = 'bold 15px monospace';
    c.fillText('ACCESS PANEL', w - 195, h - 143);
    c.font = '13px monospace';
    c.fillText('OUTBOARD', w - 195, h - 122);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.49, metalness: 0.19, ...(panel ? { side: THREE.DoubleSide } : {}) });
}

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

function fuselageGeometry(withRelief) {
  const nx = 120;
  const nt = withRelief ? 96 : 64;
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
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Rounded window face and bevel, open on the side that sits against the painted skin. */
function windowPane(w, h, depth, radius) {
  const pos = [], idx = [];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const cornersSamples = 4;
  const perimeter = corners.length * cornersSamples;
  for (const [r, z] of [[radius, -depth / 2], [radius - 0.006, depth / 2]]) {
    corners.forEach(([sx, sy], corner) => {
      for (let j = 0; j < cornersSamples; j++) {
        const angle = (corner + j / (cornersSamples - 1)) * Math.PI / 2;
        pos.push(sx * (w / 2 - radius) + Math.cos(angle) * r,
          sy * (h / 2 - radius) + Math.sin(angle) * r, z);
      }
    });
  }
  const centre = pos.length / 3;
  pos.push(0, 0, depth / 2);
  for (let i = 0; i < perimeter; i++) {
    const next = (i + 1) % perimeter;
    const front = i + perimeter, frontNext = next + perimeter;
    idx.push(i, next, front, next, frontNext, front, centre, front, frontNext);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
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
  const shell = new THREE.Mesh(new THREE.LatheGeometry(pts, 52), std('#dadfdf', { roughness: 0.32, metalness: 0.15, side: THREE.DoubleSide }));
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
  const bladePositions = [], bladeIndices = [];
  for (let blade = 0; blade < 22; blade++) {
    const sweep = blade * Math.PI * 2 / 22;
    const first = bladePositions.length / 3;
    for (let i = 0; i <= 4; i++) {
      const u = i / 4, r = 0.31 + 0.81 * u;
      const angle = sweep + u * u * 0.45;
      bladePositions.push(0.335 + u * 0.035, Math.sin(angle) * r, Math.cos(angle) * r);
      bladePositions.push(0.41, Math.sin(angle + 0.18 - u * 0.055) * r, Math.cos(angle + 0.18 - u * 0.055) * r);
      if (i < 4) {
        const p = first + i * 2;
        bladeIndices.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
      }
    }
  }
  const blades = new THREE.BufferGeometry();
  blades.setAttribute('position', new THREE.Float32BufferAttribute(bladePositions, 3));
  blades.setIndex(bladeIndices);
  blades.computeVertexNormals();
  g.add(new THREE.Mesh(blades, std('#8f9899', { metalness: 0.72, roughness: 0.3, side: THREE.DoubleSide })));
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

export function buildAircraft(quality = 'medium') {
  const g = new THREE.Group();
  g.name = 'aircraft';
  const withRelief = quality !== 'low';
  const fus = new THREE.Mesh(fuselageGeometry(withRelief), skinFinish(withRelief));
  fus.castShadow = true;
  fus.receiveShadow = true;
  fus.name = 'fuselage';
  g.add(fus);

  // Windows (both sides) and cockpit glazing.
  const trimGeo = windowPane(0.295, 0.44, 0.027, 0.072);
  const glassGeo = windowPane(0.254, 0.399, 0.019, 0.059);
  const winMat = std('#4d5b63', { roughness: 0.19, metalness: 0.73, envMapIntensity: 1.6 });
  const trimMat = std('#626b6c', { roughness: 0.38, metalness: 0.6 });
  const wins = [];
  for (let x = -22.5; x < 10.5; x += 0.92) {
    if (Math.abs(x + 21) < 0.8 || Math.abs(x + 4.5) < 0.8 || Math.abs(x - 8.5) < 0.8) continue; // doors
    wins.push(x);
  }
  const trim = new THREE.InstancedMesh(trimGeo, trimMat, wins.length * 2);
  const glass = new THREE.InstancedMesh(glassGeo, winMat, wins.length * 2);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const unit = new THREE.Vector3(1, 1, 1);
  const zAxis = new THREE.Vector3(0, 0, 1);
  const shade = new THREE.Color();
  let k = 0;
  for (const x of wins) for (const side of [1, -1]) {
    const th = Math.acos(0.7 / R);
    const p = new THREE.Vector3(x, YC + R * Math.cos(th), side * R * Math.sin(th));
    const n = new THREE.Vector3(0, Math.cos(th), side * Math.sin(th));
    q.setFromUnitVectors(zAxis, n);
    m4.compose(p.addScaledVector(n, 0.002), q, unit);
    trim.setMatrixAt(k, m4);
    m4.compose(p.addScaledVector(n, 0.009), q, unit);
    glass.setMatrixAt(k, m4);
    shade.setScalar(0.38 + (k * 17 % 19) / 37);
    glass.setColorAt(k++, shade);
  }
  g.add(trim, glass);

  const doorMat = doorFinish();
  for (const x of [-21, -4.5, 8.5]) {
    g.add(skinPatch(x, YC + 0.25, 1.04, 1.8, 0.009, doorMat));
  }
  g.add(noseGlazing(), lowerSkinServicePanels());

  // Wings with engines.
  const wingMat = std('#d9ddde', { roughness: 0.31, metalness: 0.24, side: THREE.DoubleSide });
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

  // The saddles are made to the fuselage profile at their station.
  const cradleMat = std('#434b4f', { roughness: 0.54, metalness: 0.34 });
  for (const x of [-25.0, -1.5, 13]) g.add(assemblyCradle(x, cradleMat));
  for (const side of [1, -1]) {
    const jack = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 2.9, 12), cradleMat);
    jack.position.set(9.5, 1.45, side * 17);
    jack.castShadow = true;
    g.add(jack);
  }
  return g;
}

/** Individual cockpit panes follow the radome and sit in narrow metal frames. */
function noseGlazing() {
  const breaks = [-1.4, -0.94, -0.49, 0, 0.49, 0.94, 1.4];
  const cockpit = new THREE.Group();
  cockpit.name = 'cockpit windows';
  const frame = std('#8a959b', { roughness: 0.34, metalness: 0.62 });
  const gasket = std('#282e31', { roughness: 0.68 });
  const glass = std('#253743', { roughness: 0.13, metalness: 0.66, envMapIntensity: 1.42 });
  const pane = (u, angle, out) => {
    const sweep = Math.pow(Math.abs(angle) / 1.4, 1.7);
    const front = 2.28 + 0.66 * sweep, back = 3.69 + 0.65 * sweep;
    const x = X0 + THREE.MathUtils.lerp(front, back, u);
    const { r, yc } = fuselageSection(x);
    return [x, yc + (r + out) * Math.cos(angle), (r + out) * Math.sin(angle)];
  };
  for (const [material, gap, border, out] of [[frame, 0, 0, 0.020], [gasket, 0.017, 0.024, 0.026], [glass, 0.027, 0.048, 0.030]]) {
    const layer = breaks.slice(1).map((angle, i) => curvedSkin(5, 9, (u, v) => pane(
      THREE.MathUtils.lerp(border, 1 - border, u), THREE.MathUtils.lerp(breaks[i] + gap, angle - gap, v), out,
    )));
    cockpit.add(new THREE.Mesh(mergeGeometries(layer), material));
  }
  return cockpit;
}

function curvedSkin(rows, cols, point) {
  const positions = [], indices = [];
  for (let row = 0; row <= rows; row++) for (let col = 0; col <= cols; col++) {
    positions.push(...point(row / rows, col / cols));
  }
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const a = row * (cols + 1) + col, b = a + cols + 1;
    indices.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function lowerSkinServicePanels() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = 'rgba(62,70,72,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(9, 9, 238, 110, 15);
  ctx.stroke();
  ctx.fillStyle = 'rgba(65,73,73,0.76)';
  for (const y of [17, 111]) for (let x = 26; x <= 230; x += 34) {
    ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.font = 'bold 12px monospace';
  ctx.fillText('SERVICE ACCESS', 28, 37);
  ctx.fillRect(191, 83, 24, 4);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.49, transparent: true, depthWrite: false });
  const group = new THREE.Group();
  for (const [x, y, size] of [[-23.35, 2.02, 0.65], [-19.25, 2.14, 0.56], [-9.8, 2.13, 0.66]]) {
    group.add(skinPatch(x, y, size, size * 0.51, 0.014, material));
  }
  return group;
}

function assemblyCradle(x, frame) {
  const group = new THREE.Group();
  const batches = new Map();
  const piece = (material, geometry) => {
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(geometry);
  };
  const block = (mat, w, h, d, px, py, pz) => piece(mat, new THREE.BoxGeometry(w, h, d).translate(px, py, pz));
  const strut = (mat, radius, from, to) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const span = b.clone().sub(a);
    const geometry = new THREE.CylinderGeometry(radius, radius, span.length(), 12);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.normalize()));
    piece(mat, geometry.translate(...a.lerp(b, 0.5).toArray()));
  };
  const bearing = std('#8d9290', { metalness: 0.76, roughness: 0.28 });
  const painted = std('#ab7c33', { roughness: 0.53, metalness: 0.25 });
  const padded = std('#2e3031', { roughness: 0.92, side: THREE.DoubleSide });
  const station = fuselageSection(x);
  for (const z of [-1.47, 1.47]) {
    const saddleY = station.yc - Math.sqrt((station.r + 0.055) ** 2 - z * z);
    block(frame, 1.26, 0.10, 1.19, 0, 0.05, z);
    block(frame, 0.40, 0.48, 0.32, 0, 0.28, z);
    block(painted, 0.29, 0.48, 0.29, 0, saddleY - 0.43, z);
    strut(bearing, 0.079, [0, 0.49, z], [0, saddleY - 0.13, z]);
    block(bearing, 0.47, 0.12, 0.34, 0, saddleY - 0.07, z);
    strut(frame, 0.036, [-0.50, 0.12, z + Math.sign(z) * 0.40], [-0.13, 0.64, z]);
    strut(frame, 0.036, [0.50, 0.12, z + Math.sign(z) * 0.40], [0.13, 0.64, z]);
    for (const dx of [-0.5, 0.5]) for (const dz of [-0.46, 0.46]) {
      piece(bearing, new THREE.CylinderGeometry(0.029, 0.029, 0.015, 6).translate(dx, 0.106, z + dz));
    }
  }
  block(frame, 0.42, 0.12, 3.47, 0, 0.11, 0);
  for (const [material, width, offset] of [[frame, 1.00, 0.117], [padded, 0.94, 0.014]]) {
    const saddle = curvedSkin(8, 24, (u, v) => {
      const dx = (u - 0.5) * width;
      const { r, yc } = fuselageSection(x + dx);
      const angle = Math.PI + (v - 0.5) * 1.42;
      return [dx, yc + (r + offset) * Math.cos(angle), (r + offset) * Math.sin(angle)];
    });
    const mesh = new THREE.Mesh(saddle, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const dx of [-0.47, 0.47]) {
    const { r, yc } = fuselageSection(x + dx);
    piece(padded, curvedSkin(1, 24, (u, v) => {
      const angle = Math.PI + (v - 0.5) * 1.42;
      const radius = r + THREE.MathUtils.lerp(0.014, 0.119, u);
      return [dx, yc + radius * Math.cos(angle), radius * Math.sin(angle)];
    }));
  }
  for (const [material, geometries] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.position.x = x;
  return group;
}

/** Workpiece geometry on the skin: the splice strap or the access-panel opening. */
export function buildWorkpieceBase(wpId) {
  const wp = WORKPIECES[wpId];
  const g = new THREE.Group();
  if (!wp) return g;
  if (wp.kind === 'strap') {
    const edge = std('#717c64', { roughness: 0.43, metalness: 0.38 });
    g.add(skinPatch(wp.cx, wp.cy, wp.len + 0.007, wp.width + 0.007, 0.003, edge, 'strap-edge'));
    g.add(skinPatch(wp.cx, wp.cy, wp.len, wp.width, 0.006, primerFinish(), 'strap'));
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
    // Layer the flange, bevel and dark interior within the original panel mounting envelope.
    g.add(skinPatch(wp.cx, wp.cy, wp.w + 0.08, wp.h + 0.08, 0.001, std('#b5bbb8', { roughness: 0.45, metalness: 0.5 }), 'frame'));
    g.add(skinPatch(wp.cx, wp.cy, wp.w - 0.07, wp.h - 0.07, 0.002, std('#636d65', { roughness: 0.65, metalness: 0.26 }), 'flange'));
    g.add(skinPatch(wp.cx, wp.cy, wp.w - 0.12, wp.h - 0.12, 0.004, std('#222a2a', { roughness: 0.94 }), 'opening'));
    const receiver = new THREE.CircleGeometry(0.0105, 14);
    const receiverMat = std('#424a43', { roughness: 0.78, metalness: 0.34 });
    for (const h of wp.holes) {
      const p = fuselageArcPoint(wp.cx + h.u, wp.cy, h.v, 0.006);
      const m = new THREE.Mesh(receiver, receiverMat);
      m.position.set(p.x, p.y, p.z);
      m.lookAt(p.x + p.n.x, p.y + p.n.y, p.z + p.n.z);
      g.add(m);
    }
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
