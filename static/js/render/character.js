/**
 * Procedural, rigged teammate. Body parts are simple primitives placed every frame from a pose
 * sample (core/poses.js): the torso/pelvis/head are oriented from the sample's body parameters
 * and arms/legs are solved with analytic two-bone IK to the sample's hand and foot targets.
 */
import * as THREE from '../../vendor/three.min.js';
import { RoundedBoxGeometry } from '../../vendor/three.min.js';
import { std, blobTexture, vestTexture } from './materials.js';
import { skeleton, BODY } from '../core/poses.js';

const Y = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
let blobTex = null;

const V = (p) => new THREE.Vector3(p.x, p.y, p.z);

/** Unit-height cylinder spanning y ∈ [-0.5, 0.5] for limb segments. */
function limbGeo(rTop, rBot) {
  return new THREE.CylinderGeometry(rTop, rBot, 1, 14, 1);
}

function torsoGeo() {
  const pts = [[0.15, -0.02], [0.163, 0.08], [0.158, 0.2], [0.17, 0.32], [0.188, 0.42], [0.175, 0.49], [0.12, 0.535], [0.06, 0.55]]
    .map(([r, h]) => new THREE.Vector2(r, h));
  const g = new THREE.LatheGeometry(pts, 24);
  g.scale(1, 1, 0.64);
  return g;
}

