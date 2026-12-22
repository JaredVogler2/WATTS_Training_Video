"""Offline OpenGL proof renderer for the WATTS frame stream."""
from pathlib import Path
import argparse, subprocess, time, json, shutil
import numpy as np
import moderngl as gl
from frames import stream

vertex="""#version 330
uniform mat4 vp,world,bones[96],sun;
in vec3 pos,normal,tint;
in vec2 uv;
#ifdef SKIN
in vec4 indices,weights;
#endif
out vec3 P,N,C;
out vec4 S;
out vec2 U;
void main(){
 mat4 m=world;
 #ifdef SKIN
 ivec4 i=ivec4(indices);
 m=m*(bones[i.x]*weights.x+bones[i.y]*weights.y+bones[i.z]*weights.z+bones[i.w]*weights.w);
 #endif
 vec4 p=m*vec4(pos,1);
 gl_Position=vp*p;
 P=p.xyz; N=normalize(transpose(inverse(mat3(m)))*normal); C=tint; U=uv;
 S=sun*p;
}
"""
fragment="""#version 330
uniform vec4 albedo;
uniform vec3 eye,params;
uniform sampler2D tex;
uniform sampler2DShadow shadow;
in vec3 P,N,C;
in vec2 U;
in vec4 S;
out vec4 frag;
void main(){
 vec4 t=texture(tex,U);
 if(t.a<0.02) discard;
 vec3 a=pow(t.rgb,vec3(2.2))*albedo.rgb*C;
 vec3 n=normalize(N),l=normalize(vec3(-0.62,1,1.05)),v=normalize(eye-P);
 if(dot(n,v)<0.0)n=-n;
 float ndl=max(0.,dot(n,l));
 vec3 q=0.5*S.xyz+0.5;
 float vis=max(abs(S.x),abs(S.y))>0.996?1.:texture(shadow,q-vec3(0,0,0.0002+0.0006*(1.-ndl)));
 vec2 roof=abs(mod(P.xz-P.y*vec2(-.62,1.05)+vec2(8,4.5),vec2(10,9))-vec2(5,4.5));
 float window=(1.-smoothstep(3.6,4.1,roof.x))*(1.-smoothstep(1.6,2.2,roof.y));
 float sunlit=vis*(.52+1.18*window);
 float sheen=pow(max(dot(normalize(l+v),n),0.),mix(128.,7.,params.y));
 vec3 light=vec3(.34,.40,.48)+n.y*.13+vec3(1,.93,.81)*ndl*sunlit;
 vec3 spec=mix(vec3(.028),a,params.x)*sheen*sunlit;
 vec3 color=mix(a*light+spec,a,params.z);
 color=mix(color,vec3(.5,.59,.68),smoothstep(8.,85.,length(P-eye))*.68);
 color=color*(1.4+color*.23)/(1.+color*1.12);
 frag=vec4(pow(color,vec3(1./2.08)),albedo.a*t.a);
}
"""
def matrix(b):
    return np.frombuffer(b,dtype='f').reshape(4,4).T
def packed(m):
    return np.ascontiguousarray(m.T,dtype='f').tobytes()
def unit(v):return v/np.linalg.norm(v)

