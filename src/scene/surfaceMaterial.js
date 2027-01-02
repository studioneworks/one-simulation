import * as THREE from 'three';
import { MAX_LIGHTS, LIGHT_ROWS, LIGHT_NEAR, LIGHT_FAR } from './lights.js';

const CELL = `vec2(0.25, ${(1 / LIGHT_ROWS).toFixed(4)})`;

export const MAX_PROJECTORS = 8;
export const MAX_BOUNCE = 16;   // 스크린 빛 번짐 조각 수(모든 프로젝터 합)
export const MAX_LBOUNCE = 32;  // 조명이 바닥·벽에서 튀는 빛 조각 수(모든 조명 합)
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
uniform vec4 uPEdge[${MAX_PROJECTORS}];   // x: 모서리/중심 밝기 비, y: 가로 방향 가중치, zw: 렌즈 광축 위치(영상 NDC, 시프트만큼 영상 중심에서 벗어남)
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
uniform vec4 uReal;       // 실제 밝기 보기: x 켬(1), y 기준 조도(lx, 흰 무광면이 꽉 찬 흰색), z 조명 배율(노출 ÷ 기준), w 작업등 100%의 조도 ÷ 기준
uniform float uRealAmb;   // 실제 밝기: 주변광 조도 ÷ 기준
uniform float uClip;      // 1: 기준을 넘어 하얗게 잘린 곳을 빗금으로 표시
uniform float uPBlack[${MAX_PROJECTORS}];   // 검은 화면 밝기 ÷ 흰 화면 밝기(1 ÷ 명암비)
uniform float uRho;       // 실제 밝기: 표면색에 곱해 실제 반사율로 만드는 배율(영상·조명·작업등이 모두 같은 반사율을 쓴다)
uniform float uEdges;     // 1: 투사 화면 테두리 선 표시
uniform vec4 uStage;      // 무대 뷰 조명: xyz = 객석 위쪽에서 무대를 비추는 방향(표면 → 조명), w = 무대 바닥 높이
uniform vec3 uBase;
uniform sampler2D uMap;      // 모델의 디퓨즈 텍스처(없으면 흰색)
uniform float uUseMap;
uniform float uCut;       // 알파 컷아웃(머리카락·잎 등). 0이면 끔
uniform vec2 uScr;        // 스크린 종류: 프로젝터와 같은 쪽 / 반대쪽에서 볼 때 영상 밝기 배율
uniform sampler2D uScrim; // 프로젝터별(4×2칸) 가장 가까운 투과 스크린: RGB = 거리(묶음), A = 투과율
uniform float uScrimOn;
uniform float uOpacity;   // 1보다 작으면 반투명(유리 등)
uniform mat3 uUvT;        // 텍스처 좌표 변환(반복·이동)
// 사실적 화면(물리 기반 재질). uPbr가 0이면 예전의 가벼운 음영만 쓴다
uniform float uPbr;
uniform float uRough;
uniform float uMetal;
uniform vec3 uEmis;
uniform sampler2D uNormalMap;
uniform float uUseNormal;   // 노멀맵 세기(0이면 없음)
uniform sampler2D uOrmMap;  // G: 거칠기, B: 금속
uniform float uUseOrm;
uniform sampler2D uEmisMap;
uniform float uUseEmis;
uniform mat4 uSunPV;          // 작업등(위에서 비스듬히 비추는 기본 빛)의 그림자 지도
uniform sampler2D uSun;
uniform float uSunOn;
uniform int uTaps;          // 부드러운 그림자 표본 수
uniform float uSoftR;       // 그림자 가장자리 반경(텍셀)
uniform float uTri;       // > 0: 재질 무늬를 오브젝트 좌표에 입힌다(값 = 1m당 반복 수)
uniform vec2 uGain;       // 스크린 게인: x 정면 게인, y 각도 분포 지수 n (게인(θ) = x·cosⁿθ, θ = 정반사 방향과 보는 방향 사이)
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
uniform vec3 uLColor[${MAX_LIGHTS}];    // 색 × 광도(cd) ÷ 노출 조도(lx): 거리 1m에서의 화면 밝기
uniform vec4 uLCone[${MAX_LIGHTS}];     // x: 바깥 원뿔 cos, y: 안쪽 원뿔 cos, z: 그림자 사용, w: 그림자 화면 좌표 → 빔 반경 좌표 배율
uniform vec4 uLCut[${MAX_LIGHTS}];      // 컷(셔터): 빔 반경 좌표(−1..1)에서 남기는 범위 (왼, 오른, 아래, 위)
uniform vec4 uLGobo[${MAX_LIGHTS}];     // x: 고보 번호, y: 회전(rad), z: 가장자리 부드러움
uniform sampler2D uLShadow;             // 조명 그림자 지도(4×2칸)
// 스크린 빛 번짐: 영상이 맺힌 면을 작은 조각(면광원)으로 나눠 주변 바닥·배우·벽에 되비치는 빛을 더한다(가림 계산 없음)
uniform int uBN;
uniform float uBounce;                  // 세기(0이면 끔)
uniform vec3 uBPos[${MAX_BOUNCE}];
uniform vec4 uBNrm[${MAX_BOUNCE}];      // xyz: 빛을 내는 쪽 법선, w: 조각 넓이(m²)
uniform vec3 uBCol[${MAX_BOUNCE}];      // 조각의 평균 화면 밝기(색)
// 조명이 닿은 바닥·벽·배우를 작은 면광원으로 보고 스크린 등 주변에 되비치는 빛을 더한다(실제 밝기에서만, 한 번 튄 빛, 가림 계산 없음)
uniform int uLBN;
uniform vec3 uLBPos[${MAX_LBOUNCE}];
uniform vec4 uLBNrm[${MAX_LBOUNCE}];    // xyz: 빛을 내는 쪽 법선, w: 조각 넓이(m²)
uniform vec3 uLBCol[${MAX_LBOUNCE}];    // 받은 조도 × 반사율 ÷ 노출
// 광택 면에 비치는 스크린: 프로젝터별 화면 사각형(중심, 가로·세로 반쪽 벡터, 법선)
uniform vec4 uRC[${MAX_PROJECTORS}];    // xyz: 중심, w: 화면 밝기 배율(0이면 없음)
uniform vec3 uRU[${MAX_PROJECTORS}];
uniform vec3 uRV[${MAX_PROJECTORS}];
uniform vec3 uRN[${MAX_PROJECTORS}];
uniform vec3 uRG[${MAX_PROJECTORS}];    // x: uBCol 시작 번호, y·z: 조각 격자 가로·세로 수

