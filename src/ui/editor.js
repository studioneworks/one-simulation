import { h, icon, I, fmt, fmtInt, toast, download, armed, fill, EMBED, IOS_APP } from './dom.js';
import { GFX, GFX_ORDER } from '../scene/post.js';
import { accept, TOUCH, STANDALONE, WIN } from '../platform.js';
import { Engine, optics, fmtLux, fmtLen, SAMPLE_UV, QC_DEFAULT, halfGainOf } from '../scene/engine.js';
import { MAX_PROJECTORS } from '../scene/surfaceMaterial.js';
import { BRANDS, MODELS, SOURCES, getModel, getLens, lensesFor, shiftRange, shiftCombo, SHIFT_COMBO_WARN, clamp, allModels, setCustomModels, CUSTOM_BRAND, PIC_MODES, PIC_MODE_DEFAULT, EDGE_DEFAULT, LIGHT_LIFE_H } from '../data/projectors.js';
import { openLensFinder, openCustomModel, openCompare, equipment } from './tools.js';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { createLighting } from './lighting.js';
import { createShow } from './show.js';
import { VENUES } from '../scene/venues.js';
import { applyAt, dropKeys } from '../scene/show.js';
import { MATERIALS } from '../scene/materials.js';
import { WHITE_LUX, WORK_LUX, CONTRAST } from '../scene/lights.js';
import { POSES, LOOKS } from '../scene/actor.js';
import { resizeBlocked, actorHeight } from '../scene/resize.js';
import { SCREENS } from '../scene/screens.js';
import { saveProject, newProjector, uid, idbPut, idbDel, encodeShare, exportBundle, requestPersistence, EXTRA_EXT, MAX_EXTRAS, MAX_VARIANTS } from '../store.js';
import { go } from '../main.js';
import { DESKTOP, desk, once } from '../desktop.js';
import { NDI, IOS_NDI } from '../nativeVideo.js';
import { SOURCES as INPUTS, getSource, openSource, openNdi, openSyphon, closeSource, onSourcesChange, INPUT_QUALITIES, INPUT_SIDE, isPresetQuality, inputQuality, setInputQuality, setLiveFps } from '../scene/sources.js';
import { LOGO } from './home.js';
import { openReport } from './report.js';

const MODE_LIST = [
  ['layout', '배치'], ['pattern', '투사 화면'], ['absolute', 'Absolute'], ['norm', 'Norm'], ['deviation', 'Deviation'], ['density', '픽셀 밀도'],
];
const HEAT = ['absolute', 'norm', 'deviation', 'density'];
// 작업 공간: 하는 일에 따라 왼쪽 목록·오른쪽 인스펙터·아래 패널이 바뀐다
const WORKSPACES = [
  ['stage', '무대', I.stage, '스크린·세트·배우를 놓고 재질을 정합니다'],
  ['proj', '프로젝터', I.proj, '장비·렌즈를 고르고 밝기와 커버리지를 확인합니다'],
  ['light', '조명', I.bulb, '스팟·워시·무빙 조명을 걸고 분위기를 봅니다'],
  ['show', '씬', I.film, '씬마다 요소의 위치를 키로 잡아 공연을 재생합니다'],
];

