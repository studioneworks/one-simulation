// 극장 고르기: 앱에 들어 있는 극장 모형을 목록에서 골라 새 프로젝트로 연다.
// 미리보기 그림은 scripts/make-venue-thumbs.mjs가 앱 화면을 찍어 만든다.
import { h, icon, I } from './dom.js';
import { saveProject, venueProject, seoul101Project, seoul202Project, yeonheeProject, bogwangProject, arkoSmallProject, daehakroSmallProject, arkoMainProject, daehakroMainProject } from '../store.js';
import { go } from '../main.js';

const THUMBS = import.meta.glob('../assets/venues/*.jpg', { eager: true, query: '?url', import: 'default' });
const thumb = (id) => THUMBS[`../assets/venues/${id}.jpg`];

// warn: 치수를 믿고 쓰면 안 되는 부분. 고르기 전에 보이게 카드에 적는다
export const VENUE_LIST = [
  { id: 'seoul-theater-101', name: '서울씨어터 101', info: '블랙박스 · 접이식 객석 150석', make: seoul101Project },
  { id: 'seoul-theater-202', name: '서울씨어터 202', info: '프로시니엄 · 객석 202석', make: seoul202Project },
  { id: 'daehakro-small', name: '대학로예술극장 소극장', info: '객석 단 6줄 · 그리드 높이 5.4m', make: daehakroSmallProject },
  { id: 'arko-small', name: '아르코예술극장 소극장', info: '높이 4.9m', warn: '객석은 영역만 표시(단 높이 자료 없음)', make: arkoSmallProject },
  { id: 'yeonhee-art-theater', name: '연희예술극장', info: '평무대 · 고정 객석 없음 · 층고 4.9m', make: yeonheeProject },
  { id: 'bogwang-theater', name: '보광극장', info: '소극장 · 벤치 객석 30석', warn: '치수가 부정확할 수 있어 참고용', make: bogwangProject },
  { id: 'arko-main', name: '아르코예술극장 대극장', info: '프로시니엄 14.65 × 7.8m', warn: '무대만 있음. 객석 쪽 거리는 재지 마세요', make: arkoMainProject },
  { id: 'daehakro-main', name: '대학로예술극장 대극장', info: '프로시니엄 12.6 × 7.6m', warn: '무대만 있음. 객석 쪽 거리는 재지 마세요', make: daehakroMainProject },
  { id: 'arabian-2026', name: '아라비안 나이트 리딩 공연 극장', info: '객석 646석 · 공연 악기와 출연자 배치 포함', make: () => venueProject('arabian-2026') },
];

export function openVenuePicker() {
  if (document.querySelector('.modal, .report')) return;
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const close = () => { removeEventListener('keydown', onKey, true); dlg.remove(); };
  const pick = (v) => { close(); const p = v.make(); saveProject(p); go(`#/p/${p.id}`); };
  const dlg = h('div.modal', { onclick: (e) => e.target === dlg && close() },
    h('div.dialog.venues', { role: 'dialog', 'aria-label': '극장 고르기' },
      h('div.dlg-head', h('b', '극장 고르기'), h('button.iconbtn', { title: '닫기', onclick: close }, icon(I.close))),
      h('p.small', '고르면 새 프로젝트로 열립니다. 스크린과 프로젝터는 예시로 놓여 있으니 옮겨서 쓰세요. 도면 출처와 가정한 값은 리포트 메모에 있습니다.'),
      h('div.cards', VENUE_LIST.map((v) =>
        h('button.card.venue', { type: 'button', 'data-venue': v.id, onclick: () => pick(v) },
          h('div.thumb', thumb(v.id) && h('img', { src: thumb(v.id), alt: '' })),
          h('div.card-body', h('b', v.name), h('small', v.info), v.warn && h('small.venue-warn', v.warn)))))));
  dlg._close = close;
  addEventListener('keydown', onKey, true);
  document.body.append(dlg);
  dlg.querySelector('.card').focus({ preventScroll: true });
}
