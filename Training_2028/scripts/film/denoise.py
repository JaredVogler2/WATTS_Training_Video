"""Denoise the Cycles PNGs using the standalone Intel Open Image Denoise CLI."""
import argparse
from pathlib import Path
import tempfile
import subprocess
import numpy as np
from PIL import Image

def denoise(path,out,cli):
    with tempfile.TemporaryDirectory() as tmp:
        raw=Path(tmp)/"color.pfm"
        clean=Path(tmp)/"clean.pfm"
        with Image.open(path) as im:
            a=np.asarray(im.convert("RGB"),dtype='<f')/255
            w,h=im.size
        with raw.open('wb') as f:
            f.write(f'PF\n{w} {h}\n-1.0\n'.encode())
            a[::-1].tofile(f)
        subprocess.run([cli,'--threads','2','--ldr',raw,'--srgb','-o',clean],check=True,stdout=subprocess.DEVNULL)
        with clean.open('rb') as f:
            for _ in range(3): f.readline()
            b=np.fromfile(f,dtype='<f').reshape(h,w,3)[::-1]
        Image.fromarray(np.clip(b*255+.5,0,255).astype('uint8')).save(out)
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('source',type=Path)
    p.add_argument('dest',type=Path)
    p.add_argument('--cli',default='oidnDenoise')
    args=p.parse_args()
    args.dest.mkdir(exist_ok=True,parents=True)
    for frame in sorted(args.source.glob('*.png')):
        if not (args.dest/frame.name).exists(): denoise(frame,args.dest/frame.name,args.cli)
