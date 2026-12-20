import { h, icon, I, fill, toast, armed, fmt } from './dom.js';
import { uid, MAX_SCENES } from '../store.js';
import { elements, snap, sameKey, hasTrack, keyAt, applyAt, timeline, locate, changedIds, changedProps, timingOf, transLength, EASES, KEY_LABEL } from '../scene/show.js';

const clock = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const sec = (x) => `${fmt(x, 1)}초`;
const SNAP = 0.1;   // 막대를 끌 때 맞추는 간격(초)
const snapT = (x) => Math.max(0, Math.round(x / SNAP) * SNAP);
const AUTO_NAME = /^씬 \d+$/;

/**
 * 씬 작업 공간.
 * 아래: 씬 카드 줄(그림·이름·머무는 시간) + 카드 사이의 "넘어가기" 버튼 + 지금 씬으로 넘어오는 동안 요소마다 움직이는 시간 막대.
 * 위 버튼 줄: 다음 씬으로 넘어가기(스페이스), 처음부터 재생, 시간 막대.
 * 편집 규칙: 씬마다 다르게 쓰는 요소는 값을 바꾸면 지금 씬에만 적용된다. 아직 씬마다 다르게 쓰지 않는 요소는 모든 씬에 똑같이 바뀐다(공통).
 * "자동 기록"이 켜져 있으면 두 번째 씬부터는 공통 요소를 움직여도 그 씬에서 움직이는 것으로 기록된다.
 */
