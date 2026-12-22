"""Painted textures for the set: fuselage skin, service markings, signs, screens, flag.

    python tex.py /opt/work/set      → tex/*.jpg|png, signs.json
Skin maps come as three images: colour, roughness and height (fasteners, seams, sanding).
"""
import sys, json, os, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi
OUT = sys.argv[1]; os.makedirs(f'{OUT}/tex', exist_ok=True); rng = np.random.default_rng(29); only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
F = lambda size, name='LiberationSans-Bold': ImageFont.truetype({'mono': '/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf', 'reg': '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', 'inter': '/usr/share/fonts/opentype/inter/Inter-Bold.otf', 'interm': '/usr/share/fonts/opentype/inter/Inter-Medium.otf'}.get(name, f'/usr/share/fonts/truetype/liberation/{name}.ttf'), int(size))
def noise(h, w, cell, oct=4, seed=0):
    """Tile-free fractal noise, zero mean, about unit range."""
    r = np.random.default_rng(seed); out = np.zeros((h, w), 'f4'); a = 1.0
    for o in range(oct):
        c = max(cell / 2 ** o, 2); g = r.normal(size=(int(h / c) + 3, int(w / c) + 3)).astype('f4'); out += a * cv2.resize(g, (int(g.shape[1] * c), int(g.shape[0] * c)), interpolation=cv2.INTER_CUBIC)[:h, :w]; a *= .5
    return out / 1.6
save = lambda name, a, q=94: Image.fromarray(np.clip(a, 0, 255).astype('u1')).save(f'{OUT}/tex/{name}', quality=q, subsampling=0)

