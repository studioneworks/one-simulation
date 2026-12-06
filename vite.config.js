import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 배포 빌드에만 넣는 콘텐츠 보안 정책: 외부 스크립트·외부 통신을 전부 차단한다.
// (단일 파일 빌드는 스크립트가 인라인이라 적용하지 않는다)
const csp = (desktop) => [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  `connect-src 'self' data: blob:${desktop ? ' ipc: http://ipc.localhost' : ''}`,
  "font-src 'self'",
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

// `vite build --mode desktop` → 맥 앱(Tauri)에 넣는 빌드(dist-desktop/)
// `vite build` → 일반 정적 사이트(dist/), `vite build --mode single` → 단일 HTML(dist-single/)
// `vite build --mode ios` → 아이패드 앱(ios/)에 넣는 빌드(ios/web/)
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile()] : [cspPlugin(mode === 'desktop')],
  build: {
    outDir: mode === 'single' ? 'dist-single' : mode === 'desktop' ? 'dist-desktop' : mode === 'ios' ? 'ios/web' : 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
}));
