// 프로젝터에 물리는 영상 입력(세션 동안만 유지). 영상/이미지 파일, 화면·창 캡처, 카메라.
import * as THREE from 'three';
import { desk } from '../desktop.js';
import { NDI } from '../nativeVideo.js';

/** 이번 실행 동안 열어 둔 소스 목록 — 에디터를 닫았다 열어도 유지된다 */
export const SOURCES = [];
const uid = () => Math.random().toString(36).slice(2, 10);
const listeners = new Set();
export const onSourcesChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const changed = () => listeners.forEach((fn) => fn());

export const getSource = (id) => SOURCES.find((s) => s.id === id) || null;

function add(src) { SOURCES.push(src); changed(); return src; }

function videoSource(kind, label, video, cleanup) {
  const texture = new THREE.VideoTexture(video);
  texture.colorSpace = THREE.SRGBColorSpace;
  // frame: 새 영상 프레임이 들어올 때마다 1씩 늘어난다. 엔진은 이 값이 바뀔 때만 화면을 다시 그린다
  // (영상이 멈춰 있거나 30fps면 3D 화면도 그만큼만 그림). 이 기능이 없는 브라우저는 frame을 두지 않아 매 프레임 그린다
  const src = add({
    id: uid(), kind, label, texture, live: true, video,
    size: () => [video.videoWidth || 16, video.videoHeight || 9],
    stop() { alive = false; try { video.pause(); } catch { /* noop */ } cleanup?.(); texture.dispose(); },
  });
  let alive = true;
  if (video.requestVideoFrameCallback) {
    src.frame = 0;
    const onFrame = () => { if (!alive) return; src.frame++; video.requestVideoFrameCallback(onFrame); };
    video.requestVideoFrameCallback(onFrame);
  }
  return src;
}

async function startVideo(video) {
  video.muted = true; video.playsInline = true; video.autoplay = true;
  const playing = video.play().catch(() => {});
  if (video.readyState < 1) {
    await new Promise((res, rej) => {
      video.addEventListener('loadedmetadata', res, { once: true });
      video.addEventListener('error', () => rej(new Error('video error')), { once: true });
      setTimeout(() => rej(new Error('video timeout')), 15000);
    });
  }
  await playing;
}

function pickFile(accept) {
  return new Promise((res) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept;
    input.onchange = () => res(input.files[0] || null);
    input.oncancel = () => res(null);
    input.click();
  });
}

/** kind: 'file' | 'screen' | 'camera'. 취소하면 null, 실패하면 예외 */
export async function openSource(kind) {
  if (kind === 'file') {
    const f = await pickFile('video/*,image/*');
    if (!f) return null;
    const url = URL.createObjectURL(f);
    const label = f.name.slice(0, 60);
    if (f.type.startsWith('image/')) {
      const img = new Image();
      img.src = url;
      try { await img.decode(); } catch (err) { URL.revokeObjectURL(url); throw err; }
      const texture = new THREE.Texture(img);
      texture.colorSpace = THREE.SRGBColorSpace; texture.needsUpdate = true;
      return add({ id: uid(), kind: 'image', label, texture, live: false, size: () => [img.naturalWidth, img.naturalHeight], stop() { URL.revokeObjectURL(url); texture.dispose(); } });
    }
    const video = document.createElement('video');
    video.loop = true; video.src = url;
    try { await startVideo(video); } catch (err) { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); throw err; }
    return videoSource('file', label, video, () => { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); });
  }
  const md = navigator.mediaDevices;
  if (kind === 'screen') {
    if (!md?.getDisplayMedia) throw new Error('unsupported');
    const stream = await md.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
    return streamSource('screen', stream, '화면 캡처');
  }
  if (kind === 'camera') {
    if (!md?.getUserMedia) throw new Error('unsupported');
    const [qw, qh] = inputQuality();
    const stream = await md.getUserMedia({ video: { width: { ideal: Math.max(1920, qw) }, height: { ideal: Math.max(1080, qh) } }, audio: false });
    return streamSource('camera', stream, '카메라');
  }
  throw new Error('unknown source');
}

