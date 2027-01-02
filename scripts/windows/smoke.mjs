// 윈도우에서 설치 파일을 깔고 실제 앱(WebView2)을 열어 본다. GitHub Actions의 windows-latest에서만 돌린다.
// 화면에 붙는 디버그 포트(9222)는 windows.yml이 러너의 HKLM 정책으로 켜 둔다.
// node smoke.mjs <setup.exe> <결과 폴더>   (환경 변수 FAKE_NDI: 가짜 NDI DLL 폴더)
import { chromium } from 'playwright-core';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tryEditor } from './smoke-page.mjs';

const [setup, outDir] = process.argv.slice(2).map((p) => resolve(p));
mkdirSync(outDir, { recursive: true });
const EXE = 'one-simulation.exe', PORT = 9222;
// 윈도우의 파이프 출력은 비동기라 process.exit 직전 글이 잘릴 수 있어 바로 쓴다
const log = (s) => { const b = Buffer.from(`${s}\n`); for (let i = 0; i < b.length;) i += writeSync(1, b, i); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = {};
const ok = (name, pass, info = '') => { report[name] = { pass: !!pass, info }; log(`${pass ? 'OK  ' : 'FAIL'} ${name} ${info}`); };
const until = async (fn, ms = 30000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = await fn(); if (v) return v; await sleep(300); } return null; };
const running = () => execFileSync('tasklist', ['/FI', `IMAGENAME eq ${EXE}`, '/NH'], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(EXE)).length;
const openFile = (p) => execFileSync('powershell', ['-NoProfile', '-Command', `Start-Process -FilePath '${p}'`], { env });   // 탐색기 더블클릭과 같은 길(파일 연결)

const env = { ...process.env, NDI_RUNTIME_DIR_V6: process.env.FAKE_NDI };

// 결과물을 내려받지 못해도 로그만으로 원인을 알 수 있게 남긴다
function diagnose() {
  const ps = `
    'WebView2 런타임:'; Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty pv
    '프로세스:'; Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'one-simulation|msedgewebview2' } | ForEach-Object { "$($_.ProcessId) $($_.Name) $($_.CommandLine)" }
    '창 제목:'; Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { "$($_.Id) $($_.ProcessName) [$($_.MainWindowTitle)] 응답=$($_.Responding)" }
    '열린 포트:'; Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -ge 9000 -and $_.LocalPort -le 9999 } | ForEach-Object { "$($_.LocalAddress):$($_.LocalPort) pid=$($_.OwningProcess)" }
    '앱 오류 기록:'; Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 2; StartTime = (Get-Date).AddMinutes(-5) } -MaxEvents 5 -ErrorAction SilentlyContinue | ForEach-Object { $_.Message }`;
  log(spawnSync('pwsh', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 60000 }).stdout);
}
const logs = [];
function finish() {
  const text = JSON.stringify({ report, logs: logs.slice(0, 50) }, null, 2);
  writeFileSync(join(outDir, 'report.json'), text);
  log(`--- report.json\n${text}`);
  const pass = Object.values(report).every((x) => x.pass);
  if (!pass) diagnose();
  spawnSync('taskkill', ['/F', '/IM', EXE]);
  process.exit(pass ? 0 : 1);
}
process.on('uncaughtException', (e) => { ok('시험이 끝까지 돌았음', false, String(e?.stack || e).slice(0, 1500)); finish(); });
/** 화면을 파일로 남기고, 작은 JPEG는 로그에도 base64로 적는다 */
async function shot(page, name) {
  await page.screenshot({ path: join(outDir, `${name}.png`) });
  const b64 = (await page.screenshot({ type: 'jpeg', quality: 35 })).toString('base64');
  log(`--- IMG ${name}\n${b64.match(/.{1,4000}/g).join('\n')}\n--- END ${name}`);
}

// 1. 관리자 권한 없이 쓰는 사용자 폴더 설치
const r = spawnSync(setup, ['/S'], { timeout: 240000 });
const dir = join(process.env.LOCALAPPDATA, 'LUMIEUM Simulation');
ok('설치', r.status === 0 && existsSync(join(dir, EXE)), dir);

