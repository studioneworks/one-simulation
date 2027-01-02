// 프로젝트 저장소: 메타/본문은 localStorage, 가져온 3D 모델 파일은 IndexedDB
import { MODELS, getModel, getLens, shiftRange, setCustomModels, getCustomSpecs, PIC_MODES, PIC_MODE_DEFAULT, EDGE_DEFAULT } from './data/projectors.js';
import { DESKTOP, desk } from './desktop.js';
import { VENUES } from './scene/venues.js';
import { MATERIALS } from './scene/materials.js';
import { POSES, LOOKS } from './scene/actor.js';
import { SCREENS } from './scene/screens.js';
import { LIGHT_TYPES, MAX_LIGHTS, GOBOS, WHITE_LUX, CONTRAST } from './scene/lights.js';

const INDEX_KEY = 'beamplot.index';
const P_KEY = (id) => `beamplot.p.${id}`;
const mem = new Map(); // 스토리지가 막힌 환경(시크릿 창 등)용 폴백

const ls = {
  get(k) { try { const v = localStorage.getItem(k); return v ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; } },
  set(k, v) { mem.set(k, v); try { localStorage.setItem(k, v); return true; } catch { return false; /* 메모리에만 유지 */ } },
  del(k) { mem.delete(k); try { localStorage.removeItem(k); } catch { /* noop */ } },
};

export const uid = () => Math.random().toString(36).slice(2, 10);
export const PROJECTOR_COLORS = ['#ffb020', '#3ec5ff', '#ff5d8f', '#7be07b', '#b48cff', '#ff8a3d', '#40e0c0', '#f4e04d'];

export function listProjects() {
  if (DESKTOP) return desk.index();
  return browserIndex();
}
function browserIndex() {
  try { return JSON.parse(ls.get(INDEX_KEY) || '[]'); } catch { return []; }
}
export function loadProject(id) {
  try { const raw = JSON.parse(ls.get(P_KEY(id)) || 'null'); return raw ? sanitizeProject(raw, { keepId: true }) : null; } catch { return null; }
}
/** 브라우저 저장소에 기록. 용량 초과·차단 등으로 실패하면 false */
export function saveProject(p, thumb) {
  p.updated = Date.now();
  if (DESKTOP) {   // 맥 앱: 프로젝트 폴더의 .onesim 파일이 원본, localStorage는 작업 사본만
    ls.set(P_KEY(p.id), JSON.stringify(p));
    desk.queue(p, thumb);
    return true;
  }
  const prev = browserIndex().find((e) => e.id === p.id);
  const idx = browserIndex().filter((e) => e.id !== p.id);
  idx.unshift({ id: p.id, name: p.name, updated: p.updated, projectors: p.projectors.length, thumb: thumb || prev?.thumb || null });
  const a = ls.set(P_KEY(p.id), JSON.stringify(p));
  let b = ls.set(INDEX_KEY, JSON.stringify(idx));
  if (!b) {   // 썸네일 때문에 용량이 찼을 수 있으니 썸네일 없이 한 번 더
    for (const e of idx) e.thumb = null;
    b = ls.set(INDEX_KEY, JSON.stringify(idx));
  }
  return a && b;
}
/** 브라우저가 저장 공간을 임의로 비우지 않도록 요청(지원 브라우저만) */
export function requestPersistence() {
  try { navigator.storage?.persist?.().catch(() => {}); } catch { /* noop */ }
}
export function deleteProject(id) {
  const p = loadProject(id);
  ls.del(P_KEY(id));
  if (DESKTOP) desk.remove(id).catch(() => {});
  else ls.set(INDEX_KEY, JSON.stringify(browserIndex().filter((e) => e.id !== id)));
  for (const o of p?.objects || []) if (o.modelKey) idbDel(o.modelKey);
}

export function newProjector(project, patch = {}) {
  const n = project.projectors.length;
  const model = getModel(patch.modelId || MODELS[0].id);
  const lens = getLens(model, patch.lensId);
  const sr = shiftRange(model, lens);
  const fit = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
  if (patch.shiftV != null) patch.shiftV = fit(patch.shiftV, sr.v);
  if (patch.shiftH != null) patch.shiftH = fit(patch.shiftH, sr.h);
  return {
    id: uid(),
    name: `프로젝터 ${n + 1}`,
    modelId: model.id,
    lensId: lens.id,
    tr: lens.digitalZoom ? lens.tr[0] : +(lens.tr[0] + (lens.tr[1] - lens.tr[0]) * 0.35).toFixed(3),
    shiftV: fit(0, sr.v), shiftH: fit(0, sr.h),
    pos: [0, 1.5, 22], rot: [0, 0, 0], // rot: [틸트(x), 팬(y), 롤(z)] 도 단위
    brightness: 100,
    edge: EDGE_DEFAULT, picMode: PIC_MODE_DEFAULT, hours: 0,   // 실제 광량 손실: 주변부 밝기, 화질 모드, 광원 사용 시간
    color: PROJECTOR_COLORS[n % PROJECTOR_COLORS.length],
    visible: true,
    ...patch,
  };
}

/** 새 조명. type: spot(스팟) | wash(워시) | moving(무빙) */
export function newLight(project, type = 'spot', patch = {}) {
  const t = LIGHT_TYPES[type] || LIGHT_TYPES.spot, n = (project.lights || []).length;
  return {
    id: uid(), type: LIGHT_TYPES[type] ? type : 'spot', name: `${t.name} ${(project.lights || []).filter((l) => l.type === type).length + 1}`,
    pos: [-4 + (n % 5) * 2, 7, 4], rot: [-55, 0, 0],   // rot: [틸트, 팬, 롤] 도 단위. 틸트 −90이 바로 아래
    color: '#ffffff', intensity: 100, lm: t.lm, angle: t.angle, soft: t.soft, shadow: true, beam: t.beam, visible: true,
    ...patch,
  };
}

export function blankProject(name = '새 프로젝트') {
  return {
    id: uid(), name, created: Date.now(), updated: Date.now(), version: 1,
    objects: [{ id: uid(), type: 'ground', name: '바닥', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, size: [80, 80], visible: true }],
    projectors: [],
    settings: { mode: 'layout', maxLux: null, target: null, devRange: 50, ambient: 0, showPoints: true, showLux: true, falloff: true, real: true },
  };
}

