import * as THREE from 'three';
import { Kit, chair, musicStand, keyboard, stringOnStand, clarinet, drumKit, personStanding, personSeated } from './props.js';

// 극장(공연장) 도면에서 옮긴 무대 모델.
// 좌표: x = 무대 좌우(객석에서 보아 오른쪽 +), y = 무대 바닥 기준 높이, z = 방화막(Fire Curtain) 선 0, 객석 쪽 +, 무대 안쪽 −. 단위 m.

/**
 * 2026 아라비안 나이트 리딩 공연 극장 (도면 1125의 DWF에서 읽은 좌표, 1:1 mm).
 * 기준: 단면도 방화막 선 x=96609 → z=0, 무대 바닥 y=−70397 → 높이 0. 평면도 중심선 x=29708.5, 방화막 y=−64160.
 * 도면에 숫자로 적힌 값: 프로시니엄 높이(P.A.H) 8.0, 에이프런 폭 14.0, 다리막 개구부 13·12·11·11, 머리막0 하단 6.5, 머리막1 하단 6.8,
 * 객석 바닥과 무대 높이 차 1.1, 배경막 투사 높이 6.708. 배튼 높이와 머리막2–4 하단은 도면에 치수가 없다.
 */
const ARABIAN = {
  // 배튼 번호 1–47의 z 위치(단면도 배튼 선). 5·6번(가변 프로시니엄·메인막)은 평면도 기준
  battens: [3.95, 3.05, 2.21, 0.00, -0.61, -0.70, -0.86, -1.14, -1.46, -1.81, -2.06, -2.23, -2.54, -2.78, -3.04, -3.32, -3.64, -3.90, -4.28, -4.53,
    -4.79, -5.01, -5.25, -5.54, -5.66, -6.02, -6.36, -6.62, -6.95, -7.20, -7.45, -7.67, -8.00, -8.29, -8.54, -8.79, -9.15, -9.44, -9.68, -9.93,
    -10.19, -10.47, -10.93, -11.43, -11.73, -11.87, -12.09],
  // 배튼 높이(기본 9m). Set 2(9번)는 프로젝터를 매다는 높이로 내림
  pipeY: { 9: 7.6 },
  // 머리막(보더): [배튼 번호, 하단 높이]. 머리막0·1 하단은 도면 치수, 2–4는 도면에 치수가 없어 머리막1과 같게 둠
  borders: [[7, 6.5], [14, 6.8], [22, 6.8], [31, 6.8], [40, 6.8]],
  // 다리막(레그): [배튼 번호, 개구부 폭]
  legs: [[15, 13], [23, 12], [32, 11], [41, 11]],
  prosc: { w: 14, h: 8, front: 0.05, back: -0.6 },
  apronEdge: 3.38, stageW: 25.9, backWall: -13.0, pipeHalf: 9.5, legOuter: 9.3,
  houseDrop: 1.1, houseHalf: 10.5,
  // 객석 단: [앞쪽 끝 z, 단 윗면 높이]. 단 깊이 약 0.9m, 뒤로 갈수록 단 높이가 커진다(0.24 → 0.36m)
  rows: [[4.55, -0.864], [5.45, -0.619], [6.35, -0.378], [7.24, -0.140], [8.15, 0.115], [9.04, 0.381], [9.95, 0.647], [10.85, 0.941], [11.76, 1.241],
    [12.66, 1.563], [13.56, 1.878], [14.47, 2.192], [15.38, 2.528], [16.27, 2.867], [17.17, 3.213], [18.07, 3.566], [18.98, 3.926]],
  // 좌석(평면도 DWF의 팔걸이 위치에서 읽음). B열부터 S열까지 18줄, 줄 간격 0.9m, 모두 646석.
  // 구역: [첫 좌석 중심 x, 마지막 좌석 중심 x, 좌석 수]. 좌석 폭은 옆 구역 0.49m, 가운데 구역 0.498m
  seats: {
    firstZ: 5.027, pitch: 0.9, depth: 0.38,   // 팔걸이 앞 끝 z, 줄 간격, 팔걸이 길이
    full: [[-10.204, -5.794, 10], [-4.231, 4.230, 18], [5.798, 10.208, 10]],   // B–Q열(16줄)
    // R열: 가운데는 조정실이 차지해 양 끝 3석씩만. S열: 양옆 6석씩
    extra: [
      [19.428, [[-10.204, -5.794, 10], [-4.231, -3.231, 3], [3.230, 4.230, 3], [5.798, 10.208, 10]]],
      [20.348, [[-8.242, -5.794, 6], [5.798, 8.249, 6]]],
    ],
  },
};

