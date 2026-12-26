// 극장 고르기 목록의 미리보기 그림(src/assets/venues/*.jpg)을 앱 화면에서 찍는다.
// 극장 모형을 고치거나 새로 넣은 뒤: npm run dev 를 켜 두고 node scripts/make-venue-thumbs.mjs [주소]
// (playwright가 필요하다. 저장소 의존성에는 넣지 않았다)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:5173/';
const out = fileURLToPath(new URL('../src/assets/venues/', import.meta.url));
// 극장마다 카메라 위치와 바라보는 점. 무대와 객석 모양이 한눈에 보이는 각도로 고른다
const VIEWS = {
  'seoul-theater-101': [[4.5, 5.2, 9.5], [-0.8, 1.2, -4]],
  'seoul-theater-202': [[9, 12, 19], [0, 1.5, 0]],
  'daehakro-small': [[-4.5, 4.2, 4.6], [0.6, 1.5, -8]],
  'arko-small': [[-4, 3.6, 4.6], [0.5, 1.5, -7]],
  'yeonhee-art-theater': [[-8, 11, 12], [2, 0, 0]],
  'bogwang-theater': [[-6, 9, 7], [0.3, 0, -3]],
  'arko-main': [[-10, 9, 20], [0, 3.5, -6]],
  'daehakro-main': [[-9, 8, 19], [0, 3.5, -6]],
  'arabian-2026': [[7, 9, 21], [0, 2.5, -4]],
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 640 } });
const only = process.argv.slice(3);   // 뒤에 극장 id를 붙이면 그것만
const todo = Object.entries(VIEWS).filter(([id]) => !only.length || only.includes(id));
// 소프트웨어 렌더링이라 한꺼번에 다 열면 멈춘다: 두 화면씩
const shoot = async ([id, view]) => {
  const page = await ctx.newPage();
  page.setDefaultTimeout(40000);
  await page.goto(base);
  // 조도 색·투사 선 없이 모형만 보이는 사본을 만들어 연다
  await page.evaluate(async ([id, pos, target]) => {
    const { VENUE_LIST } = await import('/src/ui/venues.js');
    const { saveProject } = await import('/src/store.js');
    const p = VENUE_LIST.find((v) => v.id === id).make();
    Object.assign(p.settings, { mode: 'layout', showFrustum: false, showDims: false, showPoints: false });
    p.views = [{ id: 'thumb', name: 'thumb', pos, target }];
    saveProject(p);
    location.hash = `#/p/${p.id}`;
  }, [id, ...view]);
  await page.locator('.layer.view kbd').click();
  await page.waitForTimeout(1500);
  await page.addStyleTag({ content: '.panelfold { display: none !important; }' });
  // 3D 화면 가운데를 16:10으로 잘라 480px로
  const png = await page.locator('.stage canvas').first().screenshot();
  const jpg = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const w = Math.min(img.width, img.height * 1.6), ht = w / 1.6;
    const c = document.createElement('canvas'); c.width = 480; c.height = 300;
    c.getContext('2d').drawImage(img, (img.width - w) / 2, (img.height - ht) / 2, w, ht, 0, 0, 480, 300);
    // 극장 안은 대부분 검은색이라 작은 그림에서는 안 보인다: 어두운 쪽을 끌어올린다
    const g = c.getContext('2d'), d = g.getImageData(0, 0, 480, 300);
    for (let k = 0; k < d.data.length; k++) if (k % 4 < 3) d.data[k] = 255 * (d.data[k] / 255) ** 0.55;
    g.putImageData(d, 0, 0);
    return c.toDataURL('image/jpeg', 0.8).split(',')[1];
  }, png.toString('base64'));
  writeFileSync(`${out}${id}.jpg`, Buffer.from(jpg, 'base64'));
  console.log(id, Math.round(jpg.length * 0.75 / 1024), 'KB');
  await page.close();
};
await Promise.all([0, 1].map(async () => { while (todo.length) await shoot(todo.shift()); }));
await browser.close();