export function sampleProject() {
  const p = blankProject('샘플 씬 · 파사드 맵핑');
  p.objects.push({ id: uid(), type: 'sample-building', name: '샘플 건물', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  const mk = (name, x, shiftV) => newProjector(p, {
    name, modelId: 'epson-eb-pq2220b', lensId: 'ELPLW08', tr: 0.9, pos: [x, 1.6, 20], rot: [0, 0, 0], shiftV,
  });
  p.projectors.push(mk('프로젝터 1', -5.5, 50));
  p.projectors.push(mk('프로젝터 2', 5.5, 50));
  p.settings.mode = 'absolute';
  return p;
}

/** 극장 프로젝트: 도면에서 옮긴 무대 + 배경막 + 도면 위치의 프로젝터. scripts/make-venue-project.mjs가 projects/*.onesim 파일로 만든다 */
export function venueProject(key = 'arabian-2026') {
  const v = VENUES[key] || VENUES['arabian-2026'];
  const p = blankProject(v.name);
  p.objects[0].size = [60, 60];
  p.objects[0].pos = [0, -1.3, 0];   // 바깥 바닥은 객석 바닥보다 아래로
  p.objects.push({ id: uid(), type: 'venue', venue: key, name: '극장 (무대·막·배튼·객석)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  p.objects.push({ id: uid(), type: 'venue', venue: 'arabian-2026-band', name: VENUES['arabian-2026-band'].name, pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  p.objects.push({ id: uid(), type: 'venue', venue: 'arabian-2026-people', name: VENUES['arabian-2026-people'].name, pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  // 흰 배경막(W.CYC, 46번 배튼)이 투사면. 폭은 평면도의 파이프 길이 19m. 검은 배경막(45번)은 걷힌 상태로 보고 넣지 않음
  p.objects.push({ id: uid(), type: 'plane', name: 'W.CYC 흰 배경막 (46번)', size: [19, 9], pos: [0, 0, -11.87], rot: [0, 0, 0], scale: 1, visible: true, color: '#e9e7e1' });
  // 도면의 "프로젝트 [SETBATTEN02]": Set 2(9번 배튼) 아래, 단면도의 광선 출발점(렌즈) 높이 6.71m, z −1.83. 무대 안쪽 배경막을 향함
  p.projectors.push(newProjector(p, {
    name: 'Set 2 프로젝터', modelId: 'epson-eb-l1755u', lensId: 'ELPLU04', tr: 0.77, shiftV: 32,
    pos: [0, 6.71, -1.83], rot: [0, 0, 0], mount: { type: 'ceiling', pole: 0.7 },
  }));
  p.views = [
    { id: uid(), name: '객석 중앙 (K열)', pos: [0, 2.75, 13.3], target: [0, 3.4, -12] },   // K열 가운데에 앉은 눈높이(단 윗면 1.56 + 1.2)
    { id: uid(), name: '객석 오른쪽 위', pos: [13, 11, 12], target: [0, 3, -6] },
    { id: uid(), name: '위에서', pos: [0, 34, -2], target: [0, 0, -3] },
    { id: uid(), name: '무대 가까이', pos: [-5, 4.5, 4.5], target: [0.5, 0.6, -4.5] },
    { id: uid(), name: '무대에서 본 객석', pos: [5.5, 5.5, 1], target: [-2, 0.3, 13] },
  ];
  p.report = { show: '2026 아라비안 나이트 리딩 공연', venue: v.name, notes: '보유 장비: Epson EB-L1755U, 렌즈 ELPLM15(1.57–2.56:1), ELPLU04(0.64–0.77:1).\n극장 모델은 도면(1125) DWF의 단면도·평면도 좌표에서 옮김. 좌석은 평면도대로 B–S열 646석. 배튼 높이와 머리막2–4 하단 높이는 도면에 치수가 없어 가정값.' };
  p.settings.mode = 'absolute';
  p.settings.maxLux = 150;   // 배경막 조도(약 130 lx)에 맞춘 눈금. 자동이면 렌즈 바로 앞 막 아랫단이 최대값을 끌어올려 배경막 영상이 어둡게 보임
  return p;
}

/** 서울씨어터 101: 블랙박스 극장(객석 단·갤러리·캣워크·배튼) + 옆벽 + 도면의 스크린과 프로젝터 자리. 좌표 기준은 venues.js의 SEOUL101 */
export function seoul101Project() {
  const p = blankProject('서울씨어터 101');
  p.objects[0].size = [40, 40];
  p.objects[0].pos = [0, -0.2, 0];
  p.objects.push({ id: uid(), type: 'venue', venue: 'seoul-theater-101', name: '극장 (객석 단·갤러리·캣워크·배튼)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  // 옆벽: 투사면으로 쓸 수 있고, 밖에서 들여다볼 때는 끌 수 있게 평면 오브젝트로 둔다(높이는 천장 슬래브 아래 7.7m)
  p.objects.push({ id: uid(), type: 'plane', name: '왼쪽 벽', size: [19.43, 7.7], pos: [-6.2, 0, 1.33], rot: [0, 90, 0], scale: 1, visible: true, color: '#26272b' });
  p.objects.push({ id: uid(), type: 'plane', name: '오른쪽 벽', size: [19.43, 7.7], pos: [6.68, 0, 1.33], rot: [0, -90, 0], scale: 1, visible: false, color: '#26272b' });
  // 스크린: 평면도 위치(SUS3와 S4 사이, z −6.9)·폭 5.8m. 높이와 바닥에서 띄운 높이는 도면에 없어 16:10, 아랫단 1.2m로 가정
  p.objects.push({ id: uid(), type: 'plane', name: '스크린 5.8m (높이 가정)', size: [5.8, 3.625], pos: [0, 1.2, -6.9], rot: [0, 0, 0], scale: 1, visible: true, color: '#ecebe6' });
  // 평면도의 "projector": 객석 가운데 통로, 7번째 단(뒤에서, 단 높이 1.0m) 위. 받침대(높이 1.3m, 렌즈 약 2.4m)는 가정. 1.0m 받침대면 바로 앞 줄 관객 머리가 빛을 가림
  p.objects.push({ id: uid(), type: 'box', name: '프로젝터 받침대 (높이 가정)', size: [0.7, 1.3, 0.7], pos: [0.18, 1.0, 2.865], rot: [0, 0, 0], scale: 1, visible: true, color: '#3a3d42' });
  p.projectors.push(newProjector(p, {
    name: '객석 프로젝터', modelId: 'epson-eb-l1755u', lensId: 'ELPLM15', tr: 1.69, shiftV: 17,
    pos: [0.18, 2.4, 2.865], rot: [0, 0, 0],
  }));
  p.views = [
    { id: uid(), name: '객석 가운데 (뒤에서 4번째 줄)', pos: [-2.05, 1.75 + 1.15, 5.85], target: [0, 2.2, -8] },
    { id: uid(), name: '객석 맨 앞', pos: [-2.0, 0.25 + 1.15, 0.6], target: [0, 2.6, -8] },
    { id: uid(), name: '갤러리 오른쪽', pos: [5.6, 4.6, 6], target: [-1, 1.5, -5] },
    { id: uid(), name: '위에서', pos: [0, 30, 1.5], target: [0, 0, 1.3] },
    { id: uid(), name: '무대에서 본 객석', pos: [3, 2.5, -6.5], target: [-1, 1.5, 6] },
    { id: uid(), name: '밖에서 비스듬히', pos: [17, 12, 14], target: [0, 2, 0] },
  ];
  p.report = { venue: '서울씨어터 101', notes: '극장 모델은 무대기계장치 평면도(MS-053)·단면도(MS-052) DWG 좌표에서 옮김. 객석은 접이식 단 10줄 × 15석(150석) + 휠체어석 4·동반석 4, 펼친 상태.\n가정값: 스크린 높이(16:10)와 아랫단 높이 1.2m, 프로젝터 받침대 높이·기종(보유 장비 EB-L1755U + ELPLM15), 배튼 높이(단면도에 그려진 위치). 배튼은 전동이라 실제 높이는 바뀜.' };
  p.settings.mode = 'absolute';
  return p;
}

/** 서울씨어터 202: 프로시니엄 극장(무대탑·옆무대·뒷무대·객석 11줄 202석). 좌표 기준은 venues.js의 SEOUL202 */
export function seoul202Project() {
  const p = blankProject('서울씨어터 202');
  p.objects[0].size = [50, 50];
  p.objects[0].pos = [0, -0.9, 0];
  p.objects.push({ id: uid(), type: 'venue', venue: 'seoul-theater-202', name: '극장 (무대탑·배튼·갤러리·객석)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  // 극장 보유 백막(13 × 6m, 기술정보 PDF). 어느 배튼에 거는지는 공연마다 달라 S15(z −6.04)에 걸린 예시로 둔다
  p.objects.push({ id: uid(), type: 'plane', name: '백막 13×6m (S15에 건 예시)', size: [13, 6], pos: [0, 0, -6.06], rot: [0, 0, 0], scale: 1, visible: true, color: '#ecebe6' });
  // 프로젝터 자리는 도면에 없다. 객석 맨 뒤(11열 뒤) 가운데에 둔 예시
  p.projectors.push(newProjector(p, {
    name: '객석 뒤 프로젝터 (예시 위치)', modelId: 'epson-eb-l1755u', lensId: 'ELPLM15', tr: 2.1, shiftV: 0,
    pos: [0, 5.4, 12.8], rot: [-6, 0, 0],
  }));
  p.views = [
    { id: uid(), name: '객석 가운데 (6열)', pos: [0.5, 1.7 + 1.15, 7.6], target: [0, 2.5, -6] },
    { id: uid(), name: '객석 맨 앞 (1열)', pos: [2.0, -0.6 + 1.15, 3.2], target: [0, 2.8, -6] },
    { id: uid(), name: '객석 맨 뒤 (11열)', pos: [3.0, 4.0 + 1.15, 12.2], target: [0, 2, -6] },
    { id: uid(), name: '위에서', pos: [0, 36, 2], target: [0, 0, 1.5] },
    { id: uid(), name: '무대에서 본 객석', pos: [2.5, 2.5, -3], target: [-0.5, 2, 10] },
    { id: uid(), name: '밖에서 비스듬히', pos: [34, 26, 30], target: [0, 3, 0] },
  ];
  p.report = { venue: '서울씨어터 202', notes: '극장 모델은 서울연극창작센터가 공개한 무대기계장치 평면도(MS-004-1)·단면도(MS-003) DWG와 극장기술정보 PDF에서 옮김. 객석 11줄 202석(휠체어석 3 별도), 단 높이는 단면도 값.\n가정값: 백막 위치(S15), 프로젝터 위치·기종(도면에 없음), 옆무대 깊이·뒷무대 폭, 객석 위 걸이대 높이 6.8m, 배튼 높이(상한 12.5m에 올린 상태). 배튼은 전동이라 실제 높이는 바뀜.' };
  p.settings.mode = 'absolute';
  return p;
}

/** 연희예술극장: 가변형 평무대 공간(층고 4.9m, 조명 파이프 19개). 좌표 기준은 venues.js의 YEONHEE */
export function yeonheeProject() {
  const p = blankProject('연희예술극장');
  p.objects[0].size = [50, 50];
  p.objects[0].pos = [0, -0.25, 0];
  p.objects.push({ id: uid(), type: 'venue', venue: 'yeonhee-art-theater', name: '극장 (벽·기둥·조명 파이프)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  // 큰 방 왼쪽 끝 벽(도면 x 12196, 폭 약 7.4m)을 투사면 예시로 둔다. 벽 바로 앞 0.02m
  p.objects.push({ id: uid(), type: 'plane', name: '끝벽 투사면 (예시)', size: [7.0, 4.0], pos: [-2.0, 0.4, -5.42], rot: [0, 0, 0], scale: 1, visible: true, color: '#e4e2dc' });
  p.projectors.push(newProjector(p, {
    name: '프로젝터 (예시 위치)', modelId: 'epson-eb-l1755u', lensId: 'ELPLM15', tr: 1.6, shiftV: 0,
    pos: [-2.0, 2.6, 5.0], rot: [-2, 0, 0],
  }));
  p.views = [
    { id: uid(), name: '조정실 쪽에서', pos: [-1.5, 1.6, 4.5], target: [-1.5, 1.6, -5] },
    { id: uid(), name: '위에서', pos: [3, 32, 1], target: [3, 0, 1] },
    { id: uid(), name: '밖에서 비스듬히', pos: [-16, 13, 15], target: [2, 1.5, 0] },
  ];
  p.report = { venue: '연희예술극장', notes: '극장 모델은 연희예술극장이 공유한 도면(소극장 협회, 2022-10-09) DWG의 평면도·측면도·회로도에서 옮김. 층고 4.9m, 조명 파이프 높이 4.139m.\n관객 방향은 고정 객석이 없어 조정실 쪽에 앉는다고 둠(카탈로그 21쪽 사진과 맞음, 덧마루 객석 80석). 가정값:, 투사면·프로젝터 위치(예시), 분장실 칸막이 높이 2.4m. 측면도의 2.479m 높이 2층 바닥은 위치가 불분명해 넣지 않음.' };
  p.settings.mode = 'absolute';
  return p;
}

export function bogwangProject() {
  const p = blankProject('보광극장');
  p.objects[0].size = [40, 40];
  p.objects[0].pos = [0, -0.25, 0];
  p.objects.push({ id: uid(), type: 'venue', venue: 'bogwang-theater', name: '극장 (벽·객석 단·조명 파이프)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  // 무대 끝벽(폭 4.8m)을 투사면 예시로 둔다. 천장이 2.5m라 화면 높이는 2.2m까지
  p.objects.push({ id: uid(), type: 'plane', name: '끝벽 투사면 (예시)', size: [4.4, 2.2], pos: [0, 0.15, -8.98], rot: [0, 0, 0], scale: 1, visible: true, color: '#e4e2dc' });
  // 극장 보유 장비: 옵토마 UHD35+(렌즈 고정, 시프트 없음, 오프셋 105%). 천장에 뒤집어 달면 화면이 렌즈 아래로 내려온다.
  // 바닥에 닿지 않는 가장 큰 화면을 얻으려면 끝벽에서 약 5.5m(무대 쪽 셋째 파이프, z −3.53)에 건다: 폭 약 3.6m.
  p.projectors.push(newProjector(p, {
    name: '옵토마 UHD35+ (극장 보유, 무대 위 파이프)', modelId: 'optoma-uhd35p', lensId: '내장 줌 렌즈', tr: 1.52,
    pos: [0, 2.15, -3.53], rot: [0, 0, 0], mount: { type: 'ceiling', pole: 0.2 },
  }));
  // 지원님 장비: Epson EB-L730U(꺼 둠). 시프트가 있어 객석 앞 파이프에서 끝벽까지 쏠 수 있다.
  p.projectors.push(newProjector(p, {
    name: 'Epson EB-L730U (지원님 장비, 객석 앞 파이프)', modelId: 'epson-eb-l730u', lensId: '내장 줌 렌즈', tr: 2.2, shiftV: 40,
    pos: [0, 2.15, -0.67], rot: [0, 0, 0], mount: { type: 'ceiling', pole: 0.2 }, visible: false,
  }));
  p.views = [
    { id: uid(), name: '가운데 줄', pos: [-0.3, 1.25, 2.6], target: [0, 1.1, -9] },
    { id: uid(), name: '위에서', pos: [0.5, 24, -2], target: [0.5, 0, -2.2] },
    { id: uid(), name: '밖에서 비스듬히', pos: [-12, 10, 9], target: [0.5, 1, -2.5] },
  ];
  p.report = { venue: '보광극장', notes: '극장 모델은 보광극장 홈페이지 기술자료(https://bktheater.com/posts/1)의 무대 평면도·조명 도면 그림에서 옮김. 두 그림은 축척이 정확하지 않아 적힌 치수를 먼저 쓰고, 조명 파이프 위치는 조명 도면에서 잼(±0.2m 안팎).\n가정값: 객석 단 높이(한 칸 0.22m), 파이프 높이 2.35m, 천장 보 깊이 0.25m, 투사면·프로젝터 위치. 프로젝터는 극장 보유 옵토마 UHD35+(켜짐)와 Epson EB-L730U(꺼짐) 두 대이고 실제 설치 위치·렌즈 높이는 극장에 확인 필요. 평면도의 객석 폭 4,500은 옆 치수와 맞지 않아 4.1m로 둠.' };
  p.settings.mode = 'absolute';
  return p;
}

export function arkoSmallProject() {
  const p = blankProject('아르코예술극장 소극장');
  p.objects[0].size = [50, 50];
  p.objects[0].pos = [0, -0.25, 0];
  p.objects.push({ id: uid(), type: 'venue', venue: 'arko-small', name: '극장 (벽·그리드·객석 영역)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  p.objects.push({ id: uid(), type: 'plane', name: '무대 뒤 벽 투사면 (예시)', size: [8.0, 4.5], pos: [0, 0.2, -10.01], rot: [0, 0, 0], scale: 1, visible: true, color: '#e4e2dc' });
  p.projectors.push(newProjector(p, {
    name: '프로젝터 (예시 위치)', modelId: 'epson-eb-l1755u', lensId: 'ELPLM15', tr: 1.7, shiftV: 0,
    pos: [0, 4.4, 3.5], rot: [-7, 0, 0],
  }));
  p.views = [
    { id: uid(), name: '객석 가운데', pos: [-0.7, 1.2, 2.6], target: [0, 2, -10] },
    { id: uid(), name: '위에서', pos: [0, 30, -2], target: [0, 0, -2.3] },
    { id: uid(), name: '밖에서 비스듬히', pos: [-18, 15, 16], target: [0, 1.5, -2.5] },
  ];
  p.report = { venue: '아르코예술극장 소극장', notes: '극장 모델은 아르코예술극장 공연장 누리집의 소극장 무대 평면도·단면도 DWG에서 옮김. 높이 4.9m, 그리드 칸 0.55m(파이프 간격 0.603m).\n도면에 없는 것: 객석 단의 줄 수와 높이(영역만 표시), 조명 발코니 위치. 가정값: 그리드 높이 4.85m, 투사면·프로젝터 위치(예시).' };
  p.settings.mode = 'absolute';
  return p;
}

export function daehakroSmallProject() {
  const p = blankProject('대학로예술극장 소극장');
  p.objects[0].size = [60, 60];
  p.objects[0].pos = [0, -0.25, 0];
  p.objects.push({ id: uid(), type: 'venue', venue: 'daehakro-small', name: '극장 (벽·객석 단·다리막·그리드)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  p.objects.push({ id: uid(), type: 'plane', name: '드로우 커튼 앞 스크린 (예시)', size: [9.0, 5.0], pos: [0, 0.2, -12.4], rot: [0, 0, 0], scale: 1, visible: true, color: '#e4e2dc' });
  p.projectors.push(newProjector(p, {
    name: '프로젝터 (예시 위치)', modelId: 'epson-eb-l1755u', lensId: 'ELPLM15', tr: 2.0, shiftV: 0,
    pos: [0, 4.6, 4.5], rot: [-6, 0, 0],
  }));
  p.views = [
    { id: uid(), name: '객석 가운데', pos: [-0.6, 2.4, 3.0], target: [0, 1.8, -12] },
    { id: uid(), name: '위에서', pos: [0, 36, -5], target: [0, 0, -5.1] },
    { id: uid(), name: '밖에서 비스듬히', pos: [-22, 18, 18], target: [0, 1.5, -5] },
  ];
  p.report = { venue: '대학로예술극장 소극장', notes: '극장 모델은 아르코예술극장 공연장 누리집의 대학로예술극장 소극장 무대 평면도 PDF(벡터)와 단면도에서 옮김. 그리드 높이 5.4m, 객석 12.25 × 4.9m 6줄.\n단면도에서 잰 값: 객석 단 높이(한 줄 약 0.36m). 도면에 없는 것: 그리드 범위(방 전체로 둠), 갤러리 위치. 투사면·프로젝터 위치는 예시.' };
  p.settings.mode = 'absolute';
  return p;
}

export function arkoMainProject() {
  const p = blankProject('아르코예술극장 대극장 (무대만)');
  p.objects[0].size = [70, 70];
  p.objects[0].pos = [0, -0.93, 0];
  p.objects.push({ id: uid(), type: 'venue', venue: 'arko-main', name: '극장 무대 (객석 없음: 객석 쪽 거리는 재지 마세요)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  p.objects.push({ id: uid(), type: 'plane', name: '리어 스크린 (예시 크기)', size: [14.0, 7.5], pos: [0, 0.2, -13.0], rot: [0, 0, 0], scale: 1, visible: true, color: '#e4e2dc' });
  p.projectors.push(newProjector(p, {
    name: '프로젝터 (예시: 무대 위 SUS LIGHT-01 근처)', modelId: 'epson-eb-l1755u', lensId: 'ELPLM15', tr: 1.5, shiftV: 0,
    pos: [0, 8.5, -2.2], rot: [-12, 0, 0],
  }));
  p.views = [
    { id: uid(), name: '무대 앞에서', pos: [0, 1.5, 8], target: [0, 4, -12] },
    { id: uid(), name: '위에서', pos: [-3, 60, -6], target: [-3, 0, -6.1] },
    { id: uid(), name: '밖에서 비스듬히', pos: [-32, 26, 24], target: [-3, 4, -7] },
  ];
  p.report = { venue: '아르코예술극장 대극장 (무대만)', notes: '공개 도면에 객석이 없어 무대 쪽만 만들었습니다. 객석 쪽 프로젝터 거리와 관객 시야는 이 모델로 재면 안 됩니다(객석 도면은 극장에 요청).\n극장 모델은 아르코예술극장 공연장 누리집의 대극장 무대 평면도 DWG와 노트에서 옮김. 프로시니엄 14.65 × 7.8m, 그리드 23.4m, 배튼 47줄.\n가정값: 배튼을 최고 높이 22.3m에 둠, 배튼 길이, 벽 높이 9.39m(플라이 타워 벽 폭 모름), 피트 높이, 투사면·프로젝터 위치(예시).' };
  p.settings.mode = 'absolute';
  return p;
}

export function daehakroMainProject() {
  const p = blankProject('대학로예술극장 대극장 (무대만)');
  p.objects[0].size = [70, 70];
  p.objects[0].pos = [0, -0.9, 0];
  p.objects.push({ id: uid(), type: 'venue', venue: 'daehakro-main', name: '극장 무대 (객석 없음: 객석 쪽 거리는 재지 마세요)', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true });
  p.objects.push({ id: uid(), type: 'plane', name: '무대 안쪽 스크린 (예시)', size: [12.0, 6.75], pos: [0, 0.3, -11.2], rot: [0, 0, 0], scale: 1, visible: true, color: '#e4e2dc' });
  p.projectors.push(newProjector(p, {
    name: '프로젝터 (예시: 무대 위 SUS BRIDGE 1 근처)', modelId: 'epson-eb-l1755u', lensId: 'ELPLM15', tr: 1.55, shiftV: 0,
    pos: [0, 7.6, -1.2], rot: [-14, 0, 0],
  }));
  p.views = [
    { id: uid(), name: '무대 앞에서', pos: [0, 1.5, 7], target: [0, 4, -11] },
    { id: uid(), name: '위에서', pos: [0, 55, -9], target: [0, 0, -9.1] },
    { id: uid(), name: '밖에서 비스듬히', pos: [-28, 24, 22], target: [0, 4, -8] },
  ];
  p.report = { venue: '대학로예술극장 대극장 (무대만)', notes: '공개 도면에 객석 높이·단면이 없어 무대 쪽만 만들었습니다. 객석 쪽 프로젝터 거리와 관객 시야는 이 모델로 재면 안 됩니다(객석 도면은 극장에 요청).\n극장 모델은 아르코예술극장 공연장 누리집의 대학로예술극장 대극장 무대 평면도 DWG와 노트에서 옮김. 프로시니엄 12.6 × 7.6m, 그리드 18.94m, 배튼 49줄.\n가정값: 객석 바닥 0.9m 아래, 배튼을 17.7m에 둠, 배튼 길이, 벽 높이, 투사면·프로젝터 위치(예시).' };
  p.settings.mode = 'absolute';
  return p;
}

// ── IndexedDB (가져온 모델 파일) ─────────────────────────
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('beamplot', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('models');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const memModels = new Map();
export async function idbPut(key, value) {
  memModels.set(key, value);
  try {
    const db = await idb();
    await new Promise((res, rej) => { const t = db.transaction('models', 'readwrite'); t.objectStore('models').put(value, key); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch { /* 메모리에만 유지 */ }
}
export async function idbGet(key) {
  if (memModels.has(key)) return memModels.get(key);
  try {
    const db = await idb();
    return await new Promise((res, rej) => { const r = db.transaction('models').objectStore('models').get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error); });
  } catch { return null; }
}
export async function idbDel(key) {
  memModels.delete(key);
  try { const db = await idb(); db.transaction('models', 'readwrite').objectStore('models').delete(key); } catch { /* noop */ }
}

// ── 공유 링크 인코딩 (deflate + base64url) ───────────────
const b64u = {
  enc(buf) { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec(str) { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; },
};
async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
export async function encodeShare(project) {
  // 공유 코드에는 가져온 모델과 입력 영상 정보(파일·창 이름)를 넣지 않는다
  const { logo, ...report } = project.report || {};   // 로고 이미지는 코드가 길어져서 뺀다
  const slim = { ...project, ...(project.report ? { report } : {}), objects: project.objects.filter((o) => !FILE_TYPES.includes(o.type)), projectors: project.projectors.map(({ source, crop, ...p }) => p),
    ...(project.variants ? { variants: project.variants.map((v) => (v.projectors ? { ...v, projectors: v.projectors.map(({ source, crop, ...p }) => p) } : v)) } : {}) };
  const bytes = new TextEncoder().encode(JSON.stringify(slim));
  return b64u.enc(await pipe(bytes, new CompressionStream('deflate-raw')));
}
const MAX_SHARE_CODE = 400_000, MAX_SHARE_BYTES = 4_000_000;
export async function decodeShare(code) {
  code = code.trim();
  if (code.length > MAX_SHARE_CODE || !/^[\w-]+$/.test(code)) throw new Error('bad share code');
  // 압축 폭탄 방지: 풀린 크기가 상한을 넘으면 중단
  const reader = new Blob([b64u.dec(code)]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_SHARE_BYTES) { reader.cancel(); throw new Error('share too large'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total); let o = 0;
  for (const c of chunks) { bytes.set(c, o); o += c.length; }
  return sanitizeProject(JSON.parse(new TextDecoder().decode(bytes)), { dropModels: true });
}

// ── 외부에서 들어온 프로젝트 데이터 검증 ─────────────────
// 공유 링크·가져온 파일·저장소에서 읽은 값은 신뢰하지 않고, 허용된 필드만 타입·범위를 맞춰 새 객체로 만든다.
const OBJ_TYPES = ['ground', 'sample-building', 'venue', 'box', 'plane', 'model', 'image', 'actor'];
export const MAX_SCENES = 40;
export const MAX_VARIANTS = 4;
const FILE_TYPES = ['model', 'image'];   // 파일을 IndexedDB에 따로 두는 오브젝트
const MODES = ['layout', 'pattern', 'absolute', 'norm', 'deviation', 'density'];
const num = (v, d, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const str = (v, d, n) => (typeof v === 'string' && v.trim() ? v.slice(0, n) : d);
const vec = (v, n, d, lo, hi) => Array.from({ length: n }, (_, i) => num(Array.isArray(v) ? v[i] : undefined, d[i], lo, hi));
const color = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);

export function sanitizeProject(raw, { keepId = false, dropModels = false } = {}) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.projectors) || !Array.isArray(raw.objects)) throw new Error('invalid project');
  const idOk = (v) => typeof v === 'string' && /^\w{1,24}$/.test(v);
  const out = {
    id: keepId && idOk(raw.id) ? raw.id : uid(),
    name: str(raw.name, '이름 없는 프로젝트', 120),
    created: num(raw.created, Date.now(), 0, 9e15), updated: num(raw.updated, Date.now(), 0, 9e15), version: 1,
    objects: [], projectors: [],
  };
  for (const o of raw.objects.slice(0, 100)) {
    if (!o || !OBJ_TYPES.includes(o.type)) continue;
    if (FILE_TYPES.includes(o.type) && (dropModels || typeof o.modelKey !== 'string' || !/^m_\w{1,24}$/.test(o.modelKey))) continue;
    const c = {
      id: idOk(o.id) ? o.id : uid(), type: o.type, name: str(o.name, '오브젝트', 80),
      pos: vec(o.pos, 3, [0, 0, 0], -1e4, 1e4), rot: vec(o.rot, 3, [0, 0, 0], -3600, 3600),
      scale: num(o.scale, 1, 1e-4, 1e4), visible: o.visible !== false,
    };
    if (o.type === 'ground') c.size = vec(o.size, 2, [80, 80], 0.1, 2000);
    if (o.type === 'box') c.size = vec(o.size, 3, [4, 3, 4], 0.01, 2000);
    if (o.type === 'plane') c.size = vec(o.size, 2, [8, 4.5], 0.01, 2000);
    // 이 버전에 없는 극장 키도 그대로 둔다(새 버전에서 만든 파일을 옛 버전에서 열어 저장해도 다른 극장으로 바뀌지 않게)
    if (o.type === 'venue') c.venue = typeof o.venue === 'string' && /^[\w-]{1,40}$/.test(o.venue) ? o.venue : Object.keys(VENUES)[0];
    if (FILE_TYPES.includes(o.type)) c.modelKey = o.modelKey;
    if (o.type === 'image') c.size = vec(o.size, 2, [20, 15], 0.1, 2000);
    if (o.type !== 'ground' && typeof o.gain === 'number') c.gain = num(o.gain, 1, 0.1, 5);
    if (typeof o.refl === 'number' && o.refl > 0) c.refl = num(o.refl, 0.5, 0.005, 1);   // 직접 넣은 반사율(0..1). 없으면 재질·색에서
    if (o.type !== 'ground' && typeof o.halfGain === 'number' && o.halfGain > 0) c.halfGain = num(o.halfGain, 30, 5, 85);   // 반게인 각도(°), 제조사 값
    if (['plane', 'box', 'model'].includes(o.type) && Object.prototype.hasOwnProperty.call(SCREENS, o.screen)) { c.screen = o.screen; if (SCREENS[o.screen].adjustable && typeof o.trans === 'number') c.trans = num(o.trans, SCREENS[o.screen].trans, 0, 0.95); }
    const col = color(o.color, null); if (col) c.color = col;
    if (typeof o.material === 'string' && Object.prototype.hasOwnProperty.call(MATERIALS, o.material) && !['venue', 'image', 'actor', 'sample-building'].includes(o.type)) c.material = o.material;
    if (o.type === 'actor') { c.pose = POSES.some((x) => x[0] === o.pose) ? o.pose : 'stand'; c.look = LOOKS.some((x) => x.id === o.look) ? o.look : LOOKS[0].id; }
    out.objects.push(c);
  }
  // 직접 입력 모델: 사양을 검증해 두고, 아래 프로젝터 검증 동안만 등록한다
  const customs = [];
  for (const c of Array.isArray(raw.customModels) ? raw.customModels.slice(0, 40) : []) {
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !/^c_\w{1,24}$/.test(c.id) || customs.some((x) => x.id === c.id)) continue;
    const trLo = num(Array.isArray(c.tr) ? c.tr[0] : undefined, 1.5, 0.1, 30), trHi = num(Array.isArray(c.tr) ? c.tr[1] : undefined, trLo, trLo, 30);
    const range = (v, d) => { const lo = num(Array.isArray(v) ? v[0] : undefined, -d, -300, 300); return [lo, num(Array.isArray(v) ? v[1] : undefined, d, lo, 300)]; };
    customs.push({
      id: c.id, name: str(c.name, '직접 입력 모델', 60), lumens: num(c.lumens, 5000, 100, 200000),
      res: [Math.round(num(Array.isArray(c.res) ? c.res[0] : undefined, 1920, 320, 16384)), Math.round(num(Array.isArray(c.res) ? c.res[1] : undefined, 1080, 240, 16384))],
      tr: [trLo, trHi], shiftV: range(c.shiftV, 0), shiftH: range(c.shiftH, 0),
      weightKg: typeof c.weightKg === 'number' && c.weightKg > 0 ? num(c.weightKg, 10, 0.1, 500) : null,
      dims: Array.isArray(c.dims) && c.dims.length === 3 && c.dims.every((x) => typeof x === 'number' && x > 0) ? vec(c.dims, 3, [0.5, 0.2, 0.5], 0.05, 3) : null,
    });
  }
  if (customs.length) out.customModels = customs;
  const prevCustoms = getCustomSpecs();
  const seen = new Set();
  setCustomModels(customs);
  try {
  const cleanProjectors = (list, into) => {
  for (const p of list.slice(0, 8)) {
    if (!p || typeof p !== 'object') continue;
    const model = getModel(typeof p.modelId === 'string' ? p.modelId : '');
    const lens = getLens(model, typeof p.lensId === 'string' ? p.lensId : '');
    const sr = shiftRange(model, lens);
    const c = {
      id: idOk(p.id) && !seen.has(p.id) ? p.id : uid(), name: str(p.name, `프로젝터 ${into.length + 1}`, 80),
      modelId: model.id, lensId: lens.id,
      tr: num(p.tr, lens.tr[0], lens.tr[0], lens.tr[1]),
      shiftV: num(p.shiftV, Math.min(sr.v[1], Math.max(sr.v[0], 0)), sr.v[0], sr.v[1]),
      shiftH: num(p.shiftH, Math.min(sr.h[1], Math.max(sr.h[0], 0)), sr.h[0], sr.h[1]),
      pos: vec(p.pos, 3, [0, 1.5, 22], -1e4, 1e4), rot: vec(p.rot, 3, [0, 0, 0], -3600, 3600),
      brightness: num(p.brightness, 100, 10, 100),
      edge: num(p.edge, EDGE_DEFAULT, 30, 100),
      picMode: PIC_MODES[p.picMode] ? p.picMode : PIC_MODE_DEFAULT,
      hours: num(p.hours, 0, 0, 100000),
      ...(typeof p.calib === 'number' && p.calib > 0 && p.calib !== 1 ? { calib: num(p.calib, 1, 0.1, 5) } : {}),   // 현장 측정 조도에 맞춘 보정 배율
      ...(typeof p.contrast === 'number' && p.contrast > 0 ? { contrast: num(p.contrast, CONTRAST, 20, 1e6) } : {}),   // 한 장면 안의 명암비(없으면 가정값)
      color: color(p.color, PROJECTOR_COLORS[into.length % PROJECTOR_COLORS.length]),
      visible: p.visible !== false,
    };
    if (Array.isArray(p.qc) && p.qc.length === 8) {   // 퀵 코너: 각 모서리는 자기 쪽 45% 안에서만
      const base = [0, 0, 1, 0, 1, 1, 0, 1];
      c.qc = base.map((b, i) => (b ? num(p.qc[i], 1, 0.55, 1) : num(p.qc[i], 0, 0, 0.45)));
    }
    if (!dropModels && p.source && typeof p.source === 'object' && idOk(p.source.id)) c.source = { id: p.source.id, label: str(p.source.label, '입력 영상', 80) };
    if (!dropModels && Array.isArray(p.crop) && p.crop.length === 4) {   // 입력 영상에서 쓸 영역 [x, y, w, h] (0..1, 왼쪽 위 기준)
      const w = num(p.crop[2], 1, 0.02, 1), hh = num(p.crop[3], 1, 0.02, 1);
      c.crop = [num(p.crop[0], 0, 0, 1 - w), num(p.crop[1], 0, 0, 1 - hh), w, hh];
    }
    if (p.mount && typeof p.mount === 'object') c.mount = { type: p.mount.type === 'ceiling' ? 'ceiling' : 'none', pole: num(p.mount.pole, 0.6, 0.2, 3) };
    seen.add(c.id);
    into.push(c);
  }
  return into;
  };
  cleanProjectors(raw.projectors, out.projectors);
  // 배치안: 지금 쓰는 안의 프로젝터는 out.projectors에, 나머지 안은 각자 목록을 갖는다
  if (Array.isArray(raw.variants) && raw.variants.length > 1) {
    const vs = [];
    for (const v of raw.variants.slice(0, MAX_VARIANTS)) {
      if (!v || typeof v !== 'object') continue;
      const e = { id: idOk(v.id) && !vs.some((x) => x.id === v.id) ? v.id : uid(), name: str(v.name, `${'ABCD'[vs.length]}안`, 30) };
      if (Array.isArray(v.projectors)) e.projectors = v.projectors;
      vs.push(e);
    }
    let active = vs.find((v) => v.id === raw.variant && !v.projectors) || vs.find((v) => !v.projectors) || vs[0];
    for (const v of vs) { if (v === active) delete v.projectors; else v.projectors = cleanProjectors(v.projectors || [], []); }
    if (vs.length > 1) { out.variants = vs; out.variant = active.id; }
  }
  } finally { setCustomModels(prevCustoms); }
  // 조명
  const lights = [];
  for (const l of Array.isArray(raw.lights) ? raw.lights.slice(0, MAX_LIGHTS) : []) {
    if (!l || typeof l !== 'object') continue;
    const type = Object.prototype.hasOwnProperty.call(LIGHT_TYPES, l.type) ? l.type : 'spot', t = LIGHT_TYPES[type];
    lights.push({
      id: idOk(l.id) && !seen.has(l.id) && !out.objects.some((o) => o.id === l.id) && !lights.some((x) => x.id === l.id) ? l.id : uid(),
      type, name: str(l.name, `${t.name} ${lights.length + 1}`, 80),
      pos: vec(l.pos, 3, [0, 7, 4], -1e4, 1e4), rot: vec(l.rot, 3, [-55, 0, 0], -3600, 3600),
      color: color(l.color, '#ffffff'), intensity: num(l.intensity, 80, 0, 100), angle: num(l.angle, t.angle, 3, 80), soft: num(l.soft, t.soft, 0, 1),
      lm: num(l.lm, t.lm, 100, 200000),   // 광속이 없는 예전 프로젝트는 종류별 기본값
      shadow: l.shadow !== false, beam: l.beam === true, visible: l.visible !== false,
    });
    const L = lights[lights.length - 1];
    if (Array.isArray(l.cut) && l.cut.some((v) => v > 0)) L.cut = vec(l.cut, 4, [0, 0, 0, 0], 0, 0.95);
    if (typeof l.gobo === 'string' && l.gobo !== 'none' && Object.prototype.hasOwnProperty.call(GOBOS, l.gobo)) { L.gobo = l.gobo; L.goboRot = num(l.goboRot, 0, -360, 360); }
    if (idOk(l.follow) && out.objects.some((o) => o.id === l.follow)) L.follow = l.follow;
  }
  if (lights.length) out.lights = lights;
  // 씬(큐): 씬마다 요소별 키. 키가 없는 씬은 앞 씬의 값을 그대로 따른다
  const scenes = [];
  const kinds = new Map([...out.objects.map((o) => [o.id, o.type === 'actor' ? 'actor' : 'object']), ...out.projectors.map((p) => [p.id, 'projector']), ...lights.map((l) => [l.id, 'light'])]);
  for (const v of out.variants || []) for (const p of v.projectors || []) kinds.set(p.id, 'projector');
  for (const sc of Array.isArray(raw.scenes) ? raw.scenes.slice(0, MAX_SCENES) : []) {
    if (!sc || typeof sc !== 'object') continue;
    const keys = {};
    for (const [id, k] of Object.entries(sc.keys && typeof sc.keys === 'object' ? sc.keys : {})) {
      const kind = kinds.get(id);
      if (!kind || !k || typeof k !== 'object') continue;
      const c = { pos: vec(k.pos, 3, [0, 0, 0], -1e4, 1e4), rot: vec(k.rot, 3, [0, 0, 0], -3600, 3600), visible: k.visible !== false };
      if (kind === 'actor') c.pose = POSES.some((x) => x[0] === k.pose) ? k.pose : 'stand';
      if (kind === 'projector') {
        c.brightness = num(k.brightness, 100, 10, 100);
        if (!dropModels && k.source && typeof k.source === 'object' && idOk(k.source.id)) c.source = { id: k.source.id, label: str(k.source.label, '입력 영상', 80) };
      }
      if (kind === 'light') { c.intensity = num(k.intensity, 80, 0, 100); c.color = color(k.color, '#ffffff'); c.angle = num(k.angle, 20, 3, 80); }
      keys[id] = c;
    }
    scenes.push({
      id: idOk(sc.id) && !scenes.some((x) => x.id === sc.id) ? sc.id : uid(), name: str(sc.name, `씬 ${scenes.length + 1}`, 60),
      move: num(sc.move, 3, 0, 600), hold: num(sc.hold, 5, 0, 3600), ease: ['linear', 'in', 'out'].includes(sc.ease) ? sc.ease : 'smooth', keys,
    });
    // 요소별 전환 시간(출발 지연·이동 시간). 키가 있는 요소만
    const timing = {};
    for (const [id, t] of Object.entries(sc.timing && typeof sc.timing === 'object' ? sc.timing : {})) {
      if (keys[id] && t && typeof t === 'object') {
        timing[id] = { delay: num(t.delay, 0, 0, 600), dur: num(t.dur, 3, 0, 600) };
        if (['smooth', 'in', 'out', 'linear'].includes(t.ease)) timing[id].ease = t.ease;
      }
    }
    if (Object.keys(timing).length) scenes[scenes.length - 1].timing = timing;
  }
  if (scenes.length) { out.scenes = scenes; out.scene = scenes.some((x) => x.id === raw.scene) ? raw.scene : scenes[0].id; }
  // 줄자 치수
  const ms = [];
  for (const m of Array.isArray(raw.measures) ? raw.measures.slice(0, 60) : []) {
    if (!m || typeof m !== 'object') continue;
    ms.push({ id: idOk(m.id) ? m.id : uid(), a: vec(m.a, 3, [0, 0, 0], -1e4, 1e4), b: vec(m.b, 3, [0, 0, 0], -1e4, 1e4) });
  }
  if (ms.length) out.measures = ms;
  // 리포트 표지 정보
  if (raw.report && typeof raw.report === 'object') {
    const r = raw.report, rep = {};
    for (const k of ['company', 'show', 'venue', 'date']) if (typeof r[k] === 'string' && r[k].trim()) rep[k] = r[k].slice(0, 80);
    if (typeof r.notes === 'string' && r.notes.trim()) rep.notes = r.notes.slice(0, 2000);
    if (typeof r.logo === 'string' && r.logo.length < 400_000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(r.logo)) rep.logo = r.logo;
    if (Object.keys(rep).length) out.report = rep;
  }
  // 저장한 시점
  const views = [];
  for (const v of Array.isArray(raw.views) ? raw.views.slice(0, 12) : []) {
    if (!v || typeof v !== 'object') continue;
    views.push({ id: idOk(v.id) ? v.id : uid(), name: str(v.name, `시점 ${views.length + 1}`, 40), pos: vec(v.pos, 3, [22, 16, 38], -1e4, 1e4), target: vec(v.target, 3, [0, 5, 0], -1e4, 1e4) });
  }
  if (views.length) out.views = views;
  const st = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const optNum = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v > 0 ? Math.min(hi, Math.max(lo, v)) : null);
  out.settings = {
    mode: MODES.includes(st.mode) ? st.mode : 'layout',
    maxLux: optNum(st.maxLux, 1, 1e7), maxPx: optNum(st.maxPx, 0.1, 1000), target: optNum(st.target, 1, 1e7),
    devRange: num(st.devRange, 50, 5, 200), ambient: num(st.ambient, 0, 0, 1e6), showPoints: st.showPoints !== false, showLux: st.showLux !== false, falloff: st.falloff !== false, blend: st.blend === true, showDims: st.showDims !== false, showEdges: st.showEdges !== false, showFrustum: st.showFrustum !== false,
    lighting: st.lighting !== false, work: num(st.work, 100, 0, 100), exposure: num(st.exposure, 800, 50, 20000),
    real: st.real === true, refLux: num(st.refLux, 150, 10, 5000), workLux: num(st.workLux, 200, 0, 5000),
    whiteLux: num(st.whiteLux, typeof st.refLux === 'number' && st.refLux !== 150 ? num(st.refLux, WHITE_LUX, 10, 5000) : WHITE_LUX, 10, 20000), spillK: num(st.spillK, 1, 0, 20), showClip: st.showClip === true,   // 실제 밝기: 흰색 기준, 튀는 빛 보정, 잘린 곳 표시
  };
  if (!out.objects.some((o) => o.type === 'ground')) out.objects.unshift({ id: uid(), type: 'ground', name: '바닥', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, size: [80, 80], visible: true });
  return out;
}

// ── 프로젝트 파일(.onesim): 프로젝트 + 가져온 3D 모델을 한 파일에 ─────────
const B64_CHUNK = 3 * 0x40000;
function b64Parts(buf) {
  const bytes = new Uint8Array(buf), parts = [];
  for (let i = 0; i < bytes.length; i += B64_CHUNK) {
    let bin = '';
    const end = Math.min(bytes.length, i + B64_CHUNK);
    for (let j = i; j < end; j += 0x8000) bin += String.fromCharCode(...bytes.subarray(j, Math.min(end, j + 0x8000)));
    parts.push(btoa(bin));
  }
  return parts;
}
/** 모델과 함께 가져올 수 있는 부속 파일(재질·버퍼·텍스처) */
export const EXTRA_EXT = /\.(mtl|bin|png|jpe?g|webp|bmp|tga)$/i;
export const MAX_EXTRAS = 64;
function unb64(str) {
  const bin = atob(str), data = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
  return data.buffer;
}
/** .onesim 앞부분(…"models":{ 까지). 모델 조각은 따로 이어 붙인다 */
export function bundleHead(project, { thumb = null } = {}) {
  return `{"format":"one-simulation","version":1,${thumb ? `"thumb":${JSON.stringify(thumb)},` : ''}"project":${JSON.stringify(project)},"models":{`;
}
/** 파일로 담는 오브젝트(3D 모델·평면도 이미지)의 키, 중복 없이 */
export const fileKeys = (project) => [...new Set(project.objects.filter((o) => FILE_TYPES.includes(o.type) && o.modelKey).map((o) => o.modelKey))];
/** 키 하나의 모델 조각 문자열 `{"name":…,"data":"<base64>","extras":[…]}`. 작업 사본이 없으면 null */
export async function modelFragment(key) {
  const file = await idbGet(key);
  if (!file) return null;
  const parts = [`{"name":${JSON.stringify(file.name)},"data":"`, ...b64Parts(file.data), '","extras":['];
  (file.extras || []).forEach((x, i) => parts.push(`${i ? ',' : ''}{"name":${JSON.stringify(x.name)},"data":"`, ...b64Parts(x.data), '"}'));
  parts.push(']}');
  return parts.join('');
}
export async function exportBundle(project, { thumb = null } = {}) {
  const parts = [bundleHead(project, { thumb })];
  let first = true, missing = 0;
  for (const key of fileKeys(project)) {
    const frag = await modelFragment(key);
    if (!frag) { missing++; continue; }
    parts.push(`${first ? '' : ','}${JSON.stringify(key)}:`, frag);
    first = false;
  }
  parts.push('}}');
  return { blob: new Blob(parts, { type: 'application/json' }), missing };
}
/** .onesim 번들 또는 예전 .json 프로젝트 텍스트 → 새 프로젝트(모델은 새 키로 IndexedDB에 저장) */
export async function importBundle(text, { keep = false } = {}) {
  const raw = JSON.parse(text);
  const isBundle = raw && raw.format === 'one-simulation' && raw.project;
  const src = isBundle ? raw.project : raw;
  const models = isBundle && raw.models && typeof raw.models === 'object' ? raw.models : {};
  const project = sanitizeProject(src, { keepId: keep });
  const kept = [];
  for (const o of project.objects) {
    if (!FILE_TYPES.includes(o.type)) { kept.push(o); continue; }
    const m = Object.prototype.hasOwnProperty.call(models, o.modelKey) ? models[o.modelKey] : null;
    // 평면도 이미지는 v0.16.1 전까지 파일에 담기지 않았다: 없으면 예전처럼 이 기기의 작업 사본을 쓴다
    if (o.type === 'image' && !m) { kept.push(o); continue; }
    const ext = o.type === 'image' ? /\.(png|jpe?g|webp|gif|bmp)$/i : /\.(glb|gltf|obj)$/i;
    if (!m || typeof m.data !== 'string' || typeof m.name !== 'string' || !ext.test(m.name)) continue;
    const extras = [];
    for (const x of Array.isArray(m.extras) ? m.extras.slice(0, MAX_EXTRAS) : []) {
      if (x && typeof x.name === 'string' && typeof x.data === 'string' && EXTRA_EXT.test(x.name)) extras.push({ name: x.name.slice(0, 200), data: unb64(x.data) });
    }
    if (!keep) o.modelKey = `m_${uid()}`;   // keep: 라이브러리의 같은 프로젝트를 다시 여는 경우 키 유지
    await idbPut(o.modelKey, { name: m.name.slice(0, 200), data: unb64(m.data), extras });
    kept.push(o);
  }
  project.objects = kept;
  return project;
}

/** 맥 앱: 프로젝트 폴더의 파일에서 프로젝트를 연다(모델은 IndexedDB 작업 사본으로 풀어 둔다) */
export async function openFromLibrary(id) {
  try {
    const project = await importBundle(await desk.read(id), { keep: true });
    if (project.id !== id) return null;
    ls.set(P_KEY(id), JSON.stringify(project));
    return project;
  } catch { return loadProject(id); }
}
/** 맥 앱: 라이브러리의 프로젝트를 모델까지 포함해 복제 */
export async function duplicateFromLibrary(id) {
  const project = await importBundle(await desk.read(id));
  project.name = `${project.name} 사본`.slice(0, 80);
  const thumb = desk.index().find((e) => e.id === id)?.thumb || null;
  saveProject(project, thumb);
  await desk.flush(project.id);
  return project;
}
