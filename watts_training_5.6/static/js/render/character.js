/**
 * Rigged teammate. Body parts are placed every frame from a pose
 * sample (core/poses.js): the torso/pelvis/head are oriented from the sample's body parameters
 * and arms/legs are solved with analytic two-bone IK to the sample's hand and foot targets.
 *
 * The textured skin follows these same joints. The procedural skin is available when a model
 * could not load.
 */
import * as THREE from '../../vendor/three.min.js';
import { RoundedBoxGeometry, mergeGeometries } from '../../vendor/three.min.js';
import { blobTexture, vestTexture } from './materials.js';
import { skeleton, BODY } from '../core/poses.js';
import { RiggedActor } from './riggedActor.js';

const Y = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
let blobTex = null;
let lensMat = null;

const V = (p) => new THREE.Vector3(p.x, p.y, p.z);
const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const smooth = THREE.MathUtils.smoothstep;
const peak = (x, center, width) => Math.exp(-Math.pow((x - center) / width, 2));

// Rest lengths the limb geometry is built at (bones are scaled by actual / rest length).
const REST = { upper: BODY.upperArm, fore: BODY.foreArm, thigh: BODY.thigh, shin: BODY.shin, neck: 0.11 };

const DETAIL = {
  low: { torso: 28, limbs: 16, head: 28, headRows: 20, hairRows: 12 },
  medium: { torso: 40, limbs: 20, head: 40, headRows: 28, hairRows: 16 },
  high: { torso: 48, limbs: 24, head: 48, headRows: 36, hairRows: 20 },
};
const POSE_JOINTS = ['pelvis', 'torso', 'neck', 'head', ...['L', 'R'].flatMap((side) =>
  ['shoulder', 'upper', 'elbow', 'fore', 'hand', 'thigh', 'knee', 'shin', 'boot'].map((part) => part + side))];

const TORSO_PROFILE = [
  [0.133, -0.02], [0.143, 0.015], [0.154, 0.052], [0.158, 0.09], [0.156, 0.127],
  [0.155, 0.165], [0.155, 0.205], [0.16, 0.242], [0.165, 0.28], [0.171, 0.32],
  [0.179, 0.36], [0.185, 0.4], [0.189, 0.438], [0.185, 0.467], [0.177, 0.489],
  [0.153, 0.514], [0.111, 0.535], [0.063, 0.55],
];

function torsoRadius(y) {
  const i = TORSO_PROFILE.findIndex(([, h]) => h >= y);
  const [r0, y0] = TORSO_PROFILE[i - 1];
  const [r1, y1] = TORSO_PROFILE[i];
  return THREE.MathUtils.lerp(r0, r1, (y - y0) / (y1 - y0));
}

function torsoGeo(segments, vest = false) {
  const g = new THREE.LatheGeometry(TORSO_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const a = Math.atan2(x, z);
    const v = (y + 0.02) / 0.57;
    // Cut the vest neckline and armholes as smooth curves, then derive its fit
    // from the shirt's radius at the same height so the layers cannot cross.
    const frontNeck = 0.048 * smooth(Math.cos(a), 0.37, 1);
    const armhole = 0.092 * peak(Math.abs(Math.sin(a)), 1, 0.16);
    const h = vest ? THREE.MathUtils.lerp(0.094, 0.528 - frontNeck - armhole, v) : y;
    const hem = 1 - smooth(h, 0.14, 0.32);
    const folds = (0.0025 * Math.sin(a * 7 + h * 42) + 0.0018 * Math.sin(a * 15 - h * 29)) * hem;
    const radius = (vest ? torsoRadius(h) + 0.012 : Math.hypot(x, z)) + folds;
    pos.setXYZ(i, Math.sin(a) * radius, h, Math.cos(a) * radius * (0.64 + 0.07 * peak(h, 0.31, 0.2)));
    uv.setY(i, v);
  }
  g.computeVertexNormals();
  return g;
}

/** Tapered limb segment along +Y (near joint at -Y, far joint at +Y), centered, `len` long. */
function limbGeo(rNear, rFar, len, segs = 24, fabric = false) {
  if (!fabric) return new THREE.CylinderGeometry(rFar, rNear, len, segs, 1, true);
  const pts = Array.from({ length: 13 }, (_, i) => {
    const u = i / 12;
    const r = THREE.MathUtils.lerp(rNear, rFar, u) + 0.004 * Math.sin(u * Math.PI);
    return new THREE.Vector2(r, (u - 0.5) * len);
  });
  const geo = new THREE.LatheGeometry(pts, segs);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const u = y / len + 0.5;
    const a = Math.atan2(x, z);
    const nearWrinkles = Math.sin(u * 28 + a * 2) * peak(u, 0.2, 0.18);
    const farWrinkles = Math.sin(u * 36 - a * 2) * peak(u, 0.8, 0.15);
    const scale = 1 + (nearWrinkles + farWrinkles) * 0.043 + Math.sin(a * 5 + u * 3) * 0.03;
    pos.setXYZ(i, x * scale, y, z * scale * 0.94);
  }
  geo.computeVertexNormals();
  return geo;
}

