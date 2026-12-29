// 언리얼 플러그인(Fab 판매용)에 넣는 예제 극장 .glb를 만든다. 실제 극장이 아닌 가상 블랙박스.
// npm run dev 를 켜 두고: node scripts/make-unreal-example.mjs [주소] [출력 경로]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || 'unreal/OneSimulation/Resources/Examples/Example_BlackBox.glb';
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1200, height: 760 }, acceptDownloads: true })).newPage();
page.setDefaultTimeout(60000);
await page.goto(base);
await page.evaluate(async () => {
  const { blankProject, newProjector, saveProject } = await import('/src/store.js');
  const uid = () => Math.random().toString(36).slice(2, 10);
  const p = blankProject('Example Black Box');
  p.objects[0].size = [40, 40];
  p.objects[0].name = 'Floor';
  const dark = '#1d1e21', add = (o) => p.objects.push({ id: uid(), rot: [0, 0, 0], scale: 1, visible: true, ...o });
  // 가상 블랙박스 16 × 14 m, 높이 7 m. 무대는 뒤쪽(−z), 객석 단은 앞쪽(+z)
  add({ type: 'plane', name: 'Back wall (projection surface)', size: [16, 7], pos: [0, 0, -7], color: '#e8e7e2' });
  add({ type: 'plane', name: 'Left wall', size: [14, 7], pos: [-8, 0, 0], rot: [0, 90, 0], color: dark });
  add({ type: 'plane', name: 'Right wall', size: [14, 7], pos: [8, 0, 0], rot: [0, -90, 0], color: dark });
  add({ type: 'box', name: 'Stage riser', size: [12, 0.4, 5], pos: [0, 0, -4.5], color: '#2a2b2f' });
  add({ type: 'box', name: 'Center cube (projection object)', size: [1.6, 1.6, 1.6], pos: [-2.5, 0.4, -4.2], color: '#d9d8d3' });
  add({ type: 'box', name: 'Seating step 1', size: [12, 0.4, 1.2], pos: [0, 0, 3.4], color: dark });
  add({ type: 'box', name: 'Seating step 2', size: [12, 0.8, 1.2], pos: [0, 0, 4.6], color: dark });
  add({ type: 'box', name: 'Seating step 3', size: [12, 1.2, 1.2], pos: [0, 0, 5.8], color: dark });
  add({ type: 'box', name: 'Projector table', size: [1.2, 0.9, 0.8], pos: [0, 1.2, 6.2], color: '#3a3d42' });
  p.projectors.push(newProjector(p, { name: 'Projector 1', modelId: 'epson-eb-pu2010b', lensId: 'ELPLM15', tr: 1.2, pos: [-0.5, 2.4, 6.2], rot: [0, 0, 0], shiftV: 20 }));
  p.projectors.push(newProjector(p, { name: 'Projector 2', modelId: 'epson-eb-pu2010b', lensId: 'ELPLM15', tr: 1.2, pos: [0.5, 2.4, 6.2], rot: [0, 0, 0], shiftV: 20 }));
  saveProject(p);
  location.hash = `#/p/${p.id}`;
});
await page.getByRole('button', { name: '공유' }).click();
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '언리얼로 내보내기 (.glb)' }).click()]);
await dl.saveAs(out);
console.log('saved', out);
await browser.close();
