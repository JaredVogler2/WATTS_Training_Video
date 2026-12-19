/**
 * Unbranded Boeing 787-9 training model on assembly cradles. Dimensions and
 * silhouettes adapted from Boeing D6-58333, Rev Q, §2.2.2. The circular
 * work station is shared with the existing drill and panel contact solver.
 */
import * as THREE from '../../vendor/three.min.js';
import { mergeGeometries } from '../../vendor/three.min.js';
import { addFlyingSurfaces } from './dreamlinerWings.js';
import { std } from './materials.js';
import { FUSELAGE, CRADLES, WORKPIECES, fuselageArcPoint } from '../core/layout.js';

const R = FUSELAGE.r;
const YC = FUSELAGE.yc;
const X0 = FUSELAGE.xNose;
const X1 = FUSELAGE.xTail;

/** Painted composite barrels have a continuous finish. Small variations in
 * the topcoat catch the skylights without a stamped grid of lap joints. */
function skinFinish(withRelief) {
  const size = 1536;
  function layer(color) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, size, size);
    return ctx;
  }
  const paint = layer('#e4e8e9');
  const relief = withRelief && layer('#b6b6b6');
  let seed = 417;
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

  // Very shallow ripples between frames catch the reflection of the high-bay lights.
  for (let i = 0; i < 145; ++i) {
    const x = noise() * size, y = noise() * size, r = 15 + noise() * 140;
    for (const ctx of [paint, relief]) {
      if (!ctx) continue;
      const patch = ctx.createRadialGradient(x, y, 0, x, y, r);
      patch.addColorStop(0, ctx === paint ? 'rgba(58,74,70,.012)' : 'rgba(40,40,40,.09)');
      patch.addColorStop(1, 'transparent');
      ctx.fillStyle = patch;
      ctx.fillRect(x - r, y - r, 2*r, 2*r);
    }
  }
  for (let i = 0; i < 6800; ++i) {
    const x = noise() * size, y = noise() * size;
    paint.fillStyle = i % 2 ? 'rgba(64,58,37,.08)' : 'rgba(255,255,249,.22)';
    paint.fillRect(x, y, i % 25 ? 1 : 15 + noise() * 80, 1);
  }
  function finish(ctx) {
    const tex = new THREE.CanvasTexture(ctx.canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(24, 8);
    tex.anisotropy = 4;
    return tex;
  }
  const map = finish(paint);
  map.colorSpace = THREE.SRGBColorSpace;
  const props = { map, roughness: 0.32, metalness: 0.02 };
  if (!withRelief) return new THREE.MeshStandardMaterial(props);
  return new THREE.MeshPhysicalMaterial({
    ...props, bumpMap: finish(relief), bumpScale: 0.06, clearcoat: 0.33, clearcoatRoughness: 0.23,
  });
}

function flank(x, y) {
  const { r, yc, width } = fuselageSection(x);
  return width * Math.sqrt(1 - ((y - yc) / r) ** 2);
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
  c.fillStyle = '#2a3841';
  c.beginPath();
  c.roundRect(104, 120, 48, 64, 23);
  c.fill();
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

/** Training hardware with primer and a narrow break at the finished edge. */
export function primerFinish(panel = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = panel ? 880 : 128;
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
  for (let i = 0; i < (panel ? 2400 : 450); i++) {
    const x = (i * 619 % w), y = (i * 211 % (h - 3)) + 1;
    c.fillStyle = i % 3 ? 'rgba(51,61,39,0.055)' : 'rgba(238,234,205,0.12)';
    c.fillRect(x, y, 6 + i * 13 % 137, 1);
  }
  c.strokeStyle = 'rgba(217,218,195,0.66)';
  c.lineWidth = panel ? 3 : 2;
  c.strokeRect(2, 2, w - 4, h - 4);
  // Subtle primer texture and part identification.
  for (let i = 0; i < 6500; i++) {
    c.fillStyle = i % 2 ? 'rgba(46,47,38,.12)' : 'rgba(240,238,218,.24)';
    c.fillRect(i * 77 % w, (i * 433 + Math.floor(i / 35)) % h, 1.5, 1);
  }
  c.fillStyle = '#444c36';
  c.font = 'bold 12px monospace';
  c.fillText(panel ? 'PANEL   /   08' : 'SPLICE   /   FWD', 14, 23);
  for (let i = 0; i < 28; ++i) c.fillRect(15 + i*3, 27, 1 + i*11 % 3, 11);
  if (panel) {
    c.strokeStyle = '#626d4b';
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(90, 84, w - 180, h - 168, 42);
    c.stroke();
    c.fillStyle = 'rgba(44,51,36,0.65)';
    c.font = 'bold 15px monospace';
    c.fillText('ACCESS PANEL', w - 195, h - 143);
    c.font = '13px monospace';
    c.fillText('OUTBOARD', w - 195, h - 122);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, userData: { skin: true }, roughness: 0.41, metalness: 0.08, ...(panel ? { side: THREE.DoubleSide } : {}) });
}

