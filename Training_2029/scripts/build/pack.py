"""Gather meshes, materials and textures into one flat file for the film renderer.

    python pack.py "$W" [set] → "$W"/pack/scene.bin + scene.txt (name dtype dims offset)

With `set` the people are copied from the last pack and only the hall, the job and the tools are read again.
"""
import sys, os, json, pickle, re, subprocess, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from mats import M
from scipy.spatial import cKDTree
W = sys.argv[1]; T = f'{W}/set/tex/'; MH = os.path.join(os.path.expanduser(os.environ.get('MPFB_DATA', '~/.config/blender/5.2/extensions/.user/user_default/mpfb/data')), ''); os.makedirs(f'{W}/pack', exist_ok=True)
lin = lambda h: (lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4))(np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255)
F = open(f'{W}/pack/scene.tmp', 'wb'); IDX = []   # renamed when complete: a render may be reading the last one
def put(name, a): a = np.ascontiguousarray(a); pad = -F.tell() % 64; F.write(b'\0' * pad); IDX.append(f"{name} {a.dtype.str[1:]} {','.join(map(str, a.shape))} {F.tell()}"); F.write(a.tobytes())
TEX = {}; NT = 0
def tex(key, im=None):
    """RGBA8 image, rows from v=0 upward."""
    global NT
    if key in TEX: return TEX[key]
    if im is None:
        im = cv2.imread(key, cv2.IMREAD_UNCHANGED); assert im is not None, key
        im = im[..., None].repeat(3, 2) if im.ndim == 2 else im; im = im[..., [2, 1, 0] + ([3] if im.shape[2] == 4 else [])]
    if im.shape[2] == 3: im = np.dstack([im, np.full(im.shape[:2], 255, 'u1')])
    put(f'tex{NT}', im[::-1].astype('u1')); TEX[key] = NT; NT += 1; return NT - 1
def height_normal(path, dist, texel):
    """Slopes from a height image, stored as RG (±1 = 45°)."""
    k = f'{path}|{dist:.5g}|{texel:.4g}'
    if k in TEX: return TEX[k]
    h = cv2.imread(path, 0).astype('f4') / 255 * dist; gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * texel); gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * texel); im = np.dstack([np.clip(-g * 127 + 127.5, 0, 255) for g in (gx, gy)] + [np.full(h.shape, 255, 'f4')] * 2); return tex(k, im.astype('u1'))
def poly_nor(name):
    im = cv2.imread(f'{T}{name}/nor.jpg')[..., ::-1].astype('f4') / 127.5 - 1; d = cv2.imread(f'{T}{name}/diff.jpg', 0).astype('f4'); d /= cv2.GaussianBlur(d, (0, 0), 40); z = np.maximum(im[..., 2], .3); s = np.dstack([np.clip(im[..., 0] / z * 127 + 127.5, 0, 255), np.clip(im[..., 1] / z * 127 + 127.5, 0, 255), np.clip(d * 127, 0, 255), np.full(d.shape, 255, 'f4')]); return tex(name + '|n', s.astype('u1'))
def knit_nor(nx=12, ny=16, w=1.7, h=1.25, px=512):
    """Plain knit, 12 by 16 stitches: every stitch shows two slanted legs that meet in a V."""
    y, x = np.meshgrid((np.arange(px) + .5) / px * ny, (np.arange(px) + .5) / px * nx, indexing='ij'); rng = np.random.default_rng(4); z = np.zeros((px, px), 'f4')
    for dy in (-1, 0, 1):
        cy = np.floor(y) + dy; fy = y - cy - .5; fx = x - np.floor(x) - .5; cell = (cy.astype(int) % ny, np.floor(x).astype(int) % nx); wob = rng.normal(size=(ny, nx)) * .03 if dy == -1 else wob; hi = 1 + 2.4 * wob[cell]
        for q in (-1, 1): a = (fx - q * .235) * w; b = fy * h; c, k = np.cos(q * .42), np.sin(q * .42); u, v = a * c - b * k, a * k + b * c; e = 1 - (u / .37) ** 2 - (v / 1.05) ** 2; z = np.maximum(z, np.sqrt(np.clip(e, 0, 1)) * hi * (.86 + .14 * (v / 1.05)))
    z = cv2.GaussianBlur(np.tile(z, (3, 3)), (0, 0), 1.6)[px:2 * px, px:2 * px]; tx, ty = nx * w / px, ny * h / px; H = .42; gx = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) * H / (2 * tx); gy = (np.roll(z, 1, 0) - np.roll(z, -1, 0)) * H / (2 * ty); k = np.sqrt(1 + gx * gx + gy * gy)
    return tex('knit|n', np.dstack([np.clip(-gx / k * 127 + 127.5, 0, 255), np.clip(-gy / k * 127 + 127.5, 0, 255), np.clip((.35 + .75 * z) * 127, 0, 255), np.full(z.shape, 255, 'f4')]).astype('u1'))
