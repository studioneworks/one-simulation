// 웹앱 프로젝터·렌즈 목록(src/data/projectors.js)을 언리얼 플러그인용 JSON으로 옮긴다.
// 목록을 고친 뒤 `node scripts/make-unreal-catalog.mjs`로 다시 만든다.
import { writeFileSync } from 'node:fs';
import { MODELS, lensesFor, PIC_MODES, ZOOM_LOSS_PER_DOUBLING, LIGHT_LIFE_H, EDGE_DEFAULT } from '../src/data/projectors.js';

// 한국어 → 영어 (긴 말부터)
const WORDS = [
  ['기본 제공 렌즈와 동급', 'equivalent to supplied lens'], ['내장 단초점 렌즈', 'Built-in short-throw lens'], ['내장 줌 렌즈', 'Built-in zoom lens'],
  ['기본 제공 줌 렌즈', 'Supplied zoom lens'], ['단초점 고정 렌즈', 'Fixed short-throw lens'], ['고정 렌즈', 'fixed lens'],
  ['렌즈 일체형', 'integrated lens'], ['단초점 일체형', 'integrated short-throw lens'],
  ['후면 투사', 'Rear projection'], ['초단초점', 'Ultra short throw'], ['단초점', 'Short throw'], ['장초점', 'Long throw'], ['광각', 'Wide'], ['중간', 'Middle'],
  ['표준', 'standard'], ['미러', 'mirror'], ['직각', 'right-angle'], ['수동', 'manual'], ['디지털', 'digital'], ['고정', 'fixed'],
  ['줌', 'zoom'], ['레이저', 'laser'], ['램프', 'lamp'], ['배', 'x'],
];
const en = (s) => { let o = s || ''; for (const [k, v] of WORDS) o = o.split(k).join(v); return o.replace(/^./, (c) => c.toUpperCase()); };
const ko = /[가-힣]/;

const models = MODELS.map((m) => ({
  id: m.id, brand: m.brand, model: m.model, lumens: m.lumens, res: m.res,
  dims: m.dims || null, lensOffset: m.lensOffset || undefined, tech: m.tech, techEn: en(m.tech),
  shiftV: m.shiftV, shiftH: m.shiftH, defaultLens: m.defaultLens,
  lenses: lensesFor(m).map((l) => ({
    id: l.id, nameEn: ko.test(l.id) ? en(l.id) : l.id, type: l.type, typeEn: en(l.type), tr: l.tr,
    ...(l.shiftV ? { shiftV: l.shiftV } : {}), ...(l.shiftH ? { shiftH: l.shiftH } : {}), ...(l.digitalZoom ? { digitalZoom: true } : {}),
  })),
}));
const out = {
  format: 'one-simulation/projectors', version: 1,
  note: 'Generated from src/data/projectors.js. Values from manufacturer spec sheets; verify against the latest datasheet before installation.',
  zoomLossPerDoubling: ZOOM_LOSS_PER_DOUBLING, lightLifeHours: LIGHT_LIFE_H, edgeDefault: EDGE_DEFAULT,
  picModes: Object.entries(PIC_MODES).map(([id, p]) => ({ id, k: p.k, name: p.name })),
  models,
};
const leftover = JSON.stringify(models.map((m) => [m.techEn, m.lenses.map((l) => [l.nameEn, l.typeEn])])).match(/[가-힣]+/g);
if (leftover) console.warn('영어로 못 바꾼 말:', [...new Set(leftover)].join(', '));
writeFileSync(new URL('../unreal/OneSimulation/Resources/Projectors.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`모델 ${models.length}개, 렌즈 ${models.reduce((n, m) => n + m.lenses.length, 0)}개`);
