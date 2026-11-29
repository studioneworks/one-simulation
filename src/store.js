// 프로젝트 저장소: 메타/본문은 localStorage, 가져온 3D 모델 파일은 IndexedDB
import { MODELS, getModel, getLens, shiftRange } from './data/projectors.js';

const INDEX_KEY = 'beamplot.index';
const P_KEY = (id) => `beamplot.p.${id}`;
const mem = new Map(); // 스토리지가 막힌 환경(시크릿 창 등)용 폴백

const ls = {
  get(k) { try { const v = localStorage.getItem(k); return v ?? mem.get(k) ?? null; } catch { return mem.get(k) ?? null; } },
  set(k, v) { mem.set(k, v); try { localStorage.setItem(k, v); } catch { /* 메모리에만 유지 */ } },
  del(k) { mem.delete(k); try { localStorage.removeItem(k); } catch { /* noop */ } },
};

export const uid = () => Math.random().toString(36).slice(2, 10);
export const PROJECTOR_COLORS = ['#ffb020', '#3ec5ff', '#ff5d8f', '#7be07b', '#b48cff', '#ff8a3d', '#40e0c0', '#f4e04d'];

export function listProjects() {
  try { return JSON.parse(ls.get(INDEX_KEY) || '[]'); } catch { return []; }
}
export function loadProject(id) {
  try { return JSON.parse(ls.get(P_KEY(id)) || 'null'); } catch { return null; }
}
export function saveProject(p, thumb) {
  p.updated = Date.now();
  ls.set(P_KEY(p.id), JSON.stringify(p));
  const idx = listProjects().filter((e) => e.id !== p.id);
  const prev = listProjects().find((e) => e.id === p.id);
  idx.unshift({ id: p.id, name: p.name, updated: p.updated, projectors: p.projectors.length, thumb: thumb || prev?.thumb || null });
  ls.set(INDEX_KEY, JSON.stringify(idx));
}
export function deleteProject(id) {
  const p = loadProject(id);
  ls.del(P_KEY(id));
  ls.set(INDEX_KEY, JSON.stringify(listProjects().filter((e) => e.id !== id)));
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
    color: PROJECTOR_COLORS[n % PROJECTOR_COLORS.length],
    visible: true,
    ...patch,
  };
}

export function blankProject(name = '새 프로젝트') {
  return {
    id: uid(), name, created: Date.now(), updated: Date.now(), version: 1,
    objects: [{ id: uid(), type: 'ground', name: '바닥', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, size: [80, 80], visible: true }],
    projectors: [],
    settings: { mode: 'layout', maxLux: null, target: null, devRange: 50, ambient: 0, showPoints: true },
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
  const slim = { ...project, objects: project.objects.filter((o) => o.type !== 'model') };
  const bytes = new TextEncoder().encode(JSON.stringify(slim));
  return b64u.enc(await pipe(bytes, new CompressionStream('deflate-raw')));
}
export async function decodeShare(code) {
  const bytes = await pipe(b64u.dec(code.trim()), new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}
