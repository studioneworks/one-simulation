import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// 사람 모델(MakeHuman, CC0). public/actors/<키>.glb를 처음 쓸 때 한 번만 받아 온다.
// 파일에는 기본 자세의 메시와 정점별 본 번호·가중치, 그리고 자세마다 본이 얼마나 움직였는지(3×4 행렬)가 들어 있다.
// 여기서 자세를 정점에 직접 적용해 보통 메시로 만든다(표면 셰이더는 스키닝을 모른다).
// 단일 HTML 빌드처럼 파일을 받을 수 없는 곳에서는 null을 돌려주고, 부르는 쪽이 코드로 만든 마네킹을 쓴다.

const SINGLE = import.meta.env.MODE === 'single';
const cache = new Map();   // 키 → Promise<person | null>

export function loadPerson(key) {
  if (SINGLE || !key) return Promise.resolve(null);
  if (!cache.has(key)) cache.set(key, fetchPerson(key).catch((e) => { console.warn(`배우 모델 ${key}을(를) 받지 못해 기본 마네킹을 씁니다`, e); return null; }));
  return cache.get(key);
}

async function fetchPerson(key) {
  const gltf = await new GLTFLoader().loadAsync(`./actors/${key}.glb`);
  const poses = gltf.scene.userData.poses;
  if (!poses?.stand) throw new Error('자세 정보 없음');
  const parts = [];
  gltf.scene.traverse((m) => {
    if (!m.isMesh || !m.geometry.attributes.skinIndex) return;
    const g = m.geometry, src = m.material, map = src.map || null;
    if (map) map.userData.shared = true;   // 여러 배우가 같이 쓰므로 오브젝트를 지울 때 버리지 않는다
    parts.push({
      part: src.userData.part || 'clothes', lum: src.userData.lum || 0.3, map,
      color: src.color.getHex(), rough: src.roughness, cut: src.alphaTest || 0,
      pos: g.attributes.position.array, nor: g.attributes.normal.array, uv: g.attributes.uv.array, index: g.index.array,
      skinIndex: g.attributes.skinIndex.array, skinWeight: g.attributes.skinWeight, baked: new Map(),
    });
  });
  const person = { key, poses, parts, info: new Map() };
  // 서 있는 키를 재 두고, 표에 적힌 키(남 172 · 여 164cm)에 맞게 줄이거나 늘린다
  const st = bake(person, 'stand');
  person.height = st.height;
  return person;
}

/** 자세를 적용한 정점 배열(자세별로 한 번만 계산). 발바닥이 y = 0에 오게 내린다 */
function bake(person, pose) {
  if (person.info.has(pose)) return person.info.get(pose);
  const P = person.poses[pose] || person.poses.stand, M = P.m;
  let minY = Infinity, maxY = -Infinity;
  for (const p of person.parts) {
    const n = p.pos.length / 3, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), w = p.skinWeight;
    for (let i = 0; i < n; i++) {
      const x = p.pos[i * 3], y = p.pos[i * 3 + 1], z = p.pos[i * 3 + 2];
      const a = p.nor[i * 3], b = p.nor[i * 3 + 1], c = p.nor[i * 3 + 2];
      let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0, sum = 0;
      for (let k = 0; k < 4; k++) {
        const wt = w.getComponent(i, k);
        if (wt <= 0) continue;
        const o = p.skinIndex[i * 4 + k] * 12;
        px += wt * (M[o] * x + M[o + 1] * y + M[o + 2] * z + M[o + 3]);
        py += wt * (M[o + 4] * x + M[o + 5] * y + M[o + 6] * z + M[o + 7]);
        pz += wt * (M[o + 8] * x + M[o + 9] * y + M[o + 10] * z + M[o + 11]);
        nx += wt * (M[o] * a + M[o + 1] * b + M[o + 2] * c);
        ny += wt * (M[o + 4] * a + M[o + 5] * b + M[o + 6] * c);
        nz += wt * (M[o + 8] * a + M[o + 9] * b + M[o + 10] * c);
        sum += wt;
      }
      if (sum > 0) { px /= sum; py /= sum; pz /= sum; } else { px = x; py = y; pz = z; nx = a; ny = b; nz = c; }
      const l = Math.hypot(nx, ny, nz) || 1;
      pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
      nor[i * 3] = nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = nz / l;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    p.baked.set(pose, { pos, nor });
  }
  for (const p of person.parts) { const a = p.baked.get(pose).pos; for (let i = 1; i < a.length; i += 3) a[i] -= minY; }
  const info = { height: maxY - minY, seat: P.seat ? { top: P.seat[0] - minY - 0.09, z: P.seat[1] } : null };
  person.info.set(pose, info);
  return info;
}

const srgb2lin = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const lin2srgb = (c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.min(c, 1) ** (1 / 2.4) - 0.055));