def render(src,dest,width):
    tm=time.monotonic()
    meta=json.loads(src.with_suffix('.json').read_text())
    fps=meta['fps']
    height=width*9//16
    ctx=gl.create_standalone_context(backend='egl')
    fb=ctx.simple_framebuffer((width,height))
    depth=ctx.depth_texture((1024,1024))
    depth.repeat_x=depth.repeat_y=False
    light=ctx.framebuffer(depth_attachment=depth)
    progs={}
    for skin in (False,True):
        vs=vertex.replace('#version 330','#version 330\n#define SKIN') if skin else vertex
        p=ctx.program(vertex_shader=vs,fragment_shader=fragment)
        p['shadow'].value=1
        progs[skin]=(p,ctx.program(vertex_shader=vs,fragment_shader='#version 330\nvoid main(){}'))
    textures={0:ctx.texture((1,1),4,bytes([255]*4))}
    meshes={}
    count=0
    l=unit(np.array([-.62,1.,1.05]))
    x=unit(np.cross([0.,1.,0.],l))
    rot=np.array([x,np.cross(l,x),-l])
    ctx.enable(gl.DEPTH_TEST)
    ctx.depth_func='<='
    ctx.blend_func=gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA
    cmd=['ffmpeg','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{width}x{height}','-r',str(fps),'-i','-','-vf','vflip','-c:v','libx264','-threads','2','-preset','veryfast','-crf','19','-g',str(fps),'-pix_fmt','yuv420p','-movflags','+faststart',str(dest)]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as enc:
        for k,d in stream(src):
            if k==1:
                i,w,h,rgba=d
                if i in textures:textures[i].write(rgba)
                else:textures[i]=ctx.texture((w,h),4,rgba)
                textures[i].build_mipmaps()
            elif k==2:
                i,n,stride,ni,tex,blend,metal,rough,basic,cast,v,idx=d
                buf=ctx.buffer(v)
                ib=ctx.buffer(idx) if ni else None
                skin=stride==19
                p,s=progs[skin]
                extra=['indices','weights'] if skin else []
                suffix=' 4f 4f' if skin else ''
                a=ctx.vertex_array(p,[(buf,'3f 3f 2f 3f'+suffix,'pos','normal','uv','tint',*extra)],ib)
                b=ctx.vertex_array(s,[(buf,'3f 32x'+suffix,'pos',*extra)],ib)
                meshes[i]=(p,s,a,b,tex,blend,(metal,rough,basic),cast)
            elif k==3:
                camera,proj=map(matrix,d)
                vp=packed(proj@np.linalg.inv(camera))
                eye=camera[:3,3]
                center=eye-3*camera[:3,2]
                sun=np.eye(4)
                sun[:3,:3]=rot/np.array([[8.],[8.],[45.]])
                sun[:3,3]=-sun[:3,:3]@center
                sun=packed(sun)
                for p,s in progs.values():
                    p['vp'].write(vp)
                    p['eye'].value=tuple(eye)
                    p['sun'].write(sun)
                    s['vp'].write(sun)
                light.use()
                light.clear()
                draws=[[],[]]
            elif k==4:
                i,m,c,bones=d
                p,s,a,b,tex,blend,params,cast=meshes[i]
                if bones:bones=bones.ljust(96*64,b'\x00')
                if cast:
                    s['world'].write(m)
                    if bones:s['bones'].write(bones)
                    b.render()
                draws[blend].append((p,m,bones,c,params,tex,a))
            elif k==5:
                fb.use()
                fb.clear(.58,.65,.71)
                depth.use(1)
                for blend,group in enumerate(draws):
                    if blend:ctx.enable(gl.BLEND)
                    for p,m,bones,c,params,tex,a in group:
                        p['world'].write(m)
                        if bones:p['bones'].write(bones)
                        p['albedo'].value=c
                        p['params'].value=params
                        textures[tex].use(0)
                        a.render()
                ctx.disable(gl.BLEND)
                enc.stdin.write(fb.read(components=3))
                count+=1
                if count%300==0: print(dest,count,round(time.monotonic()-tm,1),flush=True)
    if enc.returncode or count!=len(meta['tags']):raise RuntimeError('incomplete film')
    if src.with_suffix('.json')!=dest.with_suffix('.json'): shutil.copyfile(src.with_suffix('.json'),dest.with_suffix('.json'))
    print(count,time.monotonic()-tm)
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('source',type=Path)
    p.add_argument('dest',type=Path)
    p.add_argument('--width',type=int,default=1280)
    a=p.parse_args()
    render(a.source,a.dest,a.width)