export async function openEditor(app, project, { readOnly = false }) {
  const ui = { sel: null, lensId: null, lensExpanded: false, gizmo: 'translate' };
  try { ui.ws = localStorage.getItem('onesim.ws'); } catch { /* noop */ }
  if (!WORKSPACES.some(([k]) => k === ui.ws)) ui.ws = readOnly ? 'stage' : 'proj';
  const unknownVenue = project.objects.find((o) => o.type === 'venue' && !VENUES[o.venue]);
  if (unknownVenue) setTimeout(() => toast(`이 버전의 앱에는 “${unknownVenue.name}” 극장 모형이 없어 비워 두었습니다. 앱을 최신 버전으로 업데이트해 주세요.`), 600);
  if (project.scenes?.length) applyAt(project, Math.max(0, project.scenes.findIndex((s) => s.id === project.scene)));   // 저장된 값이 재생 도중 상태일 수 있으니 지금 씬으로 맞춘다
  const history = [JSON.stringify(project)];
  const future = [];   // 실행 취소한 상태들 (다시 실행용). 새로 고치면 비운다
  let saveTimer = null, stats = null, scale = null, disposed = false, show = null;
  let elStats = h('div');   // 씬을 불러오는 동안에도 통계 콜백이 올 수 있어 먼저 만들어 둔다

  // ── 골격 ────────────────────────────────────────────
  const elTop = h('header.topbar');
  const elLeft = h('aside.side.left');
  const elRight = h('aside.side.right');
  const elView = h('div.viewport');
  const elLegend = h('div.legend');
  const elTip = h('div.tip', { hidden: true });
  const elLensBar = h('div.lensbar', { hidden: true });
  const elHint = h('div.hint');
  const elViewbar = h('div.viewbar');
  const elStage = h('div.stage', elView, elViewbar, elLegend, elTip, elLensBar, elHint);
  const elDock = h('div.dock', { hidden: true });
  const root = h(`div.editor${readOnly ? '.readonly' : ''}`, elTop, h('div.body', elLeft, h('div.center', elStage, elDock), elRight));
  app.append(root);

  // 양옆 패널 접기: 3D 뷰를 넓게 쓴다(가장자리 손잡이, Tab은 둘 다). 이 기기에 기억한다
  const panels = { left: true, right: true };
  try { Object.assign(panels, JSON.parse(localStorage.getItem('onesim.panels') || '{}')); } catch { /* 기본값 */ }
  const elFoldL = h('button.panelfold.l', { onclick: () => setPanels({ left: !panels.left }) });
  const elFoldR = h('button.panelfold.r', { onclick: () => setPanels({ right: !panels.right }) });
  elStage.append(elFoldL, elFoldR);
  function setPanels(patch) {
    Object.assign(panels, patch);
    root.classList.toggle('hide-left', !panels.left);
    root.classList.toggle('hide-right', !panels.right);
    elFoldL.textContent = panels.left ? '‹' : '›';
    elFoldR.textContent = panels.right ? '›' : '‹';
    elFoldL.title = `${panels.left ? '왼쪽 목록 접기' : '왼쪽 목록 펼치기'} (Tab: 양쪽)`;
    elFoldR.title = `${panels.right ? '오른쪽 인스펙터 접기' : '오른쪽 인스펙터 펼치기'} (Tab: 양쪽)`;
    if (patch) { try { localStorage.setItem('onesim.panels', JSON.stringify(panels)); } catch { /* 저장 불가 */ } }
  }
  setPanels();

  const engine = new Engine(elView, {
    readOnly,
    onSelect: (sel) => {
      if (sel && show?.locked()) return engine.select(null, true);   // 재생·미리보기 중에는 고르지 않는다
      ui.sel = sel; drawLeft(); drawRight(); if (shownGizmo !== engine.gizmoMode) drawTop(); if (ui.ws === 'show') show.drawDock();
    },
    onGizmo: (sel) => { if (engine.dragging && engine.gizmoMode === 'scale') drawHint(sizeHint(O(sel.id))); if (!root.querySelector('.side.right :focus')) drawRight(); },
    onCommit: () => { save(); drawHint(); },
    onAimDone: () => drawHint(),
    onStats: (s, sc) => { stats = s; scale = sc; drawLegend(); drawStats(); },
    onHover: (hov) => drawTip(hov),
    onFrame: (rect) => placeLensBar(rect),
    onMeasure: (a, b) => {
      (project.measures ||= []).push({ id: uid(), a: a.map((x) => +x.toFixed(3)), b: b.map((x) => +x.toFixed(3)) });
      if (project.measures.length > 60) project.measures.shift();
      engine._drawMeasures(); drawLeft(); drawHint(); save();
    },
    onSpeed: (v) => { drawHint(`이동 속도 ${fmt(v, 1)} m/s`); clearTimeout(speedTimer); speedTimer = setTimeout(() => drawHint(), 1200); },
  });
  let speedTimer = null, shownGizmo = 'translate';
  const navPref = () => { try { return localStorage.getItem('onesim.nav'); } catch { return null; } };
  ui.nav = navPref() || (readOnly || TOUCH ? 'orbit' : 'unreal');   // 아이패드는 손가락 조작이 자연스러운 오빗이 기본
  engine.setNavMode(ui.nav);
  const elNav = h('button.navchip', { title: '시점 조작 방식 전환', onclick: () => {
    ui.nav = ui.nav === 'unreal' ? 'orbit' : 'unreal';
    try { localStorage.setItem('onesim.nav', ui.nav); } catch { /* noop */ }
    engine.setNavMode(ui.nav); drawNav(); drawHint();
  } });
  // 화질: 끔(예전의 가벼운 화면) → 낮음 → 중간 → 높음. 기기 성능에 따라 고르는 값이라 프로젝트가 아니라 이 기기에 저장한다
  try { ui.gfx = localStorage.getItem('onesim.gfx'); } catch { ui.gfx = null; }
  if (!GFX[ui.gfx]) ui.gfx = TOUCH && !IOS_APP ? 'low' : 'mid';   // 아이패드 앱은 렌더를 맡는 기기라 중간부터(칩에서 바꿀 수 있음)
  engine.setGfx(ui.gfx);
  const elGfx = h('button.navchip', { title: '사실적 화면(광택·요철·환경광·부드러운 그림자, 중간부터 구석 음영·빛 번짐). 느리면 낮추거나 끄세요. 히트맵 같은 측정 화면에는 적용되지 않습니다', onclick: () => {
    ui.gfx = GFX_ORDER[(GFX_ORDER.indexOf(ui.gfx) + 1) % GFX_ORDER.length];
    try { localStorage.setItem('onesim.gfx', ui.gfx); } catch { /* noop */ }
    engine.setGfx(ui.gfx); drawGfx();
  } });
  function drawGfx() { fill(elGfx, '화질 ', h('b', GFX[ui.gfx].name)); elGfx.classList.toggle('on', ui.gfx !== 'off'); }
  drawGfx();
  // 프레임 상한: 60 또는 30. 애프터 이펙트 같은 무거운 앱과 같이 켤 때 30으로 두면 그리는 횟수가 절반이 된다. 화질은 그대로이고 이 기기에 저장한다
  try { ui.fps = +localStorage.getItem('onesim.fps') === 30 ? 30 : 60; } catch { ui.fps = 60; }
  engine.setFpsCap(ui.fps); setLiveFps(ui.fps);
  const elFps = h('button.navchip', { title: '1초에 최대 몇 번 그릴지 고릅니다. 30으로 두면 시점 이동·씬 재생·입력 영상이 1초에 30번까지만 그려져 다른 앱(애프터 이펙트 등)과 같이 켤 때 가벼워집니다. 화질은 바뀌지 않습니다', onclick: () => {
    ui.fps = ui.fps === 30 ? 60 : 30;
    try { localStorage.setItem('onesim.fps', String(ui.fps)); } catch { /* noop */ }
    engine.setFpsCap(ui.fps); setLiveFps(ui.fps); drawFps();
  } });
  function drawFps() { fill(elFps, '프레임 ', h('b', String(ui.fps))); elFps.classList.toggle('on', ui.fps === 30); }
  drawFps();
  const elSnap = h('button.navchip', { title: '기즈모로 옮길 때 일정 간격으로 맞춥니다 (이동·크기 간격 · 회전 5°)', onclick: () => {
    const steps = [0, 0.1, 0.5, 1];
    ui.snap = steps[(steps.indexOf(ui.snap) + 1) % steps.length];
    try { localStorage.setItem('onesim.snap', String(ui.snap)); } catch { /* noop */ }
    engine.setSnap(ui.snap); drawSnap();
  } });
  // 전체 화면(발표) 보기: 패널을 숨기고 3D 뷰만. AirPlay·외부 모니터 미러링이나 Stage Manager 외부 디스플레이에 띄울 때
  const elFull = h('button.navchip', { title: '패널을 숨기고 3D 뷰만 크게 봅니다 (Esc로 돌아오기)', onclick: () => setPresent(!ui.present) });
  function setPresent(on) {
    ui.present = !!on;
    root.classList.toggle('present', ui.present);
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (ui.present && !fsEl && !STANDALONE) {
      const req = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
      try { req?.call(document.documentElement)?.catch?.(() => {}); } catch { /* 지원 안 함: 패널만 숨김 */ }
    } else if (!ui.present && fsEl) {
      try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); } catch { /* noop */ }
    }
    fill(elFull, ui.present ? '패널 ' : '전체 화면 ', h('b', ui.present ? '보이기' : '보기'));
    if (ui.viewer) drawViewer();
  }
  const onFsChange = () => { if (ui.present && !(document.fullscreenElement || document.webkitFullscreenElement) && !STANDALONE) setPresent(false); };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  // 무대 뷰: 객석 정면에서 투사 화면과 무대(배우)만. 프로젝터·투사 범위 선·격자·라벨은 숨기고 객석 조명을 끈 상태로 그린다
  const elStageBtn = h('button.navchip', { title: '객석 정면에서 무대와 투사 영상만 봅니다 — 프로젝터·선·격자·라벨 숨김 (V)', onclick: () => setStage(!ui.stage) });
  const elEdges = h('button.navchip', { title: '투사 화면 가장자리의 테두리 선', onclick: () => {
    if (ui.stage) { ui.stageEdges = !ui.stageEdges; engine.setStageEdges(ui.stageEdges); drawStageChips(); }
    else setSettings({ showEdges: project.settings.showEdges === false }, false);
  } });
  function setStage(on) {
    ui.stage = !!on;
    if (ui.stage && ui.measure) setMeasure(false);
    if (ui.stage) { ui.stageEdges = false; engine.setLensView(null); }
    engine.setStageView(ui.stage);
    root.classList.toggle('stageview', ui.stage);
    if (!ui.stage && ui.lensId) engine.setLensView(ui.lensId, ui.lensExpanded);
    drawStageChips(); drawLegend(); drawLensBar(); drawHint(); drawFall(); drawModes();
  }
  function drawStageChips() {
    fill(elStageBtn, '무대 뷰 ', h('b', ui.stage ? '끄기' : '보기'));
    elStageBtn.classList.toggle('on', !!ui.stage);
    const on = ui.stage ? ui.stageEdges : project.settings.showEdges !== false;
    fill(elEdges, '테두리 선 ', h('b', on ? '켬' : '끔'));
    fill(elLux, '합계 조도 ', h('b', project.settings.showLux !== false ? '켬' : '끔'));
    elLux.classList.toggle('on', project.settings.showLux !== false);
    elLux.hidden = !!ui.stage;
  }
  const elChips = h('div.chips', elStageBtn, elEdges, elFull, elNav, elGfx, elFps);
  elStage.append(elChips);
  // 칩이 좁은 창에서 두 줄이 되면 조작 안내를 그 위로 올린다
  const chipsRO = typeof ResizeObserver === 'function' ? new ResizeObserver(() => elStage.style.setProperty('--chips-h', `${elChips.offsetHeight}px`)) : null;
  chipsRO?.observe(elChips);
  const elFall = h('button.navchip.fall', { title: '배치·테스트 패턴 화면에 거리와 입사각에 따른 밝기 감소를 반영합니다 (히트맵 수치는 항상 반영)', onclick: () => setSettings({ falloff: project.settings.falloff === false }) });
  elChips.append(elFall);
  const elReal = h('button.navchip.real', { title: '투사 영상·조명·작업등을 같은 조도 기준(씬 분석 패널의 흰색 기준)으로 그립니다. 끄면 영상 내용을 확인하기 위한 상대 밝기라서 프로젝터 밝기나 조명의 영향을 비교할 수 없습니다', onclick: () => toggleReal() });
  elChips.append(elReal);
  const elLux = h('button.navchip', { title: '켜진 모든 프로젝터를 더한 조도를 투사 화면 위에 표시합니다. 겹친 곳은 합계와 프로젝터별 값이 함께 나옵니다 (무대 조명과 주변광은 빼고)', onclick: () => setSettings({ showLux: project.settings.showLux === false }, false) });
  elChips.append(elLux);
  function toggleReal() {
    const on = !project.settings.real;
    setSettings({ real: on });
    if (on && !ui.stage && project.settings.mode === 'pattern' && (project.settings.lighting === false || (project.settings.work ?? 100) > 0)) {
      const w = project.settings.lighting === false ? 100 : (project.settings.work ?? 100);
      toast(`실제 밝기: 작업등 ${w}%(약 ${Math.round((project.settings.workLux ?? WORK_LUX) * w / 100)} lx)가 영상 위에도 더해집니다. 공연 상태는 조명 설정에서 작업등을 0%로 내리거나 무대 뷰(V)로 보세요.`);
    }
  }
  if (!readOnly) elChips.append(elSnap);
  try { ui.snap = +localStorage.getItem('onesim.snap') || 0; } catch { ui.snap = 0; }
  engine.setSnap(ui.snap);
  function drawSnap() { fill(elSnap, '스냅 ', h('b', ui.snap ? `${ui.snap} m` : '끔')); }
  drawSnap();
  drawStageChips();
  function drawFall() {
    const s = project.settings;
    elFall.hidden = !!ui.stage || !['layout', 'pattern'].includes(s.mode);
    fill(elFall, '거리 밝기 ', h('b', s.falloff === false ? '끔' : '켬'));
    elReal.hidden = !ui.stage && s.mode !== 'pattern';
    elReal.classList.toggle('on', !!s.real);
    fill(elReal, '실제 밝기 ', h('b', s.real ? '켬' : '끔 (영상 확인용)'));
    if (s.real) elFall.hidden = true;   // 실제 밝기에는 거리·각도가 이미 들어 있다
  }
  drawFall();
  function drawNav() { fill(elNav, '시점 ', h('b', ui.nav === 'unreal' ? '언리얼' : '오빗')); }
  drawNav();
  fill(elFull, '전체 화면 ', h('b', '보기'));
  await engine.setProject(project);
  engine.frameAll();
  if (!readOnly) requestPersistence();

  // ── 상태 변경 ───────────────────────────────────────
  const P = (id) => project.projectors.find((p) => p.id === id);
  const O = (id) => project.objects.find((o) => o.id === id);
  const Lt = (id) => (project.lights || []).find((l) => l.id === id);

  // 조명·씬 작업 공간은 따로 둔 모듈이 그린다. 에디터의 공용 도구를 넘겨준다
  const ctx = {
    project, engine, ui, readOnly, root, elRight, elDock,
    save: () => save(), drawLeft: () => drawLeft(), drawRight: () => drawRight(), drawAll: () => drawAll(), drawHint: (t) => drawHint(t),
    setSettings: (p, r) => setSettings(p, r), applySources: () => applySources(),
    row: (...a) => row(...a), field: (...a) => field(...a), numInput: (...a) => numInput(...a), slider: (...a) => slider(...a), vec3: (...a) => vec3(...a),
    keySection: (e) => show.keySection(e),
    onTransport: () => drawViewer(), onScene: (i) => markScene(i),
  };
  const lighting = createLighting(ctx);
  show = createShow(ctx);

  // ── 관람 화면 ───────────────────────────────────────
  // 공유 링크를 받은 사람(연출·디자이너)이 처음 보는 화면: 무대 뷰만 크게, 아래에 씬과 시점 버튼만 둔다. "자세히 보기"로 읽기 전용 편집 화면으로 넘어간다
  const elVbar = h('div.vbar', { hidden: true });
  elStage.after(elVbar);   // 3D 뷰를 가리지 않게 아래에 따로 둔다
  let vChips = [], vNow = -1;
  function setViewer(on) {
    ui.viewer = !!on;
    root.classList.toggle('viewer', ui.viewer);
    if (ui.viewer) {
      engine.select(null);
      if (ui.lensId) setLens(null);
      if (HEAT.includes(project.settings.mode)) { project.settings.mode = 'pattern'; engine.applySettings(); }   // 측정 화면이 아니라 영상이 맺힌 모습으로
    } else if (ui.present) setPresent(false);
    setStage(ui.viewer);
    drawAll();
    // 패널이 사라져 3D 뷰 크기가 바뀐 다음에 정면을 다시 맞춘다
    if (ui.viewer) setTimeout(() => { if (!disposed && ui.viewer) engine.frameStage(); }, 120);
  }
  function markScene(i) {
    if (i === vNow) return;
    vNow = i;
    vChips.forEach((el, n) => el.classList.toggle('on', n === i));
  }
  function goView(v) {
    if (engine.stage) { engine.camera.fov = engine.stage.fov; engine.camera.updateProjectionMatrix(); }   // 저장한 시점은 저장할 때의 화각으로
    engine.setView(v);
  }
  function drawViewer() {
    elVbar.hidden = !ui.viewer;
    if (!ui.viewer) return;
    const sc = project.scenes || [], playing = show.playing();
    vNow = show.locked() && vNow >= 0 ? vNow : show.cur();
    vChips = sc.map((s, n) => h(`button.vchip${n === vNow ? '.on' : ''}`, { onclick: () => (n === show.cur() + 1 && !show.locked() ? show.next() : show.go(s.id)) }, h('small', String(n + 1)), s.name));
    fill(elVbar,
      sc.length > 1 && h('div.vrow',
        h(`button.vplay${playing ? '.on' : ''}`, { title: '씬을 처음부터 끝까지 이어서 봅니다 (스페이스: 다음 씬으로)', onclick: () => show.toggle() }, icon(playing ? I.pause : I.play, 15), playing ? '멈춤' : '재생'),
        h('div.vlist', vChips)),
      h('div.vrow',
        h('span.vlabel', '시점'),
        h('div.vlist',
          h('button.vchip', { title: '객석 정면에서 무대 전체', onclick: () => engine.frameStage() }, '무대 정면'),
          (project.views || []).map((v) => h('button.vchip', { onclick: () => goView(v) }, v.name))),
        h('button.vchip.vfull', { onclick: () => setPresent(!ui.present) }, ui.present ? '전체 화면 끝내기' : '전체 화면')),
      h('p.vhelp', TOUCH ? '한 손가락으로 돌려 보고, 두 손가락으로 확대합니다.' : '드래그해서 돌려 보고, 휠로 확대합니다.'));
  }

  function setWs(ws) {
    if (ws === ui.ws) return;
    show.halt();
    ui.ws = ws;
    try { localStorage.setItem('onesim.ws', ws); } catch { /* noop */ }
    if (ws !== 'proj' && HEAT.includes(project.settings.mode)) setSettings({ mode: ws === 'stage' ? 'layout' : 'pattern' }, false);   // 히트맵은 프로젝터 작업용
    drawAll();
    if (ws === 'show') show.shoot();
  }

  function save() {
    if (readOnly) return;
    show.record();   // 씬이 있으면 바뀐 값을 지금 씬의 키에 적는다
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      if (disposed) return;
      const json = JSON.stringify(project);
      commitHistory(json);
      const ok = saveProject(project, engine.snapshot(360));
      if (DESKTOP) return;   // 상태 표시는 디스크 기록 결과(desk 이벤트)로 갱신
      drawTopStatus(ok ? '브라우저에 저장됨' : '⚠ 브라우저 저장 실패 — 파일로 저장하세요');
      if (!ok && !warnedSave) { warnedSave = true; toast('브라우저 저장 공간에 기록하지 못했습니다. “파일 저장”으로 보관해 주세요.'); }
    }, 500);
    drawTopStatus('저장 중…');
  }

  let warnedSave = false;
  /** 프로젝트(+가져온 3D 모델)를 .onesim 파일 하나로 저장. 지원 브라우저에서는 같은 파일에 덮어쓴다 */
  /** 지금 3D 화면을 PNG로 저장(맥 앱은 저장 대화상자, 브라우저는 다운로드, 아이패드는 공유·파일 저장, 미리보기는 클립보드) */
  const SHOT_SCALES = [[1, '화면 크기'], [2, '2배 (고화질)'], [4, '4배 (인쇄용)']];
  const shotScale = () => { const v = +localStorage.getItem('onesim.shotScale'); return SHOT_SCALES.some(([k]) => k === v) ? v : 2; };
  /** 카메라 버튼: 배율을 고르는 작은 메뉴. 고른 배율은 기억해서 P 키에도 쓴다 */
  function openShotMenu(e) {
    e.stopPropagation();
    document.querySelector('.shotmenu')?.remove();
    const b = e.currentTarget.getBoundingClientRect();
    const close = () => { menu.remove(); window.removeEventListener('pointerdown', away, true); };
    const away = (ev) => { if (!menu.contains(ev.target)) close(); };
    const cur = shotScale();
    const menu = h('div.shotmenu', { style: { top: `${b.bottom + 6}px`, right: `${Math.max(8, innerWidth - b.right)}px` } },
      h('div.shotmenu-head', '스크린샷 (PNG)'),
      SHOT_SCALES.map(([k, label]) => h(`button${k === cur ? '.on' : ''}`, { onclick: () => { localStorage.setItem('onesim.shotScale', k); close(); takeScreenshot(k); } },
        label, h('small', shotSize(k)))));
    document.body.append(menu);
    setTimeout(() => window.addEventListener('pointerdown', away, true));
  }
  function shotSize(k) {
    const c = engine.renderer.domElement, lim = Math.min(8192, engine.renderer.capabilities.maxTextureSize);
    const s = Math.max(1, Math.min(k, lim / Math.max(c.width, c.height)));
    return `${Math.round(c.width * s)} × ${Math.round(c.height * s)}`;
  }
  async function takeScreenshot(scale = shotScale()) {
    if (ui.shooting) return;
    ui.shooting = true;
    try {
      if (EMBED) {   // 미리보기는 다운로드가 막혀 있다. 클릭 직후에 Promise째 넘겨야 클립보드 권한이 유지된다
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': engine.screenshot(scale) })]);
        return toast('스크린샷을 클립보드에 복사했습니다.');
      }
      const blob = await engine.screenshot(scale);
      const d = new Date(), z = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
      const name = `${project.name.replace(/[\\/:*?"<>|]/g, '_')} ${stamp}`;
      if (DESKTOP) {
        const b64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(blob); });
        const path = await desk.exportFile(name, b64, 'png');
        if (path) toast(`스크린샷 저장: ${path}`);
      } else {
        const r = await download(`${name}.png`, blob, 'image/png');
        if (r !== 'cancelled') toast(r === 'native' ? '저장할 위치를 선택해 주세요.' : r === 'shared' ? '스크린샷을 보냈습니다.' : '스크린샷을 내려받았습니다.');
      }
    } catch { toast('스크린샷을 저장하지 못했습니다.'); }
    finally { ui.shooting = false; }
  }

  async function saveFile(saveAs = false) {
    if (DESKTOP) {
      if (saveAs) {   // 라이브러리 밖으로 사본 내보내기
        try {
          const { blob } = await exportBundle(project);
          const path = await desk.exportFile(project.name, await blob.text());
          if (path) toast(`내보냄: ${path}`);
        } catch { toast('내보내지 못했습니다.'); }
        return;
      }
      clearTimeout(saveTimer);
      saveProject(project, engine.snapshot(360));
      toast((await desk.flush(project.id)) ? '프로젝트 폴더에 저장했습니다.' : '저장하지 못했습니다.');
      return;
    }
    const { blob, missing } = await exportBundle(project);
    const name = `${project.name.replace(/[\\/:*?"<>|]/g, '_')}.onesim`;
    try {
      if (window.showSaveFilePicker) {
        if (!ui.fileHandle || saveAs) ui.fileHandle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: '루미음 Simulation 프로젝트', accept: { 'application/json': ['.onesim'] } }] });
        const w = await ui.fileHandle.createWritable();
        await w.write(blob); await w.close();
        toast(`${ui.fileHandle.name} 저장됨` + (missing ? ` (모델 ${missing}개 누락)` : ''));
      } else {
        const r = await download(name, blob);
        if (r === 'cancelled') return;
        toast((r === 'native' ? '저장할 위치를 선택해 주세요.' : r === 'shared' ? '파일을 보냈습니다.' : '다운로드 폴더에 저장했습니다.') + (missing ? ` (모델 ${missing}개 누락)` : ''));
      }
      drawTopStatus(`파일 저장됨 ${new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}`);
    } catch (err) {
      if (err?.name !== 'AbortError') { ui.fileHandle = null; toast('파일을 저장하지 못했습니다.'); }
    }
  }

  function commitHistory(json) {
    if (json === history[history.length - 1]) return;
    history.push(json); if (history.length > 60) history.shift();
    future.length = 0;   // 새 변경이 생기면 다시 실행할 것은 없다
  }

  function flushPending() {   // 0.5초 안에 바뀐 값이 아직 기록 전이면 먼저 기록
    if (!saveTimer) return;
    clearTimeout(saveTimer); saveTimer = null;
    commitHistory(JSON.stringify(project));
  }

  async function restore(json, msg) {
    const prev = JSON.parse(json);
    for (const k of Object.keys(project)) delete project[k];
    Object.assign(project, prev);
    show.halt();
    await engine.setProject(project);
    engine.select(null);
    show.reset();
    sweepSources();
    engine.setLensView(null); ui.lensId = null; ui.lensExpanded = false;
    if (ui.measure) setMeasure(false);
    saveProject(project, engine.snapshot(360));
    drawAll();
    toast(msg);
  }

  async function undo() {
    if (readOnly) return;
    flushPending();
    if (history.length < 2) return toast('더 되돌릴 것이 없습니다');
    future.push(history.pop());
    await restore(history[history.length - 1], '실행 취소');
  }

  async function redo() {
    if (readOnly) return;
    flushPending();
    if (!future.length) return toast('다시 실행할 것이 없습니다');
    const json = future.pop();
    history.push(json); if (history.length > 60) history.shift();
    await restore(json, '다시 실행');
  }

  function setProj(id, patch, redraw) {
    const p = P(id);
    const prevLens = p.lensId, prevModel = p.modelId;
    Object.assign(p, patch);
    const model = getModel(p.modelId), lens = getLens(model, p.lensId);
    if (lens.digitalZoom && (prevLens !== lens.id || prevModel !== model.id)) p.tr = lens.tr[0];  // 디지털 줌은 최대 화면이 기본
    p.lensId = lens.id;
    p.tr = +clamp(p.tr, lens.tr[0], lens.tr[1]).toFixed(3);
    const r = shiftRange(model, lens);
    p.shiftV = clamp(p.shiftV, r.v[0], r.v[1]); p.shiftH = clamp(p.shiftH, r.h[0], r.h[1]);
    engine.syncProjector(id);
    save();
    if (redraw) { drawLeft(); drawRight(); }
    else if (elFlux?.isConnected && ui.sel?.id === id) { fill(elFlux, fluxNote(p)); if (elShift?.isConnected) elShift.hidden = shiftCombo(p.shiftV, p.shiftH, r) <= 1; }
  }
  function setObj(id, patch, redraw) {
    Object.assign(O(id), patch);
    engine.syncObject(id);
    save();
    if (redraw) { drawLeft(); drawRight(); }
  }
  function setSettings(patch, redraw = true) {
    if (ui.stage && 'mode' in patch) setStage(false);   // 모드를 고르면 무대 뷰에서 나와 그 모드로
    Object.assign(project.settings, patch);
    engine.applySettings();
    engine._rebuildLabels();
    if (!readOnly) save();
    drawFall(); drawStageChips();
    if (redraw) { drawTop(); drawLegend(); drawRight(); }
  }

  function addProjector() {
    if (project.projectors.length >= MAX_PROJECTORS) return toast(`프로젝터는 최대 ${MAX_PROJECTORS}대까지 지원합니다.`);
    const last = project.projectors[project.projectors.length - 1];
    const p = newProjector(project, last ? { modelId: last.modelId, lensId: last.lensId, tr: last.tr, pos: [last.pos[0] + 3, last.pos[1], last.pos[2]], rot: [...last.rot], shiftV: last.shiftV, shiftH: last.shiftH } : {});
    // 지금 시점 밖에 생기면 시선 앞 바닥 위 1.5m에 시선 방향을 보게 둔다
    if (!engine.inView(p.pos)) {
      const s = engine.viewSpot(3);
      p.pos = [s.pos[0], +(s.pos[1] + 1.5).toFixed(2), s.pos[2]];
      p.rot = [0, s.yaw, 0];
    }
    project.projectors.push(p);
    engine.syncProjector(p.id);
    engine.select({ kind: 'projector', id: p.id });
    save();
  }
  function duplicateSel() {
    const s = ui.sel;
    if (!s || readOnly) return;
    if (s.kind === 'light') return lighting.duplicate(s.id);
    if (s.kind === 'projector') {
      if (project.projectors.length >= MAX_PROJECTORS) return toast(`프로젝터는 최대 ${MAX_PROJECTORS}대까지 지원합니다.`);
      const src = P(s.id);
      const p = newProjector(project, { ...structuredClone(src), id: uid(), name: `${src.name} 사본`, pos: [src.pos[0] + 2, src.pos[1], src.pos[2]], color: undefined });
      if (!p.color) p.color = newProjector(project).color;
      project.projectors.push(p);
      engine.syncProjector(p.id);
      applySources();
      engine.select({ kind: 'projector', id: p.id });
    } else {
      const src = O(s.id);
      if (src.modelKey || src.type === 'ground') return toast('이 오브젝트는 복제할 수 없습니다.');
      const o = { ...structuredClone(src), id: uid(), name: `${src.name} 사본`, pos: [src.pos[0] + 3, src.pos[1], src.pos[2]] };
      project.objects.push(o);
      engine.syncObject(o.id).then(() => engine.select({ kind: 'object', id: o.id }));
    }
    save();
  }
  function removeSel(sel = ui.sel) {
    if (!sel || readOnly) return;
    if (sel.kind === 'light') return lighting.remove(sel.id);
    dropKeys(project, sel.id);
    if (sel.kind === 'projector') {
      project.projectors = project.projectors.filter((p) => p.id !== sel.id);
      if (ui.lensId === sel.id) setLens(null);
      engine.syncProjector(sel.id);
      sweepSources();
    } else {
      const o = O(sel.id);
      if (o?.modelKey) idbDel(o.modelKey);
      project.objects = project.objects.filter((x) => x.id !== sel.id);
      engine.syncObject(sel.id);
    }
    engine.select(null);
    save();
  }
  async function addObject(type, file) {
    const n = project.objects.filter((o) => o.type === type).length + 1;
    const o = { id: uid(), type, pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, visible: true };
    // 지금 시점 안(시선 앞 바닥)에 카메라를 보게 놓는다. 평면도는 원점에 깐다(축척 맞춤용)
    const spot = (size) => engine.viewSpot(size);
    if (type === 'actor') {
      const look = LOOKS[(n - 1) % LOOKS.length];
      const s = spot(2.5), k = ((n - 1) % 5) - 2;   // 여러 명이면 화면 가로로 0.9m씩 벌려 세운다
      const x = s.pos[0] + s.right.x * k * 0.9, z = s.pos[2] + s.right.z * k * 0.9;
      const floor = engine.floorAt(x, z);   // 무대 단 위라면 그 높이에
      Object.assign(o, { name: `배우 ${n}`, pose: 'stand', look: look.id, pos: [+x.toFixed(2), +(floor ?? s.pos[1]).toFixed(3), +z.toFixed(2)], rot: [0, s.yaw, 0] });
    }
    else if (type === 'box') { const s = spot(5); Object.assign(o, { name: `박스 ${n}`, size: [4, 3, 4], pos: s.pos, rot: [0, s.yaw, 0] }); }
    else if (type === 'plane') { const s = spot(8); Object.assign(o, { name: `스크린 ${n}`, size: [8, 4.5], pos: [s.pos[0], +(s.pos[1] + 1).toFixed(2), s.pos[2]], rot: [0, s.yaw, 0] }); }
    else if (type === 'sample-building') { const s = spot(28); Object.assign(o, { name: `샘플 건물 ${n}`, pos: s.pos, rot: [0, s.yaw, 0] }); }
    let fbx = false;
    if (type === 'image') {
      if (file.size > 40 * 1024 * 1024) return toast('40MB가 넘는 이미지는 쓸 수 없습니다.');
      o.name = `평면도 · ${file.name.replace(/\.[^.]+$/, '')}`.slice(0, 80);
      o.modelKey = `m_${uid()}`;
      o.size = [20, 15];
      await idbPut(o.modelKey, { name: file.name, data: await file.arrayBuffer(), extras: [] });
      project.objects.push(o);
      await engine.syncObject(o.id);
      const g = engine.objs.get(o.id);
      if (g?.userData.missing) { project.objects.pop(); engine.syncObject(o.id); idbDel(o.modelKey); return toast('이미지를 읽지 못했습니다. PNG, JPG, WebP를 지원합니다.'); }
      const [iw, ih] = g.userData.rawSize;
      o.size = [20, +(20 * ih / iw).toFixed(3)];
      await engine.syncObject(o.id);
      engine.select({ kind: 'object', id: o.id });
      save();
      return toast('평면도를 바닥에 깔았습니다. 오른쪽에서 실제 폭(m)을 넣어 축척을 맞추세요.');
    }
    if (type === 'model') {
      // file: 함께 선택한 파일 목록 — 본체(.obj/.glb/.gltf) 1개 + 부속(.mtl/.bin/텍스처)
      let files = [...file];
      // zip 묶음은 풀어서 안의 파일을 그대로 쓴다(폴더 구조는 무시하고 파일 이름으로 연결)
      for (const z of files.filter((f) => /\.zip$/i.test(f.name))) {
        if (z.size > 300 * 1024 * 1024) return toast('300MB가 넘는 zip은 열 수 없습니다.');
        try {
          const out = unzipSync(new Uint8Array(await z.arrayBuffer()), { filter: (f) => !f.name.endsWith('/') && !/(^|\/)(__MACOSX\/|\.)/.test(f.name) && f.originalSize < 300 * 1024 * 1024 });
          for (const [path, data] of Object.entries(out)) files.push(new File([data], path.split('/').pop()));
        } catch { return toast('zip 파일을 풀지 못했습니다.'); }
      }
      files = files.filter((f) => !/\.zip$/i.test(f.name));
      // 이미지 한 장만 넣으면 평면도로 깐다
      if (files.length === 1 && /\.(png|jpe?g|webp)$/i.test(files[0].name)) return addObject('image', files[0]);
      const main = files.find((f) => /\.(glb|gltf|obj|fbx)$/i.test(f.name));
      if (!main) return toast('모델 본체(.obj · .glb · .gltf · .fbx)를 함께 선택해 주세요.');
      fbx = /\.fbx$/i.test(main.name);
      if (files.reduce((a, f) => a + f.size, 0) > 300 * 1024 * 1024) return toast('합계 300MB가 넘는 모델은 가져올 수 없습니다. 메시나 텍스처를 줄여 주세요.');
      const extras = files.filter((f) => f !== main && EXTRA_EXT.test(f.name)).slice(0, MAX_EXTRAS);
      o.name = main.name.replace(/\.[^.]+$/, '');
      o.modelKey = `m_${uid()}`;
      await idbPut(o.modelKey, { name: main.name, data: await main.arrayBuffer(), extras: await Promise.all(extras.map(async (f) => ({ name: f.name, data: await f.arrayBuffer() }))) });
      if (/\.obj$/i.test(main.name) && !extras.some((f) => /\.mtl$/i.test(f.name))) toast('MTL 없이 가져왔습니다. 재질 색을 쓰려면 .obj와 .mtl(및 텍스처)을 함께 선택하세요.');
    }
    project.objects.push(o);
    await engine.syncObject(o.id);
    const g = engine.objs.get(o.id);
    if (g?.userData.missing) {
      project.objects.pop(); engine.syncObject(o.id);
      { idbDel(o.modelKey); return toast('모델을 읽지 못했습니다. GLTF는 .bin을 함께 선택해야 하고, Draco 압축 모델은 지원하지 않습니다.'); }
    }
    const raw = g?.userData.rawSize;
    if (raw && Math.max(...raw) > 300) {   // 수백 m 이상이면 mm(FBX는 cm) 단위 모델로 보고 자동 변환
      o.scale = fbx && Math.max(...raw) < 30000 ? 0.01 : 0.001; await engine.syncObject(o.id);
      toast(`${o.scale === 0.01 ? 'cm' : 'mm'} 단위 모델로 보고 배율 ${o.scale}을 적용했습니다. 인스펙터에서 바꿀 수 있습니다.`);
    }
    engine.select({ kind: 'object', id: o.id });
    if (type === 'model') engine.frameAll();   // 가져온 모델은 원점 기준 좌표를 지키고 전체가 보이게. 나머지는 시점을 그대로 둔다
    save();
  }
  // ── 직접 입력 모델 ───────────────────────────────────
  function saveCustom(spec, useFor) {
    const list = (project.customModels ||= []);
    const i = list.findIndex((c) => c.id === spec.id);
    if (i >= 0) list[i] = spec; else list.push(spec);
    setCustomModels(list);
    for (const p of project.projectors) if (p.modelId === spec.id && p.id !== useFor) setProj(p.id, {});   // 바뀐 범위에 맞춰 다시 맞춤
    if (useFor) setProj(useFor, { modelId: spec.id, lensId: null, tr: (spec.tr[0] + spec.tr[1]) / 2 });
    save(); drawRight();
  }
  function deleteCustom(id) {
    project.customModels = (project.customModels || []).filter((c) => c.id !== id);
    if (!project.customModels.length) delete project.customModels;
    setCustomModels(project.customModels);
    for (const p of project.projectors) if (p.modelId === id) setProj(p.id, { modelId: MODELS[0].id, lensId: MODELS[0].defaultLens });
    for (const v of project.variants || []) for (const p of v.projectors || []) if (p.modelId === id) { p.modelId = MODELS[0].id; p.lensId = MODELS[0].defaultLens; }
    save(); drawRight();
    toast('직접 입력 모델을 삭제했습니다. 쓰던 프로젝터는 기본 모델로 바꿨습니다.');
  }
  function newCustom(p) { openCustomModel({ onSave: (spec) => saveCustom(spec, p.id) }); }

  // ── 줄자 ─────────────────────────────────────────────
  function setMeasure(on) {
    ui.measure = !!on;
    engine.setMeasureMode(ui.measure);
    drawTop(); drawHint();
  }
  function removeMeasure(id) {
    project.measures = (project.measures || []).filter((m) => m.id !== id);
    engine._drawMeasures(); drawLeft(); save();
  }

  // ── 배치안 ───────────────────────────────────────────
  // 오브젝트·시점·설정은 함께 쓰고 프로젝터 구성만 안마다 따로 둔다. 지금 쓰는 안의 프로젝터가 project.projectors
  const allProjectors = () => [...project.projectors, ...(project.variants || []).flatMap((v) => v.projectors || [])];
  const variantName = () => project.variants?.find((v) => v.id === project.variant)?.name || null;
  /** 프로젝터 목록만 바꿔 끼운다(엔진 포함). 저장과 화면 갱신은 부르는 쪽에서 */
  function swapProjectors(id) {
    const cur = project.variants.find((v) => v.id === project.variant), next = project.variants.find((v) => v.id === id);
    if (!cur || !next || next === cur) return false;
    const old = project.projectors;
    cur.projectors = old; project.projectors = next.projectors || []; delete next.projectors; project.variant = next.id;
    for (const p of old) engine.syncProjector(p.id);
    for (const p of project.projectors) engine.syncProjector(p.id);
    return true;
  }
  function leaveProjectorUi() {
    engine.select(null);
    if (ui.lensId) { engine.setLensView(null); ui.lensId = null; ui.lensExpanded = false; }
  }
  function switchVariant(id) {
    if (id === project.variant) return;
    leaveProjectorUi();
    if (!swapProjectors(id)) return;
    if (!readOnly) for (const p of project.projectors) setProj(p.id, {});   // 그 사이 바뀐 직접 입력 모델 범위에 맞춘다
    applySources();
    save(); drawAll();
    toast(`${variantName()} 보는 중`);
  }
  function addVariant() {
    const list = (project.variants ||= []);
    if (!list.length) { const id = uid(); list.push({ id, name: 'A안' }); project.variant = id; }
    if (list.length >= MAX_VARIANTS) return toast(`배치안은 ${MAX_VARIANTS}개까지 만들 수 있습니다.`);
    const names = new Set(list.map((v) => v.name));
    const name = ['A안', 'B안', 'C안', 'D안'].find((n) => !names.has(n)) || `배치안 ${list.length + 1}`;
    const v = { id: uid(), name, projectors: structuredClone(project.projectors).map((p) => ({ ...p, id: uid() })) };
    list.push(v);
    switchVariant(v.id);
    toast(`${variantName()}을 만들었습니다. 지금 배치를 복제했으니 이 안에서 바꿔 보세요.`);
  }
  function removeVariant(id) {
    if (project.variants.length < 2) return;
    if (id === project.variant) { leaveProjectorUi(); swapProjectors(project.variants.find((v) => v.id !== id).id); }
    project.variants = project.variants.filter((v) => v.id !== id);
    if (project.variants.length < 2) { delete project.variants; delete project.variant; }
    sweepSources();
    save(); drawAll();
  }
  /** 안마다 잠깐 바꿔 끼워 같은 기준으로 조도를 다시 계산한다 */
  function variantSummaries() {
    if (!project.variants) return null;
    const active = project.variant, out = [];
    leaveProjectorUi();
    for (const v of [...project.variants]) {
      swapProjectors(v.id);
      clearTimeout(engine.statsTimer); engine._computeStats();
      const st = engine.stats, eq = equipment(project, engine, st);
      const infos = project.projectors.map((p) => st.points.get(p.id)).filter(Boolean);
      const px = infos.filter((i) => i.center).map((i) => i.center.pxMm);
      out.push({
        id: v.id, name: v.name, active: v.id === active, count: project.projectors.length,
        models: eq.items.filter((g) => g.kind === '프로젝터').map((g) => `${g.name} × ${g.qty}`),
        lenses: eq.items.filter((g) => g.kind === '렌즈').map((g) => `${g.name} × ${g.qty}`),
        ceiling: project.projectors.filter((p) => p.mount?.type === 'ceiling').length,
        lm: eq.totalLm, kg: eq.totalKg, unknownKg: eq.unknownKg,
        avg: st.avg, min: st.min, max: st.max, uni: st.avg ? st.min / st.avg : 0,
        px: px.length ? Math.max(...px) : null,
        miss: infos.reduce((a, i) => a + (SAMPLE_UV.length - i.hits), 0),
      });
    }
    swapProjectors(active);
    clearTimeout(engine.statsTimer); engine._computeStats();
    applySources();
    drawAll();
    return out;
  }

  // ── 시점 저장 ────────────────────────────────────────
  function addView() {
    const list = (project.views ||= []);
    if (list.length >= 12) return toast('시점은 12개까지 저장할 수 있습니다.');
    list.push({ id: uid(), name: `시점 ${list.length + 1}`, ...engine.getView() });
    drawLeft(); save();
  }
  function removeView(id) { project.views = project.views.filter((v) => v.id !== id); drawLeft(); save(); }

  // ── 더블 스택 ────────────────────────────────────────
  /** 같은 화면에 한 대를 포개 밝기를 올린다: 본체 높이만큼 위(천장 설치는 아래)에 복제하고 렌즈 시프트로 화면을 맞춘다 */
  function stackSel(p) {
    if (project.projectors.length >= MAX_PROJECTORS) return toast(`프로젝터는 최대 ${MAX_PROJECTORS}대까지 지원합니다.`);
    const o = optics(p), ex = engine.bodyExtent(p.id), info = stats?.points.get(p.id);
    const gap = (ex ? ex.top - ex.bottom : 0.3) + 0.06;
    const ceiling = p.mount?.type === 'ceiling', dy = ceiling ? -gap : gap;
    const range = shiftRange(o.model, o.lens);
    // 올라간 만큼 화면을 내려야 겹친다. 시프트 1% = 화면 높이의 1%
    const depth = info?.center?.depth;
    const want = depth ? p.shiftV - (ceiling ? -1 : 1) * (dy / (o.H * depth)) * 100 : p.shiftV;
    const shiftV = +clamp(want, range.v[0], range.v[1]).toFixed(2);
    const c = newProjector(project, { ...structuredClone(p), id: uid(), name: `${p.name} (스택)`, pos: [p.pos[0], +(p.pos[1] + dy).toFixed(3), p.pos[2]], shiftV, color: undefined });
    if (!c.color) c.color = newProjector(project).color;
    if (ceiling) c.mount = { type: 'ceiling', pole: +clamp(p.mount.pole + gap, 0.2, 3).toFixed(2) };   // 아래쪽 장비는 봉이 그만큼 길어진다
    project.projectors.push(c);
    engine.syncProjector(c.id);
    applySources();
    engine.select({ kind: 'projector', id: c.id });
    save();
    toast(Math.abs(want - shiftV) > 0.05 ? '스택했습니다. 렌즈 시프트 범위가 모자라 화면이 조금 어긋납니다. 틸트나 퀵 코너로 맞춰 주세요.' : '스택했습니다. 렌즈 시프트로 화면을 맞췄습니다.');
  }

  // ── 단축키 안내 ──────────────────────────────────────
  function openKeys() {
    const rows = [
      ['W / E / R', '이동 / 회전 / 크기 기즈모'], ['F', '선택한 것 가까이 보기 (선택 없으면 전체)'], ['M', '줄자 켜기 / 끄기'], ['P', '스크린샷 (마지막에 고른 배율로 PNG 저장)'], ['V', '무대 뷰 켜기 / 끄기 (객석 정면, 무대와 영상만)'],
      ['1 – 9', '저장한 시점으로 이동'], ['Ctrl/⌘ + Z', '실행 취소'], ['Ctrl/⌘ + Shift + Z · Ctrl + Y', '다시 실행'], ['Ctrl/⌘ + D', '복제'], ['Ctrl/⌘ + S', '저장'],
      ['스페이스', '다음 씬으로 넘어가기 (넘어가는 중이면 바로 도착)'], ['PageUp / PageDown', '앞 씬 / 다음 씬으로 바로'],
      ['Tab', '양옆 패널 접기 / 펼치기 (3D 뷰 가장자리의 ‹ › 로 한쪽씩)'], ['Delete', '선택한 것 삭제'], ['Esc', '선택 해제 · 렌즈 뷰 · 줄자 닫기'], ['?', '이 안내 열기'],
      ['우클릭 드래그 + WASD/QE', '언리얼식 둘러보기와 이동 (휠로 속도)'], ['방향키', '언리얼 모드에서 마우스 없이 앞뒤·좌우 이동 (Shift: 빠르게)'], ['트랙패드 두 손가락 스크롤', '언리얼 모드에서 위아래: 앞뒤 이동, 좌우: 옆으로 이동'], ['Shift + 두 손가락 스크롤', '언리얼 모드에서 둘러보기 (두 손가락 클릭 드래그 대신)'], ['Alt + 드래그', '오빗'], ['휠클릭 드래그', '팬'],
    ];
    const dlg = h('div.modal', { onclick: (e) => e.target === dlg && dlg.remove() },
      h('div.dialog', h('h3', '단축키'),
        h('table.keys', rows.map(([k, d]) => h('tr', h('td', h('kbd', k)), h('td', d)))),
        h('div.btnrow', h('button.btn', { onclick: () => dlg.remove() }, '닫기'))));
    dlg._close = () => dlg.remove();
    document.body.append(dlg);
  }

  function setLens(id, expanded = false) {
    ui.lensId = id; ui.lensExpanded = !!id && expanded;
    engine.setLensView(id, ui.lensExpanded);
    drawLeft(); drawLensBar(); drawHint();
  }

  // ── 상단 바 ─────────────────────────────────────────
  let elStatus = h('span.status');
  function drawTopStatus(t) { elStatus.textContent = t; }
  function drawTop() {
    const mode = project.settings.mode;
    shownGizmo = engine.gizmoMode;
    elStatus = h('span.status', readOnly ? '' : elStatus.textContent || '브라우저에 저장됨');
    drawModes();
    fill(elTop, 
      h('div.tb-left',
        readOnly
          ? h('span.brand.small', h('span.logo', { html: LOGO }), h('b', '루미음 Simulation'))
          : h('button.iconbtn', { title: '프로젝트 목록', onclick: () => go('#/') }, icon(I.back, 18)),
        readOnly
          ? h('span.pname', project.name)
          : h('input.pname', { value: project.name, spellcheck: false, onchange: (e) => { project.name = e.target.value.trim() || '이름 없는 프로젝트'; save(); } }),
        readOnly ? !ui.viewer && h('span.badge', '읽기 전용') : elStatus),
      !ui.viewer && h('div.seg.ws', WORKSPACES.map(([k, label, ic, tip]) =>
        h(`button${ui.ws === k ? '.on' : ''}`, { onclick: () => setWs(k), title: `${label} 작업 공간 — ${tip}` }, icon(ic, 15), label))),
      h('div.tb-right',
        !readOnly && h('div.seg',
          h(`button${shownGizmo === 'translate' ? '.on' : ''}`, { title: '이동 (W)', onclick: () => setGizmo('translate') }, icon(I.move)),
          h(`button${shownGizmo === 'rotate' ? '.on' : ''}`, { title: '회전 (E)', onclick: () => setGizmo('rotate') }, icon(I.rotate)),
          h(`button${shownGizmo === 'scale' ? '.on' : ''}`, { title: '크기 (R)', onclick: () => setGizmo('scale') }, icon(I.resize))),
        !readOnly && h('button.iconbtn', { title: '실행 취소 (Ctrl/⌘+Z)', onclick: undo }, icon(I.undo)),
        !readOnly && h('button.iconbtn', { title: '다시 실행 (Ctrl/⌘+Shift+Z 또는 Ctrl+Y)', onclick: redo }, icon(I.redo)),
        !readOnly && h(`button.iconbtn${ui.measure ? '.accent' : ''}`, { title: '줄자 (M) — 두 지점을 클릭해 거리 재기', onclick: () => setMeasure(!ui.measure) }, icon(I.ruler)),
        !ui.viewer && h('button.iconbtn', { title: '전체 보기 (F)', onclick: () => engine.frameAll() }, icon(I.frame)),
        h('button.iconbtn', { title: '스크린샷 (P) — 지금 3D 화면을 PNG로 저장', onclick: openShotMenu }, icon(I.camera)),
        !ui.viewer && h('button.iconbtn', { title: '단축키 안내 (?)', onclick: openKeys }, icon(I.help)),
        !readOnly && !EMBED && h('button.btn', { title: DESKTOP ? `프로젝트 폴더에 지금 저장 (${WIN ? 'Ctrl+S' : '⌘S'}) · 다른 곳으로 내보내기는 ${WIN ? 'Ctrl+Shift+S' : '⇧⌘S'}` : '프로젝트와 3D 모델을 파일 하나로 저장 (Ctrl+S)', onclick: (e) => saveFile(DESKTOP && e.shiftKey) }, icon(I.save), DESKTOP ? '저장' : '파일 저장'),
        !ui.viewer && h('button.btn', { onclick: () => openReport({ project, engine, variants: variantSummaries(), stats: engine.stats || stats, scale, readOnly, onChange: save }) }, icon(I.doc), '리포트'),
        !readOnly && h('button.btn.primary', { onclick: openShare }, icon(I.share), '공유'),
        readOnly && h('button.btn', { title: ui.viewer ? '프로젝터 배치·밝기·조명까지 살펴보는 화면으로' : '무대와 영상만 크게 보는 화면으로', onclick: () => setViewer(!ui.viewer) }, ui.viewer ? '자세히 보기' : '관람 화면'),
        readOnly && !ui.viewer && h('button.btn', { onclick: () => go('#/') }, '내 프로젝트')));
  }
  function setGizmo(m) {
    const why = m === 'scale' && ui.sel && resizeBlocked(ui.sel.kind, ui.sel.kind === 'object' ? O(ui.sel.id) : null);
    if (why) return toast(why);
    ui.gizmo = m; engine.setGizmoMode(m); drawTop();
  }
  /** 크기를 끄는 동안 아래 안내 줄에 보여 줄 지금 크기 */
  function sizeHint(o) {
    const sc = o.scale || 1;
    if (o.size) return `크기 ${o.size.map((v) => fmt(v * sc)).join(' × ')} m`;
    if (o.type === 'actor') return `키 ${Math.round(sc * actorHeight(o))} cm`;
    const raw = engine.objs.get(o.id)?.userData.rawSize;
    return `배율 ×${sc}${raw ? ` · ${raw.map((v) => fmt(v * sc)).join(' × ')} m` : ''}`;
  }
  /** 3D 뷰 위의 보기 모드: 프로젝터 작업 공간에서는 히트맵까지, 그 밖에서는 배치·투사 화면만 */
  function drawModes() {
    const mode = project.settings.mode, list = ui.ws === 'proj' ? MODE_LIST : MODE_LIST.slice(0, 2);
    fill(elViewbar, h('div.seg.modes', list.map(([k, label], i) =>
      h(`button${mode === k && !ui.stage ? '.on' : ''}${i === 2 ? '.sep' : ''}`, { onclick: () => setSettings({ mode: k }), title: MODE_TITLES[k] }, label))));
  }

  // ── 왼쪽: 씬 레이어 ─────────────────────────────────
  function row(kind, item, extra) {
    const on = ui.sel?.kind === kind && ui.sel.id === item.id;
    const set = kind === 'projector' ? setProj : kind === 'light' ? lighting.setLight : setObj;
    return h(`div.layer${on ? '.on' : ''}${item.visible === false ? '.off' : ''}`, { onclick: () => engine.select({ kind, id: item.id }), ondblclick: () => engine.frameSelection(), title: '더블클릭: 가까이 보기' },
      kind === 'object' ? h('i.sq') : h('i.dot', { style: { background: item.color } }),
      h('span.lname', item.name),
      extra,
      !readOnly && h('button.iconbtn.sm', { title: item.visible === false ? '표시' : '숨기기', onclick: (e) => { e.stopPropagation(); set(item.id, { visible: item.visible === false }, true); } }, icon(item.visible === false ? I.eyeOff : I.eye, 14)));
  }
  function drawLeft() {
    const modelInput = h('input', { type: 'file', multiple: true, accept: accept('.glb,.gltf,.obj,.fbx,.zip,.mtl,.bin,.png,.jpg,.jpeg,.webp'), hidden: true, onchange: (e) => { if (e.target.files.length) addObject('model', e.target.files); e.target.value = ''; } });
    const planInput = h('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp', hidden: true, onchange: (e) => { if (e.target.files[0]) addObject('image', e.target.files[0]); e.target.value = ''; } });
    const ws = ui.ws, info = WORKSPACES.find(([k]) => k === ws);
    fill(elLeft,
      h('div.ws-head', h('b', icon(info[2], 15), info[1]), h('small', info[3])),
      ws === 'light' && lighting.secLights(),
      ws === 'show' && [show.secScenes(), show.secElements()],
      ws === 'proj' && (project.variants || !readOnly) && h('div.sec',
        h('div.sec-head', h('span', '배치안', h('small', `${project.variants?.length || 1}/${MAX_VARIANTS}`)),
          project.variants && h('button.chip.sm', { title: '안마다 밝기·장비를 나란히 비교', onclick: () => openCompare({ rows: variantSummaries(), onPick: switchVariant }) }, '비교'),
          !readOnly && h('button.iconbtn.sm.accent', { title: '지금 배치를 복제해 새 안 만들기', onclick: addVariant }, icon(I.plus, 15))),
        (project.variants || []).map((v) => h(`div.layer.view${v.id === project.variant ? '.on' : ''}`, { onclick: (e) => { if (!e.target.closest('input, button')) switchVariant(v.id); }, title: v.id === project.variant ? '지금 보는 안' : '클릭해서 이 안으로 전환' },
          h('i.dot', { style: { background: v.id === project.variant ? 'var(--accent)' : 'var(--line2)' } }),
          readOnly || v.id !== project.variant ? h('span.lname', v.name) : h('input.lname-in', { title: '이름 바꾸기', value: v.name, maxLength: 30, spellcheck: false, onchange: (e) => { v.name = e.target.value.trim() || v.name; e.target.value = v.name; save(); } }),
          h('small', `${(v.projectors || project.projectors).length}대`),
          !readOnly && h('button.iconbtn.sm', { title: '이 안 삭제', onclick: armed(() => removeVariant(v.id)) }, icon(I.close, 13)))),
        !project.variants && h('p.muted.small', '프로젝터 구성을 A안·B안으로 나눠 밝기와 장비를 비교합니다. 오브젝트와 시점은 모든 안이 함께 씁니다.')),
      ws === 'proj' && h('div.sec',
        h('div.sec-head', h('span', '프로젝터', h('small', `${project.projectors.length}/${MAX_PROJECTORS}`)),
          !readOnly && h('button.iconbtn.sm.accent', { title: '프로젝터 추가', onclick: addProjector }, icon(I.plus, 15))),
        project.projectors.length
          ? project.projectors.map((p) => row('projector', p,
              h(`button.iconbtn.sm${ui.lensId === p.id ? '.accent' : ''}`, { title: '렌즈 뷰', onclick: (e) => { e.stopPropagation(); setLens(ui.lensId === p.id ? null : p.id); } }, icon(I.lens, 14))))
          : h('p.muted', readOnly ? '프로젝터가 없습니다.' : '＋ 버튼으로 프로젝터를 추가하세요.')),
      ws === 'stage' && h('div.sec',
        h('div.sec-head', h('span', '오브젝트'), modelInput, planInput),
        project.objects.map((o) => row('object', o)),
        !readOnly && h('div.addgrid',
          h('button.chip', { onclick: () => modelInput.click() }, icon(I.upload, 13), '3D 모델 가져오기'),
          h('button.chip', { title: '공연장 도면 이미지를 바닥에 깔기', onclick: () => planInput.click() }, '평면도'),
          h('button.chip', { onclick: () => addObject('plane') }, '스크린'),
          h('button.chip', { title: 'LED 벽·세트·단 등으로 쓰는 상자', onclick: () => addObject('box') }, '박스'),
          h('button.chip', { title: '사람 모델 — 옷차림·옷 색과 자세(서기·앉기·팔 들기·걷기)를 고를 수 있고 빔과 조명을 가립니다', onclick: () => addObject('actor') }, '배우'),
          h('button.chip', { onclick: () => addObject('sample-building') }, '샘플 건물')),
        !readOnly && h('p.muted.small', 'GLB · GLTF · OBJ · FBX 지원. OBJ는 .mtl과 텍스처를, GLTF는 .bin과 텍스처를 함께 선택하거나 zip으로 묶어 뷰포트에 끌어다 놓으세요. 단위는 미터 기준입니다.')),
      (project.views?.length || !readOnly) && h('div.sec',
        h('div.sec-head', h('span', '시점', h('small', `${project.views?.length || 0}/12`)),
          !readOnly && h('button.iconbtn.sm.accent', { title: '지금 보는 시점 저장', onclick: addView }, icon(I.plus, 15))),
        (project.views || []).map((v, i) => h('div.layer.view', { onclick: (e) => { if (!e.target.closest('input, button')) engine.setView(v); }, title: `클릭하거나 ${i + 1} 키로 이동` },
          h('kbd', i + 1),
          readOnly ? h('span.lname', v.name) : h('input.lname-in', { value: v.name, maxLength: 40, spellcheck: false, onchange: (e) => { v.name = e.target.value.trim() || v.name; e.target.value = v.name; save(); } }),
          !readOnly && h('button.iconbtn.sm', { title: '지금 시점으로 덮어쓰기', onclick: () => { Object.assign(v, engine.getView()); save(); toast(`${v.name} 갱신`); } }, icon(I.frame, 13)),
          !readOnly && h('button.iconbtn.sm', { title: '삭제', onclick: () => removeView(v.id) }, icon(I.close, 13)))),
        !project.views?.length && h('p.muted.small', '객석, 콘솔, 무대 등 자주 보는 위치를 저장해 두고 숫자 키로 오갑니다.')),
      ws !== 'show' && ws !== 'light' && (project.measures?.length || !readOnly) && h('div.sec',
        h('div.sec-head', h('span', '치수', h('small', `${project.measures?.length || 0}`)),
          !readOnly && h(`button.iconbtn.sm${ui.measure ? '.accent' : ''}`, { title: '줄자 (M)', onclick: () => setMeasure(!ui.measure) }, icon(I.ruler, 14))),
        (project.measures || []).map((m, i) => {
          const d = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]);
          const flat = Math.hypot(m.b[0] - m.a[0], m.b[2] - m.a[2]), up = Math.abs(m.b[1] - m.a[1]);
          return h('div.layer.measure', { title: `수평 ${fmtLen(flat)} · 높이 차 ${fmtLen(up)}` },
            h('i.ms'), h('span.lname', `${i + 1}. ${fmtLen(d)}`), h('small', `수평 ${fmt(flat, 2)} · 높이 ${fmt(up, 2)}`),
            !readOnly && h('button.iconbtn.sm', { title: '삭제', onclick: () => removeMeasure(m.id) }, icon(I.close, 13)));
        }),
        !project.measures?.length && h('p.muted.small', '줄자 버튼을 누르고 표면이나 프로젝터를 두 번 클릭하면 거리를 잽니다.')));
  }

  // ── 오른쪽: 인스펙터 ────────────────────────────────
  const field = (label, control, unit) => h('label.field', h('span', label), control, unit && h('em', unit));
  function numInput(value, { min, max, step = 0.1, onInput, onCommit, allowEmpty }) {
    return h('input.num', { type: 'number', value, min, max, step, disabled: readOnly, placeholder: allowEmpty ? '자동' : '',
      oninput: (e) => { const v = parseFloat(e.target.value); if (isFinite(v)) onInput(v); else if (allowEmpty && e.target.value === '') onInput(null); },
      onchange: () => onCommit?.() });
  }
  function slider(label, value, { min, max, step, unit, onInput }) {
    const fixed = min === max;
    const n = h('input.num', { type: 'number', value: fmt(value, 3), min, max, step, disabled: readOnly || fixed });
    const r = h('input', { type: 'range', min, max: fixed ? min + 1 : max, step, disabled: readOnly || fixed });
    r.value = value;   // min·max·step을 먼저 정한 뒤에 값을 넣어야 손잡이가 제자리에 놓인다
    const apply = (v, from) => { v = clamp(v, min, max); if (from !== n) n.value = fmt(v, 3); if (from !== r) r.value = v; onInput(v); };
    r.addEventListener('input', () => apply(parseFloat(r.value), r));
    n.addEventListener('input', () => { const v = parseFloat(n.value); if (isFinite(v)) apply(v, n); });
    n.addEventListener('change', () => { n.value = fmt(clamp(parseFloat(n.value) || min, min, max), 3); });
    return h('div.slider', h('div.slider-top', h('span', label), h('div.numwrap', n, unit && h('em', unit))), r,
      h('div.slider-range', h('span', fixed ? '고정' : fmt(min, 3)), h('span', fixed ? '' : fmt(max, 3))));
  }
  const vec3 = (label, arr, names, step, onInput, unit) =>
    h('div.vec', h('span.vec-label', label), h('div.vec-row', arr.map((v, i) =>
      h('label', h('b', names[i]), numInput(fmt(v, 2), { step, onInput: (x) => { const a = [...arr]; a[i] = x; arr = a; onInput(a); } }), unit && i === 2 ? null : null))));

  function drawRight() {
    const s = ui.sel;
    if (s?.kind === 'projector' && P(s.id)) return drawProjector(P(s.id));
    if (s?.kind === 'object' && O(s.id)) return drawObject(O(s.id));
    if (s?.kind === 'light' && Lt(s.id)) return lighting.draw(Lt(s.id));
    if (ui.ws === 'light') return lighting.drawSettings();
    if (ui.ws === 'show') return show.drawInspector();
    if (ui.ws === 'stage') return drawStageHelp();
    drawScene();
  }
  function drawStageHelp() {
    const n = (t) => project.objects.filter((o) => o.type === t).length;
    fill(elRight,
      h('div.insp-head', h('b.title', '무대')),
      h('div.sec', h('div.sec-head', h('span', '지금 무대')),
        h('dl.spec', h('dt', '스크린'), h('dd', `${n('plane')}개`), h('dt', '박스 · 세트'), h('dd', `${n('box')}개`), h('dt', '3D 모델'), h('dd', `${n('model')}개`), h('dt', '배우'), h('dd', `${n('actor')}명`)),
        h('p.muted.small', '왼쪽 목록이나 3D 뷰에서 오브젝트를 고르면 위치·크기·재질을 바꿀 수 있습니다.')),
      h('div.sec', h('div.sec-head', h('span', '임시 재질')),
        h('p.muted.small', '무대디자이너에게 재질을 받기 전이면 스크린·박스·바닥·가져온 모델에 임시 재질을 넣어 두세요. 블랙 무대 바닥, 나무 마루, 흰 무광 스크린, 검은 벨벳 등이 있고, 재질마다 투사 영상과 조명이 비치는 정도가 다릅니다(검은 벨벳은 영상이 거의 안 보입니다).')));
  }

  /** 렌즈를 바꾸면 이전 렌즈의 줌·시프트를 남기지 않고 새 렌즈 기본값(줌 가운데, 시프트 0)으로 */
  const lensDefaults = (l) => ({ lensId: l.id, tr: (l.tr[0] + l.tr[1]) / 2, shiftV: 0, shiftH: 0 });
  /** 정격 광출력에서 실제 광출력까지 무엇이 얼마나 깎였는지 */
  let elFlux = null, elShift = null;
  function fluxNote(p) {
    const o = optics(p), pct = (k) => `−${fmt((1 - k) * 100, 0)}%`;
    const parts = [
      p.brightness < 100 && `밝기 설정 ${p.brightness}%`,
      o.loss.zoom < 0.995 && `${o.lens.digitalZoom ? '디지털 줌' : '줌 위치'} ${pct(o.loss.zoom)}`,
      o.loss.mode < 1 && `화질 모드 ${pct(o.loss.mode)}`,
      o.loss.age < 0.995 && `광원 사용 ${pct(o.loss.age)}`,
      o.calib !== 1 && `현장 측정 보정 ×${fmt(o.calib, 2)}`,
    ].filter(Boolean);
    return [h('b', `실제 광출력 약 ${fmtInt(o.flux)} lm`), ` (정격 ${fmtInt(o.model.lumens)} lm${parts.length ? ` · ${parts.join(' · ')}` : ''})`];
  }
  /** 현장 측정: 조도계로 잰 화면 중심 조도를 넣으면 계산값과의 비율을 광출력 보정 배율로 저장한다 */
  function calibField(p) {
    const own = stats?.points.get(p.id)?.list?.[4]?.own || 0, cal = p.calib > 0 ? p.calib : 1;
    const base = own / cal;   // 보정 전 계산값
    return h('div',
      field('현장 측정 (화면 중심)', numInput(p.calib && own ? Math.round(own) : '', { min: 0, step: 1, allowEmpty: true, disabled: readOnly || !base,
        onInput: (v) => { if (!base) return; setProj(p.id, { calib: v > 0 ? +clamp(v / base, 0.1, 5).toFixed(3) : 1 }, false); },
        onCommit: () => drawRight() }), 'lx'),
      h('p.muted.small', base
        ? `조도계로 이 프로젝터만 켜고 화면 한가운데를 잰 값을 넣으세요. 지금 계산값은 약 ${fmtInt(base)} lx(보정 전)입니다. 넣은 값과의 비율(줌·화질 모드·광원 시간·렌즈 차이를 모두 합친 값)을 광출력에 곱하고, 칸을 비우면 보정을 지웁니다.`
        : '화면 중심이 어떤 면에도 닿지 않아 측정값을 맞출 수 없습니다.'),
      base > 0 && field('검은 화면 (화면 중심)', numInput(p.contrast ? +(own / p.contrast).toFixed(2) : '', { min: 0, step: 0.1, allowEmpty: true, disabled: readOnly,
        onInput: (v) => { const cur = P(p.id); if (v > 0) setProj(p.id, { contrast: Math.round(clamp(own / v, 20, 1e6)) }, false); else { delete cur.contrast; setProj(p.id, {}, false); } },
        onCommit: () => drawRight() }), 'lx'),
      base > 0 && h('p.muted.small', `이 프로젝터로 검은 화면을 쏘고 같은 자리를 잰 값입니다(자동 명암은 끄고). 비우면 명암비 ${fmtInt(CONTRAST)} : 1로 가정합니다.`),
      base > 0 && spillField(p));
  }
  /** 조명만 켜고 잰 스크린 조도로 튀는 빛의 세기를 맞춘다. 직접 닿는 빛은 계산대로 두고 나머지를 튄 빛으로 본다 */
  function spillField(p) {
    const s = project.settings, L = stats?.points.get(p.id)?.center?.light;
    if (!L || !(project.lights || []).length) return null;
    const k = s.spillK ?? 1, raw = k > 0 ? L.spill / k : 0, known = L.direct + (s.ambient || 0);
    return h('div',
      field('무대 조명만 (화면 중심)', numInput(k !== 1 ? +(known + L.spill).toFixed(1) : '', { min: 0, step: 1, allowEmpty: true, disabled: readOnly || (!raw && k > 0),
        onInput: (v) => { if (v > 0 && !raw) return; setSettings({ spillK: v > 0 ? +clamp((v - known) / raw, 0, 20).toFixed(3) : 1 }, false); },
        onCommit: () => setTimeout(drawRight, 150) }), 'lx'),
      h('p.muted.small', `프로젝터를 끄고 지금 씬의 조명을 켠 채 잰 값입니다. 지금 계산값은 직접 닿는 빛 ${lxText(L.direct)} lx, 튄 빛 ${lxText(raw)} lx(보정 전)입니다. 넣으면 모든 조명의 튄 빛에 같은 배율을 곱합니다${k !== 1 ? ` (지금 ×${fmt(k, 2)})` : ''}.`),
      (k >= 20 || k === 0) && h('p.muted.small', k ? '튄 빛은 20배까지만 키웁니다. 잰 값이 이보다 크면 씬에 빠진 조명이나 벽, 바닥이 없는지 확인해 주세요.' : '잰 값이 직접 닿는 빛의 계산값보다 작아 튄 빛을 0으로 두었습니다. 조명의 방향과 밝기를 확인해 주세요.'));
  }
  function drawProjector(p) {
    const model = getModel(p.modelId), lens = getLens(model, p.lensId), range = shiftRange(model, lens);
    const lenses = lensesFor(model);
    const src = model.sources.map((k) => SOURCES[k]);
    elStats = h('div.stats');
    fill(elRight, 
      h('div.insp-head', h('i.dot.lg', { style: { background: p.color } }),
        readOnly ? h('b.title', p.name) : h('input.title', { value: p.name, onchange: (e) => setProj(p.id, { name: e.target.value || p.name }, true) }),
        !readOnly && h('button.iconbtn.sm', { title: '복제 (Ctrl+D)', onclick: duplicateSel }, icon(I.copy, 15)),
        !readOnly && h('button.iconbtn.sm.danger', { title: '삭제', onclick: armed(() => removeSel()) }, icon(I.trash, 15))),
      show.keySection({ id: p.id, kind: 'projector', el: p }),
      h('div.sec', h('div.sec-head', h('span', '장비')),
        field('브랜드', h('select', { disabled: readOnly, onchange: (e) => {
          const m = allModels().find((x) => x.brand === e.target.value);
          if (!m) { drawRight(); return newCustom(p); }   // 직접 입력 모델이 아직 없으면 바로 만들기
          setProj(p.id, { modelId: m.id, ...lensDefaults(getLens(m, m.defaultLens)) }, true);
        } },
          [...BRANDS, CUSTOM_BRAND].map((b) => h('option', { value: b, selected: b === model.brand }, b)))),
        field('모델', h('select', { disabled: readOnly, onchange: (e) => {
          if (e.target.value === '+') { drawRight(); return newCustom(p); }
          const m = getModel(e.target.value); const keep = lensesFor(m).some((l) => l.id === p.lensId); setProj(p.id, { modelId: m.id, ...(keep ? {} : lensDefaults(getLens(m, m.defaultLens))) }, true);
        } },
          allModels().filter((m) => m.brand === model.brand).map((m) => h('option', { value: m.id, selected: m.id === model.id }, `${m.model} · ${fmtInt(m.lumens)} lm`)),
          model.custom && h('option', { value: '+' }, '+ 새 모델 직접 입력…'))),
        h('dl.spec',
          h('dt', '광출력'), h('dd', `${fmtInt(model.lumens)} lm`),
          h('dt', '해상도'), h('dd', model.resLabel),
          h('dt', '방식'), h('dd', model.tech),
          h('dt', '무게'), h('dd', model.weightKg ? `약 ${model.weightKg} kg${model.weightNote ? ` (${model.weightNote})` : ''}` : '데이터시트 확인'),
          model.powerW && [h('dt', '소비전력'), h('dd', `${fmtInt(model.powerW)} W`)],
          h('dt', '본체 크기'), h('dd', model.dims ? `${model.dims.map((x) => Math.round(x * 1000)).join(' × ')} mm (W×H×D)${model.dimsNote ? ` — ${model.dimsNote}` : ''}` : '추정 크기 (데이터시트 확인)'),
          h('dt', '렌즈 시프트'), h('dd', model.shiftV[0] === model.shiftV[1] ? `없음 (오프셋 고정 V +${model.shiftV[0]}%)` : `V ${rng(model.shiftV)}% · H ${rng(model.shiftH)}%`)),
        model.custom
          ? h('div.btnrow', h('span.muted.small', '직접 입력한 사양입니다.'), !readOnly && h('button.btn.sm', { onclick: () => openCustomModel({ spec: project.customModels.find((c) => c.id === model.id), onSave: (spec) => saveCustom(spec), onDelete: () => deleteCustom(model.id) }) }, '사양 수정'))
          : h('p.src', '출처: ', src.map((x, i) => [i ? ' · ' : '', h('a', { href: x.url, target: '_blank', rel: 'noopener' }, x.label)]))),
      h('div.sec', h('div.sec-head', h('span', '렌즈')),
        field('렌즈', h('select', { disabled: readOnly, onchange: (e) => { setProj(p.id, lensDefaults(getLens(model, e.target.value)), true); } },
          lenses.map((l) => h('option', { value: l.id, selected: l.id === lens.id }, `${l.name} · ${l.tr[0] === l.tr[1] ? l.tr[0] : `${l.tr[0]}–${l.tr[1]}`}:1`)))),
        h('p.muted.small', lens.type, lens.note ? ` — ${lens.note}` : ''),
        !readOnly && h('div.btnrow', h('button.btn.sm', { title: '화면 폭과 투사 거리로 맞는 렌즈 찾기', onclick: () => openLensFinder({ p, info: stats?.points.get(p.id), onApply: (patch) => setProj(p.id, patch, true) }) }, icon(I.wand, 14), '렌즈 추천')),
        slider('투사비 (줌)', p.tr, { min: lens.tr[0], max: lens.tr[1], step: 0.001, unit: ':1', onInput: (v) => setProj(p.id, { tr: v }) }),
        slider('수직 시프트', p.shiftV, { min: range.v[0], max: range.v[1], step: 0.5, unit: '%', onInput: (v) => setProj(p.id, { shiftV: v }) }),
        slider('수평 시프트', p.shiftH, { min: range.h[0], max: range.h[1], step: 0.5, unit: '%', onInput: (v) => setProj(p.id, { shiftH: v }) }),
        elShift = h('p.warn.small', { hidden: shiftCombo(p.shiftV, p.shiftH, range) <= 1 }, SHIFT_COMBO_WARN),
        slider('밝기 (광원 출력)', p.brightness, { min: 10, max: 100, step: 1, unit: '%', onInput: (v) => setProj(p.id, { brightness: v }) }),
        slider('주변부 밝기 (중심 대비)', p.edge ?? EDGE_DEFAULT, { min: 50, max: 100, step: 1, unit: '%', onInput: (v) => setProj(p.id, { edge: v }) }),
        h('p.muted.small', '화면 모서리가 중심보다 어두워지는 정도입니다. 100%는 완전 균일, 실제 렌즈는 보통 80–90%입니다. 총 광량은 유지됩니다.'),
        field('화질 모드', h('select', { disabled: readOnly, onchange: (e) => setProj(p.id, { picMode: e.target.value }, true) },
          Object.entries(PIC_MODES).map(([k, m]) => h('option', { value: k, selected: k === (p.picMode || PIC_MODE_DEFAULT) }, `${m.name}${m.k < 1 ? ` · ${Math.round(m.k * 100)}%` : ''}`)))),
        field('광원 사용 시간', numInput(p.hours || 0, { min: 0, max: 100000, step: 500, onInput: (v) => setProj(p.id, { hours: clamp(Math.round(v), 0, 100000) }) }), '시간'),
        elFlux = h('p.small.flux-note', fluxNote(p)),
        calibField(p),
        h('p.muted.small', `정격 광출력은 줌을 가장 넓게, 가장 밝은 모드로 잰 값입니다. 줌을 망원 쪽으로 돌리면 어두워지고(2배 줌 끝에서 약 −30%, 리뷰 실측 경향으로 추정), 흰색을 맞춘 모드는 15–30% 낮습니다. 레이저 광원은 ${fmtInt(LIGHT_LIFE_H)}시간에 처음 밝기의 50%가 됩니다.`)),
      h('div.sec', h('div.sec-head', h('span', '위치 · 방향')),
        vec3('위치 (m)', p.pos, ['X', 'Y', 'Z'], 0.1, (a) => setProj(p.id, { pos: a })),
        vec3('회전 (°)', p.rot, ['틸트', '팬', '롤'], 1, (a) => setProj(p.id, { rot: a })),
        (() => { const ex = engine.bodyExtent(p.id); return ex && h('p.muted.small', `본체 하단 ${fmt(ex.bottom)} m · 상단 ${fmt(ex.top)} m (바닥 기준, 위치 값은 렌즈 중심)`); })(),
        h('div.btnrow',
          !readOnly && h('button.btn.sm', { onclick: () => { engine.startAimPick(); drawHint('조준할 표면 지점을 클릭하세요'); } }, icon(I.target, 14), '표면 클릭해 조준'),
          h('button.btn.sm', { onclick: () => setLens(p.id, true) }, icon(I.lens, 14), '렌즈 뷰'),
          !readOnly && h('button.btn.sm', { title: '같은 화면에 한 대를 포개 밝기를 올립니다', onclick: () => stackSel(p) }, icon(I.copy, 14), '더블 스택'))),
      mountSection(p),
      bulkSection(p),
      cornerSection(p),
      !readOnly && sourceSection(p),
      h('div.sec', h('div.sec-head', h('span', '커버리지 · 조도')), elStats));
    drawStats();
  }

  // ── 입력 영상 (프로젝터마다 다른 소스) ───────────────────
  function applySources() {
    for (const p of project.projectors) engine.setContent(p.id, p.source ? getSource(p.source.id) : null);
  }
  /** 어느 프로젝터도 쓰지 않는 입력은 닫는다(카메라·화면 캡처가 켜진 채 남지 않게) */
  function sweepSources() {
    const used = new Set(allProjectors().map((p) => p.source?.id).filter(Boolean));
    for (const s of [...INPUTS]) if (!used.has(s.id)) closeSource(s.id);
    applySources();
  }
  const SRC_KIND = { file: '영상 파일', image: '이미지', screen: '화면·창', camera: '카메라', ndi: 'NDI', syphon: 'Syphon' };
  async function pickSource(p, value) {
    let src = null;
    if (value.startsWith('+')) {
      try { src = value === '+ndi' ? await pickNative('ndi') : value === '+syphon' ? await pickNative('syphon') : await openSource(value.slice(1)); } catch (err) {
        if (err?.name === 'NotAllowedError' && value === '+screen') { drawRight(); return; }   // 화면 선택 창에서 취소
        toast(err?.name === 'NotAllowedError' ? '권한이 거부되었습니다. 브라우저/시스템 설정에서 허용해 주세요.' : '이 환경에서는 사용할 수 없는 입력입니다.');
      }
      if (!src) { drawRight(); return; }
    } else if (value) src = getSource(value);
    const patch = { source: src ? { id: src.id, label: src.label } : null };
    if (!src) patch.crop = null;
    setProj(p.id, patch, true);
    sweepSources();
    if (src && project.settings.mode !== 'pattern') setSettings({ mode: 'pattern' });
  }
  /** 맥 앱: NDI(네트워크) 또는 Syphon(같은 맥의 다른 앱) 소스 목록에서 고르기 */
  function pickNative(kind) {
    const ndi = kind === 'ndi';
    const T = ndi
      ? { title: 'NDI 소스', note: IOS_NDI
          ? '같은 와이파이·유선 네트워크의 Mac에서 보내는 NDI를 받습니다(애프터 이펙트: 환경 설정 → 비디오 미리 보기 → Mercury Transmit → NDI). 처음에는 iPadOS가 로컬 네트워크 접근 허용을 묻습니다. 보내는 Mac에는 그림을 그리는 부담이 없어집니다.'
          : WIN ? 'NDI Tools(ndi.video/tools) 또는 NDI Runtime이 이 컴퓨터에 설치되어 있어야 합니다. 처음에 윈도우 방화벽이 물으면 허용해 주세요. 소스가 안 보이면 두 컴퓨터가 같은 네트워크인지, 방화벽이 막고 있는지 확인해 주세요.'
          : 'NDI Tools(또는 NDI Runtime)가 이 Mac에 설치되어 있어야 합니다. 처음 실행하면 macOS가 로컬 네트워크 접근 허용을 묻습니다.',
        finding: 'NDI 소스를 찾는 중…', none: '보이는 NDI 소스가 없습니다. 보내는 쪽이 같은 네트워크에 있는지 확인하고 새로 고쳐 주세요.', fail: 'NDI 소스에 연결하지 못했습니다.' }
      : { title: 'Syphon 소스', note: '같은 Mac에서 Syphon으로 내보내는 앱(Resolume, MadMapper, Millumin, 애프터 이펙트 + Syphon 플러그인 등)의 화면을 받습니다. 네트워크를 거치지 않아 NDI보다 지연이 짧습니다.',
        finding: 'Syphon 서버를 찾는 중…', none: '보이는 Syphon 서버가 없습니다. 보내는 앱에서 Syphon 출력을 켜고 새로 고쳐 주세요.', fail: 'Syphon 서버에 연결하지 못했습니다.' };
    return new Promise((resolve) => {
      const list = h('div.backups');
      const close = (v) => { dlg.remove(); resolve(v); };
      const connect = async (open) => { try { close(await open()); } catch (err) { toast(`${T.fail} ${err ? String(err).slice(0, 160) : ''}`); close(null); } };
      const load = async () => {
        fill(list, h('p.muted', T.finding));
        try {
          const items = ndi ? (await NDI.sources()).map((n) => [n, n]) : await desk.syphonSources();
          fill(list, items.length
            ? items.map(([id, label]) => h('button.btn', { onclick: () => connect(() => (ndi ? openNdi(id) : openSyphon(id, label))) }, label))
            : h('p.muted', T.none));
        } catch (err) { fill(list, h('p.muted', String(err))); }
      };
      const dlg = h('div.modal', { onclick: (e) => e.target === dlg && close(null) },
        h('div.dialog', h('h3', T.title), h('p.muted.small', T.note), list,
          h('div.btnrow', h('button.btn', { onclick: load }, '새로 고침'), h('button.btn', { onclick: () => close(null) }, '닫기'))));
      dlg._close = () => close(null);
      document.body.append(dlg);
      load();
    });
  }
  /** 입력 화질: 프리셋 또는 직접 입력(LED 등 특이한 비율). 이 기기에 저장 */
  function qualityField() {
    const q = inputQuality(), custom = ui.customQ || !isPresetQuality(q);
    const apply = (w, h2) => { const v = setInputQuality(w, h2); engine.setInputQuality(v); return v; };
    const sel = h('select', { title: '프로젝터 한 대에 들어가는 입력 영상의 최대 해상도(이 기기에 저장). 더 큰 소스는 비율을 지키며 이 안에 맞춰 줄입니다',
      onchange: (e) => {
        if (e.target.value === 'custom') { ui.customQ = true; return drawRight(); }
        ui.customQ = false;
        const [w, h2] = e.target.value.split('x').map(Number);
        apply(w, h2); drawRight();
      } },
      INPUT_QUALITIES.map(([w, h2, label]) => h('option', { value: `${w}x${h2}`, selected: !custom && q[0] === w && q[1] === h2 }, label)),
      h('option', { value: 'custom', selected: custom }, custom ? `직접 입력 (${q[0]}×${q[1]})` : '직접 입력…'));
    let cw = q[0], ch = q[1];
    const commit = () => { [cw, ch] = apply(cw, ch); drawRight(); };
    return [field('화질', sel),
      custom && h('div.qcrow.res', h('span', '해상도'),
        h('label', numInput(cw, { min: INPUT_SIDE[0], max: INPUT_SIDE[1], step: 1, onInput: (v) => { cw = v; }, onCommit: commit })),
        h('label', numInput(ch, { min: INPUT_SIDE[0], max: INPUT_SIDE[1], step: 1, onInput: (v) => { ch = v; }, onCommit: commit }))),
      custom && h('p.muted.small', `LED 월처럼 비율이 다른 화면은 픽셀 수를 그대로 넣어 주세요(한 변 ${INPUT_SIDE[0]}–${INPUT_SIDE[1]}). 크게 잡을수록 무거워집니다.`)];
  }
  function sourceSection(p) {
    const cur = p.source ? getSource(p.source.id) : null;
    const crop = p.crop || [0, 0, 1, 1];
    const setCrop = (i, v) => {
      const c = [...crop]; c[i] = clamp(v / 100, i < 2 ? 0 : 0.02, i < 2 ? 0.98 : 1);
      c[2] = Math.max(0.02, Math.min(c[2], 1 - c[0])); c[3] = Math.max(0.02, Math.min(c[3], 1 - c[1]));
      setProj(p.id, { crop: c.map((x) => +x.toFixed(4)) });
      engine.atlasDirty = true;
    };
    return h('div.sec', h('div.sec-head', h('span', '입력 영상')),
      field('소스', h('select', { onchange: (e) => pickSource(p, e.target.value) },
        h('option', { value: '', selected: !p.source }, '테스트 패턴'),
        p.source && !cur && h('option', { value: p.source.id, selected: true, disabled: true }, `연결 끊김 · ${p.source.label}`),
        INPUTS.map((s) => h('option', { value: s.id, selected: cur === s }, `${SRC_KIND[s.kind] || ''} · ${s.label}`)),
        h('option', { value: '+file' }, '+ 영상·이미지 파일 열기…'),
        navigator.mediaDevices?.getDisplayMedia && h('option', { value: '+screen' }, '+ 화면·창 캡처…'),   // 아이패드 Safari에는 화면 캡처가 없다
        h('option', { value: '+camera' }, '+ 카메라…'),
        NDI && h('option', { value: '+ndi' }, '+ NDI 소스… (실험적)'),
        DESKTOP && !WIN && h('option', { value: '+syphon' }, '+ Syphon 소스… (실험적)'))),
      qualityField(),
      cur && h('div.qcrow.four', h('span', '사용 영역 %'),
        ...['X', 'Y', '폭', '높이'].map((t, i) => h('label', h('small', t), numInput(+(crop[i] * 100).toFixed(1), { min: i < 2 ? 0 : 2, max: 100, step: 1, onInput: (v) => setCrop(i, v), onCommit: () => drawRight() })))),
      cur && h('div.btnrow', h('button.btn.sm', { onclick: () => { closeSource(cur.id); } }, '이 소스 닫기')),
      h('p.muted.small', cur
        ? '“투사 화면” 모드에서 보입니다. 넓은 영상 하나를 여러 프로젝터가 나눠 쓰려면 사용 영역으로 잘라 주세요. 화면비가 다르면 레터박스로 맞춥니다.'
        : p.source ? '입력은 실행 중에만 유지됩니다. 소스를 다시 골라 주세요.'
        : '프로젝터마다 다른 영상을 넣을 수 있습니다. 컴퓨터 화면이나 특정 창을 그대로 받아 투사 결과를 미리 봅니다.'));
  }

  // ── 퀵 코너 (4점 코너 보정) ─────────────────────────────
  const QC_NAMES = ['좌하', '우하', '우상', '좌상'];
  function setCorner(p, i, x, y, redraw) {
    const q = [...(p.qc || QC_DEFAULT)];
    const bx = QC_DEFAULT[i * 2], by = QC_DEFAULT[i * 2 + 1];
    q[i * 2] = bx ? clamp(x, 0.55, 1) : clamp(x, 0, 0.45);
    q[i * 2 + 1] = by ? clamp(y, 0.55, 1) : clamp(y, 0, 0.45);
    setProj(p.id, { qc: q.map((v) => +v.toFixed(4)) }, redraw);
  }
  function cornerSection(p) {
    const q = p.qc || QC_DEFAULT, o = optics(p), w = o.warp;
    const row = (i) => {
      const bx = QC_DEFAULT[i * 2], by = QC_DEFAULT[i * 2 + 1];
      const inX = Math.abs(q[i * 2] - bx) * 100, inY = Math.abs(q[i * 2 + 1] - by) * 100;
      const set = (ix, iy) => setCorner(p, i, bx ? 1 - ix / 100 : ix / 100, by ? 1 - iy / 100 : iy / 100);
      return h('div.qcrow', h('span', QC_NAMES[i]),
        numInput(+inX.toFixed(1), { min: 0, max: 45, step: 0.5, onInput: (v) => set(v, inY), onCommit: () => drawRight() }),
        numInput(+inY.toFixed(1), { min: 0, max: 45, step: 0.5, onInput: (v) => set(inX, v), onCommit: () => drawRight() }));
    };
    return h('div.sec', h('div.sec-head', h('span', '퀵 코너 (코너 보정)')),
      h('div.qcrow.head', h('span', '모서리'), h('span', '가로 안쪽 %'), h('span', '세로 안쪽 %')),
      [3, 2, 0, 1].map(row),
      h('div.btnrow',
        h('button.btn.sm', { onclick: () => setLens(p.id, true) }, icon(I.lens, 14), '렌즈 뷰에서 끌어 맞추기'),
        !readOnly && w && h('button.btn.sm', { onclick: () => setProj(p.id, { qc: [...QC_DEFAULT] }, true) }, '초기화')),
      w ? h('dl.spec',
        h('dt', '사용 패널 면적'), h('dd', `${fmt(w.area * 100, 0)}%`),
        h('dt', '유효 해상도(약)'), h('dd', `${Math.round(o.model.res[0] * w.w)} × ${Math.round(o.model.res[1] * w.h)} px`),
        h('dt', '유효 광출력'), h('dd', `${fmtInt(o.flux * w.area)} lm (−${fmt((1 - w.area) * 100, 0)}%)`))
        : h('p.muted.small', '네 모서리를 안쪽으로 당겨 영상을 원하는 면에 맞춥니다. 렌즈 뷰를 열고 모서리 점을 끌거나 값을 입력하세요. 실제 프로젝터처럼 당긴 만큼 해상도와 광량을 잃습니다.'));
  }

  /** 이 프로젝터의 값을 나머지 전체에 맞춰 넣기 */
  function bulkSection(p) {
    if (readOnly || project.projectors.length < 2) return null;
    const others = project.projectors.filter((x) => x.id !== p.id);
    const each = (fn, msg) => () => { for (const x of others) setProj(x.id, fn(x)); drawLeft(); toast(msg); };
    const spread = () => {
      const list = [...project.projectors].sort((a, b) => a.pos[0] - b.pos[0]);
      const x0 = list[0].pos[0], x1 = list[list.length - 1].pos[0];
      list.forEach((x, i) => setProj(x.id, { pos: [+(x0 + ((x1 - x0) * i) / (list.length - 1)).toFixed(3), x.pos[1], x.pos[2]] }));
      drawRight(); toast('좌우 간격을 같게 맞췄습니다.');
    };
    return h('div.sec', h('div.sec-head', h('span', '전체에 맞추기')),
      h('div.btnrow',
        h('button.btn.sm', { title: '모든 프로젝터를 이 모델·렌즈·줌으로', onclick: each(() => ({ modelId: p.modelId, lensId: p.lensId, tr: p.tr }), '모델과 렌즈를 전체에 적용했습니다.') }, '모델·렌즈'),
        h('button.btn.sm', { title: '모든 프로젝터를 이 높이(Y)로', onclick: each((x) => ({ pos: [x.pos[0], p.pos[1], x.pos[2]] }), '높이를 전체에 맞췄습니다.') }, '높이'),
        h('button.btn.sm', { title: '모든 프로젝터를 이 거리(Z)로', onclick: each((x) => ({ pos: [x.pos[0], x.pos[1], p.pos[2]] }), '앞뒤 위치를 전체에 맞췄습니다.') }, '앞뒤 위치'),
        h('button.btn.sm', { title: '모든 프로젝터를 이 틸트·롤과 시프트로', onclick: each((x) => ({ rot: [p.rot[0], x.rot[1], p.rot[2]], shiftV: p.shiftV, shiftH: p.shiftH }), '틸트와 시프트를 전체에 맞췄습니다.') }, '틸트·시프트'),
        h('button.btn.sm', { title: '모든 프로젝터를 이 밝기로', onclick: each(() => ({ brightness: p.brightness, edge: p.edge ?? EDGE_DEFAULT, picMode: p.picMode || PIC_MODE_DEFAULT, hours: p.hours || 0 }), '밝기를 전체에 맞췄습니다.') }, '밝기'),
        project.projectors.length > 2 && h('button.btn.sm', { title: '가장 왼쪽과 오른쪽 사이에 같은 간격으로', onclick: spread }, '좌우 간격 균등')),
      h('p.muted.small', '이 프로젝터의 값을 나머지 프로젝터에 한 번에 넣습니다. Ctrl+Z로 되돌릴 수 있습니다.'));
  }

  function mountSection(p) {
    const ceiling = p.mount?.type === 'ceiling';
    const ceilY = () => engine.rigs.get(p.id)?.ceilingY;
    const out = h('b.mono-val', ceiling && ceilY() != null ? `${fmt(ceilY())} m` : '–');
    return h('div.sec', h('div.sec-head', h('span', '설치')),
      field('방식', h('select', { disabled: readOnly, onchange: (e) => setProj(p.id, { mount: e.target.value === 'ceiling' ? { type: 'ceiling', pole: p.mount?.pole || 0.6 } : { type: 'none', pole: p.mount?.pole } }, true) },
        h('option', { value: 'none', selected: !ceiling }, '바닥 · 스탠드'),
        h('option', { value: 'ceiling', selected: ceiling }, '천장 행잉 (봉 + 브라켓)'))),
      ceiling && slider('봉 길이', p.mount.pole, { min: 0.2, max: 3, step: 0.01, unit: 'm', onInput: (v) => { setProj(p.id, { mount: { type: 'ceiling', pole: +v.toFixed(2) } }); out.textContent = `${fmt(ceilY())} m`; } }),
      ceiling && h('div.field', h('span', '천장 고정 높이'), out, h('em', '')),
      ceiling && !readOnly && field('천장 높이에 맞춤', h('input.num', { type: 'number', min: 0.5, step: 0.1, placeholder: '예: 4.5', onchange: (e) => {
        const H = parseFloat(e.target.value);
        if (!isFinite(H) || ceilY() == null) return;
        const pole = +clamp(H - (ceilY() - p.mount.pole), 0.2, 3).toFixed(2);
        setProj(p.id, { mount: { type: 'ceiling', pole } }, true);
        if (Math.abs(H - (ceilY() ?? H)) > 0.011) toast('봉 길이 범위(0.2–3 m)를 벗어나 가장 가까운 값으로 맞췄습니다.');
      } }), 'm'),
      ceiling && h('p.muted.small', '프로젝터를 뒤집어 다는 설치입니다. 봉은 항상 수직이고 브라켓에서 틸트를 잡습니다. 본체가 뒤집히므로 렌즈 시프트·오프셋 방향이 반대로 적용됩니다(화면이 렌즈 아래쪽으로).'));
  }

  const lxText = (v) => (v > 0 && v < 10 ? fmt(v, 1) : fmtInt(v));
  /** 흰 영상과 검은 영상이 스크린에서 얼마나 차이 나는지: (흰 화면 + 다른 빛) ÷ (검은 화면 + 다른 빛). 작업등은 뺀 공연 상태 */
  const contrastOf = (white, black, light) => { const o = (light ? light.direct + light.spill : 0) + (project.settings.ambient || 0); return (white + o) / Math.max(black + o, 1e-4); };
  const ratioText = (r) => `약 ${r < 10 ? fmt(r, 1) : fmtInt(r)} : 1`;
  function realRows(c) {
    return [
      h('dt', '화면 중심 · 흰 영상'), h('dd', `${lxText(c.lux)} lx`),
      h('dt', '화면 중심 · 검은 영상'), h('dd', `${lxText(c.black)} lx`),
      h('dt', '화면 중심 · 무대 조명'), h('dd', `${lxText(c.light.direct + c.light.spill)} lx (튄 빛 ${lxText(c.light.spill)})`),
      h('dt', '흰색 : 검은색 (작업등 제외)'), h('dd', ratioText(contrastOf(c.lux, c.black, c.light))),
    ];
  }
  function drawStats() {
    const s = ui.sel;
    if (!stats || s?.kind !== 'projector' || !P(s.id)) { if (!s && ui.ws === 'proj') drawSceneSummary(); return; }
    const p = P(s.id), info = stats.points.get(p.id);
    if (!info) { fill(elStats, h('p.muted', '숨겨진 프로젝터입니다.')); return; }
    const c = info.center;
    const grid = h('div.ptgrid', [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => h('span', info.list[i] ? fmtLux(info.list[i].lux) : '–')));
    const corners = [9, 10, 11, 12].map((i) => (info.list[i] ? fmtLux(info.list[i].lux) : '–'));
    fill(elStats, 
      c ? h('dl.spec',
        h('dt', '투사 거리'), h('dd', `${fmt(c.distance)} m`),
        h('dt', '화면 크기'), h('dd', `${fmt(c.width)} × ${fmt(c.height)} m`),
        h('dt', '픽셀 크기'), h('dd', `${fmt(c.pxMm, 1)} mm/px`),
        h('dt', '13점 평균'), h('dd', `${fmtInt(info.avg)} lx`),
        h('dt', '화면 휘도 (약)'), h('dd', `${fmtInt((info.avg * c.gain) / Math.PI)} nit${c.gain !== 1 ? ` (게인 ${fmt(c.gain, 2)})` : ''}`),
        h('dt', '최소 / 최대'), h('dd', `${fmtInt(info.min)} / ${fmtInt(info.max)} lx`),
        h('dt', '균일도 (최소/평균)'), h('dd', info.avg ? `${fmt((info.min / info.avg) * 100, 0)}%` : '–'),
        c.light && realRows(c),
        !c.light && (project.settings.ambient || 0) > 0 && h('dt', '명암비 (주변광 기준)'), !c.light && (project.settings.ambient || 0) > 0 && h('dd', `약 ${fmtInt(info.avg / project.settings.ambient)}:1`),
        info.depthMax > 0 && h('dt', '화면 안 거리 차'), info.depthMax > 0 && h('dd', `${fmt(info.depthMax - info.depthMin, 2)} m (${fmt(info.depthMin, 1)}–${fmt(info.depthMax, 1)} m)`),
        project.projectors.length > 1 && h('dt', '다른 프로젝터와 겹침'), project.projectors.length > 1 && h('dd', `화면의 약 ${fmt(info.overlap * 100, 0)}%`))
        : h('p.muted', '화면 중심이 표면에 닿지 않습니다. 방향을 조정해 주세요.'),
      h('div.ptwrap', h('small', '13점 조도 (lx) — 9구역 중심'), grid, h('small', `모서리 4점: ${corners.join(' · ')}`),
        info.hits < SAMPLE_UV.length && h('small.warn', `${SAMPLE_UV.length - info.hits}개 측정점이 표면을 벗어났습니다.`)),
      c && info.depthMax - info.depthMin > c.depth * 0.25 && h('small.warn', '화면 안에서 거리 차가 큽니다. 한쪽 초점이 흐려질 수 있으니 렌즈의 초점 범위를 확인하세요.'),
      c && distTable(p, c.depth));
  }

  /** 정면 스크린 기준 거리별 화면 크기·평균 조도 (거리 2배 → 면적 4배 → 밝기 1/4) */
  function distTable(p, depth) {
    const o = optics(p);
    const row = (d, cur) => h(cur ? 'tr.cur' : 'tr', h('td', `${fmt(d, 1)} m`), h('td', `${fmt(o.W * d, 1)} × ${fmt(o.H * d, 1)} m`), h('td', `${fmtLux(o.flux / (o.W * o.H * d * d))} lx`));
    return h('div.ptwrap', h('small', '거리별 밝기 — 정면 투사 시 화면 평균'),
      h('table.dist', h('tr', h('th', '거리'), h('th', '화면'), h('th', '평균 조도')),
        [0.5, 0.75, 1, 1.5, 2].map((k) => row(depth * k, k === 1))),
      h('small', '거리가 2배가 되면 화면 면적은 4배, 밝기는 1/4이 됩니다. 비스듬한 면은 입사각만큼 더 어두워집니다.'));
  }

  function drawObject(o) {
    const g = engine.objs.get(o.id);
    const raw = g?.userData.rawSize;
    fill(elRight, 
      h('div.insp-head', h('i.sq.lg'),
        readOnly ? h('b.title', o.name) : h('input.title', { value: o.name, onchange: (e) => setObj(o.id, { name: e.target.value || o.name }, true) }),
        !readOnly && o.type === 'actor' && h('button.iconbtn.sm', { title: '복제 (Ctrl+D)', onclick: duplicateSel }, icon(I.copy, 15)),
        !readOnly && o.type !== 'ground' && h('button.iconbtn.sm.danger', { title: '삭제', onclick: armed(() => removeSel()) }, icon(I.trash, 15))),
      o.type !== 'ground' && show.keySection({ id: o.id, kind: o.type === 'actor' ? 'actor' : 'object', el: o }),
      o.type === 'actor' && h('div.sec', h('div.sec-head', h('span', '배우')),
        h('div.vec', h('span.vec-label', '자세'), h('div.seg.wrap', POSES.map(([k, label]) => h(`button${o.pose === k ? '.on' : ''}`, { disabled: readOnly, onclick: () => setObj(o.id, { pose: k }, true) }, label)))),
        field('옷차림', h('select', { disabled: readOnly, onchange: (e) => setObj(o.id, { look: e.target.value }, true) }, LOOKS.map((l) => h('option', { value: l.id, selected: l.id === o.look }, l.name)))),
        field('키', numInput(Math.round((o.scale || 1) * (LOOKS.find((l) => l.id === o.look)?.body === 'f' ? 164 : 172)), { min: 100, max: 220, step: 1, onInput: (v) => v > 0 && setObj(o.id, { scale: +(clamp(v, 100, 220) / (LOOKS.find((l) => l.id === o.look)?.body === 'f' ? 164 : 172)).toFixed(3) }) }), 'cm'),
        h('div.field', h('span', '옷 색'), h('input.colorin', { type: 'color', disabled: readOnly, value: o.color || LOOKS.find((l) => l.id === o.look)?.tint || LOOKS.find((l) => l.id === o.look)?.top || '#808080', oninput: (e) => setObj(o.id, { color: e.target.value }), onchange: () => drawRight() }),
          !readOnly && o.color ? h('button.btn.sm', { title: '고른 옷차림의 원래 옷으로', onclick: () => { delete O(o.id).color; setObj(o.id, {}, true); } }, '원래 옷') : h('em', '')),
        h('p.muted.small', '실제 사람 비례의 모델(MakeHuman)입니다. 자세는 프리셋만 있고 관절을 따로 움직일 수는 없습니다. 옷 색을 바꾸면 무늬와 주름의 밝고 어두움만 남기고 옷 전체를 그 색으로 칠합니다(윗옷·아래옷을 따로 칠할 수는 없습니다). 앉기 자세에는 받침 상자가 같이 나옵니다. 씬마다 자세를 다르게 잡을 수 있습니다.')),
      screenSection(o),
      materialSection(o),
      h('div.sec', h('div.sec-head', h('span', '변환')),
        vec3('위치 (m)', o.pos, ['X', 'Y', 'Z'], 0.1, (a) => setObj(o.id, { pos: a })),
        vec3('회전 (°)', o.rot, ['X', 'Y', 'Z'], 1, (a) => setObj(o.id, { rot: a })),
        o.type === 'image' && field('실제 폭', numInput(o.size[0], { min: 0.1, step: 0.5, onInput: (v) => { if (v > 0) { const cur = O(o.id).size; setObj(o.id, { size: [v, +(v * cur[1] / cur[0]).toFixed(3)] }); } }, onCommit: () => drawRight() }), 'm'),
        o.type === 'image' && h('p.muted.small', `도면에서 길이를 아는 구간을 기준으로 전체 폭을 넣으세요. 지금 ${fmt(o.size[0], 1)} × ${fmt(o.size[1], 1)} m입니다. 줄자로 확인하면 정확합니다.`),
        !['ground', 'image', 'actor'].includes(o.type) && field('배율', numInput(o.scale || 1, { min: 0.001, step: 0.1, onInput: (v) => v > 0 && setObj(o.id, { scale: v }) }), '×'),
        raw && h('p.muted.small', `원본 크기 ${raw.map((x) => fmt(x)).join(' × ')} m → 현재 ${raw.map((x) => fmt(x * (o.scale || 1))).join(' × ')} m. mm 단위 모델이면 배율 0.001을 입력하세요.`)),
      !['ground', 'image', 'actor'].includes(o.type) && h('div.sec', h('div.sec-head', h('span', '표면')),
        field('스크린 게인', numInput(o.gain ?? 1, { min: 0.1, max: 5, step: 0.1, onInput: (v) => { if (v > 0) { setObj(o.id, { gain: +clamp(v, 0.1, 5).toFixed(2) }); engine.invalidate(); } } }), '×'),
        h('p.muted.small', '막이나 벽의 반사 특성입니다. 무광 흰 면은 1.0, 회색 스크린은 0.6–0.9, 고게인 스크린은 1.3 이상. 조도(lx)는 그대로이고 눈에 보이는 휘도(nit)가 게인만큼 달라집니다.'),
        (o.gain ?? 1) > 1 && field('반게인 각도', numInput(o.halfGain ?? '', { min: 5, max: 85, step: 1, allowEmpty: true, onInput: (v) => { setObj(o.id, { halfGain: v > 0 ? clamp(v, 5, 85) : undefined }); engine.invalidate(); }, onCommit: () => drawRight() }), '°'),
        (o.gain ?? 1) > 1 && h('p.muted.small', `실제 밝기 보기에서 게인 1보다 큰 면은 보는 방향에 따라 밝기가 달라집니다(영상이 정반사되는 쪽이 가장 밝음). 스크린 사양서의 반게인 각도(정면 밝기의 절반이 되는 각)를 넣으세요. 비우면 빛의 양이 무광 흰 면과 같다고 보는 근사로 약 ${Math.round(halfGainOf(o))}°를 씁니다.`)),
      o.size && o.type !== 'image' && h('div.sec', h('div.sec-head', h('span', '크기 (m)')),
        h('div.vec', h('div.vec-row', o.size.map((v, i) =>
          h('label', h('b', (o.type === 'ground' ? ['폭', '깊이'] : ['폭', '높이', '깊이'])[i]),
            numInput(v, { min: 0.1, step: 0.1, onInput: (x) => { if (x > 0) { const sz = [...O(o.id).size]; sz[i] = x; setObj(o.id, { size: sz }); } } })))))),
      g?.userData.missing && h('p.warn', '이 파일은 이 브라우저에 저장되어 있지 않습니다. 다시 가져와 주세요.'));
  }

  /** 임시 재질: 프리셋(색·반사율·무늬·게인)과 직접 고르는 색 */
  function screenSection(o) {
    if (!['plane', 'box', 'model'].includes(o.type)) return null;
    const S = SCREENS[o.screen], t = S ? (S.adjustable && typeof o.trans === 'number' ? o.trans : S.trans) : 0;
    const pick = (key) => {
      const cur = O(o.id);
      delete cur.trans;
      if (!key) delete cur.screen;
      setObj(o.id, key ? { screen: key } : {}, true); engine.invalidate();
    };
    return h('div.sec', h('div.sec-head', h('span', '스크린 종류')),
      field('소재', h('select', { disabled: readOnly, onchange: (e) => pick(e.target.value) },
        h('option', { value: '', selected: !S }, '기본 (앞뒤 구분 없음)'),
        Object.entries(SCREENS).map(([k, v]) => h('option', { value: k, selected: k === o.screen }, v.name)))),
      S?.adjustable && field('투과율', numInput(Math.round(t * 100), { min: 0, max: 95, step: 5, onInput: (v) => { if (v >= 0) { setObj(o.id, { trans: +(clamp(v, 0, 95) / 100).toFixed(2) }); engine.invalidate(); } }, onCommit: () => drawRight() }), '%'),
      h('p.muted.small', S
        ? `${S.note}${S.adjustable ? ` 지금은 투사한 빛의 약 ${Math.round(t * 100)}%가 뒤로 지나가고, 이 면의 영상은 그만큼 어두워집니다.` : ''} 값은 눈대중이라 실제 원단으로 확인이 필요합니다.`
        : '판인지 천인지 샤막인지 정하면 뒷면에서 영상이 보이는지, 빛이 뒤쪽 무대와 배우까지 지나가는지가 달라집니다.'));
  }
  function materialSection(o) {
    if (!['ground', 'box', 'plane', 'model'].includes(o.type)) return null;
    const M = o.material ? MATERIALS[o.material] : null, groups = [...new Set(Object.values(MATERIALS).map((m) => m.group))];
    const pick = (key) => {
      const m = MATERIALS[key], patch = { material: key || undefined, color: undefined };
      if (m && o.type !== 'ground') patch.gain = m.gain;
      if (!key) delete O(o.id).material;
      delete O(o.id).color; delete O(o.id).refl;
      setObj(o.id, patch, true); engine.invalidate();
    };
    const fallback = { ground: '#5d6068', box: '#a4a7ad', plane: '#d8d8d4', model: '#9a9da3' }[o.type];
    return h('div.sec', h('div.sec-head', h('span', '재질')),
      field('임시 재질', h('select', { disabled: readOnly, onchange: (e) => pick(e.target.value) },
        h('option', { value: '', selected: !M }, o.type === 'model' ? '모델 원래 재질' : '기본 (단색)'),
        groups.map((g) => h('optgroup', { label: g }, Object.entries(MATERIALS).filter(([, m]) => m.group === g).map(([k, m]) => h('option', { value: k, selected: k === o.material }, m.name)))))),
      h('div.field', h('span', '색'), h('input.colorin', { type: 'color', disabled: readOnly, value: o.color || M?.color || fallback, oninput: (e) => setObj(o.id, { color: e.target.value }), onchange: () => drawRight() }),
        !readOnly && o.color ? h('button.btn.sm', { title: '재질의 원래 색으로', onclick: () => { delete O(o.id).color; setObj(o.id, {}, true); } }, '원래 색') : h('em', '')),
      !readOnly && h('div', field('반사율 (실제 밝기)', numInput(o.refl ? +(o.refl * 100).toFixed(1) : '', { min: 0.5, max: 100, step: 1, allowEmpty: true,
        onInput: (v) => { const cur = O(o.id); if (v > 0) setObj(o.id, { refl: +clamp(v / 100, 0.005, 1).toFixed(4) }); else { delete cur.refl; setObj(o.id, {}); } engine.invalidate(); } }), '%'),
        h('p.muted.small', '흰 종이는 약 80, 검은 바닥은 약 5입니다. 비우면 재질이나 색에서 정합니다. 바닥을 비춘 빛과 바닥에서 되비친 빛을 조도계로 재어 나눈 값을 넣으면 가장 정확합니다.')),
      h('p.muted.small', M
        ? `투사 영상·조명 반사 약 ${Math.round(M.reflect * 100)}%${o.type !== 'ground' ? `, 스크린 게인 ${fmt(M.gain, 2)}로 맞췄습니다` : ''}. 실제 재질을 받기 전에 쓰는 눈대중 값입니다.`
        : '무대디자이너에게 재질을 받기 전이면 임시 재질을 골라 두세요. 재질마다 영상과 조명이 비치는 정도가 다릅니다.'));
  }

  function drawScene() {
    const s = project.settings;
    elStats = h('div.stats');
    fill(elRight, 
      h('div.insp-head', h('b.title', '씬 분석')),
      h('div.sec', h('div.sec-head', h('span', '켜진 프로젝터 조도')), elStats),
      h('div.sec', h('div.sec-head', h('span', '조도 스케일')),
        field('Absolute 최대', numInput(s.maxLux ?? '', { min: 1, step: 50, allowEmpty: true, onInput: (v) => setSettings({ maxLux: v > 0 ? v : null }, false) }), 'lx'),
        field('Deviation 목표', numInput(s.target ?? '', { min: 1, step: 50, allowEmpty: true, onInput: (v) => setSettings({ target: v > 0 ? v : null }, false) }), 'lx'),
        field('Deviation 범위 ±', numInput(s.devRange, { min: 5, max: 200, step: 5, onInput: (v) => v > 0 && setSettings({ devRange: v }, false) }), '%'),
        field('픽셀 밀도 최대', numInput(s.maxPx ?? '', { min: 0.1, step: 1, allowEmpty: true, onInput: (v) => setSettings({ maxPx: v > 0 ? v : null }, false) }), 'mm'),
        field('주변광', numInput(s.ambient || 0, { min: 0, step: 5, onInput: (v) => setSettings({ ambient: Math.max(0, v) }, false) }), 'lx'),
        h('p.muted.small', '최대·목표 칸을 비워 두면 13점 측정값에서 자동으로 정합니다.'),
        h('label.check', h('input', { type: 'checkbox', checked: s.showPoints, onchange: (e) => setSettings({ showPoints: e.target.checked }, false) }), '선택한 프로젝터의 13점 조도 표시'),
        h('label.check', h('input', { type: 'checkbox', checked: s.falloff !== false, onchange: (e) => setSettings({ falloff: e.target.checked }, false) }), '배치·테스트 패턴에 거리별 밝기 반영'),
        h('label.check', h('input', { type: 'checkbox', checked: s.showDims !== false, onchange: (e) => setSettings({ showDims: e.target.checked }, false) }), '선택한 프로젝터의 화면 크기·거리 표시'),
        h('label.check', h('input', { type: 'checkbox', checked: s.showFrustum !== false, onchange: (e) => { setSettings({ showFrustum: e.target.checked }, false); engine.invalidate(); } }), '프로젝터 투사 범위 선 표시')),
      h('div.sec', h('div.sec-head', h('span', '실제 밝기 보기')),
        h('label.check', h('input', { type: 'checkbox', checked: !!s.real, onchange: (e) => setSettings({ real: e.target.checked }) }), '투사 화면·무대 뷰를 실제 밝기로 그리기'),
        field('흰색 기준', numInput(s.whiteLux || WHITE_LUX, { min: 10, max: 20000, step: 10, onInput: (v) => v >= 10 && setSettings({ whiteLux: v }, false) }), 'lx'),
        h('p.muted.small', `흰 무광면이 이 조도를 받으면 모니터의 흰색이 됩니다. 모니터의 흰색을 약 ${Math.round((s.whiteLux || WHITE_LUX) / Math.PI)} nit로 맞추고 방을 어둡게 하면 실제 휘도와 거의 같아집니다. 기준은 저절로 바뀌지 않으니, 배치안을 비교할 때는 같은 값으로 두세요.`),
        h('label.check', h('input', { type: 'checkbox', checked: !!s.showClip, onchange: (e) => setSettings({ showClip: e.target.checked }, false) }), '기준을 넘어 하얗게 잘린 곳 표시 (분홍 빗금)'),
        h('p.muted.small', `투사 영상, 무대 조명, 바닥과 벽에서 한 번 튄 조명, 주변광, 작업등(투사 화면에서만, 100% = 무대 바닥에서 약 ${s.workLux ?? WORK_LUX} lx)을 더한 뒤 재질의 반사율을 곱합니다. 재질 반사율과 프로젝터 명암비는 재기 전에는 가정값이므로 결과도 추정입니다. 프로젝터를 고르고 "현장 측정" 칸에 극장에서 잰 값을 넣으면 더 가까워집니다.`)),
      h('div.sec', h('div.sec-head', h('span', '엣지 블렌딩')),
        h('label.check', h('input', { type: 'checkbox', checked: !!s.blend, disabled: readOnly, onchange: (e) => { setSettings({ blend: e.target.checked }, false); engine.invalidate(); } }), '겹친 구간에 블렌딩 적용'),
        h('p.muted.small', '배치 모드에서 두 대 이상 겹치는 구간은 빗금으로 보입니다. 블렌딩을 켜면 겹친 구간의 밝기를 영상 가장자리 쪽으로 서서히 줄여 이음매가 고르게 되고, 조도 히트맵과 수치도 블렌딩 후 값으로 바뀝니다. 끄면 겹친 만큼 그대로 더해집니다.')),
      h('div.sec', h('p.muted.small', '조도는 정격 광출력을 기준으로 지점마다 거리(역제곱)와 입사각, 주변부 밝기 설정을 반영한 이론값입니다. 배치·테스트 패턴 모드에서도 먼 곳과 비스듬한 면이 어둡게 보입니다. 줌·화질 모드·광원 시간 손실은 프로젝터별 설정대로 반영하지만 렌즈별 실측값이 아닌 대표값이므로 실제 설치 시 10–25% 여유를 두세요.')));
    drawSceneSummary();
  }
  function drawSceneSummary() {
    if (!stats || ui.sel || ui.ws !== 'proj') return;
    const zones = stats.zones || [], lit = zones.some((z) => z.light > 0), dot = (id) => h('i.dot', { title: P(id)?.name, style: { background: P(id)?.color } });
    fill(elStats, 
      zones.length > 0 && h('table.sum.zones',
        h('tr', h('th', '비추는 프로젝터'), h('th', '합계 lx'), lit && h('th', '무대 조명 lx')),
        zones.map((z) => h('tr', h('td', z.parts.map((x) => h('span', dot(x.id), z.parts.length > 1 ? fmtLux(x.lux) : P(x.id)?.name))), h('td', fmtLux(z.lux)), lit && h('td', lxText(z.light))))),
      zones.length > 0 && h('p.muted.small', `같은 프로젝터가 비추는 구간마다 한가운데 한 점의 값입니다. 꺼 둔 프로젝터, 무대 조명, 주변광은 합계에 넣지 않습니다.${project.settings.blend ? ' 엣지 블렌딩을 적용한 값입니다.' : ''}`),
      project.projectors.length ? h('table.sum',
        h('tr', h('th', ''), h('th', '거리'), h('th', '화면 폭'), h('th', '평균 lx')),
        project.projectors.map((p) => {
          const info = stats.points.get(p.id);
          return h('tr', { onclick: () => engine.select({ kind: 'projector', id: p.id }) },
            h('td', h('i.dot', { style: { background: p.color } }), p.name),
            h('td', info?.center ? `${fmt(info.center.distance, 1)} m` : '–'),
            h('td', info?.center ? `${fmt(info.center.width, 1)} m` : '–'),
            h('td', info ? fmtInt(info.avg) : p.visible === false ? '꺼짐' : '–'));
        }),
        h('tr.total', h('td', { title: '겹친 곳은 더한 값, 주변광 포함' }, '전체 (중첩 포함)'), h('td', ''), h('td', ''), h('td', fmtInt(stats.avg))))
      : h('p.muted', '프로젝터를 추가하면 요약이 표시됩니다.'));
  }

  // ── 뷰포트 오버레이 ─────────────────────────────────
  function drawLegend() {
    const s = project.settings;
    if (ui.stage || !HEAT.includes(s.mode) || !scale) { elLegend.hidden = true; return; }
    elLegend.hidden = false;
    let grad, ticks, title;
    if (s.mode === 'density') {
      grad = `linear-gradient(90deg,${TURBO.join(',')})`;
      ticks = ['0', fmt(scale.maxPx / 2, 1), `${fmt(scale.maxPx, 1)} mm/px`];
      title = `픽셀 크기${s.maxPx ? '' : ' (자동 스케일)'} · 작을수록 선명`;
    } else if (s.mode === 'deviation') {
      grad = 'linear-gradient(90deg,#1a38f2,#ededE6 50%,#f21a1a)';
      const r = s.devRange;
      ticks = [`−${r}%`, `${fmtInt(scale.target)} lx`, `+${r}%`];
      title = `Deviation · 목표 ${fmtInt(scale.target)} lx${s.target ? '' : ' (자동)'}`;
    } else {
      grad = `linear-gradient(90deg,${TURBO.join(',')})`;
      if (s.mode === 'norm') { ticks = ['0%', '50%', '100%']; title = `Norm · 100% = ${fmtInt(scale.max)} lx`; }
      else { ticks = ['0', fmtInt(scale.max / 2), `${fmtInt(scale.max)} lx`]; title = `Absolute${s.maxLux ? '' : ' (자동 스케일)'}`; }
    }
    fill(elLegend, h('b', title), h('div.bar', { style: { background: grad } }), h('div.ticks', ticks.map((t) => h('span', t))));
  }
  function drawTip(hov) {
    if (!hov) { elTip.hidden = true; return; }
    elTip.hidden = false;
    elTip.style.transform = `translate(${hov.x + 14}px, ${hov.y + 14}px)`;
    const dens = project.settings.mode === 'density';
    fill(elTip, h('b', dens ? (hov.parts.length ? `${fmt(Math.min(...hov.parts.map((x) => x.px)), 1)} mm/px` : '–') : `${fmtInt(hov.total)} lx`),
      hov.parts.map((x) => { const p = P(x.id); return h('span', h('i.dot', { style: { background: p?.color } }), dens ? `${p?.name ?? ''} ${fmt(x.px, 1)} mm/px · ${fmt(x.dist, 1)} m · 입사각 ${fmt(x.angle, 0)}°` : `${p?.name ?? ''} ${fmtInt(x.lux)} lx · ${fmt(x.dist, 1)} m · 입사각 ${fmt(x.angle, 0)}°`); }),
      hov.light && h('span', `무대 조명 ${lxText(hov.light.direct + hov.light.spill)} lx (튄 빛 ${lxText(hov.light.spill)})`),
      hov.light && hov.parts.length > 0 && h('span', `흰색 : 검은색 ${ratioText(contrastOf(hov.total - (project.settings.ambient || 0), hov.black, hov.light))} (작업등 제외)`),
      hov.light && hov.parts.length > 0 && h('span', `흰 영상 휘도 약 ${fmtInt(hov.total * (hov.gain > 1 ? hov.gain : 1) * hov.rho / Math.PI)} nit`),
      !dens && !hov.light && hov.parts.length > 0 && h('span', `휘도 약 ${fmtInt((hov.total * hov.gain) / Math.PI)} nit${hov.gain !== 1 ? ` · 게인 ${fmt(hov.gain, 2)}, 정면 기준` : ''}`),
      !hov.parts.length && h('span', '투사 영역 밖'));
  }
  function drawLensBar() {
    const p = ui.lensId && P(ui.lensId);
    elLensBar.hidden = !p || !!ui.stage;
    if (!p || ui.stage) return;
    fill(elLensBar, h('i.dot', { style: { background: p.color } }), h('span', `렌즈 뷰 · ${p.name}`),
      h('button.iconbtn.sm', { title: ui.lensExpanded ? '작게' : '크게', onclick: () => setLens(p.id, !ui.lensExpanded) }, icon(I.expand, 13)),
      h('button.iconbtn.sm', { title: '닫기', onclick: () => setLens(null) }, icon(I.close, 13)),
      !readOnly && [0, 1, 2, 3].map((i) => cornerHandle(p.id, i)));
  }
  function cornerHandle(pid, i) {
    const pos = (el) => { const q = P(pid)?.qc || QC_DEFAULT; el.style.left = `${q[i * 2] * 100}%`; el.style.top = `${(1 - q[i * 2 + 1]) * 100}%`; };
    const el = h('i.qc', { title: `${QC_NAMES[i]} 모서리 — 끌어서 코너 보정` });
    pos(el);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const r = elLensBar.getBoundingClientRect();
        setCorner(P(pid), i, (ev.clientX - r.left) / r.width, 1 - (ev.clientY - r.top) / r.height, false);
        pos(el);
      };
      const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); drawRight(); };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
    });
    return el;
  }
  let lastRect = '';
  function placeLensBar(rect) {
    if (!rect || elLensBar.hidden) return;
    const key = `${rect.x | 0},${rect.y | 0},${rect.w | 0},${rect.h | 0}`;
    if (key === lastRect) return;
    lastRect = key;
    Object.assign(elLensBar.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
  }
  function drawHint(text) {
    elHint.classList.toggle('top', (!!ui.lensId && !ui.lensExpanded) || !!ui.stage);   // 렌즈 미리보기가 왼쪽 아래를 쓰는 동안은 위로
    const edit = readOnly ? '' : ' · W/E/R: 이동/회전/크기 기즈모';
    elHint.textContent = text || (ui.stage ? '무대 뷰 · V/Esc: 끄기 · F: 정면 다시 맞추기 · P: 스크린샷' : ui.measure ? (engine.measure?.a ? '줄자: 두 번째 지점을 클릭하세요 · Esc: 끝내기' : '줄자: 표면이나 프로젝터를 클릭해 첫 지점을 찍으세요 · Esc: 끝내기')
      : ui.lensExpanded ? 'Esc: 렌즈 뷰 닫기'
      : TOUCH ? (ui.nav === 'unreal' ? `한 손가락: 둘러보기 · 두 손가락: 이동 · 핀치: 앞뒤 이동 · 탭: 선택${edit}` : `한 손가락: 회전 · 핀치: 줌 · 두 손가락 드래그: 이동 · 탭: 선택${edit}`)
      : ui.nav === 'unreal' ? `우클릭 드래그·Shift+스크롤: 둘러보기 (+WASD/QE 이동, 휠 속도) · 방향키: 이동 · Alt+드래그: 오빗 · 휠클릭: 팬 · F: 포커스${edit}`
      : `드래그: 회전 · 휠: 줌 · 우클릭 드래그: 이동 · F: 포커스${edit}`);
  }

  // ── 공유 ────────────────────────────────────────────
  async function openShare() {
    const code = await encodeShare(project);
    const codeOnly = EMBED || DESKTOP || IOS_APP;   // 주소가 없는 환경(앱·미리보기)은 링크 대신 코드로 공유
    const url = `${location.origin}${location.pathname}#v=${code}`;
    const hasModel = project.objects.some((o) => o.modelKey);
    const copy = async (text, label) => { try { await navigator.clipboard.writeText(text); toast(`${label} 복사됨`); } catch { toast('복사하지 못했습니다. 직접 선택해 복사해 주세요.'); } };
    const dlg = h('div.modal', { onclick: (e) => e.target === dlg && dlg.remove() },
      h('div.dialog',
        h('div.dlg-head', h('b', '읽기 전용 뷰 공유'), h('button.iconbtn', { onclick: () => dlg.remove() }, icon(I.close))),
        h('p', '받는 사람에게는 무대 뷰와 씬·시점 버튼만 있는 관람 화면이 먼저 열립니다. “자세히 보기”를 누르면 모드를 바꾸고 렌즈 뷰와 조도를 확인할 수 있지만 편집은 할 수 없습니다. 입력 영상·평면도 이미지·가져온 3D 모델은 담기지 않습니다. 씬 데이터가 ' + (codeOnly ? '코드' : '링크') + ' 자체에 담기므로 서버 업로드가 없습니다.'),
        h('textarea.text.mono', { readOnly: true, rows: 3, value: codeOnly ? code : url, onfocus: (e) => e.target.select() }),
        h('div.btnrow',
          !codeOnly && navigator.share && h('button.btn', { title: 'AirDrop·메시지·메일 등으로 보내기', onclick: () => navigator.share({ title: `${project.name} — 루미음 Simulation`, url }).catch(() => {}) }, icon(I.share), '보내기…'),
          !codeOnly && h('button.btn.primary', { onclick: () => copy(url, '링크') }, '링크 복사'),
          h(`button.btn${codeOnly ? '.primary' : ''}`, { onclick: () => copy(code, '공유 코드') }, codeOnly ? '공유 코드 복사' : '코드만 복사'),
          !codeOnly && h('a.btn', { href: url, target: '_blank', rel: 'noopener' }, '새 탭에서 열기'),
          !EMBED && h('button.btn.ghost', { onclick: () => saveFile(true) }, DESKTOP ? '프로젝트 파일 내보내기' : '프로젝트 파일 저장'),
          !EMBED && h('button.btn.ghost', { title: '극장·스크린·프로젝터·조명을 언리얼 One Simulation 플러그인이 읽는 .glb 한 파일로', onclick: exportUnreal }, '언리얼로 내보내기 (.glb)')),
        DESKTOP && h('p.muted.small', '받는 사람은 루미음 Simulation 홈 화면의 “공유받은 씬 열기”에 이 코드를 붙여 넣으면 됩니다.'),
        EMBED && h('p.muted.small', '이 미리보기 버전에서는 코드로 공유합니다. 직접 호스팅하면 주소 하나로 열리는 읽기 전용 링크가 만들어집니다.'),
        hasModel && h('p.warn', '가져온 3D 모델 파일은 링크에 포함되지 않습니다. 받는 사람에게는 기본 도형과 프로젝터만 보입니다.'),
        h('p.muted.small', '코드는 홈 화면의 “공유받은 씬 열기”에 붙여 넣어 열 수 있습니다.')));
    root.append(dlg);
  }

  /** 언리얼 플러그인용 GLB. 지금 배치안·지금 보이는 것 기준 */
  async function exportUnreal() {
    try {
      const { exportForUnreal } = await import('../scene/unrealExport.js');
      const { blob, summary } = exportForUnreal(engine, project);
      const safe = (project.name || 'one-simulation').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
      const r = await download(`${safe}.glb`, blob, 'model/gltf-binary');
      if (r === 'cancelled') return;
      const miss = summary.skipped.length ? ` · 빠진 것: ${summary.skipped.join(', ')}` : '';
      toast(`언리얼용 파일: 메시 ${summary.meshes}개, 프로젝터 ${summary.projectors}대, 조명 ${summary.lights}개 (${(summary.bytes / 1048576).toFixed(1)}MB)${miss}`);
    } catch (err) { console.error(err); toast('언리얼용 파일을 만들지 못했습니다.'); }
  }

  // ── 파일 끌어다 놓기 ────────────────────────────────
  if (!readOnly) {
    elStage.addEventListener('dragover', (e) => { e.preventDefault(); elStage.classList.add('dropping'); });
    elStage.addEventListener('dragleave', () => elStage.classList.remove('dropping'));
    elStage.addEventListener('drop', (e) => {
      e.preventDefault(); elStage.classList.remove('dropping');
      if (e.dataTransfer?.files?.length) addObject('model', e.dataTransfer.files);
    });
  }

  // ── 단축키 ──────────────────────────────────────────
  function onKey(e) {
    if (e.target.closest('input, textarea, select')) return;
    if (document.querySelector('.report, .modal')) { if (e.key === 'Escape') { const m = document.querySelector('.modal'); if (m?._close) m._close(); else m?.remove(); } return; }
    if (engine.fly.flying) return;   // 비행 중 WASD/QE는 이동 키
    // 글자·숫자 키는 자판 위치(e.code)로 읽는다. 한글 입력 상태에서는 W가 'ㅈ'로 들어와 단축키가 안 먹기 때문
    const k = (/^Key([A-Z])$/.exec(e.code)?.[1] || /^Digit([0-9])$/.exec(e.code)?.[1] || e.key).toLowerCase();
    if (k === ' ' && project.scenes?.length > 1) { e.preventDefault(); if (ui.ws !== 'show' && !ui.viewer) setWs('show'); return show.next(); }   // 다음 씬으로 넘어가기
    if ((k === 'pageup' || k === 'pagedown') && project.scenes?.length) { e.preventDefault(); return show.step(k === 'pageup' ? -1 : 1); }
    if (ui.viewer) {   // 관람 화면: 무대 뷰를 벗어나는 키는 받지 않는다
      if (k === 'escape') { if (ui.present) setPresent(false); else if (show.locked()) show.halt(true); }
      else if (k === 'p') takeScreenshot();
      else if (k === 'f') engine.frameStage();
      else if (/^[1-9]$/.test(k) && project.views?.[+k - 1]) goView(project.views[+k - 1]);
      return;
    }
    if (k === 'tab' && !e.ctrlKey && !e.metaKey && !e.altKey && (e.target === document.body || e.target.closest('.stage'))) {   // 단추에 포커스가 있으면 Tab은 원래대로 이동
      e.preventDefault(); const open = panels.left || panels.right; return setPanels({ left: !open, right: !open }); }
    if (show.locked()) { if (k === 'escape') show.halt(true); else if (k === 'p') takeScreenshot(); else if (k === 'v') setStage(!ui.stage); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); const a = e.shiftKey ? 'redo' : 'undo'; if (!DESKTOP || once(a)) { if (e.shiftKey) redo(); else undo(); } }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); if (!DESKTOP || once('redo')) redo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); if (!readOnly && !EMBED && (!DESKTOP || once(e.shiftKey ? 'export' : 'save'))) saveFile(e.shiftKey); }
    else if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); duplicateSel(); }
    else if (e.ctrlKey || e.metaKey) return;
    else if (k === 'w' && !readOnly) setGizmo('translate');
    else if (k === 'e' && !readOnly) setGizmo('rotate');
    else if (k === 'r' && !readOnly) setGizmo('scale');
    else if (k === 'f') { if (ui.stage) engine.frameStage(); else engine.frameSelection(); }
    else if (k === 'v') setStage(!ui.stage);
    else if (k === 'm' && !readOnly) setMeasure(!ui.measure);
    else if (k === 'p') takeScreenshot();
    else if (e.key === '?' || (e.code === 'Slash' && e.shiftKey)) openKeys();
    else if (/^[1-9]$/.test(k) && project.views?.[+k - 1]) engine.setView(project.views[+k - 1]);
    else if (k === 'delete' || k === 'backspace') { if (ui.sel && !(ui.sel.kind === 'object' && O(ui.sel.id)?.type === 'ground')) removeSel(); }
    else if (k === 'escape' && ui.stage) setStage(false);
    else if (k === 'escape' && ui.present) setPresent(false);
    else if (k === 'escape' && ui.measure) setMeasure(false);
    else if (k === 'escape') { if (ui.lensExpanded) setLens(ui.lensId, false); else engine.select(null); }
  }
  window.addEventListener('keydown', onKey);

  function drawAll() { drawTop(); drawLeft(); drawRight(); drawLegend(); drawLensBar(); drawHint(); show.drawDock(); drawViewer(); }
  if (readOnly) setViewer(true); else drawAll();

  applySources();
  const offSources = onSourcesChange(() => { applySources(); if (ui.sel?.kind === 'projector') drawRight(); });
  // 앱을 끌 때: 0.5초 기다리는 중인 변경을 바로 기록해 디스크 저장 대기열에 올린다
  const offQuit = DESKTOP && !readOnly ? desk.onBeforeQuit(() => {
    if (!saveTimer || disposed) return;
    clearTimeout(saveTimer); saveTimer = null;
    commitHistory(JSON.stringify(project));
    saveProject(project);
  }) : null;
  // 맥 메뉴 막대: 저장·내보내기·실행 취소·다시 실행·단축키 보기
  const offMenu = DESKTOP ? desk.onMenu((id) => {
    if (document.querySelector('.report, .modal') && id !== 'keys') return;
    if (id === 'keys') { if (!document.querySelector('.modal')) openKeys(); return; }
    if (readOnly || EMBED || show.locked() || !once(id)) return;
    if (id === 'save') saveFile(false); else if (id === 'export') saveFile(true);
    else if (id === 'undo') undo(); else if (id === 'redo') redo();
  }) : null;
  const offDesk = DESKTOP && !readOnly ? desk.on((ev) => {
    if (ev.id !== project.id) return;
    drawTopStatus(ev.type === 'saved' ? `폴더에 저장됨 · ${ev.file}` : ev.type === 'error' ? '⚠ 저장 실패' : '저장 중…');
  }) : null;
  if (DESKTOP && !readOnly) drawTopStatus('프로젝트 폴더에 자동 저장');
  // Finder로 폴더에 넣은 파일처럼 미리보기가 없으면, 처음 그려진 화면으로 만들어 둔다(수정 시각은 그대로)
  const thumbTimer = DESKTOP && !readOnly && !desk.index().find((x) => x.id === project.id)?.thumb
    ? setTimeout(() => { if (!disposed && !desk.index().find((x) => x.id === project.id)?.thumb) desk.queue(project, engine.snapshot(360)); }, 4000) : null;
  return () => {
    show.halt();
    offDesk?.(); offQuit?.(); offMenu?.(); clearTimeout(thumbTimer); offSources(); chipsRO?.disconnect();
    for (const s of [...INPUTS]) closeSource(s.id);   // 에디터를 나가면 카메라·캡처·NDI를 모두 끈다
    disposed = true;
    clearTimeout(saveTimer);
    if (!readOnly) { try { saveProject(project, engine.snapshot(360)); } catch { /* noop */ } }
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', onFsChange);
    document.removeEventListener('webkitfullscreenchange', onFsChange);
    if (ui.present) setPresent(false);
    engine.dispose();
    root.remove();
  };
}

const rng = ([a, b]) => (a === -b ? `±${b}` : `${a > 0 ? '+' : ''}${a} ~ +${b}`);
const MODE_TITLES = {
  layout: '프로젝터별 투사 영역을 색으로 표시',
  pattern: '테스트 패턴을 실제 지오메트리에 투사',
  absolute: '절대 조도(lx) 히트맵',
  norm: '씬 최대값 대비 상대 조도',
  deviation: '목표 조도 대비 편차',
  density: '표면에서 픽셀 한 칸의 크기(mm) — 작을수록 선명',
};
const TURBO = ['#30123b', '#4662d7', '#36aaf9', '#1ae4b6', '#72fe5e', '#c7ef34', '#faba39', '#f66b19', '#cb2a04', '#7a0403'];
