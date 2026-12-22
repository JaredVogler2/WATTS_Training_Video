import { readFile } from 'node:fs/promises';
import { CanvasTexture, GLTFLoader } from '../../static/vendor/three.min.js';

// Parse the deployed file with the browser loader. Only image decoding needs a DOM.
export async function loadModel(path) {
  const bytes = await readFile(new URL('../../static/assets/' + path, import.meta.url));
  const loader = new GLTFLoader().register(() => ({ name: 'test', loadTexture: async () => new CanvasTexture() }));
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  return scene;
}