const ball = (r, w = 14, hgt = 10) => new THREE.SphereGeometry(r, w, hgt);
const rbox = (x, y, z, r = 0.01, s = 1) => new RoundedBoxGeometry(x, y, z, s, r);
const ellipsoid = (x, y, z, rx, ry, rz) => ball(1, 12, 8).scale(rx, ry, rz).translate(x, y, z);
const seam = (points, radius, segments = 10) => new THREE.TubeGeometry(
  new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), segments, radius, 5, false,
);

function fabricShade(x, y, z) {
  const a = Math.atan2(x, z);
  const seamWidth = 0.045;
  const acrossSeam = Math.abs(Math.cos(a));
  const seamShade = 1 - smooth(acrossSeam, 0.014, seamWidth);
  return 0.96 + 0.035 * Math.cos(6 * a + 39 * y) + 0.02 * Math.sin(18 * a - 25 * y) - 0.09 * seamShade;
}

/** Collects colored part geometries, each bound to its own bone, and merges them. */
class PartsBody {
  constructor() {
    this.bones = [];
    this.parts = [];
    this.index = {};
  }

  bone(name) {
    const b = new THREE.Bone();
    b.name = name;
    this.index[name] = this.bones.length;
    this.bones.push(b);
    return b;
  }

  /** Add geometry in the bone's local space with optional per-vertex color variation. */
  add(boneName, geo, color, shadeAt) {
    this.parts.push({ bone: this.index[boneName], geo, color: new THREE.Color(color), shadeAt });
    return this;
  }

  build(material) {
    const geos = this.parts.map(({ bone, geo: g, color, shadeAt }) => {
      const pos = g.attributes.position;
      if (!g.index) g.setIndex(Array.from({ length: pos.count }, (_, i) => i));
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      const n = pos.count;
      const col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const gain = shadeAt ? shadeAt(pos.getX(i), pos.getY(i), pos.getZ(i)) : 1;
        col[i * 3] = color.r * gain; col[i * 3 + 1] = color.g * gain; col[i * 3 + 2] = color.b * gain;
        si[i * 4] = bone;
        sw[i * 4] = 1;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      return g;
    });
    const geo = mergeGeometries(geos, false);
    for (const p of this.parts) p.geo.dispose();
    const mesh = new THREE.SkinnedMesh(geo, material);
    for (const b of this.bones) mesh.add(b);
    mesh.bind(new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    mesh.frustumCulled = false; // the bind-pose bounds say nothing about where the person is
    return mesh;
  }
}

function headVertex(x0, y0, z0, lift = 0) {
  const y = y0 * 0.117;
  const x = x0 * (0.103 + 0.005 * peak(y, -0.024, 0.04) - 0.012 * peak(y, -0.088, 0.022));
  const front = smooth(z0, 0.35, 0.87);
  const bridge = 0.013 * peak(x, 0, 0.016) * peak(y, 0.008, 0.034);
  const tip = 0.017 * peak(x, 0, 0.021) * peak(y, -0.021, 0.012);
  const cheek = 0.007 * peak(Math.abs(x), 0.058, 0.03) * peak(y, -0.018, 0.028);
  const socket = -0.009 * peak(Math.abs(x), 0.035, 0.018) * peak(y, 0.014, 0.013);
  const brow = 0.006 * peak(Math.abs(x), 0.032, 0.028) * peak(y, 0.035, 0.014);
  const chin = 0.021 * peak(x, 0, 0.047) * peak(y, -0.082, 0.024);
  const lowerFace = 0.009 * peak(y, -0.054, 0.039);
  const z = z0 * (z0 >= 0 ? 0.105 : 0.112) - 0.004 + front * (bridge + tip + cheek + socket + brow + chin + lowerFace);
  return [x + x0 * lift, y + y0 * lift, z + z0 * lift];
}

function headShape(detail) {
  const g = ball(1, detail.head, detail.headRows);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...headVertex(p.getX(i), p.getY(i), p.getZ(i)));
  g.computeVertexNormals();
  return g;
}

