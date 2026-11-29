import { h, icon, I, toast, armed, fill, EMBED } from './dom.js';
import { listProjects, saveProject, deleteProject, loadProject, blankProject, sampleProject, uid, importBundle } from '../store.js';
import { MODELS } from '../data/projectors.js';
import { go, openShared } from '../main.js';

export function renderHome(app) {
  const root = h('div.home');
  const draw = () => {
    const projects = listProjects();
    const create = (p) => { saveProject(p); go(`#/p/${p.id}`); };
    const fileInput = h('input', { type: 'file', accept: '.onesim,.json', hidden: true, onchange: async (e) => {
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
        h('div.home-meta', `Epson · Panasonic ${MODELS.length}개 모델 내장`)),
      h('main.home-main',
        h('section.hero',
          h('h1', '설치 전에, 빛을 먼저 놓아 보세요.'),
          h('p', '3D 씬에 프로젝터를 배치하고 실제 지오메트리 위의 커버리지와 조도(lux)를 확인한 뒤, 읽기 전용 링크로 공유합니다.'),
          h('div.hero-actions',
            h('button.btn.primary', { onclick: () => create(blankProject()) }, icon(I.plus), '새 프로젝트'),
            h('button.btn', { onclick: () => create(sampleProject()) }, icon(I.box), '샘플 씬 열기'),
            !EMBED && h('button.btn.ghost', { onclick: () => fileInput.click() }, icon(I.upload), '프로젝트 파일 열기'), fileInput)),
        h('section',
          h('h2', '저장된 프로젝트', h('small', `${projects.length}개 · 이 브라우저(이 주소)에만 저장됩니다. 보관·이동은 편집 화면의 “파일 저장”을 쓰세요.`)),
          projects.length
            ? h('div.cards', projects.map((p) =>
                h('article.card', { onclick: () => go(`#/p/${p.id}`) },
                  h('div.thumb', p.thumb ? h('img', { src: p.thumb, alt: '' }) : h('span', '미리보기 없음')),
                  h('div.card-body',
                    h('b', p.name),
                    h('small', `프로젝터 ${p.projectors ?? 0}대 · ${new Date(p.updated).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}`)),
                  h('div.card-actions',
                    h('button.iconbtn', { title: '복제', onclick: (e) => { e.stopPropagation(); const c = loadProject(p.id); if (!c) return; c.id = uid(); c.name += ' 사본'; c.objects = c.objects.filter((o) => o.type !== 'model'); saveProject(c, p.thumb); draw(); } }, icon(I.copy)),
                    h('button.iconbtn.danger', { title: '삭제', onclick: armed(() => { deleteProject(p.id); draw(); }) }, icon(I.trash))))))
            : h('div.empty', '아직 저장된 프로젝트가 없습니다. 새 프로젝트를 만들거나 샘플 씬으로 시작해 보세요.')),
        h('section.open-share',
          h('h2', '공유받은 씬 열기'),
          h('div.row', shareInput, h('button.btn', { onclick: () => shareInput.value.trim() && openShared(shareInput.value) }, '읽기 전용으로 열기')))));
  };
  draw();
  app.append(root);
  return () => root.remove();
}

export const LOGO = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M3 12L21 4v16z" fill="currentColor" opacity=".28"/><path d="M3 12L21 4M3 12l18 8M21 4v16" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="3.5" cy="12" r="2.2" fill="currentColor"/></svg>';
