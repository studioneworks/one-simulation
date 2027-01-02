// 맥·윈도우 앱 업데이트: GitHub Release에서 새 버전을 확인하고, 내려받아 설치한 뒤 다시 시작한다.
import { h, toast } from './dom.js';
import { desk } from '../desktop.js';
import { WIN } from '../platform.js';

const SKIP_KEY = 'onesim.update.skip';
const RELEASES = 'github.com/studioneworks/one-simulation/releases';
let open = false;

/** manual=false(실행 시 자동 확인)면 새 버전이 있을 때만 조용히 알린다 */
export async function checkForUpdate({ manual = false } = {}) {
  if (open) return;
  let info;
  try { info = await desk.updateCheck(); } catch (err) {
    // 맥용이 먼저 올라가고 윈도우용이 아직 안 올라온 사이에는 이 컴퓨터용 파일이 없다는 오류가 온다
    if (manual && /platform/i.test(String(err))) toast('이 컴퓨터용 새 버전이 아직 올라오지 않았습니다. 잠시 뒤 다시 확인해 주세요.');
    else if (manual) toast('업데이트를 확인하지 못했습니다. 인터넷 연결을 확인해 주세요.');
    return;
  }
  if (!info.version) { if (manual) toast(`최신 버전입니다 (${info.current}).`); return; }
  let skipped = null;
  try { skipped = localStorage.getItem(SKIP_KEY); } catch { /* 저장소 사용 불가 */ }
  if (!manual && skipped === info.version) return;
  show(info);
}

function show(info) {
  open = true;
  let busy = false;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { if (busy) return; open = false; removeEventListener('keydown', onKey, true); dlg.remove(); };
  const status = h('p.muted.small', '설치하면 열려 있는 프로젝트를 저장한 뒤 앱이 다시 시작됩니다.');
  const bar = h('div.upbar', h('i'));
  const install = h('button.btn.primary', { onclick: async () => {
    if (busy) return;
    busy = true; install.disabled = later.disabled = skip.disabled = true;
    bar.classList.add('on'); status.textContent = '내려받는 중…';
    try {
      await desk.updateInstall((done, total) => {
        if (total) { bar.firstChild.style.width = `${Math.min(100, (done / total) * 100).toFixed(1)}%`; status.textContent = `내려받는 중… ${(done / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`; }
        else status.textContent = `내려받는 중… ${(done / 1048576).toFixed(1)} MB`;
      });
      status.textContent = '설치했습니다. 다시 시작하는 중…';
    } catch (e) {
      busy = false; install.disabled = later.disabled = skip.disabled = false;
      bar.classList.remove('on');
      status.textContent = `설치하지 못했습니다. ${WIN ? '인터넷 연결을 확인하거나' : '앱이 “응용 프로그램” 폴더에 있는지 확인하거나'} ${RELEASES} 에서 직접 내려받아 주세요. (${String(e).slice(0, 160)})`;
    }
  } }, '지금 설치하고 다시 시작');
  const later = h('button.btn', { onclick: close }, '나중에');
  const skip = h('button.btn.ghost', { onclick: () => { try { localStorage.setItem(SKIP_KEY, info.version); } catch { /* 무시 */ } close(); } }, '이 버전 건너뛰기');
  const dlg = h('div.modal', { onclick: (e) => e.target === dlg && close() },
    h('div.dialog',
      h('h3', `새 버전 ${info.version}`),
      h('p.muted.small', `현재 버전 ${info.current}`),
      h('pre.upnotes', (info.notes || '변경 내용이 기록되지 않았습니다.').trim()),
      bar, status,
      h('div.btnrow', skip, later, install)));
  dlg._close = close;
  addEventListener('keydown', onKey, true);
  document.body.append(dlg);
}
