import * as THREE from 'three';

// 천장 행잉 리그: 천장 플랜지 → 길이 조절 봉(2단) → 상부 브라켓 → 하부 브라켓 → 베이스 플레이트 + 4암 마운트
// 치수(m)는 일반적인 유니버설 프로젝터 브라켓 실측 기준: 상판 12.6cm, 높이 9.5cm, 폭 9.6cm,
// 하부 브라켓 높이 7.5cm, 베이스 플레이트 13.3 × 14.5cm, 봉 구멍 지름 4.5cm
export const BRACKET_H = 0.095;         // 베이스 플레이트 윗면 ~ 상판 윗면
const PLATE = [0.133, 0.004, 0.145];
const POLE_R = 0.0215, INNER_R = 0.0175;

const white = new THREE.MeshLambertMaterial({ color: 0xf2f2ee });
const whiteD = new THREE.MeshLambertMaterial({ color: 0xf2f2ee, side: THREE.DoubleSide });
const steel = new THREE.MeshLambertMaterial({ color: 0x9aa0a8 });
const brass = new THREE.MeshLambertMaterial({ color: 0xc9a13a });
const dark = new THREE.MeshLambertMaterial({ color: 0x33373d });

const box = (w, h, d, mat = white) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
function screw(r = 0.007, mat = steel) {
  const g = new THREE.Group();
  const washer = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.6, r * 1.6, 0.0015, 18), mat);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, 0.004, 14), mat);
  head.position.y = 0.0027;
  const slotA = box(r * 1.5, 0.0008, r * 0.28, dark); slotA.position.y = 0.005;
  const slotB = box(r * 0.28, 0.0008, r * 1.5, dark); slotB.position.y = 0.005;
  g.add(washer, head, slotA, slotB);
  return g;
}
function at(obj, x, y, z, rx = 0, ry = 0, rz = 0) { obj.position.set(x, y, z); obj.rotation.set(rx, ry, rz); return obj; }

/** 프로젝터 본체에 붙어 함께 기울어지는 부분: 베이스 플레이트, 4암, 하부 브라켓. 원점 = 본체 윗면 중앙 */
export function buildSpider(bodyW, bodyD) {
  const g = new THREE.Group();
  const standoff = 0.012;                       // 본체 윗면과 플레이트 사이(암의 꺾임 높이)
  const py = standoff + PLATE[1] / 2;
  g.add(at(box(...PLATE), 0, py, 0));
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.add(at(screw(0.006), sx * 0.052, py + 0.002, sz * 0.058));
  g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.0045, 12), dark), 0, py, 0.045));

  // 4암: 플레이트 모서리에서 대각선으로 뻗고 끝에서 꺾여 내려가 본체 나사 구멍에 고정
  const reach = Math.max(0.09, Math.min(0.24, Math.hypot(bodyW, bodyD) * 0.36));
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const arm = new THREE.Group();
    const ang = Math.atan2(sx * (bodyW * 0.5 + 0.04), sz * (bodyD * 0.5 + 0.04));
    arm.rotation.y = ang;
    arm.position.set(sx * 0.045, 0, sz * 0.052);
    const bar = at(box(0.024, 0.003, reach), 0, py + 0.0035, reach / 2);
    const slot = at(box(0.007, 0.0035, reach * 0.55, dark), 0, py + 0.0036, reach * 0.52);
    const drop = at(box(0.024, standoff + 0.004, 0.003), 0, py / 2 + 0.001, reach);
    const foot = at(box(0.024, 0.003, 0.03), 0, 0.0015, reach + 0.015);
    const eye = at(new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.0034, 12), dark), 0, 0.0016, reach + 0.02);
    arm.add(bar, slot, drop, foot, eye);
    g.add(arm);
  }
  // 하부 브라켓(ㄷ자): 양쪽 벽 + 각도 조절 나사
  const top = py + PLATE[1] / 2;
  const lowerH = 0.075, lowerW = 0.088;
  for (const sx of [1, -1]) {
    g.add(at(box(0.003, lowerH, 0.07), sx * lowerW / 2, top + lowerH / 2, 0));
    g.add(at(screw(0.008), sx * (lowerW / 2 + 0.0015), top + 0.05, 0, 0, 0, -sx * Math.PI / 2));
    g.add(at(screw(0.008), sx * (lowerW / 2 + 0.0015), top + 0.022, 0, 0, 0, -sx * Math.PI / 2));
  }
  g.add(at(box(lowerW, 0.003, 0.07), 0, top + 0.0015, 0));
  g.userData.pivotY = top + 0.05;               // 틸트 축(상부 조절 나사) 높이
  return g;
}

