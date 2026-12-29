"""Load the set into Blender and path trace it.

    blender -b --python scene.py -- <set dir> <out prefix> W H spp cam[,cam...] [key=value ...]
Cameras are given as name or as px,py,pz:tx,ty,tz:vfov joined with '/'. World is Y up; Blender is Z up.
"""
import bpy, sys, os, json, math, numpy as np
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from mats import M
B2 = lambda v: np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)
def srgb(h): c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255; return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
IMG = {}
def image(path, data=False):
    k = (path, data)
    if k not in IMG: im = bpy.data.images.load(path, check_existing=False); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; IMG[k] = im
    return IMG[k]
MACRO = {'grating': 'metal'}   # the broad, uneven soiling must not repeat the hole pattern
def material(D, name, relief=1.0):
    col, rough, metal, tex, size, o = M[name]; m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N, L = nt.nodes, nt.links; bs = N['Principled BSDF']; T = f'{D}/tex/'
    def node(t, **k):
        n = N.new(t)
        for a, v in k.items(): setattr(n, a, v)
        return n
    def tx(path, data=False, uv=None): n = node('ShaderNodeTexImage', image=image(path, data), interpolation='Smart' if data else 'Cubic'); uv and L.new(uv, n.inputs[0]); return n
    uvn = node('ShaderNodeUVMap', uv_map='uv').outputs[0]; c4 = (*srgb(col), 1); att = node('ShaderNodeAttribute', attribute_name='tint').outputs['Fac']; val = lambda a, op, b, c=None: (lambda n: ([L.new(q, n.inputs[i]) if hasattr(q, 'is_linked') else setattr(n.inputs[i], 'default_value', q) for i, q in enumerate((a, b, c)) if q is not None], n.outputs[0])[1])(node('ShaderNodeMath', operation=op))
    bs.inputs['Metallic'].default_value = metal; bs.inputs['Roughness'].default_value = rough; bs.inputs['Coat Weight'].default_value = o.get('clear', 0); bs.inputs['Coat Roughness'].default_value = .2 if o.get('clear', 0) < .56 else .08; bs.inputs['Specular IOR Level'].default_value = o.get('spec', .5)
    if o.get('emit'):
        bs.inputs['Emission Strength'].default_value = o['emit']
        if tex: L.new(tx(T + tex[1:] + '.png', uv=uvn).outputs[0], bs.inputs['Emission Color'])
        else: bs.inputs['Emission Color'].default_value = c4
        bs.inputs['Base Color'].default_value = (.8, .8, .8, 1) if not tex else (.01, .01, .01, 1); return m
    if tex and tex[0] == '@':
        p = T + tex[1:]; p += '.jpg' if os.path.exists(p + '.jpg') else '.png'; t = tx(p, uv=uvn); L.new(t.outputs[0], bs.inputs['Base Color']); q = T + tex[1:]
        if o.get('decal'): L.new(t.outputs[1], bs.inputs['Alpha'])
        if os.path.exists(q + '_r.jpg'): L.new(tx(q + '_r.jpg', True, uvn).outputs[0], bs.inputs['Roughness'])
        if os.path.exists(q + '_h.jpg'): b = node('ShaderNodeBump'); b.inputs['Distance'].default_value = .0012; b.inputs['Strength'].default_value = .8; L.new(tx(q + '_h.jpg', True, uvn).outputs[0], b.inputs['Height']); L.new(b.outputs[0], bs.inputs['Normal'])
        return m
    mul = node('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mul.inputs[0].default_value = 1; mul.inputs[6].default_value = c4; g = node('ShaderNodeCombineColor'); L.new(mul.outputs[2], bs.inputs['Base Color']); L.new(g.outputs[0], mul.inputs[7]); shade = att
    if tex:
        mp = node('ShaderNodeMapping'); L.new(uvn, mp.inputs[0]); mp.inputs[3].default_value = (1 / size,) * 3; t = tx(T + f't_{tex}.jpg', True, mp.outputs[0]); sp = node('ShaderNodeSeparateColor'); L.new(t.outputs[0], sp.inputs[0]); r, ro, ch = sp.outputs; mp2 = node('ShaderNodeMapping'); L.new(uvn, mp2.inputs[0]); mp2.inputs[3].default_value = (1 / size / 5.3,) * 3; t2 = tx(T + f't_{MACRO.get(tex, tex)}.jpg', True, mp2.outputs[0]); s2 = node('ShaderNodeSeparateColor'); L.new(t2.outputs[0], s2.inputs[0]); v = o.get('var', 1.0)
        k = val(val(r, 'MULTIPLY', 2.0 * .8 * v), 'ADD', 1 - .8 * v); k2 = val(val(s2.outputs[0], 'MULTIPLY', 1.1 * v), 'ADD', 1 - .55 * v); shade = val(val(k, 'MULTIPLY', k2), 'MULTIPLY', att); rr = val(val(val(ro, 'SUBTRACT', .5), 'MULTIPLY', .75), 'ADD', val(val(val(s2.outputs[1], 'SUBTRACT', .5), 'MULTIPLY', .5), 'ADD', rough)); L.new(rr, bs.inputs['Roughness'])
        b = node('ShaderNodeBump'); b.inputs['Distance'].default_value = .0016 * o.get('nor', .35) * relief * (4 if tex in ('corrugated',) else 1.6 if tex == 'grating' else 1); b.inputs['Strength'].default_value = 1.0 if tex != 'corrugated' else 1; L.new(tx(T + f't_{tex}_h.jpg', True, mp.outputs[0]).outputs[0], b.inputs['Height']); L.new(b.outputs[0], bs.inputs['Normal'])
        if o.get('chip') or o.get('wear'):
            # Chips and rub-through on exposed edges, driven by pointiness and a break-up mask.
            geo = node('ShaderNodeNewGeometry'); e = val(geo.outputs['Pointiness'], 'SUBTRACT', .515); e = val(e, 'MULTIPLY', 9.0); w = val(val(s2.outputs[2], 'MULTIPLY', .9), 'ADD', val(ch, 'MULTIPLY', .7)); k3 = val(val(val(e, 'ADD', 0.0), 'MULTIPLY', w), 'MULTIPLY', o.get('chip', 0) * 2.2) if o.get('chip') else val(w, 'MULTIPLY', o['wear'] * .55); cl = node('ShaderNodeClamp'); L.new(k3, cl.inputs[0]); mx = node('ShaderNodeMix', data_type='RGBA'); L.new(cl.outputs[0], mx.inputs[0]); L.new(mul.outputs[2], mx.inputs[6]); mx.inputs[7].default_value = (.23, .22, .2, 1) if o.get('chip') else (.42, .42, .4, 1); L.new(mx.outputs[2], bs.inputs['Base Color'])
    for i in range(3): L.new(shade, g.inputs[i])
    return m
def single(v, t):
    """Thin parts are two sheets back to back; a path tracer needs one, or each shadows the other to black."""
    q = np.round(np.asarray(v, 'f8')[t] * 2e4).astype('i8'); k = (q[..., 0] * 73856093) ^ (q[..., 1] * 19349663) ^ (q[..., 2] * 83492791); return t[np.sort(np.unique(np.sort(k, 1), axis=0, return_index=True)[1])]
def load(D, skip=()):
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    Z = np.load(f'{D}/set.npz'); mats = {}; out = []
    for i, (z, mname) in enumerate(Z['names']):
        if z in skip: continue
        v, n, t, uv, c = (Z[f'{i}_{k}'] for k in ('v', 'n', 't', 'uv', 'c')); t = single(v, t); me = bpy.data.meshes.new(f'{z}.{mname}'); k = len(t); me.vertices.add(len(v)); me.vertices.foreach_set('co', B2(v).astype('f4').ravel()); me.loops.add(3 * k); me.loops.foreach_set('vertex_index', t.ravel()); me.polygons.add(k); me.polygons.foreach_set('loop_start', np.arange(0, 3 * k, 3)); me.update(); u = me.uv_layers.new(name='uv'); u.data.foreach_set('uv', uv[t.ravel()].astype('f4').ravel()); a = me.attributes.new('tint', 'FLOAT', 'POINT'); a.data.foreach_set('value', c.astype('f4')); me.validate(); me.normals_split_custom_set_from_vertices(B2(n).astype('f4')) if len(me.vertices) == len(v) else None
        if mname not in mats: mats[mname] = material(D, str(mname))
        me.materials.append(mats[mname]); ob = bpy.data.objects.new(me.name, me); bpy.context.scene.collection.objects.link(ob); out.append(ob)
    return out
def setup(W, H, spp, noise=.02):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles; c.device = 'CPU'; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = noise; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.max_bounces = 7; c.diffuse_bounces = 4; c.glossy_bounces = 4; c.transmission_bounces = 3; c.transparent_max_bounces = 8; c.caustics_reflective = False; c.caustics_refractive = False; c.sample_clamp_indirect = 6; c.use_light_tree = True; s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = W, H, 100; s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'; s.view_settings.exposure = float(OPT.get('ev', 0)); s.world = s.world or bpy.data.worlds.new('w'); s.world.use_nodes = True; s.world.node_tree.nodes['Background'].inputs[1].default_value = 0; s.render.use_persistent_data = True; s.render.threads_mode = 'AUTO'; return s
def camera(pos, tgt, vfov):
    s = bpy.context.scene; cd = bpy.data.cameras.new('cam'); o = bpy.data.objects.new('cam', cd); s.collection.objects.link(o); p, t = Vector(B2(np.array(pos, float))), Vector(B2(np.array(tgt, float))); o.matrix_world = Matrix.Translation(p) @ (t - p).to_track_quat('-Z', 'Y').to_matrix().to_4x4(); cd.sensor_fit = 'VERTICAL'; cd.sensor_height = 24; cd.lens = 12 / math.tan(math.radians(vfov) / 2); cd.clip_start = .05; cd.clip_end = 400; s.camera = o; return o
CAMS = {'overview': ((-4.0, 5.6, 19.0), (-16.6, 1.7, 5.4), 40), 'work': ((-11.2, 2.75, 7.6), (-14.9, 2.35, 2.9), 36), 'crib': ((-23.4, 1.75, 10.4), (-27.4, 1.25, 7.7), 42), 'kiosk': ((-20.4, 1.75, 11.6), (-22.6, 1.35, 9.2), 40), 'bench': ((-19.6, 1.75, 8.9), (-17.5, .95, 6.6), 40), 'drill': ((-12.6, 3.0, 3.9), (-14.7, 2.85, 2.75), 36), 'nose': ((-33.5, 2.2, 9.5), (-19, 3.6, 0), 44), 'qa': ((-9.4, 1.7, 12.6), (-6.3, 1.3, 10.2), 42), 'floor': ((-30, 1.6, 13.4), (-10, 2.6, 6), 46)}
OPT = {}
if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]; D, out, W, H, spp = a[0], a[1], int(a[2]), int(a[3]), int(a[4]); OPT.update(k.split('=') for k in a[6:]); load(D); s = setup(W, H, spp, float(OPT.get('noise', .04)))
    for i, c in enumerate(a[5].split('/')):
        if ':' in c: p, t, f = c.split(':'); cam = tuple(map(float, p.split(','))), tuple(map(float, t.split(','))), float(f); nm = OPT.get('name', 'view') + str(i)
        else: cam = CAMS[c]; nm = c
        camera(*cam); s.render.image_settings.file_format = 'JPEG'; s.render.image_settings.quality = 93; s.render.filepath = f'{out}{nm}.jpg'; bpy.ops.render.render(write_still=True)
