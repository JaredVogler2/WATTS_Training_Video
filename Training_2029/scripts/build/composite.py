"""2029 composites using the 2028 beauty pass. Run from Training_2029."""
import json, argparse, struct, shutil
from take29 import ROOT, BUILD, LEVELS, digest, shots, subprocess, Path, np
from master import frames

SOURCE = ROOT.parent/'Training_2028/static/film'

def hardware():
    # Pairs on the frame stations used by tex.py, outside the working strip.
    x, a = np.meshgrid(np.arange(-23.5,-10,.61), np.arange(-.82,.12,.076/2.9))
    x, a = np.concatenate([np.stack([x+dx,a+da],-1).reshape(-1,2)
                           for dx,da in [(-.014,0),(.014,-.013)]]).T
    point = np.stack([x,3.9+2.9*np.sin(a),2.9*np.cos(a)],1)
    keep = (abs(x+14.6) < 1.45) & (abs(point[:,1]-2.94) < .78)
    tangent = np.stack([x*0,np.cos(a),-np.sin(a)],1)
    return np.stack([point,point+[.0052,0,0],point+.0052*tangent])[:,keep]

def tracks(level):
    track = json.loads((SOURCE/f'{level}.json').read_text())
    faces = np.array(track['tags'])[:, :2] * [1.6,.9]
    assert track['actors'][0]=='red'
    targets = np.asarray(json.loads(subprocess.check_output(['node',BUILD/'targets.mjs',level])))
    assert len(faces)==len(targets)
    rows = [None]*len(faces)
    for i,shot in enumerate(shots.SHOTS[level]):
        a,b,name = shot[:3]
        first,end = round(a*24), min(len(rows),round(b*24))
        assert track['cuts'][i]==[first,name]
        if name in ('side','sidel','face','faceb','over'):
            rows[first:end] = shots.row(None,shot,i,first,end)
    return (faces,shots.gaussian_filter1d(targets,5,axis=0)),rows

def lighting(scene, rows, path, first, end):
    points = hardware()
    faces,targets = scene
    with path.open('wb') as out:
        for j in range(first,end):
            if rows[j] is None:
                out.write(struct.pack('<6fi', *faces[j]+[0,95], 160, -4000,-4000,0,0))
                continue
            _,cam,o,g,fov = rows[j]
            z = shots.unit(g-o)
            x = shots.unit(np.cross(z,[0.,1.,0.]))
            y = np.cross(z,x)
            lens = 450 / np.tan(np.radians(fov)/2)
            matrix = np.stack([lens*x,-lens*y,z],1)
            def project(p):
                q = (p-o) @ matrix
                return q[...,:2]/np.maximum(q[...,2:],.05)+[800,450]
            target = np.array([-14.6,2.92,2.73])
            scale = .16*lens/np.linalg.norm(target-o)
            if cam:
                weight = np.clip((1.1-np.linalg.norm(targets[j]-target))/.45,0,1)
                target += weight*(targets[j]-target)
                task = project(target)
                p,u,v = project(points)
                keep = (abs(p[:,0]-800)<820) & (abs(p[:,1]-450)<470)
                visible = np.hstack([p,u-p,v-p])[keep]
            out.write(struct.pack('<6fi', *faces[j]+[0,scale+14], scale,
                                  *task, 0, len(visible)))
            out.write(visible.astype('<f4').tobytes())

def build(work, level, preview=False):
    scene, rows = tracks(level)
    src = SOURCE/f'{level}.mp4'
    key = digest([src, BUILD/'finish.cpp', Path(__file__), BUILD/'shots.py',
                  src.with_suffix('.json'), BUILD/'targets.mjs', *ROOT.glob('static/js/core/*.js'), *ROOT.glob('static/js/scenarios/**/*.js')])
    cache = work/key
    cache.mkdir(parents=True,exist_ok=True)
    exe = cache/'finish'
    subprocess.run(['g++','-O3','-march=native','-std=c++17',BUILD/'finish.cpp','-o',exe],check=True)
    n = len(rows)
    blocks = [(2352,2580)] if preview else [(i,min(i+1152,n)) for i in range(0,n,1152)]
    parts = []
    for a,b in blocks:
        part = cache/f'{a}-{b}.mp4'
        parts.append(part)
        if part.exists() and frames(part)==b-a:
            continue
        data = cache/'lighting.bin'
        lighting(scene,rows,data,a,b)
        tmp = cache/'working.mp4'
        ff = ['ffmpeg','-v','error','-y','-threads','2']
        rate = int(93e6*8*24/n)
        decode = ff+['-ss',str(a/24),'-i',src,'-frames:v',str(b-a),'-pix_fmt','yuv420p','-f','rawvideo','-']
        encode = ff+['-f','rawvideo','-s','1600x900','-pix_fmt','yuv420p','-r','24','-i','-',
                     '-c:v','libx264','-threads','3','-preset','superfast','-b:v',str(rate),
                     '-maxrate',str(2*rate),'-bufsize',str(3*rate),'-g','48','-profile:v','high',
                     '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',tmp]
        with subprocess.Popen(decode,stdout=subprocess.PIPE) as dec, subprocess.Popen(
                [exe,data],stdin=dec.stdout,stdout=subprocess.PIPE) as fx:
            dec.stdout.close()
            enc = subprocess.Popen(encode,stdin=fx.stdout)
            fx.stdout.close()
            if enc.wait() or fx.wait() or dec.wait() or frames(tmp)!=b-a:
                raise RuntimeError(f'Failed block {a}..{b}')
        tmp.replace(part)
        print(level,b,n,flush=True)
    if preview:
        return print(parts[0])
    listing = cache/'parts.txt'
    listing.write_text(''.join(f"file '{p.name}'\n" for p in parts))
    final = cache/'master.mp4'
    subprocess.run(['ffmpeg','-v','error','-y','-f','concat','-i',listing,'-c','copy',
                    '-movflags','+faststart',final],check=True)
    assert frames(final)==n and final.stat().st_size < 100*1024**2
    dest = ROOT/'static/film'/src.name
    shutil.copyfile(final,dest.with_suffix('.part'))
    dest.with_suffix('.part').replace(dest)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('work',type=Path)
    p.add_argument('levels',nargs='*')
    p.add_argument('--pilot',action='store_true')
    args=p.parse_args()
    for name in (['level-1'] if args.pilot else args.levels or LEVELS):
        build(args.work.resolve(), name, args.pilot)
