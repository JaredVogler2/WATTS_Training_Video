"""Write the drape solver's binary inputs for one garment and its body."""
import sys, os, pickle, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from clothlib import smoothstep, normals, diffuse, loops
people, cloth, who, name = sys.argv[1:5]
Z = np.load(f'{people}/{who}.npz'); G = np.load(f'{cloth}/{who}_{name}.npz')
bones = [str(b) for b in Z['bones']]; H = dict(zip(bones, Z['heads']))
def top(w, k=6):
    i = np.argsort(-w, 1)[:, :k]; q = np.take_along_axis(w, i, 1); return i.astype('i4'), (q / q.sum(1, keepdims=True)).astype('f4')
def chain(w):
    c = {'armL': [], 'armR': [], 'legL': [], 'legR': [], 'torso': []}
    for i, b in enumerate(bones):
        k = 'arm' + b[-1] if b.startswith(('upperarm', 'lowerarm', 'wrist', 'finger')) else 'leg' + b[-1] if b.startswith(('upperleg', 'lowerleg', 'foot', 'toe')) else 'torso'
        c[k].append(i)
    return np.stack([w[:, c[k]].sum(1) for k in ('torso', 'armL', 'armR', 'legL', 'legR')], 1).argmax(1).astype('i4')
# Body collider: the smooth skin without head and fingers
sw = Z['skin_w']; keep = np.ones(len(sw), bool)
drop = [i for i, b in enumerate(bones) if b.startswith(('head', 'jaw', 'eye', 'orbic', 'finger2', 'finger3', 'finger4', 'finger5', 'neck03'))]
keep &= sw[:, drop].sum(1) < 0.5
boot = next(p for p in pickle.load(open(f'{cloth}/../wear/{who}.pkl', 'rb')) if p['name'] == 'boots'); low_ = sw[:, [i for i, b in enumerate(bones) if b.startswith(('foot', 'toe'))]].sum(1); keep &= low_ < 0.3     # the feet are in boots
sv, sn = Z['skin_v'][keep], Z['skin_n'][keep]; si, swt = top(sw[keep])
bs = np.arange(0, len(boot['v']), 5); bw = np.zeros((len(bs), len(bones))); np.put_along_axis(bw, boot['wi'][bs].astype(int), boot['ww'][bs], 1); bi_, bw_ = top(bw)
nskin = len(sv); sv, sn, si, swt, sw_ = np.concatenate([sv, boot['v'][bs]]), np.concatenate([sn, boot['n'][bs]]), np.concatenate([si, bi_]), np.concatenate([swt, bw_]), np.concatenate([sw[keep], bw])
with open(f'{cloth}/{who}_body.bin', 'wb') as f:
    np.array([len(sv), 0], 'i4').tofile(f); sv.astype('f4').tofile(f); sn.astype('f4').tofile(f); si.tofile(f); swt.tofile(f)
    part = chain(sw_); low = sw_[:, [i for i, b in enumerate(bones) if b.startswith(('lowerarm', 'wrist', 'finger'))]].sum(1) > .5; (part + 4 * low * ((part == 1) | (part == 2))).astype('i4').tofile(f)  # 5, 6: forearm and hand
    np.where(np.arange(len(sv)) < nskin, 0, 0.003).astype('f4').tofile(f)
v, t, w = G['v'], G['t'], G['w']; n = len(v); gi, gw = top(w); kind = str(G['kind'])
# Cloth: bending stiffness N·m (measured for such fabrics: shirting 1e-5, work twill 2-4e-5), weight kg/m²,
# friction on skin, drag against the body 1/s, share of a squash it resists, slack, viscous 1/s and dry m/s²
# friction between its yarns. `stiff` multiplies the stiffness where cloth lies double: hems, cuffs, collar, waistband.
double = lambda d, width: np.clip((width - d) / 0.008 + 0.5, 0, 1)
stiff = np.ones(n)
# Spare length: sleeves are cut longer than the arm and legs longer than the leg, a tucked shirt blouses over the
# belt. Without it cloth has nothing to fold with. Kept as a symmetric matrix: extra share in direction d = d·S·d.
def along(chain_):          # direction of the limb at each point, turning smoothly at the joints
    P = [np.asarray(H[b], float) for b in chain_]; d = [(q - p) / np.linalg.norm(q - p) for p, q in zip(P, P[1:])]; best = np.full(n, 9.); u = np.zeros((n, 3))
    for a, b, k in zip(P, P[1:], d):
        s_ = np.clip(((v - a) @ k) / np.linalg.norm(b - a), 0, 1); r = np.linalg.norm(v - (a + s_[:, None] * (b - a)), axis=1); m_ = r < best; best[m_] = r[m_]; u[m_] = k
    u = diffuse(t, u, 12); return u / np.maximum(np.linalg.norm(u, axis=1, keepdims=True), 1e-9)
