"""Dump a built person as plain arrays (Y up, facing +Z, meters) for the garment, sim and web steps.

    blender -b -P extract.py -- /opt/work/people/red_body.blend /opt/work/people/red.npz

The 163-bone MakeHuman rig is reduced to the bones the web rig drives; dropped bones hand their
weights to the nearest kept parent.
"""
import bpy, sys, numpy as np
src, dst = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.open_mainfile(filepath=src)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.data.objects if o.type == 'MESH' and '.' not in o.name)
rename = {'oculi01': 'lidU', 'orbicularis03': 'lidU', 'orbicularis04': 'lidD'}
keep = ['root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'neck01', 'neck02', 'neck03', 'head', 'jaw']
for s in 'LR':
    keep += [f'{b}.{s}' for b in ('eye', 'orbicularis03', 'orbicularis04', 'clavicle', 'shoulder01', 'upperarm01', 'upperarm02',
             'lowerarm01', 'lowerarm02', 'wrist', 'upperleg01', 'upperleg02', 'lowerleg01', 'lowerleg02', 'foot', 'toe1-1')]
    keep += [f'finger{i}-{j}.{s}' for i in range(1, 6) for j in range(1, 4)]
index = {b: i for i, b in enumerate(keep)}
def owner(name):
    if name.startswith('toe'): return index['toe1-1.' + name[-1]]
    b = rig.data.bones.get(name)
    while b:
        if b.name in index: return index[b.name]
        b = b.parent
    return 0
M = np.array(rig.matrix_world)
def yup(p):
    p = np.asarray(p, float); return np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
heads = yup([(rig.matrix_world @ rig.data.bones[b].head_local)[:] for b in keep])
tails = yup([(rig.matrix_world @ rig.data.bones[b].tail_local)[:] for b in keep])
out = dict(bones=np.array(keep), heads=heads, tails=tails)

def dump(obj, tag, subdiv):
    for m in list(obj.modifiers):
        if m.type == 'ARMATURE' or (m.type == 'SUBSURF'): obj.modifiers.remove(m)
    if obj.data.shape_keys: 
        bpy.context.view_layer.objects.active = obj
        obj.shape_key_add(name='mix', from_mix=True)
        co = np.empty(len(obj.data.vertices) * 3); obj.data.shape_keys.key_blocks['mix'].data.foreach_get('co', co)
        obj.shape_key_clear(); obj.data.vertices.foreach_set('co', co); obj.data.update()
    if subdiv:
        m = obj.modifiers.new('ss', 'SUBSURF'); m.levels = m.render_levels = subdiv
    dg = bpy.context.evaluated_depsgraph_get()
    e = obj.evaluated_get(dg); me = e.to_mesh()
    n = len(me.vertices)
    v = np.empty(n * 3, 'f8'); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
    W = np.array(obj.matrix_world); v = v @ W[:3, :3].T + W[:3, 3]
    nr = np.empty(n * 3, 'f8'); me.vertices.foreach_get('normal', nr); nr = nr.reshape(-1, 3)
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    tri = np.empty(nt * 3, 'i4'); me.loop_triangles.foreach_get('vertices', tri)
    lt = np.empty(nt * 3, 'i4'); me.loop_triangles.foreach_get('loops', lt)
    mi = np.empty(nt, 'i4'); me.loop_triangles.foreach_get('material_index', mi)
    uv = np.empty(len(me.loops) * 2, 'f4'); me.uv_layers.active.data.foreach_get('uv', uv)
    w = np.zeros((n, len(keep)), 'f4')
    gmap = {g.index: owner(g.name) for g in obj.vertex_groups if g.name in rig.data.bones}
    for i, vt in enumerate(me.vertices):
        for g in vt.groups:
            k = gmap.get(g.group)
            if k is not None: w[i, k] += g.weight
    s = w.sum(1, keepdims=True); w = np.where(s > 0, w / np.maximum(s, 1e-8), np.eye(len(keep), dtype='f4')[index['head']])
    out[tag + '_v'] = yup(v).astype('f4'); out[tag + '_n'] = yup(nr).astype('f4')
    out[tag + '_t'] = tri.reshape(-1, 3); out[tag + '_uv'] = uv.reshape(-1, 2)[lt].reshape(-1, 3, 2)
    out[tag + '_w'] = w; out[tag + '_m'] = mi
    out[tag + '_mats'] = np.array([m.name if m else '' for m in obj.data.materials])
    print('DUMP', tag, n, nt)
dump(body, 'body', 0); dump(body, 'skin', 1)
for o in list(bpy.data.objects):
    if o.type != 'MESH' or o is body: continue
    tag = 'eyes' if 'high-poly' in o.name else 'brows' if 'eyebrow' in o.name else 'lashes' if 'eyelash' in o.name else 'hair'
    dump(o, tag, 1 if tag == 'eyes' else 0)
np.savez_compressed(dst, **out)
