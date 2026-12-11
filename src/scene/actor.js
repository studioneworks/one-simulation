import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 배우(사람) 모델. 외부 모델 파일 없이 코드로 만든다: 사람 비례의 몸통·팔다리를 매끈한 단면으로 이어 붙이고
// 옷·피부·머리 색을 나눠 칠한 마네킹 수준이다(얼굴 이목구비는 없다). 자세는 관절 각도 프리셋으로 바꾼다.
// 원점은 발이 놓인 바닥(앉기는 의자 밑 바닥), 정면 +Z, 키 약 1.72m(오브젝트 배율로 조절).

export const POSES = [['stand', '서기'], ['sit', '앉기'], ['arms', '양팔 들기'], ['arm', '한 팔 들기'], ['walk', '걷기']];

// model: public/actors/<model>.glb의 사람 모델(MakeHuman, CC0). tint: 옷을 이 색으로 다시 칠한다(블랙·흰 의상).
// 나머지 색 값은 모델 파일을 받을 수 없을 때(단일 HTML 등) 쓰는 코드 마네킹용이다.
export const LOOKS = [
  { id: 'm-casual', name: '남 · 캐주얼', model: 'm-casual', body: 'm', skin: '#c79a78', hair: '#1c1816', top: '#2f3442', bottom: '#2a2e37', shoes: '#18181a', sleeve: 'short' },
  { id: 'f-casual', name: '여 · 캐주얼', model: 'f-casual', body: 'f', skin: '#d6ab8c', hair: '#2a1c14', top: '#3f5f96', bottom: '#4a628a', shoes: '#e4e1da', sleeve: 'short', longHair: true },
  { id: 'm-suit', name: '남 · 정장', model: 'm-suit', body: 'm', skin: '#c79a78', hair: '#15130f', top: '#22252c', bottom: '#22252c', shoes: '#0e0e10', sleeve: 'long' },
  { id: 'f-dress', name: '여 · 정장', model: 'f-suit', body: 'f', skin: '#d6ab8c', hair: '#1a1411', top: '#3a2a30', bottom: '#3a2a30', shoes: '#1a1114', sleeve: 'long', longHair: true },
  { id: 'm-black', name: '남 · 블랙 (연주자 · 스태프)', model: 'm-suit', tint: '#18181b', body: 'm', skin: '#c79a78', hair: '#1c1816', top: '#141416', bottom: '#141416', shoes: '#0c0c0d', sleeve: 'long' },
  { id: 'f-black', name: '여 · 블랙 (연주자 · 스태프)', model: 'f-suit', tint: '#18181b', body: 'f', skin: '#d6ab8c', hair: '#221812', top: '#141416', bottom: '#141416', shoes: '#0c0c0d', sleeve: 'long', longHair: true },
  { id: 'm-white', name: '남 · 흰 의상', model: 'm-suit', tint: '#dedad2', body: 'm', skin: '#b98a66', hair: '#15130f', top: '#e9e6df', bottom: '#dedad0', shoes: '#cfcabe', sleeve: 'long' },
  { id: 'f-white', name: '여 · 흰 의상', model: 'f-suit', tint: '#dedad2', body: 'f', skin: '#d6ab8c', hair: '#2a1c14', top: '#ece9e2', bottom: '#ece9e2', shoes: '#d8d3c8', sleeve: 'short', longHair: true, skirt: true },
  { id: 'f-sport', name: '여 · 운동복', model: 'f-sport', body: 'f', skin: '#d6ab8c', hair: '#2a1c14', top: '#3f5f96', bottom: '#222226', shoes: '#e4e1da', sleeve: 'short', longHair: true },
  { id: 'm-work', name: '남 · 작업복 (스태프)', model: 'm-work', body: 'm', skin: '#c79a78', hair: '#1c1816', top: '#5f7fb8', bottom: '#5f7fb8', shoes: '#3a2c22', sleeve: 'long' },
  { id: 'm-senior', name: '남 · 조끼 (장년)', model: 'm-senior', body: 'm', skin: '#d9b39a', hair: '#8a8782', top: '#565a4c', bottom: '#4a628a', shoes: '#0e0e10', sleeve: 'long' },
  { id: 'f-curly', name: '여 · 정장 (곱슬머리)', model: 'f-curly', body: 'f', skin: '#7a5238', hair: '#15110e', top: '#3a2a30', bottom: '#3a2a30', shoes: '#1a1114', sleeve: 'long' },
];