MATS, MID = [], {}
def mat(name, col='#ffffff', rough=.5, metal=0, clear=0, spec=.5, emit=0, kind=0, base=-1, tile=-1, nh=-1, trough=-1, nor=-1, micro=-1, mscale=1, scale=1, var=1, tri=0, chip=0, wear=0, sheen=0, mstr=1, nstr=1, tint2='#000000'):
    if name in MID: return MID[name]
    r = np.zeros(32, 'f4'); r[:3] = lin(col); r[3:26] = [rough, metal, clear, spec, emit, kind, base, tile, nh, trough, nor, micro, mscale, scale, var, tri, chip, wear, sheen, mstr, nstr, 0, 0]; r[24:27] = lin(tint2); MID[name] = len(MATS); MATS.append(r); return MID[name]
def set_mat(n):
    if n in MID: return MID[n]
    col, rough, metal, tx, size, o = M[n]; k = dict(col=col, rough=rough, metal=metal, clear=o.get('clear', 0), spec=o.get('spec', .5), emit=o.get('emit', 0))
    if n == 'live': return mat(n, kind=6, emit=1.6, rough=.12)
    if n == 'tablet_glass': k.update(clear=1)
    if tx and tx[0] == '@':
        p = T + tx[1:]; k['base'] = tex(p + ('.jpg' if os.path.exists(p + '.jpg') else '.png')); im = cv2.imread(p + ('.jpg' if os.path.exists(p + '.jpg') else '.png'), 0)
        if o.get('decal'): k['kind'] = 7
        if os.path.exists(p + '_r.jpg'): k['trough'] = tex(p + '_r.jpg')
        if os.path.exists(p + '_h.jpg'): k['nh'] = height_normal(p + '_h.jpg', .0012 * .8, dict(skin=28.6, skin_work=10.6 / 8192 * cv2.imread(p + '_h.jpg', 0).shape[1], door=1.2).get(tx[1:], 5) / cv2.imread(p + '_h.jpg', 0).shape[1] if tx[1:] != 'skin' else 62 / cv2.imread(p + '_h.jpg', 0).shape[1])
        return mat(n, **k)
    if tx: h = cv2.imread(T + f't_{tx}_h.jpg', 0); k.update(tile=tex(T + f't_{tx}.jpg'), nh=height_normal(T + f't_{tx}_h.jpg', .0016 * o.get('nor', .35) * (4 if tx == 'corrugated' else 1.6 if tx == 'grating' else 1), size / h.shape[1]), scale=1 / size, var=o.get('var', 1.0), chip=o.get('chip', 0), wear=o.get('wear', 0))
    i = mat(n, **k)
    if tx == 'grating': MATS[i][28] = tex(T + 't_metal.jpg')   # broad soiling, not a second, larger hole pattern
    return i