/**
 * 같은 도면 평면도의 무대 배치: 낭독자 의자·보면대 2줄(8 + 6), 뒤쪽 밴드(Cl·Vc·Va·Vn1·Vn2·Guitar·Bass·KEY2·KEY1+지휘·드럼).
 * 위치 [x, z]는 모두 DWF의 기호 중심에서 읽은 값(±0.03m).
 */
const ARABIAN_BAND = {
  // 낭독자: [x, 의자 z]. 보면대는 의자 앞 0.79m
  readers: [[-5.39, -1.62], [-3.85, -1.98], [-2.30, -2.20], [-0.77, -2.30], [0.79, -2.29], [2.32, -2.18], [3.87, -1.96], [5.40, -1.62],
    [-3.85, -0.18], [-2.30, -0.38], [-0.77, -0.50], [0.78, -0.50], [2.32, -0.38], [3.87, -0.15]],
  standGap: 0.79,
  // 연주자: [의자 x, z, 보면대 x, z, 악기 x, z, 악기 종류]
  players: [[-5.39, -7.04, -5.23, -6.27, -5.85, -7.02, 'cl'], [-3.85, -7.19, -3.68, -6.42, -4.31, -7.14, 'vc'], [-2.36, -7.34, -2.20, -6.57, -2.82, -7.29, 'va'],
    [-5.81, -5.10, -5.65, -4.33, -6.28, -5.05, 'vn'], [-4.40, -5.37, -4.24, -4.60, -4.87, -5.30, 'vn']],
  // 기타·베이스: 도면에는 서서 연주하는 사람 그림만 있어 그 자리에 스탠드에 세운 악기를 둔다
  guitars: [[-2.79, -5.32, 1.0], [-1.25, -5.52, 1.15]],
  // 건반: [x, z, 회전, 의자 x, z, 보면대 x, z]
  keys: [[0.92, -5.50, -10.7, 1.07, -6.16, 0.80, -5.12], [3.08, -5.34, -12.5, 3.27, -5.97, 3.04, -4.96]],
  conductorStand: [2.90, -4.36],
  drums: [5.33, -4.64, -25],
};
const STRING_LEN = { vn: 0.6, va: 0.68, vc: 1.25 };

function buildBand(d, mat) {
  const k = new Kit();
  for (const [x, z] of d.readers) { chair(k.at(x, z)); musicStand(k.at(x, z + d.standGap)); }
  for (const [cx, cz, sx, sz, ix, iz, kind] of d.players) {
    chair(k.at(cx, cz)); musicStand(k.at(sx, sz));
    if (kind === 'cl') clarinet(k.at(ix, iz)); else stringOnStand(k.at(ix, iz), STRING_LEN[kind]);
  }
  for (const [x, z, len] of d.guitars) stringOnStand(k.at(x, z), len, 0x3a3f47);
  for (const [x, z, rot, cx, cz, sx, sz] of d.keys) { keyboard(k.at(x, z, rot)); chair(k.at(cx, cz, rot)); musicStand(k.at(sx, sz, rot)); }
  musicStand(k.at(...d.conductorStand));
  drumKit(k.at(...d.drums));
  return k.build(mat);
}

