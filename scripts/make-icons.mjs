// 아이콘 생성: design/logo.svg → 웹(public), 맥(src-tauri/icons), 아이패드(ios) 아이콘 전부
// 실행: node scripts/make-icons.mjs  (Playwright Chromium 필요)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const logo = readFileSync(new URL('../design/logo.svg', import.meta.url), 'utf8');
const swap = (s, from, to) => { if (!s.includes(from)) throw new Error(`design/logo.svg에서 찾지 못함: ${from}`); return s.replace(from, to); };
// 맥 아이콘용 여백·둥근 모서리를 걷어내고 꽉 찬 정사각형으로 (iOS/Android가 모서리를 직접 깎는다)
const full = swap(swap(logo, 'viewBox="0 0 1024 1024"', 'viewBox="100 100 824 824"'), ' rx="184"', '');
// maskable: 원형 안전 영역(80%)에 들어오도록 그림만 줄인다
const maskable = swap(full, 'scale(.96714)', 'scale(.774)');
// 브라우저 탭: 여백 없이 모서리만 둥글게
const tab = swap(logo, 'viewBox="0 0 1024 1024"', 'viewBox="100 100 824 824"');

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const png = async (svg, size, alpha = false) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg style="display:block" width="${size}" height="${size}" `)}</body></html>`);
  return page.screenshot({ omitBackground: alpha });
};
const save = (path, data) => { writeFileSync(new URL(`../${path}`, import.meta.url), data); console.log(path); };

save('public/favicon.svg', tab);
save('public/icons/apple-touch-icon.png', await png(full, 180));
save('public/icons/icon-192.png', await png(full, 192));
save('public/icons/icon-512.png', await png(full, 512));
save('public/icons/icon-maskable-512.png', await png(maskable, 512));
save('ios/OneSimulation/Assets.xcassets/AppIcon.appiconset/icon-1024.png', await png(full, 1024)); // 투명 채널이 없어야 한다

const mac = {};
for (const s of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) mac[s] = await png(logo, s, true);
await browser.close();
save('src-tauri/icons/32x32.png', mac[32]);
save('src-tauri/icons/128x128.png', mac[128]);
save('src-tauri/icons/128x128@2x.png', mac[256]);
save('src-tauri/icons/icon.png', mac[512]);

// .icns: 종류(4글자) + 길이 + PNG
const chunk = (type, data) => { const h = Buffer.alloc(8); h.write(type, 0, 'latin1'); h.writeUInt32BE(data.length + 8, 4); return Buffer.concat([h, data]); };
save('src-tauri/icons/icon.icns', chunk('icns', Buffer.concat(
  [['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024], ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512]].map(([t, s]) => chunk(t, mac[s])))));

// .ico: 머리글 + 크기별 목록 + PNG
const sizes = [16, 24, 32, 48, 64, 256];
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((s, i) => {
  const o = 6 + 16 * i;
  head[o] = head[o + 1] = s % 256;
  head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(mac[s].length, o + 8); head.writeUInt32LE(at, o + 12);
  at += mac[s].length;
});
save('src-tauri/icons/icon.ico', Buffer.concat([head, ...sizes.map((s) => mac[s])]));