float lightShadow(int i, vec3 world) {
  vec4 clip = uLPV[i] * vec4(world, 1.0);
  if (clip.w <= ${LIGHT_NEAR.toFixed(2)}) return 0.0;
  vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 1.0;
  vec2 cell = vec2(float(i - (i / 4) * 4), float(i / 4));
  vec2 texel = 1.0 / vec2(textureSize(uLShadow, 0));
  float bias = max(0.04, clip.w * 0.008);
  float vis = 0.0;
  if (uPbr > 0.5) {                                   // 부드러운 그림자: 회전시킨 원판 표본
    float phi = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
    float n = float(uTaps);
    for (int k = 0; k < 24; k++) {
      if (k >= uTaps) break;
      float rr = sqrt((float(k) + 0.5) / n) * uSoftR, th = float(k) * 2.39996 + phi;
      vec2 st = (cell + clamp(uv + vec2(cos(th), sin(th)) * rr * texel * vec2(4.0, ${LIGHT_ROWS}.0), 0.002, 0.998)) * ${CELL};
      float z = texture(uLShadow, st).r * 2.0 - 1.0;
      float lin = 2.0 * ${LIGHT_NEAR.toFixed(2)} * ${LIGHT_FAR.toFixed(1)} / (${(LIGHT_FAR + LIGHT_NEAR).toFixed(2)} - z * ${(LIGHT_FAR - LIGHT_NEAR).toFixed(2)});
      vis += clip.w <= lin + bias * 1.5 ? 1.0 : 0.0;
    }
    return vis / n;
  }
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) {
    vec2 st = (cell + clamp(uv, 0.002, 0.998)) * ${CELL} + (vec2(float(x), float(y)) - 0.5) * texel;
    float z = texture(uLShadow, st).r * 2.0 - 1.0;
    float lin = 2.0 * ${LIGHT_NEAR.toFixed(2)} * ${LIGHT_FAR.toFixed(1)} / (${(LIGHT_FAR + LIGHT_NEAR).toFixed(2)} - z * ${(LIGHT_FAR - LIGHT_NEAR).toFixed(2)});
    vis += clip.w <= lin + bias ? 1.0 : 0.0;
  }
  return vis * 0.25;
}

