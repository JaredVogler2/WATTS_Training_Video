import * as THREE from '../../vendor/three.min.js';

// The pneumatic drill connects at its heel. A fixed-size tube avoids allocating
// geometry during a study. Each bend is calculated anew from the current grip.
export function makeAirLine() {
  const count = 24;
  const hose = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.007, 0.007, 1, 10),
    new THREE.MeshStandardMaterial({ color: '#143343', roughness: 0.52 }),
    count,
  );
  hose.name = 'air-line';
  hose.frustumCulled = false;
  hose.visible = false;
  hose.castShadow = true;
  const vec = () => new THREE.Vector3();
  const a = vec(), b = vec(), c = vec(), d = vec(), prev = vec(), cur = vec();
  const delta = vec(), center = vec(), scale = vec(), up = vec().set(0, 1, 0);
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion();
  function update(drill, active) {
    hose.visible = !!active;
    if (!active) return;
    a.set(0, -0.149, -0.049).applyMatrix4(drill.matrixWorld);
    b.set(0, -0.46, -0.049).applyMatrix4(drill.matrixWorld);
    // Anchor to the lower rail on the aircraft side, or the cart during setup.
    if (a.z < 4.5) d.set(-14.95, 1.52, 2.72);
    else d.set(-17.1, 0.34, 6.56);
    c.set((a.x + d.x) / 2, d.y - 0.02, a.z + 0.16);
    prev.copy(a);
    for (let j = 1; j <= count; j++) {
      const t = j / count, s = 1 - t;
      cur.copy(a).multiplyScalar(s ** 3).addScaledVector(b, 3 * s * s * t)
        .addScaledVector(c, 3 * s * t * t).addScaledVector(d, t ** 3);
      delta.subVectors(cur, prev);
      scale.set(1, delta.length() + 0.001, 1);
      center.copy(prev).lerp(cur, 0.5);
      rotation.setFromUnitVectors(up, delta.normalize());
      hose.setMatrixAt(j - 1, matrix.compose(center, rotation, scale));
      prev.copy(cur);
    }
    hose.instanceMatrix.needsUpdate = true;
  }
  return { hose, update };
}
