// 편집 보조 도구: 렌즈 추천, 프로젝터 직접 입력, 장비 목록
import { h, fmt, fmtInt, toast, fill } from './dom.js';
import { allModels, lensesFor, getModel, CUSTOM_BRAND, PIC_MODES, PIC_MODE_DEFAULT, ageFactor } from '../data/projectors.js';
import { optics } from '../scene/engine.js';
import { uid } from '../store.js';

function dialog(title, ...body) {
  const dlg = h('div.modal', { onclick: (e) => e.target === dlg && dlg.remove() }, h('div.dialog.wide', h('h3', title), body));
  dlg._close = () => dlg.remove();
  document.body.append(dlg);
  return dlg;
}
const numField = (label, value, unit, attrs = {}) => {
  const input = h('input.num', { type: 'number', value, step: 'any', ...attrs });
  return { input, el: h('label.field', h('span', label), input, h('em', unit || '')), get: () => parseFloat(input.value) };
};

// ── 렌즈 추천 ───────────────────────────────────────────
/** 화면 폭과 투사 거리로 필요한 투사비를 구해 맞는 렌즈(와 다른 모델)를 찾는다 */
export function openLensFinder({ p, info, onApply }) {
  const cur = getModel(p.modelId);
  const width = numField('화면 폭', info?.center ? +info.center.width.toFixed(2) : 8, 'm', { min: 0.1 });
  const dist = numField('투사 거리', info?.center ? +info.center.depth.toFixed(2) : 12, 'm', { min: 0.1 });
  const minLux = numField('필요 밝기', '', 'lx', { min: 0, placeholder: '선택' });
  const others = h('input', { type: 'checkbox' });
  const out = h('div.finder');
  const range = (l) => (l.tr[0] === l.tr[1] ? `${l.tr[0]}` : `${l.tr[0]}–${l.tr[1]}`);
  const draw = () => {
    const w = width.get(), d = dist.get(), need = d / w, lux = minLux.get();
    if (!(w > 0) || !(d > 0)) return fill(out, h('p.muted', '화면 폭과 투사 거리를 입력해 주세요.'));
    const fits = (l) => need >= l.tr[0] - 1e-6 && need <= l.tr[1] + 1e-6;
    const site = (PIC_MODES[p.picMode] || PIC_MODES[PIC_MODE_DEFAULT]).k * ageFactor(p.hours);   // 이 프로젝터의 화질 모드·광원 시간은 그대로 둔다(줌 손실은 렌즈마다 달라 뺌)
    const luxOf = (m) => m.lumens * site / (w * (w * m.res[1] / m.res[0]));
    const apply = (m, l) => h('button.btn.sm', { onclick: () => { onApply({ modelId: m.id, lensId: l.id, tr: +need.toFixed(3) }); dlg.remove(); toast(`${l.name} · ${fmt(need, 2)}:1 적용`); } }, '적용');
    const row = (m, l, withModel) => {
      const ok = fits(l);
      const zoom = l.tr[1] > l.tr[0] ? Math.round(((need - l.tr[0]) / (l.tr[1] - l.tr[0])) * 100) : null;
      return h(`tr${ok ? '.ok' : ''}`,
        withModel && h('td', `${m.brand} ${m.model}`, h('small', ` ${fmtInt(m.lumens)} lm`)),
        h('td', l.name, h('small', ` ${range(l)}:1`)),
        h('td', ok ? (zoom == null ? '고정 초점 · 맞음' : `줌 ${zoom}% 위치`) : `거리 ${fmt(l.tr[0] * w, 1)}–${fmt(l.tr[1] * w, 1)} m에서 가능`),
        withModel && h('td', `${fmtInt(luxOf(m))} lx`),
        h('td', ok && apply(m, l)));
    };
    const own = lensesFor(cur);
    const parts = [
      h('p.finder-need', '필요 투사비 ', h('b', `${fmt(need, 2)}:1`), ` · ${cur.brand} ${cur.model} 기준 화면 평균 약 ${fmtInt(luxOf(cur))} lx`),
      h('table.finder-t', h('tr', h('th', '렌즈'), h('th', '결과'), h('th', '')), own.map((l) => row(cur, l, false))),
      !own.some(fits) && h('p.warn', '이 모델의 렌즈로는 맞출 수 없습니다. 거리나 화면 폭을 바꾸거나 아래에서 다른 모델을 찾아보세요.'),
    ];
    if (others.checked) {
      const list = [];
      for (const m of allModels()) {
        if (m.id === cur.id || (lux > 0 && luxOf(m) < lux)) continue;
        // 필요 투사비가 줌 범위 가운데에 가장 가까운 렌즈 하나
        const best = lensesFor(m).filter(fits).sort((a, b) => Math.abs((a.tr[0] + a.tr[1]) / 2 - need) - Math.abs((b.tr[0] + b.tr[1]) / 2 - need))[0];
        if (best) list.push([m, best]);
      }
      list.sort((a, b) => a[0].lumens - b[0].lumens);
      parts.push(list.length
        ? h('div.finder-scroll', h('table.finder-t', h('tr', h('th', '모델'), h('th', '렌즈'), h('th', '결과'), h('th', '평균 조도'), h('th', '')), list.map(([m, l]) => row(m, l, true))))
        : h('p.muted', '조건에 맞는 다른 모델이 없습니다.'));
    }
    fill(out, parts);
  };
  for (const f of [width, dist, minLux]) f.input.addEventListener('input', draw);
  others.addEventListener('change', draw);
  const dlg = dialog(`렌즈 추천 · ${p.name}`,
    h('p.muted.small', '투사비 = 투사 거리 ÷ 화면 폭. 지금 배치의 값이 채워져 있습니다. 적용하면 렌즈와 줌만 바뀌고 프로젝터 위치는 그대로입니다.'),
    h('div.finder-in', width.el, dist.el, minLux.el),
    h('label.check', others, '다른 모델에서도 찾기 (필요 밝기를 넣으면 그 이상만)'),
    out,
    h('div.btnrow', h('button.btn', { onclick: () => dlg.remove() }, '닫기')));
  draw();
}