function hairShape(style, detail) {
  const g = new THREE.SphereGeometry(1, detail.head, detail.hairRows, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = g.attributes.position;
  const crop = style === 'crop';
  const row = detail.head + 1;
  for (let i = 0; i < p.count; i++) {
    const a = -Math.PI / 2 + (i % row) / detail.head * Math.PI * 2;
    const facing = Math.cos(a);
    const hairline = 1.57 - 0.38 * smooth(facing, 0.05, 0.95) + (crop ? 0.35 : 0.53) * smooth(-facing, 0.18, 0.95);
    const u = Math.floor(i / row) / detail.hairRows;
    const polar = u * hairline;
    const ridges = Math.sin(a * 13 + u * 7) * Math.sin(polar) * (crop ? 0.00045 : 0.0009);
    const volume = (crop ? 0.004 : 0.009) * (1 - u * 0.65) + ridges + 0.0028;
    p.setXYZ(i, ...headVertex(Math.sin(a) * Math.sin(polar), Math.cos(polar), facing * Math.sin(polar), volume));
  }
  g.computeVertexNormals();
  return g;
}

function addHead(body, def, detail) {
  const skin = def.skin || '#d1a07c';
  const hair = def.hair || '#2b211b';
  const skinDark = mix(skin, '#5a2e22', 0.2);
  const style = def.hairStyle || 'short';
  body.add('head', headShape(detail), skin, (x, y, z) => {
    const front = smooth(z, 0.03, 0.09);
    const sockets = 0.17 * peak(Math.abs(x), 0.035, 0.016) * peak(y, 0.016, 0.017);
    const cheek = 0.07 * peak(Math.abs(x), 0.06, 0.026) * peak(y, -0.02, 0.03);
    const jaw = 0.13 * peak(y, -0.102, 0.027);
    return 0.99 + front * (cheek - sockets) - jaw;
  });
  for (const sx of [-1, 1]) {
    const eyeX = sx * 0.035;
    body.add('head', ellipsoid(sx * 0.1, -0.005, -0.014, 0.013, 0.024, 0.015), skin);
    body.add('head', ellipsoid(sx * 0.108, -0.005, -0.008, 0.005, 0.014, 0.009), skinDark);
    body.add('head', ellipsoid(sx * 0.106, -0.021, -0.01, 0.006, 0.008, 0.009), skin);
    body.add('head', ellipsoid(eyeX, 0.015, 0.094, 0.012, 0.0052, 0.007), '#bdb4a7');
    body.add('head', ellipsoid(eyeX, 0.014, 0.100, 0.0044, 0.0047, 0.0025), '#3c3427');
    body.add('head', ellipsoid(eyeX, 0.014, 0.102, 0.0024, 0.0028, 0.001), '#181717');
    body.add('head', seam([
      [eyeX - 0.012, 0.014, 0.097], [eyeX - 0.005, 0.019, 0.100],
      [eyeX + 0.005, 0.019, 0.100], [eyeX + 0.012, 0.014, 0.097],
    ], 0.0015, 8), skinDark);
    body.add('head', seam([
      [sx * 0.021, 0.031, 0.104], [sx * 0.032, 0.035, 0.102],
      [sx * 0.043, 0.034, 0.098], [sx * 0.052, 0.03, 0.09],
    ], 0.0016, 8), shade(hair, 1.25));
    body.add('head', ellipsoid(sx * 0.01, -0.031, 0.119, 0.0048, 0.0028, 0.0036), skinDark);
  }
  body.add('head', seam([
    [-0.021, -0.052, 0.102], [-0.011, -0.052, 0.108], [0, -0.054, 0.111],
    [0.012, -0.052, 0.108], [0.021, -0.051, 0.102],
  ], 0.0014), mix(skin, '#684036', 0.55));
  body.add('head', ellipsoid(0, -0.058, 0.107, 0.015, 0.0035, 0.003), mix(skin, '#925b50', 0.27));
  body.add('head', hairShape(style, detail), hair, (x, y, z) => {
    const a = Math.atan2(x, z);
    return 0.92 + 0.12 * Math.sin(a * 15 + y * 61) + 0.09 * Math.cos(a * 41 - y * 52);
  });
  if (style === 'ponytail') {
    body.add('head', ellipsoid(0, -0.036, -0.122, 0.025, 0.034, 0.026), hair);
    body.add('head', ellipsoid(0, -0.067, -0.144, 0.026, 0.032, 0.025), hair);
    body.add('head', new THREE.TorusGeometry(0.021, 0.0034, 6, 16).rotateX(1.9).translate(0, -0.04, -0.134), '#363c45');
  }
  // Clear wraparound safety glasses with a narrow brow frame and curved arms.
  const frame = '#242b30';
  body.add('head', glassesBand(0.386, 0.41, 1.027), frame);
  for (const sx of [-1, 1]) {
    body.add('head', seam([
      [sx * 0.097, 0.031, 0.062], [sx * 0.107, 0.024, 0.029],
      [sx * 0.111, 0.02, -0.026], [sx * 0.107, 0.007, -0.046],
    ], 0.0034, 9), frame);
    body.add('head', ellipsoid(sx * 0.014, -0.009, 0.117, 0.0032, 0.007, 0.004), '#8498a2');
  }
}

/**
 * A strip of the skull-shaped surface just in front of the face, between polar angles a0..a1 (in
 * units of π from the top) and ±54° around the face: the wraparound lens band and its rim.
 */
function glassesBand(a0, a1, grow = 1) {
  return new THREE.SphereGeometry(0.1125 * grow, 28, 4, Math.PI / 2 - 0.95, 1.9, Math.PI * a0, Math.PI * (a1 - a0))
    .scale(1, 1.12, 1.06);
}

function addTorso(body, def, detail) {
  const shirt = def.shirt;
  const stitch = shade(shirt, 0.7);
  body.add('torso', torsoGeo(detail.torso), shirt, fabricShade);
  body.add('torso', new THREE.TorusGeometry(0.057, 0.0085, 10, 40).rotateX(Math.PI / 2).scale(1.14, 1, 0.8).translate(0, 0.547, 0.002), stitch);
  if (!def.vest) {
    const collar = [[0.03, 0.542, 0.04], [0.049, 0.523, 0.054], [0.061, 0.516, 0.088], [0.033, 0.493, 0.103], [0.017, 0.524, 0.076]];
    for (const sx of [-1, 1]) {
      body.add('torso', seam(collar.map(([x, y, z]) => [sx * x, y, z]), 0.0036), shade(shirt, 0.81));
    }
    body.add('torso', rbox(0.019, 0.1, 0.004, 0.0018).rotateX(0.14).translate(0, 0.448, 0.126), shade(shirt, 0.85));
    for (const y of [0.423, 0.45, 0.477]) body.add('torso', ellipsoid(0, y, 0.129 - (y - 0.423) * 0.12, 0.0038, 0.0038, 0.0022), stitch);
    body.add('torso', rbox(0.073, 0.076, 0.007, 0.003).rotateY(0.24).rotateX(0.12).translate(0.081, 0.393, 0.114), shade(shirt, 0.87));
    body.add('torso', rbox(0.076, 0.015, 0.007, 0.002).rotateY(0.24).translate(0.081, 0.426, 0.117), shade(shirt, 0.76));
  }
  const badgeDepth = def.vest ? 0.137 : 0.124;
  body.add('torso', rbox(0.042, 0.055, 0.0038, 0.0018).rotateY(0.22).translate(0.075, 0.397, badgeDepth), '#cbd2d6');
  body.add('torso', rbox(0.015, 0.012, 0.004, 0.0017).translate(0.075, 0.427, badgeDepth + 0.001), '#3b4347');
  body.add('torso', new THREE.BoxGeometry(0.032, 0.008, 0.001).rotateY(0.22).translate(0.075, 0.41, badgeDepth + 0.003), def.vest ? '#1f5fbf' : '#0b3d91');
  body.add('torso', new THREE.BoxGeometry(0.011, 0.017, 0.001).rotateY(0.22).translate(0.065, 0.394, badgeDepth + 0.005), '#8f9da5');
  for (const y of [0.399, 0.394, 0.389]) body.add('torso', new THREE.BoxGeometry(0.012, 0.0015, 0.001).rotateY(0.22).translate(0.082, y, badgeDepth + 0.0025), '#59646a');
  body.add('torso', new THREE.CylinderGeometry(0.166, 0.176, 0.04, 40, 1, true).scale(1, 1, 0.72).translate(0, 0.059, 0), '#302d29');
  body.add('torso', rbox(0.043, 0.029, 0.009, 0.0035).translate(0, 0.059, 0.125), '#828487');
  body.add('torso', rbox(0.033, 0.02, 0.006, 0.002).translate(0, 0.059, 0.13), '#282727');
  body.add('torso', rbox(0.095, 0.14, 0.069, 0.018).rotateZ(-0.05).translate(-0.173, 0, 0.025), '#57483b');
  body.add('torso', rbox(0.098, 0.032, 0.073, 0.007).rotateZ(-0.05).translate(-0.171, 0.062, 0.025), '#695647');
  body.add('torso', ellipsoid(-0.173, 0.051, 0.063, 0.0042, 0.0042, 0.002), '#9a8d78');
  body.add('torso', seam([[-0.203, -0.033, 0.059], [-0.194, -0.053, 0.06],
    [-0.153, -0.052, 0.06], [-0.142, -0.027, 0.059]], 0.0012), '#88725c');
}

function addHand(body, side, def) {
  const name = `hand${side}`;
  const gloved = def.gloves !== false;
  const glove = gloved ? (def.gloveColor || '#3b4048') : (def.skin || '#d1a07c');
  const cuff = gloved ? '#8b4828' : glove;
  const palmSide = side === 'R' ? -1 : 1; // the palm faces the body
  body.add(name, rbox(0.069, 0.068, 0.034, 0.012).translate(0, -0.011, 0), glove, fabricShade);
  for (const [x, y, z, r] of [[-0.024, 0.036, 0.006, 0.008], [-0.008, 0.041, 0.007, 0.0085],
    [0.009, 0.039, 0.006, 0.008], [0.024, 0.034, 0.006, 0.007]]) {
    body.add(name, new THREE.CapsuleGeometry(r, 0.038, 4, 9).rotateX(palmSide * 0.19).translate(x, y, palmSide * z), shade(glove, 0.92));
    if (gloved) body.add(name, ellipsoid(x, y - 0.008, -palmSide * 0.011, r * 0.72, 0.008, 0.0035), shade(glove, 1.27));
  }
  body.add(name, new THREE.CapsuleGeometry(0.011, 0.029, 4, 10).rotateZ(-palmSide * 0.52)
    .translate(palmSide * 0.031, 0.006, palmSide * 0.01), glove);
  if (gloved) {
    body.add(name, rbox(0.022, 0.038, 0.004, 0.0019).rotateZ(-palmSide * 0.31)
      .translate(palmSide * 0.019, -0.007, palmSide * 0.0165), shade(glove, 0.72));
  }
  // Keep the wrist attached to the forearm while the hand closes around a tool.
  body.add(`fore${side}`, new THREE.CylinderGeometry(gloved ? 0.045 : 0.032, gloved ? 0.048 : 0.037, gloved ? 0.043 : 0.076, 22, 1, true)
    .translate(0, REST.fore / 2 - (gloved ? 0.028 : 0.04), 0), cuff);
  if (gloved) {
    body.add(`fore${side}`, new THREE.CylinderGeometry(0.046, 0.047, 0.007, 22, 1, true)
      .translate(0, REST.fore / 2 - 0.013, 0), shade(cuff, 0.72));
  }
}

function addBoot(body, side) {
  const name = `boot${side}`;
  const leather = '#34302d';
  body.add(name, rbox(0.106, 0.079, 0.23, 0.025, 2).translate(0, 0.013, -0.012), leather, fabricShade);
  body.add(name, rbox(0.101, 0.106, 0.125, 0.026, 2).rotateX(-0.11).translate(0, 0.029, -0.054), '#3c3631');
  body.add(name, rbox(0.109, 0.061, 0.086, 0.025).translate(0, -0.004, 0.092), '#4a433c');
  body.add(name, rbox(0.112, 0.02, 0.251, 0.008).translate(0, -0.033, 0.001), '#514840');
  body.add(name, rbox(0.116, 0.018, 0.269, 0.006).translate(0, -0.046, 0.005), '#262728');
  for (const sx of [-1, 1]) {
    for (const z of [-0.1, -0.072, -0.043, -0.014, 0.02, 0.052, 0.083, 0.105]) {
      body.add(name, new THREE.BoxGeometry(0.026, 0.014, 0.022).rotateY(sx * 0.25).translate(sx * 0.042, -0.048, z), '#202121');
    }
    body.add(name, seam([[sx * 0.052, -0.014, -0.096], [sx * 0.054, -0.011, -0.054],
      [sx * 0.055, -0.012, 0.005], [sx * 0.049, -0.008, 0.05]], 0.0014), '#6b5747');
  }
  body.add(name, rbox(0.048, 0.023, 0.12, 0.009).rotateX(0.36).translate(0, 0.047, -0.018), '#252422');
  for (const [y, z] of [[0.065, -0.059], [0.062, -0.042], [0.055, -0.025], [0.049, -0.008], [0.042, 0.009]]) {
    for (const sx of [-1, 1]) {
      body.add(name, new THREE.TorusGeometry(0.003, 0.001, 5, 8).rotateX(1.18).translate(sx * 0.023, y, z), '#777269');
    }
    body.add(name, seam([[-0.023, y, z], [0, y + 0.003, z + 0.006], [0.023, y, z + 0.009]], 0.0019, 5), '#625749');
  }
}

export class Character {
  constructor(def, { quality = 'medium', asset } = {}) {
    this.def = def;
    this.group = new THREE.Group();
    this.group.name = `actor:${def.id}`;
    if (asset) {
      this.skin = new RiggedActor(asset, quality);
      this.b = Object.fromEntries(POSE_JOINTS.map((name) => [name, new THREE.Bone()]));
      this.group.add(this.skin.model);
    } else {
      this.buildProceduralSkin(def, DETAIL[quality] || DETAIL.medium);
    }
    if (!blobTex) blobTex = blobTexture();
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.42 }));
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.renderOrder = 1;
    this.group.add(this.blob);
    this.hands = { L: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), dir: new THREE.Vector3() }, R: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), dir: new THREE.Vector3() } };
    this.headPos = new THREE.Vector3();
    this.rootPos = new THREE.Vector3();
  }

  buildProceduralSkin(def, detail) {
    const pants = def.pants || '#2b3240';
    const shirt = def.shirt;
    const skin = def.skin || '#d1a07c';
    const body = new PartsBody();
    for (const name of POSE_JOINTS) body.bone(name);

    body.add('pelvis', rbox(0.324, 0.19, 0.216, 0.062, 3), pants, fabricShade);
    for (const sx of [-1, 1]) {
      body.add('pelvis', rbox(0.071, 0.061, 0.007, 0.003).rotateY(sx * -0.16)
        .translate(sx * 0.072, 0.009, -0.105), shade(pants, 0.89));
      body.add('pelvis', seam([[sx * 0.043, 0.03, -0.111], [sx * 0.065, 0.024, -0.111],
        [sx * 0.102, 0.027, -0.104]], 0.0016), shade(pants, 1.18));
      body.add('pelvis', rbox(0.015, 0.04, 0.008, 0.002, 1).translate(sx * 0.115, 0.078, -0.08), shade(pants, 0.88));
    }
    addTorso(body, def, detail);
    body.add('neck', limbGeo(0.055, 0.048, REST.neck, 12), skin);
    addHead(body, def, detail);
    for (const side of ['L', 'R']) {
      body.add(`shoulder${side}`, ellipsoid(0, 0, 0, 0.059, 0.06, 0.058), shirt, fabricShade);
      body.add(`upper${side}`, limbGeo(0.058, 0.05, REST.upper, detail.limbs, true), shirt, fabricShade);
      body.add(`elbow${side}`, ellipsoid(0, 0, 0, 0.05, 0.052, 0.05), shirt, fabricShade);
      body.add(`fore${side}`, limbGeo(0.049, 0.039, REST.fore - 0.05, detail.limbs, true).translate(0, -0.025, 0), shirt, fabricShade);
      body.add(`fore${side}`, new THREE.CylinderGeometry(0.042, 0.045, 0.023, 28, 1, true)
        .translate(0, REST.fore / 2 - 0.061, 0), shade(shirt, 0.82));
      addHand(body, side, def);
      body.add(`thigh${side}`, limbGeo(0.081, 0.064, REST.thigh, detail.limbs, true), pants, fabricShade);
      body.add(`knee${side}`, ellipsoid(0, 0, 0, 0.065, 0.065, 0.064), pants, fabricShade);
      body.add(`shin${side}`, limbGeo(0.063, 0.053, REST.shin, detail.limbs, true), pants, fabricShade);
      body.add(`shin${side}`, new THREE.CylinderGeometry(0.054, 0.057, 0.033, 28, 1, true)
        .translate(0, REST.shin / 2 - 0.027, 0), shade(pants, 0.85));
      addBoot(body, side);
    }
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76, metalness: 0 });
    this.mesh = body.build(material);
    this.mesh.castShadow = true;
    this.mesh.name = `body:${def.id}`;
    this.group.add(this.mesh);
    this.b = Object.fromEntries(body.bones.map((b) => [b.name, b]));

    // Clear safety-glasses lenses (one small transparent mesh on the head bone).
    if (!lensMat) lensMat = new THREE.MeshStandardMaterial({ color: '#dae9ed', roughness: 0.12, metalness: 0.07, transparent: true, opacity: 0.24, depthWrite: false });
    this.lenses = new THREE.Mesh(glassesBand(0.403, 0.566, 1.015), lensMat);
    this.lenses.renderOrder = 2;
    this.b.head.add(this.lenses);

    if (def.vest) {
      // QA: high-visibility vest with "QA" lettering front and back, riding on the torso bone.
      const vest = new THREE.Mesh(torsoGeo(detail.torso, true), new THREE.MeshStandardMaterial({ map: vestTexture(), roughness: 0.84 }));
      vest.castShadow = true;
      this.b.torso.add(vest);
    }
  }

  /** Apply a pose sample. */
  update(s, handles = {}) {
    const k = skeleton(s);
    const b = this.b;
    this.rootPos.set(s.x, s.y, s.z);

    // Torso frame: Y along the spine, Z toward the torso's facing, X = Y × Z (the actor's left).
    const spine = V(k.spineDir);
    const fwdT = V(k.fwdT);
    const zT = fwdT.clone().addScaledVector(spine, -fwdT.dot(spine)).normalize();
    const xT = new THREE.Vector3().crossVectors(spine, zT);
    tmpM.makeBasis(xT, spine, zT);
    const pelvis = V(k.pelvis);
    b.torso.quaternion.setFromRotationMatrix(tmpM);
    b.torso.position.copy(pelvis);
    // Rotate the pelvis with the advancing thigh, opposite the shoulders.
    b.pelvis.rotation.set(0, s.yaw + (s.hipYaw || 0), -(s.hipRoll || 0), 'YXZ');
    b.pelvis.position.copy(pelvis).addScaledVector(Y, -0.02);
    const right = V(k.rightT);

    // Neck & head, turning toward the look target within limits.
    const neck = V(k.neck);
    const head = V(k.head);
    this.headPos.copy(head);
    let look = s.look ? V(s.look).sub(head) : zT.clone();
    if (look.lengthSq() < 1e-4) look = zT.clone();
    look.normalize();
    const yawT = Math.atan2(zT.x, zT.z);
    let yawL = Math.atan2(look.x, look.z);
    let dy = yawL - yawT;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    dy = THREE.MathUtils.clamp(dy, -1.2, 1.2);
    yawL = yawT + dy;
    const pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(look.y, -1, 1)), -0.75, 0.6);
    const zH = new THREE.Vector3(Math.sin(yawL) * Math.cos(pitch), Math.sin(pitch), Math.cos(yawL) * Math.cos(pitch));
    const xH = new THREE.Vector3().crossVectors(Y, zH).normalize();
    const yH = new THREE.Vector3().crossVectors(zH, xH);
    tmpM.makeBasis(xH, yH, zH);
    b.head.quaternion.setFromRotationMatrix(tmpM);
    b.head.position.copy(head);
    placeLimb(b.neck, neck.clone().addScaledVector(spine, -0.04), head.clone().addScaledVector(yH, -0.06), REST.neck);

    // Arms
    for (const side of ['L', 'R']) {
      const sh = V(side === 'L' ? k.shoulderL : k.shoulderR);
      const out = side === 'L' ? -1 : 1;
      const target = V(s.hands[side]);
      const pole = new THREE.Vector3().addScaledVector(spine, -1).addScaledVector(zT, -0.35).addScaledVector(right, out * 0.75);
      // Carry the elbow plane from a relaxed reach. A fixed world pole can
      // line up with the shoulder-to-palm ray and make the elbow flip sides.
      const transition = s.release?.[side];
      if (s.handling) {
        const neutral = zT.clone().addScaledVector(spine, -0.8).normalize();
        const reach = target.clone();
        if (transition) reach.lerp(transition.center, transition.weight);
        const swing = new THREE.Quaternion().setFromUnitVectors(neutral, reach.sub(sh).normalize());
        pole.applyQuaternion(new THREE.Quaternion().slerp(swing, s.handling));
      }
      const anchor = this.hands[side];
      const toolDir = s.tool?.[side] ? V(s.tool[side]).normalize() : null;
      const orientation = s.transport?.[side];
      const grip = handles[side] && solveGrip(sh, target, pole, zT, toolDir, handles[side], side,
        s.aimWeight?.[side], orientation);
      anchor.grip = grip;
      const { elbow, end } = grip || solveIK(sh, target, BODY.upperArm, BODY.foreArm, pole);
      // During approach and release, transition from the free palm to the exact
      // same wrist, elbow, palm basis and curl used while the prop is attached.
      if (transition && !grip) {
        const { center, rotation, handle, weight } = transition;
        const rest = solveGrip(sh, center, pole, zT, null, handle, side, 1, rotation);
        const up = new THREE.Vector3().setFromMatrixColumn(rest.frame, 1);
        const normal = new THREE.Vector3().setFromMatrixColumn(rest.frame, 2).negate();
        const reach = this.skin?.arms.find(a => a.side === side)?.palm.length() ?? 0.078;
        end.lerp(rest.end.addScaledVector(up, reach * 0.84), weight);
        elbow.lerp(rest.elbow, weight);
        transition.frame = { [side]: weight, up, normal };
      }
      b[`shoulder${side}`].position.copy(sh);
      placeLimb(b[`upper${side}`], sh, elbow, REST.upper);
      b[`elbow${side}`].position.copy(elbow);
      placeLimb(b[`fore${side}`], elbow, end, REST.fore);
      const dir = end.clone().sub(elbow).normalize();
      const hand = b[`hand${side}`];
      hand.position.copy(end).addScaledVector(dir, 0.02);
      if (grip) {
        anchor.pos.copy(grip.origin);
        anchor.quat.copy(grip.rotation);
        anchor.dir.copy(grip.axis);
        hand.position.copy(grip.end).lerp(grip.center, 0.5);
        hand.quaternion.setFromRotationMatrix(grip.frame);
        hand.scale.set(1, 0.95, 1.35);
        continue;
      }
      // Hand frame for held tools: +Z along the tool/forearm, +Y roughly up.
      const zA = toolDir || dir;
      let yA = Y.clone().addScaledVector(zA, -zA.dot(Y));
      if (yA.lengthSq() < 1e-4) yA = spine.clone();
      yA.normalize();
      const xA = new THREE.Vector3().crossVectors(yA, zA);
      tmpM.makeBasis(xA, yA, zA);
      this.hands[side].quat.setFromRotationMatrix(tmpM);
      if (orientation) this.hands[side].quat.copy(orientation);
      this.hands[side].pos.copy(end);
      this.hands[side].dir.copy(zA);
      // The hand mesh follows the forearm with the palm turned inward.
      const xh = new THREE.Vector3().crossVectors(dir, right).normalize();
      if (xh.lengthSq() < 1e-4) xh.set(1, 0, 0);
      const zh = new THREE.Vector3().crossVectors(xh, dir);
      tmpM.makeBasis(xh, dir, zh);
      hand.quaternion.setFromRotationMatrix(tmpM);
      const curl = s.grip?.[side] || 0;
      hand.scale.set(1, 1 - curl * 0.25, 1 + curl * 0.35);
    }

    // Legs
    for (const side of ['L', 'R']) {
      const hip = V(side === 'L' ? k.hipL : k.hipR);
      const ankle = V(s.feet[side]).addScaledVector(Y, BODY.ankle);
      const yaw = s.feet[side].yaw ?? s.yaw;
      const pole = V(k.fwd).lerp(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), 0.4)
        .addScaledVector(V(k.right), side === 'L' ? -0.1 : 0.1);
      const { elbow: knee, end } = solveIK(hip, ankle, BODY.thigh, BODY.shin, pole);
      placeLimb(b[`thigh${side}`], hip, knee, REST.thigh);
      b[`knee${side}`].position.copy(knee);
      placeLimb(b[`shin${side}`], knee, end, REST.shin);
      const boot = b[`boot${side}`];
      const pitch = s.feet[side].pitch ?? 0;
      boot.rotation.set(pitch, yaw, 0, 'YXZ');
      boot.position.copy(end);
      if (!this.skin) boot.position.set(0, 0.055 - BODY.ankle, 0.055).applyQuaternion(boot.quaternion).add(end);
    }

    if (this.skin) {
      this.skin.update(s, k, b, this.hands);
      this.headPos.copy(this.skin.headCenter);
    }
    this.blob.position.set(s.x, s.y + 0.012, s.z);
    const lift = Math.max(0, pelvis.y - s.y - 0.7);
    this.blob.material.opacity = 0.39 - lift * 0.23;
  }
}