/** 사람이 서거나 앉는 자리: 낭독자는 보면대 앞에 서고, 연주자는 의자에 앉아 자기 보면대를 본다. 기타·베이스는 도면대로 서서 연주 */
function peopleSpots(d) {
  const deg = (dx, dz) => (Math.atan2(dx, dz) * 180) / Math.PI, out = [];
  for (const [x, z] of d.readers) out.push({ role: 'reader', x, z: z + d.standGap - 0.42, rot: 0 });
  for (const [cx, cz, sx, sz] of d.players) out.push({ role: 'player', x: cx, z: cz, rot: deg(sx - cx, sz - cz), seat: 0.45 });
  for (const [x, z] of d.guitars) out.push({ role: 'player', x, z: z - 0.45, rot: 0 });
  for (const [, , rot, cx, cz] of d.keys) out.push({ role: 'player', x: cx, z: cz, rot, seat: 0.45 });
  // 드러머: 드럼 단(높이 0.2) 위 의자(좌판 0.53)
  const [dx, dz, rot] = d.drums, a = (rot * Math.PI) / 180, lx = -0.03, lz = -0.72;
  out.push({ role: 'player', x: dx + lx * Math.cos(a) + lz * Math.sin(a), z: dz - lx * Math.sin(a) + lz * Math.cos(a), rot, seat: 0.53, y: 0.2 });
  return out;
}
/** 사람 모델을 받을 수 없을 때 쓰는 상자 모형 */
function buildPeople(d, mat) {
  const k = new Kit();
  for (const p of peopleSpots(d)) (p.seat ? personSeated(k.at(p.x, p.z, p.rot), p.seat, p.y || 0) : personStanding(k.at(p.x, p.z, p.rot)));
  return k.build(mat);
}
// 낭독자는 옷차림을 섞고, 연주자는 검은 옷(정장 모델의 옷을 검게 칠한 것)
const READERS = [['m-casual'], ['f-suit'], ['m-suit'], ['f-casual'], ['m-senior'], ['f-curly'], ['m-suit', '#e4e0d8'], ['f-suit', '#5a2430']];
const PLAYERS = [['m-suit', '#18181b'], ['f-suit', '#18181b']];
/** 실제 사람 모델로 세운 낭독자·연주자. load(키) → 사람 모델 또는 null, crowd(목록, mat) → 그룹. 하나라도 못 받으면 null */
export async function buildVenuePeople(key, mat, load, crowd) {
  const d = { 'arabian-2026-people': ARABIAN_BAND }[key];
  if (!d) return null;
  const spots = peopleSpots(d), list = [];
  // 필요한 모델을 한꺼번에 받는다
  const keys = [...new Set([...READERS, ...PLAYERS].map((x) => x[0]))], got = new Map((await Promise.all(keys.map(load))).map((p, i) => [keys[i], p]));
  if ([...got.values()].some((p) => !p)) return null;
  let r = 0, pl = 0;
  for (const p of spots) {
    const [model, cloth] = p.role === 'reader' ? READERS[r++ % READERS.length] : PLAYERS[pl++ % PLAYERS.length];
    list.push({ person: got.get(model), pose: p.seat ? 'sit' : 'stand', nominal: model[0] === 'f' ? 1.64 : 1.72, cloth, x: p.x, y: p.y || 0, z: p.z, rot: p.rot, seat: p.seat });
  }
  return crowd(list, mat);
}

export const VENUES = {
  'arabian-2026': { name: '아라비안 나이트 리딩 공연 극장', build: (mat) => buildHall(ARABIAN, mat) },
  'arabian-2026-band': { name: '의자·보면대·악기 (도면 배치)', build: (mat) => buildBand(ARABIAN_BAND, mat) },
  'arabian-2026-people': { name: '사람 (낭독자 14 · 연주자 10)', build: (mat) => buildPeople(ARABIAN_BAND, mat) },
};
export const buildVenue = (key, mat) => (VENUES[key] || VENUES['arabian-2026']).build(mat);

/** 막(주름진 천): 폭 w, 높이 h, 아랫단이 y=0. 정면 +Z */
function curtain(mat, w, h, color) {
  const seg = Math.max(8, Math.round(w / 0.15));
  const geo = new THREE.PlaneGeometry(w, h, seg, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / 0.3) * Math.PI) * 0.06);
  geo.computeVertexNormals();
  geo.translate(0, h / 2, 0);
  return new THREE.Mesh(geo, mat(color));
}

/** 좌석: 좌판·등받이·팔걸이를 색깔별 메시 하나로 합친다(646석이어도 그리기 호출은 2번) */
function buildSeats(d, mat) {
  const S = d.seats, k = new Kit(), cloth = 0x6b2f35, frame = 0x24252a;
  // 그 줄이 놓인 단의 윗면 높이. 마지막 단 뒤(S열)는 같은 높이로 둔다
  const floorAt = (z) => { let y = -d.houseDrop; for (const [z0, top] of d.rows) if (z >= z0) y = top; return y; };
  const row = (z0, blocks) => {
    const y = floorAt(z0), zc = z0 + S.depth / 2;
    for (const [x0, x1, n] of blocks) {
      const w = n > 1 ? (x1 - x0) / (n - 1) : 0.49;
      for (let i = 0; i < n; i++) {
        const x = x0 + w * i;
        k.box(w - 0.08, 0.1, 0.4, cloth, [x, y + 0.42, zc - 0.02]);                    // 좌판
        k.box(w - 0.08, 0.5, 0.08, cloth, [x, y + 0.67, z0 + S.depth + 0.02], [0.14, 0, 0]);   // 등받이(뒤로 조금 기움)
      }
      for (let i = 0; i <= n; i++) k.box(0.07, 0.6, S.depth, frame, [x0 + w * (i - 0.5), y + 0.3, zc]);   // 팔걸이
    }
  };
  for (let i = 0; i < 16; i++) row(S.firstZ + S.pitch * i, S.full);
  for (const [z0, blocks] of S.extra) row(z0, blocks);
  return k.build(mat);
}

