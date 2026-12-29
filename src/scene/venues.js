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

/**
 * 서울씨어터 101 (블랙박스형 소극장). 무대기계장치 평면도(MS-053)·단면도(MS-052) DWG 좌표, 1:1 mm.
 * 기준: 평면도에서 객석 단 맨 앞선 x=434039 → z=0(객석 쪽 +, 스크린 쪽 −), 배튼·스크린 중심선 y=−34954 → x=0. 바닥(1층 EL+40.90) → 높이 0.
 * 도면에 있는 값: 벽 안쪽 면, 객석 단 10줄(0.9m 간격, 단 높이 0.25m씩), 좌석 15석×10줄(8 + 통로 + 7), 휠체어석 4 + 동반석 4,
 * 갤러리(높이 3.0m, 난간 1.2m), 천장에 매단 캣워크 5개(바닥 5.8m), 그리드 프레임(5.8m), 배튼 7개(S1–S4 장치 5.3m, SUS1–3 조명 4.75m),
 * 스크린 위치·폭 5.8m, 천장 슬래브 아래 7.7m. 객석은 접이식(단면도에 접은 모양도 그려져 있음)이고 모델은 펼친 상태.
 */
const SEOUL101 = {
  // 벽 안쪽 면: 왼쪽(객석에서 보아) x, 오른쪽 x, 스크린 쪽 끝벽 z, 객석 뒤 벽 z, 천장 높이
  wallL: -6.2, wallR: 6.68, wallStage: -8.386, wallBack: 11.04, ceiling: 7.7,
  // 객석 단: 맨 뒤 줄(0)부터 맨 앞 줄(9)까지. 줄 i의 뒤끝 z = 9.0 − 0.9i, 단 윗면 = 0.25 + (9 − i) × 0.25
  rows: 10, rowBack: 9.0, pitch: 0.9, rise: 0.25, deckHalf: [-4.4, 4.4],
  // 좌석 중심 x(15석): 왼쪽 8석, 통로(약 1.1m, 가운데 계단), 오른쪽 7석. 좌석 폭 0.5m
  seatX: [-4.05, -3.55, -3.05, -2.55, -2.05, -1.55, -1.05, -0.55, 1.05, 1.55, 2.05, 2.55, 3.05, 3.55, 4.05],
  aisle: [-0.3, 0.8],
  // 맨 앞 단 앞 바닥(z 0 ~ −1.3)의 휠체어석 [x0, x1]과 동반석 x
  wheel: [[-4.4, -3.5], [-3.0, -2.1], [2.1, 3.0], [3.5, 4.4]], companion: [-3.23, -1.82, 1.81, 3.24], wheelDepth: 1.3,
  // 갤러리: 바닥 3.0m, 안쪽 개구부 [x0, x1, z0, z1]
  gallery: { y: 3.0, rail: 1.2, open: [-4.9, 4.9, -7.4, 9.0] },
  // 캣워크(천장에 매단 다리): [앞 z, 뒤 z], 바닥 5.8m, 길이는 갤러리 사이 10m
  catwalks: [[9.63, 10.99], [6.42, 7.73], [3.42, 4.68], [0.18, 1.49], [-2.87, -1.74]], catY: 5.8, catHalf: 5.0,
  // 배튼: [이름, z, 높이, 길이]. 길이는 무대기계장치 리스트 값
  battens: [['S1', -4.471, 5.31, 9.4], ['SUS1', -4.931, 4.75, 9.0], ['S2', -5.371, 5.31, 9.4], ['SUS2', -5.831, 4.75, 9.2],
    ['S3', -6.251, 5.31, 9.3], ['SUS3', -6.711, 4.75, 8.85], ['S4', -7.161, 5.31, 8.82]],
  grid: { y: 5.85, z0: -3.70, z1: -8.37, half: 5.0 },
};

function buildBlackBox(d, mat) {
  const g = new THREE.Group(), k = new Kit(), house = new Kit();
  const floor = 0x2a2827, wall = 0x1d1e21, black = 0x16171a, steel = 0x3a3d42, pipe = 0x8d939b, deck = 0x2e2b29, cloth = 0x2b2d33, frame = 0x24252a;
  const W = d.wallR - d.wallL, cx = (d.wallL + d.wallR) / 2, L = d.wallBack - d.wallStage, cz = (d.wallBack + d.wallStage) / 2;
  // 바닥(두께 0.2, 윗면 0)과 두 끝벽. 옆벽·천장은 앱에서 켜고 끌 수 있게 프로젝트의 평면 오브젝트로 둔다
  k.box(W, 0.2, L, floor, [cx, -0.1, cz]);
  k.box(W, d.ceiling, 0.3, wall, [cx, d.ceiling / 2, d.wallStage - 0.15]);
  k.box(W, d.ceiling, 0.3, wall, [cx, d.ceiling / 2, d.wallBack + 0.15]);

  // 객석 단(펼친 상태): 줄마다 단 윗면까지 채운 상자. 좌석은 무대 뷰에서 숨길 수 있게 따로 모은다
  const [dx0, dx1] = d.deckHalf, dw = dx1 - dx0;
  for (let i = 0; i < d.rows; i++) {
    const zb = d.rowBack - d.pitch * i, top = d.rise * (d.rows - i), zc = zb - d.pitch / 2;
    k.box(dw, top, d.pitch, deck, [(dx0 + dx1) / 2, top / 2, zc]);
    // 가운데 통로 계단: 단 사이에 반 단 높이 디딤판
    k.box(d.aisle[1] - d.aisle[0], 0.02, 0.45, 0x4a4540, [(d.aisle[0] + d.aisle[1]) / 2, top + 0.01, zc]);
    for (const x of d.seatX) seat(house, x, top, zb - 0.45);
  }
  // 휠체어석(바닥 표시)과 동반석
  for (const [x0, x1] of d.wheel) k.box(x1 - x0, 0.01, d.wheelDepth, 0x2f4a6b, [(x0 + x1) / 2, 0.005, -d.wheelDepth / 2]);
  for (const x of d.companion) seat(house, x, 0, -0.3);
  function seat(kit, x, y, z) {   // 좌석 중심 z. 등받이는 뒤(+z)
    kit.box(0.44, 0.1, 0.42, cloth, [x, y + 0.42, z - 0.02]);
    kit.box(0.44, 0.5, 0.08, cloth, [x, y + 0.67, z + 0.21], [0.14, 0, 0]);
    kit.box(0.05, 0.6, 0.45, frame, [x - 0.25, y + 0.3, z]);
  }

  // 갤러리(3.0m): 벽에서 안쪽 개구부까지의 바닥판과 안쪽 난간
  const G = d.gallery, [ox0, ox1, oz0, oz1] = G.open, gy = G.y;
  const slab = (x0, x1, z0, z1) => k.box(x1 - x0, 0.2, z1 - z0, steel, [(x0 + x1) / 2, gy - 0.1, (z0 + z1) / 2]);
  slab(d.wallL, ox0, d.wallStage, d.wallBack); slab(ox1, d.wallR, d.wallStage, d.wallBack);
  slab(ox0, ox1, oz1, d.wallBack); slab(ox0, ox1, d.wallStage, oz0);
  const rail = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(x1 - x0, z1 - z0);
    for (const h of [G.rail, G.rail / 2]) k.box(0.05, 0.05, len, steel, [(x0 + x1) / 2, gy + h, (z0 + z1) / 2], [0, a, 0]);
    const n = Math.max(1, Math.round(len / 1.5));
    for (let i = 0; i <= n; i++) k.box(0.05, G.rail, 0.05, steel, [x0 + ((x1 - x0) * i) / n, gy + G.rail / 2, z0 + ((z1 - z0) * i) / n]);
  };
  rail(ox0, oz0, ox0, oz1); rail(ox1, oz0, ox1, oz1); rail(ox0, oz1, ox1, oz1); rail(ox0, oz0, ox1, oz0);

  // 캣워크: 바닥판 + 양옆 난간 + 천장까지 매단 봉
  for (const [z0, z1] of d.catwalks) {
    const zc = (z0 + z1) / 2, w = z1 - z0, len = d.catHalf * 2;
    k.box(len, 0.08, w, steel, [0, d.catY - 0.04, zc]);
    for (const z of [z0, z1]) {
      k.box(len, 0.05, 0.05, steel, [0, d.catY + 1.1, z]);
      for (let x = -d.catHalf; x <= d.catHalf + 1e-6; x += 2.5) k.box(0.04, d.ceiling - d.catY, 0.04, steel, [x, (d.catY + d.ceiling) / 2, z]);
    }
  }
  // 그리드 프레임(배튼 위 5.85m)과 배튼
  const Gr = d.grid;
  for (const x of [-Gr.half, Gr.half]) k.box(0.1, 0.1, Gr.z0 - Gr.z1, steel, [x, Gr.y, (Gr.z0 + Gr.z1) / 2]);
  for (const z of [Gr.z0, Gr.z1]) k.box(Gr.half * 2, 0.1, 0.1, steel, [0, Gr.y, z]);
  for (const [, z, y, len] of d.battens) {
    k.cyl(0.024, len, pipe, [0, y, z], [0, 0, Math.PI / 2]);
    for (const s of [-1, 1]) k.cyl(0.004, Gr.y - y, pipe, [s * (len / 2 - 0.3), (Gr.y + y) / 2, z]);
  }
  g.add(k.build(mat));
  const seats = house.build(mat);
  seats.userData.house = true;   // 무대 뷰에서는 숨긴다
  g.add(seats);
  return g;
}

