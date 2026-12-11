"""gen3.py 결과를 앱용으로 줄인다: 본 노드·스킨을 빼고(자세는 앱이 직접 계산) 자세 행렬을 extras에 넣고,
재질 알파 모드 정리, 불투명 텍스처 JPEG, 가중치 8비트. 실행: python post3.py <in.glb> <poses.json> <out.glb>"""
import json, struct, sys, io, os, re
import numpy as np
from PIL import Image
HAIR = set(os.listdir(os.path.join(os.environ.get('MH_ASSETS', '/tmp/mh/pk2'), 'hair')))
CT = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def run(src, posef, dst):
    b = open(src, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20+n]); bin_ = b[20+n+8:]
    P = json.load(open(posef))
    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); nc = NC[a['type']]
        assert 'byteStride' not in bv
        return np.frombuffer(bin_, CT[a['componentType']], a['count'] * nc, off).reshape(a['count'], nc).copy()
    def img(i):
        bv = j['bufferViews'][j['images'][i]['bufferView']]
        return bin_[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
    out = bytearray(); views = []; accs = []
    def view(d, target=None):
        while len(out) % 4: out.append(0)
        v = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(d)}
        if target: v['target'] = target
        out.extend(d); views.append(v); return len(views) - 1
    def accessor(arr, ctype, typ, norm=False, minmax=False, target=34962):
        a = {'bufferView': view(arr.astype(CT[ctype]).tobytes(), target), 'componentType': ctype, 'count': len(arr), 'type': typ}
        if norm: a['normalized'] = True
        if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accs.append(a); return len(accs) - 1
    part = lambda name: ('skin' if name == 'body' else 'eyes' if 'poly' in name else 'brow' if 'eyebrow' in name or 'eyelash' in name
                         else 'hair' if name in HAIR else 'shoes' if name.startswith('shoes') else 'clothes')
    mats, texs, imgs, meshes, nodes = [], [], [], [], []
    for node in [x for x in j['nodes'] if 'mesh' in x]:
        for p in j['meshes'][node['mesh']]['primitives']:
            m = j['materials'][p['material']]; name = re.sub(r'\.\d{3}$', '', m['name'].split('.', 1)[-1]); pt = part(name)
            pos, nor, uv = acc(p['attributes']['POSITION']), acc(p['attributes']['NORMAL']), acc(p['attributes']['TEXCOORD_0'])
            jo, we = acc(p['attributes']['JOINTS_0']), acc(p['attributes']['WEIGHTS_0']); idx = acc(p['indices']).reshape(-1)
            we = we / np.maximum(we.sum(1, keepdims=True), 1e-9)
            attrs = {'POSITION': accessor(pos, 5126, 'VEC3', minmax=True), 'NORMAL': accessor(nor, 5126, 'VEC3'),
                     'TEXCOORD_0': accessor(uv, 5126, 'VEC2'), 'JOINTS_0': accessor(jo, 5121, 'VEC4'), 'WEIGHTS_0': accessor(np.round(we * 255), 5121, 'VEC4', norm=True)}
            prim = {'attributes': attrs, 'indices': accessor(idx.reshape(-1, 1), 5123 if len(pos) < 65536 else 5125, 'SCALAR', target=34963), 'material': len(mats)}
            pbr = m.get('pbrMetallicRoughness', {}); t = pbr.get('baseColorTexture')
            mat = {'name': name, 'extras': {'part': pt}, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': {'skin': 0.55, 'hair': 0.5, 'shoes': 0.45, 'eyes': 0.2}.get(pt, 0.8)}}
            if 'baseColorFactor' in pbr and not t: mat['pbrMetallicRoughness']['baseColorFactor'] = pbr['baseColorFactor']
            cut = pt in ('brow', 'hair', 'eyes')
            if cut: mat['alphaMode'] = 'MASK'; mat['alphaCutoff'] = 0.35
            if pt in ('hair', 'brow'): mat['doubleSided'] = True
            if t:
                im = Image.open(io.BytesIO(img(j['textures'][t['index']]['source'])))
                size = {'skin': 1024, 'clothes': 1024}.get(pt, 512)
                if max(im.size) > size: im = im.resize((size, size), Image.LANCZOS)
                if pt == 'clothes':   # 옷 색을 바꿀 때 기준이 되는 평균 밝기(옷이 실제로 쓰는 텍셀만)
                    g = np.asarray(im.convert('L'), dtype=np.float32) / 255
                    x = np.clip((uv[:, 0] % 1) * g.shape[1], 0, g.shape[1] - 1).astype(int); y = np.clip((uv[:, 1] % 1) * g.shape[0], 0, g.shape[0] - 1).astype(int)
                    mat['extras']['lum'] = round(float(np.median(g[y, x])), 4)
                o = io.BytesIO()
                if cut: im.convert('RGBA').save(o, 'PNG', optimize=True); mime = 'image/png'
                else: im.convert('RGB').save(o, 'JPEG', quality=84); mime = 'image/jpeg'
                imgs.append({'bufferView': view(o.getvalue()), 'mimeType': mime}); texs.append({'source': len(imgs) - 1, 'sampler': 0})
                mat['pbrMetallicRoughness']['baseColorTexture'] = {'index': len(texs) - 1}
            mats.append(mat); meshes.append({'name': name, 'primitives': [prim]}); nodes.append({'name': name, 'mesh': len(meshes) - 1})
    names = [j['nodes'][i]['name'] for i in j['skins'][0]['joints']]
    poses = {}
    for k, v in P['poses'].items():
        poses[k] = {'m': [x for nm in names for x in v['bones'][nm]]}
        if 'seat' in v: poses[k]['seat'] = v['seat']
    g = {'asset': {'version': '2.0', 'generator': 'One Simulation actor pipeline (MakeHuman / MPFB2, CC0 assets)'},
         'scene': 0, 'scenes': [{'nodes': list(range(len(nodes))), 'extras': {'poses': poses}}], 'nodes': nodes, 'meshes': meshes, 'materials': mats,
         'textures': texs, 'images': imgs, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}], 'accessors': accs, 'bufferViews': views}
    while len(out) % 4: out.append(0)
    g['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(g, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    open(dst, 'wb').write(b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(out)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(out)) + b'BIN\0' + bytes(out))
    print(os.path.basename(dst), os.path.getsize(dst) // 1024, 'KB', sum(a['count'] for a in accs if a['type'] == 'VEC3') // 2, 'verts', {m['name']: m['extras'] for m in mats})
run(*sys.argv[1:4])
