import * as THREE from '../../vendor/three.min.js';
import { clone as cloneSkeleton, RoundedBoxGeometry } from '../../vendor/three.min.js';
import { BODY } from '../core/poses.js';

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const UNIT = new THREE.Vector3(1, 1, 1);
const vector = (p) => new THREE.Vector3(p.x, p.y, p.z);

// The rig and training poses both put the left arm on +X when facing +Z.
const SIDES = ['L', 'R'];

/** The avatar skin follows the trainer's existing IK. Bind matrices preserve its authored weights. */
export class RiggedActor {
  constructor(asset, quality) {
    this.model = cloneSkeleton(asset);
    this.model.updateMatrixWorld(true);
    const joints = new Map();
    this.bounds = [];
    this.model.traverse((node) => {
      if (node.isBone) joints.set(node.name.replace(/^Bip01[ _]+/, '').replaceAll('_', ' '), node);
      if (!node.isSkinnedMesh) return;
      // The rig moves its bones in world space. Bind-pose bounds would stay at
      // the origin, and recomputing bounds from every skinned vertex is expensive.
      const toLocal = node.matrixWorld.clone().invert();
      node.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.36 * toLocal.getMaxScaleOnAxis());
      this.bounds.push({ center: node.boundingSphere.center, toLocal });
      node.castShadow = true;
      node.receiveShadow = true;
      const material = node.material.clone();
      if (material.name.endsWith('_helmet')) material.roughness = 0.28;
      if (material.name.endsWith('_body')) material.roughness = 0.86;
      if (quality === 'low') material.normalMap = null;
      node.material = material;
    });

