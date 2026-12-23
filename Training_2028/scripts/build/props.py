"""Hand tools, carried parts and everything that changes on the aircraft during a study.

    python props.py /opt/work/set      → props.npz (same layout as set.npz; zone = prop name) + tex/labels.png

Each tool's origin is on its working axis, +Z is the working direction and +Y is up, so a bit still
lands on its hole. Sizes follow the grip-to-tip lengths in core/poses.js.
"""
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFont
from kit import Kit, rotX, rotY, rotZ, unit
D = sys.argv[1]; K = Kit(); X, Y, Z = np.eye(3); rng = np.random.default_rng(5)
YC, RF = 3.9, 2.9
FNT = lambda s, b=True: ImageFont.truetype('/usr/share/fonts/truetype/' + ('dejavu/DejaVuSans-Bold.ttf' if b else 'dejavu/DejaVuSans.ttf'), s)
try: ImageFont.truetype('/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', 10); FNT = lambda s, b=True: ImageFont.truetype('/usr/share/fonts/truetype/liberation/LiberationSans-%s.ttf' % ('Bold' if b else 'Regular'), s)
except OSError: pass
# ------------------------------------------------------------------ label sheet (1024², cells in pixels)
SS = 2; IMG = Image.new('RGB', (1024 * SS, 1024 * SS), '#d9d9d2'); CELL = {}
class Sheet:
    """Draws in the 1024 grid at twice the resolution."""
    d = ImageDraw.Draw(IMG)
    def __getattr__(s, name): return lambda xy, *a, **k: getattr(s.d, name)([v * SS for v in xy], *a, **{**k, **({'width': k['width'] * SS} if 'width' in k else {})})
    def text(s, xy, t, **k): s.d.text((xy[0] * SS, xy[1] * SS), t, **k)
G = Sheet(); F0 = FNT; FNT = lambda s, b=True: F0(s * SS, b); HAND = lambda s: ImageFont.truetype('/usr/share/fonts/truetype/breip/Breip.ttf', s * SS)
def cell(name, x, y, w, h, bg, draw): G.rectangle([x, y, x + w - 1, y + h - 1], fill=bg); draw(x, y, w, h); CELL[name] = ((x / 1024, 1 - (y + h) / 1024), ((x + w) / 1024, 1 - y / 1024))
def asset(model, num, col):
    def f(x, y, w, h):
        G.rectangle([x, y, x + w, y + h], fill=col); G.rectangle([x + 5, y + 5, x + w - 6, y + h - 6], fill='#e2e1d8'); G.text((x + 16, y + 12), model, fill='#1b2023', font=FNT(38)); G.text((x + 16, y + 62), num, fill='#1b2023', font=FNT(30, False)); r = np.random.default_rng(len(num) + ord(num[-1])); q = x + w - 178
        while q < x + w - 20: t = int(r.integers(2, 6)); G.rectangle([q, y + 18, q + t - 1, y + h - 24], fill='#15191b'); q += t + int(r.integers(2, 5))
    return f
cell('drill', 0, 0, 448, 112, '#d9d9d2', asset('AIR DRILL', 'AT-1402   2700 RPM', '#17435e')); cell('driver', 0, 120, 448, 112, '#d9d9d2', asset('DRIVER', 'AT-3156   18 V', '#8a6a10')); cell('seal', 0, 240, 448, 112, '#d9d9d2', asset('SEALANT B-2', 'LOT 212   EXP 06/28', '#3b4043'))
def card(title, rows, col):
    def f(x, y, w, h):
        G.rectangle([x, y, x + w, y + 46], fill=col); G.text((x + 12, y + 6), title, fill='#ffffff', font=FNT(30))
        for i, r in enumerate(rows): G.text((x + 12, y + 56 + i * 30), r, fill='#22272a', font=FNT(23, i == 0))
    return f
cell('hikit', 480, 0, 400, 150, '#f1f0e8', card('KIT  HL-06', ['HI-LOK HL18PB8-6', 'QTY 12   STAND 14'], '#b57f06')); cell('boltkit', 480, 160, 400, 150, '#f1f0e8', card('KIT  BP-08', ['BOLT NAS1581C4', 'QTY 16   STAND 14'], '#1d7034')); cell('bits', 480, 320, 400, 150, '#f1f0e8', card('DRILL BITS', ['1/4 IN  COBALT', 'CAL DUE 03/28'], '#33424c')); cell('oversize', 480, 480, 400, 150, '#f1f0e8', card('OVERSIZE  +1/64', ['REAMER + HL19-8-6', 'REWORK ONLY'], '#9d1f18'))
def tag(kind):
    """Inspection label: white vinyl, printed form, filled in by hand and stamped."""
    def f(x, y, w, h):
        bad = kind == 'reject'; c = '#a3241d' if bad else '#17633f'; ink = '#23315f'; G.rectangle([x, y, x + w, y + h], fill='#eef0ec'); G.rectangle([x + 3, y + 3, x + w - 4, y + h - 4], outline=c, width=2); G.rectangle([x + 8, y + 8, x + 118, y + h - 9], fill=c); q = (x + 63, y + h / 2 - 8)
        if bad: G.line([q[0] - 30, q[1] - 30, q[0] + 30, q[1] + 30], fill='#f4f1ee', width=15); G.line([q[0] - 30, q[1] + 30, q[0] + 30, q[1] - 30], fill='#f4f1ee', width=15)
        else: G.line([q[0] - 34, q[1] + 2, q[0] - 10, q[1] + 27, q[0] + 36, q[1] - 30], fill='#f4f1ee', width=15, joint='curve')
        G.text((x + 63, y + h - 32), 'QUALITY', fill='#f4f1ee', font=FNT(19), anchor='mm'); G.text((x + 130, y + 12), {'reject': 'REJECT', 'final': 'FINAL OK', 'accept': 'IPI OK'}[kind], fill=c, font=FNT(54))
        for k, (n, v) in enumerate((('ORDER', '29-14-0381'), ('NOTE' if bad else 'INSP.', 'see NCR' if bad else 'M.R.'))): Y = y + 96 + k * 34; G.text((x + 131, Y - 11), n, fill='#4c5356', font=FNT(12, False)); G.line([x + 178, Y + 4, x + 340, Y + 4], fill='#8c9294', width=1); G.text((x + 183, Y - 25), v, fill=ink, font=HAND(27))
        m = (x + w - 58, y + h - 50); G.ellipse([m[0] - 38, m[1] - 38, m[0] + 38, m[1] + 38], outline=c, width=4); G.ellipse([m[0] - 31, m[1] - 31, m[0] + 31, m[1] + 31], outline=c, width=1); G.text((m[0], m[1] - 9), 'QA', fill=c, font=FNT(20), anchor='mm'); G.text((m[0], m[1] + 13), '27', fill=c, font=FNT(24), anchor='mm')
    return f
