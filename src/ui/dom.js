import { canShareFile } from '../platform.js';
/** 작은 DOM 헬퍼: h('div.cls', {onclick}, child, ...) */
export function h(spec, props, ...kids) {
  const [tag, ...cls] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
export const fmt = (x, d = 2) => (x == null || !isFinite(x) ? '–' : (+x).toFixed(d).replace(/\.?0+$/, (m) => (m.includes('.') ? '' : m)));
export const fmtInt = (x) => (x == null || !isFinite(x) ? '–' : Math.round(x).toLocaleString('ko-KR'));
export function toast(msg) {
  const t = h('div.toast', msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('out'), 2200);
  setTimeout(() => t.remove(), 2700);
}
/** 아이패드 앱(ios/)이 넣어 주는 네이티브 다리. 브라우저와 맥 앱에는 없다 */
const NATIVE = typeof window !== 'undefined' ? window.OneSimNative : null;
export const IOS_APP = NATIVE?.platform === 'ios';
/**
 * 파일 내보내기. 아이패드 앱에서는 네이티브 "파일에 저장" 화면으로, iPad·iPhone Safari에서는 공유 시트로, 그 밖에서는 다운로드로 보낸다.
 * 결과: 'native' | 'shared' | 'downloaded' | 'cancelled'
 */
export async function download(name, text, type = 'application/json') {
  const blob = text instanceof Blob ? text : new Blob([text], { type });
  if (IOS_APP) {   // 웹뷰는 파일을 내려받지 못한다
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(blob); });
    NATIVE.saveFile(name, data);
    return 'native';
  }
  const file = new File([blob], name, { type: blob.type || type });
  if (canShareFile(file)) {
    try { await navigator.share({ files: [file] }); return 'shared'; } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // 저장 준비(압축 등)가 길어 탭 직후가 아니면 Safari가 공유를 막는다 → 한 번 더 탭하게 한다
      if (err?.name === 'NotAllowedError') return shareByTap(file);
    }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return 'downloaded';
}
function shareByTap(file) {
  return new Promise((resolve) => {
    const close = (r) => { dlg.remove(); resolve(r); };
    const dlg = h('div.modal', { onclick: (e) => e.target === dlg && close('cancelled') },
      h('div.dialog',
        h('h3', '파일 준비됨'),
        h('p', `${file.name} — 공유 시트에서 “파일에 저장”을 고르면 파일 앱(iCloud Drive 등)에 저장됩니다.`),
        h('div.btnrow',
          h('button.btn', { onclick: () => close('cancelled') }, '취소'),
          h('button.btn.primary', { onclick: async () => {
            try { await navigator.share({ files: [file] }); close('shared'); } catch { close('cancelled'); }
          } }, '저장 / 공유…'))));
    dlg._close = () => close('cancelled');
    document.body.append(dlg);
  });
}
export const icon = (d, size = 16) =>
  h('span.ico', { html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>` });
export const I = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.1A10.5 10.5 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.3 4.1M6.5 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4.2-.9"/>',
  lens: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h7V3M8 21v-7h8v7"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  resize: '<rect x="4" y="13" width="7" height="7" rx="1"/><path d="M4 9V4h16v16h-5M11 13l5-5M12 8h4v4"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>',
  frame: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  target: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  expand: '<path d="M4 10V4h6M20 14v6h-6M4 4l7 7M20 20l-7-7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12h-2" transform="translate(0,-3)"/>',
  redo: '<g transform="matrix(-1 0 0 1 24 0)"><path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12h-2" transform="translate(0,-3)"/></g>',
  box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/>',
  ruler: '<path d="M3 16L16 3l5 5L8 21z"/><path d="M7.5 11.5l2 2M10.5 8.5l2 2M13.5 5.5l2 2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  pause: '<path d="M7 4v16M17 4v16"/>',
  prev: '<path d="M18 5l-10 7 10 7zM6 5v14"/>',
  next: '<path d="M6 5l10 7-10 7zM18 5v14"/>',
  loop: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  key: '<path d="M12 3l7 9-7 9-7-9z"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M16 5v14M3 10h5M3 14h5M16 10h5M16 14h5"/>',
  stage: '<path d="M3 5h18v10H3zM3 15l-1 4h20l-1-4M3 5c2 3 2 6 0 10M21 5c-2 3-2 6 0 10"/>',
  proj: '<rect x="3" y="8" width="18" height="9" rx="2"/><circle cx="15.5" cy="12.5" r="2.5"/><path d="M6 11h3M6 17v2M18 17v2"/>',
  wand: '<path d="M5 19L16 8M14 6l4 4M18 3v3M16.5 4.5h3M6 5v2M5 6h2M19 14v2M18 15h2"/>',
};
/** 두 번 클릭해야 실행되는 위험 동작(네이티브 confirm 대체) */
export function armed(fn) {
  return (e) => {
    e.stopPropagation();
    const b = e.currentTarget;
    if (b.dataset.armed) return fn(e);
    b.dataset.armed = '1'; b.classList.add('armed');
    const prev = b.title; b.title = '한 번 더 누르면 삭제';
    setTimeout(() => { delete b.dataset.armed; b.classList.remove('armed'); b.title = prev; }, 2200);
  };
}
/** replaceChildren의 중첩 배열·null·false 허용 버전 */
export function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((c) => c != null && c !== false).map((c) => (c.nodeType ? c : String(c))));
  return el;
}
/** 단일 HTML(임베드) 빌드 여부 — 인쇄·파일 다운로드·새 탭이 막힌 환경용 */
export const EMBED = import.meta.env.MODE === 'single';
