"""Path trace the empty hall from every tripod position of the films.

    blender -b --python plates.py -- <work dir> <spp> [wp=strap6] [only=name,name] [scale=1]
Writes plates/<name>.bin: sixteen floats of camera, then linear RGB from the top row down. Finished plates are skipped.
A plate with a patch is its parent with only the area round the job traced again.
"""
import bpy, sys, os, json, time, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import scene, job
a = sys.argv[sys.argv.index('--') + 1:]; W, spp = a[0], int(a[1]); O = dict(k.split('=') for k in a[2:]); sc = float(O.get('scale', 1)); P = json.load(open(f'{W}/plates/plan.json')); only = O.get('only'); P = [p for p in P if (not only or p['name'] in only.split(',')) and p['wp'] == O.get('wp', p['wp']) and not os.path.exists(f"{W}/{O.get('dir', 'plates')}/{p['name']}.bin")]; D = f'{W}/set'
def add(z, mname, v, n, t, uv, c, mats):
    t = scene.single(v, t); me = bpy.data.meshes.new(f'{z}.{mname}'); k = len(t); me.vertices.add(len(v)); me.vertices.foreach_set('co', scene.B2(v).astype('f4').ravel()); me.loops.add(3 * k); me.loops.foreach_set('vertex_index', np.asarray(t).ravel()); me.polygons.add(k); me.polygons.foreach_set('loop_start', np.arange(0, 3 * k, 3)); me.update(); u = me.uv_layers.new(name='uv'); u.data.foreach_set('uv', uv[t.ravel()].astype('f4').ravel()); at = me.attributes.new('tint', 'FLOAT', 'POINT'); at.data.foreach_set('value', c.astype('f4')); me.normals_split_custom_set_from_vertices(scene.B2(n).astype('f4').tolist())
    if mname not in mats: mats[mname] = scene.material(D, str(mname))
    me.materials.append(mats[mname]); bpy.context.scene.collection.objects.link(bpy.data.objects.new(me.name, me))
for wp in dict.fromkeys(p['wp'] for p in P):
    obs = scene.load(D); mats = {m.name: m for m in bpy.data.materials}
    if wp == 'panel8':
        for ob in [o for o in obs if o.name.endswith('skin_work')]: bpy.data.objects.remove(ob)
        Z = np.load(f'{D}/set.npz')
        for i, (z, m) in enumerate(Z['names']):
            if m == 'skin_work':      # one sheet before it is cut up: afterwards the outward side is no longer always the first of a pair
                v, n, t, uv, c = (Z[f'{i}_{k}'] for k in ('v', 'n', 't', 'uv', 'c')); add(z, m, *job.cut(v, n, scene.single(v, t), uv, c), mats)
    for r in job.extras(D, wp): add(*r, mats)
    for p in [q for q in P if q['wp'] == wp]:
        w, h = int(p['W'] * sc), int(p['H'] * sc); s = scene.setup(w, h, spp, float(O.get('noise', .012))); scene.camera(p['pos'], p['tgt'], p['vfov'] or 50); cam = s.camera.data; t = time.time()
        if p['lon']:
            cam.type = 'PANO'; c = cam if hasattr(cam, 'longitude_min') else cam.cycles; c.panorama_type = 'EQUIRECTANGULAR'; c.longitude_min, c.longitude_max, c.latitude_min, c.latitude_max = -p['lon'], p['lon'], p['lat0'] - p['lat'], p['lat0'] + p['lat']
        r = s.render; q = p['patch']; r.use_border = r.use_crop_to_border = bool(q)
        if q: q = [int(v * sc) for v in q]; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = q[0] / w, q[2] / w, 1 - q[3] / h, 1 - q[1] / h
        r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '32'; f = f"{W}/{O.get('dir', 'plates')}/{p['name']}.exr"; r.filepath = f; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; iw, ih = im.size; A = np.empty(iw * ih * 4, 'f4'); im.pixels.foreach_get(A); A = A.reshape(ih, iw, 4)[::-1, :, :3]; bpy.data.images.remove(im); os.remove(f)
        if q:
            B = np.fromfile(f"{W}/{O.get('dir', 'plates')}/{p['name'].split('-')[0]}.bin", 'f4')[16:].reshape(h, w, 3).copy(); x, y = np.minimum(np.arange(iw) + 1, iw - np.arange(iw)), np.minimum(np.arange(ih) + 1, ih - np.arange(ih)); m = np.clip(np.minimum(x[None], y[:, None]) / 10, 0, 1)[..., None]; R = B[q[1]:q[1] + ih, q[0]:q[0] + iw]; R[:] = R * (1 - m) + A[:R.shape[0], :R.shape[1]] * m; A = B
        with open(f"{W}/{O.get('dir', 'plates')}/{p['name']}.tmp", 'wb') as o: np.array([w, h, *p['pos'], *p['tgt'], p['vfov'] or 50, p['lon'], p['lat'], p['lat0'], 0, 0, 0, 0], 'f4').tofile(o); A.astype('f4').tofile(o)
        os.rename(f"{W}/{O.get('dir', 'plates')}/{p['name']}.tmp", f"{W}/{O.get('dir', 'plates')}/{p['name']}.bin"); print('PLATE', p['name'], w, h, '%.0f s' % (time.time() - t), 'mean', A.mean((0, 1)).round(3), flush=True)
