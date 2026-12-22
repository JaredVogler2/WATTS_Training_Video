# sim_view.py who level simdir out.jpg t1,t2,... [ang] — clay render with simulated garments
import sys,json,numpy as np
sys.path.insert(0,'/home/user/WATTS_Training_Video/watts_training_5.6/scripts/build')
from raster import clay; from PIL import Image,ImageDraw
who,level,sd,out,ts=sys.argv[1:6]; ang=float(sys.argv[6]) if len(sys.argv)>6 else 0.7; zoom=float(sys.argv[7]) if len(sys.argv)>7 else 1; ty=float(sys.argv[8]) if len(sys.argv)>8 else 0; cols=int(sys.argv[9]) if len(sys.argv)>9 else 4
Z=np.load(f'/opt/work/people/{who}.npz'); H=json.load(open(f'{sd}/{level}.json')); nb=H['bones']
Mm=np.memmap(f'{sd}/{level}_{who}.f32','f4','r').reshape(-1,nb,3,4)
col={'shirt':(.6,.12,.1),'trousers':(.12,.16,.3)}; G={g:np.load(f'/opt/work/cloth/{who}_{g}.npz') for g in col}
off={g:np.memmap(f'{sd}/{level}_{who}_{g}.f32','f4','r').reshape(-1,len(G[g]['v']),3) for g in col}
I=[]
def skin(v,w,M):
    A=np.einsum('nb,bij->nij',w,M); return np.einsum('nij,nj->ni',A[:,:,:3],v)+A[:,:,3]
for t in map(float,ts.split(',')):
    f=int(round((t-H['t0'])*H['fps'])); M=np.array(Mm[f])
    ms=[(skin(Z['skin_v'].astype('f8'),Z['skin_w'],M),Z['skin_t'],(.75,.55,.45))]
    for g in col: ms.append((skin(G[g]['v'].astype('f8')+off[g][f],G[g]['w'],M),G[g]['t'],col[g]))
    root=M[0]@np.r_[Z['heads'][0],1]; yaw=np.arctan2(M[0][0,2],M[0][2,2]); a=yaw+ang; tg=root+np.array([0,-.05+ty,0])
    im=Image.fromarray(clay(ms,tg+np.array([np.sin(a)*4.6,.5,np.cos(a)*4.6]),tg,fov=25/zoom,W=420,H=640)); ImageDraw.Draw(im).text((5,5),f't={t}',fill='black'); I.append(np.array(im))
r=[np.concatenate(I[k:k+cols]+[np.full_like(I[0],255)]*(cols-len(I[k:k+cols])),1) for k in range(0,len(I),cols)]
Image.fromarray(np.concatenate(r)).save(out,quality=90)