# ───────────────────────────────────────────── fuselage
R, YC, X0, X1 = 2.9, 3.9, -25.1, 36.9; FR = .61; DOORS = [X0 + d for d in (6.30, 18.25, 37.80, 49.05)]; JOIN = [X0 + 7.45, X0 + 12.9, X0 + 23.6, X0 + 34.2, X0 + 45.2]
def skin(name, x0, x1, th0, th1, W, H, work=False):
    """th: angle from crown, + is the left (camera) side. Rows run th0 → th1 from the top."""
    sx, sy = W / (x1 - x0), H / ((th1 - th0) * R); px = lambda x: (np.asarray(x) - x0) * sx; py = lambda th: (np.asarray(th) - th0) * R * sy; X = x0 + (np.arange(W) + .5) / sx; TH = th0 + (np.arange(H) + .5) / (R * sy)
    base = np.array([226, 227, 219], 'f4'); col = np.ones((H, W, 3), 'f4') * base; rough = np.full((H, W), .33, 'f4'); hgt = np.zeros((H, W), 'f4')
    big = noise(H, W, 1.3 * sx, 4, 1); fine = noise(H, W, .09 * sx, 3, 2); col += (big * 2.6)[..., None] * [1, 1, .9] + (fine * .9)[..., None]; rough += big * .018 + fine * .022
    ss = np.random.default_rng(5); im = Image.new('L', (W, H), 0); dr = ImageDraw.Draw(im); im2 = Image.new('L', (W, H), 0); d2 = ImageDraw.Draw(im2)
    # Each section was sprayed separately: slightly different batches of primer.
    E = [X0 + 1.18] + JOIN + [X1 - 6]; tone = np.zeros(W, 'f4'); tb = np.zeros(W, 'f4')
    for i, e in enumerate(E): k = 1 / (1 + np.exp(-(X - e) * 60)); tone += k * ss.normal() * 3.2; tb += k * ss.normal() * 2.4
    col += (tone - tone.mean())[None, :, None]; col[..., 2] += (tb - tb.mean())[None]
    # Hand-sanded and spot-primed patches along the joints and around fasteners.
    pat = np.zeros((H, W), 'f4')
    for x in JOIN:
        for s in (-1, 1):
            q = px(x); w = .17 * sx + noise(H, 4, .5 * sy, 3, int(x * 10) % 97 + s)[:, :1] * .02 * sx; m = np.clip((w - np.abs(np.arange(W)[None] - q)) / (.012 * sx), 0, 1); pat = np.maximum(pat, m)
    col = col * (1 - pat[..., None] * .8) + np.array([205, 207, 187], 'f4') * pat[..., None] * .8; rough += pat * .13; hgt += pat * .12
    # Seams: section joins, the radome line, longitudinal laps are absent on a one-piece barrel.
    seam = Image.new('L', (W, H), 0); ds = ImageDraw.Draw(seam)
    for x in JOIN: ds.line([(px(x), 0), (px(x), H)], fill=255, width=max(1, int(.0025 * sx)))
    # Fasteners: every frame carries pairs of flush heads, joins carry six dense rows.
    f_r = .0052; fast = []; ths = np.arange(-np.pi, np.pi, .076 / R)
    skip = lambda x, th: any(abs(x - d) < .62 for d in DOORS) and abs(th) > np.arccos(min(1, (.52 + 1.08) / R)) and abs(th) < np.arccos((.52 - 1.08) / R)
    for x in np.arange(X0 + 1.6, X1 - 1, FR):
        if min(abs(x - j) for j in JOIN) < .3: continue
        for dx in (-.014, .014): fast.append(np.stack([np.full(len(ths), x + dx), ths + (.013 if dx > 0 else 0)], 1))
    for x in JOIN:
        for k, dx in enumerate((-.135, -.095, -.05, .05, .095, .135)): t = np.arange(-np.pi, np.pi, .034 / R); fast.append(np.stack([np.full(len(t), x + dx), t + (k % 2) * .017 / R], 1))
    for d in DOORS:
        for s in (-1, 1):
            a, b = np.arccos((.52 + 1.09) / R), np.arccos((.52 - 1.09) / R); t = np.arange(a, b, .05 / R)
            for dx in (-.64, .64, -.67, .67): fast.append(np.stack([np.full(len(t), d + dx), s * t], 1))
            for th in (a, b, a - .03 / R, b + .03 / R): xs = np.arange(d - .64, d + .64, .05); fast.append(np.stack([xs, np.full(len(xs), s * th)], 1))
    # Stringer clips: sparse rows between frames at the window belt.
    for s in (-1, 1):
        for yy in (.72 + .33, .72 - .33): th = s * np.arccos(yy / R); xs = np.arange(X0 + 8, X0 + 48, .122); fast.append(np.stack([xs, np.full(len(xs), th)], 1))
    P = np.concatenate(fast); P = P[(P[:, 0] > x0 - .02) & (P[:, 0] < x1 + .02) & (P[:, 1] > th0 - .02) & (P[:, 1] < th1 + .02)]; P = P[[not skip(*p) for p in P]]
    if work: P = P[~((np.abs(P[:, 0] + 14.6) < .9) & (np.abs(YC + R * np.cos(P[:, 1]) - 2.92) < .40))]
    ff = np.random.default_rng(3); q = np.stack([px(P[:, 0]), py(P[:, 1])], 1); r = f_r * sx; S = 8 if r < 3 else 4; shade = ff.normal(size=len(q)) * .5 + .5; pr = int(np.ceil(r * 2.6)) + 1; yy, xx = np.mgrid[-pr:pr + 1, -pr:pr + 1]
    fc = np.zeros((H, W), 'f4'); fh = np.zeros((H, W), 'f4'); fp = np.zeros((H, W), 'f4')
    for (cx, cy), sh in zip(q, shade):
        ix, iy = int(round(cx)), int(round(cy))
        if ix < pr or iy < pr or ix >= W - pr or iy >= H - pr: continue
        d = np.hypot(xx + ix - cx + .5, yy + iy - cy + .5); sl = (slice(iy - pr, iy + pr + 1), slice(ix - pr, ix + pr + 1)); ring = np.clip(1 - np.abs(d - r) / max(.8, r * .22), 0, 1); disc = np.clip(r - d + .5, 0, 1); halo = np.clip((r * 2.3 - d) / (r * .5), 0, 1)
        fc[sl] = np.maximum(fc[sl], ring * (.55 + .3 * sh)); fh[sl] = np.maximum(fh[sl], disc * (.3 + .25 * sh)); fp[sl] = np.maximum(fp[sl], halo * np.clip(sh, 0, 1) * .5)
    k = min(1.0, r / 1.5); primer = np.array([196, 197, 168], 'f4'); col = col * (1 - (fp * .55 * k)[..., None]) + primer * (fp * .55 * k)[..., None]; col -= (fc * 58 * k)[..., None]; col -= (fh * 9 * k)[..., None] * [1, 1, 1.3]; rough += fp * .07 + fh * .05; hgt += fh * .35 - fc * .75
    # Access doors and drain masts, with flush screws and stencils.
    lay = Image.new('RGBA', (W, H), (0, 0, 0, 0)); dl = ImageDraw.Draw(lay); lw = max(1, int(.0028 * sx)); T = lambda y: np.arccos(np.clip((y - YC) / R, -1, 1))
    def text(x, th, s, h, fill, rot=0, font='LiberationSans-Bold'):
        if h * sy < 5: return
        f = F(h * sy, font); w = f.getlength(s); t = Image.new('RGBA', (int(w) + 6, int(h * sy * 1.4) + 4), (0, 0, 0, 0)); ImageDraw.Draw(t).text((3, 1), s, font=f, fill=fill); t = t.rotate(rot, expand=True, resample=Image.BICUBIC); lay.alpha_composite(t, (int(max(0, min(W - t.width, px(x)))), int(max(0, min(H - t.height, py(th)))))) if t.width < W and t.height < H else None
    def access(x, th, w, h, label, screws=True, rad=.05):
        a = [px(x - w / 2), py(th) - h / 2 * sy, px(x + w / 2), py(th) + h / 2 * sy]; ds.rounded_rectangle(a, rad * sx, outline=255, width=lw); n = max(3, int(w / .09)); m = max(2, int(h / .09)); o = .022
        if screws:
            pts = [(x - w / 2 + rad + i * (w - 2 * rad) / n, e * (h / 2 - o)) for i in range(n + 1) for e in (-1, 1)] + [(x + e * (w / 2 - o), -h / 2 + rad + i * (h - 2 * rad) / m) for i in range(m + 1) for e in (-1, 1)]
            for u, v in pts: c = (px(u), py(th) + v * sy); rr = .0055 * sx; dl.ellipse([c[0] - rr, c[1] - rr, c[0] + rr, c[1] + rr], fill=(152, 155, 150, 255), outline=(96, 98, 96, 255), width=max(1, int(rr * .25))); dl.line([c[0] - rr * .5, c[1], c[0] + rr * .5, c[1]], fill=(60, 60, 60, 255), width=max(1, int(rr * .3))) if rr > 2 else None
        text(x - w / 2 + .04, th - h / 2 / R + .045 / R, label, .018, (78, 82, 84, 255))
    for s in (-1, 1):
        for x, y, w, h, l in ((-23.3, 2.4, .42, .3, 'E/E ACCESS'), (-16.4, 2.05, .5, .32, 'WASTE SERVICE'), (-12.35, 2.05, .36, .3, 'POTABLE WATER'), (-9.95, 2.35, .3, .3, 'GND PWR 115V'), (-21.6, 2.9, .22, .16, 'STATIC PORT'), (-6.6, 2.4, .5, .35, 'PNEUMATIC'), (13.5, 2.2, .6, .4, 'BULK'), (22.8, 2.7, .4, .3, 'APU BLEED')): access(x, s * T(y), w, h, l)
        for x, y in ((-20.35, 3.55), (-11.4, 3.95), (15, 3.8)): c = (px(x), py(s * T(y))); rr = .045 * sx; ds.ellipse([c[0] - rr, c[1] - rr, c[0] + rr, c[1] + rr], outline=255, width=lw)
        # Cargo door outline on the right side only; left keeps plain skin.
        if s < 0: [ds.rounded_rectangle([px(a), py(s * T(1.35)), px(a + 2.7), py(s * T(3.1))] if s > 0 else [px(a), py(s * T(1.35)), px(a + 2.7), py(s * T(3.1))], .12 * sx, outline=255, width=lw) for a in (-16.2, 14.5)]
    # Work marks: frame stations in marker, inspection stamps, tape tabs, vacuum-cup shadows.
    pen = [(38, 62, 120, 215), (150, 32, 28, 215), (52, 52, 52, 210)]; mr = np.random.default_rng(12)
    for s in (-1, 1):
        for i, x in enumerate(np.arange(X0 + 1.6, X1 - 8, FR)):
            if i % 2 == 0: text(x - .06, s * T(5.02) if s > 0 else s * T(5.1), f'STA {int(round((x - X0) * 39.37)) + 100}', .019, (92, 96, 98, 225))
        for _ in range(46): x, y = mr.uniform(X0 + 3, X1 - 10), mr.uniform(1.7, 5.3); text(x, s * T(y), ['OK', '14', 'TR 7', 'QA', 'B-29', 'L/H', '#3', 'ok ✓'[:2]][mr.integers(8)], mr.uniform(.02, .035), pen[mr.integers(3)], mr.uniform(-12, 12), 'reg')
        for _ in range(26): x, y = mr.uniform(X0 + 4, X1 - 12), mr.uniform(1.8, 5.2); w, h = mr.uniform(.05, .16), .025; c = [(66, 118, 84, 235), (47, 98, 158, 235), (215, 188, 92, 235)][mr.integers(3)]; g = Image.new('RGBA', (max(2, int(w * sx)), max(2, int(h * sy))), c).rotate(mr.uniform(-20, 20) + 90 * mr.integers(2), expand=True, resample=Image.BICUBIC); X_, Y_ = int(px(x)), int(py(s * T(y))); lay.alpha_composite(g, (X_, Y_)) if 0 < X_ < W - g.width and 0 < Y_ < H - g.height else None
    if work:
        t0 = T(3.36); text(-14.34, T(3.44), 'FWD  ◄   STR 24 L', .021, (74, 80, 84, 235), font='mono'); text(-15.62, T(3.3), 'BEFORE DRILLING  VERIFY TEMPLATE SERIAL', .0125, (74, 80, 84, 235), font='mono')
        for x in np.arange(-15.5, -13.6, .22): c = (px(x), py(T(2.60))); rr = .004 * sx; dl.line([c[0], c[1] - .02 * sy, c[0], c[1] + .02 * sy], fill=(44, 72, 140, 190), width=max(1, int(.0012 * sx)))
        dl.line([px(-15.6), py(T(2.60)), px(-13.6), py(T(2.60))], fill=(44, 72, 140, 165), width=max(1, int(.0012 * sx)))
    sm = np.asarray(seam, 'f4') / 255; sm = ndi.gaussian_filter(sm, .6) if sx > 200 else sm * .75; col *= (1 - .52 * sm)[..., None]; hgt -= sm * 1.4; rough += sm * .2
    L = np.asarray(lay, 'f4'); a = L[..., 3:] / 255; col = col * (1 - a) + L[..., :3] * a; rough = rough * (1 - a[..., 0]) + .5 * a[..., 0]
    # Handling: faint smears, dust that settles below shoulder height, glove prints around the stand.
    y = YC + R * np.cos(TH); low = np.clip((3.2 - y) / 2.2, 0, 1)[:, None] ** 1.4; sme = np.clip(noise(H, W, .5 * sx, 5, 9) - .35, 0, 1); col -= (low * (3.5 + 7 * sme))[..., None] * [1, 1.02, 1.15]; rough += low * .05 + sme * .05; st = np.repeat(np.clip(noise(1, W, .03 * sx, 4, 4), 0, 2), H, 0) * np.clip(np.sin((TH - 1.57) / 1.2), 0, 1)[:, None] ** 2 * (noise(H, W, .8 * sx, 2, 14) > -.1); col -= (st * 1.4)[..., None]
    if work: hp = np.exp(-(((X + 14.6) / 2.2) ** 2)[None] - (((y - 2.9) / .7) ** 2)[:, None]); col -= (hp * np.clip(noise(H, W, .11 * sx, 3, 31), 0, 2) * 3.0)[..., None]; rough += hp * np.clip(noise(H, W, .12 * sx, 3, 33), -1, 2) * .05
    # Orange-peel of sprayed primer.
    hgt += noise(H, W, max(3, .008 * sx), 2, 8) * .05; save(f'{name}.jpg', col, 95); save(f'{name}_r.jpg', rough * 255, 92); save(f'{name}_h.jpg', 160 + hgt * 60, 95); print(name, col.reshape(-1, 3).mean(0).round(), len(q))

