import { h, icon, I, toast, armed, fill, EMBED, IOS_APP } from './dom.js';
import { accept, IOS, STANDALONE } from '../platform.js';
import { listProjects, saveProject, deleteProject, loadProject, blankProject, sampleProject, uid, importBundle, duplicateFromLibrary } from '../store.js';
import { DESKTOP, desk } from '../desktop.js';
import { checkForUpdate } from './update.js';
import { openVenuePicker } from './venues.js';
import { MODELS, BRANDS } from '../data/projectors.js';
import { go, openShared } from '../main.js';

export function renderHome(app) {
  const root = h('div.home');
  const draw = () => {
    const projects = listProjects();
    const create = (p) => { saveProject(p); go(`#/p/${p.id}`); };
    const fileInput = h('input', { type: 'file', accept: accept('.onesim,.json'), hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        if (f.size > 600 * 1024 * 1024) throw new Error('too large');
        create(await importBundle(await f.text()));
      } catch { toast('One Simulation 프로젝트 파일이 아니거나 읽을 수 없습니다.'); }
      e.target.value = '';
    } });
    const shareInput = h('input.text', { placeholder: '공유 링크 또는 코드 붙여넣기' });
    fill(root, 
      h('header.home-head',
        h('div.brand', h('span.logo', { html: LOGO }), h('b', 'One Simulation'), h('span.tag', '프로젝션 맵핑 플래너')),
        h('div.home-meta', `${BRANDS.length}개 브랜드 · ${MODELS.length}개 모델 내장`, DESKTOP && h('button.btn.sm', { onclick: () => checkForUpdate({ manual: true }) }, '업데이트 확인'))),
      h('main.home-main',
        h('section.hero',
          h('h1', '설치 전에, 빛을 먼저 놓아 보세요.'),
          h('p', '3D 씬에 프로젝터를 배치하고 실제 지오메트리 위의 커버리지와 조도(lux)를 확인한 뒤, 읽기 전용 링크로 공유합니다.'),
          h('div.hero-actions',
            h('button.btn.primary', { onclick: () => create(blankProject()) }, icon(I.plus), '새 프로젝트'),
            h('button.btn', { onclick: openVenuePicker }, icon(I.stage), '극장에서 시작'),
            h('button.btn', { onclick: () => create(sampleProject()) }, icon(I.box), '샘플 씬 열기'),
            !EMBED && h('button.btn.ghost', { onclick: () => fileInput.click() }, icon(I.upload), '프로젝트 파일 열기'), fileInput),
          installHint(draw)),
        h('section',
          DESKTOP
            ? h('h2', '프로젝트', h('small', `${projects.length}개 · ${desk.library()}`),
                h('span.libbtns',
                  h('button.btn.sm', { onclick: () => desk.reveal() }, 'Finder에서 보기'),
                  h('button.btn.sm', { onclick: async () => { if (await desk.chooseLibrary()) { toast('프로젝트 폴더를 바꿨습니다.'); draw(); } } }, '폴더 변경')))
            : null,
          DESKTOP && desk.skipped().length > 0 && h('div.libwarn',
            h('b', `프로젝트 폴더에서 열지 못한 파일 ${desk.skipped().length}개`),
            h('ul', desk.skipped().slice(0, 8).map(([f, why]) => h('li', h('code', f), ` · ${why}`))),
            desk.skipped().length > 8 && h('div', `외 ${desk.skipped().length - 8}개`),
            h('div.libwarn-hint', '사본은 지우거나 다른 곳으로 옮기세요. 다른 파일은 "Finder에서 보기"로 확인해 주세요.')),
          DESKTOP ? null
            : h('h2', '저장된 프로젝트', h('small', `${projects.length}개 · ${IOS_APP ? '이 앱 안' : '이 브라우저(이 주소)'}에만 저장됩니다. 보관·이동은 편집 화면의 “파일 저장”을 쓰세요.`)),
          projects.length
            ? h('div.cards', projects.map((p) =>
                h('article.card', { onclick: () => go(`#/p/${p.id}`) },
                  h('div.thumb', p.thumb ? h('img', { src: p.thumb, alt: '' }) : h('span', '미리보기 없음')),
                  h('div.card-body',
                    h('b', p.name),
                    h('small', `프로젝터 ${p.projectors ?? 0}대 · ${new Date(p.updated).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}`)),
                  h('div.card-actions',
                    DESKTOP && h('button.iconbtn', { title: '백업에서 복원', onclick: (e) => { e.stopPropagation(); openBackups(p, draw); } }, icon(I.undo)),
                    h('button.iconbtn', { title: '복제', onclick: (e) => { e.stopPropagation(); if (DESKTOP) { duplicateFromLibrary(p.id).then(draw, () => toast('복제하지 못했습니다.')); return; } const c = loadProject(p.id); if (!c) return; c.id = uid(); c.name += ' 사본'; c.objects = c.objects.filter((o) => !o.modelKey); saveProject(c, p.thumb); draw(); } }, icon(I.copy)),
                    h('button.iconbtn.danger', { title: '삭제', onclick: armed(() => { deleteProject(p.id); draw(); }) }, icon(I.trash))))))
            : h('div.empty', '아직 저장된 프로젝트가 없습니다. 새 프로젝트를 만들거나 극장을 골라 시작해 보세요.')),
        h('section.open-share',
          h('h2', '공유받은 씬 열기'),
          h('div.row', shareInput, h('button.btn', { onclick: () => shareInput.value.trim() && openShared(shareInput.value) }, '읽기 전용으로 열기')))));
  };
  draw();
  app.append(root);
  return () => root.remove();
}