// ── 프로젝터 직접 입력 ──────────────────────────────────
/** spec이 있으면 수정, 없으면 새로 만든다. onSave(spec) / onDelete() */
export function openCustomModel({ spec, onSave, onDelete }) {
  const s = spec || { name: '', lumens: 10000, res: [1920, 1200], tr: [1.2, 2.0], shiftV: [-50, 50], shiftH: [-20, 20], weightKg: null, dims: null };
  const name = h('input.text', { value: s.name, placeholder: '예: Christie M 4K25 RGB', maxLength: 60 });
  const f = {
    lumens: numField('광출력', s.lumens, 'lm', { min: 100 }),
    rw: numField('해상도 가로', s.res[0], 'px', { min: 320, step: 1 }),
    rh: numField('해상도 세로', s.res[1], 'px', { min: 240, step: 1 }),
    tr0: numField('투사비 최소', s.tr[0], ':1', { min: 0.1 }),
    tr1: numField('투사비 최대', s.tr[1], ':1', { min: 0.1 }),
    sv0: numField('수직 시프트 아래', s.shiftV[0], '%'),
    sv1: numField('수직 시프트 위', s.shiftV[1], '%'),
    sh: numField('수평 시프트 ±', Math.max(Math.abs(s.shiftH[0]), Math.abs(s.shiftH[1])), '%', { min: 0 }),
    kg: numField('무게', s.weightKg ?? '', 'kg', { min: 0, placeholder: '선택' }),
    dw: numField('본체 폭', s.dims ? Math.round(s.dims[0] * 1000) : '', 'mm', { min: 0, placeholder: '선택' }),
    dh: numField('본체 높이', s.dims ? Math.round(s.dims[1] * 1000) : '', 'mm', { min: 0, placeholder: '선택' }),
    dd: numField('본체 깊이', s.dims ? Math.round(s.dims[2] * 1000) : '', 'mm', { min: 0, placeholder: '선택' }),
  };
  const save = () => {
    const v = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.get()]));
    if (!name.value.trim()) return toast('모델 이름을 입력해 주세요.');
    if (!(v.lumens >= 100) || !(v.rw >= 320) || !(v.rh >= 240) || !(v.tr0 >= 0.1)) return toast('광출력, 해상도, 투사비를 확인해 주세요.');
    const tr1 = v.tr1 >= v.tr0 ? v.tr1 : v.tr0;
    const sv0 = isFinite(v.sv0) ? v.sv0 : 0, sv1 = isFinite(v.sv1) ? v.sv1 : 0, sh = Math.abs(isFinite(v.sh) ? v.sh : 0);
    const dims = [v.dw, v.dh, v.dd].every((x) => x > 0) ? [v.dw / 1000, v.dh / 1000, v.dd / 1000] : null;
    onSave({
      id: spec?.id || `c_${uid()}`, name: name.value.trim().slice(0, 60), lumens: v.lumens, res: [Math.round(v.rw), Math.round(v.rh)],
      tr: [v.tr0, tr1], shiftV: [Math.min(sv0, sv1), Math.max(sv0, sv1)], shiftH: [-sh, sh],
      weightKg: v.kg > 0 ? v.kg : null, dims,
    });
    dlg.remove();
  };
  const dlg = dialog(spec ? '직접 입력 모델 수정' : '프로젝터 직접 입력',
    h('p.muted.small', 'DB에 없는 모델은 데이터시트의 값을 넣어 쓸 수 있습니다. 이 프로젝트 파일에 함께 저장되고 공유 코드에도 포함됩니다. 줌이 없는 렌즈는 투사비 최소와 최대를 같게, 시프트가 없으면 0으로 두세요.'),
    h('label.field', h('span', '모델 이름'), name, h('em', '')),
    h('div.cgrid', Object.values(f).map((x) => x.el)),
    h('div.btnrow',
      h('button.btn.primary', { onclick: save }, spec ? '저장' : '추가'),
      h('button.btn', { onclick: () => dlg.remove() }, '취소'),
      spec && onDelete && h('button.btn.ghost', { onclick: () => { onDelete(); dlg.remove(); } }, '이 모델 삭제')));
  name.focus();
}

