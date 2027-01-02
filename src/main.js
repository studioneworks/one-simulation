import './style.css';
import { renderHome } from './ui/home.js';
import { openVenuePicker } from './ui/venues.js';
import { openEditor } from './ui/editor.js';
import { loadProject, decodeShare, openFromLibrary, importBundle, saveProject, blankProject } from './store.js';
import { DESKTOP, desk } from './desktop.js';
import { h, toast, EMBED } from './ui/dom.js';
import { markPlatform, registerServiceWorker, WIN } from './platform.js';

const app = document.getElementById('app');
markPlatform();
if (!DESKTOP && !EMBED) registerServiceWorker();
let cleanup = null;

let current = null;
export function go(hash) {
  current = hash;
  try { if (location.hash !== hash) location.hash = hash; } catch { /* 해시를 쓸 수 없는 프레임 */ }
  route();
}

/** 공유 코드(또는 #v= 가 포함된 링크)를 읽기 전용 뷰로 열기 */
export async function openShared(text) {
  const code = (text.match(/#v=([\w-]+)/) || [null, text.trim()])[1];
  try {
    const project = await decodeShare(code);
    cleanup?.();
    cleanup = await openEditor(app, project, { readOnly: true });
    return true;
  } catch {
    toast('공유 링크/코드를 읽을 수 없습니다.');
    return false;
  }
}

async function route() {
  cleanup?.(); cleanup = null;
  app.textContent = '';
  const hash = current ?? (location.hash || '#/');
  current = hash;
  if (hash.startsWith('#v=')) {
    if (await openShared(hash)) return;
    app.append(h('div.fatal', h('p', '공유 링크가 손상되었거나 만료되었습니다.'), h('button.btn', { onclick: () => go('#/') }, '프로젝트 목록으로')));
    return;
  }
  const m = hash.match(/^#\/p\/(\w+)/);
  if (m) {
    const project = DESKTOP ? await openFromLibrary(m[1]) : loadProject(m[1]);
    if (project) { cleanup = await openEditor(app, project, {}); return; }
    toast('프로젝트를 찾을 수 없습니다.');
  }
  if (DESKTOP) await desk.refresh();
  cleanup = renderHome(app);
}

window.addEventListener('hashchange', () => { if (location.hash !== current) { current = location.hash || '#/'; route(); } });

/** 맥 앱: Finder에서 더블클릭한 .onesim 열기. 라이브러리 안의 파일이면 그대로, 밖의 파일이면 라이브러리로 가져온다 */
async function openFiles(paths) {
  for (const path of paths.slice(0, 5)) {
    try {
      const { text, in_library: inLib } = await desk.readExternal(path);
      await desk.flushAll();
      if (inLib) {
        await desk.refresh();
        const id = JSON.parse(text)?.project?.id;
        if (desk.index().some((e) => e.id === id)) { go(`#/p/${id}`); continue; }
      }
      const project = await importBundle(text);
      saveProject(project);
      await desk.flush(project.id);
      toast('프로젝트 폴더로 가져왔습니다.');
      go(`#/p/${project.id}`);
    } catch { toast('루미음 Simulation 프로젝트 파일이 아니거나 읽을 수 없습니다.'); }
  }
}

/** 아이패드 앱: 파일 앱·AirDrop에서 연 .onesim 을 네이티브가 넘겨준다 */
window.__onesimOpenText = async (text) => {
  try {
    const project = await importBundle(text);
    saveProject(project);
    go(`#/p/${project.id}`);
    return true;
  } catch { return false; }
};

/**
 * 윈도우 앱: 맥의 메뉴 막대에 있는 단축키를 직접 받고, 웹뷰(Edge)가 가진 브라우저 기능은 막는다.
 * R은 크기 조절 키라 Ctrl+R을 잘못 누르기 쉬운데, 그대로 두면 화면이 새로 고쳐져 실행 취소 기록과 입력 영상이 사라진다.
 */
function windowsKeys() {
  const BROWSER = new Set(['KeyR', 'KeyF', 'KeyG', 'KeyP', 'KeyJ', 'KeyU', 'KeyH']);
  addEventListener('keydown', (e) => {
    if (/^(F3|F5|F7)$/.test(e.code)) { e.preventDefault(); return; }
    if (!e.ctrlKey || e.altKey || e.metaKey) return;
    const id = e.code === 'KeyN' ? (e.shiftKey ? 'venues' : 'new') : e.code === 'KeyO' && !e.shiftKey ? 'open' : e.code === 'Slash' ? 'keys' : null;
    if (id) { e.preventDefault(); if (!e.repeat && !document.querySelector('.modal')) desk.menu(id); return; }
    if (BROWSER.has(e.code)) e.preventDefault();
  }, true);
  // 브라우저 우클릭 메뉴(새로 고침, 뒤로)는 글자를 다루는 곳에서만
  addEventListener('contextmenu', (e) => { if (!e.target.closest?.('input, textarea, [contenteditable]') && !String(getSelection())) e.preventDefault(); });
}

if (DESKTOP) {
  document.documentElement.classList.add('desktop');
  if (WIN) windowsKeys();
  desk.onMenu((id) => {
    if (id === 'new') { const p = blankProject(); saveProject(p); go(`#/p/${p.id}`); }
    else if (id === 'venues') openVenuePicker();
    else if (id === 'update') import('./ui/update.js').then((m) => m.checkForUpdate({ manual: true }));
  });
  desk.on((ev) => { if (ev.type === 'error') toast('프로젝트 폴더에 저장하지 못했습니다. 폴더 권한과 디스크 공간을 확인해 주세요.'); });
  desk.init({ onOpenFiles: openFiles }).catch(() => {}).finally(() => { if (!current) route(); });
  setTimeout(() => import('./ui/update.js').then((m) => m.checkForUpdate()), 4000);   // 실행 직후 한 번, 새 버전이 있을 때만 알림
} else route();