/** Put a limb bone between joints a and b (geometry built `rest` long along +Y). */
function placeLimb(bone, a, b, rest) {
  tmpA.copy(b).sub(a);
  const len = tmpA.length();
  bone.position.copy(a).addScaledVector(tmpA, 0.5);
  if (len > 1e-5) bone.quaternion.setFromUnitVectors(Y, tmpA.multiplyScalar(1 / len));
  bone.scale.set(1, Math.max(0.001, len / rest), 1);
}

/** Analytic two-bone IK. Returns the middle joint and the (reach-clamped) end point. */
function solveIK(a, target, l1, l2, poleDir) {
  tmpB.copy(target).sub(a);
  let d = tmpB.length();
  const dir = d > 1e-6 ? tmpB.clone().multiplyScalar(1 / d) : new THREE.Vector3(0, -1, 0);
  d = THREE.MathUtils.clamp(d, Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.002);
  const end = a.clone().addScaledVector(dir, d);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  tmpC.copy(poleDir).addScaledVector(dir, -poleDir.dot(dir));
  if (tmpC.lengthSq() < 1e-6) tmpC.set(0, -1, 0).addScaledVector(dir, dir.y);
  tmpC.normalize();
  const elbow = a.clone().addScaledVector(dir, x).addScaledVector(tmpC, h);
  return { elbow, end };
}

