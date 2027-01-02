import * as THREE from 'three';
import { h, icon, I, fill, toast, armed } from './dom.js';
import { LIGHT_TYPES, MAX_LIGHTS, GOBOS, EXPOSURE, WORK_LUX, candela, candelaTrue, kelvinToHex } from '../scene/lights.js';
import { newLight, uid } from '../store.js';
import { dropKeys } from '../scene/show.js';

const SWATCHES = [['#ffffff', '흰색'], ['#ffd9a8', '웜 화이트'], ['#d6e6ff', '쿨 화이트'], ['#ffb347', '앰버'], ['#ff3b30', '빨강'], ['#ff4fa3', '마젠타'], ['#3d7bff', '파랑'], ['#27d3c3', '청록'], ['#49d463', '초록'], ['#9b5cff', '보라']];

// 스페셜: 자주 쓰는 단독 조명을 자리와 값까지 한 번에. place = 거는 자리
const SPECIALS = [
  { key: 'follow', name: '팔로우 스팟', type: 'follow', place: 'foh', tip: '객석 뒤 높은 곳에서 배우를 따라갑니다. 넣은 뒤 "따라갈 배우"를 고르세요.' },
  { key: 'profile', name: '프로파일 컷', type: 'profile', place: 'front', patch: { cut: [0.15, 0.15, 0.3, 0.1] }, tip: '날개(셔터)로 네 변을 잘라 문·단·소품 모양에 맞춥니다.' },
  { key: 'top', name: '탑 스페셜', type: 'spot', place: 'top', patch: { angle: 24, soft: 0.35 }, tip: '바로 위에서 내리꽂는 단독 조명.' },
  { key: 'back', name: '백라이트', type: 'wash', place: 'back', patch: { angle: 40, color: '#d6e6ff' }, tip: '무대 안쪽 위에서 객석 쪽으로. 배우 윤곽이 살아납니다.' },
  { key: 'up', name: '업라이트', type: 'wash', place: 'up', patch: { angle: 60, color: '#3d7bff', lm: 5000 }, tip: '바닥에 놓고 막·벽을 아래에서 위로 물들입니다.' },
  { key: 'gobo', name: '고보 워시', type: 'profile', place: 'front', patch: { angle: 42, soft: 0.2, gobo: 'breakup', color: '#ffd9a8', beam: false }, tip: '나뭇잎·창문 같은 무늬를 바닥과 벽에 깝니다.' },
];

