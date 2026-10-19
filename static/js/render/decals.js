/**
 * Floor decals drawn as two instanced quads (two draw calls in all): soft contact shadows —
 * ambient occlusion under the aircraft, its cradles and the fixtures — and warm light pools under
 * the high-bay lamps. They ground the scene on every quality level, including "low", which has no
 * shadow maps.
 */
import * as THREE from '../../vendor/three.min.js';
import { PLATFORM, STAIRS, KIOSK, CRIB, BENCH, PANEL_RACK, QA_DESK } from '../core/layout.js';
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
export function buildFloorDecals(tl) {
  const g = new THREE.Group();
  g.name = 'floor-decals';
  // [x, z, size x, size z, strength]
  const ao = [
    [-2, 0, 62, 9.5, 0.3], // under the fuselage
    [3.5, 0, 16, 34, 0.12], // under the wings
    ...[-25.0, -1.5, 13].map((x) => [x, 0, 3.2, 6.6, 0.55]), // cradles
    [9.5, 17, 1.6, 1.6, 0.5], [9.5, -17, 1.6, 1.6, 0.5], // wing jacks
    [(PLATFORM.x0 + PLATFORM.x1) / 2, (PLATFORM.z0 + PLATFORM.z1) / 2, PLATFORM.x1 - PLATFORM.x0 + 1.4, PLATFORM.z1 - PLATFORM.z0 + 1.4, 0.38],
    [(STAIRS.x0 + STAIRS.x1) / 2, (STAIRS.z0 + STAIRS.z1) / 2, STAIRS.x1 - STAIRS.x0 + 1, STAIRS.z1 - STAIRS.z0 + 1, 0.3],
    [KIOSK.x, KIOSK.z, 1.3, 1.3, 0.5],
    [CRIB.x, CRIB.z, 1.9, CRIB.w + 1.0, 0.45],
    [BENCH.x, BENCH.z, BENCH.w + 0.9, BENCH.d + 0.9, 0.5],
    [QA_DESK.x, QA_DESK.z, 2.4, 1.6, 0.4],
  ];
  if (tl.props.panel) ao.push([PANEL_RACK.x, PANEL_RACK.z, 1.6, 1.0, 0.45]);
  if (tl.actors.orange) ao.push([-1.0, 15.6, 1.9, 1.2, 0.45]);
  g.add(decalLayer(ao, { color: '#0d1116', power: 1.4, y: 0.009 }));

  // Light pools under the high-bay lamps (none under the fuselage or the wings, which block them).
  const pools = [];
  for (let x = HANGAR.x0 + 4; x < HANGAR.x1; x += 10) {
    for (let z = HANGAR.z0 + 7; z < HANGAR.z1 - 2; z += 9) {
      const underBody = x > -32 && x < 28 && Math.abs(z) < 4.5;
      const underWing = x > -9 && x < 15 && Math.abs(z) < 18;
      if (!underBody && !underWing) pools.push([x, z, 13, 13, 0.11]);
    }
  }
  g.add(decalLayer(pools, { color: '#fff3d6', power: 2.2, additive: true, y: 0.011 }));
  return g;
}
