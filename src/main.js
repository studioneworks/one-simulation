import './style.css';
import { renderHome } from './ui/home.js';
import { openEditor } from './ui/editor.js';
import { loadProject, decodeShare } from './store.js';
import { h, toast } from './ui/dom.js';

const app = document.getElementById('app');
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
    if (!project?.projectors || !project?.objects) throw new Error('bad');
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
    const project = loadProject(m[1]);
    if (project) { cleanup = await openEditor(app, project, {}); return; }
    toast('프로젝트를 찾을 수 없습니다.');
  }
  cleanup = renderHome(app);
}

window.addEventListener('hashchange', () => { if (location.hash !== current) { current = location.hash || '#/'; route(); } });
route();