for i, k in enumerate(('accept', 'final', 'reject')): cell('tag_' + k, 0, 380 + i * 168, 460, 160, '#ffffff', tag(k))
def tot(x, y, w, h): G.text((x + 14, y + 8), 'STAND 14', fill='#ffffff', font=FNT(52)); G.text((x + 14, y + 66), 'TOOL CONTROL  T-14-02', fill='#dfe6ee', font=FNT(28, False))
cell('tote', 480, 640, 420, 110, '#173e6c', tot); IMG.save(f'{D}/tex/labels.png')
def wrapped(name, r, z0, z1, a0, a1, y=0.0, n=14):
    """A decal bent round a barrel along Z."""
    (u0, v0), (u1, v1) = CELL[name]; a = np.linspace(a0, a1, n); z = np.array([z0, z1]); P = np.stack([np.stack([r * np.cos(a), y + r * np.sin(a), np.full(n, k)], -1) for k in z]); uv = np.stack(np.broadcast_arrays(np.array([u0, u1])[:, None], np.linspace(v0, v1, n)[None]), -1) if z0 < z1 or 1 else None; N = np.stack([np.cos(a), np.sin(a), 0 * a], -1); V = P.reshape(-1, 3); i = np.arange(n - 1); T = np.concatenate([np.stack([i, i + 1, i + n], 1), np.stack([i + 1, i + n + 1, i + n], 1)]); e = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fl = (e * np.r_[N, N][T].mean(1)).sum(1) < 0; T[fl] = T[fl][:, ::-1]; K.add('labels', V, np.r_[N, N], T, uv.reshape(-1, 2))
def knurl(mat, r, z0, z1, n=10, y=0.0, d=.0009, seg=28):
    p = [(0.001, z0), (r - d, z0)]
    for i in range(n): a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n; w = b - a; p += [(r - d, a + w * .1), (r, a + w * .25), (r, a + w * .75), (r - d, a + w * .9)]
    K.lathe(mat, p + [(r - d, z1), (0.001, z1)], (0, y, 0), Z, seg, .5)
def lz(mat, p, y=0.0, seg=36, x=0.0): K.lathe(mat, p, (x, y, 0), Z, seg)
def fist(mat, top, bot, w=.0165, d=.0215, z0=-.043, tilt=.16, n=14, swell=.0022, grooves=0):
    """Pistol grip: palm swell behind, finger scallops in front, toe flare."""
    S = []; y = np.linspace(top, bot, n)
    for i, k in enumerate(y):
        u = i / (n - 1); z = z0 + (k + .03) * tilt; f = 1 + .10 * np.sin(np.pi * u) + .16 * max(0, u - .86) / .14 * .6; S.append(((0, k, z - swell * np.sin(np.pi * min(1, u * 1.4))), X, Z, w * f * (1 - .06 * np.exp(-((u - .1) / .1) ** 2)), d * f, 2.7))
    K.loft(mat, S, 32)
    if grooves:
        for i in range(grooves): k = top + (bot - top) * (.16 + .7 * i / (grooves - 1)); z = z0 + (k + .03) * tilt; [K.box(mat, (s * (w * 1.075), k, z + .001), (.0022, .0042, d * 1.15), .001) for s in (-1, 1)]