def limb(names): return np.where(v[:, :1] > 0, along([b + '.L' for b in names]), along([b + '.R' for b in names]))
def more(share, u): return np.broadcast_to(share, n)[:, None] * np.stack([u[:, 0] ** 2, u[:, 1] ** 2, u[:, 2] ** 2, u[:, 0] * u[:, 1], u[:, 0] * u[:, 2], u[:, 1] * u[:, 2]], 1)
nv = normals(v, t); spare = np.zeros((n, 6)); begin = np.zeros((n, 3)); up = np.tile([0., 1, 0], (n, 1))
if name == 'shirt':
    st, hem, neck = G['F_station'], G['F_hem'], G['F_neck']; arm = smoothstep(np.abs(v[:, 0]), 0.17, 0.24)
    leash = 0.05 * (1 - arm) + 0.042 * arm
    leash = np.minimum(leash, 0.006 + 0.33 * np.maximum(neck, 0) * 1.0)
    cuff = float(st.max())
    if kind != 'tee':
        leash = np.minimum(leash, np.where(np.abs(v[:, 0]) > 0.25, 0.006 + 0.13 * np.maximum(0, cuff - 0.16 - st), 1))
        leash = np.minimum(leash, 0.004 + 0.5 * np.maximum(hem - 0.03, 0)); pin = (hem < 0.022).astype('f4')
        # A trim cut in a firm twill: it lies smooth, with one soft fold at a bent elbow and a little blousing over the belt.
        P = [2.0e-5 if kind == 'work' else 1.4e-5, 0.22, 0.4, 26.0, 0.25, 1.0, 45.0, 0.7]; stiff += 6 * double(cuff - st, 0.06) * (arm > .5) + 5 * double(neck, 0.03)
        sleeve = limb(('upperarm01', 'lowerarm01', 'wrist')); body = (1 - arm) * smoothstep(hem, 0.02, 0.05)
        spare = more(0.02 * smoothstep(st, 0.05, 0.16) * smoothstep(cuff - st, 0.05, 0.09), sleeve) + more(-0.10 * arm * smoothstep(st, 0.08, 0.35) * smoothstep(cuff - st, 0.02, 0.2), np.cross(nv, sleeve))
        spare += more(0.018 * body * smoothstep(-hem, -0.34, -0.12), up) + more(-0.05 * body * smoothstep(neck, 0.06, 0.16), np.cross(nv, up))
    else:
        leash = np.where((hem < 0.25) & (arm < 0.5), 0.05 + 0.05 * smoothstep(-hem, -0.25, 0), leash); pin = np.zeros(n, 'f4')
        P = [8e-6, 0.19, 0.4, 26.0, 0.25, 1.0, 45.0, 0.7]; stiff += 5 * double(hem, 0.022) + 5 * double(neck, 0.02)
    pin = np.maximum(pin, (neck < 0.004).astype('f4'))
    thick = np.full(n, 0.0035)
    if who == 'qa': # quiet under the vest
        leash = np.where((arm < 0.5) & (v[:, 1] < H['clavicle.L'][1] + 0.02), np.minimum(leash, 0.013), leash)
    if kind == 'tee':      # hangs over the trousers: keep clear of their surface, not of the skin
        from scipy.spatial import cKDTree
        T = np.load(f'{cloth}/{who}_trousers.npz'); d, i = cKDTree(T['v']).query(v); k = smoothstep(-v[:, 1], -(T['v'][:, 1].max() + 0.045), -(T['v'][:, 1].max() + 0.008))
        thick = 0.0035 * (1 - k) + k * np.clip(T['F_ease'][i] + 0.0105, 0.016, 0.036); thick = diffuse(t, thick, 6); leash = np.maximum(leash, k * (thick - G['F_ease'] + 0.045))
elif name == 'vest':
    hem = G['F_hem']; top = smoothstep(v[:, 1], H['spine01'][1], H['clavicle.L'][1] + 0.02)
    leash = 0.055 * (1 - top) + 0.012 * top; pin = np.zeros(n, 'f4'); thick = np.full(n, 0.0125)
    P = [1.5e-6, 0.17, 0.45, 26.0, 0.25, 1.0, 45.0, 0.7]; stiff += 5 * double(np.minimum(hem, G['F_edge']), 0.018)
else:
    wd, hem = G['F_waist'], G['F_hem']
    leash = 0.006 + 0.10 * np.maximum(wd - 0.035, 0); leash = np.minimum(leash, 0.042 + 0.008 * smoothstep(-hem, -0.26, -0.1)); pin = (wd < 0.035).astype('f4')     # a little more room where the legs stack up on the boots
    thick = np.full(n, 0.0035); P = [2.0e-6, 0.3, 0.35, 26.0, 0.25, 1.0, 45.0, 0.7]; stiff += 6 * double(hem, 0.025) + 5 * double(wd, 0.04)
    leg = limb(('upperleg01', 'lowerleg01', 'foot')); low = smoothstep(-hem, -0.42, -0.12)
    spare = more(0.02 * smoothstep(wd, 0.12, 0.3) + 0.035 * low, leg) * smoothstep(hem, 0.02, 0.05)[:, None] + more(0.10 * smoothstep(-hem, -0.3, -0.02), np.cross(nv, leg))     # wide enough to fall over the boot
    begin[:, 1] = 0.35 * np.maximum(0.24 - hem, 0)
leash = diffuse(t, leash, 3)
with open(f'{cloth}/{who}_{name}.bin', 'wb') as f:
    np.array([n, len(t), 0, 0], 'i4').tofile(f); v.astype('f4').tofile(f); t.astype('i4').tofile(f); gi.tofile(f); gw.tofile(f)
    leash.astype('f4').tofile(f); pin.astype('f4').tofile(f); thick.astype('f4').tofile(f); chain(w).tofile(f); np.array(P, 'f4').tofile(f); stiff.astype('f4').tofile(f); spare.astype('f4').tofile(f); begin.astype('f4').tofile(f)
print(who, name, n, 'pinned', int(pin.sum()))
