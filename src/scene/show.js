// 씬(큐)별 키프레임. project.scenes = [{ id, name, move, hold, ease, keys: { 요소 id: 키 } }]
// 키는 그 요소의 "씬마다 달라질 수 있는 값" 묶음이다. 어떤 씬에 키가 없으면 앞 씬의 키를 그대로 따르고(트래킹),
// 앞에 키가 하나도 없으면 가장 가까운 뒤 씬의 키를 쓴다. 키가 아예 없는 요소는 모든 씬에서 같은 값(고정)이다.
// 재생: 씬 i로 넘어갈 때 요소마다 timing[id] = { delay, dur }(없으면 0초 출발, move초 동안)으로 앞 씬 값에서 보간하고,
// 가장 늦은 요소가 도착하면 hold초 머문다. 첫 씬은 시작 상태라 이동이 없다.

const KEY_PROPS = {
  object: ['pos', 'rot', 'visible'],
  actor: ['pos', 'rot', 'visible', 'pose'],
  projector: ['pos', 'rot', 'visible', 'brightness', 'source'],
  light: ['pos', 'rot', 'visible', 'intensity', 'color', 'angle'],
};
export const KEY_LABEL = {
  object: '위치 · 회전 · 표시', actor: '위치 · 회전 · 자세 · 표시',
  projector: '위치 · 회전 · 밝기 · 입력 영상 · 표시', light: '위치 · 방향 · 밝기 · 색 · 빔 각도 · 표시',
};

/** 프로젝트 안의 키를 잡을 수 있는 모든 요소: [{ id, kind, sel, el }] (sel = 선택에 쓰는 종류) */
export function elements(project) {
  return [
    ...project.objects.filter((o) => o.type !== 'ground').map((el) => ({ id: el.id, kind: el.type === 'actor' ? 'actor' : 'object', sel: 'object', el })),
    ...project.projectors.map((el) => ({ id: el.id, kind: 'projector', sel: 'projector', el })),
    ...(project.lights || []).map((el) => ({ id: el.id, kind: 'light', sel: 'light', el })),
  ];
}
const clone = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
/** 요소의 지금 값을 키로 */
export function snap(kind, el) {
  const k = {};
  for (const p of KEY_PROPS[kind]) {
    if (p === 'visible') k.visible = el.visible !== false;
    else if (p === 'source') { if (el.source) k.source = clone(el.source); }
    else k[p] = clone(el[p]);
  }
  return k;
}
export const sameKey = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** 키를 요소에 적용 */
export function applyKey(kind, el, key) {
  for (const p of KEY_PROPS[kind]) {
    if (p === 'source') { if (key.source) el.source = clone(key.source); else { delete el.source; delete el.crop; } }
    else if (key[p] !== undefined) el[p] = clone(key[p]);
  }
}
export const hasTrack = (project, id) => (project.scenes || []).some((s) => s.keys[id]);
/** 씬 idx에서 요소 id가 갖는 키(없으면 null = 고정 요소) */
export function keyAt(scenes, idx, id) {
  for (let i = idx; i >= 0; i--) if (scenes[i].keys[id]) return scenes[i].keys[id];
  for (let i = idx + 1; i < scenes.length; i++) if (scenes[i].keys[id]) return scenes[i].keys[id];
  return null;
}

const lerp = (a, b, t) => a + (b - a) * t;
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
function mix(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const k = { ...b };
  for (const p of ['pos', 'rot']) k[p] = a[p].map((v, i) => +lerp(v, b[p][i], t).toFixed(4));
  for (const p of ['brightness', 'intensity', 'angle']) if (typeof a[p] === 'number' && typeof b[p] === 'number') k[p] = lerp(a[p], b[p], t);
  if (a.color && b.color) { const x = hex(a.color), y = hex(b.color); k.color = '#' + x.map((v, i) => Math.round(lerp(v, y[i], t)).toString(16).padStart(2, '0')).join(''); }
  k.visible = a.visible || b.visible;   // 나타나는 것은 움직이기 시작할 때, 사라지는 것은 다 움직인 뒤에
  return k;                             // 자세·입력 영상은 움직이기 시작할 때 바뀐다
}

/**
 * 씬 i에서 실제로 값이 바뀌는 요소 id 목록(앞 씬과 다른 키가 있는 요소). 첫 씬은 시작 상태라 빈 목록.
 */