/**
 * 서울씨어터 202 (서울연극창작센터 5층, 프로시니엄형, 고정석 202석). 무대기계장치 평면도(MS-004-1)·단면도(MS-003) DWG(2026-02-11), 1:1 mm,
 * 서울연극창작센터 홈페이지의 극장기술정보 PDF(무대 기본 치수). 출처: https://stccenter.or.kr/user/introduce/02_2.do
 * 기준: 평면도 프로시니엄 벽 무대 쪽 면 x=388909 → z=0(영점선, 객석 쪽 +), 프로시니엄 중심 y=18542 → x=0(객석에서 보아 오른쪽 +, 도면 y가 작은 쪽),
 * 단면도 무대 바닥 y=9975 → 높이 0. 단면도 x + 360899 = 평면도 x(X5 통로심 27278 ↔ 388177).
 * DWG에서 읽은 값: 프로시니엄 개구부(폭 10.0, 벽 두께 0.38), 무대 앞선 z 1.215(폭 9.7), 객석 단 11줄(0.9m 간격, 단 높이 0.46m씩, 1열 바닥 −0.6),
 * 좌석 위치(폭 0.54m 간격, 줄마다 반 칸 엇갈림), 객석 옆벽 ±6.76, 무대탑 옆벽(−8.64, +7.89), 배튼 24개 z·길이, 천장 조명 걸이대 CL1·CL2·PB·AP 위치,
 * 갤러리 바닥 높이(단면도 난간 선 아래, 4.0·8.2·10.8).
 * 기술정보 PDF의 값: 프로시니엄 높이 5.86, 그리드 하면 13.64, 배튼 상한 12.5, 옆무대 벽(무대 우측 −14.76, 좌측 +11.29), 무대탑 뒷벽 −8.65, 뒷무대 뒷벽 −11.4,
 * 객석 뒷벽 15.0, 갤러리 안쪽 끝 ±7.0, 뒤 갤러리 −7.75.
 * 가정값: 옆무대 깊이(무대탑과 같게)·천장 6m, 뒷무대 폭(무대탑과 같게)·천장 8m, 뒷무대 배튼 7m, 천장 걸이대 높이(단면도 천장 브리지 6.8), 배튼 높이(도면처럼 상한 12.5에 올린 상태).
 * 기술정보 PDF는 "객석 바닥 = 0"이라고 적었지만 단면도는 1열 바닥이 무대보다 0.6m 낮게 그려져 있어 단면도를 따랐다.
 */
const SEOUL202 = {
  prosc: { half: 5.0, h: 5.86, t: 0.38 },
  apron: { z: 1.215, half: 4.85 },
  fly: { l: -8.64, r: 7.89, back: -8.65 },        // x: 무대 우측(객석에서 보아 왼쪽) −, 무대 좌측 +
  wing: { l: -14.76, r: 11.29 },                   // 옆무대 벽(기술정보 PDF)
  rearBack: -11.4, gridY: 13.64, battenY: 12.5, rearBattenY: 7.0,
  houseHalf: 6.762, houseBack: 15.0, houseCeil: 6.6,
  // 객석 단: 1열 앞 끝 z, 줄 간격, 줄마다 단 윗면 높이(1열 → 11열)
  rowFront: 2.665, pitch: 0.9, rowY: [-0.6, -0.14, 0.32, 0.78, 1.24, 1.7, 2.16, 2.62, 3.08, 3.54, 4.0],
  // 좌석: 줄마다 [첫 좌석 중심 x, 좌석 수] 묶음. 좌석 간격 0.54m, x가 작아지는 쪽으로 늘어선다
  seatPitch: 0.54,
  seats: [
    [[4.547, 8], [-0.773, 8]],                                   // 1열 16석
    ...Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? [[5.627, 10], [-1.043, 9]] : [[5.357, 9], [-0.773, 10]])),   // 2–9열 19석
    [[5.627, 10], [-0.773, 10]],                                 // 10열 20석
    [[5.627, 10], [-0.773, 2], [-5.093, 2]],                     // 11열 14석 + 휠체어석 3
  ],
  wheel: [-1.6, -4.5],   // 11열 휠체어석 자리 x 범위
  // 배튼: [이름, z, 길이]. MAIN은 메인막
  battens: [['MAIN', -0.339, 13.2], ['S1', -0.619, 13.2], ['S2', -0.899, 13.2], ['S3', -1.179, 13.2], ['SUS1', -1.499, 13.2], ['S4', -1.819, 13.2],
    ['S5', -2.141, 13.2], ['S6', -2.441, 13.2], ['SUS2', -2.741, 13.2], ['S7', -3.041, 13.2], ['S8', -3.341, 13.2], ['S9', -3.641, 13.2],
    ['SUS3', -3.941, 13.2], ['S10', -4.241, 13.2], ['S11', -4.541, 13.2], ['S12', -4.841, 13.2], ['SUS4', -5.141, 13.2], ['S13', -5.441, 13.2],
    ['S14', -5.741, 13.2], ['S15', -6.041, 13.2]],
  rearBattens: [['SUS5', -8.785, 9.7], ['S16', -9.265, 9.7], ['SUS6', -9.765, 9.7], ['S17', -10.265, 9.7]],
  // 객석 위 천장 걸이대: [이름, z, 길이]. 높이는 단면도의 천장 브리지 높이
  houseBattens: [['AP', 0.965, 11], ['PB', 1.465, 11], ['CL1', 4.492, 11], ['CL2', 6.732, 11]], houseBattenY: 6.8,
  galleries: [{ y: 4.0, z1: -8.65 }, { y: 8.2, z1: -7.75 }, { y: 10.8, z1: -7.75 }], galleryIn: 7.0, backGallery: -7.75,
};

