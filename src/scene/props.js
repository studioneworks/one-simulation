import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 무대 소품(의자·보면대·악기). 단순한 도형으로 만들고, 색깔별로 한 메시에 합쳐 그리기 부담을 줄인다.
// 모든 소품은 원점이 바닥 중앙, 정면이 +Z(객석 쪽). 단위 m.

const C = { frame: 0x2a2c30, seat: 0xb9b4aa, stand: 0x18191b, wood: 0x8a5a2b, key: 0x26282c, white: 0xe6e4de, drum: 0x7a1f24, metal: 0xb8a25a, riser: 0x24211f, body: 0x8c8f96, skin: 0xc8a88c };

/** 색깔별로 도형을 모으는 통. add(geo, color, 위치, 회전)로 넣고 build(mat)로 메시를 만든다 */
export class Kit {
  constructor() { this.buckets = new Map(); this.base = new THREE.Matrix4(); }
  at(x, z, rotY = 0) { this.base.makeRotationY((rotY * Math.PI) / 180).setPosition(x, 0, z); return this; }
  add(geo, color, [x, y, z], [rx, ry, rz] = [0, 0, 0]) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z);
    geo.applyMatrix4(m.premultiply(this.base));
    if (!this.buckets.has(color)) this.buckets.set(color, []);
    this.buckets.get(color).push(geo);
    return this;
  }
  box(w, h, d, color, pos, rot) { return this.add(new THREE.BoxGeometry(w, h, d), color, pos, rot); }
  cyl(r, h, color, pos, rot, r2 = r) { return this.add(new THREE.CylinderGeometry(r2, r, h, 14), color, pos, rot); }
  build(mat) {
    const g = new THREE.Group();
    for (const [color, geos] of this.buckets) {
      g.add(new THREE.Mesh(mergeGeometries(geos), mat(color)));
      for (const x of geos) x.dispose();
    }
    return g;
  }
}

/** 의자: 좌판 높이 0.45, 등받이는 뒤(−Z) */
export function chair(k) {
  k.box(0.44, 0.04, 0.42, C.seat, [0, 0.45, 0]);
  k.box(0.42, 0.34, 0.03, C.seat, [0, 0.72, -0.2], [-0.12, 0, 0]);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.cyl(0.012, 0.44, C.frame, [sx * 0.19, 0.22, sz * 0.18]);
}

/** 보면대: 삼각 다리 + 기둥 + 기울어진 악보판(위 가장자리 약 1.3m). 악보판 앞면이 −Z(연주자 쪽) */
export function musicStand(k) {
  k.cyl(0.011, 1.05, C.stand, [0, 0.55, 0]);
  for (const a of [0, 2.094, 4.189]) k.box(0.02, 0.015, 0.3, C.stand, [Math.sin(a) * 0.14, 0.03, Math.cos(a) * 0.14], [0, a, 0]);
  k.box(0.5, 0.34, 0.012, C.stand, [0, 1.15, 0.02], [0.35, 0, 0]);
  k.box(0.5, 0.012, 0.05, C.stand, [0, 1.0, -0.06], [0.35, 0, 0]);
}

/** 건반: X자 스탠드 위 건반(도면 기호 크기 1.65 × 0.46m), 연주자는 뒤(−Z)에 앉음 */
export function keyboard(k) {
  k.box(1.65, 0.1, 0.46, C.key, [0, 0.78, 0]);
  k.box(1.5, 0.012, 0.16, C.white, [0, 0.836, -0.12]);
  for (const s of [-1, 1]) k.box(0.9, 0.025, 0.03, C.stand, [0, 0.37, s * 0.08], [0, 0, s * 0.95]);
  k.box(0.03, 0.025, 0.3, C.stand, [-0.27, 0.012, 0]).box(0.03, 0.025, 0.3, C.stand, [0.27, 0.012, 0]);
}

/** 악기 스탠드에 세운 현악기. len = 전체 길이(바이올린 0.6, 비올라 0.68, 첼로 1.25, 기타 1.0, 베이스 기타 1.15) */
export function stringOnStand(k, len, color = C.wood) {
  const body = len * 0.58, w = len * 0.36, lean = -0.2, base = 0.12;
  k.box(w, body, len * 0.1, color, [0, base + body / 2, 0], [lean, 0, 0]);
  k.box(w * 0.2, len - body, len * 0.04, C.frame, [0, base + body + (len - body) / 2 - 0.01, -Math.sin(-lean) * (len / 2) * 0.9], [lean, 0, 0]);
  for (const a of [0.6, 2.54, 4.71]) k.box(0.018, 0.015, 0.26, C.stand, [Math.sin(a) * 0.12, 0.02, Math.cos(a) * 0.12], [0, a, 0]);
  k.cyl(0.01, base + body * 0.7, C.stand, [0, (base + body * 0.7) / 2, -0.09]);
}