def screw(c, n, r=.0032, m='tool_steel'): K.lathe(m, [(r, -.001), (r, .0009), (r * .62, .0012), (r * .55, .0002), (.0003, .0002)], c, n, 10)
# ------------------------------------------------------------------ pneumatic drill
def drill():
    K.zone = 'drill'
    lz('cast_alu', [(.001, -.094), (.016, -.094), (.0235, -.0905), (.0275, -.084), (.0288, -.072), (.0288, -.058), (.0302, -.056), (.0302, .046), (.0290, .049), (.0290, .055), (.0302, .058), (.0296, .078), (.0268, .098), (.0232, .112), (.0205, .121), (.0185, .126), (.0185, .137), (.0165, .139), (.001, .139)])
    knurl('tool_steel', .0197, .1225, .134, 6)
    for a in np.arange(6) * np.pi / 3 + .3: screw((.0218 * np.cos(a), .0218 * np.sin(a), -.0925), -Z, .0026)
    for s in (-1, 1):
        for k in range(6): K.box('bore', (s * .0296, .004 + .0052 * (k - 2.5) * 1.0, -.036), (.003, .0021, .022), .0008, rotZ(0))
        wrapped('drill', .03045, .050, -.018, -.30, .30) if s > 0 else wrapped('drill', .03045, -.018, .050, np.pi + .30, np.pi - .30)
    K.loft('cast_alu', [((0, -.020, -.040), X, Z, .0180, .034, 2.6), ((0, -.030, -.0415), X, Z, .0166, .0275, 2.6), ((0, -.040, -.0435), X, Z, .0160, .0230, 2.7), ((0, -.047, -.0445), X, Z, .0166, .0218, 2.7)], 32)
    fist('grip', -.043, -.142, .0166, .0212, -.0428, .16, 16, grooves=6)
    # Trigger with its guard web, exhaust muffler, swivel and hose fitting.
    K.loft('tool_steel', [((0, -.0425, -.0165), X, Z, .0052, .0066, 3), ((0, -.052, -.0125), X, Z, .0056, .0060, 3), ((0, -.063, -.0142), X, Z, .0056, .0055, 3), ((0, -.069, -.0195), X, Z, .0050, .0045, 3)], 18)
    K.loft('cast_alu', [((0, -.140, -.0602), X, Z, .0180, .0240, 2.8), ((0, -.1445, -.0610), X, Z, .0188, .0250, 2.8), ((0, -.1555, -.0625), X, Z, .0184, .0244, 2.8), ((0, -.158, -.0628), X, Z, .0165, .0225, 2.8)], 32)
    K.push(t=(0, -.158, -.0615)); K.bolt('tool_steel', (0, 0, 0), -Y, .0092, .011); K.lathe('chrome', [(.0072, 0), (.0072, -.013), (.0098, -.0145), (.0098, -.026), (.0085, -.0275), (.0085, -.032), (.0068, -.034), (.0068, -.040), (.001, -.040)], (0, 0, 0), Y, 20); K.pop()
    for q in (-.012, 0, .012): K.box('bore', (0, -.150, -.0625 + .0247 + .0002), (.018, .0016, .001), .0003) if q == 0 else None
    K.zone = 'drill_spin'
    lz('tool_steel', [(.001, .134), (.0125, .134), (.0168, .1365), (.0175, .139), (.0175, .150), (.0166, .1515), (.0166, .153), (.001, .153)], seg=30); knurl('tool_steel', .0186, .153, .172, 12, seg=40)
    lz('chrome', [(.001, .172), (.0172, .172), (.0168, .176), (.0098, .1905), (.0086, .192), (.001, .192)], seg=30)
    for a in np.arange(3) * 2 * np.pi / 3: K.box('tool_steel', (.0052 * np.cos(a), .0052 * np.sin(a), .1925), (.0050, .0042, .0075), .0008, rotZ(a)); K.lathe('bore', [(.0021, -.001), (.0021, .001), (.0003, .001)], (.0174 * np.cos(a + 1), .0174 * np.sin(a + 1), .1445), (np.cos(a + 1), np.sin(a + 1), 0), 12)
    twist(.190, .300, .0033, .004)
def twist(z0, z1, r, tip, turns=5.2):
    """A two-flute jobber bit."""
    na, nz = 28, 90; z = np.linspace(z0, z1, nz); shank = z0 + (z1 - z0) * .22; a = np.linspace(0, 2 * np.pi, na + 1); P = np.zeros((nz, na + 1, 3))
    for i, k in enumerate(z): f = np.clip((k - shank) / .006, 0, 1); c = np.minimum(np.abs(np.mod(a, np.pi) - np.pi / 2) / .72, 1); q = r * (1 - f * .52 * (1 - c ** 2)); q = q * np.clip((z1 - k) / tip + .02, 0, 1); w = a + turns * 2 * np.pi * (k - z0) / (z1 - z0); P[i] = np.stack([q * np.cos(w), q * np.sin(w), np.full(na + 1, k)], -1)
    K.grid('hss', P)
# ------------------------------------------------------------------ cordless driver
def driver():
    K.zone = 'driver'
    lz('tool_gray', [(.001, -.088), (.020, -.088), (.0265, -.085), (.0295, -.079), (.0305, -.070), (.0305, -.052), (.0298, -.050), (.001, -.050)]); lz('tool_yellow', [(.001, -.050), (.0312, -.050), (.0318, -.046), (.0318, .040), (.0310, .046), (.001, .046)]); lz('tool_gray', [(.001, .046), (.0312, .046), (.0305, .062), (.0282, .074), (.001, .074)]); knurl('grip', .0278, .074, .101, 9); lz('tool_steel', [(.001, .101), (.0225, .101), (.0205, .106), (.0125, .112), (.0118, .131), (.0132, .133), (.0132, .149), (.0118, .151), (.001, .151)], seg=30)
    lz('tool_steel', [(.001, .15), (.0037, .15), (.0037, .245), (.0031, .249), (.0031, .262), (.0009, .270), (.001, .270)], seg=6)
    for s in (-1, 1): [K.box('bore', (s * .0290, .0055 * (k - 2), -.069), (.004, .0022, .015), .0008) for k in range(5)]; wrapped('driver', .03195, .034, -.040, -.32, .32) if s > 0 else wrapped('driver', .03195, -.040, .034, np.pi + .32, np.pi - .32); screw((s * .0245, -.017, .030), (s, 0, 0)); screw((s * .0245, -.017, -.030), (s, 0, 0))
    K.loft('tool_yellow', [((0, -.020, -.036), X, Z, .0195, .038, 2.6), ((0, -.034, -.040), X, Z, .0178, .0285, 2.6), ((0, -.046, -.043), X, Z, .0170, .0235, 2.7)], 32); fist('grip', -.043, -.140, .0170, .0218, -.0415, .14, 16, grooves=6)
    K.loft('tool_red', [((0, -.041, -.0125), X, Z, .0068, .0075, 3), ((0, -.052, -.0085), X, Z, .0072, .0066, 3), ((0, -.064, -.0125), X, Z, .0068, .0060, 3)], 18)
    K.loft('tool_gray', [((0, -.138, -.052), X, Z, .0205, .0290, 3), ((0, -.146, -.046), X, Z, .0300, .0440, 4), ((0, -.152, -.044), X, Z, .0325, .0480, 5), ((0, -.158, -.044), X, Z, .0325, .0480, 5)], 36); K.box('tool_gray', (0, -.172, -.044), (.063, .026, .092), .006); K.box('tool_yellow', (0, -.1725, -.044), (.0645, .009, .0935), .003); [K.box('led_green', (-.012 + .008 * i, -.1495, .0008), (.0045, .003, .002), .0006) for i in range(3)]