/** iPad·iPhone 브라우저에서 열었을 때: 홈 화면에 추가하는 방법 안내(한 번 닫으면 다시 안 보임) */
function installHint(redraw) {
  if (!IOS || STANDALONE || EMBED || DESKTOP) return null;
  try { if (localStorage.getItem('onesim.installHint') === 'off') return null; } catch { /* 표시 */ }
  const off = () => { try { localStorage.setItem('onesim.installHint', 'off'); } catch { /* noop */ } redraw(); };
  return h('div.install-hint',
    h('div',
      h('b', '앱처럼 쓰기 — 홈 화면에 추가'),
      h('p', 'Safari: 주소창 옆 공유 버튼 → “홈 화면에 추가”. Chrome: 주소창의 공유 버튼 → “홈 화면에 추가”. 홈 화면 아이콘으로 열면 주소창 없이 전체 화면으로 실행되고, 한 번 열어 두면 인터넷 없이도 열립니다.'),
      h('p.small', '홈 화면 앱은 브라우저와 저장 공간이 따로입니다. 여기서 만든 프로젝트는 “파일 저장”으로 파일 앱에 저장한 뒤 앱에서 “프로젝트 파일 열기”로 옮기세요.')),
    h('button.iconbtn', { title: '닫기', onclick: off }, icon(I.close)));
}

/** 맥 앱: 자동 백업 목록에서 골라 되돌리기 */
async function openBackups(p, done) {
  let list = [];
  try { list = await desk.backups(p.id); } catch { /* 빈 목록 */ }
  const dlg = h('div.modal', { onclick: (e) => e.target === dlg && dlg.remove() },
    h('div.dialog',
      h('h3', `백업 · ${p.name}`),
      h('p.muted.small', '저장할 때 10분 간격으로 이전 상태를 자동 보관합니다(최근 20개). 되돌리기 직전 상태도 백업으로 남습니다.'),
      list.length
        ? h('div.backups', list.map((b) => h('button.btn', { onclick: (async () => {
            try { await desk.restore(p.id, b.secs); toast('백업으로 되돌렸습니다.'); } catch { toast('되돌리지 못했습니다.'); }
            dlg.remove(); done();
          }) }, `${new Date(b.secs * 1000).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })} · ${(b.bytes / 1024 / 1024).toFixed(1)} MB`)))
        : h('p.muted', '아직 백업이 없습니다.'),
      h('div.btnrow', h('button.btn', { onclick: () => dlg.remove() }, '닫기'))));
  document.body.append(dlg);
}

export const LOGO = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M7 12l10-6v12z" fill="currentColor" opacity=".35"/><rect x="17" y="4.5" width="2.4" height="15" rx="1.2" fill="currentColor"/><circle cx="6.5" cy="12" r="3.2" stroke="currentColor" stroke-width="1.6"/><circle cx="6.5" cy="12" r="1.1" fill="currentColor"/></svg>';
