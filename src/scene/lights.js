import * as THREE from 'three';

// 무대 조명. 밝기는 광속(lm)에서 계산한다: 빔 안에 광속이 고르게 퍼진다고 보고 광도 I = Φ / Ω (cd),
// 거리 d에서의 조도 E = I / d² (lx). 화면에는 E를 "노출" 조도로 나눈 값으로 그린다.
// 표면 셰이더(surfaceMaterial.js)가 원뿔 범위·컷(셔터)·고보·그림자·색을 그린다.
export const MAX_LIGHTS = 16;
export const LIGHT_ROWS = MAX_LIGHTS / 4;
export const LIGHT_SHADOW = 1024;   // 조명 한 대의 그림자 지도 한 변(픽셀). 16대가 4×4 한 장에 들어간다
export const EXPOSURE = 800;        // 기본 노출: 흰 무광면이 화면에서 꽉 찬 흰색이 되는 조도(lx)
// 실제 밝기 보기: 투사 영상·조명·작업등을 모두 같은 조도 기준으로 그린다.
export const REF_LUX = 150;         // (0.19까지의 기준. 예전 파일의 refLux 값으로만 남아 있다)
export const WHITE_LUX = 300;       // 실제 밝기: 흰 무광면이 이 조도를 받으면 화면의 흰색. 300 lx ÷ π ≈ 95 nit
export const CONTRAST = 1500;       // 프로젝터 한 장면 안의 명암비(흰 화면 ÷ 검은 화면) 가정값. 제조사의 수백만:1은 자동 명암을 켠 값이라 쓰지 않는다
export const WORK_LUX = 200;        // 작업등 100%일 때 흰 면이 받는 조도(lx). 리허설 작업등 대표값

/** 빔 전체 각도(°)의 입체각(sr) */
export const beamSolidAngle = (angle) => 2 * Math.PI * (1 - Math.cos((Math.max(1, angle) / 2) * Math.PI / 180));
/** 빔 중심 광도(cd): 디머(%)를 반영한 광속을 빔 입체각으로 나눈다 */
export const candela = (l) => ((l.lm ?? LIGHT_TYPES[l.type]?.lm ?? 6000) * (l.intensity ?? 100) / 100) / beamSolidAngle(l.angle);

/** 빔 가장자리(바깥 cos, 안쪽 cos). 셰이더와 CPU 측광이 같이 쓴다 */
export function coneOf(l) {
  const half = (l.angle / 2) * Math.PI / 180, outer = Math.cos(half);
  return [outer, Math.max(outer + 0.0015, Math.cos(half * (1 - 0.92 * l.soft)))];
}
/** 실제 밝기용 중심 광도(cd): 부드러운 가장자리까지 더한 광속이 적힌 루멘과 같아지게 한다(candela()는 가장자리에서 줄어든 만큼 어두웠다) */
export function candelaTrue(l) {
  const [o, i] = coneOf(l);
  return candela(l) / Math.max(0.2, 1 - Math.min(1, (i - o) / (1 - o)) / 2);
}
const srgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/**
 * 실제 밝기용 색 배율. 전구색·주광색 같은 "흰빛"은 색이 노래져도 적힌 루멘을 그대로 낸다.
 * 진한 색은 필터로 보고 그 색만큼 어두워지게 둔다(실제 필터 투과율은 기종·번호마다 다르다)
 */
export function whiteScale(hex) {
  const c = srgb(hex), Y = 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
  let d = 9;
  for (let k = 2000; k <= 12000; k += 250) { const w = srgb(kelvinToHex(k)); d = Math.min(d, Math.hypot(c[0] - w[0], c[1] - w[1], c[2] - w[2])); }
  const t = Math.min(1, Math.max(0, (d - 0.05) / 0.2));
  return 1 + (1 / Math.max(Y, 0.05) - 1) * (1 - t * t * (3 - 2 * t));
}

// 고보(무늬판). 셰이더가 번호로 그린다
export const GOBOS = { none: '없음', window: '창문', breakup: '나뭇잎 (브레이크업)', blinds: '블라인드', rays: '방사', dots: '점' };
export const GOBO_INDEX = Object.fromEntries(Object.keys(GOBOS).map((k, i) => [k, i]));

/** 고보가 통과시키는 빛의 평균 비율(셰이더 무늬를 수치로 적분한 값). 튀는 빛과 숫자 계산에 쓴다 */
export const GOBO_PASS = { none: 1, window: 0.56, breakup: 0.49, blinds: 0.51, rays: 0.54, dots: 0.21 };