# ------------------------------------------------------------------ ratchet with socket (Hi-Lok collars)
def wrench():
    K.zone = 'wrench'
    lz('chrome', [(.001, -.0155), (.0165, -.0155), (.0186, -.0135), (.0190, -.010), (.0190, .009), (.0178, .012), (.001, .012)], seg=36); lz('tool_steel', [(.001, -.0190), (.0095, -.0190), (.0110, -.0178), (.0110, -.0150), (.001, -.0150)], seg=6)
    lz('chrome', [(.001, .012), (.0088, .012), (.0088, .083), (.0112, .087), (.0118, .090), (.0118, .118), (.001, .118)], seg=30); knurl('chrome', .0100, .030, .046, 7); lz('chrome', [(.001, .117), (.0128, .117), (.0132, .1185), (.0132, .148), (.0126, .150), (.0082, .150), (.0078, .138), (.001, .138)], seg=30)
    K.loft('chrome', [((0, -.010, 0), X, Z, .0150, .0095, 2.4), ((0, -.022, 0), X, Z, .0098, .0078, 2.4), ((0, -.034, 0), X, Z, .0086, .0074, 2.2), ((0, -.052, 0), X, Z, .0086, .0074, 2.2)], 24); K.loft('tool_red', [((0, y, 0), X, Z, a, b, 2.5) for y, a, b in ((-.040, .0100, .0090), (-.044, .0128, .0112), (-.060, .0140, .0124), (-.085, .0148, .0130), (-.110, .0142, .0126), (-.128, .0150, .0132), (-.134, .0140, .0122), (-.137, .0095, .0085))], 28)
    [K.loft('grip', [((0, y, 0), X, Z, a, b, 2.5) for y, a, b in ((q, .0143, .0127), (q - .002, .0154, .0137), (q - .007, .0154, .0137), (q - .009, .0143, .0127))], 28) for q in (-.054, -.068, -.082, -.096, -.110)]; K.box('tool_steel', (.004, .0205, -.002), (.010, .006, .010), .002)
# ------------------------------------------------------------------ sealant gun (pneumatic, 6 oz cartridge)
def sealgun():
    K.zone = 'sealgun'; y = .0125
    lz('cast_alu', [(.001, -.094), (.019, -.094), (.0265, -.090), (.0300, -.082), (.0300, -.052), (.0290, -.049), (.001, -.049)], y); knurl('cast_alu', .0312, -.078, -.056, 8, y); lz('cartridge', [(.001, -.05), (.0268, -.05), (.0268, .1835), (.0245, .1865), (.0110, .1915), (.0100, .199), (.001, .199)], y); lz('cast_alu', [(.0262, .172), (.0300, .172), (.0312, .175), (.0312, .188), (.0292, .191), (.0200, .191)], y)
    for a in np.arange(4) * np.pi / 2 + np.pi / 4: K.push(rotZ(a), (0, y, 0)); K.loft('cast_alu', [((.0286, 0, z), X, Y, .0017, .0085, 6) for z in (-.052, .06, .174)], 16); K.pop()
    wrapped('seal', .02705, .105, -.010, -.62, .62, y); wrapped('seal', .02705, -.010, .105, np.pi + .62, np.pi - .62, y)
    lz('nozzle', [(.001, .196), (.0125, .196), (.0135, .199), (.0135, .207), (.0105, .210), (.0098, .222), (.0060, .285), (.0036, .345), (.0028, .3705), (.0018, .3705), (.0018, .360), (.001, .360)], y, 26); lz('sealant', [(.0003, .369), (.0019, .369), (.0021, .3725), (.0012, .3755), (.0003, .376)], y, 14)
    K.loft('tool_blue', [((0, -.010, -.066), X, Z, .0190, .0240, 2.6), ((0, -.024, -.060), X, Z, .0172, .0250, 2.6), ((0, -.036, -.0545), X, Z, .0162, .0232, 2.7), ((0, -.044, -.0525), X, Z, .0160, .0218, 2.7)], 32); fist('grip', -.040, -.134, .0162, .0212, -.0465, .10, 16, grooves=6); K.loft('tool_red', [((0, -.034, -.021), X, Z, .0060, .0058, 3), ((0, -.052, -.013), X, Z, .0066, .0046, 3), ((0, -.078, -.0125), X, Z, .0066, .0044, 3), ((0, -.094, -.018), X, Z, .0060, .0040, 3)], 18)
    K.loft('cast_alu', [((0, -.132, -.0575), X, Z, .0172, .0232, 2.8), ((0, -.146, -.0590), X, Z, .0168, .0225, 2.8)], 28); K.loft('grip', [((0, -.1445, -.054), X, Z, .0215, .0360, 4), ((0, -.150, -.054), X, Z, .0245, .0400, 4), ((0, -.176, -.053), X, Z, .0245, .0400, 4), ((0, -.181, -.053), X, Z, .0220, .0370, 4)], 36); K.loft('tool_blue', [((0, -.1555, -.0535), X, Z, .0250, .0405, 4), ((0, -.1600, -.0535), X, Z, .0250, .0405, 4)], 36, caps=False); [K.box('led_green' if i < 3 else 'bore', (-.0251, -.169, -.066 + i * .006), (.0006, .0022, .0036), .0002) for i in range(4)]; K.lathe('tool_steel', [(.009, 0), (.009, .006), (.0115, .008), (.0115, .020), (.010, .022), (.0005, .022)], (.017, -.002, -.066), X, 20)
