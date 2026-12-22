"""Assemble the five-second Cycles insert and its label track into Level 1."""
import argparse, json, subprocess
from pathlib import Path

def master(movie, frames, detail, dest):
    data=json.loads(movie.with_suffix('.json').read_text())
    cut=json.loads(detail.read_text())
    fps=data['fps']
    if fps!=cut['fps'] or data['actors']!=cut['actors'] or len(cut['tags'])!=5*fps:
        raise ValueError('Mismatched shot')
    first=round(91.3*fps)
    last=first+len(cut['tags'])
    if len(list(frames.glob('*.png')))!=last-first: raise ValueError('Incomplete insert')
    data['tags'][first:last]=cut['tags']
    # Cut on the closest whole frame. Keep the total frame count unchanged.
    filters=(f'[0:v]split=2[a][b];[a]trim=end_frame={first},setpts=PTS-STARTPTS[start];'
             f'[b]trim=start_frame={last},setpts=PTS-STARTPTS[end];'
             '[1:v]scale=960:540:flags=lanczos[shot];'
             '[shot]setsar=1,format=yuv420p[detail];[start][detail][end]concat=n=3:v=1:a=0[out]')
    subprocess.run(['ffmpeg','-v','error','-y','-threads','2','-i',movie,'-framerate',str(fps),'-i',frames/'%05d.png',
                    '-filter_complex_threads','1','-filter_complex',filters,'-map','[out]','-r',str(fps),
                    '-c:v','libx264','-preset','veryfast','-threads','2','-crf','19','-g',str(fps),'-pix_fmt','yuv420p',
                    '-movflags','+faststart',dest],check=True)
    count=subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=nb_frames',
                                   '-of','default=nw=1:nk=1',dest])
    if int(count)!=len(data['tags']):raise ValueError('Unexpected frame count')
    dest.with_suffix('.json').write_text(json.dumps(data,separators=(',',':')))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('movie','frames','detail','dest'):p.add_argument(name,type=Path)
    master(**vars(p.parse_args()))
