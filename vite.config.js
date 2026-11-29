import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 배포 빌드에만 넣는 콘텐츠 보안 정책: 외부 스크립트·외부 통신을 전부 차단한다.
// (단일 파일 빌드는 스크립트가 인라인이라 적용하지 않는다)
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');
const cspPlugin = {
  name: 'csp-meta',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n  <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n  <meta name="referrer" content="no-referrer" />`),
};

// `vite build` → 일반 정적 사이트(dist/), `vite build --mode single` → 단일 HTML(dist-single/)
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile()] : [cspPlugin],
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    chunkSizeWarningLimit: 2000,
  },
}));