# ------------------------------------------------------------------ collar cutter
def cutter():
    K.zone = 'cutter'; lz('cast_alu', [(.001, -.052), (.015, -.052), (.0225, -.047), (.0240, -.040), (.0240, .062), (.0220, .070), (.0195, .080), (.0195, .100), (.001, .100)]); knurl('tool_steel', .0205, .082, .097, 7); K.loft('grip', [((0, -.012, -.008), X, Z, .0165, .025, 2.6), ((0, -.030, -.009), X, Z, .0158, .0200, 2.7)], 28); fist('grip', -.028, -.112, .0158, .0202, -.0095, .06, 14, grooves=5); K.loft('tool_red', [((0, -.030, .0135), X, Z, .0055, .0055, 3), ((0, -.045, .0165), X, Z, .0060, .0052, 3), ((0, -.058, .0140), X, Z, .0055, .0046, 3)], 16)
    K.box('tool_steel', (0, 0, .112), (.030, .036, .026), .004); [K.box('tool_steel', (s * .0092, 0, .150), (.0080, .022, .056), .002, rotY(-s * .06)) for s in (-1, 1)]; [K.box('chrome', (s * .0062, 0, .186), (.0045, .019, .026), .0015, rotY(-s * .16)) for s in (-1, 1)]; [K.lathe('chrome', [(.0052, 0), (.0052, .020), (.0003, .021)], (0, 0, .124), (s, 0, 0), 16) for s in (-1, 1)]; K.lathe('chrome', [(.0085, 0), (.0085, -.012), (.0066, -.014), (.0066, -.022), (.001, -.022)], (0, -.112, -.0145), Y, 18)
# ------------------------------------------------------------------ flashlight and tablet
def flashlight():
    K.zone = 'flashlight'; lz('anodised', [(.001, -.079), (.0130, -.079), (.0150, -.077), (.0154, -.072), (.0154, -.058), (.0142, -.056), (.0142, .086), (.0150, .092), (.0205, .108), (.0215, .112), (.0215, .134), (.0205, .1365), (.0205, .1525), (.0215, .155), (.0215, .171), (.0205, .174), (.0178, .174), (.0170, .168), (.001, .168)], seg=36); knurl('anodised', .0152, -.044, .070, 34, d=.0008); lz('grip', [(.0005, -.0830), (.0070, -.0825), (.0082, -.080), (.0082, -.078)], seg=20); [K.box('anodised', (.0208 * np.cos(a), .0208 * np.sin(a), .123), (.004, .0045, .018), .001, rotZ(a)) for a in np.arange(8) * np.pi / 4]; lz('lens_glow', [(.0172, .1695), (.0003, .1695)], seg=28)
def tablet():
    K.zone = 'tablet'; K.box('grip', (0, 0, 0), (.194, .0125, .262), .0055); [K.box('grip', (sx * .0905, 0, sz * .1245), (.018, .0165, .018), .006) for sx in (-1, 1) for sz in (-1, 1)]; K.box('tablet_glass', (0, .0052, 0), (.181, .0032, .249), .0008); K.box('plastic_black', (0, -.0062, .02), (.13, .006, .14), .003); K.lathe('tablet_glass', [(.0045, 0), (.0045, .0006), (.0004, .0006)], (.066, -.0063, -.108), -Y, 16); K.zone = 'tablet_screen'; K.plate('live', (0, .00705, 0), X, -Z, .164, .230)
# ------------------------------------------------------------------ carry tote
def tote():
    K.zone = 'tote'; w, h, d, t, b, m = .48, .17, .32, .0045, -.23, 'tote_blue'; top = b + h
    fl = .022                       # draft: walls lean out
    def wall(x0, z0, x1, z1, nx, nz): a, c = np.array([x0, b, z0]), np.array([x1, b, z1]); n = np.array([nx, 0, nz], float); P = np.stack([np.stack([a + (c - a) * u + n * (fl * v - fl) + Y * h * v for v in np.linspace(0, 1, 5)]) for u in np.linspace(0, 1, 9)]); K.grid(m, P); K.grid(m, P - n * t); [K.box(m, (a + (c - a) * u + n * (-fl / 2 + .0022) + Y * (h * .5 - .002)), (.004 if nz else .007, h - .022, .007 if nz else .004), .0012, rotX(nz * np.arctan(fl / h)) @ rotZ(-nx * np.arctan(fl / h))) for u in np.linspace(.12, .88, 6)]
    wall(-w / 2, d / 2, w / 2, d / 2, 0, 1); wall(w / 2, -d / 2, -w / 2, -d / 2, 0, -1); wall(w / 2, d / 2, w / 2, -d / 2, 1, 0); wall(-w / 2, -d / 2, -w / 2, d / 2, -1, 0); K.box(m, (0, b + t / 2, 0), (w - 2 * fl, t, d - 2 * fl), .001); K.box('foam', (0, b + .012, 0), (w - 2 * fl - .012, .016, d - 2 * fl - .012), .002)
    [K.box(m, (0, top, s * (d / 2 + .003)), (w + .026, .014, .020), .0045) for s in (-1, 1)]; [K.box(m, (s * (w / 2 + .003), top - .0006, 0), (.0194, .0128, d + .012), .004) for s in (-1, 1)]
    for s in (-1, 1):
        z = s * (d / 2 - .012); K.extrude('steel', [(-.030, -.075), (.030, -.075), (.030, -.045), (.013, .012), (-.013, .012), (-.030, -.045)], (0, 0, z - .0016), (0, 0, z + .0016)); [K.bolt('steel', (x, -.066, z + s * .0016), Z * s, .005, .004) for x in (-.02, .02)]; K.bolt('steel', (0, 0, z + s * .0016), Z * s, .0065, .005)
    lz('alu', [(.001, -.149), (.0112, -.149), (.0112, .149), (.001, .149)], seg=24); knurl('grip', .0162, -.062, .062, 12, d=.0012); [K.box(m, (s * .075, b + .092, s * (d / 2 - fl / 2 + .0068)), (.158, .046, .0034), .0012, rotX(s * np.arctan(fl / h))) for s in (1, -1)]; K.plate('labels', (.075, b + .092, d / 2 - fl / 2 + .0088), X, unit(np.array([0, h, fl])), .15, .0393, CELL['tote'], .001); K.plate('labels', (-.075, b + .092, -(d / 2 - fl / 2 + .0088)), -X, unit(np.array([0, h, -fl])), .15, .0393, CELL['tote'], .001)