/** 옷 텍스처를 고른 색으로 다시 칠한다: 원래 무늬·주름의 밝고 어두움은 남기고 색만 바꾼다 */
function tinted(p, hex) {
  if (!p.map?.image) return null;
  try {
    if (!p.pixels) {
      const img = p.map.image, cv = document.createElement('canvas');
      cv.width = img.width; cv.height = img.height;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(img, 0, 0);
      p.pixels = cx.getImageData(0, 0, cv.width, cv.height);
    }
    const src = p.pixels.data, out = new ImageData(p.pixels.width, p.pixels.height), d = out.data;
    const c = new THREE.Color(hex), ref = srgb2lin[Math.round(p.lum * 255)] || 0.05;   // THREE.Color는 선형 값
    const lut = [c.r, c.g, c.b].map((v) => { const t = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) t[i] = lin2srgb(Math.min(srgb2lin[i] / ref, 2.5) * v); return t; });
    for (let i = 0; i < src.length; i += 4) {
      const y = Math.round(0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]);
      d[i] = lut[0][y]; d[i + 1] = lut[1][y]; d[i + 2] = lut[2][y]; d[i + 3] = 255;
    }
    const cv = document.createElement('canvas');
    cv.width = out.width; cv.height = out.height;
    cv.getContext('2d').putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.flipY = p.map.flipY; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = p.map.wrapS; t.wrapT = p.map.wrapT;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
    return t;
  } catch (e) { console.warn('옷 색을 바꾸지 못했습니다', e); return null; }
}

/**
 * 사람 메시 그룹. mat(color, map, opt) → 표면 재질.
 * nominal: 서 있을 때의 키(m). cloth: 옷 색(#rrggbb) — 없으면 원래 옷
 */
export function buildPerson(person, mat, { pose = 'stand', nominal = 1.72, cloth = null } = {}) {
  const info = bake(person, person.poses[pose] ? pose : 'stand'), key = person.poses[pose] ? pose : 'stand';
  const s = nominal / person.height, g = new THREE.Group();
  for (const p of person.parts) {
    const b = p.baked.get(key), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
    geo.setIndex(new THREE.BufferAttribute(p.index, 1));
    const own = cloth && p.part === 'clothes' ? tinted(p, cloth) : null;
    g.add(new THREE.Mesh(geo, mat(p.map ? 0xffffff : p.color, own || p.map, { rough: p.rough, cut: p.cut })));
  }
  if (info.seat) {   // 앉은 자세에는 받침(검은 상자)을 같이 둔다
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.44, info.seat.top, 0.4), mat(0x101012, null, { rough: 0.6 }));
    m.position.set(0, info.seat.top / 2, info.seat.z);
    g.add(m);
  }
  g.scale.setScalar(s);
  return g;
}

/**
 * 여러 사람을 한 번에 세운다(극장 템플릿의 낭독자·연주자). 같은 모델·옷 색·부위끼리 한 메시로 합쳐 그리기 횟수를 줄인다.
 * list: [{ person, pose, nominal, cloth, x, y, z, rot(°), seat }] — seat을 주면 앉은 자세의 엉덩이가 그 높이(m)의 좌판에 오게 맞춘다(받침 상자는 안 만든다)
 */
export function buildCrowd(list, mat) {
  const buckets = new Map(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const it of list) {
    const key = it.person.poses[it.pose] ? it.pose : 'stand', info = bake(it.person, key), s = (it.nominal || 1.72) / it.person.height;
    q.setFromAxisAngle(up, ((it.rot || 0) * Math.PI) / 180);
    // 앉은 사람은 좌판 중심이 원점에 오게 당기고, 좌판 높이에 맞춰 올린다
    const off = new THREE.Vector3(0, info.seat && it.seat != null ? it.seat - info.seat.top * s : 0, info.seat ? -info.seat.z * s : 0).applyQuaternion(q);
    m4.compose(new THREE.Vector3(it.x + off.x, (it.y || 0) + off.y, it.z + off.z), q, new THREE.Vector3(s, s, s));
    it.person.parts.forEach((p, i) => {
      const id = `${it.person.key}|${it.cloth || ''}|${i}`;
      if (!buckets.has(id)) buckets.set(id, { p, cloth: it.cloth, pos: [], nor: [], uv: [], idx: [], n: 0 });
      const b = buckets.get(id), src = p.baked.get(key), e = m4.elements, cnt = src.pos.length / 3;
      const pos = new Float32Array(cnt * 3), nor = new Float32Array(cnt * 3);
      for (let k = 0; k < cnt * 3; k += 3) {
        const x = src.pos[k], y = src.pos[k + 1], z = src.pos[k + 2], a = src.nor[k], c = src.nor[k + 2];
        pos[k] = e[0] * x + e[4] * y + e[8] * z + e[12]; pos[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; pos[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        nor[k] = (e[0] * a + e[8] * c) / s; nor[k + 1] = src.nor[k + 1]; nor[k + 2] = (e[2] * a + e[10] * c) / s;   // 회전은 Y축뿐
      }
      const idx = new Uint32Array(p.index.length);
      for (let k = 0; k < idx.length; k++) idx[k] = p.index[k] + b.n;
      b.pos.push(pos); b.nor.push(nor); b.uv.push(p.uv); b.idx.push(idx); b.n += cnt;
    });
  }
  const join = (arrs, T) => { const out = new T(arrs.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } return out; };
  const g = new THREE.Group();
  for (const b of buckets.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(join(b.pos, Float32Array), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(join(b.nor, Float32Array), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(join(b.uv, Float32Array), 2));
    geo.setIndex(new THREE.BufferAttribute(join(b.idx, Uint32Array), 1));
    const own = b.cloth && b.p.part === 'clothes' ? tinted(b.p, b.cloth) : null;
    g.add(new THREE.Mesh(geo, mat(b.p.map ? 0xffffff : b.p.color, own || b.p.map, { rough: b.p.rough, cut: b.p.cut })));
  }
  return g;
}