# ───────────────────────────────────────────── signs
class Atlas:
    def __init__(s, W, H): s.im = Image.new('RGB', (W, H), '#8a8f92'); s.W, s.H, s.x, s.y, s.h, s.map = W, H, 4, 4, 0, {}
    def put(s, name, im):
        if s.x + im.width + 4 > s.W: s.x, s.y, s.h = 4, s.y + s.h + 8, 0
        assert s.y + im.height < s.H, name; s.im.paste(im, (s.x, s.y)); s.map[name] = (s.x / s.W, 1 - (s.y + im.height) / s.H, (s.x + im.width) / s.W, 1 - s.y / s.H); s.x += im.width + 8; s.h = max(s.h, im.height)
def panel(w, h, bg): im = Image.new('RGB', (w, h), bg); return im, ImageDraw.Draw(im)
def fit(d, box, s, font, fill, anchor='mm', maxh=None):
    x0, y0, x1, y1 = box; size = maxh or (y1 - y0)
    while size > 6 and (F(size, font).getlength(s) > x1 - x0): size -= 1
    f = F(size, font); d.text(((x0 + x1) / 2 if anchor[0] == 'm' else x0, (y0 + y1) / 2), s, font=f, fill=fill, anchor=anchor)
def bars(d, x, y, w, h, fill='#111', seed=0):
    r = np.random.default_rng(seed); p = x
    while p < x + w: b = r.integers(1, 4); d.rectangle([p, y, p + b - 1, y + h], fill=fill); p += b + r.integers(1, 4)
