import * as THREE from '../../vendor/three.min.js';

// Project the roof glazing along the key light. Positions are in meters. The projection
// stays fixed to the building during camera moves and works on skinned and instanced meshes.
export const KEY_OFFSET = new THREE.Vector3(-0.62, 1, 1.05).multiplyScalar(20);

const daylight = /* glsl */ `
  vec3 shop = cameraPosition - vViewPosition * mat3(viewMatrix);
  vec2 slab = shop.xz - shop.y * vec2(-0.62, 1.05);
  vec2 bay = abs(mod(slab + vec2(8.0, 4.5), vec2(10.0, 9.0)) - vec2(5.0, 4.5));
  float glass = (1.0 - smoothstep(3.55, 4.08, bay.x)) * (1.0 - smoothstep(1.58, 2.18, bay.y));
  float bars = smoothstep(0.0, 0.22, abs(mod(bay.x + 1.0, 2.0) - 1.0));
  glass *= 0.49 + 0.51 * bars;
  // Broad skylight spill and the tighter sunlit patch. Leave a diffuse component under
  // the metal roof so hands stay legible when passing between bays.
  float sun = 0.23 + 0.17 * (1.0 - smoothstep(1.1, 4.5, bay.y)) + 0.83 * glass;
  float perimeter = min(53.0 - abs(shop.x + 9.0), 35.0 - abs(shop.z + 1.0));
  float wall = mix(0.48, 1.0, smoothstep(0.0, 7.0, perimeter));
  vec3 bounce = mix(vec3(0.76, 0.86, 1.0), vec3(1.06, 1.05, 1.02), glass);
  reflectedLight.directDiffuse *= sun * wall;
  reflectedLight.directSpecular *= sun;
  reflectedLight.indirectDiffuse *= bounce * wall;
`;

// Baked sky visibility includes soft shadows from the aircraft and fixed equipment.
// Use the same projection on the painted lines and hazard tape as on the concrete.
const slabLighting = /* glsl */ `
  float visibility = 0.24 + 0.76 * texture2D(slabMap, vec2((shop.x + 38.0) / 48.0, (22.0 - shop.z) / 32.0)).r;
  reflectedLight.indirectDiffuse *= visibility;
  reflectedLight.indirectSpecular *= visibility;
  reflectedLight.directDiffuse *= smoothstep(0.04, 0.86, visibility);
  reflectedLight.directSpecular *= visibility;
`;

// The work stand blocks the lower sky. Approximate moving, diffuse contact shadows on
// the skin with short-range ellipsoids. Unlike screen-space AO these include offscreen
// hands, stay put on pause/seek, and don't require another render target or depth pass.
const skinLighting = /* glsl */ `
  float occlusion = 0.0;
  for (int i = 0; i < 9; ++i) {
    vec3 d = shop - contacts[i].xyz;
    if (i < 3) d.y *= 0.46;
    float r2 = contacts[i].w;
    float proximity = r2 / (r2 + dot(d, d));
    occlusion += proximity * proximity;
  }
  vec3 deck = (shop - vec3(-14.7, 1.5, 3.1)) * vec3(0.32, 1.45, 0.8);
  occlusion += 0.65 * (1.0 - smoothstep(0.6, 1.6, length(deck)));
  float contact = max(0.26, 1.0 - occlusion * 0.86);
  reflectedLight.indirectDiffuse *= contact;
  reflectedLight.indirectSpecular *= contact;
  reflectedLight.directDiffuse *= mix(0.42, 1.0, contact);
  if (lampAxis.w > 0.0) {
    vec3 ray = shop - lampOrigin;
    float depth = dot(ray, lampAxis.xyz);
    float radius = 0.038 + 0.23 * max(0.0, depth);
    float falloff = smoothstep(0.16, 0.21, depth) * (1.0 - smoothstep(0.32, 0.65, depth));
    float d = length(ray - lampAxis.xyz * depth) / radius;
    float spot = (1.0 - smoothstep(0.48, 1.0, d)) + 0.36 * (1.0 - smoothstep(0.4, 1.55, d));
    reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.92, 0.85, 0.71) * falloff * spot;
  }
`;

// Lighting for the skinned characters stays in the existing material pass.
// A soft shadow under the helmet follows the head even on Low, where there
// is no shadow map. Warm bounce keeps the eyes and cheeks readable.
const faceLighting = /* glsl */ `
  float underBrim = smoothstep(-0.067, 0.035, dot(shop - headCenter, headUp));
  float edge = 1.0 - max(0.0, dot(normal, normalize(vViewPosition)));
  reflectedLight.directDiffuse *= 1.0 - 0.34 * underBrim;
  reflectedLight.indirectDiffuse *= 1.0 - 0.14 * underBrim;
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.14, 0.065, 0.032) * (0.45 + edge);
  reflectedLight.directSpecular *= 0.67;
`;

