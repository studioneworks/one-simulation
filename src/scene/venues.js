import * as THREE from 'three';
import { Kit, chair, musicStand, keyboard, stringOnStand, clarinet, drumKit } from './props.js';

// 극장(공연장) 도면에서 옮긴 무대 모델.
// 좌표: x = 무대 좌우(객석에서 보아 오른쪽 +), y = 무대 바닥 기준 높이, z = 방화막(Fire Curtain) 선 0, 객석 쪽 +, 무대 안쪽 −. 단위 m.

/**
 * 2026 아라비안 나이트 리딩 공연 극장 (도면 1125: 측면도·평면도에서 측정).
 * 측면도 축척은 6500·6800·6708 치수선으로 맞췄고(1pt = 22.36mm), 평면도는 13000 치수선으로 맞췄다(1pt = 26.58mm).
 * 도면에 숫자로 적힌 값: 프로시니엄 높이(P.A.H) 8.0, 에이프런 폭 14.0, 다리막 개구부 13·12·11·11, 머리막0 하단 6.5, 머리막1 하단 6.8,
 * 객석 바닥과 무대 높이 차 1.1, 배경막 투사 높이 6.708. 그 밖의 값은 도면에서 잰 값이라 ±0.2m 정도 차이가 날 수 있다.
 */
const ARABIAN = {
  // 배튼 번호 1–47의 z 위치(측면도 배튼 표 기준)
  battens: [4.01, 3.07, 2.22, 0.00, -0.45, -0.69, -0.90, -1.12, -1.45, -1.83, -2.06, -2.27, -2.56, -2.85, -3.08, -3.38, -3.70, -3.96, -4.34, -4.59,
    -4.86, -5.12, -5.32, -5.62, -5.78, -6.12, -6.46, -6.74, -7.05, -7.30, -7.56, -7.79, -8.11, -8.40, -8.66, -8.94, -9.30, -9.58, -9.83, -10.08,
    -10.34, -10.64, -11.07, -11.58, -11.87, -12.07, -12.27],
  // 머리막(보더): [배튼 번호, 하단 높이]. 머리막0·1 하단은 도면 치수, 2–4는 도면에 치수가 없어 머리막1과 같게 둠
  // 배튼 높이(기본 9m). Set 2(9번)는 프로젝터를 매다는 높이로 내림
  pipeY: { 9: 7.6 },
  borders: [[7, 6.5], [14, 6.8], [22, 6.8], [31, 6.8], [40, 6.8]],
  // 다리막(레그): [배튼 번호, 개구부 폭]
  legs: [[15, 13], [23, 12], [32, 11], [41, 11]],
  prosc: { w: 14, h: 8, front: 0.4, back: -0.3 },
  apronEdge: 3.35, stageW: 26, backWall: -13.0, pipeHalf: 9.55, legOuter: 9.3,
  houseDrop: 1.1, row0: 4.67, rowDepth: 0.905, rowRise: 0.27, rows: 14, houseHalf: 12.5,
};

/**
 * 같은 도면 평면도의 무대 배치: 낭독자 의자·보면대 2줄(8 + 6), 뒤쪽 밴드(Cl·Vc·Va·Vn1·Vn2·Guitar·Bass·KEY2·KEY1+지휘·드럼).
 * 위치 [x, z]는 평면도에서 잰 값(±0.1m). 의자는 객석을 보고, 보면대는 의자 앞 약 0.78m.
 */
const ARABIAN_BAND = {
  // 낭독자: [x, 의자 z]
  readers: [[-5.43, -1.70], [-3.89, -2.04], [-2.33, -2.25], [-0.78, -2.36], [0.78, -2.36], [2.33, -2.25], [3.89, -2.04], [5.43, -1.70],
    [-3.89, -0.23], [-2.33, -0.44], [-0.78, -0.54], [0.78, -0.54], [2.33, -0.44], [3.89, -0.23]],
  // 연주자: [의자 x, z, 보면대 x, z, 악기 x, z, 악기 종류]
  players: [[-5.44, -7.15, -5.28, -6.38, -5.91, -7.12, 'cl'], [-3.87, -7.29, -3.72, -6.53, -4.33, -7.24, 'vc'], [-2.37, -7.43, -2.22, -6.69, -2.85, -7.41, 'va'],
    [-5.86, -5.20, -5.69, -4.42, -6.31, -5.14, 'vn'], [-4.44, -5.45, -4.27, -4.68, -4.89, -5.40, 'vn']],
  guitars: [[-2.75, -5.40, 1.0], [-1.22, -5.64, 1.15]],
  // 건반: [x, z, 회전, 의자 x, z]
  keys: [[0.94, -5.60, -12, 1.09, -6.26], [3.12, -5.42, -14, 3.29, -6.07]],
  conductorStand: [2.93, -4.44],
  drums: [5.38, -4.73, -24.7],
};
const STRING_LEN = { vn: 0.6, va: 0.68, vc: 1.25 };

