// 데스크톱(맥 앱) 전용 저장 계층.
// 프로젝트는 사용자가 고른 폴더에 `.onesim` 파일로 저장한다. 웹에서는 DESKTOP이 false라 아무 일도 하지 않는다.
const T = typeof window !== 'undefined' ? window.__TAURI__ : null;
export const DESKTOP = !!T?.core?.invoke;
const invoke = (cmd, args) => T.core.invoke(cmd, args);

let index = [];              // [{ id, name, updated, projectors, thumb, file }]
let library = '';
const timers = new Map();    // id → 지연 저장 타이머
const queued = new Map();    // id → { project, thumb }
let writing = Promise.resolve();
const listeners = new Set();
const beforeQuit = new Set();   // 종료 직전에 부를 함수(편집 화면이 아직 기록 전인 변경을 넘긴다)
const emit = (ev) => listeners.forEach((fn) => fn(ev));

export const desk = {
  index: () => index,
  library: () => library,
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  onBeforeQuit(fn) { beforeQuit.add(fn); return () => beforeQuit.delete(fn); },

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
    window.addEventListener('beforeunload', () => { this.flushAll(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.flushAll(); });
  },

  async refresh() {
    await this.flushAll();
    try { index = await invoke('list_projects'); } catch { index = []; }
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
        const { exportBundle } = await import('./store.js');
        const thumb = job.thumb || index.find((x) => x.id === id)?.thumb || null;
        const { blob } = await exportBundle(job.project, { thumb });
        const file = await invoke('write_project', { id, name: job.project.name, contents: await blob.text() });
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
  syphonSources: () => invoke('syphon_sources'),
  syphonConnect: (id) => invoke('syphon_connect', { id }),
};
