import * as THREE from '../../vendor/three.min.js';
import { GLTFLoader, HDRLoader } from '../../vendor/three.min.js';

const assetRoot = new URL('../../assets/', import.meta.url);
const gltf = new GLTFLoader();
const textures = new THREE.TextureLoader();
const hdr = new HDRLoader();
const requests = new Map();
const models = new Set(['red', 'orange', 'qa']);

function load(path, loader) {
  if (!requests.has(path)) {
    const request = loader.loadAsync(new URL(path, assetRoot).href).catch(() => {
      // A partial network/load failure can use the procedural equivalent for this session.
      requests.delete(path);
      return null;
    });
    requests.set(path, request);
  }
  return requests.get(path);
}

async function texture(path, srgb) {
  const map = await load(`hangar/${path}.webp`, textures);
  if (map && srgb) map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Same-origin, relative assets work under both static hosting and a mounted Flask app. */
export async function loadSceneAssets(actors, quality, includeDrill = false) {
  const detail = quality !== 'low';
  const actorModels = Promise.all(actors.filter((id) => models.has(id)).map(async (id) => {
    const loaded = await load(`actors/${id}.glb`, gltf);
    return [id, loaded?.scene];
  }));
  const [entries, environment, floor, floorNormal, floorRoughness, wall, wallNormal, slab, cabinet, cart, drill] = await Promise.all([
    actorModels,
    load('hangar/workshop-light.hdr', hdr),
    texture('concrete-color', true),
    detail ? texture('concrete-normal', false) : null,
    detail ? texture('concrete-roughness', false) : null,
    texture('wall-color', true),
    detail ? texture('wall-normal', false) : null,
    texture('slab-visibility', false),
    load('fixtures/crib-cabinet.glb', gltf),
    load('fixtures/bench-cart.glb', gltf),
    detail && includeDrill ? load('tools/air-drill.glb', gltf) : null,
  ]);
  return {
    actors: Object.fromEntries(entries), environment, floor, floorNormal, floorRoughness, wall, wallNormal, slab,
    cabinet: cabinet?.scene, cart: cart?.scene, drill: drill?.scene,
  };
}