# ------------------------------------------------------------------ kits and cases
def fasteners(n, w, d, y, L, r, head, hexed):
    for i in range(n):
        a, e = rng.uniform(0, 2 * np.pi), rng.uniform(-.35, .35); ax = np.array([np.cos(a) * np.cos(e), np.sin(e), np.sin(a) * np.cos(e)]); lim = np.array([w, 0, d]) / 2 - L * .42; c = np.array([rng.uniform(-1, 1) * lim[0], y + rng.uniform(0, .012), rng.uniform(-1, 1) * lim[2]]); K.lathe(head, [(.0004, -L / 2 - r * .7), (r * 1.7, -L / 2 - r * .6), (r * 1.75, -L / 2 - r * .1), (r, -L / 2), (r, L / 2 - r * .5), (r * .7, L / 2), (.0004, L / 2)], c, ax, 10)
        if hexed: c = np.array([rng.uniform(-1, 1) * lim[0], y + rng.uniform(.004, .016), rng.uniform(-1, 1) * lim[2]]); K.lathe('collar_gold', [(r * 1.05, 0), (r * 1.7, 0), (r * 1.7, r * 2.2), (r * 1.05, r * 2.2), (r * 1.05, 0)], c, unit(rng.normal(size=3)), 6)
def bin_(name, col, lab, items):
    K.zone = name; w, d, h, t = .172, .125, .086, .0032; y0 = -.054; K.box(col, (0, y0 + t / 2, 0), (w, t, d), .0012); K.box(col, (0, y0 + h / 2, -d / 2), (w, h, t), .0012); K.box(col, (0, y0 + .026, d / 2), (w, .052, t), .0012, rotX(.12)); [K.extrude(col, [(-d / 2, 0), (d / 2, 0), (d / 2 + .006, .052), (d / 2 - .022, .060), (d / 2 - .045, h), (-d / 2, h)], (s * w / 2 - t / 2, y0, 0), (s * w / 2 + t / 2, y0, 0)) for s in (-1, 1)]; [K.box(col, (0, y0 + h - .002, -d / 2 - .002), (w + .004, .008, .008), .002)]; K.plate('labels', (0, y0 + .028, d / 2 + .0032), X, unit(np.array([0, 1, .12])), .112, .042, CELL[lab], .001); items()
def case(name, col, lab): K.zone = name; K.box(col, (0, -.0125, 0), (.212, .023, .125), .005); K.box(col, (0, .0118, 0), (.212, .0235, .125), .005); K.box('plastic_black', (0, 0, 0), (.206, .003, .119), .0008); [K.box('steel', (x, -.001, .0635), (.022, .017, .003), .001) for x in (-.066, .066)]; [K.box('plastic_black', (x, .003, .068), (.012, .008, .012), .002) for x in (-.024, .024)]; K.box('plastic_black', (0, .003, .0745), (.060, .010, .008), .003); K.plate('labels', (0, .0236, -.004), X, -Z, .128, .048, CELL[lab], .0004)
# ------------------------------------------------------------------ workpieces
def arc(u, v, r): f = v / RF; return np.stack(np.broadcast_arrays(u, r * np.sin(f), r * np.cos(f) - RF), -1)
def patch(mat, w, h, out, nu=24, nv=18, uv=1.0, flip=False, ox=0, oy=0, rnd=0.0):
    u, v = np.meshgrid(np.linspace(-w / 2, w / 2, nu), np.linspace(-h / 2, h / 2, nv), indexing='ij')
    if rnd: ax = lambda L, n: np.unique(np.concatenate([np.linspace(-L / 2 + rnd, L / 2 - rnd, n), *[k * (L / 2 - rnd * (1 - np.linspace(0, 1, 9))) for k in (-1, 1)]]).round(7)); u, v = np.meshgrid(ax(w, nu), ax(h, nv), indexing='ij'); x, y = np.abs(u) - (w / 2 - rnd), np.abs(v) - (h / 2 - rnd); k = (x > 0) & (y > 0); s = np.maximum(x, y) / np.maximum(np.hypot(x, y), 1e-9); u = np.where(k, np.sign(u) * (w / 2 - rnd + x * s), u); v = np.where(k, np.sign(v) * (h / 2 - rnd + y * s), v)
    P = arc(u + ox, v + oy, RF + out); K.grid(mat, P if flip else P[::-1], np.stack([u, v], -1) * uv if flip else np.stack([u, v], -1)[::-1] * uv); return P
def border(mat, P, d):
    R = np.concatenate([P[:, 0], P[-1, 1:], P[-2::-1, -1], P[0, -2:0:-1]]); R = np.vstack([R, R[:1]]); n = unit(R * [0, 1, 1] + [0, 0, RF]); q = np.stack([R, R - n * d]); N = np.cross(np.gradient(R, axis=0), n); c = R - R.mean(0); N = unit(N) * np.sign((N * c).sum(1))[:, None]; m = len(R); i = np.arange(m - 1); T = np.concatenate([np.stack([i, i + 1, i + m], 1), np.stack([i + 1, i + m + 1, i + m], 1)]); V = q.reshape(-1, 3); W = np.r_[N, N]; e = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fl = (e * W[T].mean(1)).sum(1) < 0; T[fl] = T[fl][:, ::-1]; K.add(mat, V, W, T)
