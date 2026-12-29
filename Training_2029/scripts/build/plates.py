"""Path trace the empty hall from every tripod position of the films.

    blender -b --python plates.py -- <work dir> <spp> [wp=strap6] [only=name,name] [scale=1]
Writes plates/<name>.bin: sixteen floats of camera, then linear RGB from the top row down. Plates already traced for the same camera are skipped.
A plate with a patch is its parent with only the area round the job traced again.
    … touch=rects.json: trace only those rectangles ({name: [[x0, y0, x1, y1], …]}) of finished plates again, after a small change to the hall.
"""
import bpy, sys, os, json, time, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import scene, job
a = sys.argv[sys.argv.index('--') + 1:]; W, spp = a[0], int(a[1]); O = dict(k.split('=') for k in a[2:]); sc = float(O.get('scale', 1)); P = json.load(open(f'{W}/plates/plan.json')); only = O.get('only'); cam_ = lambda p: [int(p['W'] * sc), int(p['H'] * sc), *p['pos'], *p['tgt'], p['vfov'] or 50, p['lon'], p['lat'], p['lat0']]; done = lambda p, f: os.path.exists(f) and np.allclose(np.fromfile(f, 'f4', 12), np.array(cam_(p), 'f4'), atol=1e-4); touch = json.load(open(O['touch'])) if 'touch' in O else None; P = [p for p in P if (not only or p['name'] in only.split(',')) and p['wp'] == O.get('wp', p['wp']) and (p['name'] in touch if touch else not done(p, f"{W}/{O.get('dir', 'plates')}/{p['name']}.bin"))]; D = f'{W}/set'
def add(z, mname, v, n, t, uv, c, mats):
    t = scene.single(v, t); me = bpy.data.meshes.new(f'{z}.{mname}'); k = len(t); me.vertices.add(len(v)); me.vertices.foreach_set('co', scene.B2(v).astype('f4').ravel()); me.loops.add(3 * k); me.loops.foreach_set('vertex_index', np.asarray(t).ravel()); me.polygons.add(k); me.polygons.foreach_set('loop_start', np.arange(0, 3 * k, 3)); me.update(); u = me.uv_layers.new(name='uv'); u.data.foreach_set('uv', uv[t.ravel()].astype('f4').ravel()); at = me.attributes.new('tint', 'FLOAT', 'POINT'); at.data.foreach_set('value', c.astype('f4')); me.normals_split_custom_set_from_vertices(scene.B2(n).astype('f4').tolist())
    if mname not in mats: mats[mname] = scene.material(D, str(mname))
    me.materials.append(mats[mname]); bpy.context.scene.collection.objects.link(bpy.data.objects.new(me.name, me))
def plate(name, w, h): return np.fromfile(name + '.bin', 'f4')[16:].reshape(h, w, 3).copy()
def lay(B, A, q):
    """Put the traced rectangle A at q into plate B, with a soft edge except along the edge of the picture."""
    ih, iw = A.shape[:2]; h, w = B.shape[:2]; ramp = lambda n, a, b: np.minimum(np.arange(n) + 1 if a else np.full(n, 99), n - np.arange(n) if b else np.full(n, 99)); m = np.clip(np.minimum(ramp(iw, q[0] > 0, q[2] < w)[None], ramp(ih, q[1] > 0, q[3] < h)[:, None]) / 10, 0, 1)[..., None]
    R = B[q[1]:q[1] + ih, q[0]:q[0] + iw]; m = m[:R.shape[0], :R.shape[1]]; R[:] = R * (1 - m) + A[:R.shape[0], :R.shape[1]] * m
def trace(p, q, w, h, name):
    """The picture of plate p, or its rectangle q, as rows from the top."""
    s = scene.setup(w, h, spp, float(O.get('noise', .012))); scene.camera(p['pos'], p['tgt'], p['vfov'] or 50); cam = s.camera.data
    if p['lon']:
        cam.type = 'PANO'; c = cam if hasattr(cam, 'longitude_min') else cam.cycles; c.panorama_type = 'EQUIRECTANGULAR'; c.longitude_min, c.longitude_max, c.latitude_min, c.latitude_max = -p['lon'], p['lon'], p['lat0'] - p['lat'], p['lat0'] + p['lat']
    r = s.render; r.use_border = r.use_crop_to_border = bool(q)
    if q: r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = q[0] / w, q[2] / w, 1 - q[3] / h, 1 - q[1] / h
    r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_depth = '32'; r.filepath = name + '.exr'; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(name + '.exr'); im.colorspace_settings.name = 'Non-Color'; iw, ih = im.size; A = np.empty(iw * ih * 4, 'f4'); im.pixels.foreach_get(A); bpy.data.images.remove(im); os.remove(name + '.exr'); return A.reshape(ih, iw, 4)[::-1, :, :3]
for wp in dict.fromkeys(p['wp'] for p in P):
    bpy.ops.wm.read_factory_settings(use_empty=True); scene.IMG.clear()      # or Cycles goes on using the skin of the last workpiece
    obs = scene.load(D); mats = {m.name: m for m in bpy.data.materials}
    if wp.startswith('panel8'):
        for ob in [o for o in obs if o.name.endswith('skin_work')]: bpy.data.objects.remove(ob)
        Z = np.load(f'{D}/set.npz')
        for i, (z, m) in enumerate(Z['names']):
            if m == 'skin_work':      # one sheet before it is cut up: afterwards the outward side is no longer always the first of a pair
                v, n, t, uv, c = (Z[f'{i}_{k}'] for k in ('v', 'n', 't', 'uv', 'c')); add(z, m, *job.cut(v, n, scene.single(v, t), uv, c), mats)
    for r in job.extras(D, wp): add(*r, mats)
    for p in [q for q in P if q['wp'] == wp]:
        t = time.time(); name = f"{W}/{O.get('dir', 'plates')}/{p['name']}"; w, h = int(p['W'] * sc), int(p['H'] * sc)
        if touch: A = plate(name, w, h); [lay(A, trace(p, r, w, h, name), r) for r in touch[p['name']]]
        elif p['patch']: q = [int(v * sc) for v in p['patch']]; A = plate(name.rsplit('-', 1)[0], w, h); lay(A, trace(p, q, w, h, name), q)
        else: A = trace(p, None, w, h, name)
        with open(name + '.tmp', 'wb') as o: np.array([*cam_(p), 0, 0, 0, 0], 'f4').tofile(o); A.astype('f4').tofile(o)
        os.rename(name + '.tmp', name + '.bin'); print('PLATE', p['name'], w, h, '%.0f s' % (time.time() - t), 'mean', A.mean((0, 1)).round(3), flush=True)