# ------------------------------------------------------------------ clothing and skin
def wear_mats(who):
    C = f'{W}/ctex/{who}_'; g = lambda n: dict(base=tex(C + n + '_c.webp'), nor=tex(C + n + '_n.webp')); sz = {n: float(np.load(f'{W}/cloth/{who}_{n}.npz')['size']) for n in ('shirt', 'trousers', 'vest') if os.path.exists(f'{W}/cloth/{who}_{n}.npz')}; m = {}
    knit = {'red': ('stretch_poplin', .06), 'orange': ('cotton_jersey', .05), 'qa': ('waffle_pique_cotton', .06)}[who]
    m['skin'] = mat(who + '.skin', kind=1, rough=.5, spec=.5, base=tex(C + 'skin_h.webp'), nor=tex(C + 'skin_n.webp')); m['trousers'] = mat(who + '.trousers', kind=2, rough=.88, sheen=.12, spec=.28, micro=poly_nor('denim_fabric'), mscale=sz['trousers'] / .11, mstr=.55, **g('trousers')); m['shirt'] = mat(who + '.shirt', kind=2, rough=.86, sheen=.04, spec=.30, micro=poly_nor(knit[0]), mscale=sz['shirt'] / knit[1], mstr=.6, **g('shirt'))
    if 'vest' in sz: m['vest'] = mat(who + '.vest', kind=2, rough=.8, sheen=.15, spec=.4, micro=poly_nor('waffle_pique_cotton'), mscale=sz['vest'] / .055, mstr=.8, **g('vest'))
    cs = dict(red='#84282a', orange='#b9582a', qa='#2a4f85')[who]; ct = dict(red='#232c42', orange='#6a5b45', qa='#33363d')[who]
    m['trim_collar'] = mat(who + '.trim_collar', col=cs, kind=2, rough=.86, sheen=.04, spec=.30, micro=poly_nor(knit[0]), mscale=1 / knit[1], tri=1, mstr=.6, tint2=dict(red='#b4585a', orange='#d98a5c', qa='#5f86bd')[who]); MATS[m['trim_collar']][27] = 1; m['trim_shirt'] = m['trim_rib'] = mat(who + '.trim_shirt', col=cs, kind=2, rough=.86, sheen=.04, spec=.30, micro=poly_nor(knit[0]), mscale=1 / knit[1], tri=1, mstr=.6); m['trim_trousers'] = mat(who + '.trim_trousers', col=ct, kind=2, rough=.88, sheen=.12, spec=.28, micro=poly_nor('denim_fabric'), mscale=1 / .11, tri=1, mstr=.55)
    m['eye'] = mat(who + '.eye', kind=4, rough=.35, base=tex(MH + 'eyes/materials/' + dict(red='brownlight', orange='brown', qa='green')[who] + '_eye.png'), clear=1); br = dict(red='eyebrow001', orange='eyebrow006', qa='eyebrow010')[who]; la = 'eyelashes04' if who == 'qa' else 'eyelashes01'
    hair = lambda n, p, c, **k: mat(who + '.' + n, col=c, kind=3, rough=.42, base=tex(p), **k); find = lambda d: [os.path.join(d, f) for f in sorted(os.listdir(d)) if f.lower().endswith('.png') and 'norm' not in f.lower() and 'thumb' not in f.lower()][0]
    m['brow'] = hair('brow', find(MH + 'eyebrows/' + br), dict(red='#6b4a33', orange='#2a1d17', qa='#7a5a44')[who]); m['lash'] = hair('lash', find(MH + 'eyelashes/' + la), '#1a1412'); m['hair'] = hair('hair', find(MH + 'hair/' + ('rehmanpolanski_hair_bun_brown' if who == 'qa' else 'short02')), dict(red='#7a5a42', qa='#8a6446', orange='#201813')[who])
    lea = dict(micro=poly_nor('brown_leather'), tri=1); m['leather'] = mat('leather', col='#241d19', rough=.55, mscale=1 / .16, mstr=.7, **lea); m['boot'] = mat(who + '.boot', col=dict(red='#6d4a30', orange='#8a6a45', qa='#2b2826')[who], rough=.62, mscale=1 / .14, mstr=.9, **lea); m['rubber'] = mat('sole', col='#1d1c1b', rough=.8, tile=tex(T + 't_rubber.jpg'), nh=height_normal(T + 't_rubber_h.jpg', .0008, .12 / 2048), scale=1 / .12, tri=1)
    m['lace'] = mat(who + '.lace', col=dict(red='#3b2c20', orange='#c8b184', qa='#23201f')[who], kind=2, rough=.85, sheen=.2); m['steel'] = mat('trim_steel', col='#a9a79f', rough=.32, metal=1); m['button'] = mat(who + '.button', col=dict(red='#5b1412', orange='#777', qa='#1d3f70').get(who) if who != 'orange' else '#777777', rough=.32, clear=.3); m['plastic'] = mat('frames', col='#17191b', rough=.40); m['glass'] = mat('lens', col='#dfe6e8', kind=5, rough=.03, spec=.6, clear=1)
    m['glove'] = mat(who + '.glove', col='#7b8082', kind=8, rough=.82, sheen=.2, micro=knit_nor(), mscale=1 / .0204, mstr=1.0, tint2=dict(red='#1c2023', orange='#23262a', qa='#1c2023')[who]); m['cap'] = mat('cap', col='#1c2740', kind=2, rough=.86, sheen=.25, spec=.35, micro=poly_nor('denim_fabric_03'), mscale=1 / .07, tri=1, mstr=1.1, tint2='#424b61'); MATS[m['cap']][27] = 1
    return m