HOLES = [(.36, .24), (.43, 0), (.36, -.24), (0, -.24), (0, .24), (-.36, .24), (-.36, -.24), (-.43, 0)]
def on_arc(u, v, out=0.0): f = v / RF; n = np.array([0, np.sin(f), np.cos(f)]); return np.array([u, 0, -RF]) + n * (RF + out), n
def panel():
    w, h = .9, .62; K.zone = 'panel'; P = patch('panel_face', w, h, 0, 40, 28, 1, rnd=.045); border('panel_edge', P, .0052); patch('cfrp', w, h, -.0052, 40, 28, 1, True, rnd=.045)
    for v in (-.12, .12):          # hat stiffeners bonded to the inner face
        for a, b, c, d in ((-.034, -.0052, -.018, -.0056), (-.018, -.0056, -.012, -.024), (-.012, -.024, .012, -.024), (.012, -.024, .018, -.0056), (.018, -.0056, .034, -.0052)): u = np.linspace(-.37, .37, 12); K.grid('cfrp', np.stack([np.stack([arc(u, v + a, RF + b), arc(u, v + c, RF + d)])]).squeeze(0).transpose(1, 0, 2), double=True)
    for u, v in HOLES:
        c, n = on_arc(u, v); K.lathe('bore', [(.0068, .0004), (.0003, .0004)], c, n, 24); K.lathe('bright_rim', [(.0066, .0002), (.0104, .0007), (.0110, .0003)], c, n, 28)
    p, n = on_arc(.0, .06, .0006); K.plate('panel_text', p, X, np.cross(n, X), .34, .085)
    K.zone = 'opening'             # airframe behind the access panel: doubler, rebated land, ribs, wiring and ducts
    P = patch('frame_dark', w + .012, h + .012, .0006, 40, 28, rnd=.05)
    K.parts.pop(); U = np.linspace(0, 1, 2)
    def ring(mat, w0, h0, r0, w1, h1, r1, o0, o1):
        def loop(w, h, r, o): a = np.linspace(0, 2 * np.pi, 97)[:-1]; q = []; [q.extend(np.stack([sx * (w / 2 - r) + r * np.cos(t), sy * (h / 2 - r) + r * np.sin(t)], -1)) for sx, sy, t in ((1, 1, np.linspace(0, np.pi / 2, 10)), (-1, 1, np.linspace(np.pi / 2, np.pi, 10)), (-1, -1, np.linspace(np.pi, 1.5 * np.pi, 10)), (1, -1, np.linspace(1.5 * np.pi, 2 * np.pi, 10)))]; q = np.array(q + q[:1]); D2 = []; [D2.extend(q[i] + (q[i + 1] - q[i]) * t for t in np.linspace(0, 1, 9)[:-1]) if np.linalg.norm(q[i + 1] - q[i]) > .05 else D2.append(q[i]) for i in range(len(q) - 1)]; q = np.array(D2 + [q[0]]); return arc(q[:, 0], q[:, 1], RF + o)
        A, C = loop(w0, h0, r0, o0), loop(w1, h1, r1, o1); K.grid(mat, np.stack([A, C]), np.stack([A[:, :2], C[:, :2]]), double=False)
    ring('skin_flat', w + .060, h + .060, .07, w + .044, h + .044, .064, .0002, .0012); ring('skin_flat', w + .044, h + .044, .064, w + .006, h + .006, .047, .0012, .0012); ring('primer', w + .006, h + .006, .047, w + .006, h + .006, .047, .0012, -.0075); ring('rib_primer', w + .006, h + .006, .047, w - .135, h - .135, .035, -.0075, -.0075); ring('rib_primer', w - .135, h - .135, .035, w - .135, h - .135, .035, -.0075, -.028)
    for u, v in HOLES: c, n = on_arc(u, v, -.0072); K.lathe('bore', [(.0052, .0004), (.0003, .0004)], c, n, 20); K.lathe('titanium', [(.0050, .0002), (.0052, .0014), (.0105, .0014), (.0112, .0002)], c, n, 24)
    for z in (-.55,): K.box('frame_dark', (0, 0, z), (1.5, 1.2, .02), .001)
    [K.box('frame_dark', (0, s * .5, -.29), (1.5, .02, .52), .001) for s in (-1, 1)]; [K.box('frame_dark', (s * .72, 0, -.29), (.02, 1.0, .52), .001) for s in (-1, 1)]
    for u in (-.21, .21): K.box('rib_primer', (u, 0, -.105), (.004, .74, .13), .001); K.box('rib_primer', (u + .02, 0, -.042), (.044, .74, .004), .001); K.box('rib_primer', (u + .02, 0, -.168), (.044, .74, .004), .001)
    for v in (-.09, .13): K.channel('rib_primer', (-.7, v, -.20), (.7, v, -.20), .06, .03, .003)
    K.pipe('alu', [(-.7, .02, -.34), (.7, .02, -.34)], .062, 24); [K.lathe('steel', [(.0635, -.012), (.066, -.011), (.066, .011), (.0635, .012)], (x, .02, -.34), X, 28) for x in (-.33, .05, .40)]
    for i in range(7): K.pipe(['cable_blue', 'line_white', 'cable_yellow', 'plastic_black', 'line_white', 'line_green', 'line_red'][i], [(x, -.165 + .006 * (i % 3) - .010 * np.sin(np.pi * (x + .7) / .47) ** 2, -.115 - .006 * (i // 3)) for x in np.linspace(-.7, .7, 26)], .0029, 8)
    [K.box('plastic_black', (x, -.166, -.115), (.012, .030, .026), .003) for x in (-.21, .21, .0)]
def strap(name, L, holes, sp):
    w = .14; K.zone = name; e = .0009; P = patch('strap_primer', L - 2 * e, w - 2 * e, .0030, 44, 8, rnd=.0115); rim = lambda P: (lambda R: np.vstack([R, R[:1]]))(np.concatenate([P[:, 0], P[-1, 1:], P[-2::-1, -1], P[0, -2:0:-1]])); A = rim(P); k0 = len(K.parts); Q = patch('strap_primer', L, w, .0030 - e, 44, 8, rnd=.012); del K.parts[k0:]; B = rim(Q); g = np.stack([A, B]); n_ = np.cross(np.gradient(g, axis=1), np.gradient(g, axis=0)); K.grid('strap_primer', g, flip=(n_ * (g - g.mean((0, 1)))).sum() < 0, tint=1.06); border('strap_primer', Q, .0024)
    for i in range(holes):
        u = (i - (holes - 1) / 2) * sp
        for v in (-.046, .046): c, n = on_arc(u + sp / 2, v, .0030); (i < holes - 1) and K.lathe('titanium', [(.0004, .0012), (.0048, .0012), (.0064, .0004), (.0066, -.0004)], c, n, 18)
    c, n = on_arc(L / 2 - .10, 0, .0033); K.plate('strap_text', c, X, np.cross(n, X), .13, .030)
def fast():
    K.zone = 'pilot'; K.lathe('bore', [(.0026, 0), (.0003, 0)], (0, 0, 0), Z, 16); [K.box('mark', (x, y, .0001), (sx, sy, .0002), .00005) for x, y, sx, sy in ((.012, 0, .012, .0011), (-.012, 0, .012, .0011), (0, .012, .0011, .012), (0, -.012, .0011, .012))]
    K.zone = 'hole'; K.lathe('bore', [(.86, 0), (.0002, 0)], (0, 0, 0), Z, 32); K.lathe('bright_rim', [(.84, 0), (1.0, .06), (1.16, .02)], (0, 0, 0), Z, 40)
    K.zone = 'pin'; K.lathe('titanium', [(.0056, -.004), (.0056, .0022)] + [q for i in range(8) for q in ((.0056, .0024 + i * .001), (.00515, .0029 + i * .001))] + [(.0052, .0104), (.0044, .0112), (.0030, .0112), (.0026, .0086), (.0003, .0086)], (0, 0, 0), Z, 28, .2)
    K.zone = 'collar'; K.lathe('collar_gold', [(.0060, -.0048), (.0108, -.0048), (.0114, -.0040), (.0112, -.0022), (.0092, .0018), (.0086, .0032), (.0062, .0034)], (0, 0, 0), Z, 32)
    K.zone = 'collar_hex'; K.lathe('collar_gold', [(.0060, .0030), (.0074, .0034), (.0104, .0042), (.0104, .0098), (.0094, .0108), (.0060, .0108)], (0, 0, 0), Z, 6, .9)
    K.zone = 'screw'; K.lathe('screw_head', [(.0055, -.012), (.0055, -.0052), (.0104, -.0002), (.0106, .0005), (.0098, .0010), (.0060, .0016), (.0004, .0018)], (0, 0, 0), Z, 36); [K.box('bore', (0, 0, .0016), s, .0002) for s in ((.0098, .0021, .0004), (.0021, .0098, .0004))]
    K.zone = 'seal'; n, m = 18, 40; a = np.linspace(0, 2 * np.pi, m); P = []
    for i in range(n): f = i / (n - 1); th = f * np.pi / 2; r = .0182 * np.cos(th) ** .82 * (1 + .012 * np.sin(2 * a + .8) + .007 * np.sin(5 * a) * (1 - f)) + .0016 * (1 - f) ** 6; P.append(np.stack([r * np.cos(a), r * np.sin(a), np.full(m, .0178 * np.sin(th) ** 1.04) * (1 + .008 * np.sin(3 * a))], -1))
    K.grid('sealant', np.array(P)); [K.box('tag', (0, 0, 0), (.001, .001, .001), 0)] if 0 else None
    for k in ('accept', 'final', 'reject'): K.zone = 'tag_' + k; u, v = np.meshgrid(np.linspace(-.5, .5, 9), np.linspace(-.5, .5, 5), indexing='ij'); z = .0012 + .0045 * np.clip(np.abs(u) * 2 - .72, 0, 1) ** 2 * (1 + v); (u0, v0), (u1, v1) = CELL['tag_' + k]; K.grid('labels', np.stack([u * .16, v * .0556, z], -1), np.stack([u0 + (u + .5) * (u1 - u0), v0 + (v + .5) * (v1 - v0)], -1), double=True)
    for j in range(5):
        K.zone = f'chip{j}'; q = np.linspace(0, 1, 16 + 5 * j); r0 = .0014 + .0005 * j; w = .0014; tt = q * 2 * np.pi * (1.1 + .5 * j); A = np.stack([r0 * np.cos(tt), r0 * np.sin(tt), .0028 * q * (1 + j * .5)], -1); K.grid('swarf', np.stack([A, A + [0, 0, w]], 1), double=True)
drill(); driver(); wrench(); sealgun(); cutter(); flashlight(); tablet(); tote()
bin_('hikit', 'plastic_yellow', 'hikit', lambda: fasteners(34, .160, .112, -.043, .026, .0032, 'titanium', True)); bin_('boltkit', 'plastic_blue', 'boltkit', lambda: fasteners(40, .160, .112, -.043, .024, .0030, 'cad_steel', False)); case('bitcase', 'tool_gray', 'bits'); case('oversize', 'tool_red', 'oversize')
panel(); strap('strap6', 1.5, 6, .22); strap('strap4', 1.2, 4, .26); fast()
if __name__ == '__main__':
    G2 = {}
    for z, mt, v, n, t, uv, c in K.parts: G2.setdefault((z, mt), []).append((v, n, t, uv, c))
    out = {'names': np.array(list(G2))}
    for i, L in enumerate(G2.values()): o = np.cumsum([0] + [len(p[0]) for p in L]); out |= {f'{i}_v': np.concatenate([p[0] for p in L]).astype('f4'), f'{i}_n': np.concatenate([p[1] for p in L]).astype('f4'), f'{i}_t': np.concatenate([p[2] + q for p, q in zip(L, o)]).astype('i4'), f'{i}_uv': np.concatenate([p[3] for p in L]).astype('f4'), f'{i}_c': np.concatenate([p[4] for p in L]).astype('f4')}
    np.savez(f'{D}/props.npz', **out); C = {}
    for (z, mt), i in zip(G2, range(99999)): C[z] = C.get(z, 0) + len(out[f'{i}_t'])
    print(C)
