# The final look: AgX as measured from Blender, then a gentle print curve so white paint reads white and blacks have weight.
import numpy as np, sys, shutil
from pathlib import Path
W = Path(sys.argv[1]) / 'film'
src = W / 'agx_raw.f32'
if not src.exists(): shutil.copyfile(W / 'agx.f32', src)
a=np.fromfile(src,'f4').reshape(48,48,48,3); g=np.exp2(np.linspace(-10,7,48)); 
# shift by the exposure so that both renderers keep calling it "ev 0.6"
ev=1.0-.6; idx=np.clip(np.arange(48)+ev/17*47,0,47); i0=np.floor(idx).astype(int); i1=np.minimum(i0+1,47); f=idx-i0
for ax in range(3):
    sh=[1]*4; sh[ax]=48; F=f.reshape(sh); a=np.take(a,i0,ax)*(1-F)+np.take(a,i1,ax)*F
x=np.clip(a,1e-4,1); p,c,h,s=.45,1.33,1.8,1.02; y=np.where(x<p,p*(x/p)**c,1-(1-p)*((1-x)/(1-p))**h)   # h: how soon bright paint turns white
l=(y*np.array([.2126,.7152,.0722])).sum(-1,keepdims=True); np.clip(l+(y-l)*s,0,1).astype('f4').tofile(W / 'agx.f32.part')
(W / 'agx.f32.part').replace(W / 'agx.f32')