function buildProscenium202(d, mat) {
  const g = new THREE.Group(), k = new Kit(), house = new Kit();
  const floor = 0x2a2827, wall = 0x1d1e21, steel = 0x3a3d42, pipe = 0x8d939b, deck = 0x2e2b29, cloth = 0x2b2d33, frame = 0x24252a;
  const P = d.prosc, F = d.fly, W = d.wing;
  const slab = (x0, x1, z0, z1, y, t, c) => k.box(x1 - x0, t, z1 - z0, c, [(x0 + x1) / 2, y - t / 2, (z0 + z1) / 2]);
  // 무대 바닥(두께 0.3): 무대탑 + 옆무대 + 뒷무대 + 앞무대(에이프런)
  slab(W.l, W.r, F.back, 0, 0, 0.3, floor);
  slab(F.l, F.r, d.rearBack, F.back, 0, 0.3, floor);
  slab(-P.half, P.half, 0, P.t, 0, 0.3, floor);
  slab(-d.apron.half, d.apron.half, P.t, d.apron.z, 0, 0.6, floor);
  // 벽: 무대탑 옆벽(그리드 위까지), 뒷무대 뒷벽, 옆무대 끝벽. 높이 기준은 그리드 상면 + 여유
  const towerH = d.gridY + 2.5;
  for (const x of [F.l, F.r]) k.box(0.3, towerH - 6, -F.back, wall, [x + Math.sign(x) * 0.15, 6 + (towerH - 6) / 2, F.back / 2]);   // 옆무대 위쪽만 막음(아래는 옆무대로 열림)
  k.box(F.r - F.l, 8, 0.3, wall, [(F.l + F.r) / 2, 4, d.rearBack - 0.15]);
  k.box(F.r - F.l, towerH - 8, 0.3, wall, [(F.l + F.r) / 2, 8 + (towerH - 8) / 2, F.back - 0.15]);
  for (const x of [W.l, W.r]) k.box(0.3, 6, -F.back, wall, [x + Math.sign(x) * 0.15, 3, F.back / 2]);
  // 프로시니엄 벽: 개구부 10.0 × 5.86m. 양옆은 무대탑 벽까지
  const pz = P.t / 2;
  k.box(-P.half - F.l, towerH, P.t, wall, [(F.l - P.half) / 2, towerH / 2 - 0.6, pz]);
  k.box(F.r - P.half, towerH, P.t, wall, [(F.r + P.half) / 2, towerH / 2 - 0.6, pz]);
  k.box(P.half * 2, towerH - P.h, P.t, wall, [0, P.h + (towerH - P.h) / 2, pz]);

  // 객석: 1열 앞 바닥(무대 앞선까지), 단, 옆벽(객석 천장 높이까지), 뒷벽
  const H = d.houseHalf, y0 = d.rowY[0], back = d.rowFront + d.pitch * d.rowY.length;
  k.box(H * 2, 0.2, back - d.apron.z, 0x34302d, [0, y0 - 0.1, (d.apron.z + back) / 2]);
  d.rowY.forEach((y, i) => {
    if (i === 0) return;
    const z0 = d.rowFront + d.pitch * i, z1 = d.houseBack;
    k.box(H * 2, y - y0, z1 - z0, deck, [0, (y + y0) / 2, (z0 + z1) / 2]);
  });
  for (const s of [-1, 1]) k.box(0.3, d.houseCeil - y0, d.houseBack - P.t, wall, [s * (H + 0.15), (d.houseCeil + y0) / 2, (P.t + d.houseBack) / 2]);
  k.box(H * 2, d.houseCeil - d.rowY.at(-1), 0.3, wall, [0, (d.houseCeil + d.rowY.at(-1)) / 2, d.houseBack + 0.15]);
  // 좌석: 줄마다 단 위, 등받이는 뒤(+z)
  d.seats.forEach((blocks, i) => {
    const y = d.rowY[i], zc = d.rowFront + d.pitch * i + 0.5;
    for (const [x0, n] of blocks) for (let j = 0; j < n; j++) {
      const x = x0 - d.seatPitch * j;
      house.box(0.46, 0.1, 0.44, cloth, [x, y + 0.42, zc - 0.02]);
      house.box(0.46, 0.52, 0.08, cloth, [x, y + 0.68, zc + 0.22], [0.14, 0, 0]);
      house.box(0.06, 0.6, 0.48, frame, [x + 0.27, y + 0.3, zc]);
    }
  });
  const [wx0, wx1] = d.wheel, wy = d.rowY.at(-1);
  k.box(wx0 - wx1, 0.01, 0.9, 0x2f4a6b, [(wx0 + wx1) / 2, wy + 0.005, d.rowFront + d.pitch * 10 + 0.45]);

  // 갤러리(양옆 + 뒤): 바닥판 + 안쪽 난간
  for (const G of d.galleries) {
    for (const [x0, x1] of [[F.l, -d.galleryIn], [d.galleryIn, F.r]]) {
      k.box(x1 - x0, 0.15, -G.z1, steel, [(x0 + x1) / 2, G.y - 0.075, G.z1 / 2]);
      const xi = x0 < 0 ? x1 : x0;
      k.box(0.05, 0.05, -G.z1, steel, [xi, G.y + 1.1, G.z1 / 2]);
    }
    if (G.z1 > F.back) k.box(F.r - F.l, 0.15, G.z1 - F.back, steel, [(F.l + F.r) / 2, G.y - 0.075, (G.z1 + F.back) / 2]);
  }
  // 그리드 프레임과 배튼(도면처럼 상한에 올린 상태)
  k.box(F.r - F.l, 0.1, 0.1, steel, [(F.l + F.r) / 2, d.gridY, 0]);
  k.box(F.r - F.l, 0.1, 0.1, steel, [(F.l + F.r) / 2, d.gridY, F.back]);
  for (const x of [-d.galleryIn, d.galleryIn]) k.box(0.1, 0.1, -F.back, steel, [x, d.gridY, F.back / 2]);
  const bat = (list, y, top) => {
    for (const [, z, len] of list) {
      k.cyl(0.024, len, pipe, [0, y, z], [0, 0, Math.PI / 2]);
      for (const s of [-1, 1]) k.cyl(0.004, top - y, pipe, [s * (len / 2 - 0.3), (top + y) / 2, z]);
    }
  };
  bat(d.battens, d.battenY, d.gridY);
  bat(d.rearBattens, d.rearBattenY, 8.0);
  bat(d.houseBattens, d.houseBattenY, d.houseCeil + 0.4);
  g.add(k.build(mat));
  const seats = house.build(mat);
  seats.userData.house = true;   // 무대 뷰에서는 숨긴다
  g.add(seats);
  return g;
}

