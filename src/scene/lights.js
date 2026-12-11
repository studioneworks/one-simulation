import * as THREE from 'three';

// 무대 조명(스팟·워시·무빙). 측광 계산이 아니라 연출 확인용 근사다: 밝기는 0–100% 상대값이고
// 표면 셰이더(surfaceMaterial.js)가 원뿔 범위·그림자·색을 그린다.
export const MAX_LIGHTS = 8;
export const LIGHT_SHADOW = 1024;   // 조명 한 대의 그림자 지도 한 변(픽셀). 8대가 4×2 한 장에 들어간다
export const LIGHT_NEAR = 0.1, LIGHT_FAR = 150;

/** angle: 빔 전체 각도(°), soft: 가장자리가 풀리는 정도(0 = 칼같이, 1 = 중심부터 서서히) */
export const LIGHT_TYPES = {
  spot: { name: '스팟', angle: 18, soft: 0.15, beam: true, desc: '좁고 또렷한 원. 배우·소품을 집어 비춥니다.' },
  wash: { name: '워시', angle: 50, soft: 0.7, beam: false, desc: '넓고 부드러운 면 조명. 무대를 고르게 덮습니다.' },
  moving: { name: '무빙', angle: 12, soft: 0.25, beam: true, desc: '무빙 헤드. 씬마다 방향·색·밝기를 키로 잡으면 큐 사이에 움직입니다.' },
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
