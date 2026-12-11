import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

// 배포 빌드에만 넣는 콘텐츠 보안 정책: 외부 스크립트·외부 통신을 전부 차단한다.
// (단일 파일 빌드는 스크립트가 인라인이라 적용하지 않는다)
const csp = (desktop) => [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  `connect-src 'self' data: blob:${desktop ? ' ipc: http://ipc.localhost' : ''}`,
  "font-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "media-src 'self' blob: mediastream:",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');
const cspPlugin = (desktop) => ({
  name: 'csp-meta',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n  <meta http-equiv="Content-Security-Policy" content="${csp(desktop)}" />\n  <meta name="referrer" content="no-referrer" />`),
});

// 웹 배포 빌드(dist/)에만 서비스 워커를 만든다: 빌드 결과물 전체를 미리 받아 두어
// 홈 화면에 추가한 아이패드 앱이 인터넷 없이도 열리게 한다. 파일 목록이 바뀌면 캐시 이름도 바뀐다.
const listFiles = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? listFiles(join(dir, f)) : [join(dir, f)]));
const swPlugin = () => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const pub = listFiles('public').map((f) => relative('public', f).split('\\').join('/'));
    const files = ['./', ...[...Object.keys(bundle), ...pub].filter((f) => !/\.map$|(^|\/)\.|^sw\.js$|^actors\//.test(f)).sort().map((f) => `./${f}`)];
    const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource(version, files) });
  },
});
const swSource = (version, files) => `// 자동 생성(vite.config.js) — 직접 고치지 마세요
const CACHE = 'onesim-${version}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // 새 버전 캐시와 바로 이전 버전 하나만 남긴다(이미 열린 화면이 예전 파일을 마저 읽을 수 있게)
  e.waitUntil(caches.keys().then(async (keys) => {
    const mine = keys.filter((k) => k.startsWith('onesim-') && k !== CACHE);
    const keep = mine.slice(-1);
    await Promise.all(mine.filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
  }).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // 화면(HTML)은 네트워크 우선, 3초 안에 안 오거나 오프라인이면 저장해 둔 화면
    e.respondWith((async () => {
      const cached = () => caches.match('./', { ignoreSearch: true });
      try {
        const net = fetch(req);
        const res = await Promise.race([net, new Promise((r) => setTimeout(() => r(null), 3000))]);
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); return res; }
        return (await cached()) || (await net);
      } catch { return (await cached()) || Response.error(); }
    })());
    return;
  }
  // 배우 모델(actors/)은 용량이 커서 미리 받지 않고, 처음 쓸 때 받아서 넣어 둔다
  if (/\\/actors\\//.test(new URL(req.url).pathname)) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
`;

// 맥 앱·단일 HTML에는 홈 화면 앱(PWA) 링크가 필요 없다
const stripPwa = {
  name: 'strip-pwa',
  transformIndexHtml: (html) => html.replace(/\s*<link rel="(manifest|apple-touch-icon)"[^>]*>/g, ''),
};

// `vite build --mode desktop` → 맥 앱(Tauri)에 넣는 빌드(dist-desktop/)
// `vite build` → 일반 정적 사이트(dist/), `vite build --mode single` → 단일 HTML(dist-single/)
// `vite build --mode ios` → 아이패드 앱(ios/)에 넣는 빌드(ios/web/)
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile(), stripPwa]
    : mode === 'desktop' ? [cspPlugin(true), stripPwa]
    : mode === 'ios' ? [cspPlugin(false), stripPwa]
    : [cspPlugin(false), swPlugin()],
  build: {
    outDir: mode === 'single' ? 'dist-single' : mode === 'desktop' ? 'dist-desktop' : mode === 'ios' ? 'ios/web' : 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
}));
