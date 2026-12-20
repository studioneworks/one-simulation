// 네이티브 영상 입력(NDI) 다리. 맥 앱은 Tauri 명령(desk), 아이패드 앱은 `onesim://app/__native/ndi/...` 주소를 fetch 로 부른다
// (ios/OneSimulation/BundleSchemeHandler.swift). 프레임 형식은 둘 다 같다: [w][h][seq][fmt] u32 넷 + 픽셀.
import { DESKTOP, desk } from './desktop.js';

const N = typeof window !== 'undefined' ? window.OneSimNative : null;
/** 아이패드 앱이 NDI SDK 를 넣어 빌드됐는지 */
export const IOS_NDI = N?.platform === 'ios' && N.ndi === true;

async function call(cmd, params = {}) {
  const r = await fetch(`/__native/ndi/${cmd}?${new URLSearchParams(params)}`, { cache: 'no-store' });
  if (r.status === 410) throw new Error('closed');
  if (!r.ok) throw new Error(await r.text().catch(() => `NDI ${cmd} 실패`));
  return r;
}

const ios = {
  sources: async () => (await call('sources')).json(),
  connect: async (name) => (await (await call('connect', { name })).json()).id,
  frame: async (id, since) => (await call('frame', { id, since })).arrayBuffer(),
  quality: (w, h) => call('quality', { w, h }),
  disconnect: (id) => call('disconnect', { id }),
  reset: () => call('reset'),
};

/** NDI 를 쓸 수 있으면 { sources, connect, frame, quality, disconnect }, 아니면 null */
export const NDI = DESKTOP
  ? { sources: () => desk.ndiSources(), connect: (n) => desk.ndiConnect(n), frame: (id, s) => desk.ndiFrame(id, s), quality: (w, h) => desk.ndiQuality(w, h), disconnect: (id) => desk.ndiDisconnect(id) }
  : IOS_NDI ? ios : null;

if (IOS_NDI) ios.reset().catch(() => {});   // 새로 고침 전에 열려 있던 수신기 정리
