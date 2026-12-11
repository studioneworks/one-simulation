"""One Simulation 배우 모델 생성 (MakeHuman / MPFB2, 전부 CC0 자산).
한 사람당 스킨이 들어간 GLB 하나(기본 자세) + 자세별 본 변환 행렬(JSON)을 만든다.
실행: python gen3.py -- <출력 폴더> [사람 키 ...]
"""
import sys, math, os, json
import bpy, addon_utils
from mathutils import Matrix, Vector
OUT = sys.argv[sys.argv.index('--')+1]; PK = os.environ.get('MH_ASSETS', '/tmp/mh/pk2')   # makehuman_system_assets_cc0.zip을 푼 폴더
bpy.ops.wm.read_factory_settings(use_empty=True)
addon_utils.extensions_refresh()
bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
from bl_ext.user_default.mpfb.services.humanservice import HumanService

def macro(gender, age, muscle, weight, height, race):
    return {"gender":gender,"age":age,"muscle":muscle,"weight":weight,"proportions":0.5,"height":height,
            "cupsize":0.4,"firmness":0.5,"race":{"asian":race[0],"caucasian":race[1],"african":race[2]}}
A = (0.9, 0.1, 0)
PEOPLE = {
 'm-casual': dict(m=macro(1.0,0.50,0.55,0.50,0.50,A), skin='young_asian_male', clothes=['male_casualsuit01','shoes04'], hair='short02', brow='eyebrow001', eye='brown'),
 'f-casual': dict(m=macro(0.0,0.48,0.45,0.42,0.50,A), skin='young_asian_female', clothes=['female_casualsuit01','shoes02'], hair='bob01', brow='eyebrow006', eye='brown'),
 'm-suit':   dict(m=macro(1.0,0.62,0.50,0.55,0.50,A), skin='middleage_asian_male', clothes=['male_elegantsuit01','shoes01'], hair='short04', brow='eyebrow003', eye='brown'),
 'f-suit':   dict(m=macro(0.0,0.58,0.45,0.48,0.50,A), skin='middleage_asian_female', clothes=['female_elegantsuit01','shoes03'], hair='long01', brow='eyebrow006', eye='brown'),
 'f-sport':  dict(m=macro(0.0,0.45,0.60,0.40,0.52,A), skin='young_asian_female', clothes=['female_sportsuit01','shoes05'], hair='ponytail01', brow='eyebrow006', eye='brown'),
 'm-work':   dict(m=macro(1.0,0.55,0.65,0.58,0.50,A), skin='middleage_asian_male', clothes=['male_worksuit01','shoes06'], hair='short01', brow='eyebrow001', eye='brown'),
 'm-senior': dict(m=macro(1.0,0.82,0.40,0.70,0.48,(0.1,0.8,0.1)), skin='old_caucasian_male', clothes=['male_casualsuit05','shoes01'], hair='short04', brow='eyebrow003', eye='grey'),
 'f-curly':  dict(m=macro(0.0,0.55,0.50,0.55,0.48,(0.0,0.1,0.9)), skin='middleage_african_female', clothes=['female_elegantsuit01','shoes03'], hair='afro01', brow='eyebrow009', eye='brown'),
}
POSES = ['stand', 'sit', 'arms', 'arm', 'walk']
def rot(rig, name, axis, deg):
    pb = rig.pose.bones[name]; h = pb.matrix.translation.copy()
    pb.matrix = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-h) @ pb.matrix
    bpy.context.view_layer.update()
def aim(rig, name, child, d):
    pb = rig.pose.bones[name]; h = pb.matrix.translation.copy()
    cur = (rig.pose.bones[child].matrix.translation - h).normalized()
    q = cur.rotation_difference(Vector(d).normalized())
    pb.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb.matrix
    bpy.context.view_layer.update()