/** 색온도(K) → 색 (Tanner Helland 근사, 1000–15000K) */
export function kelvinToHex(k) {
  const t = Math.min(15000, Math.max(1000, k)) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
export const LIGHT_NEAR = 0.1, LIGHT_FAR = 150;

/** angle: 빔 전체 각도(°), soft: 가장자리가 풀리는 정도(0 = 칼같이, 1 = 중심부터 서서히) */
export const LIGHT_TYPES = {
  spot: { name: '스팟', lm: 6000, angle: 18, soft: 0.15, beam: true, desc: '좁고 또렷한 원. 배우·소품을 집어 비춥니다.' },
  wash: { name: '워시', lm: 12000, angle: 50, soft: 0.7, beam: false, desc: '넓고 부드러운 면 조명. 무대를 고르게 덮습니다.' },
  moving: { name: '무빙', lm: 8000, angle: 12, soft: 0.25, beam: true, desc: '무빙 헤드. 씬마다 방향·색·밝기를 키로 잡으면 큐 사이에 움직입니다.' },
  profile: { name: '프로파일', lm: 9000, angle: 26, soft: 0.04, beam: true, desc: '가장자리가 또렷한 엘립소이드. 날개(컷)로 빛을 잘라 내고 고보 무늬를 넣습니다.' },
  follow: { name: '팔로우 스팟', lm: 14000, angle: 7, soft: 0.06, beam: true, desc: '객석 뒤에서 배우를 따라가는 스팟. 따라갈 배우를 고르면 씬마다 자동으로 조준합니다.' },
};

/** 조명 기구 모양. 원점이 광원, 빛은 −Z로 나간다. 무빙은 요크(팔)를 따로 돌려 주려고 head/yoke로 나눈다 */
export function buildFixture(type) {
  const g = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: 0x23262b });
  const lensM = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const head = new THREE.Group();
  if (type === 'wash') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.18), dark);
    box.position.z = 0.1;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.24), lensM);
    face.rotation.y = Math.PI; face.position.z = 0.005;
    head.add(box, face);
  } else {
    const r = type === 'moving' ? 0.13 : 0.1, len = type === 'moving' ? 0.34 : 0.42;
    const can = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.85, len, 18), dark);
    can.rotation.x = Math.PI / 2; can.position.z = len / 2;
    const lens = new THREE.Mesh(new THREE.CircleGeometry(r * 0.86, 20), lensM);
    lens.rotation.y = Math.PI; lens.position.z = -0.004;
    head.add(can, lens);
  }
  g.add(head);
  // 걸이(클램프): 기구 위쪽의 짧은 봉. 기구가 기울어도 대략 위에 붙어 보이도록 head와 함께 돈다
  const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8), dark);
  clamp.position.set(0, 0.2, 0.2);
  g.add(clamp);
  g.userData.lensM = lensM;
  return g;
}

const beamVert = /* glsl */ `
varying float vT;
varying vec3 vN;
varying vec3 vV;
void main() {
  vT = uv.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const beamFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uPower;
varying float vT;
varying vec3 vN;
varying vec3 vV;
void main() {
  // 원뿔 옆면을 비스듬히 볼수록(가장자리) 옅게 → 속이 찬 빛기둥처럼 보인다. 멀어질수록도 옅어진다
  float rim = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
  float a = rim * mix(0.55, 0.04, pow(vT, 0.7)) * uPower;
  gl_FragColor = vec4(uColor * a, a);
  #include <colorspace_fragment>
}`;

/** 빛기둥(가짜 볼류메트릭): 길이 1, 끝 반지름 1인 원뿔을 만들어 두고 scale로 길이·각도를 맞춘다. 꼭짓점이 광원, −Z 방향 */
export function buildBeam() {
  const geo = new THREE.CylinderGeometry(0.03, 1, 1, 40, 1, true);
  // CylinderGeometry: 위(+Y)가 반지름 0.03, uv.y = 1이 위. 꼭짓점을 원점으로, 축을 −Z로 돌린다
  geo.translate(0, -0.5, 0);
  geo.rotateX(Math.PI / 2);   // −Y → −Z
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));   // 꼭짓점 0 → 끝 1
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uPower: { value: 1 } },
    vertexShader: beamVert, fragmentShader: beamFrag,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  return m;
}