def signs():
    A = Atlas(4096, 4096)
    im, d = panel(1600, 420, '#12324f'); d.rectangle([0, 0, 1600, 12], fill='#e2a40e'); fit(d, (60, 40, 1100, 260), 'JOB KIOSK', 'inter', '#f3f5f5', 'lm', 190); fit(d, (64, 280, 1100, 370), 'Scan badge · Load work order', 'interm', '#a9c0d2', 'lm', 66); d.rounded_rectangle([1230, 60, 1540, 360], 34, fill='#e2a40e'); fit(d, (1240, 70, 1530, 350), '14', 'inter', '#12324f', 'mm', 230); A.put('kiosk', im)
    im, d = panel(2000, 450, '#12324f'); d.rectangle([0, 0, 2000, 12], fill='#e2a40e'); fit(d, (60, 40, 1500, 280), 'TOOL CRIB', 'inter', '#f3f5f5', 'lm', 220); fit(d, (66, 300, 1500, 400), 'Check out · Check in · Every tool accounted for', 'interm', '#a9c0d2', 'lm', 62); d.rounded_rectangle([1640, 70, 1930, 380], 34, fill='#e2a40e'); fit(d, (1650, 80, 1920, 370), 'C3', 'inter', '#12324f', 'mm', 210); A.put('crib', im)
    im, d = panel(1760, 428, '#0f5c4a'); d.rectangle([0, 0, 1760, 12], fill='#f3f5f5'); fit(d, (60, 40, 1300, 280), 'QUALITY', 'inter', '#f3f5f5', 'lm', 220); fit(d, (66, 300, 1300, 390), 'Inspection request desk', 'interm', '#b7d8cd', 'lm', 68); d.ellipse([1450, 90, 1690, 330], outline='#f3f5f5', width=18); d.line([1505, 215, 1555, 265, 1640, 160], fill='#f3f5f5', width=24, joint='curve'); A.put('quality', im)
    for i, (n, t, s) in enumerate((('4', 'FORWARD JOIN', 'LINE 29 · 787-9'), ('5', 'STAND 14', 'FORWARD FUSELAGE L/H'), ('6', 'WING BODY JOIN', 'LINE 29 · 787-9'), ('7', 'AFT · EMPENNAGE', 'LINE 29 · 787-9'))): im, d = panel(1280, 400, '#12324f'); d.rectangle([0, 0, 340, 400], fill='#e2a40e'); fit(d, (20, 20, 320, 380), n, 'inter', '#12324f', 'mm', 330); fit(d, (380, 60, 1240, 230), t, 'inter', '#f5f6f6', 'lm', 150); fit(d, (384, 250, 1240, 340), s, 'interm', '#a9c0d2', 'lm', 66); A.put(f'pos{i}', im)
    im, d = panel(1650, 300, '#17191b'); [d.polygon([(a, 0), (a + 40, 0), (a - 20, 300), (a - 60, 300)], fill='#e2a40e') for a in range(20, 240, 80)]; d.rectangle([250, 0, 1650, 300], fill='#17191b'); fit(d, (300, 30, 1100, 270), 'STAND 14', 'inter', '#f1b41a', 'lm', 210); fit(d, (1130, 60, 1620, 160), 'FWD FUSELAGE', 'inter', '#d9dcdc', 'lm', 60); fit(d, (1130, 160, 1620, 240), 'L/H   STA 420–560', 'interm', '#a4aaac', 'lm', 46); A.put('stand14', im)
    im, d = panel(1000, 250, '#e9eaea'); d.rectangle([6, 6, 993, 243], outline='#16181a', width=6); fit(d, (40, 24, 960, 130), 'MAX LOAD  600 kg', 'inter', '#16181a', 'mm', 92); fit(d, (40, 140, 960, 226), '4 PERSONS · LOCK CASTERS BEFORE USE', 'interm', '#26292b', 'mm', 46); A.put('load', im)
    im, d = panel(1360, 340, '#e2a40e'); fit(d, (40, 10, 1320, 330), '18.1 t', 'inter', '#15171a', 'mm', 280); A.put('crane', im)
    im, d = panel(480, 240, '#0c7a3d'); fit(d, (190, 20, 460, 220), 'EXIT', 'inter', '#fff', 'mm', 130); d.ellipse([92, 38, 124, 70], fill='#fff'); d.line([(108, 78), (90, 130), (120, 165), (98, 205)], fill='#fff', width=18, joint='curve'); d.line([(90, 130), (62, 170), (40, 172)], fill='#fff', width=17, joint='curve'); d.line([(104, 88), (140, 112), (152, 96)], fill='#fff', width=13, joint='curve'); A.put('exit', im)
    im, d = panel(2000, 200, '#222a30'); fit(d, (60, 20, 1940, 180), 'FINAL ASSEMBLY   ·   SAFETY  QUALITY  DELIVERY', 'inter', '#eef1f2', 'mm', 110); A.put('hall_sign', im)
    im, d = panel(600, 68, '#e9eaea'); fit(d, (10, 6, 590, 62), 'ACCESS PANELS · L/H', 'inter', '#16181a', 'mm', 46); A.put('rack', im)
    parts = ['BACB30VM8-6', 'BACC30BL8', 'BMS5-95 CL B', 'HL11VAZ8-7', 'BIT SET 100°', 'WASHER #10', 'CLECO 3/16', 'SHIM .020']
    for i, p in enumerate(parts): im, d = panel(420, 150, '#eceae2'); d.rectangle([2, 2, 417, 147], outline='#8b8b86', width=2); fit(d, (12, 8, 408, 62), p, 'inter', '#16181a', 'lm', 46); bars(d, 14, 72, 250, 60, seed=i); fit(d, (280, 70, 410, 134), f'C3-{i + 11}', 'mono', '#16181a', 'mm', 40); A.put(f'label{i}', im)
    for n, c, t in (('fod', '#1b4e92', 'FOD'), ('waste', '#c98c10', 'WIPES')): im, d = panel(300, 300, c); d.ellipse([20, 20, 280, 280], outline='#fff', width=12); fit(d, (40, 90, 260, 210), t, 'inter', '#fff', 'mm', 96); A.put(n, im)
    im, d = panel(480, 330, '#f3f3f1'); d.rectangle([0, 0, 480, 110], fill='#b5201c'); fit(d, (20, 10, 460, 100), 'DANGER', 'inter', '#fff', 'mm', 84); fit(d, (20, 130, 460, 220), '480 VOLTS', 'inter', '#16181a', 'mm', 76); fit(d, (20, 230, 460, 310), 'KEEP CLEAR 36 IN', 'interm', '#16181a', 'mm', 44); A.put('danger', im)
    # Information stands along the aisle.
    im, d = panel(744, 1008, '#f4f4f1'); d.rectangle([0, 0, 744, 150], fill='#0f5c4a'); fit(d, (40, 20, 700, 130), 'SAFETY FIRST', 'inter', '#fff', 'lm', 88); y = 190
    for t, c in (('Safety glasses required', '#1d5ea8'), ('Gloves when drilling', '#1d5ea8'), ('Hearing protection zone', '#1d5ea8'), ('Keep walkway clear', '#d39b12'), ('Account for every tool', '#d39b12')): d.ellipse([44, y, 148, y + 104], fill=c); d.ellipse([72, y + 28, 120, y + 76], outline='#fff', width=9); fit(d, (180, y + 16, 720, y + 88), t, 'interm', '#23282b', 'lm', 46); y += 132
    fit(d, (44, 870, 700, 970), 'Days since last injury   214', 'inter', '#0f5c4a', 'lm', 48); A.put('safety', im)
    im, d = panel(744, 1008, '#f4f4f1'); d.rectangle([0, 0, 744, 150], fill='#12324f'); fit(d, (40, 20, 700, 130), 'STAND 14 TODAY', 'inter', '#fff', 'lm', 80); r = np.random.default_rng(2)
    for i, t in enumerate(('Safety', 'Quality', 'Delivery', 'Cost')):
        y = 180 + i * 200; d.rectangle([40, y, 704, y + 180], outline='#aab0b2', width=3); fit(d, (56, y + 8, 300, y + 54), t, 'inter', '#23282b', 'lm', 38); v = 60 + np.cumsum(r.normal(size=14)) * 9; p = [(64 + j * 46, y + 165 - np.clip(q, 5, 100)) for j, q in enumerate(v)]; d.line(p, fill=['#1c7d4e', '#1d5ea8', '#c98c10', '#a82b25'][i], width=7, joint='curve'); [d.rectangle([64 + j * 46 - 9, y + 168, 64 + j * 46 + 9, y + 174], fill='#1c7d4e' if r.random() < .88 else '#c0392b') for j in range(14)]
    A.put('standards', im)
    # Shadow board: black foam, yellow recesses, printed labels under every tool.
    W, H = 1176, 1296; im, d = panel(W, H, '#d9a514'); f = Image.new('L', (W, H), 255); g = ImageDraw.Draw(f); d.rectangle([0, 0, W, H], fill='#1f2123'); mz = lambda z: (9.31 - z) / 1.02 * W - 0; my = lambda y: (2.0 - y) / 1.1 * H; m = W / 1.0; Y = '#dfae1c'
    def px2(z, y): return W - (z - 8.31) / .98 * W, (1.99 - y) / 1.08 * H        # board seen from the room: +z is to the left
    def slot(z, y, w, h, rr=.012, rot=0): cx, cy = px2(z, y); s = Image.new('RGBA', (int(w * m) + 4, int(h * m) + 4), (0, 0, 0, 0)); ImageDraw.Draw(s).rounded_rectangle([1, 1, w * m, h * m], rr * m, fill=Y); s = s.rotate(rot, expand=True, resample=Image.BICUBIC); im.paste(s, (int(cx - s.width / 2), int(cy - s.height / 2)), s)
    for i in range(6): slot(9.22 - i * .048, 1.76 + i * .012, .03, .25 - .018 * i, .014, -3.4)
    for i in range(5): slot(9.2 - i * .052, 1.34, .034, .24, .015)
    slot(8.8, 1.62, .33, .055, .02); slot(8.8, 1.62, .06, .085, .03); slot(8.55, 1.30, .2, .16, .016)
    for z, y, w, h in ((8.9, 1.08, .3, .05), (8.55, 1.06, .2, .09), (9.08, 1.08, .1, .1), (8.5, 1.84, .16, .11)): slot(z, y, w, h)
    for z, y, t in ((9.1, 1.945, 'WRENCH SET'), (9.1, 1.165, 'DRIVERS'), (8.8, 1.525, 'TORQUE WRENCH  TW-14'), (8.55, 1.185, 'BIT CASE  B-07'), (8.9, 1.03, 'CALIPER'), (8.5, 1.765, 'MIRROR')): cx, cy = px2(z, y); f_ = F(25, 'inter'); w = f_.getlength(t); d.rectangle([cx - w / 2 - 9, cy - 17, cx + w / 2 + 9, cy + 17], fill='#eceae2'); d.text((cx, cy), t, font=f_, fill='#16181a', anchor='mm')
    a = np.asarray(im, 'f4') + noise(H, W, 6, 2, 3)[..., None] * 3; A.put('shadow', Image.fromarray(np.clip(a, 0, 255).astype('u1')))
    A.im.save(f'{OUT}/tex/signs.png'); return A.map