/**
 * 연희예술극장 (서대문구 연희동, 가변형 평무대 공간 약 100평). 극장이 공유한 도면(소극장 협회 2022-10-09) DWG, 1:1 mm.
 * 출처: 연희예술극장 링크 페이지 https://litt.ly/yeonheeart 의 "Catalog (도면 및 장비리스트)" 구글 드라이브.
 * 기준: 평면도 큰 방(x 12196–23088, y 40374–51819) 가운데 → 원점. 관객은 조정실 쪽(도면 x가 큰 쪽)에 앉아 도면 x가 작은 쪽을 본다고 두었다:
 * z = (도면 x − 17642)/1000(객석 쪽 +), x = (도면 y − 46096)/1000(객석에서 보아 오른쪽 +). 바닥 → 높이 0.
 * DWG에서 읽은 값: 벽 안쪽 선(평면도), 기둥, 조명 파이프 19개 위치·길이(회로도 1-1~1-7, 2-1~2-5, 3-1~3-7), 측면도 천장 4.9·파이프 4.139.
 * 관객 방향은 고정 객석이 없어 정해져 있지 않다. 카탈로그(2026 연희 카탈로그.pdf 21쪽)의 조정실 쪽에서 끝벽 투사를 찍은 사진과, 평면도의 "Stage" 글자가
 * 방 가운데·"Control RM"이 도면 x가 큰 쪽에 있는 것을 보고 이 방향으로 두었다. 카탈로그 기준 덧마루 객석 80석.
 * 가정값: 분장실 칸막이 높이 2.4(도면에 높이 없음). 측면도에 2.479m 높이 바닥(2층 공간)이 그려져 있지만
 * 평면도에 어느 방인지 표시가 없어 넣지 않았다.
 */
const YEONHEE = {
  cx: 17642, cy: 46096, ceil: 4.9, pipeY: 4.139,
  // 벽 안쪽 선(도면 mm)
  outline: [[13504, 51438], [11491, 51438], [11491, 48306], [12395, 48306], [12395, 47768], [8267, 47768], [7374, 42591], [9212, 40374], [11954, 40374],
    [11954, 42164], [12502, 42164], [12502, 41534], [12196, 41534], [12196, 40374], [18877, 40374], [18877, 41592], [18723, 41592], [18723, 42125],
    [19263, 42125], [19263, 41590], [19098, 41590], [19098, 40400], [23088, 40400], [23088, 45056], [23288, 45056], [23288, 45956], [23078, 45956],
    [23078, 46045], [23055, 46045], [23055, 46270], [23300, 46270], [23300, 48415], [25860, 48415], [25860, 51291], [25510, 51291], [25510, 51826],
    [31490, 51826], [31490, 57572], [26104, 57572], [26104, 57504], [25454, 57504], [25454, 57564], [19334, 57564], [19334, 57539], [18704, 57539],
    [18704, 58149], [14111, 58149], [14111, 57544], [13711, 57539], [13711, 52039], [14049, 52039], [14049, 51375], [13504, 51375]],
  // 안쪽 벽·기둥: [x0, y0, x1, y1] 도면 mm(직사각형), 높이(없으면 천장까지)
  inner: [
    [14900, 51819, 18713, 52039], [18704, 54337, 18904, 57539],   // 왼쪽 위 방과 큰 방 사이 벽, 왼쪽 위 방과 오른쪽 위 공간 사이 벽
    [18705, 47865, 19240, 48415], [18713, 51389, 19358, 52019],   // 기둥
    [23282, 48415, 23332, 49415], [23282, 50886, 23332, 51826],   // 조정실 벽(가운데는 창)
  ],
  // 분장실 칸막이(도면 선), 높이 2.4 가정
  partitions: [[[9227, 47768], [9227, 44028], [9780, 43320]], [[10580, 42910], [11954, 42164]]], partH: 2.4,
  // 조명 파이프: [도면 x 목록, 도면 y0, y1]
  pipes: [
    [[12978, 14478, 15978, 17478, 18978, 20478, 21978], 42514, 47514],   // 3-1 ~ 3-7
    [[15188, 16688, 18188, 19688, 21188], 48629, 51129],                // 2-1 ~ 2-5
    [[14742, 16242, 17742, 20052, 21552, 23052, 24552], 52139, 57139],  // 1-1 ~ 1-7
  ],
};

function buildFlexSpace(d, mat) {
  const g = new THREE.Group(), k = new Kit();
  const wall = 0x1d1e21, pipe = 0x8d939b, floorC = 0x2a2827;
  const X = (y) => (y - d.cy) / 1000, Z = (x) => (x - d.cx) / 1000;
  const pts = d.outline.map(([x, y]) => [X(y), Z(x)]);
  // 바닥: 벽 안쪽 선 모양 그대로(두께 0.2, 윗면 0). Shape는 XY 평면이라 x→X, y→−Z로 그린 뒤 눕힌다
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);   // (x, −z, 0..0.2) → (x, 0..0.2, z)
  geo.translate(0, -0.2, 0);
  const fl = new THREE.Mesh(geo, mat(floorC, null, { rough: 0.6 }));
  g.add(fl);
  // 벽: 안쪽 선의 각 변을 바깥으로 0.2m 두께, 천장 높이까지
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length]; area += x0 * z1 - x1 * z0; }
  const out = area > 0 ? 1 : -1;   // 벽 두께(0.2m)는 안쪽 선 바깥으로
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.01) continue;
    const nx = (out * (z1 - z0)) / len, nz = (-out * (x1 - x0)) / len;
    k.box(0.2, d.ceil, len + 0.2, wall, [(x0 + x1) / 2 + nx * 0.1, d.ceil / 2, (z0 + z1) / 2 + nz * 0.1], [0, Math.atan2(x1 - x0, z1 - z0), 0]);
  }
  for (const [ax, ay, bx, by, h = d.ceil] of d.inner) {
    const x0 = X(ay), x1 = X(by), z0 = Z(ax), z1 = Z(bx);
    k.box(Math.abs(x1 - x0), h, Math.abs(z1 - z0), wall, [(x0 + x1) / 2, h / 2, (z0 + z1) / 2]);
  }
  for (const line of d.partitions) for (let i = 0; i + 1 < line.length; i++) {
    const [x0, z0] = [X(line[i][1]), Z(line[i][0])], [x1, z1] = [X(line[i + 1][1]), Z(line[i + 1][0])];
    k.box(0.08, d.partH, Math.hypot(x1 - x0, z1 - z0), 0x2c2d31, [(x0 + x1) / 2, d.partH / 2, (z0 + z1) / 2], [0, Math.atan2(x1 - x0, z1 - z0), 0]);
  }
  // 조명 파이프(천장에 고정, 4.139m)
  for (const [xs, y0, y1] of d.pipes) {
    const xa = X(y0), xb = X(y1), len = xb - xa;
    for (const px of xs) {
      const z = Z(px);
      k.cyl(0.024, len, pipe, [(xa + xb) / 2, d.pipeY, z], [0, 0, Math.PI / 2]);
      for (const s of [-1, 1]) k.cyl(0.006, d.ceil - d.pipeY, pipe, [(xa + xb) / 2 + s * (len / 2 - 0.3), (d.ceil + d.pipeY) / 2, z]);
    }
  }
  g.add(k.build(mat));
  return g;
}