def weld(P, n):
    """Vertices that must share a shading normal: same cloth point, same side."""
    base = 0; g = np.arange(len(n))
    key = {}
    for i in np.nonzero(P)[0]:
        L = key.setdefault(int(P[i]), [])
        for j in L:
            if n[i] @ n[j] > .2: g[i] = j; break
        else: L.append(i)
    return g
def coils():
    """Tight curls seen from above: R height, G random, used by the cropped-hair shells."""
    r = np.random.default_rng(3); N = 1024; h = np.zeros((N, N), 'f4'); 
    for _ in range(5200):
        c = r.uniform(0, N, 2); R = r.uniform(5, 13); a = np.linspace(0, r.uniform(4, 9), 26) + r.uniform(0, 7); q = c + np.stack([np.cos(a), np.sin(a)], 1) * R * np.linspace(1, .45, 26)[:, None]; v = int(r.uniform(90, 255))
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                p = (q + [ox, oy]); 
                if p.max() > -20 and p.min() < N + 20: cv2.polylines(h, [np.int32(p * 8)], False, float(v), 2, cv2.LINE_AA, 3)
    h = cv2.GaussianBlur(h, (0, 0), .7); return np.dstack([np.clip(h, 0, 255)] * 3 + [np.full((N, N), 255, 'f4')]).astype('u1')
def crop_hair(who, p):
    """Short cropped hair: thin shells over the painted scalp."""
    im = cv2.imread(f'{W}/ctex/{who}_skin_c.webp')[..., ::-1].astype('f4').mean(2); im = cv2.GaussianBlur(im, (0, 0), 14); N = im.shape[0]; uv = p['uv']; lum = im[np.clip(((1 - uv[:, 1]) * N).astype(int), 0, N - 1), np.clip((uv[:, 0] * N).astype(int), 0, N - 1)]; v = p['v']; top = v[:, 1].max(); ey = top - .125; back = v[:, 2] < np.median(v[v[:, 1] > ey][:, 2]) + .02
    k = np.clip((52 - lum) / 26, 0, 1) * (v[:, 1] > top - .20) * ((v[:, 1] > ey - .005) | (back & (v[:, 1] > top - .185))); ear = 0; t = p['t'][(k[p['t']].max(1) > .02)]; u, inv = np.unique(t, return_inverse=True); inv = inv.reshape(-1, 3); parts = []; L = 12
    for i in range(L): f = (i + 1) / L; parts.append((v[u] + p['n'][u] * (.0095 * f * np.sqrt(np.clip(k[u], 0, 1)))[:, None], np.stack([k[u], np.full(len(u), f), np.ones(len(u)), np.ones(len(u))], 1)))
    n = len(u); return dict(name='crop', mat='crop', v=np.concatenate([q[0] for q in parts]).astype('f4'), n=np.tile(p['n'][u], (L, 1)), t=np.concatenate([inv + i * n for i in range(L)]).astype('i4'), uv=np.tile(uv[u], (L, 1)), wi=np.tile(p['wi'][u], (L, 1)), ww=np.tile(p['ww'][u], (L, 1)), garment='', ci=np.zeros(n * L, 'i4'), col=np.concatenate([q[1] for q in parts]).astype('f4'))
