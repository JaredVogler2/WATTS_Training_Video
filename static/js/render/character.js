/**
 * Procedural, rigged teammate. Body parts are simple primitives placed every frame from a pose
 * sample (core/poses.js): the torso/pelvis/head are oriented from the sample's body parameters
 * and arms/legs are solved with analytic two-bone IK to the sample's hand and foot targets.
 *
 * All parts of one person are a single vertex-colored SkinnedMesh with one bone per part (rigid
 * binding, bind pose = identity): one draw call per person instead of ~30, which pays for the
 * detail — face, ears, hair styles, safety glasses, collar and pocket, gloves, two-tone boots.
 */
import * as THREE from '../../vendor/three.min.js';
import { RoundedBoxGeometry, mergeGeometries } from '../../vendor/three.min.js';
import { blobTexture, vestTexture } from './materials.js';
import { skeleton, BODY } from '../core/poses.js';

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

// Rest lengths the limb geometry is built at (bones are scaled by actual / rest length).
const REST = { upper: BODY.upperArm, fore: BODY.foreArm, thigh: BODY.thigh, shin: BODY.shin, neck: 0.11 };

function torsoGeo() {
  const pts = [[0.15, -0.02], [0.163, 0.08], [0.158, 0.2], [0.17, 0.32], [0.188, 0.42], [0.175, 0.49], [0.12, 0.535], [0.06, 0.55]]
    .map(([r, h]) => new THREE.Vector2(r, h));
  const g = new THREE.LatheGeometry(pts, 28);
  g.scale(1, 1, 0.64);
  return g;
}

/** Tapered limb segment along +Y (near joint at -Y, far joint at +Y), centered, `len` long. */
function limbGeo(rNear, rFar, len, segs = 16) {
  return new THREE.CylinderGeometry(rFar, rNear, len, segs, 1, true);
}

