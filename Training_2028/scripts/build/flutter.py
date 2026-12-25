"""Do the clothes hang, or do they flutter as if a fan blew on them? Run after simall.sh, before a film is rendered.

    python flutter.py /opt/work [level-1 …]

Cloth is stored as an offset from the limb it is on, so a person who walks in stiff clothes scores zero here.
Two numbers per garment, in millimetres: the tremble (faster than 6 movements a second, which heavy twill never
shows) while the wearer walks, and the same while they stand. The first films, which looked as if they had been
shot in a gale, had 4 to 10 mm; clothes that hang stay under one.
"""
import glob, os, sys, numpy as np
from multiprocessing import Pool
from scipy.signal import butter, sosfiltfilt
FPS, LIMIT = 24, (1.2, .6)   # millimetres, walking and standing
HIGH = butter(4, 6 / (FPS / 2), 'high', output='sos')
def one(path):
    take, who, g = os.path.basename(path)[:-4].split('_'); W = sys.argv[1]; n = len(np.load(f'{W}/cloth/{who}_{g}.npz')['v']); O = np.memmap(path, 'f4', 'r').reshape(-1, n, 3)
    M = np.fromfile(f'{W}/take/{take}_{who}.f32', 'f4').reshape(len(O), -1, 3, 4); hip = M[:, 0, :, 1] + M[:, 0, :, 3]; v = np.r_[0, np.linalg.norm(np.diff(hip[:, [0, 2]], axis=0), axis=1)] * FPS; v = np.convolve(v, np.ones(24) / 24, 'same'); E = np.empty(len(O))
    for a in range(0, len(O), 1200):   # filtered in overlapping stretches: a take does not fit in memory
        lo, hi = max(0, a - 48), min(len(O), a + 1248); q = sosfiltfilt(HIGH, np.array(O[lo:hi, ::3]), axis=0); E[a:a + 1200] = np.sqrt((q[a - lo:a - lo + 1200] ** 2).sum(2).mean(1)) * 1e3
    rms = lambda m: float(np.sqrt((E[m] ** 2).mean())) if m.any() else 0.; return take, who, g, rms(v > .35), rms(v < .05), float(E.max()), int(E.argmax())
if __name__ == '__main__':
    W = sys.argv[1]; F = sorted(p for p in glob.glob(f'{W}/take/*_*_*.f32') if p[:-4].split('_')[-1] in ('shirt', 'trousers', 'vest') and (len(sys.argv) < 3 or os.path.basename(p).split('_')[0] in sys.argv[2:])); bad = 0
    with Pool(4) as pool:
        for take, who, g, a, b, top, at in pool.imap(one, F): over = a > LIMIT[0] or b > LIMIT[1]; bad += over; print(f'{take} {who:6s} {g:8s} walking {a:5.2f}  standing {b:5.2f}  worst frame {top:5.1f} at {at}' + ('  FLUTTERS' if over else ''), flush=True)
    sys.exit(bad > 0)
