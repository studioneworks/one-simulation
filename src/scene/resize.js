// 크기 기즈모(R): 무엇을 어떤 축으로 키울 수 있는지와, 끌어 늘린 배율을 저장할 값으로 바꾸는 계산.
// 치수(m)가 있는 것은 size를, 가져온 모델·건물·배우는 scale 하나를 바꾼다. 저장 형식은 예전 그대로다.
import { LOOKS } from './actor.js';

const MIN = 0.1, MAX = 2000;   // size 한 변의 한계(m)
const KINDS = {
  // axes: 손잡이를 보여 줄 축. size의 순서와 같다(평면도·바닥의 둘째 값은 깊이라 Z)
  box: { axes: 'XYZ', size: true },
  plane: { axes: 'XY', size: true },
  ground: { axes: 'XZ', size: true },
  image: { axes: 'XZ', size: true, uniform: true },   // 평면도는 비율이 틀어지면 축척이 깨진다
  model: { axes: 'XYZ', uniform: true },
  'sample-building': { axes: 'XYZ', uniform: true },
  actor: { axes: 'XYZ', uniform: true },
};
export const resizeKind = (o) => KINDS[o?.type] || null;

/** 선택한 것의 크기를 바꿀 수 없으면 그 이유(사람이 읽는 말), 바꿀 수 있으면 null */
export function resizeBlocked(kind, o) {
  if (kind === 'projector') return '프로젝터는 실제 장비 치수라 크기를 바꿀 수 없습니다. 화면 크기는 거리나 투사비로 조절하세요.';
  if (kind === 'light') return '조명은 크기를 바꿀 수 없습니다. 비추는 넓이는 빔 각도로 조절하세요.';
  if (o?.type === 'venue') return '극장은 도면 치수라 크기 기즈모를 쓰지 않습니다.';
  return resizeKind(o) ? null : '이 항목은 크기를 바꿀 수 없습니다.';
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** 배우 모델의 배율 1일 때 키(cm) */
export const actorHeight = (o) => (LOOKS.find((l) => l.id === o.look)?.body === 'f' ? 164 : 172);

/**
 * 끌기 시작할 때의 값 start({ type, look, size, scale })와 축별 배율 f([x, y, z]), 잡은 손잡이 handle('X', 'XY', 'XYZ'…)로 새 값을 만든다.
 * 잡지 않은 축의 값은 건드리지 않는다. 스크린의 XY, 바닥의 XZ, 박스의 XYZ 손잡이는 비율을 지킨다. snap(m)은 실제 길이에 맞춘다.
 */
export function resized(start, f, handle, snap = 0) {
  const K = resizeKind(start), sc = start.scale || 1;
  const held = [...handle].filter((a) => K.axes.includes(a));
  const factor = (a) => f['XYZ'.indexOf(a)];
  // 비율을 지킬 때는 가장 많이 끈 축을 따른다
  const lead = held.reduce((m, a) => (Math.abs(factor(a) - 1) > Math.abs(factor(m) - 1) ? a : m), held[0]);
  if (!K.size) {
    const k = Math.max(factor(lead), 1e-3);
    if (start.type === 'actor') { const h = actorHeight(start); return { scale: +(clamp(Math.round(sc * k * h), 100, 220) / h).toFixed(3) }; }
    return { scale: clamp(+(sc * k).toPrecision(4), 1e-4, 1e4) };
  }
  const size = [...start.size];
  const fit = (i, k) => {
    const m = size[i] * sc * k, step = snap || 0.01;   // 스냅이 꺼져 있어도 1cm 단위로 떨어지게
    return +clamp(Math.round(m / step) * step / sc, Math.min(MIN, size[i]), MAX).toFixed(3);
  };
  if (K.uniform || held.length === K.axes.length) {
    const i = K.axes.indexOf(lead);
    let k = fit(i, factor(lead)) / size[i];
    // 어느 변도 한계를 넘지 않게 배율 자체를 줄인다(변마다 자르면 비율이 틀어진다)
    k = clamp(k, Math.max(...start.size.map((v) => Math.min(MIN, v) / v)), Math.min(...start.size.map((v) => MAX / v)));
    return { size: start.size.map((v) => +(v * k).toFixed(3)) };
  }
  for (const a of held) { const i = K.axes.indexOf(a); size[i] = fit(i, factor(a)); }
  return { size };
}
