import * as THREE from 'three';

/** 샘플 건물(절차적 생성). 폭 24m × 높이 ~13m × 깊이 12m, 정면이 +Z */
export function buildSampleBuilding(mat) {
  const g = new THREE.Group();
  const add = (geo, x, y, z, color) => {
    const m = new THREE.Mesh(geo, mat(color));
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  const W = 24, H = 9, D = 12;
  const wall = 0xa9a39a, trim = 0xcfc9bf, dark = 0x4a4d55, roof = 0x6b5b53;

  add(new THREE.BoxGeometry(W + 3, 0.5, D + 3), 0, 0.25, 0, 0x777b82);   // 기단
  add(new THREE.BoxGeometry(W, H, D), 0, 0.5 + H / 2, 0, wall);           // 본체
  add(new THREE.BoxGeometry(W + 0.8, 0.5, D + 0.8), 0, 0.5 + H + 0.25, 0, trim); // 코니스
  add(new THREE.BoxGeometry(W + 0.3, 0.3, 0.35), 0, 0.5 + H * 0.5, D / 2 + 0.12, trim); // 중간 띠

  // 박공(페디먼트)
  const shape = new THREE.Shape();
  shape.moveTo(-W / 2 - 0.4, 0); shape.lineTo(W / 2 + 0.4, 0); shape.lineTo(0, 3.2); shape.closePath();
  const ped = new THREE.ExtrudeGeometry(shape, { depth: D + 0.8, bevelEnabled: false });
  ped.translate(0, 0, -(D + 0.8) / 2);
  add(ped, 0, 0.5 + H + 0.5, 0, roof);

  // 기둥(필라스터) + 창
  const cols = 6;
  for (let i = 0; i <= cols; i++) {
    const x = -W / 2 + 0.6 + (i * (W - 1.2)) / cols;
    add(new THREE.BoxGeometry(0.7, H, 0.45), x, 0.5 + H / 2, D / 2 + 0.2, trim);
  }
  for (let i = 0; i < cols; i++) {
    const x = -W / 2 + 0.6 + ((i + 0.5) * (W - 1.2)) / cols;
    for (const [y, h] of [[2.6, 2.6], [7.0, 2.4]]) {
      if (y < 4 && (i === 2 || i === 3)) continue;
      add(new THREE.BoxGeometry(1.9, h, 0.3), x, 0.5 + y, D / 2 - 0.05, dark);
      add(new THREE.BoxGeometry(2.3, 0.25, 0.4), x, 0.5 + y + h / 2 + 0.15, D / 2 + 0.1, trim);
    }
  }
  // 출입구 + 계단
  add(new THREE.BoxGeometry(5.2, 4.2, 0.3), 0, 0.5 + 2.1, D / 2 - 0.05, dark);
  add(new THREE.BoxGeometry(6.0, 0.4, 0.6), 0, 0.5 + 4.4, D / 2 + 0.2, trim);
  for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(7 - i * 0.6, 0.17, 1.6 - i * 0.45), 0, 0.085 + i * 0.17, D / 2 + 1.5 + 0.8 - i * 0.22, 0x8a8d93);
  return g;
}