async function streamSource(kind, stream, fallback) {
  const track = stream.getVideoTracks()[0];
  const video = document.createElement('video');
  video.srcObject = stream;
  try { await startVideo(video); } catch (err) { stream.getTracks().forEach((t) => t.stop()); throw err; }   // 실패하면 카메라·캡처를 바로 끈다
  const n = SOURCES.filter((s) => s.kind === kind).length + 1;
  const src = videoSource(kind, `${(track?.label || fallback).slice(0, 48)}${n > 1 ? ` #${n}` : ''}`, video, () => stream.getTracks().forEach((t) => t.stop()));
  // 사용자가 브라우저의 "공유 중지"를 누르면 목록에서도 뺀다
  track?.addEventListener('ended', () => closeSource(src.id));
  return src;
}

export function closeSource(id) {
  const i = SOURCES.findIndex((s) => s.id === id);
  if (i < 0) return;
  const [src] = SOURCES.splice(i, 1);
  src.stop();
  changed();
}

/** 맥·아이패드 앱: NDI 소스에 연결 */
export async function openNdi(name) {
  return nativeSource('ndi', name, await NDI.connect(name));
}
/** 맥 앱: Syphon 서버에 연결(id는 서버 UUID, label은 "앱 · 서버 이름") */
export async function openSyphon(id, label) {
  return nativeSource('syphon', label, await desk.syphonConnect(id));
}

/**
 * 네이티브 쪽(NDI 수신 스레드·Syphon 클라이언트)이 받은 최신 프레임을 가져와 텍스처에 올린다.
 * 프레임: [w][h][seq][형식] (u32 넷) + 픽셀. 형식 0 = RGBA, 1 = UYVY(2픽셀당 4바이트), 2 = BGRA.
 * 픽셀은 손대지 않고 그대로 올리고, RGB 변환·sRGB 해석은 아틀라스 셰이더(engine)가 한다(src.fmt).
 */
/** 화면 프레임 상한(60·30). 네이티브 입력은 그보다 자주 가져오지 않는다 */
let liveFps = 60;
export function setLiveFps(n) { liveFps = n === 30 ? 30 : 60; }

/** 머리글 [w][h][seq][형식](u32 넷) + 픽셀 */
function unpack(raw) {
  const buf = new Uint8Array(raw);
  const dv = new DataView(buf.buffer, buf.byteOffset, 16);
  return { w: dv.getUint32(0, true), h: dv.getUint32(4, true), seq: dv.getUint32(8, true), fmt: dv.getUint32(12, true), data: buf.subarray(16) };
}

function nativeSource(kind, name, rid) {
  const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  let seq = 0, alive = true, size = [16, 9], fails = 0;
  const src = add({ id: uid(), kind, label: name.slice(0, 60), texture, live: true, fmt: 0, frame: 0, size: () => size,
    stop() { alive = false; NDI.disconnect(rid).catch(() => {}); texture.dispose(); } });
  // 프레임 요청 하나가 끝내 돌아오지 않으면(앱 쪽 IPC가 막히는 경우) 펌프가 멈춘 채 영상이 정지한다.
  // 요청마다 번호를 매기고, 1.5초 안에 답이 없으면 그 요청은 버리고 새로 시작한다.
  let ticket = 0;
  const pump = async () => {
    if (!alive) return;
    const my = ++ticket;
    const watchdog = setTimeout(() => { if (alive && my === ticket) pump(); }, 1500);
    try {
      const raw = await NDI.frame(rid, seq);
      if (my !== ticket || !alive) return;   // 늦게 온 답: 이미 다음 요청이 돌고 있다
      const { w, h, fmt, seq: got, data: px } = 'w' in raw ? raw : unpack(raw);   // 윈도우 공유 메모리는 이미 나뉘어 온다
      seq = got;
      const tw = fmt === 1 ? w / 2 : w;   // UYVY는 텍셀 하나에 두 픽셀
      if (w && h && Number.isInteger(tw) && px.length >= tw * h * 4) {
        const data = px.subarray(0, tw * h * 4);
        if (texture.image.width !== tw || texture.image.height !== h) { texture.dispose(); texture.image = { data, width: tw, height: h }; } else texture.image.data = data;
        // UYVY는 짝·홀 픽셀을 셰이더에서 골라야 해 가까운 텍셀만 읽는다
        const filter = fmt === 1 ? THREE.NearestFilter : THREE.LinearFilter;
        if (texture.minFilter !== filter) texture.minFilter = texture.magFilter = filter;
        texture.needsUpdate = true;
        size = [w, h];
        src.fmt = fmt;
        src.frame++;
      }
      fails = 0;
    } catch (err) {
      if (my !== ticket) return;
      if (String(err).includes('closed') || ++fails > 20) { clearTimeout(watchdog); closeSource(src.id); return; }   // 송출이 끊기면 소스를 닫는다
    } finally { if (my === ticket) clearTimeout(watchdog); }
    // 창이 가려져 있으면 아무도 안 보므로 큰 프레임 복사를 1초에 두 번으로 줄인다(연결은 유지).
    // 화면이 1초에 30번까지만 그려질 때(프레임 30을 골랐거나 다른 앱이 앞에 있을 때)는 그보다 자주 가져와도 버려지므로 33ms 간격으로
    if (my === ticket) setTimeout(pump, document.hidden ? 500 : liveFps === 30 || !document.hasFocus() ? 33 : 16);
  };
  pump();
  return src;
}

// ── 입력 화질 (기기별 설정) ─────────────────────────────
// 프로젝터 한 대에 들어가는 영상의 최대 크기 [가로, 세로]. 소스가 더 크면 비율을 지키며 이 안에 들어가게 줄인다.
// LED처럼 비율이 특이한 화면은 직접 입력(가로·세로 픽셀)으로 맞춘다.
export const INPUT_QUALITIES = [[1280, 720, '720p (가벼움)'], [1920, 1080, '1080p'], [1920, 1200, '1920×1200 (WUXGA)'], [2560, 1600, '2560×1600'], [3840, 2160, '4K (무거움)']];
export const INPUT_SIDE = [160, 7680];   // 직접 입력할 때 한 변의 범위
const Q_KEY = 'onesim.inputQuality';
const clampSide = (v) => Math.round(Math.min(INPUT_SIDE[1], Math.max(INPUT_SIDE[0], +v || 0)));
/** 저장된 값 → [가로, 세로]. 예전 버전은 가로 픽셀 숫자 하나(16:9)로 저장했다 */
export function inputQuality() {
  let raw = null;
  try { raw = localStorage.getItem(Q_KEY); } catch { /* 저장소 사용 불가 */ }
  const m = /^(\d+)x(\d+)$/.exec(raw || '');
  if (m) return [clampSide(m[1]), clampSide(m[2])];
  const w = +raw;
  const old = INPUT_QUALITIES.find(([qw, qh]) => qw === w && qh === Math.round(w * 9 / 16));
  return old ? [old[0], old[1]] : [1920, 1080];
}
export const isPresetQuality = ([w, h]) => INPUT_QUALITIES.some(([qw, qh]) => qw === w && qh === h);
export function setInputQuality(w, h) {
  w = clampSide(w); h = clampSide(h);
  try { localStorage.setItem(Q_KEY, `${w}x${h}`); } catch { /* 무시 */ }
  NDI?.quality(w, h).catch(() => {});
  return [w, h];
}
if (NDI) { const [w, h] = inputQuality(); NDI.quality(w, h).catch(() => {}); }
