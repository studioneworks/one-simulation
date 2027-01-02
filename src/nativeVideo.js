// 네이티브 영상 입력(NDI) 다리. 맥 앱은 Tauri 명령(desk), 아이패드 앱은 `onesim://app/__native/ndi/...` 주소를 fetch 로 부른다
// (ios/OneSimulation/BundleSchemeHandler.swift). 프레임 형식은 둘 다 같다: [w][h][seq][fmt] u32 넷 + 픽셀.
// 윈도우 앱의 frame 은 이미 나눠 놓은 { w, h, seq, fmt, data } 를 줄 수도 있다(공유 메모리).
import { DESKTOP, desk } from './desktop.js';
import { WIN } from './platform.js';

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

/**
 * 윈도우 앱: 픽셀을 명령 응답으로 받으면 WebView2가 초당 100MB 남짓에서 막혀(1080p 약 28장) 공유 메모리로 받는다.
 * 버퍼는 칸 셋이고 앱은 마지막으로 넘긴 칸이 아닌 다음 칸에만 쓰므로, 받은 그림은 다음 frame()을 부를 때까지 그대로다.
 * 공유 메모리를 못 쓰면(오래된 WebView2) 그 뒤로는 맥과 같은 방식으로 받는다.
 */
function sharedFrames(plain) {
  const view = window.chrome?.webview;
  let usable = typeof view?.addEventListener === 'function' && typeof view.releaseBuffer === 'function';
  if (!usable) return plain;
  const bufs = new Map();      // 입력 id → ArrayBuffer
  const waiting = new Map();   // token → 받을 곳
  let token = 0;
  desk.ndiSharedClose().catch(() => {});   // 새로 고침 전에 쓰던 버퍼 정리
  view.addEventListener('sharedbufferreceived', (e) => {
    const t = e.additionalData?.ndi;
    if (!(t <= token)) return;   // 여기서 부탁한 버퍼가 아니다(윈도우 시험이 따로 여는 것). 돌려주면 그쪽 버퍼가 끊긴다
    const buf = e.getBuffer();
    const take = waiting.get(t);
    waiting.delete(t);
    if (take) take(buf); else view.releaseBuffer(buf);
  });
  // 화면이 이 버퍼를 가리키는 텍스처를 놓을 시간을 준 뒤 돌려준다
  const release = (buf) => { if (buf) setTimeout(() => { try { view.releaseBuffer(buf); } catch { /* 이미 돌려줌 */ } }, 2000); };
  async function open(id, bytes) {
    const t = ++token;
    let timer;
    const got = new Promise((ok, no) => { waiting.set(t, ok); timer = setTimeout(() => no(new Error('shared buffer timeout')), 3000); });
    got.catch(() => {});
    try {
      await desk.ndiSharedOpen(id, bytes, t);
      const buf = await got;
      release(bufs.get(id));
      bufs.set(id, buf);
    } finally { clearTimeout(timer); waiting.delete(t); }
  }
  return {
    ...plain,
    async frame(id, since) {
      if (!usable) return plain.frame(id, since);
      try {
        let r = await desk.ndiSharedFrame(id, since);
        if (r[5]) { await open(id, r[5]); r = await desk.ndiSharedFrame(id, since); }
        const [w, h, seq, fmt, at] = r;
        const buf = bufs.get(id);
        if (!w || !buf) return { w: 0, h: 0, seq: w ? since : seq, fmt: 0, data: null };
        return { w, h, seq, fmt, data: new Uint8Array(buf, at, w * h * (fmt === 1 ? 2 : 4)) };
      } catch (err) {
        if (String(err).includes('closed')) throw err;
        usable = false;
        console.warn('공유 메모리를 쓸 수 없어 일반 방식으로 받습니다:', String(err));
        desk.ndiSharedClose().catch(() => {});
        return plain.frame(id, since);
      }
    },
    async disconnect(id) {
      const buf = bufs.get(id);
      bufs.delete(id);
      release(buf);
      await desk.ndiSharedClose(id).catch(() => {});
      return plain.disconnect(id);
    },
    shared: () => usable,
  };
}

const app = { sources: () => desk.ndiSources(), connect: (n) => desk.ndiConnect(n), frame: (id, s) => desk.ndiFrame(id, s), quality: (w, h) => desk.ndiQuality(w, h), disconnect: (id) => desk.ndiDisconnect(id) };

/** NDI 를 쓸 수 있으면 { sources, connect, frame, quality, disconnect }, 아니면 null */
export const NDI = DESKTOP ? (WIN ? sharedFrames(app) : app) : IOS_NDI ? ios : null;

if (IOS_NDI) ios.reset().catch(() => {});   // 새로 고침 전에 열려 있던 수신기 정리
