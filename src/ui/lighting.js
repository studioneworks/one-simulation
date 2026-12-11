import * as THREE from 'three';
import { h, icon, I, fill, toast, armed } from './dom.js';
import { LIGHT_TYPES, MAX_LIGHTS } from '../scene/lights.js';
import { newLight, uid } from '../store.js';
import { dropKeys } from '../scene/show.js';

const SWATCHES = [['#ffffff', '흰색'], ['#ffd9a8', '웜 화이트'], ['#d6e6ff', '쿨 화이트'], ['#ffb347', '앰버'], ['#ff3b30', '빨강'], ['#ff4fa3', '마젠타'], ['#3d7bff', '파랑'], ['#27d3c3', '청록'], ['#49d463', '초록'], ['#9b5cff', '보라']];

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
  function add(type) {
    const list = (project.lights ||= []);
    if (list.length >= MAX_LIGHTS) return toast(`조명은 최대 ${MAX_LIGHTS}대까지 넣을 수 있습니다.`);
    const l = newLight(project, type);
    // 무대(투사 화면이 있는 곳) 앞 위쪽에 걸고 화면 앞 무대 바닥(사람 가슴 높이)을 향하게.
    // 머리막·배튼에 가리지 않는 자리를 찾는다: 가까운 위쪽부터 객석 쪽으로 물러나며 빛이 닿는 첫 자리
    const hit = [...(engine.stats?.points.values() || [])].find((i) => i.center)?.center;
    list.push(l);
    if (hit) {
      const x = +(hit.point.x - 4 + ((list.length - 1) % 5) * 2).toFixed(2), tz = hit.point.z + 4;
      const floor = engine.floorAt(x * 0.6, tz) ?? 0;
      const target = new THREE.Vector3(x * 0.6, floor + 1.2, tz);
      for (const [dy, dz] of [[6, 5], [5.5, 8], [5, 11], [4.5, 14], [4.5, 18], [4, 24]]) {
        l.pos = [x, +(floor + dy).toFixed(2), +(tz + dz).toFixed(2)];
        const from = new THREE.Vector3().fromArray(l.pos), dir = target.clone().sub(from), dist = dir.length();
        if (!engine._hit(from, dir.normalize(), dist - 0.3)) break;
      }
      engine.syncLight(l.id);
      engine.aimAt(l.id, target, 'light');
    } else engine.syncLight(l.id);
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
      !readOnly && h('div.addgrid', Object.entries(LIGHT_TYPES).map(([k, t]) => h('button.chip', { title: t.desc, onclick: () => add(k) }, icon(I.plus, 12), t.name))),
      h('p.muted.small', '연출 확인용 근사 조명입니다. 밝기는 lx가 아니라 0–100% 상대값이고, 프로젝터 조도 히트맵에는 들어가지 않습니다.'));
  }

  function colorRow(value, onPick) {
    return h('div.swatches',
      h('input.colorin', { type: 'color', value, disabled: readOnly, title: '직접 고르기', oninput: (e) => onPick(e.target.value, false), onchange: (e) => onPick(e.target.value, true) }),
      SWATCHES.map(([col, name]) => h(`button.swatch${col === value.toLowerCase() ? '.on' : ''}`, { title: name, disabled: readOnly, style: { background: col }, onclick: () => onPick(col, true) })));
  }

  function draw(l) {
    const t = LIGHT_TYPES[l.type];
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
        c.slider('밝기', l.intensity, { min: 0, max: 100, step: 1, unit: '%', onInput: (v) => setLight(l.id, { intensity: v }) }),
        h('div.vec', h('span.vec-label', '색'), colorRow(l.color, (col, done) => setLight(l.id, { color: col }, done))),
        c.slider('빔 각도', l.angle, { min: 3, max: 80, step: 1, unit: '°', onInput: (v) => setLight(l.id, { angle: v }) }),
        c.slider('가장자리 부드러움', Math.round(l.soft * 100), { min: 0, max: 100, step: 1, unit: '%', onInput: (v) => setLight(l.id, { soft: v / 100 }) }),
        h('label.check', h('input', { type: 'checkbox', checked: l.shadow, disabled: readOnly, onchange: (e) => setLight(l.id, { shadow: e.target.checked }) }), '그림자 만들기'),
        h('label.check', h('input', { type: 'checkbox', checked: l.beam, disabled: readOnly, onchange: (e) => setLight(l.id, { beam: e.target.checked }) }), '빛기둥 보이기 (연무 효과)')),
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
        h('p.muted.small', '작업등은 무대 전체를 고르게 밝히는 편집용 빛입니다. 낮출수록 넣은 조명만 남아 공연 상태에 가까워집니다. 무대 뷰(V)에서는 작업등이 꺼지고, 조명을 하나라도 넣으면 그 조명만으로 무대를 비춥니다.')),
      h('div.sec', h('div.sec-head', h('span', '지금 상태')),
        h('dl.spec', h('dt', '조명'), h('dd', `${n} / ${MAX_LIGHTS}대`), h('dt', '그림자 조명'), h('dd', `${shadows}대`)),
        h('p.muted.small', `조명마다 그림자 지도를 한 장씩 그립니다. 조명 ${MAX_LIGHTS}대와 프로젝터 8대를 모두 켜면 씬이 바뀔 때마다 16장을 다시 그리므로, 씬 재생이 끊기면 그림자를 몇 대 끄세요.`)),
      h('div.sec', h('p.muted.small', '한계: 빛이 벽에 튀어 주변을 밝히는 간접광, 고보·프리즘·줌 연동, DMX 콘솔 연결은 없습니다. 빛기둥은 연무를 흉내 낸 반투명 원뿔이라 물체에 가려 잘리지 않습니다.')));
  }

  return { secLights, draw, drawSettings, duplicate, remove, setLight, get: L };
}