/**
 * 보광극장 (용산구 장문로 19길 4 지하, 30석 소극장). 극장 홈페이지 기술자료 https://bktheater.com/posts/1 의
 * "보광극장_무대도면.png"(무대 평면도, 2026-08-19)와 "보광극장_조명도면.png"(조명 배치도)에서 옮김. 두 그림 모두 CAD 원본이 아니고
 * 축척이 정확하지 않은 그림이라, 적힌 치수를 먼저 쓰고 적힌 치수가 없는 곳만 그림에서 쟀다.
 * 기준: z = 0은 객석 단 앞선, 객석 쪽 +. x는 객석에서 보아 오른쪽 +, x = 0은 무대 쪽 폭 4.8m의 가운데. 무대 바닥 → 높이 0.
 * 적힌 치수: 무대 끝벽~객석 앞선 9.0, 무대 폭 4.8(끝벽~기둥 2.5 구간), 기둥~사무실 벽 6.5(오른쪽 벽이 비스듬함), 사무실 깊이 1.3,
 *   사무실 아래 폭 5.3, 객석과 사무실 사이 1.2, 객석 단 길이 3.35, 출입문 2.1, "무대 높이 2350", 홈페이지의 천장 높이 2.5.
 * 그림에서 잰 값(오차 ±0.2m 안팎): 조명 파이프 11줄 위치와 길이(조명 도면의 9,000 치수선으로 축척을 맞춤, 1px = 4.93mm),
 *   객석 뒤 벽(앞선에서 약 4.5), 오퍼실 크기, 기둥 위치, 객석 단 6칸(앞 0.3 + 0.61 × 5).
 * 맞지 않는 값: 평면도에 객석 폭이 4,500으로 적혀 있지만 그 옆의 5,300(벽~사무실)에서 1,200(통로)을 빼면 4.1이고 그림도 4.1에 맞아 4.1로 두었다.
 * 가정값: 객석 단 높이(한 칸 0.22. 천장 2.5에서 맨 뒷줄에 앉은 머리가 닿지 않게 잡은 값이라 실측 필요), 파이프 높이 2.35("무대 높이 2350"을 파이프 높이로 읽음), 오퍼실 칸막이 높이 2.0, 천장 보 깊이 0.25(조명 도면에 보 위치만 있음).
 */
const BOGWANG = {
  ceil: 2.5, pipeY: 2.35,
  // 벽 안쪽 선 [x, z] m. 왼쪽 벽 x = −2.4는 곧고, 오른쪽은 기둥(z −6.5)부터 사무실 모서리까지 비스듬하다
  outline: [[-2.4, -9.0], [2.4, -9.0], [2.4, -6.5], [4.2, 0], [2.9, 0], [2.9, 4.5], [-2.4, 4.5]],
  // 기둥·벽 덩어리 [x0, z0, x1, z1, 높이(없으면 천장)]
  inner: [[2.1, -6.8, 2.4, -6.5], [-2.4, -6.8, -2.1, -6.5], [-2.4, -0.3, -2.1, 0], [-2.4, -7.75, -1.85, -7.2]],
  // 오퍼실(객석 뒤 왼쪽, 빗금 칸)
  booth: [-2.4, 3.35, -0.85, 4.2, 2.0],
  seats: { x0: -2.4, x1: 1.7, front: 0.3, rows: 5, depth: 0.61, rise: 0.22 },
  // 조명 파이프 z 위치(조명 도면에서 잰 값), 길이는 x −1.83 ~ 1.99
  pipes: [-8.88, -7.65, -6.50, -5.87, -5.12, -4.27, -3.53, -2.98, -2.25, -1.43, -0.67], pipeX: [-1.83, 1.99],
  // 천장 보(조명 도면의 회색 띠)
  beam: [-6.05, -5.85],
};

function buildBogwang(d, mat) {
  const g = new THREE.Group(), k = new Kit(), seatK = new Kit();
  const wall = 0x1d1e21, pipe = 0x8d939b, floorC = 0x1b1b1d, bench = 0x2e2f33;
  const pts = d.outline;
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.2, 0);
  g.add(new THREE.Mesh(geo, mat(floorC, null, { rough: 0.55 })));   // 검은 댄스플로어
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length]; area += x0 * z1 - x1 * z0; }
  const out = area > 0 ? 1 : -1;   // 벽 두께(0.2m)는 안쪽 선 바깥으로
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const nx = (out * (z1 - z0)) / len, nz = (-out * (x1 - x0)) / len;
    k.box(0.2, d.ceil, len + 0.2, wall, [(x0 + x1) / 2 + nx * 0.1, d.ceil / 2, (z0 + z1) / 2 + nz * 0.1], [0, Math.atan2(x1 - x0, z1 - z0), 0]);
  }
  for (const [x0, z0, x1, z1, h = d.ceil] of d.inner) k.box(x1 - x0, h, z1 - z0, wall, [(x0 + x1) / 2, h / 2, (z0 + z1) / 2]);
  { const [x0, z0, x1, z1, h] = d.booth;
    k.box(0.06, h, z1 - z0, 0x2c2d31, [x1, h / 2, (z0 + z1) / 2]);
    k.box(x1 - x0, h, 0.06, 0x2c2d31, [(x0 + x1) / 2, h / 2, z0]); }
  // 천장 보와 조명 파이프
  k.box(4.8, 0.25, d.beam[1] - d.beam[0], wall, [0, d.ceil - 0.125, (d.beam[0] + d.beam[1]) / 2]);
  const [pa, pb] = d.pipeX;
  for (const z of d.pipes) {
    k.cyl(0.024, pb - pa, pipe, [(pa + pb) / 2, d.pipeY, z], [0, 0, Math.PI / 2]);
    for (const s of [-1, 1]) k.cyl(0.006, d.ceil - d.pipeY, pipe, [(pa + pb) / 2 + s * ((pb - pa) / 2 - 0.3), (d.ceil + d.pipeY) / 2, z]);
  }
  // 벤치형 객석 단: 앞 낮은 단 + 다섯 칸
  const S = d.seats, w = S.x1 - S.x0, xc = (S.x0 + S.x1) / 2;
  seatK.box(w, S.rise / 2, S.front, bench, [xc, S.rise / 4, S.front / 2]);
  for (let i = 0; i < S.rows; i++) {
    const top = S.rise * (i + 1), z0 = S.front + S.depth * i;
    seatK.box(w, top, S.depth, bench, [xc, top / 2, z0 + S.depth / 2]);
  }
  g.add(k.build(mat));
  const seats = seatK.build(mat);
  seats.userData.house = true;
  g.add(seats);
  return g;
}