# ------------------------------------------------------------------ the rest of the crew
CREW = dict(red=[('#36435a', '#34383d', '#1c2740'), ('#62686c', '#2b3346', '#3c4043'), ('#25282c', '#574d3f', '#4a2a22'), ('#7d7a70', '#30353b', '#23382f')], orange=[('#4c5e70', '#3a3d40', None), ('#8a8d8b', '#2d3547', None), ('#2e3a33', '#5b5344', None)], qa=[('#3f464d', '#2c3038', None), ('#6b3236', '#33363d', None)])
WANT = dict(skin=5200, eyes=300, trousers=3000, shirt=4000, collar=700, neckband=400, belt=160, boots=1700, soles=400, frame=260, gloves=3000, cap=700, bill=300, pouch=160, vest=3600, hair=1000)
def dye(path, col):
    """The same cloth in another colour, small enough for people in the distance."""
    im = cv2.resize(cv2.imread(path, cv2.IMREAD_UNCHANGED)[..., :3], (1024, 1024), interpolation=cv2.INTER_AREA)[..., ::-1].astype('f4'); l = im.mean(2, keepdims=True); c = np.array([int(col[i:i + 2], 16) for i in (1, 3, 5)], 'f4'); return tex(path + '|' + col, np.clip(c * np.clip(l / np.median(l), .3, 1.9), 0, 255).astype('u1'))
def crew(who, P, mm):
    """Light copies of a person in other clothes; film/crew.txt says where they stand."""
    P = [p for p in P if p['name'] in WANT and len(p['t'])]; f = f'{W}/pack/lite'; open(f + '.in', 'wb').write(np.int32(len(P)).tobytes() + b''.join(np.int32([len(p['v']), len(p['t']), WANT[p['name']]]).tobytes() + p['v'].astype('f4').tobytes() + p['t'].astype('u4').tobytes() for p in P))
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lite.mjs'), f + '.in', f + '.out'], check=True, env={**os.environ, 'MESHOPT': f'{W}/simp/package.json'}); R = np.fromfile(f + '.out', 'i4'); r = 0; A = {k: [] for k in ('v', 'n', 'uv', 'wi', 'ww', 'ci', 'g', 'col', 't', 'ng')}; o = 0; names = []; key = {}
    for p in P:
        k = R[r]; t = R[r + 1:r + 1 + k * 3].reshape(-1, 3); r += 1 + k * 3; u, t = np.unique(t, return_inverse=True); t = t.reshape(-1, 3); n = len(u); soft = p['name'] in ('shirt', 'trousers', 'vest'); w = weld(p['ci'] + 1, p['n'])[u] if soft else None; first = {}; ng = np.array([first.setdefault(int(g), i) for i, g in enumerate(w)]) + o if soft else np.full(n, -1)
        for q, a in dict(v=p['v'][u], n=p['n'][u], uv=p['uv'][u], wi=p['wi'][u].astype('u1'), ww=p['ww'][u], ci=p['ci'][u].astype('i4'), g=np.full(n, {'': -1, 'shirt': 0, 'trousers': 1, 'vest': 2}[p['garment']], 'i4'), col=p['col'][u], t=t + o, ng=ng).items(): A[q].append(a)
        names.append((p['mat'], len(t))); o += n
    for k, L in A.items(): put(f'x.{who}.{k}', np.concatenate(L).astype({'v': 'f4', 'n': 'f4', 'uv': 'f4', 'wi': 'u1', 'ww': 'f4', 'ci': 'i4', 'g': 'i4', 'col': 'f4', 't': 'i4', 'ng': 'i4'}[k]))
    q = np.concatenate([np.concatenate(A['v']), np.concatenate(A['n']) * .06], 1); left = np.ones(len(q), bool); pick = []; tree = cKDTree(q)
    for i in np.random.default_rng(0).permutation(len(q)):
        if left[i]: pick.append(i); left[tree.query_ball_point(q[i], .06)] = False
    pick = np.array(pick); d, j = cKDTree(q[pick]).query(q, 4); w = 1 / (d + .01) ** 2; w /= w.sum(1, keepdims=True); put(f'x.{who}.pick', pick.astype('i4')); put(f'x.{who}.pj', j.astype('i4')); put(f'x.{who}.pw', w.astype('f4')); C = f'{W}/ctex/{who}_'
    for i, (sh, tr, cap) in enumerate(CREW[who]):
        def m(n):
            if n not in ('shirt', 'trousers', 'trim_collar', 'trim_rib', 'cap', 'hair'): return mm[n]
            if n == 'hair': return mat(f'x.{who}.hair', col=dict(red='#2c1f16', qa='#2a1b12', orange='#17110e')[who], rough=.55, spec=.4)
            q = mat(f'x.{who}.{i}.{n}'); MATS[q][:] = MATS[mm[n]]
            if n in ('shirt', 'trousers'): MATS[q][9] = dye(C + n + '_c.webp', sh if n == 'shirt' else tr)
            else: MATS[q][:3] = lin(cap if n == 'cap' else sh); MATS[q][24:27] = lin(cap if n == 'cap' else sh) * 1.8 + .02
            return q
        put(f'x.{who}.{i}.m', np.concatenate([np.full(n, m(k), 'i4') for k, n in names]))
    print('crew', who, o, 'verts', sum(n for _, n in names), 'tris', len(pick), 'gather points', flush=True)