// 관절 각도(°). hip/shoulder: [앞으로 들기, 옆으로 벌리기], knee/elbow: 굽히기. [왼쪽(+X), 오른쪽(−X)] 순서
const POSE = {
  stand: { hipY: 0.9, hip: [[2, 3], [-1, 3]], knee: [2, 2], sh: [[4, 7], [-3, 7]], el: [10, 14], lean: 0 },
  sit: { hipY: 0.5, hip: [[88, 4], [88, 4]], knee: [88, 88], sh: [[32, 5], [32, 5]], el: [62, 62], lean: 3 },
  arms: { hipY: 0.9, hip: [[0, 5], [0, 5]], knee: [0, 0], sh: [[8, 152], [8, 152]], el: [14, 14], lean: -2 },
  arm: { hipY: 0.9, hip: [[2, 4], [-1, 3]], knee: [2, 2], sh: [[5, 7], [20, 158]], el: [10, 10], lean: 0 },
  walk: { hipY: 0.885, hip: [[24, 2], [-18, 2]], knee: [8, 26], sh: [[-22, 6], [26, 6]], el: [18, 30], lean: 3 },
};

const SEG = 14, D2R = Math.PI / 180;

/** 가로 단면(타원)을 위에서 아래로 이어 만든 매끈한 통. rings: [y, 가로 반지름, 앞뒤 반지름, 앞뒤 치우침] */
function loft(rings) {
  const pos = [], idx = [];
  for (const [y, rx, rz, cz = 0] of rings) for (let j = 0; j < SEG; j++) {
    const a = (j / SEG) * Math.PI * 2;
    pos.push(Math.cos(a) * rx, y, Math.sin(a) * rz + cz);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < SEG; j++) {
    const a = i * SEG + j, b = i * SEG + ((j + 1) % SEG), c = a + SEG, d = b + SEG;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
/** 달걀꼴 덩어리: 중심 높이 cy, 반지름 (rx, ry, rz). from/to로 위아래 일부만(0 = 맨 위, 1 = 맨 아래) */
function blob(cy, rx, ry, rz, cz = 0, from = 0, to = 1, n = 9) {
  const rings = [];
  for (let i = 0; i <= n; i++) {
    const p = (from + ((to - from) * i) / n) * Math.PI, s = Math.max(Math.sin(p), 0.02);
    rings.push([cy + Math.cos(p) * ry, rx * s, rz * s, cz]);
  }
  return loft(rings);
}
/** 팔다리: 관절(원점)에서 아래로 len. 위 반지름 r0 → 아래 r1, 양 끝은 둥글게. flat = 앞뒤 반지름 비 */
function limb(len, r0, r1, flat = 1) {
  const cap = (y, r, dir) => [[y + dir * r * 0.95, r * 0.25], [y + dir * r * 0.7, r * 0.7], [y + dir * r * 0.3, r * 0.95]];
  const top = cap(0, r0, 1), bot = cap(-len, r1, -1).reverse();
  return loft([...top, [0, r0], [-len * 0.5, (r0 + r1) / 2 * 1.03], [-len, r1], ...bot].map(([y, r]) => [y, r, r * flat]));
}

/** 색별로 합친 사람 메시 그룹. mat(color) → 표면 재질 */
export function buildActor(mat, { pose = 'stand', look = LOOKS[0].id, cloth = null } = {}) {
  const L0 = LOOKS.find((x) => x.id === look) || LOOKS[0], L = cloth ? { ...L0, top: cloth, bottom: cloth } : L0, P = POSE[pose] || POSE.stand, f = L.body === 'f';
  const buckets = new Map();
  const put = (geo, color, node) => {
    node.updateWorldMatrix(true, false);
    geo.applyMatrix4(node.matrixWorld);
    if (!buckets.has(color)) buckets.set(color, []);
    buckets.get(color).push(geo);
  };
  const node = (parent, x = 0, y = 0, z = 0) => { const n = new THREE.Object3D(); n.position.set(x, y, z); n.rotation.order = 'ZXY'; parent?.add(n); return n; };
  const k = f ? 0.955 : 1;   // 여성 체형은 전체를 조금 작게
  const root = node(null, 0, P.hipY * k, 0);
  root.scale.setScalar(k);
  const sitting = pose === 'sit';

  // 골반 · 몸통
  const hipW = f ? 0.17 : 0.162, waist = f ? 0.118 : 0.137, chest = f ? 0.158 : 0.178, shW = f ? 0.165 : 0.19;
  put(loft([[0.14, waist * 1.04, 0.094], [0.08, hipW * 0.98, 0.108], [0.01, hipW, 0.112, -0.005], [-0.06, hipW * 0.82, 0.1, -0.005], [-0.1, 0.06, 0.06]]), L.bottom, root);
  const torso = node(root);
  torso.rotation.x = P.lean * D2R;
  put(loft([[0.12, waist * 1.05, 0.096], [0.2, waist, 0.09], [0.32, chest * 0.9, f ? 0.108 : 0.104, 0.008], [0.42, chest, f ? 0.118 : 0.112, f ? 0.018 : 0.008],
    [0.49, shW * 0.97, 0.1, 0.002], [0.535, shW * 0.72, 0.082], [0.56, 0.062, 0.06]]), L.top, torso);
  if (L.sleeve === 'none') put(loft([[0.5, 0.11, 0.085, 0.004], [0.545, shW * 0.74, 0.084], [0.566, 0.064, 0.062]]), L.skin, torso);   // 어깨가 드러나는 옷
  // 목 · 머리 · 머리카락
  put(loft([[0.62, 0.046, 0.05, 0.004], [0.54, 0.052, 0.055]]), L.skin, torso);
  const head = node(torso, 0, 0.72, 0.012);
  put(blob(0, 0.076, 0.112, 0.094), L.skin, head);
  put(loft([[0.005, 0.012, 0.02, 0.092], [-0.03, 0.017, 0.03, 0.09], [-0.045, 0.012, 0.012, 0.088]]), L.skin, head);   // 코
  put(blob(0.008, 0.084, 0.118, 0.102, -0.004, 0, 0.4), L.hair, head);   // 이마 선까지 덮는 머리
  put(loft([[0.045, 0.083, 0.06, -0.046], [-0.05, 0.078, 0.05, -0.058], [-0.1, 0.06, 0.035, -0.06]]), L.hair, head);   // 뒤통수
  if (L.longHair) put(loft([[-0.02, 0.085, 0.05, -0.058], [-0.14, 0.092, 0.045, -0.07], [-0.26, 0.085, 0.03, -0.085], [-0.3, 0.05, 0.015, -0.088]]), L.hair, head);

  // 팔: 어깨 → 팔꿈치 → 손
  [1, -1].forEach((s, i) => {
    const sh = node(torso, s * shW * 0.9, 0.482, 0);
    sh.rotation.set(-P.sh[i][0] * D2R, 0, s * P.sh[i][1] * D2R);
    const sleeve = L.sleeve === 'none' ? L.skin : L.top, r = f ? 0.043 : 0.05;
    put(limb(0.29, r, r * 0.84), sleeve, sh);
    const el = node(sh, 0, -0.29, 0);
    el.rotation.x = -P.el[i] * D2R;
    put(limb(0.25, r * 0.82, r * 0.6), L.sleeve === 'long' ? L.top : L.skin, el);
    put(blob(-0.33, 0.021, 0.085, 0.04), L.skin, el);
  });

  // 다리: 엉덩이 → 무릎 → 발
  [1, -1].forEach((s, i) => {
    const hip = node(root, s * 0.088, 0, 0);
    hip.rotation.set(-P.hip[i][0] * D2R, 0, s * P.hip[i][1] * D2R);
    const bare = L.skirt, r = f ? 0.078 : 0.082;
    put(limb(0.42, r, r * 0.68), bare && !sitting ? L.skin : L.bottom, hip);
    const knee = node(hip, 0, -0.42, 0);
    knee.rotation.x = P.knee[i] * D2R;
    put(limb(0.4, r * 0.66, r * 0.46), bare ? L.skin : L.bottom, knee);
    const foot = node(knee, 0, -0.4, 0);
    foot.rotation.x = (P.hip[i][0] - P.knee[i]) * D2R;   // 발바닥은 바닥과 나란하게
    put(loft([[0.02, 0.036, 0.045, -0.01], [-0.02, 0.043, 0.07, 0.01], [-0.055, 0.047, 0.125, 0.055], [-0.078, 0.045, 0.125, 0.057]]), L.shoes, foot);
  });
  // 치마: 서 있을 때는 허리에서 무릎까지 퍼지는 통, 앉으면 허벅지를 덮는 색으로 대신한다
  if (L.skirt && !sitting) put(loft([[0.14, waist * 1.06, 0.098], [0.02, hipW * 1.04, 0.12], [-0.2, hipW * 1.25, 0.16], [-0.44, hipW * 1.45, 0.2]]), L.bottom, root);

  const g = new THREE.Group();
  for (const [color, geos] of buckets) {
    const merged = mergeGeometries(geos);
    merged.computeVertexNormals();
    g.add(new THREE.Mesh(merged, mat(new THREE.Color(color).getHex())));
    for (const x of geos) x.dispose();
  }
  return g;
}