/**
 * 아르코예술극장 소극장 (종로구 대학로 8길 7). 한국문화예술위원회 공연장 누리집(theater.arko.or.kr)의 소극장 무대 평면도·단면도 DWG, 1:1 mm.
 * 기준: 객석 앞선(도면 y 68610) → z = 0, 객석 쪽 +. 방 가운데(도면 x 18401) → x = 0, 객석에서 보아 오른쪽 +. 바닥 → 0.
 * z = (68610 − 도면 y)/1000, x = (도면 x − 18401)/1000.
 * DWG에서 읽은 값: 벽 안쪽 선(가로 11.633, 무대 뒤 벽~객석 앞선 10.032, 전체 15.412), 그리드 파이프 20×26줄(간격 0.603, 칸 내경 0.55),
 *   객석 영역 9.68 × 5.25(도면 HOUSE 칸), 무대 뒤 벽의 오목한 부분(폭 3.26, 깊이 0.55), 높이 4.9(단면도·노트).
 * 도면에 없는 것: 객석 단의 줄 수와 높이(평면에 영역만 있음, 바닥에 얇게 표시), 조명 발코니 위치(노트에 길이 11.5·높이 4.2만 있음).
 * 가정값: 그리드 높이를 노트의 "높이 4,900"으로 둠. 조정실은 객석 뒤 벽 밖(단면도로 바닥 약 3.3m)이라 넣지 않음.
 */
const ARKO_SMALL = {
  ceil: 4.9, gridY: 4.85,
  outline: [[-5.816, -10.033], [-1.63, -10.033], [-1.63, -10.583], [1.63, -10.583], [1.63, -10.033], [5.817, -10.033], [5.817, 5.379], [-5.816, 5.379]],
  gridX: Array.from({ length: 20 }, (_, i) => -5.715 + 0.603 * i),
  gridZ: Array.from({ length: 26 }, (_, i) => 5.058 - 0.603 * i),
  house: [-5.584, 0, 4.096, 5.25],
};

function buildStudio(d, mat) {
  const g = new THREE.Group(), k = new Kit(), hk = new Kit();
  const wall = 0x1d1e21, pipe = 0x8d939b;
  const pts = d.outline;
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.2, 0);
  g.add(new THREE.Mesh(geo, mat(0x202022, null, { rough: 0.55 })));
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length]; area += x0 * z1 - x1 * z0; }
  const out = area > 0 ? 1 : -1;   // 벽 두께(0.2m)는 안쪽 선 바깥으로
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const nx = (out * (z1 - z0)) / len, nz = (-out * (x1 - x0)) / len;
    k.box(0.2, d.ceil, len + 0.2, wall, [(x0 + x1) / 2 + nx * 0.1, d.ceil / 2, (z0 + z1) / 2 + nz * 0.1], [0, Math.atan2(x1 - x0, z1 - z0), 0]);
  }
  // 그리드: 두 방향 파이프
  const [xa, xb] = [d.gridX[0], d.gridX[d.gridX.length - 1]], [za, zb] = [Math.min(...d.gridZ), Math.max(...d.gridZ)];
  for (const x of d.gridX) k.cyl(0.024, zb - za, pipe, [x, d.gridY, (za + zb) / 2], [Math.PI / 2, 0, 0]);
  for (const z of d.gridZ) k.cyl(0.024, xb - xa, pipe, [(xa + xb) / 2, d.gridY, z], [0, 0, Math.PI / 2]);
  // 객석: 단이 있으면 단으로, 도면에 영역만 있으면 바닥에 얇게
  const [hx0, hz0, hx1, hz1] = d.house;
  if (d.tiers) {
    for (const [z0, z1, top] of d.tiers) hk.box(hx1 - hx0, top, z1 - z0, 0x2e2f33, [(hx0 + hx1) / 2, top / 2, (z0 + z1) / 2]);
  } else hk.box(hx1 - hx0, 0.03, hz1 - hz0, 0x3a3b40, [(hx0 + hx1) / 2, 0.015, (hz0 + hz1) / 2]);
  // 기둥, 다리막(검은 막 프레임), 드로우 커튼
  for (const [x, z, w] of d.columns || []) k.box(w, d.ceil, w, wall, [x, d.ceil / 2, z]);
  for (const [z, x0, x1, h] of d.legs || []) k.box(x1 - x0, h, 0.05, 0x141416, [(x0 + x1) / 2, h / 2, z]);
  if (d.drape) { const [z, x0, x1, h] = d.drape; const c = curtain(mat, x1 - x0, h, 0x141416); c.position.set((x0 + x1) / 2, 0, z); g.add(c); }
  g.add(k.build(mat));
  const house = hk.build(mat);
  house.userData.house = true;
  g.add(house);
  return g;
}

/**
 * 대학로예술극장 소극장 (종로구 대학로 10길 17). 아르코예술극장 공연장 누리집(theater.arko.or.kr)의 "소극장 무대 평면도" PDF(벡터, 1pt = 38.16mm로 맞음)와
 * 단면도. DWG는 이 컨테이너의 변환기로 열리지 않아 PDF의 선 좌표를 썼다.
 * 기준: 객석 맨 앞 단 앞선 → z = 0, 객석 쪽 +. 트랩 가운데(중심선) → x = 0, 객석에서 보아 오른쪽 +. 무대 바닥 → 0.
 * PDF·노트에서 읽은 값: 벽 안쪽(15.78 × 19.65, 프로젝터 선반~뒤 벽 19,650과 맞음), 객석 12.25 × 4.9(단 6줄), 트랩 1.5m 칸 7 × 7(앞선이 객석 앞 1.65),
 *   다리막 4쌍 + 맨 앞(안쪽 끝선 사이 11.36, 간격 2,400·2,350·2,280·2,500, 프레임 2.25 × 4.7), 드로우 커튼(트랩 앞선에서 11.0), 기둥, 그리드 높이 5.4.
 * 단면도에서 잰 값: 객석 단 높이(맨 뒤 약 2.2, 한 줄 약 0.36).
 * 도면에 없는 것: 그리드가 덮는 범위(방 전체로 둠), 갤러리(노트에 높이 3.0만 있음, 위치 불명이라 뺌).
 */
