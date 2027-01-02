// 편집 화면에서 프로젝터를 고르고 입력 영상을 NDI로 바꿔 본다(smoke.mjs가 진짜 앱에서 부른다).
export async function tryEditor(page, { shot }) {
  const out = {};
  const sleep = (ms) => page.waitForTimeout(ms);
  await sleep(2500);
  await shot('1-편집화면');
  // 그림이 한 가지 색이 아닌지(화면이 까맣게 비지 않았는지)
  const colors = async () => page.evaluate(async (b64) => {
    const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode();
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, 64, 64);
    const d = x.getImageData(0, 0, 64, 64).data, s = new Set();
    for (let i = 0; i < d.length; i += 4) s.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3);
    return s.size;
  }, (await page.locator('canvas').first().screenshot()).toString('base64'));
  const n = await colors();
  out['3D 화면이 그려짐'] = { pass: n > 20, info: `색 ${n}가지` };

  try {
    const proj = page.locator('aside.left .sec').filter({ has: page.locator('.sec-head', { hasText: /^프로젝터/ }) });
    await proj.locator('.layer').first().click({ position: { x: 8, y: 8 }, timeout: 8000 });
    const sel = page.locator('select:has(option[value="+ndi"])');
    await sel.waitFor({ timeout: 5000 });
    out['윈도우에는 Syphon 항목이 없음'] = { pass: (await page.locator('option[value="+syphon"]').count()) === 0, info: '' };
    await sel.selectOption('+ndi');
    await page.locator('.dialog button', { hasText: '시험 영상' }).click({ timeout: 8000 });
    await sleep(2500);
    await shot('2-NDI');
    const a = await page.locator('canvas').first().screenshot(); await sleep(400);
    const b = await page.locator('canvas').first().screenshot();
    out['NDI 영상이 투사되어 움직임'] = { pass: !a.equals(b), info: '' };
  } catch (e) {
    out['화면에서 NDI 고르기'] = { pass: false, info: String(e).slice(0, 600) };
    await shot('오류');
  }
  return out;
}
