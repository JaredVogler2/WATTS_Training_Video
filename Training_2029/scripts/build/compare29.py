"""Extract matched composite review strips and measure interframe changes in the pilot."""
from pathlib import Path
import subprocess

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT/'docs/2029'
OUT.mkdir(exist_ok=True)
for level, time in [(1, 101), (2, 91), (3, 107)]:
    def film(edition):
        return ROOT.parent/f'Training_{edition}/static/film/level-{level}.mp4'
    inputs = [arg for year in (2028,2029) for arg in ('-ss',str(time),'-i',film(year))]
    subprocess.run(['ffmpeg','-v','error','-y', *inputs, '-filter_complex',
                    '[0:v]scale=720:405[b];[1:v]scale=720:405[a];[b][a]hstack',
                    '-frames:v','1','-q:v','2',OUT/f'pair-{level}.jpg'],check=True)
    if level == 1:
        for year in (2028,2029):
            data = subprocess.check_output(['ffmpeg','-v','error','-ss','98','-i',film(year),
                         '-frames:v','228','-vf','scale=320:180','-pix_fmt','gray','-f','rawvideo','-'])
            frames = np.frombuffer(data, np.uint8).reshape(228,180,320)
            change = np.abs(np.diff(frames.astype('i2'),axis=0)).mean(axis=(1,2))
            print(year, 'Adjacent absolute luma difference, mean and peak',
                  round(change.mean(),3), round(change.max(),3), 'peak frame',2353+int(change.argmax()))