// Cloth catches broad highlights at grazing angles. Attenuate the fill at the
// collar, under the chin and near the soles. Use the posed joints for distance.
const uniformLighting = /* glsl */ `
  vec3 d = shop - headCenter;
  float shade = smoothstep(0.011, 0.088, dot(d, d));
  float ground = smoothstep(0.0, 0.29, shop.y - soleHeight);
  float edge = 1.0 - max(0.0, dot(normal, normalize(vViewPosition)));
  vec3 skyNormal = normal * mat3(viewMatrix);
  float sky = smoothstep(-0.48, 0.65, skyNormal.y);
  reflectedLight.indirectDiffuse *= (0.56 + 0.44 * shade) * (0.52 + 0.48 * ground);
  reflectedLight.indirectSpecular *= 0.6;
  reflectedLight.directSpecular *= 0.64;
  reflectedLight.indirectDiffuse += edge * edge * sky * (0.13 * diffuseColor.rgb + vec3(0.021, 0.029, 0.041));
`;

// Cached fixture materials use only the static chunk. Keep dynamic uniforms local
// to this scene so changing graphics quality releases the old actors and maps.
function installLighting(mat, key, declarations = '', code = '', uniforms = {}) {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const chunk = '#include <aomap_fragment>';
    shader.fragmentShader = declarations + shader.fragmentShader.replace(chunk, chunk + daylight + code);
  };
}

export function lightShop(scene, actors, slabMap, flashlight) {
  const people = Object.values(actors);
  const contacts = Array.from({ length: 9 }, () => new THREE.Vector4(0, 0, 0, 0));
  const lampOrigin = new THREE.Vector3(), lampAxis = new THREE.Vector4(0, 0, 0, 0);
  const direction = new THREE.Vector3();
  const uniforms = people.map((c) => ({
    headCenter: { value: c.headPos },
    headUp: { value: new THREE.Vector3(0, 1, 0) },
    soleHeight: { value: 0 },
  }));
  const clothing = new Map();
  people.forEach(({ skin }, i) => skin?.model.traverse((mesh) => {
    if (mesh.isSkinnedMesh) clothing.set(mesh.material, uniforms[i]);
  }));
  const materials = new Set();
  scene.traverse((o) => {
    if (o.isMesh && o.material.isMeshStandardMaterial) materials.add(o.material);
  });
  for (const mat of materials) {
    if (clothing.has(mat) && mat.name.endsWith('_head')) {
      installLighting(mat, 'face', 'uniform vec3 headCenter, headUp;\n', faceLighting, clothing.get(mat));
    } else if (clothing.has(mat) && mat.name.endsWith('_body')) {
      installLighting(mat, 'uniform', 'uniform vec3 headCenter; uniform float soleHeight;\n', uniformLighting, clothing.get(mat));
    } else if (mat.userData.slab && slabMap) {
      installLighting(mat, 'slab', 'uniform sampler2D slabMap;\n', slabLighting, { slabMap: { value: slabMap } });
    } else if (mat.userData.skin) {
      installLighting(mat, 'skin', 'uniform vec4 contacts[9], lampAxis; uniform vec3 lampOrigin;\n', skinLighting, {
        contacts: { value: contacts }, lampAxis: { value: lampAxis }, lampOrigin: { value: lampOrigin },
      });
    } else {
      installLighting(mat, 'shop');
    }
  }
  return () => {
    lampAxis.w = 0;
    if (flashlight?.visible) {
      lampOrigin.copy(flashlight.position);
      direction.set(0, 0, 1).applyQuaternion(flashlight.quaternion);
      lampAxis.set(direction.x, direction.y, direction.z, 1);
    }
    people.forEach(({ rootPos, hands, b }, i) => {
      uniforms[i].headUp.value.set(0, 1, 0).applyQuaternion(b.head.quaternion);
      uniforms[i].soleHeight.value = rootPos.y;
      if (i >= 3) return;
      contacts[i].set(rootPos.x, rootPos.y + 1.2, rootPos.z - 0.09, 0.31);
      for (const [side, offset] of [['L', 3], ['R', 6]]) {
        const { x, y, z } = hands[side].pos;
        contacts[i + offset].set(x, y, z, 0.009);
      }
    });
  };
}
