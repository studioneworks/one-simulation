// 홈 화면/PWA 아이콘 생성: design/logo.svg → public/icons/*.png
// 실행: node scripts/make-icons.mjs  (Playwright Chromium 필요)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const src = readFileSync(new URL('../design/logo.svg', import.meta.url), 'utf8');
// 맥 아이콘용 여백·둥근 모서리를 걷어내고 꽉 찬 정사각형으로 (iOS/Android가 모서리를 직접 깎는다)
const inner = src.replace(/<rect x="100" y="100"[^>]*\/>/, '<rect x="0" y="0" width="1024" height="1024" fill="url(#bg)"/>')
  .replace(/<rect x="103" y="103"[^>]*\/>/, '');
const full = inner.replace('viewBox="0 0 1024 1024"', 'viewBox="100 100 824 824"');
// maskable: 원형 안전 영역(80%)에 들어오도록 그림만 줄인다
const maskable = full.replace(/(<path d="M318)/, '<g transform="translate(512 512) scale(.8) translate(-512 -512)">$1').replace('</svg>', '</g></svg>');

const out = [
  ['apple-touch-icon.png', full, 180],
  ['icon-192.png', full, 192],
  ['icon-512.png', full, 512],
  ['icon-maskable-512.png', maskable, 512],
];
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, svg, size] of out) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  writeFileSync(new URL(`../public/icons/${name}`, import.meta.url), await page.screenshot({ omitBackground: false }));
  console.log(name, size);
}
await browser.close();