// 2. 한글 경로의 .onesim을 더블클릭한 것처럼 열기
const src = join(process.env.RUNNER_TEMP, '한글 폴더 시험');
mkdirSync(src, { recursive: true });
const [f1, f2] = ['보광 시험.onesim', '연희 시험.onesim'].map((n) => join(src, n));
copyFileSync('projects/bogwang-theater.onesim', f1);
copyFileSync('projects/yeonhee-art-theater.onesim', f2);
const t0 = Date.now();
openFile(f1);
const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null), 60000);
ok('앱 창 열림', browser, `${Date.now() - t0}ms`);
if (!browser) finish();
const page = await until(() => browser.contexts()[0]?.pages()[0]);
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text().slice(0, 600)}`); });
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const inEditor = () => page.evaluate(() => location.hash.startsWith('#/p/') && !!document.querySelector('canvas')).catch(() => false);
ok('더블클릭한 파일이 열림', await until(inEditor, 60000), `${Date.now() - t0}ms`);
const invoke = (cmd, args) => page.evaluate(([c, a]) => window.__TAURI__.core.invoke(c, a), [cmd, args]);

/** 프레임을 웹뷰로 넘기는 속도. 내용 없는 왕복(empty)과 프레임 왕복을 나눠 재면 호출 자체와 픽셀 전달을 구분할 수 있다 */
const measure = (w, h) => page.evaluate(async ([w, h]) => {
  const call = window.__TAURI__.core.invoke, mid = (a) => +(a.sort((x, y) => x - y)[a.length >> 1] ?? 0).toFixed(1);
  await call('ndi_quality', { maxW: w, maxH: h });
  const id = await call('ndi_connect', { name: (await call('ndi_sources'))[0] });
  await new Promise((r) => setTimeout(r, 300));
  let seq = 0, bytes = 0;
  const full = [], empty = [], t = performance.now();
  while (performance.now() - t < 4000) {
    const a = performance.now();
    const b = new Uint8Array(await call('ndi_frame', { id, since: seq }));
    const ms = performance.now() - a, d = new DataView(b.buffer, b.byteOffset, 16);
    seq = d.getUint32(8, true);
    if (d.getUint32(0, true)) { full.push(ms); bytes += b.length; } else { empty.push(ms); await new Promise((r) => setTimeout(r, 1)); }
  }
  const s = (performance.now() - t) / 1000;
  await call('ndi_disconnect', { id });
  await call('ndi_quality', { maxW: 1920, maxH: 1080 });
  return { fps: +(full.length / s).toFixed(1), MBps: +(bytes / s / 1e6).toFixed(0), frameMs: mid(full), worstMs: +Math.max(0, ...full).toFixed(0), emptyMs: empty.length ? mid(empty) : null };
}, [w, h]);

/** 앱이 실제로 쓰는 길: 공유 메모리. 프레임마다 픽셀을 전부 한 번 읽어 보고(복사), 내용이 가짜 영상과 맞는지도 본다 */
const measureShared = () => page.evaluate(async () => {
  const call = window.__TAURI__.core.invoke, view = window.chrome.webview, mid = (a) => +(a.sort((x, y) => x - y)[a.length >> 1] ?? 0).toFixed(1);
  const id = await call('ndi_connect', { name: (await call('ndi_sources'))[0] });
  let buf = null, seq = 0, opened = 0, wrong = 0, copy = null;
  const full = [], empty = [], token = 900001;
  const open = async (bytes) => {
    const got = new Promise((ok, no) => {
      view.addEventListener('sharedbufferreceived', function on(e) { if (e.additionalData?.ndi !== token) return; view.removeEventListener('sharedbufferreceived', on); ok(e.getBuffer()); });
      setTimeout(() => no(new Error('버퍼가 오지 않음')), 5000);
    });
    await call('ndi_shared_open', { id, bytes, token }); buf = await got; opened++;
  };
  let t = performance.now();
  const run = async (ms) => {
    full.length = empty.length = 0; t = performance.now();
    while (performance.now() - t < ms) {
      const a = performance.now();
      const [w, h, s, fmt, at, need] = await call('ndi_shared_frame', { id, since: seq });
      if (need) { await open(need); continue; }
      seq = s;
      if (!w) { empty.push(performance.now() - a); await new Promise((r) => setTimeout(r, 1)); continue; }
      const px = new Uint8Array(buf, at, w * h * 2);
      if (copy?.length !== px.length) copy = new Uint8Array(px.length);
      copy.set(px);
      full.push(performance.now() - a);
      // 가짜 영상: 색차는 128, 밝기는 60 또는 235, 막대는 폭 120
      let bar = 0;
      for (let x = 0; x < w; x++) { const y = copy[x * 2 + 1]; if (copy[x * 2] !== 128 || (y !== 60 && y !== 235)) { bar = -1; break; } if (y === 235) bar++; }
      if (w !== 1920 || h !== 1080 || fmt !== 1 || bar < 1 || bar > 120) wrong++;
    }
  };
  await run(500); await run(4000);
  const s = (performance.now() - t) / 1000;
  await call('ndi_shared_close', { id }); await call('ndi_disconnect', { id }); view.releaseBuffer(buf);
  return { fps: +(full.length / s).toFixed(1), frameMs: mid(full), worstMs: +Math.max(0, ...full).toFixed(0), emptyMs: empty.length ? mid(empty) : null, opened, wrong };
});

// 2-1. 3D가 없는 홈 화면에서 전달 속도만. 맥보다 느릴 수 있는 곳이라 여기가 기준이다
const openedHash = await page.evaluate(() => { const was = location.hash; location.hash = '#/'; return was; });
ok('홈 화면으로 이동', await until(() => page.evaluate(() => !document.querySelector('canvas')), 20000));
await sleep(1500);
const home1080 = await measure(1920, 1080);
ok('참고: 1080p 일반 방식(예전)', true, JSON.stringify(home1080));
const shared1080 = await measureShared().catch((e) => ({ fps: 0, error: String(e).slice(0, 400) }));
ok('NDI 1080p 공유 메모리 전달(3D 없이, 30fps 이상)', shared1080.fps >= 30, JSON.stringify(shared1080));
ok('공유 메모리로 받은 그림이 맞음', shared1080.opened === 1 && shared1080.wrong === 0);
ok('참고: 720p 전달', true, JSON.stringify(await measure(1280, 720)));
await page.evaluate((h) => { location.hash = h; }, openedHash);
ok('편집 화면으로 돌아옴', await until(inEditor, 60000));

// 3. 편집 화면, NDI(화면에서 고르기), 그림
const gl = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const x = g?.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : null; });
ok('WebGL2', gl, gl);
for (const [name, v] of Object.entries(await tryEditor(page, { shot: (n) => shot(page, n) }))) ok(name, v.pass, v.info);

// 4. 편집 화면에서의 전달 속도. 러너는 그래픽 카드가 없어 3D를 CPU로 그리느라 느리므로 기록만 한다
const inEd = await measureShared().catch((e) => ({ error: String(e).slice(0, 400) }));
ok('참고: 편집 화면(3D를 CPU로 그리는 중) 전달', true, JSON.stringify(inEd));
ok('앱도 공유 메모리를 씀', !logs.some((l) => l.includes('공유 메모리를 쓸 수 없어')));

// 5. 앱이 켜진 채로 다른 파일을 더블클릭: 창이 늘지 않고 그 파일이 열린다
const before = await page.evaluate(() => location.hash);
openFile(f2);
ok('두 번째 파일이 같은 창에서 열림', await until(async () => (await page.evaluate(() => location.hash)) !== before && await inEditor()));
await sleep(1500);
ok('앱은 하나만 실행', running() === 1, `${running()}개`);

// 6. Ctrl+R로 새로 고쳐지지 않는지
await page.evaluate(() => { window.__mark = 1; });
await page.keyboard.press('Control+r'); await page.keyboard.press('F5'); await sleep(800);
ok('Ctrl+R, F5 막힘', await page.evaluate(() => window.__mark === 1));

// 7. 고친 직후 창을 닫아도 저장되는지(자동 저장을 기다리지 않음)
const lib = await invoke('get_library');
const read = () => readdirSync(lib).filter((n) => n.endsWith('.onesim')).map((n) => [n, JSON.parse(readFileSync(join(lib, n), 'utf8')).project]);
const id = await page.evaluate(() => location.hash.split('/')[2]);
const nameField = `닫기 시험 ${Date.now()}`;
const edited = await page.evaluate((v) => {
  const el = document.querySelector('input.pname');
  if (!el) return false;
  el.focus(); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); el.blur();
  return true;
}, nameField);
spawnSync('taskkill', ['/IM', EXE]);   // /F 없이: 창 닫기 요청을 보낸다
ok('닫으면 앱이 끝남', await until(() => running() === 0, 15000));
const saved = read();
ok('닫기 직전 변경이 저장됨', edited && saved.some(([, p]) => p.id === id && p.name === nameField), saved.map(([n]) => n).join(', '));
const attrs = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-ChildItem -LiteralPath '${lib}' -Force -Directory | ForEach-Object { $_.Name + '=' + $_.Attributes }) -join ';'`], { encoding: 'utf8' }).trim();
ok('보관용 폴더가 숨겨짐', !attrs || attrs.split(';').every((a) => !a.startsWith('.') || a.includes('Hidden')), attrs || '아직 없음');

const bad = logs.filter((l) => /pageerror|THREE\.WebGLProgram|shader|refused|blocked/i.test(l));
ok('셰이더와 화면 오류 없음', !bad.length, bad.slice(0, 3).join(' | '));
finish();