// Sections are in metres aft of the nose. Vertical and lateral radii differ
// on the flight deck. The barrel is circular at all tool contact points.
const sections = [
  // station, center offset, vertical radius, half breadth
  [0, -1.28, 0, 0], [0.1, -1.27, 0.36, 0.36], [0.5, -1.15, 0.80, 0.77],
  [1, -1.03, 1.12, 1.05], [1.5, -0.90, 1.41, 1.31], [2, -0.75, 1.67, 1.52],
  [2.5, -0.60, 1.91, 1.70], [3, -0.48, 2.11, 1.87], [3.5, -0.40, 2.27, 2.02],
  [4, -0.32, 2.41, 2.16], [5, -0.22, 2.61, 2.40], [6, -0.14, 2.74, 2.59],
  [7, -0.07, 2.83, 2.75], [8, -0.02, 2.88, 2.86], [9, 0, R, R],
  [46.5, 0, R, R], [48, 0.03, 2.86, 2.81], [51, 0.24, 2.48, 2.35],
  [55, 0.64, 1.88, 1.70], [59, 1.04, 1.07, 0.94], [62, 1.41, 0.28, 0.24],
].map(([x, ...values]) => [Math.sqrt(x), ...values]);

// Use a Hermite spline over sqrt(station) to give the tip a rounded tangent.
export function fuselageSection(x) {
  const s = Math.sqrt(Math.max(0, Math.min(X1, x) - X0));
  let i = 0;
  while (i < sections.length - 2 && s > sections[i + 1][0]) i++;
  const a = sections[i], b = sections[i+1], span = b[0] - a[0];
  const t = (s - a[0]) / span;
  function interpolate(k) {
    const slope = j => (sections[j+1][k] - sections[j][k]) / (sections[j+1][0] - sections[j][0]);
    const tangent = j => {
      if (j === 0) return k === 1 ? 0 : slope(0);
      if (j === sections.length - 1) return slope(j - 1);
      const p = slope(j - 1), q = slope(j);
      return p * q > 0 ? 2 * p * q / (p + q) : 0;
    };
    return a[k] + (b[k] - a[k]) * t*t*(3-2*t)
      + span*t*(1-t)*((1-t)*tangent(i) - t*tangent(i+1));
  }
  return { yc: YC + interpolate(1), r: interpolate(2), width: interpolate(3) };
}