const DAEHAKRO_SMALL = {
  ceil: 5.6, gridY: 5.4,
  outline: [[-7.865, -14.75], [7.915, -14.75], [7.915, 4.9], [-7.865, 4.9]],
  gridX: Array.from({ length: 26 }, (_, i) => -7.5 + 0.6 * i),
  gridZ: Array.from({ length: 32 }, (_, i) => 4.6 - 0.6 * i),
  house: [-6.125, 0, 6.125, 4.9],
  tiers: [[0, 0.851, 0.36], [0.851, 1.70, 0.72], [1.70, 2.55, 1.08], [2.55, 3.40, 1.44], [3.40, 4.25, 1.80], [4.25, 4.9, 2.16]],
  columns: [[-6.68, -13.56, 0.45], [-2.21, -13.56, 0.45], [2.13, -13.56, 0.45], [6.6, -13.56, 0.45], [-6.68, -8.85, 0.45], [6.6, -8.85, 0.45],
    [-6.68, -4.22, 0.45], [6.6, -4.22, 0.45], [-6.68, 0.43, 0.45], [6.6, 0.43, 0.45]],
  legs: [-11.63, -9.23, -6.88, -4.60, -2.10].flatMap((z) => [[z, -7.86, -5.68, 4.7], [z, 5.68, 7.91, 4.7]]),
  drape: [-12.65, -7.8, 7.8, 5.3],
};

/**
 * 아르코예술극장 대극장 (무대만, 객석 없음). 아르코예술극장 공연장 누리집(theater.arko.or.kr)의 대극장 무대 평면도 DWG(1:1 mm)와 노트.
 * 공개 도면에 객석이 그려져 있지 않아 무대 쪽만 만들었다. 객석 쪽 거리·시야는 이 모델로 재면 안 된다.
 * 기준: 본무대선(도면 y 619677, 리어 스크린 글자 632678에서 노트의 13,001을 뺀 값, ±0.1m) → z = 0, 객석 쪽 +. 무대 중심선(도면 x 120199) → x = 0,
 *   객석에서 보아 오른쪽 +. 무대 바닥 → 0, 객석 바닥은 노트의 무대 높이 930만큼 아래.
 * DWG에서 읽은 값: 배튼 47줄 위치(오른쪽 표시선), 무대·후무대 벽, 사이드 라이트 브릿지 4개 위치, 오케스트라 피트 앞뒤선.
 * 노트에서 읽은 값: 프로시니엄 14.65 × 7.8(무대기술정보 PDF는 7.5), 그리드 23.4(후무대 9.39), 후무대 14.729 × 7.578, 피트 최대 깊이 −3.34,
 *   프로시니엄 고정봉 8.2(길이 14), 후무대 고정봉 7.5, 사이드 브릿지 최고 4.8, 반입구 5.35 × 5.66, 객석 2층 프로젝터 선반~메인 커튼 13.03.
 * 가정값: 배튼을 그리드 아래 22.3m(최고 높이)에 둠, 배튼 길이 18.4(24번 10, 25번 8, 후무대 14), 벽 높이 9.39(23.4m까지 올라가는 플라이 타워 벽의 폭은
 *   평면도로 알 수 없어 그리지 않음), 피트는 객석 바닥 높이로 둠, 프로시니엄 벽 두께 0.22.
 */
const ARKO_MAIN = {
  floorY: -0.93, wallH: 9.39, gridY: 23.4, battenY: 22.3,
  prosc: { half: 7.325, h: 7.8, z: 0, t: 0.22 },
  // 무대·후무대 벽 안쪽 선 [x, z]
  outline: [[-19.81, 0], [-19.81, -14.3], [-8.14, -14.3], [-8.14, -20.58], [7.9, -20.58], [7.9, -14.3], [13.0, -14.3], [13.0, 0]],
  pit: [[-6.93, 0.22], [6.93, 0.22], [6.0, 3.58], [-6.0, 3.58]],
  bridges: [[-10.6, -10.0, -0.5, -6.6], [-10.6, -10.0, -6.6, -11.7], [10.2, 10.8, -0.5, -6.6], [10.2, 10.8, -6.6, -11.7]], bridgeY: 4.8,
  battens: [[-0.824, 18.4], [-0.957, 18.4], [-1.217, 18.4], [-1.477, 18.4], [-1.677, 18.4], [-2.231, 18.4], [-2.777, 18.4], [-3.017, 18.4], [-3.257, 18.4],
    [-3.497, 18.4], [-3.777, 18.4], [-4.016, 18.4], [-4.571, 18.4], [-5.091, 18.4], [-5.331, 18.4], [-5.591, 18.4], [-5.871, 18.4], [-6.071, 18.4],
    [-6.331, 18.4], [-6.851, 18.4], [-7.451, 18.4], [-7.711, 18.4], [-7.951, 18.4], [-8.211, 18.4], [-8.431, 18.4], [-8.651, 18.4], [-8.935, 18.4],
    [-9.551, 18.4], [-10.051, 18.4], [-10.291, 18.4], [-10.511, 18.4], [-10.851, 18.4], [-11.171, 18.4], [-11.391, 18.4], [-11.691, 10], [-11.991, 8],
    [-12.503, 18.4]],
  rearBattens: [-14.291, -14.851, -15.391, -15.771, -16.111, -16.471, -16.957, -17.257, -17.845, -18.585, -19.265], rearY: 7.5, rearLen: 14,
  rearScreenZ: -13.001, prosPipe: [8.2, 14, -0.4], gridFrame: [19, -0.6, -12.8], rearTop: 9.39,
};