/** 조명 작업 공간: 조명 목록, 조명 인스펙터, 전체 조명 설정. c = 에디터가 넘겨주는 공용 도구 */
export function createLighting(c) {
  const { project, engine, ui, readOnly, elRight } = c;
  const L = (id) => (project.lights || []).find((l) => l.id === id);

  function setLight(id, patch, redraw) {
    Object.assign(L(id), patch);
    engine.syncLight(id);
    c.save();
    if (redraw) { c.drawLeft(); c.drawRight(); }
  }
  function add(type, sp) {
    const list = (project.lights ||= []);
    if (list.length >= MAX_LIGHTS) return toast(`조명은 최대 ${MAX_LIGHTS}대까지 넣을 수 있습니다.`);
    const l = newLight(project, type, sp?.patch || {});
    if (sp) l.name = `${sp.name} ${list.filter((x) => x.name.startsWith(sp.name)).length + 1}`;
    // 무대(투사 화면이 있는 곳) 앞 위쪽에 걸고 화면 앞 무대 바닥(사람 가슴 높이)을 향하게.
    // 머리막·배튼에 가리지 않는 자리를 찾는다: 가까운 위쪽부터 객석 쪽으로 물러나며 빛이 닿는 첫 자리
    const hit = [...(engine.stats?.points.values() || [])].find((i) => i.center)?.center;
    list.push(l);
    const place = sp?.place || 'front';
    if (hit) {
      const x = +(hit.point.x - 4 + ((list.length - 1) % 5) * 2).toFixed(2), tz = hit.point.z + 4;
      const floor = engine.floorAt(x * 0.6, tz) ?? 0;
      let target = new THREE.Vector3(x * 0.6, floor + 1.2, tz);
      const clear = (cands) => {
        for (const p of cands) {
          l.pos = p.map((v) => +v.toFixed(2));
          const from = new THREE.Vector3().fromArray(l.pos), dir = target.clone().sub(from), dist = dir.length();
          if (!engine._hit(from, dir.normalize(), dist - 0.3)) break;
        }
      };
      if (place === 'top') clear([[target.x, floor + 7, tz + 0.05], [target.x, floor + 5, tz + 0.05], [target.x, floor + 3.5, tz + 0.05]]);
      else if (place === 'back') clear([[target.x, floor + 6, tz - 3.2], [target.x, floor + 5, tz - 2.4], [target.x, floor + 4, tz - 1.8]]);
      else if (place === 'up') { l.pos = [x * 0.6, +(floor + 0.15).toFixed(2), +(hit.point.z + 0.9).toFixed(2)]; target = new THREE.Vector3(x * 0.6, floor + 3.2, hit.point.z); }
      else if (place === 'foh') clear([[0, floor + 8, tz + 24], [0, floor + 6.5, tz + 20], [0, floor + 5, tz + 16], [0, floor + 4, tz + 12]]);
      else clear([[6, 5], [5.5, 8], [5, 11], [4.5, 14], [4.5, 18], [4, 24]].map(([dy, dz]) => [x, floor + dy, tz + dz]));
      engine.syncLight(l.id);
      engine.aimAt(l.id, target, 'light');
    } else engine.syncLight(l.id);
    // 지금 시점 밖에 걸렸으면 시선 앞 바닥 위쪽(카메라 쪽으로 3m, 높이 5m)에 걸고 그 바닥을 비춘다
    if (!engine.inView(l.pos)) {
      const s = engine.viewSpot(4);
      const back = new THREE.Vector3(-s.right.z, 0, s.right.x);   // 카메라 쪽 수평 방향(시선 반대)
      const t = new THREE.Vector3(s.pos[0], s.pos[1] + 1.2, s.pos[2]);
      l.pos = t.clone().addScaledVector(back, 3).setY(s.pos[1] + 5).toArray().map((v) => +v.toFixed(2));
      engine.syncLight(l.id);
      engine.aimAt(l.id, t, 'light');
    }
    if (list.length === 1) {
      if ((project.settings.work ?? 100) > 40) { project.settings.work = 30; project.settings.lighting = true; engine.applySettings(); }
      toast('조명을 넣었습니다. 조명이 보이도록 작업등을 30%로 낮췄습니다(조명 설정에서 조절).');
    }
    engine.select({ kind: 'light', id: l.id });
    c.save();
  }
  function duplicate(id) {
    const src = L(id);
    if (project.lights.length >= MAX_LIGHTS) return toast(`조명은 최대 ${MAX_LIGHTS}대까지 넣을 수 있습니다.`);
    const l = { ...structuredClone(src), id: uid(), name: `${src.name} 사본`, pos: [src.pos[0] + 1.5, src.pos[1], src.pos[2]] };
    project.lights.push(l);
    engine.syncLight(l.id);
    engine.select({ kind: 'light', id: l.id });
    c.save();
  }
  function remove(id) {
    project.lights = project.lights.filter((l) => l.id !== id);
    if (!project.lights.length) delete project.lights;
    dropKeys(project, id);
    engine.syncLight(id);
    engine.select(null);
    c.save();
  }

  function secLights() {
    const list = project.lights || [];
    return h('div.sec',
      h('div.sec-head', h('span', '조명', h('small', `${list.length}/${MAX_LIGHTS}`))),
      list.map((l) => c.row('light', l)),
      !list.length && h('p.muted', readOnly ? '조명이 없습니다.' : '아래 버튼으로 조명을 추가하세요.'),
      !readOnly && h('div.addgrid', ['spot', 'wash', 'moving'].map((k) => h('button.chip', { title: LIGHT_TYPES[k].desc, onclick: () => add(k) }, icon(I.plus, 12), LIGHT_TYPES[k].name))),
      !readOnly && h('div.sec-head.sub', h('span', '스페셜')),
      !readOnly && h('div.addgrid', SPECIALS.map((sp) => h('button.chip', { title: sp.tip, onclick: () => add(sp.type, sp) }, icon(I.plus, 12), sp.name))),
      h('p.muted.small', '밝기는 광속(lm)과 빔 각도, 거리로 계산합니다(거리의 제곱에 반비례). 프로젝터 조도 히트맵에는 들어가지 않습니다.'));
  }

  function colorRow(value, onPick) {
    return h('div.swatches',
      h('input.colorin', { type: 'color', value, disabled: readOnly, title: '직접 고르기', oninput: (e) => onPick(e.target.value, false), onchange: (e) => onPick(e.target.value, true) }),
      SWATCHES.map(([col, name]) => h(`button.swatch${col === value.toLowerCase() ? '.on' : ''}`, { title: name, disabled: readOnly, style: { background: col }, onclick: () => onPick(col, true) })));
  }

  const elPhoto = h('p.muted.small');
  function drawPhoto(l) {
    const real = !!project.settings.real, cd = real ? candelaTrue(l) : candela(l), d = engine.lightThrow?.(l.id);
    const f = (v) => Math.round(v).toLocaleString('ko-KR');
    fill(elPhoto, `중심 광도 약 ${f(cd)} cd`, d ? ` · 빛이 닿는 곳까지 ${d.toFixed(1)} m, 그곳 조도 약 ${f(cd / (d * d))} lx` : '', real ? '' : ` (노출 기준 ${f(project.settings.exposure || EXPOSURE)} lx)`);
  }
  function draw(l) {
    const t = LIGHT_TYPES[l.type];
    drawPhoto(l);
    fill(elRight,
      h('div.insp-head', h('i.dot.lg', { style: { background: l.color } }),
        readOnly ? h('b.title', l.name) : h('input.title', { value: l.name, onchange: (e) => setLight(l.id, { name: e.target.value || l.name }, true) }),
        !readOnly && h('button.iconbtn.sm', { title: '복제 (Ctrl+D)', onclick: () => duplicate(l.id) }, icon(I.copy, 15)),
        !readOnly && h('button.iconbtn.sm.danger', { title: '삭제', onclick: armed(() => remove(l.id)) }, icon(I.trash, 15))),
      c.keySection({ id: l.id, kind: 'light', el: l }),
      h('div.sec', h('div.sec-head', h('span', '빛')),
        c.field('종류', h('select', { disabled: readOnly, onchange: (e) => { const n = LIGHT_TYPES[e.target.value]; setLight(l.id, { type: e.target.value, angle: n.angle, soft: n.soft, beam: n.beam }, true); } },
          Object.entries(LIGHT_TYPES).map(([k, x]) => h('option', { value: k, selected: k === l.type }, x.name)))),
        h('p.muted.small', t.desc),
        c.slider('광속', l.lm ?? t.lm, { min: 500, max: 60000, step: 500, unit: 'lm', onInput: (v) => { setLight(l.id, { lm: v }); drawPhoto(l); } }),
        c.slider('디머', l.intensity, { min: 0, max: 100, step: 1, unit: '%', onInput: (v) => { setLight(l.id, { intensity: v }); drawPhoto(l); } }),
        elPhoto,
        h('div.vec', h('span.vec-label', '색'), colorRow(l.color, (col, done) => setLight(l.id, { color: col }, done))),
        !readOnly && h('div.btnrow', [[2700, '2700K'], [3200, '3200K'], [4300, '4300K'], [5600, '5600K'], [6500, '6500K']].map(([k, n]) => h('button.btn.sm', { title: `색온도 ${n}`, onclick: () => setLight(l.id, { color: kelvinToHex(k) }, true) }, n))),
        c.slider('빔 각도 (줌)', l.angle, { min: 3, max: 80, step: 1, unit: '°', onInput: (v) => { setLight(l.id, { angle: v }); drawPhoto(l); } }),
        c.slider('가장자리 부드러움', Math.round(l.soft * 100), { min: 0, max: 100, step: 1, unit: '%', onInput: (v) => setLight(l.id, { soft: v / 100 }) }),
        h('label.check', h('input', { type: 'checkbox', checked: l.shadow, disabled: readOnly, onchange: (e) => setLight(l.id, { shadow: e.target.checked }) }), '그림자 만들기'),
        h('label.check', h('input', { type: 'checkbox', checked: l.beam, disabled: readOnly, onchange: (e) => setLight(l.id, { beam: e.target.checked }) }), '빛기둥 보이기 (연무 효과)')),
      h('div.sec', h('div.sec-head', h('span', '컷 · 고보')),
        ['왼쪽', '오른쪽', '아래', '위'].map((n, i) => c.slider(`${n} 컷`, Math.round((l.cut?.[i] || 0) * 100), { min: 0, max: 95, step: 1, unit: '%', onInput: (v) => { const cut = [...(l.cut || [0, 0, 0, 0])]; cut[i] = v / 100; setLight(l.id, { cut }); } })),
        c.field('고보', h('select', { disabled: readOnly, onchange: (e) => setLight(l.id, { gobo: e.target.value }, true) }, Object.entries(GOBOS).map(([k, n]) => h('option', { value: k, selected: k === (l.gobo || 'none') }, n)))),
        l.gobo && l.gobo !== 'none' && c.slider('고보 회전', l.goboRot || 0, { min: -180, max: 180, step: 1, unit: '°', onInput: (v) => setLight(l.id, { goboRot: v }) }),
        h('p.muted.small', '컷은 날개(셔터)로 빔의 네 변을 잘라 내는 양입니다. 무늬의 또렷함은 "가장자리 부드러움"을 따릅니다.')),
      h('div.sec', h('div.sec-head', h('span', '따라가기')),
        c.field('따라갈 배우', h('select', { disabled: readOnly, onchange: (e) => setLight(l.id, { follow: e.target.value || undefined }, true) },
          h('option', { value: '' }, '없음 (직접 조준)'),
          project.objects.filter((o) => o.type === 'actor' || o.type === 'model' || o.type === 'box').map((o) => h('option', { value: o.id, selected: o.id === l.follow }, o.name)))),
        h('p.muted.small', '고르면 그 배우(오브젝트)의 가슴 높이를 계속 조준합니다. 씬에서 배우가 움직이면 조명도 따라갑니다.')),
      h('div.sec', h('div.sec-head', h('span', '위치 · 방향')),
        c.vec3('위치 (m)', l.pos, ['X', 'Y', 'Z'], 0.1, (a) => setLight(l.id, { pos: a })),
        c.vec3('방향 (°)', l.rot.slice(0, 2), ['틸트', '팬'], 1, (a) => setLight(l.id, { rot: [a[0], a[1], 0] })),
        h('p.muted.small', '틸트 −90°가 바로 아래, 0°가 수평입니다. 팬 0°는 무대 안쪽(−Z)을 봅니다.'),
        !readOnly && h('div.btnrow', h('button.btn.sm', { onclick: () => { engine.startAimPick(); c.drawHint('비출 지점을 클릭하세요'); } }, icon(I.target, 14), '표면 클릭해 조준'))));
  }

  /** 아무것도 고르지 않았을 때: 전체 조명 설정 */
  function drawSettings() {
    const s = project.settings, n = (project.lights || []).length, shadows = (project.lights || []).filter((l) => l.shadow && l.visible !== false).length;
    fill(elRight,
      h('div.insp-head', h('b.title', '조명 설정')),
      h('div.sec', h('div.sec-head', h('span', '전체')),
        h('label.check', h('input', { type: 'checkbox', checked: s.lighting !== false, onchange: (e) => c.setSettings({ lighting: e.target.checked }, false) }), '조명 반영'),
        c.slider('작업등 (전체 밝기)', s.work ?? 100, { min: 0, max: 100, step: 1, unit: '%', onInput: (v) => c.setSettings({ work: v }, false) }),
        c.slider('노출 (흰 면이 꽉 차는 조도)', s.exposure || EXPOSURE, { min: 100, max: 5000, step: 50, unit: 'lx', onInput: (v) => c.setSettings({ exposure: v }, false) }),
        h('p.muted.small', '카메라 노출과 같습니다. 조명이 전부 하얗게 날아가면 올리고, 어두우면 내리세요. 조명에만 적용되고 프로젝터 화면에는 영향이 없습니다. 실제 밝기 보기에서는 노출 대신 씬 분석의 흰색 기준을 씁니다.'),
        c.slider('작업등 100%의 조도 (실제 밝기 보기)', s.workLux ?? WORK_LUX, { min: 0, max: 2000, step: 10, unit: 'lx', onInput: (v) => c.setSettings({ workLux: v }, false) }),
        h('p.muted.small', `실제 밝기 보기에서 작업등이 무대 바닥에 주는 조도입니다. 세로로 선 스크린은 이보다 적게 받습니다. 기본 ${WORK_LUX} lx는 대표값이니 현장에서 작업등만 켜고 바닥에서 조도계를 위로 향해 잰 값을 넣으세요.`),
        h('p.muted.small', '작업등은 무대 전체를 고르게 밝히는 편집용 빛입니다. 낮출수록 넣은 조명만 남아 공연 상태에 가까워집니다. 무대 뷰(V)에서는 작업등이 꺼지고, 조명을 하나라도 넣으면 그 조명만으로 무대를 비춥니다.')),
      h('div.sec', h('div.sec-head', h('span', '지금 상태')),
        h('dl.spec', h('dt', '조명'), h('dd', `${n} / ${MAX_LIGHTS}대`), h('dt', '그림자 조명'), h('dd', `${shadows}대`)),
        h('p.muted.small', `조명마다 그림자 지도를 한 장씩 그립니다. 조명 ${MAX_LIGHTS}대와 프로젝터 8대를 모두 켜면 씬이 바뀔 때마다 16장을 다시 그리므로, 씬 재생이 끊기면 그림자를 몇 대 끄세요.`)),
      h('div.sec', h('p.muted.small', '조명이 바닥과 벽에서 한 번 튀어 스크린을 덮는 빛은 실제 밝기 보기에서만 더합니다. 무대 장치에 가려지는 것과 두 번 이상 튀는 빛은 계산하지 않습니다. 한계: 프리즘·아이리스, DMX 콘솔 연결은 없습니다. 광속이 빔 안에 고르게 퍼진다고 보는 계산이라 실제 기구의 배광과는 차이가 있습니다. 빛기둥은 연무를 흉내 낸 반투명 원뿔이라 물체에 가려 잘리지 않습니다.')));
  }

  return { secLights, draw, drawSettings, duplicate, remove, setLight, get: L };
}
