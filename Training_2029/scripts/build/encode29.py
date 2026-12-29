"""Encode a complete capture directory to a separate candidate with matching tags."""
import argparse
import json
import shutil
import subprocess
from pathlib import Path

from master import frames

def encode(folder, output):
    level = folder.parent.name
    source = folder.parents[2] / 'film' / (level + '.json')
    track = json.loads(source.read_text())
    fps = track['fps']
    count = len(track['tags'])
    for j in range(count):
        frame = folder / f'{j:05d}.jpg'
        if not frame.exists() or frame.stat().st_size < 1024:
            raise ValueError(f'Render missing frame {frame} before encoding')
    output.mkdir(parents=True, exist_ok=True)
    candidate = output / f'{level}.pending.mp4'
    rate = int(93e6 * 8 * fps / count)
    command = ['ffmpeg', '-v', 'error', '-xerror', '-y', '-framerate', str(fps),
               '-start_number', '0', '-i', folder/'%05d.jpg', '-frames:v', str(count),
               '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-pix_fmt', 'yuv420p',
               '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow',
               '-g', str(fps*2), '-b:v', str(rate), '-maxrate', str(3*rate),
               '-bufsize', str(6*rate), '-colorspace', 'bt709', '-color_trc', 'bt709',
               '-color_primaries', 'bt709']
    for pass_id in (1, 2):
        dest = ['-f', 'null', '-'] if pass_id == 1 else ['-movflags', '+faststart', candidate]
        subprocess.run(command + ['-pass', str(pass_id), '-passlogfile', folder/'rate', *dest], check=True)
    if frames(candidate) != count or candidate.stat().st_size >= 100*1024**2:
        raise ValueError('Bad candidate frame count or oversize file')
    candidate.replace(output / f'{level}.mp4')
    shutil.copyfile(source, output / source.name)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    encode(args.folder.resolve(), args.output.resolve())
