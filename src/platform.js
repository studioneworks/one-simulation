/** 기기·실행 환경 판별과 아이패드(홈 화면 앱) 지원 */
const nav = typeof navigator !== 'undefined' ? navigator : {};
const mq = (q) => { try { return matchMedia(q).matches; } catch { return false; } };

/** iPad·iPhone (iPadOS 13+는 데스크톱 Safari처럼 'Macintosh'로 보고하므로 터치 포인트로 가린다) */
export const IOS = /iPad|iPhone|iPod/.test(nav.userAgent || '') || (/Macintosh/.test(nav.userAgent || '') && nav.maxTouchPoints > 1);
/** 윈도우(앱 또는 브라우저). 안내 문구와 단축키 표기를 가른다 */
export const WIN = /Windows/.test(nav.userAgent || '');
/** 홈 화면에 추가해 주소창 없이 실행 중인지 (네이티브 아이패드 앱 포함) */
export const STANDALONE = mq('(display-mode: standalone)') || mq('(display-mode: fullscreen)') || nav.standalone === true || (typeof window !== 'undefined' && !!window.OneSimNative);
/** 손가락이 주 입력 장치인지(키보드·트랙패드를 붙인 아이패드도 포함) */
export const TOUCH = mq('(pointer: coarse)') || (nav.maxTouchPoints > 0 && !mq('(hover: hover)'));

/**
 * iOS 파일 선택기는 모르는 확장자(.onesim, .fbx 등)를 accept에 넣으면 그 파일을 회색으로 막는다.
 * iOS에서는 확장자 제한 없이 열고, 읽을 때 내용으로 검사한다.
 */
export const accept = (list) => (IOS ? undefined : list);

export function markPlatform() {
  const c = document.documentElement.classList;
  if (IOS) c.add('ios');
  if (STANDALONE) c.add('standalone');
  if (TOUCH) c.add('touch');
  // iOS는 16px보다 작은 입력칸에 포커스하면 화면을 확대한다. maximum-scale=1은 그 자동 확대만 막고 핀치 확대는 그대로 둔다
  if (IOS) document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
}

/** 배포 빌드(웹)에서만 서비스 워커 등록: 한 번 열어 두면 인터넷 없이도 실행된다 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in nav) || location.protocol === 'file:') return;
  addEventListener('load', () => { nav.serviceWorker.register('./sw.js').catch(() => {}); }, { once: true });
}

/** 공유 시트를 지원하면(iPad·iPhone) 파일을 공유 시트로 넘긴다 → "파일에 저장", AirDrop, 메일 등 */
export function canShareFile(file) {
  try { return IOS && !!nav.canShare?.({ files: [file] }); } catch { return false; }
}