// 컷(셔터)과 고보: 빔 단면에서 빛이 지나가는 비율
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float beamMask(int i, vec3 world) {
  vec4 cut = uLCut[i]; vec4 gb = uLGobo[i];
  if (gb.x < 0.5 && cut.x < -1.5 && cut.y > 1.5 && cut.z < -1.5 && cut.w > 1.5) return 1.0;
  vec4 clip = uLPV[i] * vec4(world, 1.0);
  if (clip.w <= 0.0) return 0.0;
  vec2 p = clip.xy / clip.w * uLCone[i].w;
  float s = 0.012 + gb.z * 0.25;
  float m = smoothstep(cut.x - s, cut.x + s, p.x) * (1.0 - smoothstep(cut.y - s, cut.y + s, p.x))
          * smoothstep(cut.z - s, cut.z + s, p.y) * (1.0 - smoothstep(cut.w - s, cut.w + s, p.y));
  if (gb.x > 0.5) {
    float c = cos(gb.y), sn = sin(gb.y);
    vec2 q = mat2(c, -sn, sn, c) * p;
    float g = 1.0;
    if (gb.x < 1.5) {                                            // 창문: 살이 있는 창틀
      vec2 f = abs(fract(q * vec2(1.6, 1.25) + 0.5) - 0.5);
      g = smoothstep(0.035 - s * 0.3, 0.035 + s * 0.3, min(f.x, f.y)) * step(max(abs(q.x) * 1.15, abs(q.y) * 0.85), 0.72);
    } else if (gb.x < 2.5) {                                     // 나뭇잎: 불규칙한 얼룩
      vec2 gq = q * 4.2; vec2 id = floor(gq); float dmin = 9.0;
      for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) {
        vec2 o = vec2(float(a), float(b));
        vec2 r = o + vec2(h21(id + o), h21(id + o + 17.3)) - fract(gq);
        dmin = min(dmin, length(r) / (0.35 + 0.4 * h21(id + o + 5.1)));
      }
      g = 1.0 - smoothstep(0.75 - s * 2.0, 0.75 + s * 2.0, dmin);
    } else if (gb.x < 3.5) {                                     // 블라인드: 가로 줄
      g = smoothstep(0.5 - s * 2.0, 0.5 + s * 2.0, abs(fract(q.y * 3.5) - 0.5) * 2.0);
    } else if (gb.x < 4.5) {                                     // 방사: 가운데서 퍼지는 살
      float a = atan(q.y, q.x) / 6.2832 * 9.0;
      g = smoothstep(0.45 - s * 3.0, 0.45 + s * 3.0, abs(fract(a) - 0.5) * 2.0) * smoothstep(0.08, 0.14, length(q));
    } else {                                                     // 점
      g = 1.0 - smoothstep(0.26 - s, 0.26 + s, length(fract(q * 3.2) - 0.5));
    }
    m *= g;
  }
  return m;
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

float sunShadow(vec3 world, vec3 N) {
  if (uSunOn < 0.5) return 1.0;
  vec4 c = uSunPV * vec4(world + N * 0.04, 1.0);
  vec3 p = c.xyz / c.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uSun, 0));
  float phi = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
  float n = float(uTaps), vis = 0.0;
  for (int k = 0; k < 24; k++) {
    if (k >= uTaps) break;
    float rr = sqrt((float(k) + 0.5) / n) * uSoftR, th = float(k) * 2.39996 + phi;
    vis += p.z <= texture(uSun, p.xy + vec2(cos(th), sin(th)) * rr * texel).r + 0.0012 ? 1.0 : 0.0;
  }
  return vis / n;
}

// GGX 반사(빛 하나). 확산광에 1/π를 넣지 않는 이 셰이더의 밝기 기준에 맞춰 π를 곱해 둔다
vec3 ggx(vec3 N, vec3 V, vec3 L, float rough, vec3 F0) {
  vec3 H = normalize(V + L);
  float a = rough * rough, a2 = a * a;
  float NoH = max(dot(N, H), 0.0), NoL = max(dot(N, L), 0.0), NoV = max(dot(N, V), 1e-3), VoH = max(dot(V, H), 0.0);
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  float k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float G = (NoL / (NoL * (1.0 - k) + k)) * (NoV / (NoV * (1.0 - k) + k));
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
  return min(a2 / (d * d) * G * F / max(4.0 * NoL * NoV, 1e-3) * NoL, vec3(6.0));
}

vec3 screenBounce(vec3 P, vec3 Nr) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_BOUNCE}; i++) {
    if (i >= uBN) break;
    float A = uBNrm[i].w;
    if (A <= 0.0) continue;
    vec3 d = uBPos[i] - P;
    float d2 = dot(d, d);
    vec3 l = d * inversesqrt(max(d2, 1e-6));
    float cs = max(dot(uBNrm[i].xyz, -l), 0.0);
    float cr = max(dot(Nr, l) * 0.9 + 0.1, 0.0);
    sum += uBCol[i] * (A * cs * cr / (3.14159 * d2 + A));   // 면광원의 형태 계수 근사(가까이서도 1을 넘지 않게)
  }
  return sum;
}