// ── 장비 목록 ───────────────────────────────────────────
/** 품목별 수량·무게 집계와 프로젝터별 상세 */
export function equipment(project, engine, stats) {
  const rows = project.projectors.map((p) => ({ p, o: optics(p), info: stats?.points.get(p.id) }));
  const groups = new Map();
  const bump = (kind, name, kg) => {
    const k = `${kind}|${name}`, g = groups.get(k) || { kind, name, qty: 0, kg };
    g.qty++; groups.set(k, g);
  };
  for (const { p, o } of rows) {
    bump('프로젝터', `${o.model.brand} ${o.model.model}`, o.model.weightKg || null);
    const fixed = o.model.custom || lensesFor(o.model).length === 1;
    if (!fixed) bump('렌즈', `${o.lens.name} (${o.model.brand})`, null);
    if (p.mount?.type === 'ceiling') bump('천장 마운트', `행잉 봉 ${fmt(p.mount.pole)} m + 브라켓`, null);
  }
  const items = [...groups.values()];
  const known = rows.filter((r) => r.o.model.weightKg);
  return {
    rows, items,
    totalKg: known.reduce((a, r) => a + r.o.model.weightKg, 0), unknownKg: rows.length - known.length,
    totalLm: rows.reduce((a, r) => a + r.o.flux, 0),
  };
}

