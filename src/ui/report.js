import { h, icon, I, fmt, fmtInt, EMBED, download, toast } from './dom.js';
import { equipment, equipmentCsv, compareTable } from './tools.js';
import { DESKTOP, desk } from '../desktop.js';
import { optics, fmtLux } from '../scene/engine.js';
import { SOURCES } from '../data/projectors.js';
import { LOGO } from './home.js';

/** 인쇄(PDF 저장)용 테크 라이더 리포트 */
export function openReport({ project, engine, stats, scale, readOnly, onChange, variants }) {
  const shot = engine.snapshot(1400);
  // 저장한 시점마다 한 장씩(최대 6장) 찍고 원래 시점으로 돌아온다
  const here = engine.getView();
  const viewShots = (project.views || []).slice(0, 6).map((v) => { engine.setView(v); return { name: v.name, src: engine.snapshot(900) }; });
  engine.setView(here);
  const rep = () => project.report || {};
  const setRep = (k, v) => {
    const r = { ...rep() };
    if (v) r[k] = v; else delete r[k];
    if (Object.keys(r).length) project.report = r; else delete project.report;
    onChange?.(); drawCover();
  };
  const cover = h('div.rp-cover');
  function drawCover() {
    const r = rep();
    const meta = [r.show && ['공연', r.show], r.venue && ['장소', r.venue], r.date && ['일정', r.date], r.company && ['작성', r.company]].filter(Boolean);
    cover.replaceChildren(...[
      r.logo && h('img.rp-logo', { src: r.logo, alt: '' }),
      meta.length ? h('table.kv', meta.map(([k, v]) => h('tr', h('th', k), h('td', v)))) : null,
      r.notes && h('p.rp-notes', r.notes),
    ].filter(Boolean));
  }
  const pickLogo = (file) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {   // 가로 480px 이하 PNG로 줄여 프로젝트에 담는다
      const s = Math.min(1, 480 / img.width), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      const url = c.toDataURL('image/png');
      if (url.length >= 400_000) return toast('로고 이미지가 너무 큽니다. 더 단순한 이미지를 써 주세요.');
      setRep('logo', url);
    };
    img.onerror = () => toast('이미지를 읽지 못했습니다.');
    img.src = URL.createObjectURL(file);
  };
  const logoInput = h('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp', hidden: true, onchange: (e) => { pickLogo(e.target.files[0]); e.target.value = ''; } });
  const txt = (k, label, ph) => h('label', h('span', label), h('input.text', { value: rep()[k] || '', placeholder: ph, maxLength: 80, oninput: (e) => setRep(k, e.target.value.trim()) }));
  const form = h('div.rp-form', { hidden: true },
    txt('show', '공연·행사', '예: 2027 봄 정기공연'), txt('venue', '장소', '예: OO아트센터 대극장'), txt('date', '일정', '예: 2027. 3. 12 – 14'), txt('company', '작성', '회사·담당자'),
    h('label.wide', h('span', '메모'), h('textarea.text', { rows: 2, maxLength: 2000, placeholder: '전달 사항, 반입 조건 등', value: rep().notes || '', oninput: (e) => setRep('notes', e.target.value.trim()) })),
    h('div.btnrow', logoInput, h('button.btn.sm', { onclick: () => logoInput.click() }, '로고 넣기'), h('button.btn.sm', { onclick: () => setRep('logo', null) }, '로고 빼기')));
  drawCover();
  const date = new Date().toLocaleDateString('ko-KR', { dateStyle: 'long' });
  const rows = project.projectors.map((p) => ({ p, o: optics(p), info: stats?.points.get(p.id) }));
  const usedSources = [...new Set(rows.flatMap((r) => r.o.model.sources))].map((k) => SOURCES[k]);
  const modeLabel = { layout: '배치', pattern: '테스트 패턴', absolute: 'Absolute (lx)', norm: 'Norm', deviation: 'Deviation', density: '픽셀 밀도' }[project.settings.mode];
  const eq = equipment(project, engine, stats);
  const exportCsv = async () => {
    const csv = equipmentCsv(project, engine, stats);
    const name = `${project.name.replace(/[\\/:*?"<>|]/g, '_')} 장비 목록`;
    try {
      if (DESKTOP) { const path = await desk.exportFile(name, csv, 'csv'); if (path) toast(`내보냄: ${path}`); }
      else if (EMBED) { await navigator.clipboard.writeText(csv.slice(1)); toast('장비 목록을 복사했습니다. 스프레드시트에 붙여 넣으세요.'); }
      else { const r = await download(`${name}.csv`, csv, 'text/csv;charset=utf-8'); if (r !== 'cancelled') toast(r === 'native' ? '저장할 위치를 선택해 주세요.' : r === 'shared' ? '장비 목록 CSV를 보냈습니다.' : '장비 목록 CSV를 내려받았습니다.'); }
    } catch { toast('내보내지 못했습니다.'); }
  };
  const kv = (pairs) => h('table.kv', pairs.filter(Boolean).map(([k, v]) => h('tr', h('th', k), h('td', v))));

  const el = h('div.report',
    h('div.report-bar',
      h('b', '테크 라이더 리포트'),
      h('span', EMBED ? '이 미리보기 환경에서는 인쇄가 막혀 있습니다. 직접 호스팅한 버전에서 PDF로 저장할 수 있습니다.' : '인쇄 대화상자에서 “PDF로 저장”을 선택하면 PDF로 내보낼 수 있습니다.'),
      !EMBED && h('button.btn.primary', { onclick: () => (DESKTOP ? desk.print().catch(() => window.print()) : window.print()) }, icon(I.doc), '인쇄 / PDF 저장'),
      !readOnly && h('button.btn', { onclick: () => { form.hidden = !form.hidden; } }, '표지 정보'),
      h('button.btn', { onclick: exportCsv }, EMBED ? '장비 목록 복사' : '장비 목록 CSV'),
      h('button.btn', { onclick: () => el.remove() }, '닫기')),
    form,
    h('div.paper',
      h('header.rp-head', h('span.brand', h('span.logo', { html: LOGO }), h('b', 'One Simulation')), h('span', date)),
      h('h1', project.name),
      cover,
      h('img.rp-shot', { src: shot, alt: '씬 스냅샷' }),
      h('p.rp-cap', `표시 모드: ${modeLabel}` + (scale && ['absolute', 'norm'].includes(project.settings.mode) ? ` · 스케일 최대 ${fmtInt(scale.max)} lx` : '') + (scale && project.settings.mode === 'deviation' ? ` · 목표 ${fmtInt(scale.target)} lx ±${project.settings.devRange}%` : '')),
      viewShots.length ? [h('h2', '시점별 화면'), h('div.rp-views', viewShots.map((v) => h('figure', h('img', { src: v.src, alt: v.name }), h('figcaption', v.name))))] : null,
      h('h2', '프로젝트 개요'),
      kv([
        variants && ['배치안', `${variants.find((v) => v.active)?.name} (전체 ${variants.length}개 안)`],
        ['프로젝터 수', `${project.projectors.length}대`],
        ['총 광출력', `${fmtInt(rows.reduce((a, r) => a + r.o.flux, 0))} lm`],
        ['측정점 평균 조도', stats ? `${fmtInt(stats.avg)} lx (최소 ${fmtInt(stats.min)} / 최대 ${fmtInt(stats.max)})` : '–'],
        ['총 중량 (본체)', rows.every((r) => r.o.model.weightKg) ? `약 ${fmt(rows.reduce((a, r) => a + r.o.model.weightKg, 0), 1)} kg` : '일부 모델 데이터시트 확인'],
        ['주변광 가정', `${project.settings.ambient || 0} lx`],
        ['엣지 블렌딩', project.settings.blend ? '적용 (겹친 구간의 조도는 블렌딩 후 값)' : '미적용 (겹친 구간은 합산)'],
      ]),
      variants ? [h('h2', '배치안 비교'), compareTable(variants), h('p.rp-cap', '아래 프로젝터 목록과 상세는 지금 보는 안 기준입니다.')] : null,
      h('h2', '프로젝터 목록'),
      h('table.grid',
        h('tr', ['#', '이름', '모델', '렌즈', '투사비', '거리', '화면 크기', '평균 lx'].map((t) => h('th', t))),
        rows.map(({ p, o, info }, i) => h('tr',
          h('td', i + 1), h('td', p.name), h('td', `${o.model.brand} ${o.model.model}`), h('td', o.lens.name), h('td', `${fmt(p.tr)}:1`),
          h('td', info?.center ? `${fmt(info.center.distance, 1)} m` : '–'),
          h('td', info?.center ? `${fmt(info.center.width, 1)} × ${fmt(info.center.height, 1)} m` : '–'),
          h('td', info ? fmtInt(info.avg) : '–')))),
      h('h2', '장비 목록'),
      h('table.grid',
        h('tr', ['구분', '품목', '수량', '단위 무게', '합계 무게'].map((t) => h('th', t))),
        eq.items.map((g) => h('tr', h('td', g.kind), h('td', g.name), h('td', g.qty), h('td', g.kg ? `${g.kg} kg` : '–'), h('td', g.kg ? `${fmt(g.kg * g.qty, 1)} kg` : '–'))),
        h('tr', h('th', '합계'), h('th', ''), h('th', `${project.projectors.length}대`), h('th', ''), h('th', `${fmt(eq.totalKg, 1)} kg${eq.unknownKg ? ` + 미상 ${eq.unknownKg}대` : ''}`))),
      h('p.rp-cap', '무게는 프로젝터 본체 기준입니다. 렌즈, 마운트, 케이블 무게와 소비 전력은 제조사 데이터시트를 확인하세요.'),
      project.measures?.length ? [h('h2', '치수'), h('table.grid',
        h('tr', ['#', '거리', '수평 거리', '높이 차'].map((t) => h('th', t))),
        project.measures.map((m, i) => h('tr', h('td', i + 1),
          h('td', `${fmt(Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]))} m`),
          h('td', `${fmt(Math.hypot(m.b[0] - m.a[0], m.b[2] - m.a[2]))} m`), h('td', `${fmt(Math.abs(m.b[1] - m.a[1]))} m`))))] : null,
      rows.map(({ p, o, info }, i) => h('section.rp-proj',
        h('h2', h('i.dot', { style: { background: p.color } }), `${i + 1}. ${p.name}`),
        h('div.rp-cols',
          h('div', h('h3', '장비'), kv([
            ['브랜드 / 모델', `${o.model.brand} ${o.model.model}`],
            ['해상도', o.model.resLabel],
            ['방식', o.model.tech],
            ['광출력', `정격 ${fmtInt(o.model.lumens)} lm → 실제 약 ${fmtInt(o.flux)} lm`],
            ['광량 손실', [p.brightness < 100 && `밝기 ${p.brightness}%`, `줌 위치 ${fmt(o.loss.zoom * 100, 0)}%`, `화질 모드 ${fmt(o.loss.mode * 100, 0)}%`, `광원 ${fmtInt(p.hours || 0)}시간 ${fmt(o.loss.age * 100, 0)}%`].filter(Boolean).join(' × ')],
            ['무게', o.model.weightKg ? `약 ${o.model.weightKg} kg` : '데이터시트 확인'],
            o.model.dims && ['본체 크기 (W×H×D)', `${o.model.dims.map((x) => Math.round(x * 1000)).join(' × ')} mm`],
          ]), h('h3', '렌즈'), kv([
            ['렌즈', `${o.lens.name} (${o.lens.type})`],
            ['투사비', `${fmt(p.tr)}:1 (범위 ${o.lens.tr[0]}–${o.lens.tr[1]})`],
            ['렌즈 시프트', `V ${fmt(p.shiftV, 1)}% · H ${fmt(p.shiftH, 1)}%`],
            o.warp && ['퀵 코너', `패널 ${fmt(o.warp.area * 100, 0)}% 사용 · 약 ${Math.round(o.model.res[0] * o.warp.w)} × ${Math.round(o.model.res[1] * o.warp.h)} px · 유효 ${fmtInt(o.flux * o.warp.area)} lm`],
          ])),
          h('div', h('h3', '위치 · 방향'), kv([
            ['위치 X / Y / Z', `${p.pos.map((x) => fmt(x)).join(' / ')} m`],
            ['틸트 / 팬 / 롤', `${p.rot.map((x) => fmt(x, 1)).join(' / ')} °`],
            ['설치', p.mount?.type === 'ceiling' ? `천장 행잉 · 봉 ${fmt(p.mount.pole)} m` + (engine.rigs.get(p.id)?.ceilingY != null ? ` · 천장 고정 높이 ${fmt(engine.rigs.get(p.id).ceilingY)} m` : '') : '바닥 · 스탠드'],
            info?.center && ['투사 거리', `${fmt(info.center.distance)} m`],
            info?.center && ['화면 크기', `${fmt(info.center.width)} × ${fmt(info.center.height)} m`],
            info?.center && ['픽셀 크기', `${fmt(info.center.pxMm, 1)} mm/px`],
            info?.center && ['화면 휘도 (약)', `${fmtInt((info.avg * info.center.gain) / Math.PI)} nit${info.center.gain !== 1 ? ` (게인 ${fmt(info.center.gain, 2)})` : ''}`],
          ]), h('h3', '13점 조도 (lx)'),
          info ? h('div', h('div.ptgrid.print', [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => h('span', info.list[k] ? fmtLux(info.list[k].lux) : '–'))),
            h('p.rp-cap', `모서리: ${[9, 10, 11, 12].map((k) => (info.list[k] ? fmtLux(info.list[k].lux) : '–')).join(' · ')} — 평균 ${fmtInt(info.avg)} · 균일도 ${info.avg ? fmt((info.min / info.avg) * 100, 0) : '–'}%`))
            : h('p.rp-cap', '숨겨진 프로젝터')))) ),
      h('footer.rp-foot',
        h('p', '조도는 제조사 정격 광출력에 지점별 거리(역제곱)·입사각·주변부 밝기 설정을 반영한 이론값이며, 렌즈 투과율·줌 위치·표면 반사율·주변 환경에 따라 실제 값과 차이가 납니다. 설치 전 제조사 최신 데이터시트로 재확인하세요.'),
        h('p', '스펙 출처: ', usedSources.map((s, i) => [i ? ' · ' : '', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.label)])))));
  document.body.append(el);
}
