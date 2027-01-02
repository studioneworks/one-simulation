// 데스크톱(맥·윈도우 앱) 전용 저장 계층.
// 프로젝트는 사용자가 고른 폴더에 `.onesim` 파일로 저장한다. 웹에서는 DESKTOP이 false라 아무 일도 하지 않는다.
const T = typeof window !== 'undefined' ? window.__TAURI__ : null;
export const DESKTOP = !!T?.core?.invoke;
const invoke = (cmd, args) => T.core.invoke(cmd, args);

let index = [];              // [{ id, name, updated, projectors, thumb, file }]
let skipped = [];            // 라이브러리에서 읽지 못해 뺀 파일 [[파일 이름, 이유]]
let library = '';
const timers = new Map();    // id → 지연 저장 타이머
const queued = new Map();    // id → { project, thumb }
let writing = Promise.resolve();
const listeners = new Set();
const menuHandlers = new Set();   // 맥 메뉴 막대 항목(새 프로젝트·저장·실행 취소 등)
const recent = new Map();          // 동작 → 마지막 실행 시각: 단축키가 메뉴와 웹 양쪽에 들어와도 한 번만
/** 같은 동작이 0.4초 안에 두 번 오면(메뉴 단축키 + 키 입력) 두 번째는 건너뛴다 */
export function once(action) {
  const now = performance.now(), last = recent.get(action) || -1e9;
  recent.set(action, now);
  return now - last > 400;
}
const beforeQuit = new Set();   // 종료 직전에 부를 함수(편집 화면이 아직 기록 전인 변경을 넘긴다)
const emit = (ev) => listeners.forEach((fn) => fn(ev));

// 모델 조각은 앱(라이브러리의 .models 폴더)에 한 번만 넘기고, 저장 때는 프로젝트 부분만 보낸다.
// 앱이 조각을 이어 붙여 예전과 같은 .onesim을 쓴다. 어긋나면 예전처럼 파일 전체를 보낸다.
const pushed = new Set();   // 이번 실행에서 앱에 있다고 확인한 모델 키
async function ensureModels(keys) {
  const { modelFragment } = await import('./store.js');
  const todo = keys.filter((k) => !pushed.has(k));
  if (!todo.length) return keys;
  const have = await invoke('models_present', { keys: todo });
  const present = new Set(keys.filter((k) => pushed.has(k)));
  for (let i = 0; i < todo.length; i++) {
    const k = todo[i];
    if (!have[i]) {
      const fragment = await modelFragment(k);
      if (!fragment) continue;   // 작업 사본이 없는 모델은 예전처럼 빠진다
      await invoke('put_model', { key: k, fragment });
    }
    pushed.add(k); present.add(k);
  }
  return keys.filter((k) => present.has(k));
}
async function writeSplit(id, project, thumb) {
  const { bundleHead, fileKeys, exportBundle } = await import('./store.js');
  const keys = fileKeys(project);
  if (keys.length) {
    try {
      const have = await ensureModels(keys);
      return await invoke('write_project_split', { id, name: project.name, head: bundleHead(project, { thumb }), keys: have });
    } catch { for (const k of keys) pushed.delete(k); }   // 조각이 사라졌거나 예전 앱: 아래에서 통째로
  }
  const { blob } = await exportBundle(project, { thumb });
  return invoke('write_project', { id, name: project.name, contents: await blob.text() });
}

