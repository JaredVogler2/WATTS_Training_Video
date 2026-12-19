// Executed only by the offline film builder, in a browser with the trainer loaded.
async ({ level, fps, start, seconds, view }) => {
  const T = await import('./vendor/three.min.js');
  const { getBaseTimeline } = await import('./js/scenarios/index.js');
  const { SceneRenderer } = await import('./js/render/renderer.js');
  const { loadSceneAssets } = await import('./js/render/sceneAssets.js');
  const tl = getBaseTimeline('level-' + level);
  const r = new SceneRenderer(document.createElement('canvas'), tl, { quality: 'high' });
  const assets = await loadSceneAssets(Object.keys(tl.actors), 'high', !!tl.props.drill);
  if (tl.props.drill && !assets.drill || Object.values(assets.actors).some(a => !a)) throw Error('Missing GLB');
  // No WebGL draws. The offline renderer supplies its own environment.
  T.PMREMGenerator.prototype.fromEquirectangular = () => ({ texture: null });
  r.offline = true;
  r.build(assets);
  r.camera.aspect = 16 / 9;
  r.camera.updateProjectionMatrix();
  const meshes = [];
  r.scene.traverse(o => { if (o.isMesh && o.material.color) meshes.push(o); });
  const maps = new Map(), versions = new Map();
  let chunks = [];
  function write(values) { chunks.push(new Float32Array(values)); }
  async function flush() {
    const res = await fetch('/frames', { method: 'POST', body: new Blob(chunks) });
    chunks = [];
    if (!res.ok) throw Error('Renderer rejected frames');
  }
  function pixels(tex, id) {
    const im = tex.image;
    const c = document.createElement('canvas');
    c.width = im.width; c.height = im.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(im, 0, 0);
    write([1, id, c.width, c.height]);
    chunks.push(ctx.getImageData(0, 0, c.width, c.height).data);
    versions.set(tex, tex.version);
  }
  for (const [id, o] of meshes.entries()) {
    const g = o.geometry, m = o.material, tex = m.map;
    if (tex && !maps.has(tex)) {
      maps.set(tex, maps.size + 1);
      pixels(tex, maps.get(tex));
    }
    if (tex) tex.updateMatrix();
    const { position: p, normal: n, uv, skinIndex: si, skinWeight: sw, color } = g.attributes;
    const stride = si ? 19 : 11;
    const data = new Float32Array(p.count * stride);
    const v = new T.Vector2();
    for (let j = 0; j < p.count; j++) {
      if (uv && tex) {
        v.fromBufferAttribute(uv, j).applyMatrix3(tex.matrix);
        if (tex.flipY) v.y = 1 - v.y;
      }
      data.set([p.getX(j),p.getY(j),p.getZ(j),n?.getX(j)||0,n?.getY(j)||0,n?.getZ(j)||0,v.x,v.y,
        color?.getX(j)??1,color?.getY(j)??1,color?.getZ(j)??1],j*stride);
      if (si) data.set([si.getX(j),si.getY(j),si.getZ(j),si.getW(j),sw.getX(j),sw.getY(j),sw.getZ(j),sw.getW(j)],j*stride+11);
    }
    write([2,id,p.count,stride,g.index?.count||0,maps.get(tex)||0,Number(m.transparent),m.metalness||0,m.roughness??1,Number(!!m.isMeshBasicMaterial),Number(o.castShadow)]);
    chunks.push(data);
    if (g.index) chunks.push(new Uint32Array(g.index.array));
  }
  await flush();
  const tags = [];
  const count = Math.round((seconds || tl.duration) * fps);
  const matrix = new T.Matrix4(), bone = new T.Matrix4();
  const index = new Map(meshes.map((o,i)=>[o,i]));
  for (let f = 0; f < count; f++) {
    const t = start + f / fps;
    r.setTime(t);
    if (view === 'overview') r.director.preset('overview',t);
    if (view === 'close') {
      if (level === 1 && t >= 91.3 && t < 96.3) {
        const a = r.workpiece.items[1].base.clone().add(new T.Vector3(0,-.135,.21));
        r.camera.position.copy(a).add(new T.Vector3(1.02,.27,.73));
        r.camera.lookAt(a);
        r.camera.fov = 29;
      } else {
        r.camera.position.lerp(r.director.controls.target,0.24);
        r.camera.fov = 40;
      }
      r.camera.updateProjectionMatrix();
    }
    r.camera.updateMatrixWorld();
    r.scene.updateMatrixWorld();
    const row = [];
    for (const id of Object.keys(tl.actors)) {
      const head = r.headOf(id);
      const v = new T.Vector3(head.x, head.y+0.3,head.z).project(r.camera);
      row.push(...(v.z > 1 || v.z < -1 ? [-500,-500] : [Math.round(500*(1+v.x)),Math.round(500*(1-v.y))]));
    }
    tags.push(row);
    for (const [tex,id] of maps) if (versions.get(tex)!==tex.version) pixels(tex,id);
    write([3,...r.camera.matrixWorld.elements,...r.camera.projectionMatrix.elements]);
    r.scene.traverseVisible(o=>{
      if (!index.has(o)) return;
      const m = o.material;
      if (o.isSkinnedMesh) o.skeleton.update();
      const num = o.isInstancedMesh ? o.count : 1;
      for (let j=0;j<num;j++) {
        if (o.isInstancedMesh) { o.getMatrixAt(j,matrix); matrix.premultiply(o.matrixWorld); }
        else matrix.copy(o.matrixWorld);
        write([4,index.get(o),...matrix.elements,...m.color.toArray(),m.opacity,o.skeleton?.bones.length||0]);
        if (o.skeleton) {
          for (let i=0;i<o.skeleton.bones.length;i++) {
            bone.fromArray(o.skeleton.boneMatrices,i*16).premultiply(o.bindMatrixInverse).multiply(o.bindMatrix);
            write(bone.elements);
          }
        }
      }
    });
    write([5]);
    if ((f+1)%24===0) await flush();
  }
  if (chunks.length) await flush();
  return {fps, actors:Object.keys(tl.actors), tags};
}