function buildBand(d, mat) {
  const k = new Kit();
  for (const [x, z] of d.readers) { chair(k.at(x, z)); musicStand(k.at(x, z + 0.78)); }
  for (const [cx, cz, sx, sz, ix, iz, kind] of d.players) {
    chair(k.at(cx, cz)); musicStand(k.at(sx, sz));
    if (kind === 'cl') clarinet(k.at(ix, iz)); else stringOnStand(k.at(ix, iz), STRING_LEN[kind]);
  }
  for (const [x, z, len] of d.guitars) stringOnStand(k.at(x, z), len, 0x3a3f47);
  for (const [x, z, rot, cx, cz] of d.keys) { keyboard(k.at(x, z, rot)); chair(k.at(cx, cz, rot)); }
  musicStand(k.at(...d.conductorStand));
  drumKit(k.at(...d.drums));
  return k.build(mat);
}

export const VENUES = {
  'arabian-2026': { name: '아라비안 나이트 리딩 공연 극장', build: (mat) => buildHall(ARABIAN, mat) },
  'arabian-2026-band': { name: '의자·보면대·악기 (도면 배치)', build: (mat) => buildBand(ARABIAN_BAND, mat) },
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

function buildHall(d, mat) {
  const g = new THREE.Group();
  const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); g.add(mesh); return mesh; };
  const box = (w, h, dd, x, y, z, color) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mat(color)), x, y + h / 2, z);
  const floor = 0x3b3631, wall = 0x2c2d31, black = 0x1d1e21, seat = 0x5a2f33, pipe = 0x8d939b;
  const P = d.prosc, W = d.stageW, wallH = 12;

  // 무대 바닥(무대 높이 0, 두께 0.3) + 에이프런
  const stageD = P.front - d.backWall;
  box(W, 0.3, stageD, 0, -0.3, d.backWall + stageD / 2, floor);
  box(P.w, d.houseDrop, d.apronEdge - P.front, 0, -d.houseDrop, (P.front + d.apronEdge) / 2, floor);
  // 객석 바닥(무대보다 1.1m 낮음)
  const houseEnd = d.row0 + d.rows * d.rowDepth + 1.5;
  box(d.houseHalf * 2, 0.2, houseEnd - P.front, 0, -d.houseDrop - 0.2, (P.front + houseEnd) / 2, 0x34302d);

  // 무대 뒷벽. 옆벽과 천장은 열어 둬서 옆·위에서 들여다볼 수 있게 한다
  box(W, wallH, 0.3, 0, -0.3, d.backWall - 0.15, wall);

  // 프로시니엄 벽: 개구부 14 × 8m
  const pz = (P.front + P.back) / 2, pt = P.front - P.back, side = (W - P.w) / 2;
  for (const s of [-1, 1]) box(side, wallH + d.houseDrop, pt, s * (P.w / 2 + side / 2), -d.houseDrop, pz, wall);
  box(P.w, wallH - P.h, pt, 0, P.h, pz, wall);

  // 객석: 단(계단식)과 좌석 줄
  for (let i = 0; i < d.rows; i++) {
    const z0 = d.row0 + i * d.rowDepth, top = -d.houseDrop + (i + 1) * d.rowRise;
    const rest = houseEnd - z0;
    box(d.houseHalf * 2 - 1, top + d.houseDrop, rest, 0, -d.houseDrop, z0 + rest / 2, 0x3a3532);
    // 좌석 줄(등받이까지 0.9m) — 가운데 통로 없이 한 덩어리로 단순화
    box(d.houseHalf * 2 - 3, 0.9, 0.55, 0, top, z0 + 0.45, seat);
  }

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