    const joint = (name) => {
      const node = joints.get(name);
      const pivot = node.getWorldPosition(new THREE.Vector3());
      const atPivot = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z).multiply(node.matrixWorld);
      node.matrixAutoUpdate = false;
      return { node, pivot, atPivot };
    };
    this.pelvis = joint('Pelvis');
    this.spine = ['Spine', 'Spine1', 'Spine2'].map(joint);
    this.neck = joint('Neck');
    this.head = joint('Head');
    this.headInNeck = this.head.pivot.clone().applyMatrix4(this.neck.node.matrixWorld.clone().invert());
    const eyes = ['LEye', 'REye'].map((name) => joints.get(name).getWorldPosition(new THREE.Vector3()));
    this.headCenterOffset = eyes[0].clone().lerp(eyes[1], 0.5).addScaledVector(FORWARD, -0.055).sub(this.head.pivot);
    this.headCenter = new THREE.Vector3();
    this.head.node.attach(safetyGlasses(eyes));
    this.arms = SIDES.map((side) => {
      const collar = joint(`${side} Clavicle`);
      const upper = joint(`${side} UpperArm`);
      const fore = joint(`${side} Forearm`);
      const hand = joint(`${side} Hand`);
      const index = joints.get(`${side} Finger1`).getWorldPosition(new THREE.Vector3());
      const little = joints.get(`${side} Finger4`).getWorldPosition(new THREE.Vector3());
      const palm = index.clone().lerp(little, 0.5).sub(hand.pivot);
      const palmNormal = new THREE.Vector3().crossVectors(palm, index.clone().sub(little)).normalize();
      if (palmNormal.x * hand.pivot.x > 0) palmNormal.negate();
      const palmDirection = palm.clone().normalize();
      const palmSide = new THREE.Vector3().crossVectors(palmDirection, palmNormal);
      const restPalm = new THREE.Matrix4().makeBasis(palmSide, palmDirection, palmNormal).transpose();
      return {
        side, collar, upper, fore, hand, palm, restPalm,
        upperLine: restLine(upper, fore), foreLine: restLine(fore, hand),
        fingers: fingerJoints(joints, side, palmNormal),
      };
    });
    this.legs = SIDES.map((side) => {
      const thigh = joint(`${side} Thigh`);
      const calf = joint(`${side} Calf`);
      const foot = joint(`${side} Foot`);
      return { side, thigh, calf, foot, thighLine: restLine(thigh, calf), calfLine: restLine(calf, foot) };
    });
    const shoulders = this.arms[0].upper.pivot.clone().lerp(this.arms[1].upper.pivot, 0.5);
    this.spineScale = BODY.spine / (shoulders.y - this.pelvis.pivot.y);
    this.world = new THREE.Matrix4();
    this.stretch = new THREE.Matrix4();
    this.parentInverse = new THREE.Matrix4();
    this.rot = new THREE.Quaternion();
    this.curl = new THREE.Quaternion();
    this.proximal = new THREE.Quaternion();
    this.collar = new THREE.Quaternion();
    this.neckRotation = new THREE.Quaternion();
    this.braceRotation = new THREE.Quaternion();
    this.braceMatrix = new THREE.Matrix4();
    this.braceUp = new THREE.Vector3();
    this.braceIn = new THREE.Vector3();
    this.braceSide = new THREE.Vector3();
    this.delta = new THREE.Vector3();
    this.aim = new THREE.Vector3();
    this.restAim = new THREE.Vector3();
  }

  // Position a source joint in world space. Positions originate in the deterministic pose sampler.
  put(joint, pos, rotation, axis, scale = 1) {
    const parent = joint.node.parent;
    parent.updateWorldMatrix(true, false);
    this.world.compose(pos, rotation, UNIT);
    if (scale !== 1) this.world.multiply(axisStretch(this.stretch, axis, scale));
    this.world.multiply(joint.atPivot);
    joint.node.matrix.multiplyMatrices(this.parentInverse.copy(parent.matrixWorld).invert(), this.world);
    joint.node.matrixWorldNeedsUpdate = true;
  }

  // Orient and stretch the upper/lower bones to hit the original elbow, hand, knee and ankle.
  aimAlong(line, start, end, bodyRotation) {
    this.aim.subVectors(end, start);
    const length = this.aim.length();
    this.aim.multiplyScalar(1 / Math.max(length, 1e-5));
    this.restAim.copy(line.axis).applyQuaternion(bodyRotation);
    this.rot.setFromUnitVectors(this.restAim, this.aim).multiply(bodyRotation);
    return length / line.length;
  }

  aimBetween(joint, line, start, end, bodyRotation) {
    const scale = this.aimAlong(line, start, end, bodyRotation);
    this.put(joint, start, this.rot, line.axis, scale);
  }

  putTorso(joint, pelvis, rotation, boneRotation = rotation) {
    this.delta.subVectors(joint.pivot, this.pelvis.pivot);
    this.delta.y *= this.spineScale;
    this.delta.applyQuaternion(rotation).add(pelvis);
    this.put(joint, this.delta, boneRotation, UP, this.spineScale);
  }

  update(sample, body, frames, hands) {
    const pelvis = vector(body.pelvis);
    for (const { center, toLocal } of this.bounds) center.copy(pelvis).applyMatrix4(toLocal);
    const torso = frames.torso.quaternion;
    const hips = frames.pelvis.quaternion;
    this.put(this.pelvis, pelvis, hips);
    for (const joint of this.spine) this.putTorso(joint, pelvis, torso);
    // Keep the head's authored joint seated on the neck as the torso leans and the gaze turns.
    const head = frames.head.quaternion;
    this.neckRotation.copy(torso).slerp(head, 0.3);
    this.putTorso(this.neck, pelvis, torso, this.neckRotation);
    this.neck.node.updateWorldMatrix(true, false);
    this.delta.copy(this.headInNeck).applyMatrix4(this.neck.node.matrixWorld);
    this.put(this.head, this.delta, head);
    this.headCenter.copy(this.headCenterOffset).applyQuaternion(head).add(this.delta);

    for (const arm of this.arms) {
      const { side } = arm;
      const shoulder = frames[`shoulder${side}`].position;
      const elbow = frames[`elbow${side}`].position;
      const upperScale = this.aimAlong(arm.upperLine, shoulder, elbow, torso);
      const upperRotation = this.proximal.copy(this.rot);
      const collarRotation = this.collar.copy(torso).slerp(upperRotation, 0.3);
      this.putTorso(arm.collar, pelvis, torso, collarRotation);
      this.put(arm.upper, shoulder, upperRotation, arm.upperLine.axis, upperScale);
      // The training tool attaches at the center of the palm, beyond the wrist joint.
      const grip = hands[side].grip;
      const direction = hands[side].pos.clone().sub(elbow).normalize();
      const brace = sample.brace?.[side] || 0;
      if (brace > 0) {
        const { up, normal } = sample.brace;
        this.braceUp.set(up.x, up.y, up.z);
        this.braceIn.set(-normal.x, -normal.y, -normal.z);
        this.braceSide.crossVectors(this.braceUp, this.braceIn);
        this.braceMatrix.makeBasis(this.braceSide, this.braceUp, this.braceIn).multiply(arm.restPalm);
        this.braceRotation.setFromRotationMatrix(this.braceMatrix);
        direction.lerp(this.braceUp, brace).normalize();
      }
      const wrist = grip ? grip.end : hands[side].pos.clone().addScaledVector(direction, -arm.palm.length() * 0.84);
      this.aimBetween(arm.fore, arm.foreLine, elbow, wrist, upperRotation);
      if (grip) {
        // Rotate about the same wrist used to terminate the sleeve. Use the avatar's
        // bind palm basis so the thumb stays on top of the grip on either side.
        this.rot.setFromRotationMatrix(this.braceMatrix.multiplyMatrices(grip.frame, arm.restPalm));
      } else {
        this.restAim.copy(arm.palm).normalize().applyQuaternion(this.rot);
        this.curl.setFromUnitVectors(this.restAim, direction);
        this.rot.premultiply(this.curl);
        if (brace > 0) this.rot.slerp(this.braceRotation, brace);
      }
      this.put(arm.hand, wrist, this.rot);

      const curl = grip ? 1.14 : sample.grip?.[side] || 0;
      for (const finger of arm.fingers) {
        finger.node.quaternion.copy(finger.rest).multiply(this.curl.setFromAxisAngle(finger.axis, curl * finger.angle));
      }
    }

    for (const leg of this.legs) {
      const { side } = leg;
      const hip = vector(body[`hip${side}`]);
      const knee = frames[`knee${side}`].position;
      const boot = frames[`boot${side}`];
      const ankle = boot.position.clone().addScaledVector(UP, 0.03).addScaledVector(vector(body.fwd), -0.055);
      this.aimBetween(leg.thigh, leg.thighLine, hip, knee, hips);
      this.aimBetween(leg.calf, leg.calfLine, knee, ankle, this.proximal.copy(this.rot));
      this.put(leg.foot, ankle, boot.quaternion, UP, BODY.ankle / leg.foot.pivot.y);
    }
  }
}