const ball = (r, w = 14, hgt = 10) => new THREE.SphereGeometry(r, w, hgt);
const rbox = (x, y, z, r = 0.01, s = 2) => new RoundedBoxGeometry(x, y, z, s, r);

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

  /** Add geometry (in the bone's local space) with one color. */
  add(boneName, geo, color) {
    this.parts.push({ bone: this.index[boneName], geo, color: new THREE.Color(color) });
    return this;
  }

  build(material) {
    const geos = this.parts.map(({ bone, geo, color }) => {
      let g = geo.index ? geo : geo.setIndex([...Array(geo.attributes.position.count).keys()]);
      g = g.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b;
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

function addHead(body, def) {
  const skin = def.skin || '#d1a07c';
  const hair = def.hair || '#2b211b';
  const skinDark = mix(skin, '#5a2e22', 0.18);
  const style = def.hairStyle || 'short';
  const skull = ball(0.105, 26, 20).scale(1, 1.12, 1.05);
  body.add('head', skull, skin);
  // Ears, nose, eyes, brows, mouth.
  for (const sx of [-1, 1]) {
    body.add('head', ball(0.03, 10, 8).scale(0.42, 0.75, 0.32).translate(sx * 0.104, -0.006, -0.008), skinDark);
    body.add('head', ball(0.0105, 10, 8).scale(1, 1.15, 0.6).translate(sx * 0.037, 0.012, 0.099), '#1b1d22');
    body.add('head', new THREE.BoxGeometry(0.034, 0.0075, 0.012).rotateZ(sx * -0.12).translate(sx * 0.037, 0.04, 0.101), hair);
  }
  body.add('head', ball(0.02, 12, 10).scale(0.72, 1, 1).translate(0, -0.014, 0.111), mix(skin, '#9b5a48', 0.12));
  body.add('head', new THREE.BoxGeometry(0.032, 0.0055, 0.008).translate(0, -0.05, 0.103), mix(skin, '#7a3b33', 0.45));
  // Hair: a cap tilted back (hairline above the brows, covering the crown) and a back piece.
  const capScale = style === 'crop' ? 1.035 : 1.075;
  const cap = new THREE.SphereGeometry(0.106, 26, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)
    .scale(capScale, 1.13 * capScale, 1.07 * capScale).rotateX(-0.6).translate(0, 0.008, -0.004);
  body.add('head', cap, hair);
  const back = new THREE.SphereGeometry(0.106, 18, 8, Math.PI, Math.PI, Math.PI * 0.42, style === 'crop' ? Math.PI * 0.22 : Math.PI * 0.3)
    .scale(capScale, 1.12 * capScale, 1.06 * capScale).translate(0, 0.004, -0.006);
  body.add('head', back, hair);
  if (style === 'ponytail') {
    body.add('head', ball(0.042, 14, 10).scale(0.62, 1.25, 0.75).rotateX(0.35).translate(0, -0.03, -0.135), hair);
    body.add('head', new THREE.TorusGeometry(0.018, 0.006, 6, 12).rotateX(Math.PI / 2 + 0.35).translate(0, 0.02, -0.122), '#2d6fd6');
  }
  // Wraparound safety glasses: a rim along the top of the lens band and temples to the ears
  // (the lens band itself is a separate, transparent mesh — see glassesBand()).
  const frame = '#20252c';
  body.add('head', glassesBand(0.07, 0.115, 1.004), frame);
  for (const sx of [-1, 1]) {
    const temple = new THREE.BoxGeometry(0.006, 0.008, 0.095);
    temple.rotateY(sx * -0.16).translate(sx * 0.102, 0.03, 0.02);
    body.add('head', temple, frame);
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

function addTorso(body, def) {
  const shirt = def.shirt;
  body.add('torso', torsoGeo(), shirt);
  body.add('torso', new THREE.TorusGeometry(0.062, 0.017, 8, 22).rotateX(Math.PI / 2).scale(1, 0.85, 0.82).translate(0, 0.528, 0), shade(shirt, 0.82));
  // Chest pocket (left) with the ID badge clipped to it, tilted to follow the chest; with a
  // hi-vis vest the badge is clipped to the vest instead.
  const out = def.vest ? 0.016 : 0;
  if (!def.vest) body.add('torso', rbox(0.07, 0.072, 0.006, 0.0025).rotateX(0.15).translate(0.075, 0.4, 0.112), shade(shirt, 0.86));
  body.add('torso', new THREE.BoxGeometry(0.044, 0.06, 0.004).rotateX(0.15).translate(0.075, 0.396, 0.1165 + out), '#f4f6f8');
  body.add('torso', new THREE.BoxGeometry(0.032, 0.011, 0.0045).rotateX(0.15).translate(0.075, 0.413, 0.1175 + out), def.vest ? '#1f5fbf' : '#0b3d91');
  body.add('torso', new THREE.CylinderGeometry(0.17, 0.17, 0.045, 28, 1, true).scale(1, 1, 0.68).translate(0, 0.07, 0), '#1b1b1b'); // belt
  body.add('torso', rbox(0.046, 0.036, 0.012, 0.004).translate(0, 0.07, 0.118), '#9aa1aa'); // buckle
  body.add('torso', rbox(0.1, 0.14, 0.07, 0.02).translate(-0.17, 0, 0.03), '#5b4636'); // tool pouch (right hip)
  body.add('torso', rbox(0.104, 0.03, 0.074, 0.008).translate(-0.17, 0.06, 0.03), '#4a3829'); // pouch flap
}

function addHand(body, side, def) {
  const name = `hand${side}`;
  const glove = def.gloves === false ? (def.skin || '#d1a07c') : (def.gloveColor || '#3b4048');
  const cuff = def.gloves === false ? (def.skin || '#d1a07c') : '#c4501c';
  const palmSide = side === 'R' ? -1 : 1; // the palm faces the body: -Z for the right hand, +Z for the left
  body.add(name, rbox(0.072, 0.07, 0.036, 0.014).translate(0, -0.012, 0), glove);
  body.add(name, rbox(0.068, 0.052, 0.03, 0.012).rotateX(palmSide * 0.18).translate(0, 0.046, palmSide * 0.004), glove);
  body.add(name, new THREE.CapsuleGeometry(0.011, 0.03, 3, 8).rotateZ(0.5).translate(-0.04, 0.004, palmSide * 0.01), glove);
  // The glove's cuff (or the bare wrist) rides on the forearm, so it stays put when the hand
  // closes on a tool. A glove cuff covers the sleeve; a wrist sits inside it.
  const gloved = def.gloves !== false;
  body.add(`fore${side}`, new THREE.CylinderGeometry(gloved ? 0.047 : 0.033, gloved ? 0.05 : 0.036, gloved ? 0.05 : 0.07, 14, 1, true)
    .translate(0, REST.fore / 2 - (gloved ? 0.03 : 0.04), 0), cuff);
}

function addBoot(body, side) {
  const name = `boot${side}`;
  body.add(name, rbox(0.108, 0.082, 0.235, 0.028).translate(0, 0.012, -0.012), '#2c2723');
  body.add(name, rbox(0.106, 0.06, 0.08, 0.024).translate(0, -0.004, 0.098), '#3a332d'); // toe cap
  body.add(name, rbox(0.118, 0.026, 0.286, 0.008).translate(0, -0.042, 0.004), '#121212'); // sole
}

export class Character {
  constructor(def) {
    this.def = def;
    this.group = new THREE.Group();
    this.group.name = `actor:${def.id}`;
    const pants = def.pants || '#2b3240';
    const shirt = def.shirt;
    const skin = def.skin || '#d1a07c';
    const body = new PartsBody();
    for (const n of ['pelvis', 'torso', 'neck', 'head']) body.bone(n);
    for (const s of ['L', 'R']) for (const n of ['shoulder', 'upper', 'elbow', 'fore', 'hand', 'thigh', 'knee', 'shin', 'boot']) body.bone(`${n}${s}`);

    body.add('pelvis', rbox(0.33, 0.2, 0.22, 0.07, 3), pants);
    for (const sx of [-1, 1]) body.add('pelvis', rbox(0.08, 0.05, 0.008, 0.003).translate(sx * 0.07, 0, -0.111), shade(pants, 0.8));
    addTorso(body, def);
    body.add('neck', limbGeo(0.055, 0.048, REST.neck, 12), skin);
    addHead(body, def);
    for (const side of ['L', 'R']) {
      body.add(`shoulder${side}`, ball(0.064, 28, 20), shirt);
      body.add(`upper${side}`, limbGeo(0.058, 0.049, REST.upper, 24), shirt);
      body.add(`elbow${side}`, ball(0.054, 24, 18), shirt);
      body.add(`fore${side}`, limbGeo(0.048, 0.039, REST.fore - 0.05, 24).translate(0, -0.025, 0), shirt);
      body.add(`fore${side}`, new THREE.CylinderGeometry(0.042, 0.044, 0.026, 16, 1, true).translate(0, REST.fore / 2 - 0.063, 0), shade(shirt, 0.82)); // cuff
      addHand(body, side, def);
      body.add(`thigh${side}`, limbGeo(0.082, 0.064, REST.thigh, 24), pants);
      body.add(`knee${side}`, ball(0.07, 24, 18), pants);
      body.add(`shin${side}`, limbGeo(0.062, 0.05, REST.shin, 24), pants);
      body.add(`shin${side}`, new THREE.CylinderGeometry(0.055, 0.058, 0.04, 16, 1, true).translate(0, REST.shin / 2 - 0.035, 0), shade(pants, 0.85)); // hem
      addBoot(body, side);
    }
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
    this.mesh = body.build(material);
    this.mesh.castShadow = true;
    this.mesh.name = `body:${def.id}`;
    this.group.add(this.mesh);
    this.b = Object.fromEntries(body.bones.map((b) => [b.name, b]));

    // Clear safety-glasses lenses (one small transparent mesh on the head bone).
    if (!lensMat) lensMat = new THREE.MeshStandardMaterial({ color: '#cfe3f2', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false });
    this.lenses = new THREE.Mesh(glassesBand(0.4, 0.53), lensMat);
    this.lenses.renderOrder = 2;
    this.b.head.add(this.lenses);

    if (def.vest) {
      // QA: high-visibility vest with "QA" lettering front and back, riding on the torso bone.
      const vest = new THREE.Mesh(torsoGeo(), new THREE.MeshStandardMaterial({ map: vestTexture(), roughness: 0.7 }));
      vest.position.set(0, 0.1, 0);
      vest.scale.set(1.06, 0.82, 1.08);
      vest.castShadow = true;
      this.b.torso.add(vest);
    }
    if (!blobTex) blobTex = blobTexture();
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.55 }));
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.renderOrder = 1;
    this.group.add(this.blob);
    this.hands = { L: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), dir: new THREE.Vector3() }, R: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), dir: new THREE.Vector3() } };
    this.headPos = new THREE.Vector3();
    this.rootPos = new THREE.Vector3();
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
    // Pelvis faces the walking direction (no twist).
    const fwd = V(k.fwd);
    const xP = new THREE.Vector3().crossVectors(Y, fwd).normalize();
    tmpM.makeBasis(xP, Y, fwd);
    b.pelvis.quaternion.setFromRotationMatrix(tmpM);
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
      const anchor = this.hands[side];
      const toolDir = s.tool?.[side] ? V(s.tool[side]).normalize() : null;
      const grip = handles[side] && solveGrip(sh, target, pole, zT, toolDir, handles[side], side, s.aimWeight?.[side]);
      anchor.grip = grip;
      const { elbow, end } = grip || solveIK(sh, target, BODY.upperArm, BODY.foreArm, pole);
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
      const foot = V(s.feet[side]);
      const ankle = foot.clone().addScaledVector(Y, BODY.ankle);
      const pole = fwd.clone().addScaledVector(V(k.right), side === 'L' ? -0.15 : 0.15);
      const { elbow: knee, end } = solveIK(hip, ankle, BODY.thigh, BODY.shin, pole);
      placeLimb(b[`thigh${side}`], hip, knee, REST.thigh);
      b[`knee${side}`].position.copy(knee);
      placeLimb(b[`shin${side}`], knee, end, REST.shin);
      const boot = b[`boot${side}`];
      const lift = Math.max(0, foot.y - this.groundUnder(foot));
      const pitch = THREE.MathUtils.clamp(lift * 2.2, 0, 0.45);
      boot.quaternion.setFromRotationMatrix(tmpM.makeBasis(xP, Y, fwd));
      boot.rotateX(pitch);
      boot.position.copy(end).addScaledVector(Y, -0.03).addScaledVector(fwd, 0.055);
    }

    this.blob.position.set(s.x, s.y + 0.012, s.z);
    const lift = Math.max(0, pelvis.y - s.y - 0.7);
    this.blob.material.opacity = 0.5 - lift * 0.3;
  }

  /** Overridden by the renderer with the layout's ground height function. */
  groundUnder() { return 0; }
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
export function solveGrip(shoulder, target, pole, forward, aim, handle, side, aimWeight = 1) {
  const reach = target.clone().sub(shoulder);
  const carry = THREE.MathUtils.smoothstep(-reach.y, 0.4, 0.55) * (1 - THREE.MathUtils.smoothstep(reach.dot(forward), 0.055, 0.205));
  const axis = forward.clone().setY(-1.6 * carry).normalize();
  if (aim) axis.lerp(aim, aimWeight).normalize();
  const x = new THREE.Vector3().crossVectors(Y, axis);
  if (x.lengthSq() < 1e-5) x.crossVectors(Y, forward);
  x.normalize();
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
    across.crossVectors(along, inward).normalize();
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