function buildStageOnly(d, mat) {
  const g = new THREE.Group(), k = new Kit();
  const wall = 0x1d1e21, pipe = 0x8d939b, steel = 0x3a3d42;
  const pts = d.outline;
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: -d.floorY, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, d.floorY, 0);
  g.add(new THREE.Mesh(geo, mat(0x2a2826, null, { rough: 0.6 })));   // 무대 바닥(윗면 0, 객석 바닥까지 채움)
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length]; area += x0 * z1 - x1 * z0; }
  const out = area > 0 ? 1 : -1;   // 벽 두께(0.2m)는 안쪽 선 바깥으로
  for (let i = 0; i < pts.length - 1; i++) {   // 마지막 변(객석 쪽)은 프로시니엄 벽으로 따로
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const nx = (out * (z1 - z0)) / len, nz = (-out * (x1 - x0)) / len;
    k.box(0.2, d.wallH, len + 0.2, wall, [(x0 + x1) / 2 + nx * 0.1, d.wallH / 2, (z0 + z1) / 2 + nz * 0.1], [0, Math.atan2(x1 - x0, z1 - z0), 0]);
  }
  // 프로시니엄 벽: 개구부 양옆과 위
  const P = d.prosc, xl = pts[0][0], xr = pts[pts.length - 1][0], zc = P.z + P.t / 2, H = d.wallH;
  k.box(-P.half - xl, H - d.floorY, P.t, wall, [(xl - P.half) / 2, (H + d.floorY) / 2, zc]);
  k.box(xr - P.half, H - d.floorY, P.t, wall, [(xr + P.half) / 2, (H + d.floorY) / 2, zc]);
  k.box(P.half * 2, H - P.h, P.t, wall, [0, (H + P.h) / 2, zc]);
  // 오케스트라 피트(객석 바닥 높이)와 무대 앞 벽면
  if (d.pit) {
    const pit = new THREE.Shape(d.pit.map(([x, z]) => new THREE.Vector2(x, -z)));
    const pg = new THREE.ExtrudeGeometry(pit, { depth: 0.05, bevelEnabled: false });
    pg.rotateX(-Math.PI / 2); pg.translate(0, d.floorY, 0);
    g.add(new THREE.Mesh(pg, mat(0x242322, null, { rough: 0.7 })));
  }
  // 사이드 라이트 브릿지(최고 높이)
  for (const [x0, x1, z0, z1] of d.bridges) k.box(x1 - x0, 0.15, Math.abs(z1 - z0), steel, [(x0 + x1) / 2, d.bridgeY, (z0 + z1) / 2]);
  // 그리드 프레임(벽 위치는 모름: 배튼 범위만)
  const [gw, gz0, gz1] = d.gridFrame;
  k.box(gw, 0.12, 0.12, steel, [0, d.gridY, gz0]);
  k.box(gw, 0.12, 0.12, steel, [0, d.gridY, gz1]);
  const bat = (z, len, y, top) => {
    k.cyl(0.024, len, pipe, [0, y, z], [0, 0, Math.PI / 2]);
    for (const s of [-1, 1]) k.cyl(0.004, top - y, pipe, [s * (len / 2 - 0.3), (top + y) / 2, z]);
  };
  for (const [z, len] of d.battens) bat(z, len, d.battenY, d.gridY);
  for (const z of d.rearBattens) bat(z, d.rearLen, d.rearY, d.rearTop);
  const [py, plen, pz] = d.prosPipe;
  k.cyl(0.03, plen, pipe, [0, py, pz], [0, 0, Math.PI / 2]);
  // 리어 스크린 위치 표시(바닥 선)
  k.box(14.6, 0.01, 0.05, 0x6d6f74, [0, 0.005, d.rearScreenZ]);
  g.add(k.build(mat));
  return g;
}

/**
 * 대학로예술극장 대극장 (무대만, 객석 없음). 아르코예술극장 공연장 누리집의 대학로예술극장 대극장 무대 평면도 DWG(1:1 mm)와 노트.
 * 평면도에 객석 앞쪽 몇 줄만 그려져 있고 단면·높이가 없어 객석은 넣지 않았다. 객석 쪽 거리·시야는 이 모델로 재면 안 된다.
 * 기준: 도면의 CENTER 가로선(프로시니엄 선, 도면 y 19315) → z = 0, 객석 쪽 +. CENTER 세로선(도면 x 27480) → x = 0, 객석에서 보아 오른쪽 +.
 *   z = (19315 − 도면 y)/1000, x = (도면 x − 27480)/1000. 무대 바닥 → 0.
 * DWG에서 읽은 값: 무대 벽(본무대 깊이 11.49, 후무대 12.39 × 10.0), 배튼 49줄 위치(이름표 위치), 트랩 1.5m 칸, 오른쪽 사이드 브릿지 1~4.
 * 노트에서 읽은 값: 프로시니엄 12.6 × 7.6, 그리드 18.94(후무대 16.75), 사이드 브릿지 최고 6.0, 후무대 셋 배튼 최고 14.0,
 *   객석 2층 프로젝터 선반~메인 커튼 13.4, 1층 선반 14.4.
 * 가정값: 객석 바닥 높이(무대보다 0.9 아래, 노트에 없음), 배튼을 그리드 아래 17.7m에 둠, 배튼 길이 14(후무대 12), 벽 높이 16.75(플라이 타워 벽 폭 모름),
 *   왼쪽 사이드 브릿지 5~8은 도면에 이름만 있어 뺌, 프로시니엄 벽 두께 0.2.
 */
const DAEHAKRO_MAIN = {
  floorY: -0.9, wallH: 16.75, gridY: 18.94, battenY: 17.7,
  prosc: { half: 6.3, h: 7.6, z: 0, t: 0.2 },
  outline: [[-11.08, 0], [-11.08, -11.49], [-6.12, -11.49], [-6.12, -21.49], [6.27, -21.49], [6.27, -11.49], [11.11, -11.49], [11.11, 0]],
  pit: null,
  bridges: [[7.4, 7.8, -1.06, -2.3], [7.4, 7.8, -3.0, -5.0], [7.4, 7.8, -5.6, -7.6], [7.4, 7.8, -8.4, -10.4]], bridgeY: 6.0,
  battens: [-0.025, -0.265, -0.49, -0.705, -1.165, -1.685, -1.92, -2.145, -2.375, -2.559, -3.145, -3.675, -3.905, -4.13, -4.365, -4.595, -4.825,
    -5.055, -5.255, -5.705, -6.245, -6.475, -6.71, -6.94, -7.17, -7.4, -7.63, -7.805, -8.295, -9.025, -9.255, -9.485, -9.715, -9.945, -10.175,
    -10.405, -11.15].map((z) => [z, 14]),
  rearBattens: [-12.255, -12.875, -13.25, -13.66, -14.085, -14.505, -14.895, -15.53, -16.28, -16.89, -17.47, -18.055], rearY: 14.0, rearLen: 12,
  rearScreenZ: -11.49, prosPipe: [7.9, 12.6, 1.265], gridFrame: [15, -0.2, -11.2], rearTop: 16.75,
};

export const VENUES = {
  'arabian-2026': { name: '아라비안 나이트 리딩 공연 극장', build: (mat) => buildHall(ARABIAN, mat) },
  'arabian-2026-band': { name: '의자·보면대·악기 (도면 배치)', build: (mat) => buildBand(ARABIAN_BAND, mat) },
  'arabian-2026-people': { name: '사람 (낭독자 14 · 연주자 10)', build: (mat) => buildPeople(ARABIAN_BAND, mat) },
  'seoul-theater-101': { name: '서울씨어터 101', build: (mat) => buildBlackBox(SEOUL101, mat) },
  'seoul-theater-202': { name: '서울씨어터 202', build: (mat) => buildProscenium202(SEOUL202, mat) },
  'yeonhee-art-theater': { name: '연희예술극장', build: (mat) => buildFlexSpace(YEONHEE, mat) },
  'arko-small': { name: '아르코예술극장 소극장', build: (mat) => buildStudio(ARKO_SMALL, mat) },
  'daehakro-small': { name: '대학로예술극장 소극장', build: (mat) => buildStudio(DAEHAKRO_SMALL, mat) },
  'arko-main': { name: '아르코예술극장 대극장 (무대만, 객석 없음)', build: (mat) => buildStageOnly(ARKO_MAIN, mat) },
  'daehakro-main': { name: '대학로예술극장 대극장 (무대만, 객석 없음)', build: (mat) => buildStageOnly(DAEHAKRO_MAIN, mat) },
  'bogwang-theater': { name: '보광극장', build: (mat) => buildBogwang(BOGWANG, mat) },
};
/** 이 버전에 없는 극장은 빈 그룹(편집 화면이 알림을 띄운다) */
export const buildVenue = (key, mat) => (VENUES[key] ? VENUES[key].build(mat) : new THREE.Group());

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