function safetyGlasses(eyes) {
  const glasses = new THREE.Group();
  const lens = new RoundedBoxGeometry(0.052, 0.035, 0.006, 2, 0.003);
  const glass = new THREE.MeshStandardMaterial({
    color: '#dbe9ee', metalness: 0.18, roughness: 0.16, transparent: true, opacity: 0.24, depthWrite: false,
  });
  const frame = new THREE.MeshStandardMaterial({ color: '#353f46', roughness: 0.46 });
  const top = new THREE.BoxGeometry(0.051, 0.004, 0.008);
  const arm = new THREE.BoxGeometry(0.005, 0.006, 0.106);
  for (const eye of eyes) {
    const side = Math.sign(eye.x);
    const shell = new THREE.Mesh(lens, glass);
    shell.position.copy(eye).add(new THREE.Vector3(side * 0.003, 0.001, 0.025));
    shell.rotation.y = side * 0.26;
    shell.renderOrder = 3;
    const rim = new THREE.Mesh(top, frame);
    rim.position.copy(shell.position).addScaledVector(UP, 0.017);
    rim.rotation.copy(shell.rotation);
    const temple = new THREE.Mesh(arm, frame);
    temple.position.copy(rim.position).add(new THREE.Vector3(side * 0.025, -0.001, -0.055));
    temple.rotation.y = -side * 0.21;
    glasses.add(shell, rim, temple);
  }
  return glasses;
}

function restLine(start, end) {
  const axis = end.pivot.clone().sub(start.pivot);
  const length = axis.length();
  return { axis: axis.multiplyScalar(1 / length), length };
}

function axisStretch(matrix, { x, y, z }, ratio) {
  const k = ratio - 1;
  return matrix.set(
    1 + k * x * x, k * x * y, k * x * z, 0,
    k * y * x, 1 + k * y * y, k * y * z, 0,
    k * z * x, k * z * y, 1 + k * z * z, 0,
    0, 0, 0, 1,
  );
}

function fingerJoints(joints, side, palmNormal) {
  const fingers = [];
  for (const index of [1, 2, 3, 4]) {
    const prefix = `${side} Finger${index}`;
    const nodes = [joints.get(prefix), joints.get(prefix + '1'), joints.get(prefix + '2')];
    for (let k = 0; k < nodes.length - 1; k++) {
      const node = nodes[k];
      const direction = nodes[k + 1].getWorldPosition(new THREE.Vector3()).sub(node.getWorldPosition(new THREE.Vector3()));
      const axis = direction.cross(palmNormal).normalize().applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
      fingers.push({ node, axis, rest: node.quaternion.clone(), angle: k === 0 ? 0.69 : 0.63 });
    }
  }
  return fingers;
}