function buildHall(d, mat) {
  const g = new THREE.Group();
  const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); g.add(mesh); return mesh; };
  const box = (w, h, dd, x, y, z, color) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mat(color)), x, y + h / 2, z);
  const floor = 0x3b3631, wall = 0x2c2d31, black = 0x1d1e21, pipe = 0x8d939b;
  const P = d.prosc, W = d.stageW, wallH = 12;

  // 무대 바닥(무대 높이 0, 두께 0.3) + 에이프런
  const stageD = P.front - d.backWall;
  // 칠한 무대 바닥은 반광이라 스크린 영상이 은은하게 비친다(화질을 켰을 때)
  const stageMat = mat(floor, null, { rough: 0.42 });
  add(new THREE.Mesh(new THREE.BoxGeometry(W, 0.3, stageD), stageMat), 0, -0.15, d.backWall + stageD / 2);
  add(new THREE.Mesh(new THREE.BoxGeometry(P.w, d.houseDrop, d.apronEdge - P.front), stageMat), 0, -d.houseDrop / 2, (P.front + d.apronEdge) / 2);
  // 객석 바닥(무대보다 1.1m 낮음)
  const houseEnd = d.rows[d.rows.length - 1][0] + 0.9 + 1.5;
  box(d.houseHalf * 2 + 2, 0.2, houseEnd - P.front, 0, -d.houseDrop - 0.2, (P.front + houseEnd) / 2, 0x34302d);

  // 무대 뒷벽. 옆벽과 천장은 열어 둬서 옆·위에서 들여다볼 수 있게 한다
  box(W, wallH, 0.3, 0, -0.3, d.backWall - 0.15, wall);

  // 프로시니엄 벽: 개구부 14 × 8m
  const pz = (P.front + P.back) / 2, pt = P.front - P.back, side = (W - P.w) / 2;
  for (const s of [-1, 1]) box(side, wallH + d.houseDrop, pt, s * (P.w / 2 + side / 2), -d.houseDrop, pz, wall);
  box(P.w, wallH - P.h, pt, 0, P.h, pz, wall);

  // 객석: 단(계단식)
  for (const [z0, top] of d.rows) {
    const rest = houseEnd - z0;
    box(d.houseHalf * 2, top + d.houseDrop, rest, 0, -d.houseDrop, z0 + rest / 2, 0x3a3532);
  }
  const seats = buildSeats(d, mat);
  seats.userData.house = true;   // 무대 뷰에서는 숨긴다(카메라가 객석 뒤쪽에 서므로 앞을 가리지 않게)
  g.add(seats);

  // 배튼(파이프): 배튼 표의 47개 위치. 높이는 도면에 없어 기본 9m로 표시
  const pipeGeo = new THREE.CylinderGeometry(0.024, 0.024, d.pipeHalf * 2, 8);
  pipeGeo.rotateZ(Math.PI / 2);
  d.battens.forEach((z, i) => add(new THREE.Mesh(pipeGeo, mat(pipe)), 0, d.pipeY[i + 1] ?? 9, z));

  // 머리막: 하단 높이부터 10.5m까지, 폭은 배튼 길이보다 조금 넓게
  for (const [n, bottom] of d.borders) add(curtain(mat, d.pipeHalf * 2 + 1.5, 10.5 - bottom, black), 0, bottom, d.battens[n - 1] - 0.05);
  // 다리막: 개구부 안쪽 끝에서 바깥(9.3m)까지, 바닥부터 10m
  for (const [n, open] of d.legs) {
    const w = d.legOuter - open / 2;
    for (const s of [-1, 1]) add(curtain(mat, w, 10, black), s * (open / 2 + w / 2), 0, d.battens[n - 1] - 0.05);
  }
  return g;
}