def screens():
    A = Atlas(2048, 1024)
    for i in range(4):
        im, d = panel(960, 552 if False else 480, '#0f1a24'); d.rectangle([0, 0, 960, 44], fill='#1a4f86'); d.text((16, 22), ['Work order 29-14-0381', 'Install plan', 'Model viewer — Section 41', 'Parts status'][i], font=F(24, 'inter'), fill='#e8f0f6', anchor='lm'); r = np.random.default_rng(i)
        if i % 2 == 0:
            d.rectangle([20, 64, 600, 460], fill='#dfe5e8'); c = (310, 262)
            for k in range(14): a = k * 14; d.ellipse([c[0] - 230 + a, c[1] - 160 + a * .5, c[0] + 230 - a, c[1] + 160 - a * .5], outline=['#4b6a80', '#7f97a6'][k % 2], width=2)
            for k in range(-5, 6): d.line([c[0] + k * 40, 92, c[0] + k * 34, 432], fill='#8aa0ad', width=2)
            for k in range(9): d.rounded_rectangle([620, 64 + k * 44, 940, 100 + k * 44], 5, fill='#1c2c39'); d.rectangle([632, 78 + k * 44, 632 + r.integers(80, 260), 86 + k * 44], fill='#8fa9ba'); d.ellipse([912, 74 + k * 44, 928, 90 + k * 44], fill='#38b26a' if k < 6 else '#d9a520')
        else:
            for k in range(11): d.rectangle([20, 60 + k * 37, 940, 92 + k * 37], fill='#16242f' if k % 2 else '#1c2c39'); [d.rectangle([34 + c * 180, 72 + k * 37, 34 + c * 180 + r.integers(50, 150), 80 + k * 37], fill='#a6bac7' if k else '#e2a40e') for c in range(5)]
        A.put(f'scr{i}', im)
    A.im.save(f'{OUT}/tex/screens.png'); return A.map
