import { h, icon, I, fill, toast, armed, fmt } from './dom.js';
import { uid, MAX_SCENES } from '../store.js';
import { elements, snap, sameKey, hasTrack, keyAt, applyAt, timeline, locate, KEY_LABEL } from '../scene/show.js';

const clock = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/**
 * 씬 작업 공간: 씬(큐) 목록, 아래쪽 키프레임 표(타임라인), 재생.
 * 편집 규칙: 키가 있는 요소는 값을 바꾸면 지금 씬의 키에 기록된다. 키가 없는 요소는 모든 씬에 똑같이 바뀐다(고정).
 * "자동 키"가 켜져 있으면 씬 작업 공간의 두 번째 씬부터는 고정 요소를 움직여도 그 씬에 키가 생긴다.
 */
export function createShow(c) {
  const { project, engine, ui, readOnly, elRight, elDock, root } = c;
  let shadow = new Map();   // 요소 id → 마지막으로 본 값(무엇이 바뀌었는지 알아내는 기준)
  let playing = false, time = 0, raf = 0, last = 0, dockTimer = null;
  let elScrub = null, elClock = null, elPlay = null, heads = [];
  try { ui.autoKey = localStorage.getItem('onesim.autoKey') !== '0'; ui.loop = localStorage.getItem('onesim.loop') === '1'; } catch { ui.autoKey = true; ui.loop = false; }

  const scenes = () => project.scenes || [];
  const cur = () => Math.max(0, scenes().findIndex((s) => s.id === project.scene));
  const locked = () => playing || !!ui.preview;
  const rebuild = () => { shadow = new Map(elements(project).map((e) => [e.id, snap(e.kind, e.el)])); };
  rebuild();

  function sync(list) {
    for (const e of list) (e.sel === 'object' ? engine.syncObject(e.id) : e.sel === 'projector' ? engine.syncProjector(e.id) : engine.syncLight(e.id));
    if (list.some((e) => e.kind === 'projector')) c.applySources();
  }
  /** 씬 i로 k만큼 넘어온 상태를 화면에 */
  function showAt(i, k = 1) { sync(applyAt(project, i, k)); }

  /** save() 직전에 불린다: 바뀐 요소를 찾아 지금 씬의 키에 적는다 */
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
      const tracked = hasTrack(project, e.id);
      if (!tracked && !(ui.autoKey && ui.ws === 'show' && i > 0)) continue;   // 고정 요소: 모든 씬에 그대로
      if (!tracked) sc[0].keys[e.id] = was;   // 앞 씬들은 움직이기 전 값을 유지
      sc[i].keys[e.id] = now;
      changed = true;
    }
    for (const id of [...shadow.keys()]) if (!elements(project).some((e) => e.id === id)) shadow.delete(id);
    if (changed) { clearTimeout(dockTimer); dockTimer = setTimeout(() => { drawDock(); fillKey(); if (ui.ws === 'show') c.drawLeft(); }, 120); }
  }

  // ── 씬 목록 편집 ─────────────────────────────────────
  function go(id) {
    halt();
    if (!scenes().some((s) => s.id === id)) return;
    project.scene = id;
    showAt(cur());
    time = timeline(scenes()).marks[cur()].arrive;
    rebuild();
    c.save(); c.drawAll();
  }
  function step(d) { const sc = scenes(); if (sc.length) go(sc[Math.max(0, Math.min(sc.length - 1, cur() + d))].id); }
  function addScene() {
    halt();
    const sc = (project.scenes ||= []);
    if (sc.length >= MAX_SCENES) return toast(`씬은 ${MAX_SCENES}개까지 만들 수 있습니다.`);
    const s = { id: uid(), name: `씬 ${sc.length + 1}`, move: 3, hold: 5, ease: 'smooth', keys: {} };
    const at = sc.length ? cur() + 1 : 0;
    sc.splice(at, 0, s);
    project.scene = s.id;
    time = timeline(sc).marks[at].arrive;
    rebuild();
    c.save(); c.drawAll();
    toast(sc.length === 1 ? '첫 씬을 만들었습니다. 지금 배치가 시작 상태입니다. 씬을 하나 더 만들고 요소를 옮겨 보세요.' : `${s.name}: 앞 씬 상태에서 시작합니다. 달라질 요소를 옮기면 이 씬에 키가 잡힙니다.`);
  }
  function removeScene(id) {
    halt();
    const sc = scenes(), i = sc.findIndex((s) => s.id === id);
    if (i < 0) return;
    sc.splice(i, 1);
    if (!sc.length) { delete project.scenes; delete project.scene; }
    else { project.scene = sc[Math.min(i, sc.length - 1)].id; showAt(cur()); time = timeline(sc).marks[cur()].arrive; }
    rebuild();
    c.save(); c.drawAll();
  }
  function moveScene(id, d) {
    halt();
    const sc = scenes(), i = sc.findIndex((s) => s.id === id), j = i + d;
    if (i < 0 || j < 0 || j >= sc.length) return;
    [sc[i], sc[j]] = [sc[j], sc[i]];
    showAt(cur()); rebuild();
    c.save(); c.drawAll();
  }
  function setScene(s, patch, redraw = true) {
    Object.assign(s, patch);
    c.save();
    if (redraw) { drawDock(); c.drawLeft(); }
  }

  // ── 키 ───────────────────────────────────────────────
  function addKey(e, i = cur()) {
    const sc = scenes();
    if (!sc.length) return;
    const value = i === cur() ? snap(e.kind, e.el) : (keyAt(sc, i, e.id) || snap(e.kind, e.el));
    if (!hasTrack(project, e.id) && i > 0) sc[0].keys[e.id] = structuredClone(value);
    sc[i].keys[e.id] = structuredClone(value);
    c.save(); c.drawAll();
  }
  function removeKey(id, i = cur()) {
    delete scenes()[i].keys[id];
    showAt(cur()); rebuild();
    c.save(); c.drawAll();
  }
  function clearKeys(id) {
    for (const s of scenes()) delete s.keys[id];
    rebuild();
    c.save(); c.drawAll();
    toast('키를 모두 지웠습니다. 지금 값으로 모든 씬에 고정됩니다.');
  }
  /** 인스펙터에 넣는 "씬 키" 구역. e = { id, kind, el } */
  let keyBox = null;   // 지금 인스펙터에 떠 있는 "씬 키" 구역(키가 자동으로 잡히면 이것만 다시 그린다)
  function keySection(e) {
    if (!scenes().length) return null;
    keyBox = { e, el: h('div.keybox') };
    fillKey();
    return keyBox.el;
  }
  function fillKey() {
    if (!keyBox?.el || !scenes().length) return;
    const { e } = keyBox;
    const sc = scenes(), i = cur(), tracked = hasTrack(project, e.id), here = !!sc[i].keys[e.id];
    fill(keyBox.el, h(`div.sec.keysec${here ? '.has' : ''}`,
      h('div.sec-head', h('span', '씬 키', h('small', sc[i].name))),
      h('p.keystate', h(`i.kd${here ? '.on' : tracked ? '.inh' : ''}`),
        here ? '이 씬에 키가 있습니다. 값을 바꾸면 이 씬에만 적용됩니다.'
          : tracked ? '앞 씬의 값을 따라가는 중입니다. 값을 바꾸면 이 씬에 키가 생깁니다.'
          : '고정 요소입니다. 값을 바꾸면 모든 씬에 똑같이 적용됩니다.'),
      h('p.muted.small', `씬마다 기록되는 값: ${KEY_LABEL[e.kind]}`),
      !readOnly && h('div.btnrow',
        !here && h('button.btn.sm', { onclick: () => addKey(e) }, icon(I.key, 13), '이 씬에 키 추가'),
        here && h('button.btn.sm', { onclick: () => removeKey(e.id) }, '이 씬의 키 삭제'),
        tracked && h('button.btn.sm', { title: '모든 씬에서 지금 값으로 고정', onclick: armed(() => clearKeys(e.id)) }, '모든 키 삭제'))));
  }

  // ── 재생 ─────────────────────────────────────────────
  function seek(t) {
    const sc = scenes();
    time = Math.max(0, Math.min(timeline(sc).total, t));
    const { i, k } = locate(sc, time);
    showAt(i, k);
    paint(i);
  }
  function paint(i) {
    if (elScrub && document.activeElement !== elScrub) elScrub.value = time;
    if (elClock) elClock.textContent = `${clock(time)} / ${clock(timeline(scenes()).total)}`;
    heads.forEach((el, n) => el.classList.toggle('now', n === i));
    c.onScene?.(i);
  }
  function tick() {
    raf = requestAnimationFrame(tick);
    const now = performance.now();
    let t = time + Math.min(0.25, (now - last) / 1000);
    last = now;
    const total = timeline(scenes()).total;
    if (t >= total) {
      if (ui.loop) t = 0;
      else { seek(total); return halt(true); }
    }
    seek(t);
  }
  function play() {
    const sc = scenes();
    if (sc.length < 2) return toast('씬이 두 개 이상 있어야 재생할 수 있습니다.');
    if (playing) return;
    engine.select(null);
    if (time >= timeline(sc).total - 0.01) time = 0;
    playing = true; ui.preview = true;
    root.classList.add('locked');
    last = performance.now();
    raf = requestAnimationFrame(tick);
    drawDock();
    c.onTransport?.();
  }
  /** 일시정지: 보간 중간 상태 그대로 멈춘다(편집은 잠김). 씬을 누르면 편집으로 돌아온다 */
  function pause() {
    if (!playing) return;
    cancelAnimationFrame(raf);
    playing = false;
    drawTransport();
    c.onTransport?.();
  }
  /** 재생·미리보기를 끝내고 지금 걸쳐 있는 씬으로 맞춘다 */
  function halt(redraw) {
    if (!locked()) return;
    cancelAnimationFrame(raf);
    playing = false; ui.preview = false;
    root.classList.remove('locked');
    const sc = scenes();
    if (sc.length) {
      const { i } = locate(sc, time);
      project.scene = sc[i].id;
      showAt(i);
      time = Math.max(time, timeline(sc).marks[i].arrive);
    }
    rebuild();
    c.save();
    if (redraw) c.drawAll(); else c.onTransport?.();
  }
  function scrub(t) {
    if (scenes().length < 2) return;
    if (playing) pause();
    if (!ui.preview) { engine.select(null); ui.preview = true; root.classList.add('locked'); heads.forEach((el) => el.classList.remove('on')); drawTransport(); }
    seek(t);
  }
  const toggle = () => (playing ? pause() : play());

  // ── 왼쪽 패널 ────────────────────────────────────────
  function secScenes() {
    const sc = scenes(), i = cur();
    return h('div.sec.scenes',
      h('div.sec-head', h('span', '씬 (큐)', h('small', `${sc.length}/${MAX_SCENES}`)),
        !readOnly && h('button.iconbtn.sm.accent', { title: '지금 씬 다음에 새 씬 추가', onclick: addScene }, icon(I.plus, 15))),
      sc.map((s, n) => h(`div.layer.view.scene${n === i ? '.on' : ''}`, { onclick: (e) => { if (!e.target.closest('input, button')) go(s.id); }, title: n === i ? '지금 보는 씬' : '클릭해서 이 씬으로' },
        h('kbd', n + 1),
        readOnly || n !== i ? h('span.lname', s.name) : h('input.lname-in', { value: s.name, maxLength: 60, spellcheck: false, onchange: (e) => setScene(s, { name: e.target.value.trim() || s.name }) }),
        h('small', `${n ? `${fmt(s.move, 1)}s → ` : ''}${fmt(s.hold, 1)}s`),
        !readOnly && n === i && n > 0 && h('button.iconbtn.sm', { title: '앞으로', onclick: () => moveScene(s.id, -1) }, '↑'),
        !readOnly && n === i && n < sc.length - 1 && h('button.iconbtn.sm', { title: '뒤로', onclick: () => moveScene(s.id, 1) }, '↓'),
        !readOnly && n === i && h('button.iconbtn.sm', { title: '이 씬 삭제', onclick: armed(() => removeScene(s.id)) }, icon(I.close, 13)))),
      !sc.length && h('p.muted.small', readOnly ? '씬이 없습니다.' : '＋ 버튼으로 첫 씬을 만드세요. 씬마다 LED·스크린·배튼·프로젝터·조명·배우의 위치와 상태를 다르게 잡고, 씬 사이를 이어서 재생합니다.'));
  }
  function secElements() {
    const list = elements(project);
    return h('div.sec',
      h('div.sec-head', h('span', '요소', h('small', `키 있음 ${list.filter((e) => hasTrack(project, e.id)).length}`))),
      list.map((e) => {
        const on = ui.sel?.kind === e.sel && ui.sel.id === e.id, tracked = hasTrack(project, e.id);
        return h(`div.layer${on ? '.on' : ''}${e.el.visible === false ? '.off' : ''}`, { onclick: () => !locked() && engine.select({ kind: e.sel, id: e.id }), ondblclick: () => engine.frameSelection() },
          h(`i.kd${scenes()[cur()]?.keys[e.id] ? '.on' : tracked ? '.inh' : ''}`), h('span.lname', e.el.name),
          h('small', e.kind === 'projector' ? '프로젝터' : e.kind === 'light' ? '조명' : e.kind === 'actor' ? '배우' : ''));
      }),
      !list.length && h('p.muted.small', '무대·프로젝터·조명 작업 공간에서 요소를 먼저 넣으세요.'));
  }

  // ── 오른쪽: 씬 정보 ──────────────────────────────────
  function drawInspector() {
    const sc = scenes(), i = cur(), s = sc[i];
    if (!s) {
      return fill(elRight, h('div.insp-head', h('b.title', '씬 · 키프레임')),
        h('div.sec', h('p.muted', '씬(큐)마다 무대 요소의 위치와 상태를 키로 잡아 공연 흐름을 미리 봅니다.'),
          h('ol.steps', h('li', '왼쪽 ＋ 로 첫 씬을 만듭니다. 지금 배치가 시작 상태가 됩니다.'), h('li', '씬을 하나 더 만들고 달라질 요소(LED, 스크린, 배튼, 조명, 배우…)를 옮깁니다. 옮긴 것만 그 씬에 키가 잡힙니다.'), h('li', '아래 재생 버튼(스페이스)으로 씬 사이의 움직임을 확인합니다.')),
          !readOnly && h('div.btnrow', h('button.btn.primary', { onclick: addScene }, icon(I.plus, 14), '첫 씬 만들기'))));
    }
    const n = Object.keys(s.keys).length, tl = timeline(sc);
    fill(elRight,
      h('div.insp-head', h('kbd.big', i + 1), readOnly ? h('b.title', s.name) : h('input.title', { value: s.name, maxLength: 60, onchange: (e) => setScene(s, { name: e.target.value.trim() || s.name }) })),
      h('div.sec', h('div.sec-head', h('span', '시간')),
        c.field('이동 시간', c.numInput(i ? s.move : 0, { min: 0, max: 600, step: 0.5, onInput: (v) => i && setScene(s, { move: Math.max(0, Math.min(600, v)) }, false), onCommit: () => { drawDock(); c.drawLeft(); } }), '초'),
        c.field('머무는 시간', c.numInput(s.hold, { min: 0, max: 3600, step: 0.5, onInput: (v) => setScene(s, { hold: Math.max(0, Math.min(3600, v)) }, false), onCommit: () => { drawDock(); c.drawLeft(); } }), '초'),
        c.field('움직임', h('select', { disabled: readOnly || !i, onchange: (e) => setScene(s, { ease: e.target.value }) },
          h('option', { value: 'smooth', selected: s.ease !== 'linear' }, '부드럽게 출발·도착'), h('option', { value: 'linear', selected: s.ease === 'linear' }, '일정한 속도'))),
        h('p.muted.small', i ? '이동 시간 동안 앞 씬의 상태에서 이 씬의 상태로 움직이고, 머무는 시간만큼 멈춰 있습니다.' : '첫 씬은 시작 상태라 이동 시간이 없습니다.')),
      h('div.sec', h('div.sec-head', h('span', '이 씬')),
        h('dl.spec', h('dt', '키 잡힌 요소'), h('dd', `${n}개`), h('dt', '전체 길이'), h('dd', clock(tl.total)), h('dt', '이 씬 시작'), h('dd', clock(tl.marks[i].start))),
        h('p.muted.small', '요소를 고르면 인스펙터 맨 위 “씬 키”에서 키를 넣고 뺄 수 있습니다. 아래 표의 ◆는 키가 있는 칸, ·는 앞 씬 값을 따르는 칸입니다.')),
      h('div.sec', h('p.muted.small', '한계: 움직임은 씬과 씬 사이의 직선 보간입니다(위치·각도를 같은 비율로). 곡선 경로, 요소마다 다른 타이밍, 음악·타임코드 동기는 없습니다. 입력 영상은 씬이 바뀌기 시작할 때 전환되고 페이드는 없습니다. 영상 파일 자체의 재생 위치는 씬과 연동되지 않습니다.')));
  }

  // ── 아래: 키프레임 표 ────────────────────────────────
  function drawTransport() {
    if (!elPlay) return;
    fill(elPlay, icon(playing ? I.pause : I.play, 15));
    elPlay.title = playing ? '일시정지 (스페이스)' : '재생 (스페이스)';
    elDock.classList.toggle('preview', !!ui.preview && !playing);
  }
  function drawDock() {
    const sc = scenes(), i = cur(), tl = timeline(sc);
    if (ui.ws !== 'show') { elDock.hidden = true; return; }
    elDock.hidden = false;
    heads = [];
    if (!sc.length) { elPlay = elScrub = elClock = null; return fill(elDock, h('div.dock-empty', '씬을 만들면 여기에 씬별 키프레임 표가 나타납니다.', !readOnly && h('button.btn.sm', { onclick: addScene }, icon(I.plus, 13), '첫 씬 만들기'))); }
    const tracked = elements(project).filter((e) => hasTrack(project, e.id));
    elPlay = h('button.iconbtn.playbtn', { onclick: toggle });
    elScrub = h('input.scrub', { type: 'range', min: 0, max: Math.max(tl.total, 0.1), step: 0.05, value: time, disabled: sc.length < 2, title: '끌어서 씬 사이의 중간 상태 보기',
      oninput: (e) => scrub(+e.target.value) });
    elClock = h('span.clock');
    const chip = (label, on, title, fn) => h(`button.chip.sm${on ? '.on' : ''}`, { title, onclick: fn }, label);
    fill(elDock,
      h('div.dock-bar',
        h('button.iconbtn', { title: '앞 씬 (PageUp)', onclick: () => step(-1) }, icon(I.prev, 15)),
        elPlay,
        h('button.iconbtn', { title: '다음 씬 (PageDown)', onclick: () => step(1) }, icon(I.next, 15)),
        elClock, elScrub,
        h('span.preview-note', '미리보기 중 · 씬을 누르면 편집으로 돌아갑니다'),
        chip('반복', ui.loop, '끝까지 가면 처음부터 다시', () => { ui.loop = !ui.loop; try { localStorage.setItem('onesim.loop', ui.loop ? '1' : '0'); } catch { /* noop */ } drawDock(); }),
        !readOnly && chip('자동 키', ui.autoKey, '켜면 두 번째 씬부터는 요소를 옮기기만 해도 그 씬에 키가 잡힙니다. 끄면 “키 추가”를 누른 요소만 기록합니다.', () => { ui.autoKey = !ui.autoKey; try { localStorage.setItem('onesim.autoKey', ui.autoKey ? '1' : '0'); } catch { /* noop */ } drawDock(); }),
        !readOnly && h('button.btn.sm', { onclick: addScene }, icon(I.plus, 13), '씬')),
      h('div.dock-grid', { style: { gridTemplateColumns: `minmax(120px, 190px) repeat(${sc.length}, minmax(92px, 1fr))` } },
        h('div.dg-corner', '요소 \\ 씬'),
        sc.map((s, n) => {
          const el = h(`button.dg-head${n === i && !ui.preview ? '.on' : ''}`, { onclick: () => go(s.id), title: `${s.name} — 클릭해서 이 씬 편집` },
            h('b', `${n + 1}. ${s.name}`), h('small', `${n ? `이동 ${fmt(s.move, 1)}s · ` : ''}머묾 ${fmt(s.hold, 1)}s`));
          heads.push(el);
          return el;
        }),
        tracked.map((e) => [
          h(`button.dg-name${ui.sel?.id === e.id ? '.on' : ''}`, { onclick: () => !locked() && engine.select({ kind: e.sel, id: e.id }), title: e.el.name }, e.el.name),
          sc.map((s, n) => {
            const has = !!s.keys[e.id];
            return h(`button.dg-cell${has ? '.key' : ''}${n === i ? '.col' : ''}`, {
              title: has ? `${s.name}: 키 있음 — 클릭해서 이 씬에서 선택` : readOnly ? '' : `${s.name}: 앞 씬 값을 따름 — 클릭해서 키 추가`,
              onclick: () => {
                if (has) { if (n !== i || locked()) go(s.id); engine.select({ kind: e.sel, id: e.id }); }
                else if (!readOnly) { halt(); addKey(e, n); }
              } }, h('i'));
          }),
        ]),
        !tracked.length && h('div.dg-none', { style: { gridColumn: `1 / span ${sc.length + 1}` } },
          sc.length < 2 ? '씬을 하나 더 만든 뒤 요소를 옮기면 그 요소의 줄이 여기에 생깁니다.' : '아직 키가 잡힌 요소가 없습니다. 두 번째 씬부터 요소를 옮기거나, 요소를 고르고 “이 씬에 키 추가”를 누르세요.')));
    drawTransport();
    paint(ui.preview ? locate(sc, time).i : -1);
  }

  return { record, rebuild, go, step, addScene, keySection, secScenes, secElements, drawInspector, drawDock, toggle, halt, locked, cur, playing: () => playing,
    reset() { halt(); rebuild(); if (scenes().length) time = timeline(scenes()).marks[cur()].arrive; } };
}