/**
 * Solve to the wrist instead of treating the bit axis as the hand joint. In transit the
 * sample gives the grip center. At work the tool must aim at the scripted fastener, so
 * move the hand down onto the handle without moving the tool tip. Limit wrist flexion
 * by rolling the palm toward the forearm and solving the elbow again.
 */
export function solveGrip(shoulder, target, pole, forward, aim, handle, side, aimWeight = 1, orientation = null) {
  const reach = target.clone().sub(shoulder);
  const carry = smooth(-reach.y, 0.4, 0.55) * (1 - smooth(reach.dot(forward), 0.055, 0.205));
  const axis = forward.clone().setY(-1.6 * carry).normalize();
  if (aim) axis.lerp(aim, aimWeight).normalize();
  const x = new THREE.Vector3().crossVectors(Y, axis);
  if (x.lengthSq() < 1e-5) x.crossVectors(Y, forward);
  x.normalize();
  // An item lying on its side retains its authored roll throughout the transfer.
  if (orientation) {
    axis.set(0, 0, 1).applyQuaternion(orientation);
    x.set(1, 0, 0).applyQuaternion(orientation);
  }
  const y = new THREE.Vector3().crossVectors(axis, x);
  const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, axis));
  const offset = handle.clone().applyQuaternion(rotation);
  const center = target.clone();
  if (aim) center.addScaledVector(offset, aimWeight);

  const inward = x.clone().multiplyScalar(side === 'R' ? 1 : -1);
  const preferred = axis.clone().addScaledVector(inward, 0.16).addScaledVector(y, -0.14).normalize();
  const along = preferred.clone(), normal = new THREE.Vector3(), across = new THREE.Vector3();
  const wrist = new THREE.Vector3(), fore = new THREE.Vector3();
  let arm;
  for (let i = 0; i < 3; i++) {
    if (orientation) {
      across.crossVectors(axis, inward).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axis, along));
      const inner = new THREE.Vector3().crossVectors(Y, forward).normalize().multiplyScalar(side === 'R' ? 1 : -1);
      const lateral = new THREE.Vector3().crossVectors(along, inner);
      across.lerp(lateral, 0.9 * smooth(1 - forward.dot(axis), 0.01, 0.68)).normalize();
    } else {
      across.crossVectors(along, inward).normalize();
    }
    normal.crossVectors(across, along);
    wrist.copy(center).addScaledVector(along, -0.065).addScaledVector(normal, -0.029);
    arm = solveIK(shoulder, wrist, BODY.upperArm, BODY.elbowToWrist, pole);
    if (i === 2) break;
    fore.subVectors(arm.end, arm.elbow).normalize();
    const angle = preferred.angleTo(fore);
    if (angle <= 0.55) break;
    along.copy(preferred).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(preferred, fore)
      .rotateTowards(new THREE.Quaternion(), 0.55));
  }
  // If the reach clamp engaged, the prop and glove must move together.
  center.add(arm.end).sub(wrist);
  const frame = new THREE.Matrix4().makeBasis(across, along, normal);
  return { ...arm, frame, center, origin: center.clone().sub(offset), rotation, axis };
}