/** 항상 수직으로 매달리는 부분: 상부 브라켓 + 봉 + 천장 플랜지. 원점 = 틸트 축, +Y가 천장 방향 */
export function buildHang(poleLen) {
  const g = new THREE.Group();
  const upH = 0.062, upW = 0.096, topY = upH - 0.012;
  // 상부 브라켓: 양쪽 벽 + 봉 구멍(지름 4.5cm)이 뚫린 상판(12.6cm)
  for (const sx of [1, -1]) g.add(at(box(0.003, upH, 0.078), sx * upW / 2, topY - upH / 2, 0));
  const plate = new THREE.Shape();
  const hw = 0.126 / 2, hd = 0.082 / 2;
  plate.moveTo(-hw, -hd); plate.lineTo(hw, -hd); plate.lineTo(hw, hd); plate.lineTo(-hw, hd); plate.closePath();
  const hole = new THREE.Path(); hole.absarc(0, 0, 0.0225, 0, Math.PI * 2, true); plate.holes.push(hole);
  for (const [sx, sz] of [[1, 1], [-1, -1]]) {       // 장공(슬롯) 2개
    const s = new THREE.Path();
    const cx = sx * 0.04, cz = sz * 0.03;
    s.moveTo(cx - 0.012, cz - 0.004); s.lineTo(cx + 0.012, cz - 0.004); s.lineTo(cx + 0.012, cz + 0.004); s.lineTo(cx - 0.012, cz + 0.004); s.closePath();
    plate.holes.push(s);
  }
  const plateMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(plate, { depth: 0.003, bevelEnabled: false }), whiteD);
  plateMesh.rotation.x = -Math.PI / 2; plateMesh.position.y = topY;
  g.add(plateMesh);
  for (const [sx, sz] of [[1, -1], [-1, 1], [0.62, 0.7], [-0.62, -0.7]]) g.add(at(screw(0.0065), sx * 0.033, topY + 0.004, sz * 0.027));

  // 봉: 아래 플랜지 → 안쪽 관(가는 쪽) → 바깥 관 → 위 플랜지(천장)
  const y0 = topY + 0.003;
  const flange = (y, up) => {
    const f = new THREE.Group();
    f.add(at(box(0.095, 0.004, 0.095), 0, 0, 0));
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) f.add(at(screw(0.005), sx * 0.036, up ? -0.002 : 0.002, sz * 0.036, up ? Math.PI : 0));
    for (let i = 0; i < 4; i++) {                 // 보강 리브
      const rib = box(0.003, 0.03, 0.03);
      const a = (i * Math.PI) / 2;
      rib.position.set(Math.sin(a) * 0.033, up ? -0.017 : 0.017, Math.cos(a) * 0.033);
      rib.rotation.y = a;
      f.add(rib);
    }
    f.position.y = y;
    return f;
  };
  g.add(flange(y0 + 0.002, false));
  const overlap = Math.min(0.12, poleLen * 0.25);
  const outerLen = Math.max(poleLen * 0.58, poleLen - 1.2);
  const innerLen = poleLen - outerLen + overlap;
  const tube = (r, len) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 28, 1, true), whiteD);
  g.add(at(tube(INNER_R, innerLen), 0, y0 + innerLen / 2, 0));
  const outerY0 = y0 + poleLen - outerLen;
  g.add(at(tube(POLE_R, outerLen), 0, outerY0 + outerLen / 2, 0));
  g.add(at(new THREE.Mesh(new THREE.TorusGeometry(POLE_R, 0.0016, 8, 28), white), 0, outerY0, 0, Math.PI / 2));
  // 길이 고정 핀(황동색)과 조절 구멍
  g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, POLE_R * 2 + 0.01, 14), brass), 0, outerY0 + 0.035, 0, Math.PI / 2));
  const holes = Math.min(8, Math.floor((innerLen - overlap - 0.04) / 0.08));
  for (let i = 1; i <= holes; i++) g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, INNER_R * 2 + 0.002, 10), dark), 0, outerY0 - i * 0.08, 0, Math.PI / 2));
  g.add(flange(y0 + poleLen, true));
  g.userData.topY = y0 + poleLen + 0.002;       // 천장 면 높이(틸트 축 기준)
  return g;
}

/** 모델별 본체 크기(m): 실측값이 있으면 사용, 없으면 무게 등급으로 추정 */
export function bodyDims(model) {
  if (model.dims) return model.dims;
  const w = model.weightKg || 25;
  if (w < 10) return [0.33, 0.1, 0.34];
  if (w < 40) return [0.59, 0.21, 0.5 + Math.min(0.2, w / 150)];
  return [0.7, 0.3, 0.98];
}