/** 클라리넷: 바닥 스탠드에 세운 관 */
export function clarinet(k) {
  k.cyl(0.07, 0.03, C.stand, [0, 0.015, 0]);
  k.cyl(0.016, 0.62, C.stand, [0, 0.34, 0]);
  k.cyl(0.04, 0.08, C.stand, [0, 0.07, 0], [0, 0, 0], 0.018);
}

/** 드럼 세트: 단(2.36 × 1.79m, 높이 0.2) 위 킥·스네어·탐·플로어 탐·심벌·의자. 드러머는 뒤(−Z)에서 +Z를 봄 */
export function drumKit(k) {
  const H = 0.2;
  k.box(2.36, H, 1.79, C.riser, [0, H / 2, 0]);
  k.cyl(0.28, 0.42, C.drum, [0, H + 0.28, 0.25], [Math.PI / 2, 0, 0]);                    // 킥
  k.cyl(0.18, 0.14, C.drum, [-0.45, H + 0.62, -0.1]).cyl(0.012, 0.56, C.stand, [-0.45, H + 0.28, -0.1]);   // 스네어
  k.cyl(0.14, 0.2, C.drum, [-0.2, H + 0.82, 0.2], [0.35, 0, 0]).cyl(0.16, 0.22, C.drum, [0.2, H + 0.82, 0.2], [0.35, 0, 0]);   // 탐 2개
  k.cyl(0.2, 0.38, C.drum, [0.55, H + 0.42, -0.2]);                                         // 플로어 탐
  for (const [x, z, y, r] of [[-0.8, 0.05, 0.95, 0.17], [-0.6, 0.55, 1.3, 0.22], [0.75, 0.45, 1.35, 0.25], [0.95, -0.1, 1.15, 0.2]]) {
    k.cyl(0.011, y, C.stand, [x, H + y / 2, z]).cyl(r, 0.008, C.metal, [x, H + y, z], [0.12, 0, 0]);
  }
  k.cyl(0.16, 0.06, C.frame, [-0.03, H + 0.5, -0.72]).cyl(0.015, 0.48, C.stand, [-0.03, H + 0.24, -0.72]);   // 의자
}

/** 서 있는 사람(키 1.7m). 정면 +Z. y0 = 발이 놓인 높이 */
export function personStanding(k, y0 = 0) {
  for (const s of [-1, 1]) {
    k.box(0.14, 0.86, 0.16, C.body, [s * 0.1, y0 + 0.43, 0]);            // 다리
    k.box(0.09, 0.6, 0.11, C.body, [s * 0.25, y0 + 1.13, 0]);            // 팔
  }
  k.box(0.4, 0.58, 0.22, C.body, [0, y0 + 1.15, 0]);                     // 몸통
  k.add(new THREE.SphereGeometry(0.115, 14, 10), C.skin, [0, y0 + 1.585, 0]);
}

/** 앉은 사람(앉은 머리 높이 약 seat + 0.86). 원점이 의자 중심, 정면 +Z. seat = 좌판 높이, y0 = 의자가 놓인 높이 */
export function personSeated(k, seat = 0.45, y0 = 0) {
  const h = y0 + seat;
  for (const s of [-1, 1]) {
    k.box(0.15, 0.14, 0.46, C.body, [s * 0.1, h + 0.09, 0.16]);          // 허벅지
    k.box(0.13, seat + 0.02, 0.14, C.body, [s * 0.1, y0 + (seat + 0.02) / 2, 0.36]);   // 정강이
    k.box(0.09, 0.34, 0.11, C.body, [s * 0.25, h + 0.5, 0]);             // 위팔
    k.box(0.09, 0.1, 0.32, C.body, [s * 0.25, h + 0.3, 0.14]);           // 아래팔(앞으로)
  }
  k.box(0.4, 0.56, 0.22, C.body, [0, h + 0.42, -0.04]);                  // 몸통
  k.add(new THREE.SphereGeometry(0.115, 14, 10), C.skin, [0, h + 0.845, -0.02]);
}