export function createShow(c) {
  const { project, engine, ui, readOnly, elRight, elDock, root } = c;
  let shadow = new Map();   // 요소 id → 마지막으로 본 값(무엇이 바뀌었는지 알아내는 기준)
  let playing = false, time = 0, until = null, land = -1, raf = 0, last = 0, dockTimer = null, shotTimer = null;
  let elScrub = null, elClock = null, elPlay = null, elNext = null, elTrans = null, elPlayhead = null, cards = [], shownTrans = -1;
  const thumbs = new Map();   // 씬 id → 마지막으로 본 모습(작은 JPEG). 이번 세션에서만 쓰고 저장하지 않는다
  try { ui.autoKey = localStorage.getItem('onesim.autoKey') !== '0'; ui.loop = localStorage.getItem('onesim.loop') === '1'; } catch { ui.autoKey = true; ui.loop = false; }

  const scenes = () => project.scenes || [];
  const cur = () => Math.max(0, scenes().findIndex((s) => s.id === project.scene));
  const locked = () => playing || !!ui.preview;
  const rebuild = () => { shadow = new Map(elements(project).map((e) => [e.id, snap(e.kind, e.el)])); };
  const byId = (id) => elements(project).find((e) => e.id === id);
  rebuild();

  function sync(list) {
    for (const e of list) (e.sel === 'object' ? engine.syncObject(e.id) : e.sel === 'projector' ? engine.syncProjector(e.id) : engine.syncLight(e.id));
    if (list.some((e) => e.kind === 'projector')) c.applySources();
  }
  /** 씬 i로 넘어오기 시작한 지 s초 된 상태를 화면에 */
  function showAt(i, s = Infinity) { sync(applyAt(project, i, s)); }

  /** 지금 씬의 모습을 카드 그림으로 찍어 둔다(편집 중일 때만) */
  function shoot(delay = 300) {
    clearTimeout(shotTimer);
    if (readOnly || ui.ws !== 'show') return;
    shotTimer = setTimeout(() => {
      const s = scenes()[cur()];
      if (!s || locked() || ui.ws !== 'show') return;
      try { thumbs.set(s.id, engine.snapshot(320)); } catch { return; }
      const img = cards[cur()]?.querySelector('.sc-thumb');
      if (img) fill(img, h('img', { src: thumbs.get(s.id), alt: '' }));
    }, delay);
  }

  /** save() 직전에 불린다: 바뀐 요소를 찾아 지금 씬에 적는다 */
  function record() {
    const sc = scenes();
    if (readOnly || locked()) return;
    if (!sc.length) return rebuild();
    const i = cur();
    let changed = false;
    for (const e of elements(project)) {
      const now = snap(e.kind, e.el), was = shadow.get(e.id);
      shadow.set(e.id, now);
      if (!was || sameKey(now, was)) continue;
      changed = true;
      const tracked = hasTrack(project, e.id);
      if (!tracked && !(ui.autoKey && ui.ws === 'show' && i > 0)) continue;   // 공통 요소: 모든 씬에 그대로
      if (!tracked) sc[0].keys[e.id] = was;   // 앞 씬들은 움직이기 전 값을 유지
      sc[i].keys[e.id] = now;
    }
    for (const id of [...shadow.keys()]) if (!elements(project).some((e) => e.id === id)) shadow.delete(id);
    if (changed) {
      clearTimeout(dockTimer);
      dockTimer = setTimeout(() => { drawDock(); fillKey(); if (ui.ws === 'show') c.drawLeft(); }, 120);
      shoot(900);
    }
  }

  // ── 씬 목록 편집 ─────────────────────────────────────
  /** 기본 이름("씬 3")은 순서가 바뀌면 번호도 따라간다. 직접 지은 이름은 그대로 */
  function renumber() { scenes().forEach((s, n) => { if (AUTO_NAME.test(s.name)) s.name = `씬 ${n + 1}`; }); }
  function go(id) {
    halt();
    if (!scenes().some((s) => s.id === id)) return;
    project.scene = id;
    showAt(cur());
    time = timeline(scenes()).marks[cur()].arrive;
    rebuild();
    c.save(); c.drawAll();
    shoot();
  }
  function step(d) { const sc = scenes(); if (sc.length) go(sc[Math.max(0, Math.min(sc.length - 1, cur() + d))].id); }
  function addScene() {
    halt();
    const sc = (project.scenes ||= []);
    if (sc.length >= MAX_SCENES) return toast(`씬은 ${MAX_SCENES}개까지 만들 수 있습니다.`);
    const prev = sc[cur()];
    const s = { id: uid(), name: '씬 0', move: prev?.move ?? 3, hold: prev?.hold ?? 5, ease: 'smooth', keys: {} };
    const at = sc.length ? cur() + 1 : 0;
    sc.splice(at, 0, s);
    renumber();
    project.scene = s.id;
    time = timeline(sc).marks[at].arrive;
    rebuild();
    c.save(); c.drawAll();
    shoot();
    toast(sc.length === 1 ? '첫 씬을 만들었습니다. 지금 배치가 시작 모습입니다. 씬을 하나 더 만들고 요소를 옮겨 보세요.'
      : `새 씬(${s.name})을 만들었습니다. 앞 씬과 같은 모습에서 시작합니다. 달라질 요소를 옮기세요.`);
  }
  function removeScene(id) {
    halt();
    const sc = scenes(), i = sc.findIndex((s) => s.id === id);
    if (i < 0) return;
    sc.splice(i, 1);
    thumbs.delete(id);
    if (!sc.length) { delete project.scenes; delete project.scene; }
    else { renumber(); project.scene = sc[Math.min(i, sc.length - 1)].id; showAt(cur()); time = timeline(sc).marks[cur()].arrive; }
    rebuild();
    c.save(); c.drawAll();
  }
  function moveScene(id, d) {
    halt();
    const sc = scenes(), i = sc.findIndex((s) => s.id === id), j = i + d;
    if (i < 0 || j < 0 || j >= sc.length) return;
    [sc[i], sc[j]] = [sc[j], sc[i]];
    renumber();
    showAt(cur()); rebuild();
    c.save(); c.drawAll();
  }
  function setScene(s, patch, redraw = true) {
    Object.assign(s, patch);
    c.save();
    if (redraw) { drawDock(); c.drawLeft(); }
  }

  // ── 씬마다 다른 값(키) ───────────────────────────────
  function addKey(e, i = cur()) {
    const sc = scenes();
    if (!sc.length) return;
    const value = i === cur() ? snap(e.kind, e.el) : (keyAt(sc, i, e.id) || snap(e.kind, e.el));
    if (!hasTrack(project, e.id) && i > 0) sc[0].keys[e.id] = structuredClone(value);
    sc[i].keys[e.id] = structuredClone(value);
    c.save(); c.drawAll();
  }
  /** 씬 i에서의 변화를 없앤다(앞 씬 값을 그대로 이어받게) */
  function removeKey(id, i = cur()) {
    const s = scenes()[i];
    delete s.keys[id];
    if (s.timing) delete s.timing[id];
    showAt(cur()); rebuild();
    c.save(); c.drawAll();
  }
  function clearKeys(id) {
    for (const s of scenes()) { delete s.keys[id]; if (s.timing) delete s.timing[id]; }
    rebuild();
    c.save(); c.drawAll();
    toast('이제 모든 씬에서 지금 값으로 같습니다.');
  }
  /** 요소의 전환 시간 바꾸기(patch = { delay, dur, ease }). null이면 씬 기본값으로 */
  function setTiming(s, id, patch) {
    if (patch === null) { if (s.timing) delete s.timing[id]; }
    else {
      const t = timingOf(s, id);
      const next = { delay: t.delay, dur: t.dur, ...(s.timing?.[id]?.ease ? { ease: s.timing[id].ease } : {}), ...patch };
      next.delay = Math.min(600, Math.max(0, next.delay)); next.dur = Math.min(600, Math.max(0, next.dur));
      (s.timing ||= {})[id] = next;
    }
    if (s.timing && !Object.keys(s.timing).length) delete s.timing;
  }

  /** 인스펙터에 넣는 "씬" 구역. e = { id, kind, el } */
  let keyBox = null;   // 지금 인스펙터에 떠 있는 구역(값이 자동으로 기록되면 이것만 다시 그린다)
  function keySection(e) {
    if (!scenes().length) return null;
    keyBox = { e, el: h('div.keybox') };
    fillKey();
    return keyBox.el;
  }
  function fillKey() {
    if (!keyBox?.el || !scenes().length) return;
    const { e } = keyBox;
    const sc = scenes(), i = cur(), s = sc[i], tracked = hasTrack(project, e.id), moves = changedIds(sc, i).includes(e.id), prev = sc[i - 1];
    const t = moves && timingOf(s, e.id);
    fill(keyBox.el, h(`div.sec.keysec${moves ? '.has' : ''}`,
      h('div.sec-head', h('span', '씬', h('small', s.name))),
      h('p.keystate', h(`i.kd${moves ? '.on' : tracked ? '.inh' : ''}`),
        moves ? `${prev.name} → ${s.name} 넘어올 때 움직입니다. 값을 바꾸면 ${s.name}에만 적용됩니다.`
          : tracked ? `${i ? `${prev.name}의 값을 그대로 이어받습니다. ` : ''}값을 바꾸면 ${s.name}에만 적용됩니다.`
          : '모든 씬 공통입니다. 값을 바꾸면 모든 씬에 똑같이 적용됩니다.'),
      moves && h('div.keytime',
        h('label', '출발', timeInput(t.delay, (v) => { setTiming(s, e.id, { delay: v }); c.save(); drawDock(); })),
        h('label', '움직이는 시간', timeInput(t.dur, (v) => { setTiming(s, e.id, { dur: v }); c.save(); drawDock(); }))),
      h('p.muted.small', `씬마다 달라질 수 있는 값: ${KEY_LABEL[e.kind]}`),
      !readOnly && h('div.btnrow',
        !tracked && i > 0 && h('button.btn.sm', { title: '앞 씬들은 지금 값으로 두고, 이 씬부터 다르게 씁니다', onclick: () => addKey(e) }, `${s.name}부터 다르게`),
        moves && h('button.btn.sm', { title: `${s.name}에서 움직이지 않고 앞 씬 값을 그대로 씁니다`, onclick: () => removeKey(e.id) }, '앞 씬과 같게'),
        tracked && h('button.btn.sm', { title: '모든 씬에서 지금 값으로 똑같이', onclick: armed(() => clearKeys(e.id)) }, '모든 씬 공통으로'))));
  }
  function timeInput(v, onCommit) {
    return h('span.numwrap', h('input.num', { type: 'number', value: fmt(v, 2), min: 0, max: 600, step: 0.1, disabled: readOnly,
      onchange: (ev) => { const x = parseFloat(ev.target.value); if (isFinite(x)) onCommit(Math.min(600, Math.max(0, x))); } }), h('em', '초'));
  }

  // ── 재생 ─────────────────────────────────────────────
  function seek(t) {
    const sc = scenes();
    time = Math.max(0, Math.min(timeline(sc).total, t));
    const { i, s } = locate(sc, time);
    showAt(i, s);
    paint(i, s);
  }
  function paint(i, s = Infinity) {
    if (elScrub && document.activeElement !== elScrub) elScrub.value = time;
    if (elClock) elClock.textContent = `${clock(time)} / ${clock(timeline(scenes()).total)}`;
    cards.forEach((el, n) => el.classList.toggle('now', locked() && n === i));
    if (locked() && i !== shownTrans && i > 0) drawTrans(i);   // 넘어가는 동안에는 그 씬의 시간 막대를 보여 준다
    if (elPlayhead) {
      const span = +elPlayhead.dataset.span;
      const on = locked() && i === shownTrans && s < Infinity;
      elPlayhead.hidden = !on;
      if (on) elPlayhead.style.left = `${(Math.min(s, span) / span) * 100}%`;
    }
    c.onScene?.(i);
  }
  function tick() {
    raf = requestAnimationFrame(tick);
    const now = performance.now();
    let t = time + Math.min(0.25, (now - last) / 1000);
    last = now;
    const end = until ?? timeline(scenes()).total;
    if (t >= end) {
      if (until == null && ui.loop) t = 0;
      else { seek(end); return halt(true); }
    }
    seek(t);
  }
  function start(from, to, landAt) {
    engine.select(null);
    time = from; until = to; land = landAt;
    playing = true; ui.preview = true;
    root.classList.add('locked');
    last = performance.now();
    raf = requestAnimationFrame(tick);
    drawDock();
    c.onTransport?.();
  }
  /** 처음(또는 멈춘 곳)부터 끝까지 이어서 재생 */
  function play() {
    const sc = scenes();
    if (sc.length < 2) return toast('씬이 두 개 이상 있어야 재생할 수 있습니다.');
    if (playing) return;
    const from = ui.preview ? time : timeline(sc).marks[cur()].start;
    start(from >= timeline(sc).total - 0.01 ? 0 : from, null, -1);
  }
  /** 씬 j로 넘어가는 장면만 재생하고 씬 j에 멈춰 편집으로 돌아온다 */
  function transition(j) {
    const sc = scenes();
    if (j <= 0 || j >= sc.length) return;
    halt();
    if (cur() !== j - 1) { project.scene = sc[j - 1].id; showAt(j - 1); }
    const m = timeline(sc).marks[j];
    if (m.arrive - m.start <= 0) return go(sc[j].id);
    start(m.start, m.arrive, j);
  }
  /** 다음 씬으로 넘어가기(스페이스). 넘어가는 중이면 그 자리에서 멈추고 도착할 씬으로 */
  function next() {
    const sc = scenes();
    if (sc.length < 2) return toast('씬이 두 개 이상 있어야 넘어갈 수 있습니다.');
    if (playing) return halt(true);
    if (ui.preview) halt();
    const i = cur();
    if (i >= sc.length - 1) return toast(`마지막 씬입니다. 처음으로 돌아가려면 ${sc[0].name} 카드를 누르세요.`);
    transition(i + 1);
  }
  /** 일시정지: 넘어가는 중간 상태 그대로 멈춘다(편집은 잠김). 씬을 누르면 편집으로 돌아온다 */
  function pause() {
    if (!playing) return;
    cancelAnimationFrame(raf);
    playing = false; until = null; land = -1;
    drawTransport();
    c.onTransport?.();
  }
  /** 재생·미리보기를 끝내고 씬에 맞춘다(넘어가기 중이면 도착할 씬, 아니면 지금 걸쳐 있는 씬) */
  function halt(redraw) {
    if (!locked()) return;
    cancelAnimationFrame(raf);
    const sc = scenes();
    const target = land >= 0 && land < sc.length ? land : sc.length ? locate(sc, time).i : -1;
    playing = false; ui.preview = false; until = null; land = -1;
    root.classList.remove('locked');
    if (target >= 0) {
      project.scene = sc[target].id;
      showAt(target);
      time = timeline(sc).marks[target].arrive;
    }
    rebuild();
    c.save();
    if (redraw) c.drawAll(); else c.onTransport?.();
    shoot();
  }
  function scrub(t) {
    if (scenes().length < 2) return;
    if (playing) pause();
    if (!ui.preview) { engine.select(null); ui.preview = true; root.classList.add('locked'); drawTransport(); }
    seek(t);
  }
  const toggle = () => (playing ? pause() : play());

  // ── 왼쪽 패널: 요소 ──────────────────────────────────
  function secScenes() { return null; }   // 씬 목록은 아래 카드 줄로 옮겼다
  function secElements() {
    const list = elements(project), sc = scenes(), i = cur(), moving = new Set(changedIds(sc, i));
    return h('div.sec',
      h('div.sec-head', h('span', '요소', h('small', sc.length ? `${sc[i].name}에서 움직임 ${moving.size}` : ''))),
      list.map((e) => {
        const on = ui.sel?.kind === e.sel && ui.sel.id === e.id, tracked = hasTrack(project, e.id), mv = moving.has(e.id);
        return h(`div.layer${on ? '.on' : ''}${e.el.visible === false ? '.off' : ''}`, { onclick: () => !locked() && engine.select({ kind: e.sel, id: e.id }), ondblclick: () => engine.frameSelection(),
          title: mv ? '이 씬으로 넘어올 때 움직입니다' : tracked ? '씬마다 다르게 쓰는 요소(이 씬에서는 앞 씬 그대로)' : '모든 씬 공통' },
          h(`i.kd${mv ? '.on' : tracked ? '.inh' : ''}`), h('span.lname', e.el.name),
          h(`small${mv ? '.mv' : ''}`, mv ? '움직임' : e.kind === 'projector' ? '프로젝터' : e.kind === 'light' ? '조명' : e.kind === 'actor' ? '배우' : ''));
      }),
      !list.length && h('p.muted.small', '무대·프로젝터·조명 작업 공간에서 요소를 먼저 넣으세요.'),
      sc.length > 0 && h('p.legend-kd.muted.small', h('i.kd.on'), '이 씬에서 움직임', h('i.kd.inh'), '씬마다 다름', h('i.kd'), '모든 씬 공통'));
  }

  // ── 오른쪽: 씬 정보 ──────────────────────────────────
  function drawInspector() {
    const sc = scenes(), i = cur(), s = sc[i];
    if (!s) {
      return fill(elRight, h('div.insp-head', h('b.title', '씬')),
        h('div.sec', h('p.muted', '공연의 장면마다 무대 요소의 위치와 상태를 정하고, 장면 사이를 어떻게 움직여 넘어갈지 미리 봅니다.'),
          h('ol.steps', h('li', '첫 씬을 만듭니다. 지금 배치가 시작 모습이 됩니다.'), h('li', '씬을 하나 더 만들고 달라질 요소(LED, 스크린, 배튼, 조명, 배우…)를 옮깁니다. 옮긴 요소만 그 씬에서 움직입니다.'), h('li', '아래 막대에서 요소마다 언제 출발해 몇 초 동안 움직일지 정합니다.'), h('li', '스페이스를 누르면 다음 씬으로 넘어갑니다.')),
          !readOnly && h('div.btnrow', h('button.btn.primary', { onclick: addScene }, icon(I.plus, 14), '첫 씬 만들기'))));
    }
    const tl = timeline(sc), moving = changedIds(sc, i);
    const commit = () => { drawDock(); c.drawLeft(); };
    fill(elRight,
      h('div.insp-head', h('kbd.big', i + 1), readOnly ? h('b.title', s.name) : h('input.title', { value: s.name, maxLength: 60, onchange: (e) => setScene(s, { name: e.target.value.trim() || s.name }) })),
      i > 0 && h('div.sec', h('div.sec-head', h('span', `${sc[i - 1].name}에서 넘어오기`)),
        h('dl.spec', h('dt', '걸리는 시간'), h('dd', sec(transLength(sc, i))), h('dt', '움직이는 요소'), h('dd', `${moving.length}개`)),
        c.field('기본 움직이는 시간', c.numInput(s.move, { min: 0, max: 600, step: 0.5, onInput: (v) => setScene(s, { move: Math.max(0, Math.min(600, v)) }, false), onCommit: commit }), '초'),
        c.field('기본 움직임', h('select', { disabled: readOnly, onchange: (e) => setScene(s, { ease: e.target.value }) },
          EASES.map(([k, label]) => h('option', { value: k, selected: (s.ease || 'smooth') === k }, label)))),
        h('p.muted.small', '시간을 따로 정하지 않은 요소는 0초에 출발해 기본 시간 동안 움직입니다. 요소마다 다르게 하려면 아래 막대를 끌거나 숫자를 바꾸세요.'),
        h('div.btnrow', h('button.btn.sm', { onclick: () => transition(i) }, icon(I.play, 12), '넘어오는 장면 보기'))),
      h('div.sec', h('div.sec-head', h('span', '머무르기')),
        c.field('머무는 시간', c.numInput(s.hold, { min: 0, max: 3600, step: 0.5, onInput: (v) => setScene(s, { hold: Math.max(0, Math.min(3600, v)) }, false), onCommit: commit }), '초'),
        h('p.muted.small', '처음부터 재생할 때 이 씬에 머무는 시간입니다. 스페이스로 넘길 때는 쓰지 않습니다.'),
        h('dl.spec', h('dt', '이 씬 시작'), h('dd', clock(tl.marks[i].start)), h('dt', '전체 길이'), h('dd', clock(tl.total)))),
      !readOnly && h('div.sec', h('div.btnrow',
        i > 0 && h('button.btn.sm', { onclick: () => moveScene(s.id, -1) }, '← 앞으로'),
        i < sc.length - 1 && h('button.btn.sm', { onclick: () => moveScene(s.id, 1) }, '뒤로 →'),
        h('button.btn.sm.danger', { onclick: armed(() => removeScene(s.id)) }, icon(I.trash, 13), '이 씬 삭제'))),
      h('div.sec', h('p.muted.small', '한계: 요소는 앞 씬 위치에서 이 씬 위치로 곧게 움직입니다(곡선 경로·중간 경유점 없음). 음악·타임코드 동기는 없습니다. 입력 영상은 그 요소가 출발할 때 바뀌고 페이드는 없습니다. 카드 그림은 이번에 열어 본 동안만 남습니다.')));
  }

  // ── 아래: 씬 카드 줄 + 넘어가기 막대 ─────────────────
  function drawTransport() {
    if (!elPlay) return;
    fill(elPlay, icon(playing && until == null ? I.pause : I.play, 13), playing && until == null ? '멈춤' : '처음부터 재생');
    elDock.classList.toggle('preview', !!ui.preview && !playing);
    if (elNext) {
      const sc = scenes(), i = cur();
      elNext.classList.toggle('going', playing && until != null);
      fill(elNext, playing && until != null ? ['넘어가는 중', h('small', '스페이스: 바로 도착')]
        : i < sc.length - 1 ? [h('span', `다음 씬으로 · ${sc[i + 1].name}`), icon(I.next, 14), h('small', '스페이스')] : [h('span', '마지막 씬'), h('small', '')]);
      elNext.disabled = !playing && i >= sc.length - 1;
    }
  }
  function card(s, n, i) {
    const moving = changedIds(scenes(), n).length;
    const el = h(`div.sc-card${n === i && !locked() ? '.on' : ''}`, { onclick: () => go(s.id), title: `${s.name} — 눌러서 이 씬으로 (바로 이동)` },
      h('div.sc-thumb', thumbs.has(s.id) ? h('img', { src: thumbs.get(s.id), alt: '' }) : h('span', n + 1)),
      h('div.sc-meta', h('b', h('kbd', n + 1), s.name), h('small', n ? `움직임 ${moving} · 머묾 ${fmt(s.hold, 1)}s` : `시작 모습 · 머묾 ${fmt(s.hold, 1)}s`)));
    cards.push(el);
    return el;
  }
  function link(n) {
    const sc = scenes(), len = transLength(sc, n);
    return h('button.sc-link', { title: `${sc[n - 1].name} → ${sc[n].name} 넘어가는 장면 보기`, onclick: () => transition(n) },
      icon(I.play, 11), h('span', { 'data-n': n }, `${fmt(len, 1)}s`));
  }
  function drawDock() {
    const sc = scenes(), i = cur(), tl = timeline(sc);
    if (ui.ws !== 'show') { elDock.hidden = true; return; }
    elDock.hidden = false;
    cards = []; shownTrans = -1; elPlayhead = null;
    if (!sc.length) { elPlay = elScrub = elClock = elNext = elTrans = null; return fill(elDock, h('div.dock-empty', '씬을 만들면 여기에 씬 카드가 나란히 놓이고, 씬 사이를 어떻게 넘어갈지 정할 수 있습니다.', !readOnly && h('button.btn.sm.primary', { onclick: addScene }, icon(I.plus, 13), '첫 씬 만들기'))); }
    elNext = h('button.gobtn', { onclick: next, title: '다음 씬으로 움직이며 넘어갑니다 (스페이스)' });
    elPlay = h('button.btn.sm', { onclick: toggle, title: '처음부터 끝까지 이어서 재생(씬마다 머무는 시간 포함)' });
    elScrub = h('input.scrub', { type: 'range', min: 0, max: Math.max(tl.total, 0.1), step: 0.05, value: time, disabled: sc.length < 2, title: '끌어서 씬 사이의 중간 모습 보기',
      oninput: (e) => scrub(+e.target.value) });
    elClock = h('span.clock');
    elTrans = h('div.trans');
    const chip = (label, on, title, fn) => h(`button.chip.sm${on ? '.on' : ''}`, { title, onclick: fn }, label);
    fill(elDock,
      h('div.dock-bar',
        h('button.iconbtn', { title: '앞 씬으로 바로 (PageUp)', onclick: () => step(-1) }, icon(I.prev, 15)),
        elNext,
        h('span.preview-note', '미리보기 중', h('button.chip.sm', { onclick: () => halt(true) }, '편집으로 돌아가기 (Esc)')),
        elClock, elScrub, elPlay,
        chip('반복', ui.loop, '처음부터 재생할 때 끝까지 가면 처음부터 다시', () => { ui.loop = !ui.loop; try { localStorage.setItem('onesim.loop', ui.loop ? '1' : '0'); } catch { /* noop */ } drawDock(); }),
        !readOnly && chip('자동 기록', ui.autoKey, '켜면 두 번째 씬부터는 요소를 옮기기만 해도 그 씬에서 움직이는 것으로 기록됩니다. 끄면 “이 씬부터 다르게”를 누른 요소만 씬마다 달라집니다.', () => { ui.autoKey = !ui.autoKey; try { localStorage.setItem('onesim.autoKey', ui.autoKey ? '1' : '0'); } catch { /* noop */ } drawDock(); })),
      h('div.board', sc.map((s, n) => [n > 0 && link(n), card(s, n, i)]),
        !readOnly && sc.length < MAX_SCENES && h('button.sc-add', { onclick: addScene, title: '지금 씬 다음에 새 씬 추가(지금 모습에서 시작)' }, icon(I.plus, 18), '새 씬')),
      elTrans);
    drawTrans(locked() ? locate(sc, time).i : i);
    drawTransport();
    paint(locked() ? locate(sc, time).i : -1, locked() ? locate(sc, time).s : Infinity);
  }

  /** 씬 n으로 넘어오는 동안 요소마다 언제 출발해 얼마나 움직이는지(막대를 끌어 조절) */
  function drawTrans(n) {
    if (!elTrans) return;
    shownTrans = n; elPlayhead = null;
    const sc = scenes(), s = sc[n];
    if (!s) return fill(elTrans);
    if (n === 0) {
      return fill(elTrans, h('p.trans-empty', '첫 씬은 시작 모습입니다. ', sc.length > 1 ? `${sc[1].name} 카드를 누르면 그 씬으로 넘어오는 동안 요소마다 움직이는 시간을 정할 수 있습니다.` : '새 씬을 만들고 달라질 요소를 옮기면, 넘어가는 동안 요소마다 움직이는 시간을 여기서 정할 수 있습니다.'));
    }
    const ids = changedIds(sc, n), len = transLength(sc, n);
    const span = Math.max(1, Math.ceil(Math.max(len, s.move) * 1.25 + 0.5));
    const pct = (x) => `${(x / span) * 100}%`;
    const ticks = [];
    const every = span <= 6 ? 1 : span <= 15 ? 2 : span <= 40 ? 5 : 10;
    for (let x = 0; x <= span; x += every) ticks.push(h('span.tick', { style: { left: pct(x) } }, `${x}s`));
    elPlayhead = h('div.playhead', { hidden: true, style: { height: `${ids.length * 36 + 6}px` } }); elPlayhead.dataset.span = span;
    const elTotal = h('b', sec(len));
    const rows = ids.map((id) => {
      const e = byId(id);
      if (!e) return null;
      const t = timingOf(s, id), props = changedProps(sc, n, id).join('·');
      const bar = h(`div.tbar${t.custom ? '.custom' : ''}`, { title: '가운데를 끌면 출발 시각, 양 끝을 끌면 길이를 바꿉니다' },
        h('i.th.l'), h('span.tlabel'), h('i.th.r'));
      const inDelay = h('input.num', { type: 'number', min: 0, max: 600, step: 0.1, disabled: readOnly, title: '출발(초)' });
      const inDur = h('input.num', { type: 'number', min: 0, max: 600, step: 0.1, disabled: readOnly, title: '움직이는 시간(초)' });
      const place = () => {
        const v = timingOf(s, id);
        bar.style.left = pct(v.delay); bar.style.width = `max(6px, ${pct(v.dur)})`;
        bar.querySelector('.tlabel').textContent = v.dur > 0 ? `${fmt(v.dur, 1)}초` : '즉시';
        bar.classList.toggle('custom', v.custom);
        if (document.activeElement !== inDelay) inDelay.value = fmt(v.delay, 2);
        if (document.activeElement !== inDur) inDur.value = fmt(v.dur, 2);
        elTotal.textContent = sec(transLength(sc, n));
      };
      const commit = (patch) => { setTiming(s, id, patch); place(); c.save(); refreshAfterTiming(); };
      inDelay.addEventListener('change', () => { const x = parseFloat(inDelay.value); if (isFinite(x)) commit({ delay: x }); });
      inDur.addEventListener('change', () => { const x = parseFloat(inDur.value); if (isFinite(x)) commit({ dur: x }); });
      if (!readOnly) bar.addEventListener('pointerdown', (ev) => dragBar(ev, bar, s, id, span, place, () => { c.save(); refreshAfterTiming(); }));
      const ease = h('select.sm', { disabled: readOnly, title: '움직임 모양', onchange: (ev) => commit({ ease: ev.target.value }) },
        EASES.map(([k, label]) => h('option', { value: k, selected: t.ease === k }, label)));
      place();
      return h(`div.trow${ui.sel?.id === id ? '.on' : ''}`,
        h('button.tname', { onclick: () => !locked() && engine.select({ kind: e.sel, id }), title: `${e.el.name} 고르기` }, h('b', e.el.name), h('small', props)),
        h('div.ttrack', bar),
        h('div.tnums', h('label', '출발', inDelay), h('label', '길이', inDur), ease,
          !readOnly && t.custom && h('button.iconbtn.sm', { title: '씬 기본 시간으로', onclick: () => commit(null) }, '↺'),
          !readOnly && h('button.iconbtn.sm', { title: `${s.name}에서 움직이지 않게(앞 씬과 같게)`, onclick: armed(() => removeKey(id, n)) }, icon(I.close, 12))));
    });
    fill(elTrans,
      h('div.trans-head',
        h('span', h('b', `${sc[n - 1].name} → ${s.name}`), ' 넘어오는 동안 · 총 ', elTotal),
        h('small.muted', ids.length ? '막대 가운데를 끌면 출발 시각, 끝을 끌면 움직이는 시간이 바뀝니다. 연한 막대는 씬 기본 시간을 따르는 요소입니다.' : ''),
        h('button.btn.sm', { onclick: () => transition(n), title: '이 장면만 재생' }, icon(I.play, 12), '넘어오는 장면 보기')),
      ids.length ? h('div.tgrid',
        h('div.trow.ruler', h('div.tname'), h('div.ttrack', ticks, elPlayhead), h('div.tnums')),
        rows)
        : h('p.trans-empty', n === cur() && !locked()
          ? `아직 ${s.name}에서 움직이는 요소가 없습니다. 무대에서 요소를 옮기면 여기에 줄이 생깁니다.`
          : `${s.name}에서 움직이는 요소가 없습니다.`));
  }
  /** 시간 막대를 바꾼 뒤: 카드 사이 시간·시간 막대 범위만 다시 */
  function refreshAfterTiming() {
    const sc = scenes(), tl = timeline(sc);
    if (elScrub) elScrub.max = Math.max(tl.total, 0.1);
    elDock.querySelectorAll('.sc-link > span').forEach((el) => { const k = +el.dataset.n; if (sc[k]) el.textContent = `${fmt(transLength(sc, k), 1)}s`; });
    paint(-1);
    if (keyBox) fillKey();
    if (ui.ws === 'show' && !ui.sel) drawInspector();
  }
  /** 막대 끌기: 가운데는 출발 시각, 왼쪽 끝은 출발(끝은 그대로), 오른쪽 끝은 길이 */
  function dragBar(ev, bar, s, id, span, place, done) {
    if (locked() || ev.button !== 0) return;
    ev.preventDefault();
    const mode = ev.target.classList.contains('l') ? 'l' : ev.target.classList.contains('r') ? 'r' : 'm';
    const track = bar.parentElement.getBoundingClientRect();
    const t0 = timingOf(s, id), x0 = ev.clientX;
    let moved = false;
    bar.setPointerCapture(ev.pointerId);
    bar.classList.add('drag');
    const move = (e) => {
      const dx = ((e.clientX - x0) / track.width) * span;
      if (!moved && Math.abs(e.clientX - x0) < 3) return;   // 살짝 누른 것은 끌기로 보지 않는다
      moved = true;
      if (mode === 'm') setTiming(s, id, { delay: snapT(t0.delay + dx) });
      else if (mode === 'r') setTiming(s, id, { dur: snapT(t0.dur + dx) });
      else { const end = t0.delay + t0.dur, d = Math.min(end, snapT(t0.delay + dx)); setTiming(s, id, { delay: d, dur: snapT(end - d) }); }
      place();
    };
    const up = () => {
      bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
      bar.classList.remove('drag');
      if (moved) done();
    };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  }

  return { record, rebuild, go, step, next, addScene, keySection, secScenes, secElements, drawInspector, drawDock, toggle, halt, locked, cur, playing: () => playing, shoot,
    reset() { halt(); rebuild(); if (scenes().length) time = timeline(scenes()).marks[cur()].arrive; } };
}