export class Character {
  constructor(def) {
    this.def = def;
    this.group = new THREE.Group();
    this.group.name = `actor:${def.id}`;
    const shirt = std(def.shirt, { roughness: 0.75 });
    const pants = std(def.pants || '#2b3240', { roughness: 0.8 });
    const skin = std(def.skin || '#d1a07c', { roughness: 0.6 });
    const hair = std(def.hair || '#2b211b', { roughness: 0.9 });
    const boots = std('#2a2622', { roughness: 0.7 });
    const glass = std('#18202a', { roughness: 0.15, metalness: 0.5 });
    const mk = (geo, mat, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast;
      m.receiveShadow = false;
      this.group.add(m);
      return m;
    };
    this.m = {
      pelvis: mk(new RoundedBoxGeometry(0.33, 0.2, 0.22, 3, 0.07), pants),
      torso: mk(torsoGeo(), shirt),
      neck: mk(limbGeo(0.048, 0.055), skin),
      head: mk(new THREE.SphereGeometry(0.105, 20, 16), skin),
      hair: mk(new THREE.SphereGeometry(0.112, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair),
      glasses: mk(new RoundedBoxGeometry(0.17, 0.035, 0.03, 2, 0.01), glass),
      nose: mk(new THREE.SphereGeometry(0.018, 8, 6), skin),
      belt: mk(new THREE.CylinderGeometry(0.17, 0.17, 0.045, 20, 1, true), std('#1b1b1b', { roughness: 0.6, side: THREE.DoubleSide })),
      pouch: mk(new RoundedBoxGeometry(0.1, 0.14, 0.07, 2, 0.02), std('#5b4636', { roughness: 0.8 })),
      badge: mk(new THREE.BoxGeometry(0.05, 0.07, 0.006), std('#ffffff', { roughness: 0.4 }), false),
    };
    this.m.head.scale.set(1, 1.12, 1.05);
    this.m.hair.scale.set(1, 1.08, 1.08);
    for (const side of ['L', 'R']) {
      this.m[`shoulder${side}`] = mk(new THREE.SphereGeometry(0.056, 14, 10), shirt);
      this.m[`upper${side}`] = mk(limbGeo(0.058, 0.049), shirt);
      this.m[`elbow${side}`] = mk(new THREE.SphereGeometry(0.05, 12, 8), shirt);
      this.m[`fore${side}`] = mk(limbGeo(0.047, 0.038), shirt);
      this.m[`hand${side}`] = mk(new RoundedBoxGeometry(0.075, 0.1, 0.04, 2, 0.016), skin);
      this.m[`thigh${side}`] = mk(limbGeo(0.082, 0.064), pants);
      this.m[`knee${side}`] = mk(new THREE.SphereGeometry(0.066, 12, 8), pants);
      this.m[`shin${side}`] = mk(limbGeo(0.062, 0.05), pants);
      this.m[`boot${side}`] = mk(new RoundedBoxGeometry(0.115, 0.095, 0.275, 2, 0.03), boots);
    }
    if (def.vest) {
      // QA: high-visibility vest with "QA" lettering front and back.
      const vestMat = new THREE.MeshStandardMaterial({ map: vestTexture(), roughness: 0.7 });
      this.m.vest = mk(torsoGeo(), vestMat);
      this.m.vest.scale.set(1.06, 0.82, 1.08);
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
  update(s) {
    const k = skeleton(s);
    const m = this.m;
    this.rootPos.set(s.x, s.y, s.z);

    // Torso frame: Y along the spine, Z toward the torso's facing, X = Y × Z (the actor's left).
    const spine = V(k.spineDir);
    const fwdT = V(k.fwdT);
    const zT = fwdT.clone().addScaledVector(spine, -fwdT.dot(spine)).normalize();
    const xT = new THREE.Vector3().crossVectors(spine, zT);
    tmpM.makeBasis(xT, spine, zT);
    const pelvis = V(k.pelvis);
    m.torso.quaternion.setFromRotationMatrix(tmpM);
    m.torso.position.copy(pelvis).addScaledVector(spine, 0.0);
    if (m.vest) { m.vest.quaternion.copy(m.torso.quaternion); m.vest.position.copy(pelvis).addScaledVector(spine, 0.1); }
    // Pelvis faces the walking direction (no twist).
    const fwd = V(k.fwd);
    const xP = new THREE.Vector3().crossVectors(Y, fwd).normalize();
    tmpM.makeBasis(xP, Y, fwd);
    m.pelvis.quaternion.setFromRotationMatrix(tmpM);
    m.pelvis.position.copy(pelvis).addScaledVector(Y, -0.02);
    m.belt.quaternion.copy(m.torso.quaternion);
    m.belt.position.copy(pelvis).addScaledVector(spine, 0.07);
    m.belt.scale.set(1, 1, 0.68);
    const right = V(k.rightT);
    m.pouch.quaternion.copy(m.torso.quaternion);
    m.pouch.position.copy(pelvis).addScaledVector(right, 0.17).addScaledVector(spine, 0.0).addScaledVector(zT, 0.03);
    m.badge.quaternion.copy(m.torso.quaternion);
    m.badge.position.copy(pelvis).addScaledVector(spine, 0.38).addScaledVector(zT, 0.125).addScaledVector(right, -0.08);

    // Neck & head, turning toward the look target within limits.
    const neck = V(k.neck);
    const head = V(k.head);
    this.headPos.copy(head);
    let look = s.look ? V(s.look).sub(head) : zT.clone();
    if (look.lengthSq() < 1e-4) look = zT.clone();
    look.normalize();
    // clamp yaw relative to torso and pitch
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
    m.head.quaternion.setFromRotationMatrix(tmpM);
    m.head.position.copy(head);
    m.hair.quaternion.copy(m.head.quaternion);
    m.hair.position.copy(head).addScaledVector(yH, 0.012).addScaledVector(zH, -0.012);
    m.glasses.quaternion.copy(m.head.quaternion);
    m.glasses.position.copy(head).addScaledVector(zH, 0.1).addScaledVector(yH, 0.02);
    m.nose.position.copy(head).addScaledVector(zH, 0.108).addScaledVector(yH, -0.015);
    placeLimb(m.neck, neck.clone().addScaledVector(spine, -0.04), head.clone().addScaledVector(yH, -0.06));

    // Arms
    for (const side of ['L', 'R']) {
      const sh = V(side === 'L' ? k.shoulderL : k.shoulderR);
      const out = side === 'L' ? -1 : 1;
      const target = V(s.hands[side]);
      const pole = new THREE.Vector3().addScaledVector(spine, -1).addScaledVector(zT, -0.35).addScaledVector(right, out * 0.75);
      const { elbow, end } = solveIK(sh, target, BODY.upperArm, BODY.foreArm, pole);
      m[`shoulder${side}`].position.copy(sh);
      placeLimb(m[`upper${side}`], sh, elbow);
      m[`elbow${side}`].position.copy(elbow);
      placeLimb(m[`fore${side}`], elbow, end);
      const dir = end.clone().sub(elbow).normalize();
      const hand = m[`hand${side}`];
      hand.position.copy(end).addScaledVector(dir, 0.02);
      const toolDir = s.tool && s.tool[side] ? V(s.tool[side]).normalize() : null;
      // Hand frame: +Z along the tool/forearm, +Y roughly up.
      const zA = toolDir || dir;
      let yA = Y.clone().addScaledVector(zA, -zA.dot(Y));
      if (yA.lengthSq() < 1e-4) yA = spine.clone();
      yA.normalize();
      const xA = new THREE.Vector3().crossVectors(yA, zA);
      tmpM.makeBasis(xA, yA, zA);
      this.hands[side].quat.setFromRotationMatrix(tmpM);
      this.hands[side].pos.copy(end);
      this.hands[side].dir.copy(zA);
      // Hand mesh follows the forearm with the palm turned inward.
      const xh = new THREE.Vector3().crossVectors(dir, right).normalize();
      if (xh.lengthSq() < 1e-4) xh.set(1, 0, 0);
      const zh = new THREE.Vector3().crossVectors(xh, dir);
      tmpM.makeBasis(xh, dir, zh);
      hand.quaternion.setFromRotationMatrix(tmpM);
      const grip = (s.grip && s.grip[side]) || 0;
      hand.scale.set(1, 1 - grip * 0.25, 1 + grip * 0.35);
    }

    // Legs
    for (const side of ['L', 'R']) {
      const hip = V(side === 'L' ? k.hipL : k.hipR);
      const foot = V(s.feet[side]);
      const ankle = foot.clone().addScaledVector(Y, BODY.ankle);
      const pole = fwd.clone().multiplyScalar(1).addScaledVector(V(k.right), side === 'L' ? -0.15 : 0.15);
      const { elbow: knee, end } = solveIK(hip, ankle, BODY.thigh, BODY.shin, pole);
      placeLimb(m[`thigh${side}`], hip, knee);
      m[`knee${side}`].position.copy(knee);
      placeLimb(m[`shin${side}`], knee, end);
      const boot = m[`boot${side}`];
      const lift = Math.max(0, foot.y - this.groundUnder(foot));
      const pitch = THREE.MathUtils.clamp(lift * 2.2, 0, 0.45);
      boot.quaternion.setFromRotationMatrix(tmpM.makeBasis(xP, Y, fwd));
      boot.rotateX(pitch * (side === 'L' ? 1 : 1));
      boot.position.copy(end).addScaledVector(Y, -0.03).addScaledVector(fwd, 0.055);
    }

    this.blob.position.set(s.x, s.y + 0.012, s.z);
    const h = Math.max(0, pelvis.y - s.y - 0.7);
    this.blob.material.opacity = 0.5 - h * 0.3;
  }

  /** Overridden by the renderer with the layout's ground height function. */
  groundUnder() { return 0; }
}

function placeLimb(mesh, a, b) {
  tmpA.copy(b).sub(a);
  const len = tmpA.length();
  mesh.position.copy(a).addScaledVector(tmpA, 0.5);
  if (len > 1e-5) mesh.quaternion.setFromUnitVectors(Y, tmpA.multiplyScalar(1 / len));
  mesh.scale.set(1, Math.max(0.001, len), 1);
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
