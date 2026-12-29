import sys,json,numpy as np
from pathlib import Path
d,lv,who=sys.argv[1:4]; H=json.load(open(f'{d}/{lv}.json')); nb=H['bones']; Z=np.load(f'{Path(d).resolve().parent}/people/{who}.npz'); B=[str(b) for b in Z['bones']]
M=np.fromfile(f'{d}/{lv}_{who}.f32','f4').reshape(-1,nb,3,4)
sel=[B.index(b) for b in ('head','spine03','lowerarm01.L','lowerarm01.R','wrist.L','wrist.R','finger3-3.L','finger3-3.R','lowerleg01.L','lowerleg01.R','foot.L','foot.R','clavicle.L','clavicle.R')]
P=np.stack([np.einsum('fij,j->fi',M[:,i],np.r_[Z['tails'][i],1]) for i in sel],1); a=np.linalg.norm(P[2:]-2*P[1:-1]+P[:-2],axis=2); v=np.linalg.norm(P[1:]-P[:-1],axis=2)
R=M[:,sel,:,:3]; dR=np.einsum('fbij,fbij->fb',R[1:],R[:-1]); ang=np.arccos(np.clip((dR-1)/2,-1,1))*57.3
print(lv,who,'frames',len(M),'max step m',v.max().round(3),'max accel',a.max().round(3))
for nm,q,o in (('accel',a,1),('turn',ang,1)):
    f=np.argsort(-q.max(1)); used=[]
    for i in f:
        if all(abs(i-j)>12 for j in used): used.append(i)
        if len(used)>=7: break
    print(' ',nm,', '.join(f"t={H['t0']+(i+o)/H['fps']:.2f} {B[sel[q[i].argmax()]]} {q[i].max():.3f}" for i in used))