/** 실제 밝기: 점 P(법선 Nr)가 영상 조각과 조명 조각에서 받는 조도(기준 조도에 대한 비). CPU의 engine.bounceAt과 같은 식 */
vec3 realBounce(vec3 P, vec3 Nr) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_BOUNCE}; i++) {
    if (i >= uBN) break;
    vec3 d = uBPos[i] - P; float d2 = dot(d, d), A = uBNrm[i].w; vec3 l = d * inversesqrt(max(d2, 1e-6));
    sum += uBCol[i] * (A * max(dot(uBNrm[i].xyz, -l), 0.0) * max(dot(Nr, l), 0.0) / (3.14159 * d2 + A));
  }
  vec3 ls = vec3(0.0);
  for (int i = 0; i < ${MAX_LBOUNCE}; i++) {
    if (i >= uLBN) break;
    vec3 d = uLBPos[i] - P; float d2 = dot(d, d), A = uLBNrm[i].w; vec3 l = d * inversesqrt(max(d2, 1e-6));
    ls += uLBCol[i] * (A * max(dot(uLBNrm[i].xyz, -l), 0.0) * max(dot(Nr, l), 0.0) / (3.14159 * d2 + A));
  }
  return sum + ls * uReal.z;
}
/** 고게인 스크린: 정반사 방향에서 밝고 옆에서 어둡다. L: 빛 쪽, V: 눈 쪽 */
float gainAt(vec3 N, vec3 L, vec3 V) {
  return uGain.x > 1.0 ? max(0.05, uGain.x * pow(max(dot(reflect(-L, N), V), 0.0), uGain.y)) : 1.0;
}

// 반사 방향이 스크린 사각형에 닿으면 그 자리의 영상을 돌려준다. 매끈한 면은 영상을 그대로, 거친 면은 조각 평균색(크게 흐린 영상)
vec3 screenReflect(vec3 P, vec3 R, float rough) {
  vec3 sum = vec3(0.0);
  float sharp = 1.0 - smoothstep(0.12, 0.5, rough);
  for (int i = 0; i < ${MAX_PROJECTORS}; i++) {
    if (i >= uCount) break;
    if (uRC[i].w <= 0.0) continue;
    float dn = dot(R, uRN[i]);
    if (dn > -1e-3) continue;
    float t = dot(uRC[i].xyz - P, uRN[i]) / dn;
    if (t < 0.05) continue;
    vec3 H = P + R * t - uRC[i].xyz;
    float a = dot(H, uRU[i]) / dot(uRU[i], uRU[i]), b = dot(H, uRV[i]) / dot(uRV[i], uRV[i]);
    float e = 0.03 + rough * 0.3;
    float w = clamp((1.0 - abs(a)) / e + 0.5, 0.0, 1.0) * clamp((1.0 - abs(b)) / e + 0.5, 0.0, 1.0);
    if (w <= 0.0) continue;
    vec2 uv = clamp(vec2(a, b) * 0.5 + 0.5, 0.0, 1.0);
    vec2 g = uRG[i].yz, f = uv * g - 0.5;
    vec2 f0 = clamp(floor(f), vec2(0.0), g - 1.0), f1 = min(f0 + 1.0, g - 1.0), fr = clamp(f - f0, 0.0, 1.0);
    int base = int(uRG[i].x), gx = int(g.x);
    vec3 lo = mix(mix(uBCol[base + int(f0.x) + int(f0.y) * gx], uBCol[base + int(f1.x) + int(f0.y) * gx], fr.x),
                  mix(uBCol[base + int(f0.x) + int(f1.y) * gx], uBCol[base + int(f1.x) + int(f1.y) * gx], fr.x), fr.y);
    vec3 hi = vec3(0.0);
    if (sharp > 0.0) {
      vec2 cell = vec2(mod(float(i), 4.0), floor(float(i) / 4.0));
      float r = 0.004 + rough * 0.08;
      for (int k = 0; k < 4; k++) {
        vec2 o = vec2(k == 0 || k == 3 ? -r : r, k < 2 ? -r : r);
        hi += texture(uPattern, (cell + clamp(uv + o, 0.001, 0.999)) * vec2(0.25, 0.5)).rgb;
      }
      hi *= 0.25 * uRC[i].w;
    }
    sum += mix(lo, hi, sharp) * w;
  }
  return sum;
}