ACT = []
only_set = sys.argv[2:] == ['set']
if only_set:
    old = np.memmap(f'{W}/pack/scene.bin', 'u1', 'r'); L = open(f'{W}/pack/scene.txt').read().split('\n'); names_ = next(l for l in L if l.startswith('matnames ')).split()[1:]; key = {int(i): k for i, k in json.load(open(f'{W}/pack/tex.json')).items()}
    get = lambda l: (lambda n, ty, d, o: (n, np.frombuffer(old, dtype=ty, count=int(np.prod([int(q) for q in d.split(',')])), offset=int(o)).reshape([int(q) for q in d.split(',')])))(*l.split())
    for l in L:
        if l.startswith('set.'): break
        n, a = get(l)
        if n.startswith('tex') and key[int(n[3:])].startswith(f'{W}/set/'):   # painted for the set: read again
            NT = int(n[3:]); k = key[NT].split('|'); height_normal(k[0], float(k[1]), float(k[2])) if len(k) == 3 else tex(k[0]); continue
        put(n, a)
        if n.startswith('tex'): TEX[key[int(n[3:])]] = int(n[3:]); NT = int(n[3:]) + 1
    k = next(i for i, n in enumerate(names_) if n in M); MATS[:] = list(get(next(l for l in L if l.startswith('mats ')))[1][:k].copy()); MID.update({n: i for i, n in enumerate(names_[:k])})