export const desk = {
  index: () => index,
  library: () => library,
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  onMenu(fn) { menuHandlers.add(fn); return () => menuHandlers.delete(fn); },
  onBeforeQuit(fn) { beforeQuit.add(fn); return () => beforeQuit.delete(fn); },

  /** 메뉴 막대가 없는 윈도우: 단축키로 맥 메뉴와 같은 동작을 부른다 */
  menu(id) {
    if (id === 'open') { invoke('open_dialog').catch(() => {}); return; }
    for (const fn of menuHandlers) { try { fn(id); } catch { /* 다음 처리기 */ } }
  },

  async init({ onOpenFiles }) {
    invoke('ndi_reset').catch(() => {});   // 새로 고침 전에 열려 있던 NDI 수신기 정리
    library = await invoke('get_library');
    await this.refresh();
    const drain = async () => { const paths = await invoke('take_pending'); if (paths.length) onOpenFiles(paths); };
    await T.event.listen('open-file', drain);
    await drain();
    // ⌘Q·창 닫기: 앱이 먼저 알려 주면 남은 변경을 디스크에 쓴 뒤 끈다(앱은 몇 초 뒤엔 그냥 끈다)
    await T.event.listen('app-quit-requested', async () => {
      try {
        for (const fn of beforeQuit) { try { fn(); } catch { /* 다음 것 계속 */ } }
        await this.flushAll();
        await writing;
      } finally { invoke('quit_ready').catch(() => {}); }
    });
    await T.event.listen('menu', (e) => {
      const id = e.payload;
      // 입력칸에 커서가 있으면 실행 취소·다시 실행은 그 입력칸의 글자에
      const el = document.activeElement;
      if ((id === 'undo' || id === 'redo') && el?.matches?.('input, textarea, [contenteditable]')) { document.execCommand(id); return; }
      for (const fn of menuHandlers) { try { fn(id); } catch { /* 다음 처리기 */ } }
    });
    window.addEventListener('beforeunload', () => { this.flushAll(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.flushAll(); });
  },

  /** 마지막 목록 읽기에서 빠진 파일 [[파일 이름, 이유]] */
  skipped() { return skipped; },

  async refresh() {
    await this.flushAll();
    try { index = await invoke('list_projects'); } catch { index = []; }
    try { skipped = await invoke('skipped_projects'); } catch { skipped = []; }
    return index;
  },

  /** 변경이 멈춘 뒤 1.2초에 디스크에 쓴다 */
  queue(project, thumb) {
    queued.set(project.id, { project, thumb });
    const e = index.find((x) => x.id === project.id);
    const meta = { id: project.id, name: project.name, updated: project.updated, projectors: project.projectors.length, thumb: thumb || e?.thumb || null, file: e?.file || '' };
    index = [meta, ...index.filter((x) => x.id !== project.id)];
    clearTimeout(timers.get(project.id));
    timers.set(project.id, setTimeout(() => this.flush(project.id), 1200));
    emit({ type: 'pending', id: project.id });
  },

  /** 대기 중인 저장을 지금 실행. 성공하면 true */
  flush(id) {
    clearTimeout(timers.get(id)); timers.delete(id);
    const job = queued.get(id);
    if (!job) return writing.then(() => true);
    queued.delete(id);
    const run = async () => {
      try {
        const thumb = job.thumb || index.find((x) => x.id === id)?.thumb || null;
        const file = await writeSplit(id, job.project, thumb);
        const e = index.find((x) => x.id === id);
        if (e) e.file = file;
        emit({ type: 'saved', id, file });
        return true;
      } catch (err) {
        emit({ type: 'error', id, error: String(err) });
        return false;
      }
    };
    const p = writing.then(run, run);
    writing = p.catch(() => {});
    return p;
  },
  flushAll() { return Promise.all([...queued.keys()].map((id) => this.flush(id))); },

  async read(id) { await this.flush(id); return invoke('read_project', { id }); },

  async remove(id) {
    clearTimeout(timers.get(id)); timers.delete(id); queued.delete(id);
    index = index.filter((x) => x.id !== id);
    await writing;
    await invoke('delete_project', { id });
  },

  async chooseLibrary() {
    await this.flushAll();
    const picked = await invoke('choose_library');
    if (!picked) return false;
    library = picked;
    await this.refresh();
    return true;
  },
  reveal: () => invoke('reveal_library'),
  backups: (id) => invoke('list_backups', { id }),
  async restore(id, secs) { await this.flush(id); await invoke('restore_backup', { id, secs }); await this.refresh(); },
  readExternal: (path) => invoke('read_external', { path }),
  exportFile: (name, contents, ext = 'onesim') => invoke('export_file', { name, contents, ext }),
  print: () => invoke('print_page'),
  updateCheck: () => invoke('update_check'),
  /** 저장을 마친 뒤 내려받아 설치하고 앱을 다시 시작한다. onProgress(받은 바이트, 전체 또는 null) */
  async updateInstall(onProgress) {
    await this.flushAll();
    await writing;
    const off = await T.event.listen('update-progress', (e) => onProgress?.(e.payload[0], e.payload[1]));
    try { await invoke('update_install'); } finally { off(); }
  },
  ndiSources: () => invoke('ndi_sources'),
  ndiConnect: (name) => invoke('ndi_connect', { name }),
  ndiFrame: (id, since) => invoke('ndi_frame', { id, since }),
  ndiQuality: (maxW, maxH) => invoke('ndi_quality', { maxW, maxH }),
  ndiDisconnect: (id) => invoke('ndi_disconnect', { id }),
  // 윈도우 앱에만 있는 명령(src-tauri/src/ndi_shared.rs)
  ndiSharedOpen: (id, bytes, token) => invoke('ndi_shared_open', { id, bytes, token }),
  ndiSharedFrame: (id, since) => invoke('ndi_shared_frame', { id, since }),
  ndiSharedClose: (id = null) => invoke('ndi_shared_close', { id }),
  syphonSources: () => invoke('syphon_sources'),
  syphonConnect: (id) => invoke('syphon_connect', { id }),
};