// 가상의 스튜디오 환경(위는 밝은 천장 조명, 옆은 어두운 벽, 아래는 바닥)
vec3 envColor(vec3 R, float rough) {
  float w = 0.15 + rough * 0.85;
  vec3 c = mix(vec3(0.16, 0.16, 0.17), vec3(0.34, 0.35, 0.38), smoothstep(-w, w, R.y));
  c += vec3(1.0, 0.98, 0.94) * smoothstep(0.55 - w * 0.5, 0.95, R.y) * 0.75;
  return c;
}

vec3 bumpNormal(vec3 N, vec3 p, vec2 uv, vec3 tn, float s) {
  vec3 dp1 = dFdx(p), dp2 = dFdy(p);
  vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * du1.x + dp1perp * du2.x, B = dp2perp * du1.y + dp1perp * du2.y;
  float m = max(dot(T, T), dot(B, B));
  if (m < 1e-12) return N;
  float inv = inversesqrt(m);
  tn.xy *= s;
  return normalize(mat3(T * inv, B * inv, N) * tn);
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
  bool real = uReal.x > 0.5 && (uMode == 1 || uMode == 6);
  float blk = 0.0;      // 프로젝터의 검은 화면이 새는 빛(lx)
  vec3 eye = normalize(cameraPosition - vWorld);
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
        float thru = 1.0;
        float vis = vis0 * step(0.0, min(min(iuv.x, iuv.y), min(1.0 - iuv.x, 1.0 - iuv.y)));
        if (uScrimOn > 0.5) {                                                      // 샤막·천 뒤에 있으면 투과율만큼만 받는다
          vec4 sc = texture(uScrim, (vec2(${i % 4}.0, ${Math.floor(i / 4)}.0) + clamp(uv, 0.002, 0.998)) * vec2(0.25, 0.5));
          float sd = dot(sc.rgb, vec3(1.0, 1.0 / 255.0, 1.0 / 65025.0)) * uPInfo[${i}].w;
          if (clip.w > sd + max(0.05, sd * 0.01)) { vis *= sc.a; thru = sc.a; }
        }
        vec3 toP = uPPos[${i}] - vWorld;
        float side = dot(N, toP) * dot(N, cameraPosition - vWorld) >= 0.0 ? uScr.x : uScr.y;   // 보는 쪽이 프로젝터와 같은 편인가
        float dist = length(toP);
        float cosAxis = clip.w / dist;
        float cosSurf = abs(dot(N, toP / dist));
        vec2 q = (ndc.xy - uPEdge[${i}].zw) * (ndc.xy - uPEdge[${i}].zw);        // 렌즈 광축에서 잰 거리(시프트하면 먼 쪽 가장자리가 더 어둡다)
        float r2 = q.x * uPEdge[${i}].y + q.y * (1.0 - uPEdge[${i}].y);          // 시프트 0일 때 화면 중심 0 → 모서리 1
        float k = 1.0 - uPEdge[${i}].x;
        float fall = max(0.2, 1.0 - k * r2) / (1.0 - k / 3.0);                     // 시프트 0이면 총 광속 유지
        float e0 = uPInfo[${i}].x / (uPInfo[${i}].y * clip.w * clip.w) * cosSurf / max(cosAxis, 1e-4) * fall, e = e0 * vis;
        vec2 bw = min(iuv, 1.0 - iuv);
        eArr[${i}] = e;
        wArr[${i}] = max(min(bw.x, bw.y), 0.0) * vis + 1e-5 * vis;                 // 영상 가장자리까지의 거리 = 블렌딩 가중치
        pArr[${i}] = texture(uPattern, (vec2(${i % 4}.0, ${Math.floor(i / 4)}.0) + clamp(iuv, 0.001, 0.999)) * vec2(0.25, 0.5)).rgb * vis * side;
        if (real) {                                                                // 가림·투과율은 조도(e)에 이미 들어 있다
          float gs = side * gainAt(N, toP / dist, eye);
          pArr[${i}] = texture(uPattern, (vec2(${i % 4}.0, ${Math.floor(i / 4)}.0) + clamp(iuv, 0.001, 0.999)) * vec2(0.25, 0.5)).rgb * gs * (1.0 - uPBlack[${i}]);
          blk += e0 * vis0 * thru * gs * uPBlack[${i}];                            // 코너 보정으로 비운 자리에서도 검은 화면은 샌다
        }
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
    // 실제 밝기: 조도를 고정된 기준 조도로 나눈 값(가장 밝은 곳에 맞추지 않으므로 광출력이 그대로 보인다)
    pattern += pArr[i] * f * (real ? eArr[i] / max(uReal.y, 1e-3) : g * 1.25);
    tint += uPColor[i] * clamp(wArr[i] * 1e5, 0.0, 1.0) * (0.25 + 0.95 * g) * mix(1.0, f, uBlend);
  }

  vec3 L = normalize(vec3(0.35, 0.9, 0.45));
  float shade = 0.42 + 0.38 * abs(dot(N, L)) + 0.20 * (N.y * 0.5 + 0.5);
  vec2 muv = (uUvT * vec3(vUv, 1.0)).xy;
  if (uTri > 0.0) {                                                              // 가장 많이 향한 축으로 무늬를 편다
    vec3 an = abs(vLocalN);
    muv = (an.y >= an.x && an.y >= an.z ? vLocal.xz : (an.x > an.z ? vLocal.zy : vLocal.xy)) * uTri;
  }
  vec4 mtex = texture(uMap, muv);
  if (uCut > 0.0 && mtex.a < uCut) discard;
  vec3 albedo = uBase * mix(vec3(1.0), mtex.rgb, uUseMap);
  float alpha = uOpacity * mix(1.0, mtex.a, uUseMap * step(uCut, 0.0));
  vec3 rho = clamp(albedo * uRho, 0.0, 1.0);
  if (real) pattern = (pattern + blk / max(uReal.y, 1e-3)) * rho; else pattern *= uReflect;
  bool pbr = uPbr > 0.5 && (uMode < 2 || uMode == 6);
  vec3 base = albedo * shade;
  vec3 diff = albedo, F0 = vec3(0.04), V = vec3(0.0), Np = N;
  float rough = 1.0, sunV = 1.0;
  vec3 workS = vec3(0.0);
  if (real && dot(Np, eye) < 0.0) Np = -Np;
  vec3 glow = vec3(0.0);   // 스크린에서 되비친 빛(번짐 + 광택 면의 반사)
  if (pbr) {
    V = normalize(cameraPosition - vWorld);
    if (uUseNormal > 0.0) Np = bumpNormal(N, vWorld, muv, texture(uNormalMap, muv).xyz * 2.0 - 1.0, uUseNormal);
    if (dot(Np, V) < 0.0) Np = -Np;
    rough = uRough;
    float metal = uMetal;
    if (uUseOrm > 0.5) { vec3 orm = texture(uOrmMap, muv).rgb; rough *= orm.g; metal *= orm.b; }
    rough = clamp(rough, 0.07, 1.0);
    F0 = mix(vec3(0.04), albedo, metal);
    diff = albedo * (1.0 - metal);
    float NoV = max(dot(Np, V), 1e-3);
    vec3 irr = mix(vec3(0.20, 0.20, 0.22), vec3(0.44, 0.44, 0.45), Np.y * 0.5 + 0.5);    // 하늘·바닥 반구 환경광
    float sun = mix(0.4, 1.0, sunShadow(vWorld, Np));   // 실내(극장)에서도 작업등이 완전히 가려지지 않게 그림자는 옅게
    vec3 Fr = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - NoV, 5.0);
    vec3 spec = envColor(reflect(-V, Np), rough) * Fr * (0.6 + 0.4 * sun) + ggx(Np, V, L, rough, F0) * 0.7 * sun;
    base = diff * (irr + 0.72 * max(dot(Np, L), 0.0) * sun) + spec;
    sunV = sun; workS = spec;
    if (real) { rho *= 1.0 - 0.5 * metal; if (uBN > 0) glow = screenReflect(vWorld, reflect(-V, Np), rough) * Fr * pow(1.0 - rough, 1.5); }
    else if (uBounce > 0.0 && uBN > 0) {
      glow = diff * screenBounce(vWorld, Np) * uBounce
           + screenReflect(vWorld, reflect(-V, Np), rough) * Fr * pow(1.0 - rough, 1.5) * min(uBounce, 1.0);   // 거친 면일수록 반사가 퍼져 약해진다
    }
  }
  // 무대 조명: 원뿔 범위 × 입사각 × 거리 감쇠 × 그림자
  vec3 lit = vec3(0.0), litS = vec3(0.0);
  if (uLit > 0.5) {
    for (int i = 0; i < ${MAX_LIGHTS}; i++) {
      if (i >= uLCount) break;
      vec3 toL = uLPos[i] - vWorld;
      float d = length(toL);
      vec3 l = toL / d;
      float spot = smoothstep(uLCone[i].x, uLCone[i].y, dot(-l, uLDir[i]));
      if (spot <= 0.0) continue;
      spot *= beamMask(i, vWorld);
      if (spot <= 0.0) continue;
      float sh = uLCone[i].z > 0.5 ? lightShadow(i, vWorld) : 1.0;
      vec3 rad = uLColor[i] * spot * sh / max(d * d, 0.09);          // 역제곱 감쇠: E = I / d²
      if (real) {
        // 눈과 같은 쪽에서 온 빛은 반사, 반대쪽에서 온 빛은 천·샤막·리어 스크린만 비쳐 보인다
        float nl = dot(Np, l), thr = uScr.y < 0.99 ? uScr.y : 0.0;
        lit += rad * (nl >= 0.0 ? nl * min(uScr.x, 1.0) * gainAt(Np, l, eye) : -nl * thr);
        if (pbr) litS += rad * ggx(Np, V, l, rough, F0);
      } else if (pbr) { lit += rad * (0.08 + 0.92 * max(dot(Np, l), 0.0)); litS += rad * ggx(Np, V, l, rough, F0); }
      else lit += rad * (0.25 + 0.75 * abs(dot(N, l)));
    }
  }
  float amb = mix(1.0, uWork, uLit);
  if (real) { lit *= uReal.z; litS *= uReal.z; }   // 실제 밝기: 조명도 같은 기준 조도로
  vec3 lightCol = diff * lit * mix(0.25, 1.0, uReflect) + lit * 0.012 + litS;
  vec3 base0 = albedo * shade;     // 측정 화면(히트맵 등)은 항상 예전 음영
  vec3 col;

  if (uMode == 0) {
    col = base * 0.85 * amb + lightCol + tint * 0.32;
    if (cover > 1.5) {                                                           // 두 대 이상 겹치는 구간: 빗금
      float s = step(0.5, fract((vWorld.x + vWorld.y * 1.3 + vWorld.z) * 2.5));
      col = mix(col, vec3(1.0), 0.10 + 0.14 * s);
    }
  } else if (real) {
    // 실제 밝기: 모든 빛을 조도로 더한 뒤 반사율을 한 번만 곱한다. 작업등은 무대 바닥이 받는 조도를 1로 보고 면 방향에 따라 줄인다
    vec3 E = vec3(uRealAmb) + lit + realBounce(vWorld, Np);
    if (uMode == 1) {
      float wk = uReal.w * amb / 1.05;
      E += wk * (mix(0.20, 0.44, Np.y * 0.5 + 0.5) + 0.72 * max(dot(Np, L), 0.0) * sunV);
      glow += workS * wk;
    }
    col = rho * E + pattern + litS + glow;
    float pk = max(col.r, max(col.g, col.b));
    if (pk > 1.0) {                                                              // 모니터로 나타낼 수 없는 밝기: 색조를 지키고 자른다
      col /= pk;
      if (uClip > 0.5) col = mix(col, vec3(1.0, 0.0, 0.45), 0.75 * step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 12.0)));
    }
  } else if (uMode == 1) {
    // 영상이 맺힌 곳은 표면 자체의 밝기를 낮춘다(흰 막에서 영상의 어두운 부분이 회색으로 뜨지 않게)
    col = base * mix(0.30, 0.05, min(cover, 1.0)) * amb + lightCol + pattern * (0.55 + 0.45 * shade) + glow;
  } else if (uMode == 6) {
    // 무대 뷰: 객석 조명을 끈 공연 상태. 표면 고유색은 거의 꺼지고 투사 영상과 무대 앞쪽 조명(배우 높이까지)만 남는다
    // 조명을 하나라도 넣었으면 기본 정면 조명 대신 그 조명만 쓴다
    float key = max(dot(N, uStage.xyz), 0.0) * (1.0 - smoothstep(2.2, 3.4, vWorld.y - uStage.w));
    float ps = 0.7 + 0.3 * shade;
    if (uLit > 0.5 && uLCount > 0) col = albedo * 0.015 + lightCol + pattern * ps;
    else col = albedo * (0.02 + 0.38 * key) * mix(1.0, 0.12, min(cover, 1.0)) + pattern * ps;
    col += glow;
  } else if (uMode == 5) {
    col = px > 1e8 ? base0 * 0.28 : pow(turbo(px / max(uMaxPx, 1e-3)), vec3(2.2)) * (0.72 + 0.28 * shade);
  } else {
    float total = lux + uAmbient;
    vec3 dark = base0 * 0.28;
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
  if (pbr) col += uEmis * mix(vec3(1.0), texture(uEmisMap, muv).rgb, uUseEmis);
  col = mix(col, vec3(1.0, 0.78, 0.25), selEdge * 0.9 * uEdges);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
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
    uPEdge: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector4(1, 0.5, 0, 0)) },
    uPColor: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Color(1, 1, 1)) },
    uDepth: { value: Array.from({ length: MAX_PROJECTORS }, () => blankDepth) },
    uPattern: { value: null },
    uMode: { value: 0 },
    uFalloff: { value: 1 },
    uReal: { value: new THREE.Vector4(0, 300, 1, 1) }, uRealAmb: { value: 0 }, uClip: { value: 0 },
    uPBlack: { value: new Array(MAX_PROJECTORS).fill(0) },
    uLBN: { value: 0 },
    uLBPos: { value: Array.from({ length: MAX_LBOUNCE }, () => new THREE.Vector3()) },
    uLBNrm: { value: Array.from({ length: MAX_LBOUNCE }, () => new THREE.Vector4(0, 0, 1, 0)) },
    uLBCol: { value: Array.from({ length: MAX_LBOUNCE }, () => new THREE.Vector3()) },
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
    uLCone: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0.9, 0.95, 0, 1)) },
    uLCut: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(-9, 9, -9, 9)) },
    uLGobo: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uLShadow: { value: blankDepth },
    uSunPV: { value: new THREE.Matrix4() }, uSun: { value: blankDepth }, uSunOn: { value: 0 },
    uPbr: { value: 0 }, uTaps: { value: 8 }, uSoftR: { value: 2 },
    uScrim: { value: WHITE }, uScrimOn: { value: 0 },
    uBN: { value: 0 }, uBounce: { value: 1 },
    uBPos: { value: Array.from({ length: MAX_BOUNCE }, () => new THREE.Vector3()) },
    uBNrm: { value: Array.from({ length: MAX_BOUNCE }, () => new THREE.Vector4(0, 0, 1, 0)) },
    uBCol: { value: Array.from({ length: MAX_BOUNCE }, () => new THREE.Vector3()) },
    uRC: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector4()) },
    uRU: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector3(1, 0, 0)) },
    uRV: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector3(0, 1, 0)) },
    uRN: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector3(0, 0, 1)) },
    uRG: { value: Array.from({ length: MAX_PROJECTORS }, () => new THREE.Vector3(0, 1, 1)) },
    _blankDepth: blankDepth,
  };
}