export function changedIds(scenes, i) {
  if (i <= 0 || !scenes[i]) return [];
  return Object.keys(scenes[i].keys).filter((id) => {
    const a = keyAt(scenes, i - 1, id);
    return a && !sameKey(a, scenes[i].keys[id]);
  });
}
/** 바뀐 값의 이름들(사람이 읽는 말) */
const PROP_LABEL = { pos: '위치', rot: '방향', visible: '표시', pose: '자세', brightness: '밝기', source: '입력 영상', intensity: '밝기', color: '색', angle: '빔 각도' };
export function changedProps(scenes, i, id) {
  const a = keyAt(scenes, i - 1, id), b = scenes[i]?.keys[id];
  if (!a || !b) return [];
  return [...new Set(Object.keys({ ...a, ...b }).filter((p) => JSON.stringify(a[p]) !== JSON.stringify(b[p])).map((p) => PROP_LABEL[p] || p))];
}
/**
 * 씬 i로 넘어갈 때 요소 id가 언제 출발해서(delay) 몇 초 동안(dur) 움직이는지.
 * 따로 정하지 않은 요소는 0초에 출발해 씬의 기본 이동 시간(move) 동안 움직인다.
 */
export function timingOf(scene, id) {
  const t = scene.timing?.[id];
  return { delay: t ? t.delay : 0, dur: t ? t.dur : scene.move, ease: t?.ease || scene.ease || 'smooth', custom: !!t };
}
/** 씬 i로 넘어가는 데 걸리는 전체 시간 = 가장 늦게 끝나는 요소의 끝. 바뀌는 요소가 없으면 기본 이동 시간 */
export function transLength(scenes, i) {
  if (i <= 0) return 0;
  const s = scenes[i], ids = changedIds(scenes, i);
  if (!ids.length) return s.move;
  return Math.max(...ids.map((id) => { const t = timingOf(s, id); return t.delay + t.dur; }));
}

/** 전체 길이(초)와 씬별 [이동 시작, 도착, 끝] 시각 */
export function timeline(scenes) {
  let t = 0;
  const marks = scenes.map((s, i) => {
    const start = t, arrive = start + transLength(scenes, i);
    t = arrive + s.hold;
    return { start, arrive, end: t };
  });
  return { total: t, marks };
}
/** 시각 t가 어느 씬의 어디쯤인지: { i, s }(s = 씬 i로 넘어가기 시작한 뒤 흐른 초. 다 넘어왔으면 Infinity) */
export function locate(scenes, t) {
  const { total, marks } = timeline(scenes);
  t = Math.max(0, Math.min(total, t));
  let i = marks.findIndex((m) => t < m.end);
  if (i < 0) i = scenes.length - 1;
  const m = marks[i];
  return { i, s: t >= m.arrive ? Infinity : t - m.start };
}
/** 움직임 모양: smooth 부드럽게 출발·도착, in 천천히 출발, out 천천히 도착, linear 일정한 속도 */
export const EASES = [['smooth', '부드럽게'], ['out', '천천히 도착'], ['in', '천천히 출발'], ['linear', '일정한 속도']];
const ease = (k, how) => (how === 'linear' ? k : how === 'in' ? k * k : how === 'out' ? 1 - (1 - k) * (1 - k) : k * k * (3 - 2 * k));
/** 씬 i로 넘어가기 시작한 지 s초 된 상태를 프로젝트에 적용. 바뀐 요소 [{ id, kind, sel }]를 돌려준다 */
export function applyAt(project, i, s = Infinity) {
  const scenes = project.scenes || [], out = [];
  if (!scenes.length) return out;
  const sc = scenes[i];
  for (const e of elements(project)) {
    const b = keyAt(scenes, i, e.id);
    if (!b) continue;
    let next = b;
    if (i > 0 && s < Infinity && sc.keys[e.id]) {
      const a = keyAt(scenes, i - 1, e.id), t = timingOf(sc, e.id);
      const k = t.dur > 0 ? Math.max(0, Math.min(1, (s - t.delay) / t.dur)) : (s >= t.delay ? 1 : 0);
      next = mix(a, b, ease(k, t.ease));
    }
    if (!sameKey(snap(e.kind, e.el), next)) { applyKey(e.kind, e.el, next); out.push(e); }
  }
  return out;
}
/** 요소를 지웠을 때 그 요소의 키도 지운다 */
export function dropKeys(project, id) {
  for (const s of project.scenes || []) { delete s.keys[id]; if (s.timing) delete s.timing[id]; }
}
