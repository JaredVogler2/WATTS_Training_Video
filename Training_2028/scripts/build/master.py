"""Render the films shot by shot, then encode them.

    python master.py /opt/work render [level-1 …] [only=3,4 w=1600 h=900 spp=6 …]  → master/<level>/<shot>.mkv
    python master.py /opt/work render level-1 by=16:15                            → the best quality that is done by 16:15 (UTC)
    python master.py /opt/work encode <outDir> [level-1 …] [mb=90]                → <outDir>/<level>.mp4 and .json

A shot that is already on disk is left alone, so the job can be stopped and started again.
The shading cache starts afresh on a cut, never inside a shot, so a restart leaves no seam.
"""
import json, os, shutil, subprocess, sys, time
FPS = 24; SIZE = (1600, 900)
FULL = dict(spp=4, refl=10, lit=2, gloss=32, hairs=24)   # looks per pixel without a deadline; each can be set on the command line
# Quality steps for a render with a deadline: size, looks per pixel, and time per frame relative to the middle step.
STEPS = [((1600, 900), 'spp=4 refl=10 lit=2 gloss=32 hairs=24', 1.22), ((1440, 810), 'spp=4 refl=10 lit=2 gloss=32 hairs=24', 1.0), ((1280, 720), 'spp=4 refl=4 lit=1 gloss=32 hairs=16 blur=2', .74), ((1120, 630), 'spp=4 refl=4 lit=1 gloss=32 hairs=16 blur=2', .6)]
def shots(work, level):
    L = [x.split() for x in open(f'{work}/film/{level}.cams')]; cuts = [i for i, x in enumerate(L) if x[10] == '1'] + [len(L)]
    return [(a, b, L[a][0]) for a, b in zip(cuts, cuts[1:])]
def frames(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-count_packets', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', path], capture_output=True, text=True); return int(r.stdout.strip().strip(',') or 0) if r.returncode == 0 else 0
def render(work, levels, o):
    w, h = int(o.get('w', 1600)), int(o.get('h', 900)); only = {int(x) for x in o['only'].split(',')} if 'only' in o else None; sampling = [f'{k}={o.get(k, FULL.get(k))}' for k in [*FULL, 'blur', 'bend'] if k in o or k in FULL]
    todo = {(level, i): b - a for level in levels for i, (a, b, _) in enumerate(shots(work, level)) if not (only and i not in only) and not (os.path.exists(f'{work}/master/{level}/{i:02d}.mkv') and frames(f'{work}/master/{level}/{i:02d}.mkv') == b - a)}
    by, pace, spent, seen = None, float(o.get('pace', 1.2)), 0., 0.   # pace: seconds per frame at the middle step, learned on the way
    if 'by' in o: hh, mm = map(int, o['by'].split(':')); g = time.gmtime(); by = time.time() + (hh * 60 + mm - g.tm_hour * 60 - g.tm_min) * 60 - g.tm_sec
    for level in levels:
        D = f'{work}/master/{level}'; os.makedirs(D, exist_ok=True)
        for i, (a, b, plate) in enumerate(shots(work, level)):
            if only and i not in only: continue
            out = f'{D}/{i:02d}.mkv'
            if os.path.exists(out) and frames(out) == b - a: continue
            if not os.path.exists(f'{work}/plates/{plate}.bin'): print('SKIP', level, i, plate, 'no plate', flush=True); continue
            t = time.time(); part = out + '.part.mkv'
            if by:
                left = sum(todo.values()); size, opts, cost = next((x for x in STEPS if left * pace * x[2] < by - t), STEPS[-1]); (w, h), sampling = size, opts.split()
            film = subprocess.Popen([f'{work}/film/film', work, level, f'cams={work}/film/{level}.cams', f'f0={a}', f'f1={b}', 'pipe=1', f'w={w}', f'h={h}', *sampling], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            enc = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', str(FPS), '-i', '-', '-vf', 'scale=out_color_matrix=bt709:out_range=tv' if (w, h) == SIZE or not by else f'scale={SIZE[0]}:{SIZE[1]}:flags=lanczos+accurate_rnd:out_color_matrix=bt709:out_range=tv,format=yuv444p10le,unsharp=5:5:0.12:5:5:0', '-c:v', 'libx264', '-preset', 'ultrafast' if by else 'veryfast', '-crf', '7', '-pix_fmt', 'yuv444p10le',
                '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', part], stdin=film.stdout)
            film.stdout.close(); n = frames(part)
            if film.wait() or enc.returncode or n != b - a: print('FAILED', level, i, plate, f'{n} of {b - a} frames', flush=True); continue
            if by: spent += (time.time() - t) / cost; seen += b - a; pace = (1.2 * 300 + spent) / (300 + seen); todo.pop((level, i), None)
            os.replace(part, out); print('SHOT', level, i, plate, b - a, 'frames', f'{(time.time() - t) / (b - a):.2f} s each', f'{os.path.getsize(out) / 1e6:.0f} MB', f'{w}x{h}', f'{sum(todo.values())} frames left' if by else '', flush=True)
    print('RENDER PASS DONE', flush=True)
def encode(work, out, levels, o):
    os.makedirs(out, exist_ok=True)
    for level in levels:
        S = shots(work, level); n = S[-1][1]; T = f'{work}/master/{level}'; lst = f'{T}/list.txt'
        for i, (a, b, _) in enumerate(S): assert frames(f'{T}/{i:02d}.mkv') == b - a, (level, i)
        open(lst, 'w').write(''.join(f"file '{T}/{i:02d}.mkv'\n" for i in range(len(S)))); rate = int(float(o.get('mb', 90)) * 8e6 / (n / FPS) * .985)
        base = ['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-an', '-vf', 'unsharp=3:3:0.4:3:3:0', '-c:v', 'libx264', '-preset', o.get('preset', 'veryslow'), '-b:v', str(rate), '-maxrate', str(rate * 3), '-bufsize', str(rate * 6), '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-g', '48', '-keyint_min', '12',
            '-x264-params', 'aq-mode=3:aq-strength=0.9:psy-rd=0.9,0.1:deblock=-1,-1', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-passlogfile', f'{T}/pass']
        subprocess.run([*base, '-pass', '1', '-f', 'null', '/dev/null'], check=True); subprocess.run([*base, '-pass', '2', '-movflags', '+faststart', f'{out}/{level}.mp4'], check=True)
        assert frames(f'{out}/{level}.mp4') == n; shutil.copy(f'{work}/film/{level}.json', f'{out}/{level}.json'); print('FILM', level, n, 'frames', f"{os.path.getsize(f'{out}/{level}.mp4') / 1e6:.1f} MB", flush=True)
if __name__ == '__main__':
    work, cmd, *rest = sys.argv[1:]; o = dict(x.split('=', 1) for x in rest if '=' in x); A = [x for x in rest if '=' not in x]
    if cmd == 'render': render(work, A or ['level-1', 'level-2', 'level-3'], o)
    else: encode(work, A[0], A[1:] or ['level-1', 'level-2', 'level-3'], o)