const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
WHITE.needsUpdate = true;

const FLAT = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
FLAT.needsUpdate = true;

/**
 * opt.reflect: 투사·조명 반사율, opt.tri: 재질 무늬를 오브젝트 좌표에 입힐 때 1m당 반복 수,
 * opt.rough/metal: 거칠기·금속(0..1), opt.normalMap/normalScale, opt.orm(거칠기 G·금속 B 텍스처), opt.emissive/emissiveMap,
 * opt.cut: 알파 컷아웃 기준, opt.opacity: 1보다 작으면 반투명
 */
export function createSurfaceMaterial(shared, color = 0x8f949c, map = null, opt = {}) {
  const uvT = new THREE.Matrix3();
  if (map && !opt.tri) { map.updateMatrix(); uvT.copy(map.matrix); }
  const opacity = opt.opacity ?? 1;
  const uniforms = {
    uBase: { value: new THREE.Color(color) }, uMap: { value: map || WHITE }, uUseMap: { value: map ? 1 : 0 },
    uReflect: { value: opt.reflect ?? 1 }, uRho: { value: 1 }, uGain: { value: new THREE.Vector2(1, 0) }, uTri: { value: opt.tri || 0 }, uCut: { value: opt.cut || 0 },
    uOpacity: { value: opacity }, uUvT: { value: uvT }, uScr: { value: new THREE.Vector2(1, 1) },
    uRough: { value: opt.rough ?? 0.8 }, uMetal: { value: opt.metal ?? 0 },
    uEmis: { value: new THREE.Color(opt.emissive ?? 0x000000) },
    uNormalMap: { value: opt.normalMap || FLAT }, uUseNormal: { value: opt.normalMap ? (opt.normalScale ?? 1) : 0 },
    uOrmMap: { value: opt.orm || WHITE }, uUseOrm: { value: opt.orm ? 1 : 0 },
    uEmisMap: { value: opt.emissiveMap || WHITE }, uUseEmis: { value: opt.emissiveMap ? 1 : 0 },
  };
  for (const k of Object.keys(shared)) if (k[0] !== '_') uniforms[k] = shared[k];
  const blend = opt.blend || opacity < 1;
  return new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide, transparent: blend, depthWrite: !blend });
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
