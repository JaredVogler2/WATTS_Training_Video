"""blender -b -t 4 -P scripts/film/cycles.py -- shot.bin /path/to/frames [samples] [width] [start] [end]"""
from pathlib import Path
import sys
import bpy
import numpy as np
from mathutils import Matrix, Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from frames import stream

args=sys.argv[sys.argv.index('--')+1:]
src=Path(args[0])
dest=Path(args[1]).resolve()
dest.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=int(args[2]) if len(args)>2 else 32
scene.cycles.max_bounces=2
scene.cycles.sample_clamp_indirect=2.0
scene.cycles.use_denoising=False
scene.render.use_persistent_data=True
scene.render.resolution_x=int(args[3]) if len(args)>3 else 1920
scene.render.resolution_y=scene.render.resolution_x*9//16
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.view_settings.exposure=-0.2
scene.world=bpy.data.worlds.new('Workshop')
scene.world.use_nodes=True
world=scene.world.node_tree
hdr=world.nodes.new('ShaderNodeTexEnvironment')
hdr.image=bpy.data.images.load(str(Path('static/assets/hangar/workshop-light.hdr').resolve()))
world.links.new(hdr.outputs[0],world.nodes['Background'].inputs[0])
def add(data):
    obj=bpy.data.objects.new(data.name,data)
    scene.collection.objects.link(obj)
    return obj
cam=add(bpy.data.cameras.new('Director'))
scene.camera=cam
def area(pos,aim,w,h,power,color):
    light=bpy.data.lights.new('Skylight','AREA')
    light.shape='RECTANGLE'
    light.size=w
    light.size_y=h
    light.energy=power
    light.color=color
    obj=add(light)
    obj.location=pos
    obj.rotation_euler=(Vector(aim)-Vector(pos)).to_track_quat('-Z','Y').to_euler()
area((-16,6.3,5),(-15,2.8,3),4,1.5,470,(1,.94,.85))
area((-12.2,4,4.5),(-15,2.8,3),2.5,2,160,(.76,.86,1))
area((-22,6,9),(-22,1,8),11,5,1400,(1,.96,.9))
def matrix(raw):
    return np.frombuffer(raw,'<f').reshape(4,4).T
def material(i,color,tex,metal,rough):
    m=bpy.data.materials.new(str(i))
    m.use_nodes=True
    tree=m.node_tree
    bs=tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=max(.12,rough)
    bs.inputs['Metallic'].default_value=metal
    bs.inputs['Base Color'].default_value=color
    if metal == 1 and rough == 1 and tex:
        bs.inputs['Roughness'].default_value=.34
        bs.inputs['Metallic'].default_value=.48
    if tex:
        node=tree.nodes.new('ShaderNodeTexImage')
        node.image=images[tex]
        tree.links.new(node.outputs[0],bs.inputs['Base Color'])
        if color[3]>.98: tree.links.new(node.outputs[1],bs.inputs['Alpha'])
    bs.inputs['Alpha'].default_value=color[3]
    return m
def make(i,raw,color):
    v,idx,tex,metal,rough=geo[i]
    mesh=bpy.data.meshes.new('Shop %d'%i)
    mesh.from_pydata(v[:,:3].tolist(),[],idx.reshape(-1,3).tolist())
    if tex:
        mesh.uv_layers.new().data.foreach_set('uv',np.ascontiguousarray(v[idx,6:8]).ravel())
    mesh.polygons.foreach_set('use_smooth',np.ones(len(mesh.polygons),dtype=bool))
    mesh.materials.append(material(i,color,tex,metal,rough))
    return add(mesh)
# Only the drill insert has a tether. Follow its heel fitting and let the
# hose hang below the platform, outside this camera's field of view.
hose=None
def air_line(transform):
    global hose
    if hose is None:
        curve=bpy.data.curves.new('Air line','CURVE')
        curve.dimensions='3D'
        curve.bevel_depth=.007
        curve.bevel_resolution=3
        curve.materials.append(material('rubber',(.006,.023,.04,1),0,0,.57))
        hose=add(curve)
        curve.splines.new('BEZIER').bezier_points.add(3)
    end=transform@Vector((0,-.149,-.049))
    below=transform@Vector((0,-.215,-.049))
    for pt,co in zip(hose.data.splines[0].bezier_points,[end,below,below+Vector((.08,-.32,.13)),Vector((-14.9,1.35,3.6))]):
        pt.co=co
        pt.handle_left_type=pt.handle_right_type='AUTO'
images={}
geo={}
objects={}
f=0
start=int(args[4]) if len(args)>4 else 0
end=int(args[5]) if len(args)>5 else float('inf')
for k,d in stream(src):
    if k==1:
        i,w,h,rgba=d
        if i not in images: images[i]=bpy.data.images.new(str(i),w,h,alpha=True)
        im=images[i]
        im.pixels.foreach_set(np.frombuffer(rgba,dtype=np.uint8).astype('f')/255.)
        im.update()
    elif k==2:
        i,n,stride,count,tex,blend,metal,rough,basic,cast,v,idx=d
        geo[i]=(np.frombuffer(v,'<f').reshape(n,stride),np.frombuffer(idx,'<I') if count else np.arange(n),tex,metal,rough)
    elif k==3:
        camera,proj=map(matrix,d)
        cam.matrix_world=Matrix(camera.tolist())
        cam.data.lens=cam.data.sensor_width*proj[0,0]/2
        counts={}
        for o in objects.values():o.hide_render=True
    elif k==4 and f>=start:
        i,m,c,bones=d
        counts[i]=counts.get(i,0)+1
        key=(i,counts[i])
        if key not in objects:objects[key]=make(i,m,c)
        obj=objects[key]
        obj.hide_render=False
        obj.matrix_world=Matrix(matrix(m).tolist())
        if src.stem=='detail' and len(geo[i][0])==7009:
            air_line(obj.matrix_world)
        if bones:
            v=geo[i][0]
            transforms=np.frombuffer(bones,'<f').reshape(-1,4,4)
            skin=np.einsum('ni,nijk->njk',v[:,15:],transforms[v[:,11:15].astype(int)])
            coords=np.einsum('ni,nij->nj',v[:,:3],skin[:,:3,:3])+skin[:,3,:3]
            obj.data.vertices.foreach_set('co',np.ascontiguousarray(coords).ravel())
            obj.data.update()
    elif k==5:
        if f>=start:
            scene.render.filepath=str(dest/('%05d.png'%f))
            bpy.ops.render.render(write_still=True)
        f+=1
        if f>=end: break