export function equipmentCsv(project, engine, stats) {
  const eq = equipment(project, engine, stats);
  const q = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [];
  const add = (...cells) => lines.push(cells.map(q).join(','));
  add('프로젝트', project.name);
  const vn = project.variants?.find((v) => v.id === project.variant)?.name;
  if (vn) add('배치안', vn);
  add('작성일', new Date().toLocaleDateString('ko-KR'));
  add();
  add('장비 집계');
  add('구분', '품목', '수량', '단위 무게(kg)', '합계 무게(kg)');
  for (const g of eq.items) add(g.kind, g.name, g.qty, g.kg ?? '', g.kg ? +(g.kg * g.qty).toFixed(1) : '');
  add('합계', '', project.projectors.length, '', +eq.totalKg.toFixed(1) + (eq.unknownKg ? ` (무게 미상 ${eq.unknownKg}대 제외)` : ''));
  add();
  add('프로젝터 상세');
  add('#', '이름', '브랜드', '모델', '렌즈', '투사비', '광출력(lm)', '해상도', '무게(kg)', '설치', 'X(m)', 'Y(m)', 'Z(m)', '틸트(°)', '팬(°)', '롤(°)', '수직 시프트(%)', '수평 시프트(%)', '투사 거리(m)', '화면 폭(m)', '화면 높이(m)', '평균 조도(lx)');
  eq.rows.forEach(({ p, o, info }, i) => add(i + 1, p.name, o.model.brand === CUSTOM_BRAND ? '(직접 입력)' : o.model.brand, o.model.model, o.lens.name, +p.tr.toFixed(3),
    Math.round(o.flux), `${o.model.res[0]}x${o.model.res[1]}`, o.model.weightKg ?? '',
    p.mount?.type === 'ceiling' ? `천장 행잉 (봉 ${fmt(p.mount.pole)} m)` : '바닥·스탠드',
    ...p.pos.map((x) => +x.toFixed(2)), ...p.rot.map((x) => +x.toFixed(1)), +p.shiftV.toFixed(1), +p.shiftH.toFixed(1),
    info?.center ? +info.center.distance.toFixed(2) : '', info?.center ? +info.center.width.toFixed(2) : '', info?.center ? +info.center.height.toFixed(2) : '', info ? Math.round(info.avg) : ''));
  add();
  add('무게는 본체 기준이며 렌즈·마운트·케이블은 포함하지 않습니다. 소비 전력은 제조사 데이터시트를 확인하세요.');
  return '﻿' + lines.join('\r\n');
}

// ── 배치안 비교 ─────────────────────────────────────────
/** 안별 요약(rows)을 항목별로 나란히. 항목마다 가장 유리한 값에 표시한다 */
export function compareTable(rows) {
  const best = (key, dir) => {
    const vals = rows.map((r) => r[key]).filter((v) => v != null);
    if (vals.length < 2 || vals.every((v) => v === vals[0])) return null;
    return dir > 0 ? Math.max(...vals) : Math.min(...vals);
  };
  const line = (label, key, text, dir) => {
    const b = dir ? best(key, dir) : null;
    return h('tr', h('th', label), rows.map((r) => h(`td${b != null && r[key] === b ? '.best' : ''}`, text(r))));
  };
  return h('table.cmp',
    h('tr', h('th', ''), rows.map((r) => h(`th${r.active ? '.on' : ''}`, r.name, r.active && h('small', '지금 보는 안')))),
    line('프로젝터', 'count', (r) => `${r.count}대`, -1),
    line('모델', null, (r) => (r.models.length ? r.models.map((m) => h('div', m)) : '–')),
    line('렌즈', null, (r) => (r.lenses.length ? r.lenses.map((m) => h('div', m)) : '고정 렌즈')),
    line('천장 설치', null, (r) => (r.ceiling ? `${r.ceiling}대` : '없음')),
    line('총 광출력', 'lm', (r) => `${fmtInt(r.lm)} lm`),
    line('평균 조도', 'avg', (r) => `${fmtInt(r.avg)} lx`, 1),
    line('최소 / 최대', 'min', (r) => `${fmtInt(r.min)} / ${fmtInt(r.max)} lx`, 1),
    line('균일도 (최소/평균)', 'uni', (r) => (r.avg ? `${fmt(r.uni * 100, 0)}%` : '–'), 1),
    line('가장 큰 픽셀', 'px', (r) => (r.px ? `${fmt(r.px, 1)} mm/px` : '–'), -1),
    line('표면을 벗어난 측정점', 'miss', (r) => `${r.miss}개`, -1),
    line('본체 무게 합계', 'kg', (r) => `${fmt(r.kg, 1)} kg${r.unknownKg ? ` + 미상 ${r.unknownKg}대` : ''}`, -1));
}
export function openCompare({ rows, onPick }) {
  const dlg = dialog('배치안 비교',
    h('p.muted.small', '같은 씬과 같은 설정으로 안마다 다시 계산한 값입니다. 색이 들어간 칸이 그 항목에서 가장 유리한 안입니다. 조도는 숨긴 프로젝터를 뺀 13점 측정 기준입니다.'),
    h('div.cmp-wrap', compareTable(rows)),
    h('div.btnrow',
      rows.filter((r) => !r.active).map((r) => h('button.btn.sm', { onclick: () => { dlg.remove(); onPick(r.id); } }, `${r.name}으로 전환`)),
      h('button.btn', { onclick: () => dlg.remove() }, '닫기')));
}
