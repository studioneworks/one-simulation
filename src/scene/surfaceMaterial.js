import * as THREE from 'three';
import { MAX_LIGHTS, LIGHT_NEAR, LIGHT_FAR } from './lights.js';

export const MAX_PROJECTORS = 8;
export const MODES = { layout: 0, pattern: 1, absolute: 2, norm: 3, deviation: 4, density: 5 };

const unroll = (fn) => Array.from({ length: MAX_PROJECTORS }, (_, i) => fn(i)).join('\n');

const vertexShader = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vLocalN;
void main() {
  vUv = uv;
  vLocal = position;
  vLocalN = normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const fragmentShader = /* glsl */ `
precision highp float;
precision highp sampler2D;
varying vec3 vWorld;
varying vec3 vNormal;

uniform int uCount;
uniform mat4 uPV[${MAX_PROJECTORS}];
uniform vec3 uPPos[${MAX_PROJECTORS}];
uniform vec4 uPInfo[${MAX_PROJECTORS}];   // x: 광속(lm), y: 거리 1m에서의 화면 면적(m²), z: near, w: far
uniform vec3 uPColor[${MAX_PROJECTORS}];
uniform mat3 uPWarp[${MAX_PROJECTORS}];   // 퀵 코너: 패널 uv → 영상 uv
uniform float uPPx[${MAX_PROJECTORS}];    // 깊이 1m에서의 픽셀 크기(mm)
uniform float uMaxPx;
uniform vec2 uPEdge[${MAX_PROJECTORS}];   // x: 모서리/중심 밝기 비, y: 가로 방향 가중치
uniform sampler2D uDepth[${MAX_PROJECTORS}];
uniform sampler2D uPattern;   // 프로젝터별 투사 화면 아틀라스(4×2칸: 테스트 패턴 또는 입력 영상)
uniform int uMode;
uniform int uSelected;
uniform float uMaxLux;
uniform float uTarget;
uniform float uDevRange;
uniform float uAmbient;
uniform float uBlend;     // 1: 겹친 구간을 화면 가장자리 거리 비율로 나눠 합이 일정하게(엣지 블렌딩)
uniform float uFalloff;   // 1: 배치·테스트 패턴에 거리·각도 밝기 반영
uniform float uEdges;     // 1: 투사 화면 테두리 선 표시
uniform vec4 uStage;      // 무대 뷰 조명: xyz = 객석 위쪽에서 무대를 비추는 방향(표면 → 조명), w = 무대 바닥 높이
uniform vec3 uBase;
uniform sampler2D uMap;      // 모델의 디퓨즈 텍스처(없으면 흰색)
uniform float uUseMap;
uniform float uTri;       // > 0: 재질 무늬를 오브젝트 좌표에 입힌다(값 = 1m당 반복 수)
uniform float uReflect;   // 투사 영상·조명을 되비치는 정도(흰 무광면 1, 검은 벨벳 0.03)
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vLocalN;

// 무대 조명
uniform int uLCount;
uniform float uLit;       // 1: 조명 반영
uniform float uWork;      // 작업등(전체 밝기) 0..1
uniform mat4 uLPV[${MAX_LIGHTS}];
uniform vec3 uLPos[${MAX_LIGHTS}];
uniform vec3 uLDir[${MAX_LIGHTS}];
uniform vec3 uLColor[${MAX_LIGHTS}];    // 색 × 밝기
uniform vec4 uLCone[${MAX_LIGHTS}];     // x: 바깥 원뿔 cos, y: 안쪽 원뿔 cos, z: 그림자 사용
uniform sampler2D uLShadow;             // 조명 그림자 지도(4×2칸)

float lightShadow(int i, vec3 world) {
  vec4 clip = uLPV[i] * vec4(world, 1.0);
  if (clip.w <= ${LIGHT_NEAR.toFixed(2)}) return 0.0;
  vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 1.0;
  vec2 cell = vec2(float(i - (i / 4) * 4), float(i / 4));
  vec2 texel = 1.0 / vec2(textureSize(uLShadow, 0));
  float bias = max(0.04, clip.w * 0.008);
  float vis = 0.0;
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) {
    vec2 st = (cell + clamp(uv, 0.002, 0.998)) * vec2(0.25, 0.5) + (vec2(float(x), float(y)) - 0.5) * texel;
    float z = texture(uLShadow, st).r * 2.0 - 1.0;
    float lin = 2.0 * ${LIGHT_NEAR.toFixed(2)} * ${LIGHT_FAR.toFixed(1)} / (${(LIGHT_FAR + LIGHT_NEAR).toFixed(2)} - z * ${(LIGHT_FAR - LIGHT_NEAR).toFixed(2)});
    vis += clip.w <= lin + bias ? 1.0 : 0.0;
  }
  return vis * 0.25;
}

vec3 turbo(float t) {
  t = clamp(t, 0.0, 1.0);
  const vec4 kR = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kG = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kB = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kR2 = vec2(-152.94239396, 59.28637943);
  const vec2 kG2 = vec2(4.27729857, 2.82956604);
  const vec2 kB2 = vec2(-89.90310912, 27.34824973);
  vec4 v4 = vec4(1.0, t, t * t, t * t * t);
  vec2 v2 = v4.zw * v4.z;
  return clamp(vec3(
    dot(v4, kR) + dot(v2, kR2),
    dot(v4, kG) + dot(v2, kG2),
    dot(v4, kB) + dot(v2, kB2)), 0.0, 1.0);
}

vec3 diverge(float d) {            // d: -1(부족) .. 0(목표) .. +1(과다)
  d = clamp(d, -1.0, 1.0);
  vec3 lo = vec3(0.10, 0.22, 0.95);
  vec3 mid = vec3(0.93, 0.93, 0.90);
  vec3 hi = vec3(0.95, 0.10, 0.10);
  return d < 0.0 ? mix(mid, lo, -d) : mix(mid, hi, d);
}

float visibility(sampler2D depthMap, vec2 uv, float fragDepth, float near, float far) {
  float bias = max(0.03, fragDepth * 0.006);
  float texel = 1.0 / float(textureSize(depthMap, 0).x);
  float vis = 0.0;
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) {
    vec2 o = (vec2(float(x), float(y)) - 0.5) * texel;
    float z = texture(depthMap, uv + o).r * 2.0 - 1.0;
    float lin = 2.0 * near * far / (far + near - z * (far - near));
    vis += fragDepth <= lin + bias ? 1.0 : 0.0;
  }
  return vis * 0.25;
}

void main() {
  vec3 N = normalize(vNormal);
  float lux = 0.0;
  vec3 pattern = vec3(0.0);
  vec3 tint = vec3(0.0);
  float edge = 0.0;
  float selEdge = 0.0;
  float eArr[${MAX_PROJECTORS}];
  float wArr[${MAX_PROJECTORS}];
  vec3 pArr[${MAX_PROJECTORS}];
  float sumW = 0.0;
  float cover = 0.0;
  float px = 1e9;
  for (int i = 0; i < ${MAX_PROJECTORS}; i++) { eArr[i] = 0.0; wArr[i] = 0.0; pArr[i] = vec3(0.0); }

${unroll((i) => `
  if (${i} < uCount) {
    vec4 clip = uPV[${i}] * vec4(vWorld, 1.0);
    if (clip.w > uPInfo[${i}].z) {
      vec3 ndc = clip.xyz / clip.w;
      if (abs(ndc.x) < 1.0 && abs(ndc.y) < 1.0) {
        vec2 uv = ndc.xy * 0.5 + 0.5;
        float vis0 = visibility(uDepth[${i}], uv, clip.w, uPInfo[${i}].z, uPInfo[${i}].w);
        vec3 hq = uPWarp[${i}] * vec3(uv, 1.0);
        vec2 iuv = hq.xy / hq.z;                                                   // 코너 보정 후 영상 좌표
        float vis = vis0 * step(0.0, min(min(iuv.x, iuv.y), min(1.0 - iuv.x, 1.0 - iuv.y)));
        vec3 toP = uPPos[${i}] - vWorld;
        float dist = length(toP);
        float cosAxis = clip.w / dist;
        float cosSurf = abs(dot(N, toP / dist));
        vec2 q = ndc.xy * ndc.xy;
        float r2 = q.x * uPEdge[${i}].y + q.y * (1.0 - uPEdge[${i}].y);          // 화면 중심 0 → 모서리 1
        float k = 1.0 - uPEdge[${i}].x;
        float fall = (1.0 - k * r2) / (1.0 - k / 3.0);                             // 총 광속은 유지
        float e = uPInfo[${i}].x / (uPInfo[${i}].y * clip.w * clip.w) * cosSurf / max(cosAxis, 1e-4) * fall * vis;
        vec2 bw = min(iuv, 1.0 - iuv);
        eArr[${i}] = e;
        wArr[${i}] = max(min(bw.x, bw.y), 0.0) * vis + 1e-5 * vis;                 // 영상 가장자리까지의 거리 = 블렌딩 가중치
        pArr[${i}] = texture(uPattern, (vec2(${i % 4}.0, ${Math.floor(i / 4)}.0) + clamp(iuv, 0.001, 0.999)) * vec2(0.25, 0.5)).rgb * vis;
        sumW += wArr[${i}];
        cover += step(0.5, vis);
        if (vis > 0.5) px = min(px, uPPx[${i}] * clip.w / max(cosSurf, 0.2));       // 비스듬한 면에서는 픽셀이 늘어남
        vec2 bp = min(uv, 1.0 - uv);
        edge = max(edge, (1.0 - smoothstep(0.0, 0.004, min(bp.x, bp.y))) * vis0 * 0.45);   // 패널 전체 외곽
        vec2 b = min(iuv, 1.0 - iuv);
        float ed = (1.0 - smoothstep(0.0, 0.006, min(b.x, b.y))) * vis;
        edge = max(edge, ed);
        if (uSelected == ${i}) selEdge = max(selEdge, ed);
      }
    }
  }`)}

  for (int i = 0; i < ${MAX_PROJECTORS}; i++) {
    if (i >= uCount || wArr[i] <= 0.0) continue;
    float f = mix(1.0, wArr[i] / max(sumW, 1e-6), uBlend);
    float e = eArr[i] * f;
    lux += e;
    float g = mix(0.8, max(0.10, pow(clamp(eArr[i] / max(uMaxLux, 1e-3), 0.0, 1.0), 0.5)), uFalloff);   // 거리·각도에 따른 상대 밝기
    pattern += pArr[i] * g * f * 1.25;
    tint += uPColor[i] * clamp(wArr[i] * 1e5, 0.0, 1.0) * (0.25 + 0.95 * g) * mix(1.0, f, uBlend);
  }

  vec3 L = normalize(vec3(0.35, 0.9, 0.45));
  float shade = 0.42 + 0.38 * abs(dot(N, L)) + 0.20 * (N.y * 0.5 + 0.5);
  vec2 muv = vUv;
  if (uTri > 0.0) {                                                              // 가장 많이 향한 축으로 무늬를 편다
    vec3 an = abs(vLocalN);
    muv = (an.y >= an.x && an.y >= an.z ? vLocal.xz : (an.x > an.z ? vLocal.zy : vLocal.xy)) * uTri;
  }
  vec3 albedo = uBase * mix(vec3(1.0), texture(uMap, muv).rgb, uUseMap);
  pattern *= uReflect;
  // 무대 조명: 원뿔 범위 × 입사각 × 거리 감쇠 × 그림자
  vec3 lit = vec3(0.0);
  if (uLit > 0.5) {
    for (int i = 0; i < ${MAX_LIGHTS}; i++) {
      if (i >= uLCount) break;
      vec3 toL = uLPos[i] - vWorld;
      float d = length(toL);
      vec3 l = toL / d;
      float spot = smoothstep(uLCone[i].x, uLCone[i].y, dot(-l, uLDir[i]));
      if (spot <= 0.0) continue;
      float sh = uLCone[i].z > 0.5 ? lightShadow(i, vWorld) : 1.0;
      lit += uLColor[i] * spot * sh * (0.25 + 0.75 * abs(dot(N, l))) / (1.0 + d * d / 196.0);
    }
  }
  float amb = mix(1.0, uWork, uLit);
  vec3 lightCol = albedo * lit * mix(0.25, 1.0, uReflect) + lit * 0.012;
  vec3 base = albedo * shade;
  vec3 col;

  if (uMode == 0) {
    col = base * 0.85 * amb + lightCol + tint * 0.32;
    if (cover > 1.5) {                                                           // 두 대 이상 겹치는 구간: 빗금
      float s = step(0.5, fract((vWorld.x + vWorld.y * 1.3 + vWorld.z) * 2.5));
      col = mix(col, vec3(1.0), 0.10 + 0.14 * s);
    }
  } else if (uMode == 1) {
    // 영상이 맺힌 곳은 표면 자체의 밝기를 낮춘다(흰 막에서 영상의 어두운 부분이 회색으로 뜨지 않게)
    col = base * mix(0.30, 0.05, min(cover, 1.0)) * amb + lightCol + pattern * (0.55 + 0.45 * shade);
  } else if (uMode == 6) {
    // 무대 뷰: 객석 조명을 끈 공연 상태. 표면 고유색은 거의 꺼지고 투사 영상과 무대 앞쪽 조명(배우 높이까지)만 남는다
    // 조명을 하나라도 넣었으면 기본 정면 조명 대신 그 조명만 쓴다
    float key = max(dot(N, uStage.xyz), 0.0) * (1.0 - smoothstep(2.2, 3.4, vWorld.y - uStage.w));
    if (uLit > 0.5 && uLCount > 0) col = albedo * 0.015 + lightCol + pattern * (0.7 + 0.3 * shade);
    else col = albedo * (0.02 + 0.38 * key) * mix(1.0, 0.12, min(cover, 1.0)) + pattern * (0.7 + 0.3 * shade);
  } else if (uMode == 5) {
    col = px > 1e8 ? base * 0.28 : pow(turbo(px / max(uMaxPx, 1e-3)), vec3(2.2)) * (0.72 + 0.28 * shade);
  } else {
    float total = lux + uAmbient;
    vec3 dark = base * 0.28;
    if (lux <= 0.0) {
      col = dark;
    } else if (uMode == 4) {
      float d = (total - uTarget) / max(uTarget * uDevRange, 1e-3);
      col = pow(diverge(d), vec3(2.2)) * (0.72 + 0.28 * shade);
    } else {
      float t = total / max(uMaxLux, 1e-3);
      col = pow(turbo(t), vec3(2.2)) * (0.72 + 0.28 * shade);
    }
  }
  col = mix(col, vec3(1.0), edge * 0.35 * uEdges);
  col = mix(col, vec3(1.0, 0.78, 0.25), selEdge * 0.9 * uEdges);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** 모든 표면 머티리얼이 공유하는 프로젝터 유니폼 묶음 */
export function createSharedUniforms() {
  const blankDepth = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blankDepth.needsUpdate = true;
  return {
    uCount: { value: 0 },
    uPV: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Matrix4()) },
    uPPos: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector3()) },
    uPInfo: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector4(0, 1, 0.1, 500)) },
    uPWarp: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Matrix3()) },
    uPPx: { value: new Array(MAX_PROJECTORS).fill(1) },
    uMaxPx: { value: 10 },
    uPEdge: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector2(1, 0.5)) },
    uPColor: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Color(1, 1, 1)) },
    uDepth: { value: Array.from({ length: MAX_PROJECTORS }, () => blankDepth) },
    uPattern: { value: null },
    uMode: { value: 0 },
    uFalloff: { value: 1 },
    uBlend: { value: 0 },
    uSelected: { value: -1 },
    uEdges: { value: 1 },
    uStage: { value: new THREE.Vector4(0, 0.6, 0.8, 0) },
    uMaxLux: { value: 1000 },
    uTarget: { value: 500 },
    uDevRange: { value: 0.5 },
    uAmbient: { value: 0 },
    uLCount: { value: 0 }, uLit: { value: 1 }, uWork: { value: 1 },
    uLPV: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Matrix4()) },
    uLPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
    uLDir: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3(0, -1, 0)) },
    uLColor: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Color(0, 0, 0)) },
    uLCone: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0.9, 0.95, 0, 0)) },
    uLShadow: { value: blankDepth },
    _blankDepth: blankDepth,
  };
}

const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
WHITE.needsUpdate = true;

/** opt.reflect: 투사·조명 반사율, opt.tri: 재질 무늬를 오브젝트 좌표에 입힐 때 1m당 반복 수 */
export function createSurfaceMaterial(shared, color = 0x8f949c, map = null, opt = {}) {
  const uniforms = { uBase: { value: new THREE.Color(color) }, uMap: { value: map || WHITE }, uUseMap: { value: map ? 1 : 0 }, uReflect: { value: opt.reflect ?? 1 }, uTri: { value: opt.tri || 0 } };
  for (const k of Object.keys(shared)) if (k[0] !== '_') uniforms[k] = shared[k];
  return new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide });
}

/** 테스트 패턴(격자 + 컬러 바 + 원) 텍스처 */
export function createPatternTexture() {
  const W = 1024, H = 640;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, W, 0);
  for (let i = 0; i <= 6; i++) grad.addColorStop(i / 6, `hsl(${i * 50 + 10} 75% 52%)`);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const vg = g.createLinearGradient(0, 0, 0, H);
  vg.addColorStop(0, 'rgba(255,255,255,0.22)'); vg.addColorStop(1, 'rgba(0,0,0,0.30)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.5;
  const cols = 16, rows = 10;
  for (let i = 0; i <= cols; i++) { g.beginPath(); g.moveTo((i * W) / cols, 0); g.lineTo((i * W) / cols, H); g.stroke(); }
  for (let j = 0; j <= rows; j++) { g.beginPath(); g.moveTo(0, (j * H) / rows); g.lineTo(W, (j * H) / rows); g.stroke(); }
  const bars = ['#fff', '#ff0', '#0ff', '#0f0', '#f0f', '#f00', '#00f', '#000'];
  const bw = W / cols;
  bars.forEach((b, i) => { g.fillStyle = b; g.fillRect((4 + i) * bw, H * 0.5 - H / rows / 2, bw, H / rows); });
  g.lineWidth = 3; g.strokeStyle = '#fff';
  g.beginPath(); g.arc(W / 2, H / 2, H * 0.4, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(0, 0); g.lineTo(W, H); g.moveTo(W, 0); g.lineTo(0, H); g.stroke();
  g.lineWidth = 8; g.strokeRect(4, 4, W - 8, H - 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