def pose(rig, p):
    # MakeHuman은 −Y가 정면, .L은 +X
    for s, k in (('L', 1), ('R', -1)):
        ua, la, wr = 'upperarm01.'+s, 'lowerarm01.'+s, 'wrist.'+s
        ul, ll, ft = 'upperleg01.'+s, 'lowerleg01.'+s, 'foot.'+s
        down = lambda: (aim(rig, ua, la, (0.20*k, 0.06, -1)), aim(rig, la, wr, (0.12*k, -0.16, -1)))
        up = lambda: (rot(rig, 'clavicle.'+s, 'Y', -16*k), aim(rig, ua, la, (0.72*k, -0.05, 0.70)), aim(rig, la, wr, (0.30*k, -0.08, 1)))
        if p == 'stand': down()
        elif p == 'sit':
            aim(rig, ul, ll, (0.10*k, -1, -0.04)); aim(rig, ll, ft, (0.02*k, -0.06, -1))
            aim(rig, ua, la, (0.22*k, -0.12, -1)); aim(rig, la, wr, (-0.10*k, -1, -0.42))
        elif p == 'arms': up()
        elif p == 'arm': up() if s == 'R' else down()
        elif p == 'walk':
            if s == 'L':
                aim(rig, ul, ll, (0.04, -0.42, -1)); aim(rig, ll, ft, (0.02, -0.12, -1))
                aim(rig, ua, la, (0.16, 0.36, -1)); aim(rig, la, wr, (0.10, 0.10, -1))
            else:
                aim(rig, ul, ll, (-0.04, 0.26, -1)); aim(rig, ll, ft, (-0.02, 0.62, -1))
                aim(rig, ua, la, (-0.16, -0.40, -1)); aim(rig, la, wr, (-0.06, -0.85, -1))

C = Matrix(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))   # Blender(Z 위) → glTF(Y 위)
def build(key, spec):
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    base = HumanService.create_human(mask_helpers=True, macro_detail_dict=spec['m'])
    HumanService.set_character_skin(f"{PK}/skins/{spec['skin']}/{spec['skin']}.mhmat", base, skin_type='MAKESKIN', material_instances=False)
    rig = HumanService.add_builtin_rig(base, 'default_no_toes')
    add = lambda path, t, **kw: HumanService.add_mhclo_asset(path, base, asset_type=t, subdiv_levels=0, material_type='MAKESKIN', **kw)
    for c in spec['clothes']: add(f"{PK}/clothes/{c}/{c}.mhclo", 'Clothes')
    add(f"{PK}/hair/{spec['hair']}/{spec['hair']}.mhclo", 'Hair')
    add(f"{PK}/eyebrows/{spec['brow']}/{spec['brow']}.mhclo", 'Eyebrows')
    add(f"{PK}/eyes/low-poly/low-poly.mhclo", 'Eyes', alternative_materials={'low-poly': f"{PK}/eyes/materials/{spec['eye']}.mhmat"})
    bpy.context.view_layer.update()
    # 기본 자세에서 셰이프 키·마스크를 적용한 메시를 새로 만들고 아마추어만 다시 건다
    srcs = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in srcs:
        for m in o.modifiers:
            if m.type == 'ARMATURE': m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get(); outs = []
    for o in srcs:
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
        if not len(me.polygons): continue
        me.transform(o.matrix_world)
        for f in me.polygons: f.use_smooth = True
        n = bpy.data.objects.new(o.name.split('.')[-1], me); bpy.context.scene.collection.objects.link(n)
        for g in o.vertex_groups:
            if g.name not in n.vertex_groups: n.vertex_groups.new(name=g.name)
        n.parent = rig; md = n.modifiers.new('arm', 'ARMATURE'); md.object = rig
        outs.append(n)
    for o in srcs: bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    poses = {}
    for p in POSES:
        for pb in rig.pose.bones: pb.matrix_basis = Matrix.Identity(4)
        bpy.context.view_layer.update()
        pose(rig, p)
        d = {}
        for pb in rig.pose.bones:
            D = C @ (rig.matrix_world @ pb.matrix @ (rig.matrix_world @ pb.bone.matrix_local).inverted()) @ C.inverted()
            d[pb.name] = [round(D[r][c], 5) for r in range(3) for c in range(4)]
        info = {'bones': d}
        if p == 'sit':
            kn = rig.pose.bones['lowerleg01.L'].matrix.translation; hp = rig.pose.bones['upperleg01.L'].matrix.translation
            info['seat'] = [round(kn.z, 4), round(-(hp.y - 0.10), 4)]   # 무릎 높이, 좌판 중심 z(glTF)
        poses[p] = info
    for pb in rig.pose.bones: pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    for n in outs: n.select_set(True)
    rig.select_set(True)
    path = os.path.join(OUT, f'{key}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                              export_animations=False, export_skins=True, export_morph=False, export_all_influences=False)
    json.dump({'poses': poses, 'spec': {k: v for k, v in spec.items() if k != 'm'}}, open(os.path.join(OUT, f'{key}.poses.json'), 'w'))
    print('WROTE', path, {n.name: len(n.data.vertices) for n in outs}, os.path.getsize(path)//1024, 'KB')

only = sys.argv[sys.argv.index('--')+2:]
for k, spec in PEOPLE.items():
    if only and k not in only: continue
    build(k, spec)