for who in () if only_set else ('red', 'orange', 'qa'):
    P = pickle.load(open(f'{W}/wear/{who}.pkl', 'rb')); P = P if isinstance(P, list) else P['parts']; mm = wear_mats(who)
    hairy = [q for q in P if q['name'] == 'hair']; P = [q for q in P if q['name'] not in ('brows', 'hair')]; hs = np.load(f'{W}/wear/hair_{who}.npz'); [put(f'h.{who}.{k}', hs[k]) for k in ('p', 'n', 'root', 'rad', 'tone', 'dark', 'lone', 'wi', 'ww')]; so = sum(len(q['v']) for q in P[:[q['name'] for q in P].index('skin')]); put(f'h.{who}.o', np.array([so, hs['p'].shape[1]], 'i4'))
    if False: mm['crop'] = mat('crop', col='#17110e', kind=9, rough=.6, base=tex('coils', coils()), mscale=26); P.append(crop_hair(who, next(p for p in P if p['name'] == 'skin')))
    if who == 'orange':   # the T-shirt hangs over the belt
        for p in P:
            if p['name'] in ('belt', 'buckle', 'loops'): p['t'] = p['t'] * 0
    if any(p['name'] == 'vest' for p in P):   # what the vest always covers is folded away (no area), what it covers in part sits a little deeper
        C2 = np.load(f'{W}/cloth/{who}_vest.npz'); edge = C2['F_edge']
        for p in P:
            if p['name'] in ('belt', 'buckle', 'loops'): p['t'] = p['t'] * 0
            if p['name'] not in ('shirt', 'trousers'): continue
            C1 = np.load(f"{W}/cloth/{who}_{p['name']}.npz"); cov = np.zeros(len(C1['v'])); cnt = 0
            for lv in (1, 2, 3):
                O1, O2 = (np.memmap(f'{W}/take/level-{lv}_{who}_{g}.f32', 'f4', 'r').reshape(-1, len(c['v']), 3) for g, c in ((p['name'], C1), ('vest', C2)))
                for fr in range(0, len(O1), 120): d, j = cKDTree(C2['v'] + O2[fr]).query(C1['v'] + O1[fr]); cov += (d < .035) & (edge[j] > .045); cnt += 1
            always, some = cov == cnt, cov > 0; ci = p['ci']; p['v'] = (p['v'] - p['n'] * (some[ci] * .001)[:, None]).astype(p['v'].dtype); t = p['t'].copy(); t[always[ci][t].all(1)] = 0; p['t'] = t; print('under the vest', p['name'], int(always.sum()), 'of', len(always))
    A = {k: [] for k in ('v', 'n', 'uv', 'wi', 'ww', 'ci', 'g', 'col', 't', 'm', 'ng')}; o = 0; info = []
    for p in P:
        n = len(p['v']); gi = {'': -1, 'shirt': 0, 'trousers': 1, 'vest': 2}[p['garment']]; A['v'].append(p['v']); A['n'].append(p['n']); A['uv'].append(p['uv']); A['wi'].append(p['wi'].astype('u1')); A['ww'].append(p['ww']); A['ci'].append(p['ci'].astype('i4')); A['g'].append(np.full(n, gi, 'i4')); A['col'].append(p['col']); A['t'].append(p['t'] + o); A['m'].append(np.full(len(p['t']), mm[p['mat']], 'i4'))
        soft = p['name'] in ('shirt', 'trousers', 'vest'); A['ng'].append((weld(p['ci'] + 1, p['n']) + o) if soft else np.full(n, -1)); info.append(f"{p['name']}:{o}:{n}")
        if p['name'] == 'buttons': k = np.flatnonzero(np.diff(p['ci'], prepend=-1)); put(f'{who}.buttons', np.stack([o + k, np.diff(k, append=n)], 1).astype('i4'))     # first corner and number of corners of each
        o += n
    for k, L in A.items(): put(f'{who}.{k}', np.concatenate(L).astype({'v': 'f4', 'n': 'f4', 'uv': 'f4', 'wi': 'u1', 'ww': 'f4', 'ci': 'i4', 'g': 'i4', 'col': 'f4', 't': 'i4', 'm': 'i4', 'ng': 'i4'}[k]))
    # Indirect light is gathered at points spread over the body and shared by the vertices around them.
    V, N = np.concatenate(A['v']), np.concatenate(A['n']); r = np.random.default_rng(0); q = np.concatenate([V, N * .035], 1); left = np.ones(len(V), bool); pick = []; tree = cKDTree(q)
    for i in r.permutation(len(V)):
        if left[i]: pick.append(i); left[tree.query_ball_point(q[i], .017)] = False
    pick = np.array(pick); d, j = cKDTree(q[pick]).query(q, 4); w = 1 / (d + .003) ** 2; w /= w.sum(1, keepdims=True); put(f'{who}.pick', pick.astype('i4')); put(f'{who}.pj', j.astype('i4')); put(f'{who}.pw', w.astype('f4')); print(who, len(V), 'verts', sum(len(t) for t in A['t']), 'tris', len(pick), 'gather points', flush=True)
    crew(who, P + hairy, mm)