def flag():
    W, H = 2660, 1400; im, d = panel(W, H, '#b3202f'); [d.rectangle([0, (2 * i + 1) * H / 13, W, (2 * i + 2) * H / 13], fill='#eceae4') for i in range(6)]; cw, ch = W * .4, H * 7 / 13; d.rectangle([0, 0, cw, ch], fill='#25325f')
    def star(x, y, r): a = np.arange(10) * np.pi / 5 - np.pi / 2; rr = np.where(np.arange(10) % 2, r * .382, r); d.polygon(list(zip(x + rr * np.cos(a), y + rr * np.sin(a))), fill='#f3f2ee')
    for i in range(9):
        for j in range(6 if i % 2 == 0 else 5): star(cw * ((j * 2 + 1 + i % 2) / 12), ch * (i + 1) / 10, H * .0308)
    im.save(f'{OUT}/tex/flag.jpg', quality=93)
def door():
    """Passenger door plug: gap and trim, small window, handle recess, placards."""
    W, H = 1120, 2010; s = 1000.0; col = np.ones((H, W, 3), 'f4') * [225, 226, 218] + noise(H, W, 400, 4, 6)[..., None] * 2; im = Image.fromarray(np.clip(col, 0, 255).astype('u1')); d = ImageDraw.Draw(im); hg = Image.new('L', (W, H), 160); g = ImageDraw.Draw(hg); al = Image.new('L', (W, H), 0); ImageDraw.Draw(al).rounded_rectangle([4, 4, W - 5, H - 5], 130, fill=255)
    d.rounded_rectangle([4, 4, W - 5, H - 5], 130, outline='#c3c4bb', width=26); d.rounded_rectangle([28, 28, W - 29, H - 29], 112, outline='#3c4144', width=9); g.rounded_rectangle([28, 28, W - 29, H - 29], 112, outline=20, width=12); d.rounded_rectangle([39, 39, W - 40, H - 40], 104, outline='#eeefe8', width=5)
    d.rounded_rectangle([385, 440, 635, 840], 118, fill='#b7bbb5', outline='#777c7b', width=6); d.rounded_rectangle([408, 463, 612, 817], 98, fill='#b27f2b', outline='#25282a', width=10)
    d.rounded_rectangle([660, 1010, 960, 1160], 40, fill='#aeb2ad', outline='#5c6161', width=6); g.rounded_rectangle([660, 1010, 960, 1160], 40, fill=90); d.rounded_rectangle([700, 1055, 920, 1112], 24, fill='#d2d5d3', outline='#53585a', width=5)
    d.arc([600, 880, 1000, 1290], 200, 340, fill='#a22b25', width=14); d.text((800, 960), 'OPEN', font=F(34, 'inter'), fill='#a22b25', anchor='mm'); d.text((800, 1230), 'TO OPEN: PULL HANDLE\nLIFT AND ROTATE', font=F(24, 'inter'), fill='#4a4f51', anchor='mm', align='center'); d.rounded_rectangle([330, 130, 790, 230], 26, outline='#8b908f', width=5); d.text((560, 180), 'CUT HERE IN EMERGENCY', font=F(28, 'inter'), fill='#a22b25', anchor='mm')
    for y in (330, 1400, 1700): d.rounded_rectangle([440, y, 700, y + 56], 10, outline='#8b908f', width=4)
    r = np.random.default_rng(3); [d.ellipse([x - 6, y - 6, x + 6, y + 6], fill='#b3b6ac', outline='#83877f', width=2) for x in (72, W - 73) for y in range(160, H - 140, 62)]; [d.ellipse([x - 6, y - 6, x + 6, y + 6], fill='#b3b6ac', outline='#83877f', width=2) for y in (72, H - 73) for x in range(170, W - 150, 62)]
    im.putalpha(al); im.save(f'{OUT}/tex/door.png'); hg.filter(__import__('PIL.ImageFilter', fromlist=['x']).GaussianBlur(3)).save(f'{OUT}/tex/door_h.jpg')
