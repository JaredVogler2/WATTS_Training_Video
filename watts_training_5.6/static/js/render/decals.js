/**
 * Floor decals drawn as instanced quads: soft contact shadows —
 * ambient occlusion under the aircraft, its cradles and the fixtures — and warm light pools under
 * the high-bay lamps. They ground the scene on every quality level, including "low", which has no
 * shadow maps.
 */
import * as THREE from '../../vendor/three.min.js';
import { CRADLES, FUSELAGE, PLATFORM, STAIRS, KIOSK, CRIB, BENCH, PANEL_RACK, QA_DESK, groundHeight } from '../core/layout.js';
import { HANGAR } from './factory.js';

const VERT = /* glsl */ `
attribute float strength;
varying vec2 vP;
varying float vS;
void main() {
  vP = uv * 2.0 - 1.0;
  vS = strength;
  vec4 p = vec4(position, 1.0);
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`;

const FRAG = /* glsl */ `
uniform vec3 color;
uniform float power;
varying vec2 vP;
varying float vS;
void main() {
  float d = clamp(length(vP), 0.0, 1.0);
  float a = pow(1.0 - d * d, power) * vS;
  if (a < 0.003) discard;
  gl_FragColor = vec4(color, a);
}`;

function decalLayer(items, { color, power, additive = false, y }) {
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const strength = new Float32Array(items.length);
  items.forEach((it, i) => { strength[i] = it[4]; });
  geo.setAttribute('strength', new THREE.InstancedBufferAttribute(strength, 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG,
    uniforms: { color: { value: new THREE.Color(color) }, power: { value: power } },
    transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  items.forEach(([x, z, sx, sz], i) => {
    mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(sx, 1, sz)));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

/** @param tl compiled timeline (to know which fixtures the scenario has) */
export function buildFloorDecals(tl, baked) {
  const g = new THREE.Group();
  g.name = 'floor-decals';
  // [x, z, size x, size z, strength]
  const ao = [
    [6, 0, 66, 9.5, 0.3], // under the fuselage
    [3.5, 0, 16, 34, 0.12], // under the wings
    ...CRADLES.map((x) => [x, 0, 3.2, 6.6, 0.55]), // cradles
    [8.55, 17, 1.6, 1.6, 0.5], [8.55, -17, 1.6, 1.6, 0.5], // wing jacks
    [(PLATFORM.x0 + PLATFORM.x1) / 2, (PLATFORM.z0 + PLATFORM.z1) / 2, PLATFORM.x1 - PLATFORM.x0 + 1.4, PLATFORM.z1 - PLATFORM.z0 + 1.4, 0.38],
    [(STAIRS.x0 + STAIRS.x1) / 2, (STAIRS.z0 + STAIRS.z1) / 2, STAIRS.x1 - STAIRS.x0 + 1, STAIRS.z1 - STAIRS.z0 + 1, 0.3],
    [KIOSK.x, KIOSK.z, 1.3, 1.3, 0.5],
    [CRIB.x, CRIB.z, 1.9, CRIB.w + 1.0, 0.45],
    [BENCH.x, BENCH.z, BENCH.w + 0.9, BENCH.d + 0.9, 0.5],
    [QA_DESK.x, QA_DESK.z, 2.4, 1.6, 0.4],
  ];
  if (baked) ao.length = 0;
  if (tl.props.panel) ao.push([PANEL_RACK.x, PANEL_RACK.z, 1.6, 1.0, 0.45]);
  if (tl.actors.orange) ao.push([-1.0, 15.6, 1.9, 1.2, 0.45]);
  if (ao.length) g.add(decalLayer(ao, { color: '#0d1116', power: 1.4, y: 0.009 }));

  // Light pools under the high-bay lamps (none under the fuselage or the wings, which block them).
  const pools = [];
  for (let x = HANGAR.x0 + 4; x < HANGAR.x1; x += 10) {
    for (let z = HANGAR.z0 + 7; z < HANGAR.z1 - 2; z += 9) {
      const underBody = x > FUSELAGE.xNose && x < FUSELAGE.xTail && Math.abs(z) < 4.5;
      const underWing = x > -9 && x < 15 && Math.abs(z) < 18;
      if (!underBody && !underWing) pools.push([x, z, 13, 13, 0.035]);
    }
  }
  g.add(decalLayer(pools, { color: '#fff3d6', power: 2.2, additive: true, y: 0.011 }));
  return g;
}

/** Small, pose-driven contact patches ground each boot even with shadow maps disabled. */
export function buildActorContactShadows(actorIds) {
  const mesh = decalLayer(actorIds.flatMap(() => [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]), {
    color: '#111719', power: 1.8, y: 0.014,
  });
  mesh.name = 'boot contact shadows';
  const strength = mesh.geometry.getAttribute('strength');
  strength.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  function update(samples) {
    let index = 0;
    for (const id of actorIds) {
      const { feet, yaw } = samples[id];
      for (const { x, y, z, yaw: facing = yaw } of [feet.L, feet.R]) {
        const dx = Math.sin(facing);
        const dz = Math.cos(facing);
        rotation.setFromAxisAngle(up, facing);
        const height = groundHeight(x, z);
        const lift = Math.max(0, y - height);
        const raised = THREE.MathUtils.clamp(lift / 0.2, 0, 1);
        const onTread = x > STAIRS.x0 && x < STAIRS.x1 && z >= STAIRS.z0 && z <= STAIRS.z1;
        const extent = onTread ? 0.14 : 0.42;
        // Avoid projecting the patch across the edge of a tread or the platform.
        const supported = groundHeight(x + dx * 0.16, z + dz * 0.16) === height &&
          groundHeight(x - dx * 0.12, z - dz * 0.12) === height;
        const offset = supported ? 0.057 : 0;
        size.set(0.26 + raised * 0.08, 1, extent + raised * 0.04);
        position.set(x + dx * offset, height + 0.014, z + dz * offset);
        mesh.setMatrixAt(index, matrix.compose(position, rotation, size));
        strength.setX(index++, (supported ? 0.53 : 0.23) * (1 - raised));
      }
    }
    strength.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, update };
}