# ------------------------------------------------------------------ static set and props
def mesh(prefix, npz, keep):
    Z = np.load(npz); A = [[] for _ in range(6)]; o = 0; zones = {}
    for i, (z, mn) in enumerate(Z['names']):
        if not keep(z, mn): continue
        v, n, t, uv, c = (Z[f'{i}_{k}'] for k in ('v', 'n', 't', 'uv', 'c')); zones.setdefault(z, []).append((sum(map(len, A[3])), len(t)))
        for L, a in zip(A, (v, n, uv, t + o, c, np.full(len(t), set_mat(mn), 'i4'))): L.append(a)
        o += len(v)
    for k, L, ty in zip(('v', 'n', 'uv', 't', 'c', 'm'), A, ('f4', 'f4', 'f4', 'i4', 'f4', 'i4')): put(f'{prefix}.{k}', np.concatenate(L).astype(ty))
    return o
mesh('set', f'{W}/set/set.npz', lambda z, m: m != 'skin_work')
import job
Z = np.load(f'{W}/set/set.npz'); sk = [(z, m, *(Z[f'{i}_{k}'] for k in ('v', 'n', 't', 'uv', 'c'))) for i, (z, m) in enumerate(Z['names']) if m == 'skin_work']
for wp in ('strap6', 'strap4', 'panel8'):
    A = [[] for _ in range(6)]; o = 0
    for z, mn, v, n, t, uv, c in [((z, m) + (job.cut(*r) if wp == 'panel8' else tuple(r))) for z, m, *r in sk] + job.extras(f'{W}/set', wp) + (job.extras(f'{W}/set', 'lid') if wp == 'panel8' else []):
        for L, a in zip(A, (v, n, uv, t + o, c, np.full(len(t), set_mat(mn), 'i4'))): L.append(a)
        o += len(v)
    for k, L, ty in zip(('v', 'n', 'uv', 't', 'c', 'm'), A, ('f4', 'f4', 'f4', 'i4', 'f4', 'i4')): put(f'x.{wp}.{k}', np.concatenate(L).astype(ty))
import json, glob
for f in glob.glob(f'{W}/take/*_props.json'): d = json.load(open(f)); open(f[:-4] + 'txt', 'w').write(f"{d['workpiece']} {len(d['slots'])}\n" + '\n'.join(q['model'] + ' ' + q['key'] for q in d['slots']))
names = [n for n in dict.fromkeys(np.load(f'{W}/set/props.npz')['names'][:, 0]) if n not in ('opening', 'lid', 'strap6', 'strap4')]
for z in names: mesh('p.' + z, f'{W}/set/props.npz', lambda q, _: q == z)
mat('hose', col='#7e1a16', rough=.48, tile=tex(T + 't_rubber.jpg'), scale=6, spec=.5); put('mats', np.array(MATS)); put('head', np.array([[str(b) for b in np.load(f'{W}/people/red.npz')['bones']].index('head')], 'i4'))
json.dump({str(i): str(k) for k, i in TEX.items()}, open(f'{W}/pack/tex.json', 'w'), indent=0)
F.close(); os.replace(f'{W}/pack/scene.tmp', f'{W}/pack/scene.bin'); open(f'{W}/pack/scene.txt', 'w').write('\n'.join(IDX) + '\nmatnames ' + ' '.join(MID) + '\nprops ' + ' '.join(names) + '\n'); print(len(MATS), 'materials', NT, 'textures', os.path.getsize(f'{W}/pack/scene.bin') // 2 ** 20, 'MB')