def fin():
    """The tail arrives painted: white with a deep-blue sweep. No airline or maker marks."""
    W, H = 3000, 2200; Y, X = np.mgrid[0:H, 0:W].astype('f4'); u, v = X / W, 1 - Y / H; col = np.ones((H, W, 3), 'f4') * [232, 234, 232]
    s = v * 1.05 + .18 * np.sin(u * 3.1 + .4) - u * .62; k = lambda e, w=.0018: np.clip((s - e) / w, 0, 1)[..., None]; col = col * (1 - k(.30)) + np.array([33, 74, 132.]) * k(.30); col = col * (1 - k(.36)) + np.array([22, 47, 94.]) * k(.36); col = col * (1 - k(.255) + k(.275)) + np.array([88, 150, 196.]) * (k(.255) - k(.275)); save('fin.jpg', col + noise(H, W, 500, 4, 2)[..., None] * 1.6)
def tiles():
    """Small tiling detail maps made here so that every surface has real micro-structure."""
    n = 1024; r = np.random.default_rng(8)
    def per(beta, seed, lo=0): f = np.hypot(*np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing='ij')); f[0, 0] = 1; w = np.random.default_rng(seed).normal(size=(n, n)); a = np.fft.ifft2(np.fft.fft2(w) * f ** (-beta) * (f > lo)).real; return (a / a.std()).astype('f4')
    a = per(1.4, 1); g = per(.7, 2, 30); q = np.clip(per(1.1, 3, 6) - 1.6, 0, 2); save('t_paint.jpg', np.stack([128 + a * 9 + g * 3, 128 + a * 14 + g * 9, np.clip(q * 200, 0, 255)], -1)); h = g * .5 + per(1.0, 9, 60) * .5; save('t_paint_h.jpg', 128 + h * 22)
    f = np.hypot(*np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n * .02, indexing='ij')); f[0, 0] = 1; w = np.fft.ifft2(np.fft.fft2(r.normal(size=(n, n))) * (np.abs(f) > 8) * f ** -.7).real; w = (w / w.std()).astype('f4'); save('t_metal.jpg', np.stack([128 + a * 10 + w * 4, 128 + a * 13 + w * 12, 128 + 0 * a], -1)); save('t_metal_h.jpg', 128 + w * 20)
    p = per(.35, 5, 80); save('t_plastic.jpg', np.stack([128 + a * 3, 128 + a * 5 + p * 7, 128 + 0 * a], -1)); save('t_plastic_h.jpg', 128 + p * 26); c = per(1.7, 6); d = per(1.2, 7, 5); save('t_concrete.jpg', np.stack([128 + c * 9 + d * 5, 128 + c * 16 + d * 9, np.clip((per(1.0, 10, 20) - 2.2) * 200, 0, 255)], -1)); save('t_concrete_h.jpg', 128 + d * 12 + g * 5)
    y, x = np.mgrid[0:n, 0:n] / n; gh = np.zeros((n, n)); ga = np.zeros((n, n))      # punched anti-slip planks: raised dimples and drain holes
    for i in range(6):
        for j in range(6): cx, cy = (j + .5 + .5 * (i % 2)) / 6 % 1, (i + .5) / 6; dx, dy = np.abs(x - cx), np.abs(y - cy); dd = np.hypot(np.minimum(dx, 1 - dx), np.minimum(dy, 1 - dy)); big = (i + j) % 2 == 0; rr = .042 if big else .022; ga = np.maximum(ga, np.clip((rr - dd) / .003, 0, 1)); gh = np.maximum(gh, np.clip((rr + .022 - dd) / .02, 0, 1) * (1 - np.clip((rr - dd) / .004, 0, 1)))
    save('t_grating.jpg', np.stack([(128 + a * 8 + gh * 34) * (1 - ga * .86), 128 + a * 10 - gh * 26 + ga * 60, 128 + 0 * a], -1)); save('t_grating_h.jpg', 110 + gh * 110 - ga * 100 + g * 3)
    co = (np.sin(x * 2 * np.pi * 12) * 2.2).clip(-1, 1); save('t_corrugated.jpg', np.stack([128 + a * 5 - (co < -.8) * 6, 128 + a * 9, 128 + 0 * a], -1)); save('t_corrugated_h.jpg', 128 + co * 90)
    k = np.clip(per(1.0, 12, 12), -2, 2); save('t_rubber.jpg', np.stack([128 + a * 12, 128 + a * 8 + k * 5, 128 + 0 * a], -1)); save('t_rubber_h.jpg', 128 + (np.sin(x * 2 * np.pi * 40) * np.sin(y * 2 * np.pi * 40) > .1) * 40 + k * 8)
go = lambda n: only is None or n in only
if go('signs'): json.dump({**signs(), **screens()}, open(f'{OUT}/signs.json', 'w'))
if go('flag'): flag()
if go('door'): door(); fin()
if go('tiles'): tiles()
if go('skin'): skin('skin', X0, X1, -np.pi, np.pi, 8192, 2410)
if go('work'): skin('skin_work', -20.2, -9.6, np.arccos((5.45 - YC) / R), np.arccos((1.25 - YC) / R), 8192, 3835, True)