function fuselageGeometry(withRelief) {
  const nx = 164;
  const nt = withRelief ? 96 : 64;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= nx; i++) {
    // More rings on the nose to round off the radome.
    const x = i < 60 ? X0 + 9 * (i / 60) ** 1.7 : X0 + 9 + (X1 - X0 - 9) * (i - 60) / (nx - 60);
    const { r, yc, width } = fuselageSection(x);
    for (let j = 0; j <= nt; j++) {
      const th = (j / nt) * Math.PI * 2;
      pos.push(x, yc + r * Math.cos(th), width * Math.sin(th));
      uv.push((x - X0) / (X1 - X0), j / nt);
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
  // A single tangent plane at the radome tip. Average the two UV seam normals
  // so light does not split at the crown of the fuselage.
  const normal = g.attributes.normal;
  for (let j = 0; j <= nt; j++) normal.setXYZ(j, -1, 0, 0);
  for (let i = 1; i <= nx; i++) {
    const k = i * (nt + 1);
    const a = new THREE.Vector3().fromBufferAttribute(normal, k);
    const b = new THREE.Vector3().fromBufferAttribute(normal, k + nt);
    a.add(b).normalize();
    for (const j of [k, k + nt]) normal.setXYZ(j, a.x, a.y, a.z);
  }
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
  // Split the glass face from its bevel. Shared normals make the glass look faceted.
  const face = pos.length / 3;
  pos.push(...pos.slice(perimeter * 3));
  const center = pos.length / 3;
  pos.push(0, 0, depth / 2);
  for (let i = 0; i < perimeter; i++) {
    const next = (i + 1) % perimeter;
    const front = i + perimeter, frontNext = next + perimeter;
    idx.push(i, next, front, next, frontNext, front, center, face + i, face + next);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildAircraft(quality = 'medium') {
  const g = new THREE.Group();
  g.name = 'aircraft';
  const withRelief = quality !== 'low';
  const fus = new THREE.Mesh(fuselageGeometry(withRelief), skinFinish(withRelief));
  fus.material.userData.skin = true;
  fus.renderOrder = 1;
  fus.castShadow = true;
  fus.receiveShadow = true;
  fus.name = 'fuselage';
  g.add(fus);

  // Windows (both sides) and cockpit glazing.
  const trimGeo = windowPane(0.309, 0.492, 0.027, 0.14);
  const glassGeo = windowPane(0.273, 0.457, 0.019, 0.125);
  const winMat = std('#1c2e3a', { roughness: 0.14, metalness: 0.61 });
  const trimMat = std('#8b9292', { roughness: 0.38, metalness: 0.45 });
  const doors = [6.30, 18.25, 37.80, 49.05].map(d => X0 + d);
  const wins = [];
  for (let x = X0 + 8.28; x < X0 + 48.1; x += 0.61) {
    if (doors.some(d => Math.abs(x - d) < 0.9)) continue;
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
    const y = YC + 0.72;
    const p = new THREE.Vector3(x, y, side * flank(x, y));
    const dx = (flank(x - 0.01, y) - flank(x + 0.01, y)) / 0.02;
    const dy = (flank(x, y - 0.01) - flank(x, y + 0.01)) / 0.02;
    const n = new THREE.Vector3(dx, dy, side).normalize();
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
  for (const x of doors) for (const side of [1, -1]) {
    const door = skinPatch(x, YC + 0.52, 1.10, 2.01, 0.009, doorMat);
    const pos = door.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setZ(i, flank(pos.getX(i), pos.getY(i)) + 0.012);
    }
    door.geometry.computeVertexNormals();
    door.scale.z = side;
    g.add(door);
  }
  g.add(noseGlazing(), lowerSkinServicePanels());
  // Small maintenance markings above the stand, clear of the inspection tags.
  const marks = document.createElement('canvas');
  marks.width = 768;
  marks.height = 96;
  const c = marks.getContext('2d');
  c.fillStyle = '#394044';
  c.font = 'bold 27px monospace';
  c.fillText('FWD   ◀      SERVICE ACCESS', 4, 32);
  c.font = '22px monospace';
  c.fillText('787-9    /    LH', 4, 68);
  c.fillRect(495, 10, 249, 2);
  for (let i = 0; i < 48; i++) c.fillRect(500 + 5*i, 23, 1 + (i*13 % 4), 40);
  const map = new THREE.CanvasTexture(marks);
  map.colorSpace = THREE.SRGBColorSpace;
  const ink = new THREE.MeshStandardMaterial({ map, roughness: 0.56, transparent: true, depthWrite: false });
  g.add(skinPatch(-14.12, 3.41, 0.45, 0.056, 0.003, ink));

  addFlyingSurfaces(g);
  // The saddles are made to the fuselage profile at their station.
  const cradleMat = std('#434b4f', { roughness: 0.54, metalness: 0.34 });
  for (const x of CRADLES) g.add(assemblyCradle(x, cradleMat));
  return g;
}

/** Four different surfaces in mirrored pairs. Solve the forward panes in
 * front elevation and the aft panes in side elevation, using the same
 * sections as the underlying skin. The white strip between is the pillar. */
export function noseGlazing() {
  const cockpit = new THREE.Group();
  cockpit.name = 'cockpit windows';
  const rim = std('#abb2b6', { roughness: 0.41, metalness: 0.35 });
  const gasket = std('#252c33', { roughness: 0.56 });
  const glass = std('#243441', { roughness: 0.16, metalness: 0.51, envMapIntensity: 1.05 });
  const lerp = THREE.MathUtils.lerp;
  // Resolve x at given y and half-breadth z. The forward shell is monotone.
  function station(y, z) {
    let lo = X0, hi = X0 + 4;
    for (let i = 0; i < 17; ++i) {
      const x = (lo + hi) / 2;
      const { r, width, yc } = fuselageSection(x);
      if (((y - yc) / r) ** 2 + (z / width) ** 2 > 1) lo = x;
      else hi = x;
    }
    return (lo + hi) / 2;
  }
  function surface(u, v, side, aft, offset) {
    const sill = aft ? 0.45 - 0.085 * Math.min(1, 1.65*u) + 0.165 * Math.max(0, (u - 0.62) / 0.38) : 0.40 + 0.05 * u**3;
    const brow = aft ? 1.02 - 0.045 * u**3 : 1.02 + 0.015 * Math.sin(Math.PI * u);
    const y = YC + lerp(sill, brow, v);
    let x, z;
    if (!aft) {
      z = lerp(0.051, 0.94 - v * 0.04, u);
      x = station(y, z);
    } else {
      const post = station(YC + lerp(0.45, 1.02, v), 0.94 - v * 0.04) + 0.107;
      const rear = X0 + 3.39 - 0.30*v;
      x = lerp(post, rear, u);
      const { r, yc, width } = fuselageSection(x);
      z = width * Math.sqrt(1 - ((y - yc) / r) ** 2);
    }
    // Keep all layers parallel, projecting outward from inside the flight deck.
    return [x - offset, y + offset, side * (z + offset * z * 0.54)];
  }
  const edges = [], seals = [], wipers = [];
  for (const side of [-1, 1]) {
    for (const aft of [false, true]) {
      const pane = (border, out) => curvedSkin(16, 20, (i, j) => {
        // Cosine spacing resolves the corner radii with a small mesh.
        let u = -side * 0.5 * Math.cos(j * Math.PI), v = -0.5 * Math.cos(i * Math.PI);
        const rx = aft ? 0.102 : 0.080, ry = 0.135;
        const a = Math.max(0, 1 - (0.5 - Math.abs(u)) / rx);
        const b = Math.max(0, 1 - (0.5 - Math.abs(v)) / ry);
        const d = 1 - 1 / Math.max(1, Math.hypot(a, b));
        u -= Math.sign(u) * rx * a * d;
        v -= Math.sign(v) * ry * b * d;
        return surface(0.5 + u * (1 - 2*border), 0.5 + v * (1 - 3*border), side, aft, out);
      });
      edges.push(pane(0, 0.005));
      seals.push(pane(0.011, 0.007));
      const window = new THREE.Mesh(pane(0.027, 0.010), glass);
      window.name = (side === 1 ? 'LH' : 'RH') + (aft ? ' side window' : ' windshield');
      cockpit.add(window);
    }
    // Wipers parked against the inboard edges, with their pivots below the sill.
    wipers.push(curvedSkin(10, 1, (u,v) => surface(0.021 + side*0.011*(2*v-1), 0.89*u - 0.055, side, false, 0.025)));
    wipers.push(curvedSkin(8, 1, (u,v) => surface(0.022 + 0.23*(1-u)**2 + side*0.012*(2*v-1), 0.43*u - 0.22, side, false, 0.023)));
  }
  cockpit.add(new THREE.Mesh(mergeGeometries(edges), rim));
  cockpit.add(new THREE.Mesh(mergeGeometries([...seals, ...wipers]), gasket));
  const joint = curvedSkin(1, 96, (i, j) => {
    const angle = 2 * Math.PI * j;
    const x = X0 + 1.185 - 0.115 * Math.cos(angle) + i * 0.012;
    const { r, width, yc } = fuselageSection(x);
    return [x, yc + (r + 0.005) * Math.cos(angle), (width + 0.005) * Math.sin(angle)];
  });
  cockpit.add(new THREE.Mesh(joint, std('#8a949b', { roughness: 0.46 })));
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
  for (const [x, y, size] of [[-15.9, 2.14, 0.56], [-9.8, 2.13, 0.66]]) {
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
    const saddleY = station.yc - (station.r + 0.055) * Math.sqrt(1 - (z / station.width) ** 2);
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
  for (const [material, saddleWidth, offset] of [[frame, 1.00, 0.117], [padded, 0.94, 0.014]]) {
    const saddle = curvedSkin(8, 24, (u, v) => {
      const dx = (u - 0.5) * saddleWidth;
      const { r, yc, width } = fuselageSection(x + dx);
      const angle = Math.PI + (v - 0.5) * 1.42;
      return [dx, yc + (r + offset) * Math.cos(angle), (width + offset) * Math.sin(angle)];
    });
    const mesh = new THREE.Mesh(saddle, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const dx of [-0.47, 0.47]) {
    const { r, yc, width } = fuselageSection(x + dx);
    piece(padded, curvedSkin(1, 24, (u, v) => {
      const angle = Math.PI + (v - 0.5) * 1.42;
      const offset = THREE.MathUtils.lerp(0.014, 0.119, u);
      return [dx, yc + (r + offset) * Math.cos(angle), (width + offset) * Math.sin(angle)];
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
