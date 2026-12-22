"""Build the three workers' bodies with MPFB (MakeHuman, CC0) and save one .blend per person.

    blender -b -P people.py -- red /opt/work/people        # red | orange | qa

Only bodies are made here. Garments are cut from these bodies by garments.py.
"""
import bpy, sys, os, math
from mathutils import Vector

bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
from bl_ext.user_default.mpfb.services import LocationService, HumanService, TargetService, ObjectService

argv = sys.argv[sys.argv.index('--') + 1:]
who, out = argv[0], argv[1]
DATA = LocationService.get_user_data()

def both(*names):
    """One left and one right target per name."""
    return {side + '-' + n: v for n, v in names for side in 'lr'}

PEOPLE = {
    'red': dict(
        macro=dict(gender=1.0, age=0.56, muscle=0.62, weight=0.58, proportions=0.62, height=0.55, cupsize=0.5, firmness=0.5,
                   race=dict(asian=0.0, caucasian=1.0, african=0.0)),
        skin='middleage_caucasian_male/middleage_caucasian_male.mhmat',
        brows='eyebrow001', lashes='eyelashes01', eyes='brown', hair='short02',
        targets={
            'head/head-square': 0.35, 'head/head-fat-incr': 0.12, 'head/head-scale-horiz-incr': 0.1,
            'nose/nose-hump-incr': 0.32, 'nose/nose-scale-vert-incr': 0.18, 'nose/nose-width2-incr': 0.25, 'nose/nose-point-down': 0.2,
            'chin/chin-width-incr': 0.35, 'chin/chin-cleft-incr': 0.2, 'chin/chin-jaw-drop-incr': 0.12, 'chin/chin-bones-incr': 0.3,
            'mouth/mouth-scale-horiz-incr': 0.15, 'mouth/mouth-upperlip-height-decr': 0.35, 'mouth/mouth-lowerlip-volume-decr': 0.2,
            'mouth/mouth-laugh-lines-in': 0.35, 'neck/neck-scale-horiz-incr': 0.25,
            'eyebrows/eyebrows-trans-down': 0.35, 'eyes/r-eye-scale-decr': 0.18, 'eyes/l-eye-scale-decr': 0.18,
            'eyes/r-eye-eyefold-down': 0.3, 'eyes/l-eye-eyefold-down': 0.33, 'eyes/r-eye-bag-incr': 0.35, 'eyes/l-eye-bag-incr': 0.35,
            'ears/r-ear-scale-incr': 0.15, 'ears/l-ear-scale-incr': 0.15,
        }),
    'orange': dict(
        macro=dict(gender=1.0, age=0.5, muscle=0.7, weight=0.55, proportions=0.62, height=0.55, cupsize=0.5, firmness=0.5,
                   race=dict(asian=0.05, caucasian=0.1, african=0.85)),
        skin='mindfront_skin_male_african_middleage/mindfront_skin_male_african_middleage.mhmat',
        brows='eyebrow006', lashes='eyelashes01', eyes='brown', hair=None,
        targets={
            'head/head-oval': 0.3, 'head/head-fat-incr': 0.15, 'nose/nose-width3-incr': 0.2, 'nose/nose-scale-depth-decr': 0.1,
            'chin/chin-width-incr': 0.25, 'chin/chin-prominent-incr': 0.2, 'mouth/mouth-scale-horiz-incr': 0.1,
            'neck/neck-scale-horiz-incr': 0.35, 'eyes/r-eye-scale-decr': 0.12, 'eyes/l-eye-scale-decr': 0.12,
            'eyes/r-eye-bag-incr': 0.25, 'eyes/l-eye-bag-incr': 0.25, 'eyebrows/eyebrows-trans-down': 0.2,
        }),
    'qa': dict(
        macro=dict(gender=0.0, age=0.55, muscle=0.48, weight=0.52, proportions=0.6, height=0.62, cupsize=0.42, firmness=0.5,
                   race=dict(asian=0.35, caucasian=0.65, african=0.0)),
        skin='onlytheghosts_middle_aged_eurasian_female/onlytheghosts_middle_aged_eurasian_female.mhmat',
        brows='eyebrow010', lashes='eyelashes04', eyes='brown', hair='rehmanpolanski_hair_bun_brown',
        targets={
            'head/head-oval': 0.4, 'nose/nose-hump-incr': 0.15, 'nose/nose-scale-vert-incr': 0.05,
            'cheek/r-cheek-bones-incr': 0.2, 'cheek/l-cheek-bones-incr': 0.2, 'mouth/mouth-laugh-lines-in': 0.25,
            'eyes/r-eye-scale-decr': 0.2, 'eyes/l-eye-scale-decr': 0.2, 'eyes/r-eye-bag-incr': 0.2, 'eyes/l-eye-bag-incr': 0.2,
            'mouth/mouth-scale-horiz-incr': 0.1,
        }),
}
P = PEOPLE[who]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
body = HumanService.create_human(mask_helpers=True, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=P['macro'])
body.name = who
TD = os.path.join(LocationService.get_mpfb_data(), 'targets')
for name, w in P['targets'].items():
    f = os.path.join(TD, name + '.target.gz')
    if not os.path.exists(f):
        print('MISSING target', name); continue
    TargetService.load_target(body, f, weight=w)
arm = HumanService.add_builtin_rig(body, 'default')

def asset(kind, name, atype, sub=1):
    if not name: return None
    d = os.path.join(DATA, kind, name)
    f = [x for x in os.listdir(d) if x.endswith('.mhclo')]
    if not f: print('NO MHCLO', d, os.listdir(d)); return None
    return HumanService.add_mhclo_asset(os.path.join(d, f[0]), body, asset_type=atype, subdiv_levels=sub, material_type='MAKESKIN')

HumanService.set_character_skin(os.path.join(DATA, 'skins', P['skin']), body, skin_type='MAKESKIN')
asset('eyes', 'high-poly', 'Eyes')
asset('eyebrows', P['brows'], 'Eyebrows')
asset('eyelashes', P['lashes'], 'Eyelashes')
if P['hair']: asset('hair', P['hair'], 'Hair')
os.makedirs(out, exist_ok=True)
bpy.context.view_layer.update()
H = arm.matrix_world
for b in ('pelvis.L', 'spine01', 'spine05', 'neck01', 'head', 'eye.L', 'clavicle.L', 'upperarm01.L', 'lowerarm01.L', 'wrist.L', 'finger3-1.L', 'upperleg01.L', 'lowerleg01.L', 'foot.L', 'toe1-1.L'):
    p = H @ arm.data.bones[b].head_local
    print('JOINT %-14s %7.3f %7.3f %7.3f' % (b, *p))
for o in bpy.data.objects:
    print('OBJ', o.name, o.type, len(o.data.vertices) if o.type == 'MESH' else '')
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, who + '_body.blend'))
