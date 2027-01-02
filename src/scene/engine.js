import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { TOUCH } from '../platform.js';
import { Post, GFX, TONE } from './post.js';

const SUN_DIR = new THREE.Vector3(0.35, 0.9, 0.45).normalize();   // 셰이더의 작업등 방향과 같아야 한다
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { MAX_PROJECTORS, MAX_BOUNCE, MAX_LBOUNCE, MODES, createSharedUniforms, createSurfaceMaterial, createPatternTexture } from './surfaceMaterial.js';
import { buildSampleBuilding } from './sample.js';
import { buildVenue, buildVenuePeople } from './venues.js';
import { buildSpider, buildHang, bodyDims } from './mount.js';
import { FlyNav } from './nav.js';
import { getModel, getLens, setCustomModels, zoomFactor, ageFactor, PIC_MODES, PIC_MODE_DEFAULT, EDGE_DEFAULT } from '../data/projectors.js';
import { idbGet } from '../store.js';
import { inputQuality } from './sources.js';
import { MATERIALS, materialTexture } from './materials.js';
import { buildActor, LOOKS } from './actor.js';
import { resizeKind, resizeBlocked, resized } from './resize.js';
import { loadPerson, buildPerson, buildCrowd } from './people.js';
import { screenProps } from './screens.js';
import { MAX_LIGHTS, LIGHT_ROWS, LIGHT_SHADOW, LIGHT_NEAR, LIGHT_FAR, EXPOSURE, WHITE_LUX, WORK_LUX, CONTRAST, GOBO_INDEX, GOBO_PASS, candela, candelaTrue, coneOf, whiteScale, buildFixture, buildBeam } from './lights.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const NEAR = 0.1, FAR = 400, DEPTH_SIZE = 2048, SCRIM_SIZE = 1024;
const D2R = Math.PI / 180;
// 렌더 주기: 최대 60fps(앱이 뒤에 있으면 30fps), 입력 영상은 새 프레임이 왔을 때만(앱이 뒤에 있으면 최대 30fps), 아무 변화가 없으면 멈춤
const FRAME_MS = 1000 / 60, LIVE_FPS = 30, BOUNCE_MS = 130;
// 아무 변화가 없으면 rAF 자체를 멈추고(잠듦) 1/4초마다 가볍게 확인만 한다. 마지막 변화 뒤 SETTLE_MS 동안은
// 비동기로 늦게 끝나는 일(텍스처·모형 로딩 등)을 받아 주려고 1초에 한 번 확인 삼아 그린다
const SETTLE_MS = 8000, SAFETY_MS = 1000, POLL_MS = 250;
const lumOf = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** 텍스처의 평균색(선형). 재질 반사율을 무늬와 상관없이 정한 값으로 맞추고, 튀는 빛의 색을 구할 때 쓴다 */
function texAvg(t) {
  if (!t?.image) return null;
  if (t.userData.avg) return t.userData.avg;
  const avg = new THREE.Color(0.5, 0.5, 0.5);
  try {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(t.image, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data, px = new THREE.Color(); let n = 0; avg.setRGB(0, 0, 0);
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; if (!a) continue; px.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); avg.r += px.r * a; avg.g += px.g * a; avg.b += px.b * a; n += a; }
    if (n) avg.multiplyScalar(1 / n); else avg.setRGB(0.5, 0.5, 0.5);
  } catch { avg.setRGB(0.5, 0.5, 0.5); }
  return (t.userData.avg = avg);
}
/** 표면의 평균 반사색(0..1). 셰이더의 rho와 같은 값(무늬는 평균으로) */
export function rhoOf(mt) {
  const u = mt?.uniforms; if (!u?.uRho) return new THREE.Color(0.5, 0.5, 0.5);
  const c = u.uBase.value.clone(), a = u.uUseMap.value ? texAvg(u.uMap.value) : null;
  if (a) c.multiply(a);
  c.multiplyScalar(u.uRho.value * (1 - 0.5 * u.uMetal.value));
  return c.setRGB(Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b));
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4(), _n3 = new THREE.Matrix3();

/** 13점 측정 위치(화면 정규좌표, v는 위쪽이 1): 3×3 구역 중심 9점 + 모서리 4점 */
export const SAMPLE_UV = (() => {
  const pts = [];
  for (const v of [5 / 6, 1 / 2, 1 / 6]) for (const u of [1 / 6, 1 / 2, 5 / 6]) pts.push([u, v]);
  for (const [u, v] of [[0.05, 0.95], [0.95, 0.95], [0.05, 0.05], [0.95, 0.05]]) pts.push([u, v]);
  return pts;
})();

/** 퀵 코너: 영상 uv(0..1) → 패널 uv 사영 변환. q = [BL, BR, TR, TL]의 패널 uv 좌표 8개 */
export const QC_DEFAULT = [0, 0, 1, 0, 1, 1, 0, 1];
export function warpOf(q) {
  if (!Array.isArray(q) || q.length !== 8 || q.every((v, i) => Math.abs(v - QC_DEFAULT[i]) < 1e-5)) return null;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < 1e-9) return null;
  const g = (sx * dy2 - dx2 * sy) / den, hh = (dx1 * sy - sx * dy1) / den;
  const fwd = new THREE.Matrix3().set(x1 - x0 + g * x1, x3 - x0 + hh * x3, x0, y1 - y0 + g * y1, y3 - y0 + hh * y3, y0, g, hh, 1);
  const inv = fwd.clone().invert();
  const area = 0.5 * Math.abs((x0 * y1 - x1 * y0) + (x1 * y2 - x2 * y1) + (x2 * y3 - x3 * y2) + (x3 * y0 - x0 * y3));
  const len = (a, b, c, d) => Math.hypot(c - a, d - b);
  return { fwd, inv, area, q,
    w: (len(x0, y0, x1, y1) + len(x3, y3, x2, y2)) / 2,      // 패널 폭 대비 평균 영상 폭(픽셀 비)
    h: (len(x0, y0, x3, y3) + len(x1, y1, x2, y2)) / 2 };
}
export function warpApply(m, u, v) {
  const e = m.elements, w = e[2] * u + e[5] * v + e[8];
  return [(e[0] * u + e[3] * v + e[6]) / w, (e[1] * u + e[4] * v + e[7]) / w];
}

/**
 * 고게인 스크린의 각도 분포 지수 n: 게인(θ) = G·cosⁿθ. 반게인 각도(게인이 정면의 절반이 되는 각)를 넣었으면 그 값으로,
 * 없으면 빛을 더 만들지도 버리지도 않는다고 보고(반구 적분 = 무광 흰 면) n = 2(G − 1)로 근사한다. 게인 1 이하는 각도와 무관(무광)
 */
export function gainExponent(o) {
  const G = o?.gain ?? 1;
  if (!(G > 1)) return 0;
  if (o.halfGain > 0 && o.halfGain < 89) return Math.log(0.5) / Math.log(Math.cos(o.halfGain * D2R));
  return 2 * (G - 1);
}
export const halfGainOf = (o) => { const n = gainExponent(o); return n > 0 ? Math.acos(0.5 ** (1 / n)) / D2R : 90; };

/**
 * 눈금용 최대값: 빛을 받은 넓이의 2%보다 작은 밝은 점(렌즈 바로 앞 막 아랫단 등)은 빼고 고른다. samples = [조도, 넓이][]
 * 그 점 때문에 눈금이 수십 배로 뛰면 정작 봐야 할 스크린이 전부 어두운 색이 된다
 */
export function areaPeak(samples) {
  const s = [...samples].sort((a, b) => b[0] - a[0]), sum = s.reduce((a, x) => a + x[1], 0);
  let acc = 0;
  for (const [v, w] of s) { acc += w; if (acc > sum * 0.02) return v; }
  return s[0]?.[0] || 0;
}

export function optics(p) {
  const model = getModel(p.modelId);
  const lens = getLens(model, p.lensId);
  const aspect = model.res[0] / model.res[1];
  const W = 1 / p.tr, H = W / aspect;               // 1m 거리에서의 화면 폭/높이
  const flip = p.mount?.type === 'ceiling' ? -1 : 1;  // 천장 설치 = 본체 상하 반전 → 시프트·오프셋 방향 반대
  const loss = { zoom: zoomFactor(lens, p.tr), mode: (PIC_MODES[p.picMode] || PIC_MODES[PIC_MODE_DEFAULT]).k, age: ageFactor(p.hours) };
  const calib = p.calib > 0 ? p.calib : 1;   // 현장에서 잰 조도에 맞춘 보정(없으면 1)
  const flux = model.lumens * (p.brightness / 100) * loss.zoom * loss.mode * loss.age * calib;
  const cx = (p.shiftH / 100) * W, cy = flip * (p.shiftV / 100) * H;
  return { model, lens, aspect, W, H, cx, cy, ax: -2 * cx / W, ay: -2 * cy / H, flux, loss, calib, warp: warpOf(p.qc), black: 1 / (p.contrast > 0 ? p.contrast : CONTRAST), edge: (p.edge ?? EDGE_DEFAULT) / 100, wx: (aspect * aspect) / (1 + aspect * aspect) };
}

/**
 * 아틀라스에 맥 앱 입력(NDI·Syphon)을 그리는 재질. 앱이 넘긴 픽셀을 그대로 올린 텍스처를 읽어
 * 형식에 맞게 RGB로 바꾸고 sRGB를 선형으로 풀어 낸다(일반 입력은 MeshBasicMaterial + sRGB 텍스처가 같은 일을 한다).
 *  fmt 0 RGBA, 1 UYVY(BT.709, 제한 범위 16–235: 텍셀 하나 = U Y0 V Y1), 2 BGRA
 */
function nativeInputMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, fmt: { value: 0 }, texW: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D map; uniform int fmt; uniform float texW;
      varying vec2 vUv;
      vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
      void main() {
        vec3 c;
        if (fmt == 1) {
          float px = vUv.x * texW * 2.0;                 // 원본 픽셀 좌표
          float t = floor(px * 0.5);                     // 그 픽셀이 든 텍셀(두 픽셀 묶음)
          vec4 s = texture2D(map, vec2((t + 0.5) / texW, vUv.y));
          float y = fract(px * 0.5) < 0.5 ? s.g : s.a;   // U Y0 V Y1
          float Y = 1.1644 * (y - 0.0627), U = s.r - 0.5, V = s.b - 0.5;
          c = clamp(vec3(Y + 1.7927 * V, Y - 0.2132 * U - 0.5329 * V, Y + 2.1124 * U), 0.0, 1.0);
        } else {
          vec4 s = texture2D(map, vUv);
          c = fmt == 2 ? s.bgr : s.rgb;
        }
        gl_FragColor = vec4(toLinear(c), 1.0);
      }`,
    toneMapped: false,
  });
}

export class Engine {
  constructor(container, cb = {}) {
    this.container = container;
    this.cb = cb;
    this.readOnly = !!cb.readOnly;
    this.project = null;
    this.rigs = new Map();     // projectorId → rig
    this.objs = new Map();     // objectId → group
    this.selection = null;
    this.lens = { id: null, expanded: false };
    this.stats = { points: new Map(), max: 0, peak: 0, avg: 0, min: 0 };
    this.dirty = true;
    this.statsTimer = null;
    this.aimPick = false;

    // preserveDrawingBuffer는 끈다: 맥(애플 GPU)에서 매 프레임 화면 버퍼를 통째로 복사하게 만든다.
    // 스크린샷·썸네일은 _render() 바로 뒤 같은 작업 안에서 캔버스를 읽으므로 없어도 된다.
    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.autoClear = false;
    this.gfx = 'off';
    container.appendChild(renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x15171b);
    this.surfaceRoot = new THREE.Group();
    this.rigRoot = new THREE.Group();
    this.helperRoot = new THREE.Group();
    this.lightRoot = new THREE.Group();   // 조명 기구
    this.beamRoot = new THREE.Group();    // 빛기둥
    this.lamps = new Map();               // lightId → { group, cam, beam, fixture }
    this.scene.add(this.surfaceRoot, this.rigRoot, this.helperRoot, this.lightRoot, this.beamRoot);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(6, 12, 8);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x5a5f68, 1.5), sun);  // 프로젝터 본체·행잉 리그용 조명
    const grid = new THREE.GridHelper(200, 100, 0x3a3f48, 0x24272d);
    grid.position.y = -0.012;
    this.helperRoot.add(grid);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
    this.camera.position.set(22, 16, 38);
    this.orbit = new OrbitControls(this.camera, renderer.domElement);
    this.orbit.target.set(0, 5, 0);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.12;
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    this.navMode = 'orbit';
    this.fly = new FlyNav(this.camera, renderer.domElement, {
      getTarget: () => this.orbit.target,
      setTarget: (v) => this.orbit.target.copy(v),
      canStart: (e) => !this.dragging && !this.aimPick && !(e.button === 0 && !e.altKey && this.gizmo?.axis),
      onSpeed: (v) => this.cb.onSpeed?.(v),
    });
    this._clock = performance.now();

    this.shared = createSharedUniforms();
    // 투사 화면 아틀라스: 프로젝터마다 한 칸(4×2). 기본은 테스트 패턴, 입력 영상이 물리면 그 영상
    this.patternTex = createPatternTexture();
    this.atlas = this._makeAtlas(inputQuality());
    this.atlasScene = new THREE.Scene();
    this.atlasScene.background = new THREE.Color(0x000000);
    this.atlasCam = new THREE.OrthographicCamera(0, 4, 2, 0, -1, 1);
    this.atlasQuads = Array.from({ length: MAX_PROJECTORS }, (_, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.patternTex, toneMapped: false }));
      m.userData.basic = m.material;
      m.userData.native = nativeInputMaterial();
      m.position.set((i % 4) + 0.5, Math.floor(i / 4) + 0.5, 0);
      this.atlasScene.add(m);
      return m;
    });
    this.contents = new Map();   // projectorId → 입력 소스({ texture, size(), live })
    this.atlasDirty = true;
    this.shared.uPattern.value = this.atlas.texture;
    this.depthMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.depthTargets = [];
    this.raycaster = new THREE.Raycaster();
    this.raycaster.firstHitOnly = false;

    if (!this.readOnly) {
      this.gizmo = new TransformControls(this.camera, renderer.domElement);
      this.gizmo.setSize(TOUCH ? 1.25 : 0.9);   // 손가락으로 잡기 쉽게
      this.gizmoHelper = this.gizmo.getHelper();
      this.scene.add(this.gizmoHelper);
      this.gizmo.addEventListener('dragging-changed', (e) => {
        this._syncNav(e.value);
        this.dragging = e.value;
        if (e.value) this._resizeStart(); else { this._resizeEnd(); this.cb.onCommit?.(); }
      });
      // 가운데 손잡이(전체 크기)는 끈 거리로 배율을 정하므로 포인터 위치를 기억한다. 기즈모보다 먼저 받도록 capture
      this._ptr = [0, 0];
      const ptr = (e) => { this._ptr = [e.clientX, e.clientY]; };
      renderer.domElement.addEventListener('pointerdown', ptr, true);
      renderer.domElement.addEventListener('pointermove', ptr, true);
      this.gizmo.addEventListener('objectChange', () => this._gizmoChanged());
    }

    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'vp-labels';
    container.appendChild(this.labelLayer);
    this.labels = [];

    this._bindPointer();
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
    this._bindWake();
    this._raf = requestAnimationFrame(this._tick);
  }

  // ── 프로젝트 → 씬 ──────────────────────────────────────
  async setProject(project) {
    this.project = project;
    this._forgetShadows();
    setCustomModels(project.customModels);
    for (const g of this.objs.values()) this._disposeObj(g);
    for (const r of this.rigs.values()) { this.rigRoot.remove(r.group); if (r.hang) this.rigRoot.remove(r.hang); }
    for (const id of [...this.lamps.keys()]) this._dropLamp(id);
    this.objs.clear(); this.rigs.clear();
    await Promise.all(project.objects.map((o) => this.syncObject(o.id)));
    for (const p of project.projectors) this.syncProjector(p.id);
    for (const l of project.lights || []) this.syncLight(l.id);
    this.applySettings();
    this._drawMeasures();
    this.invalidate();
  }

  mat = (color, map, opt) => createSurfaceMaterial(this.shared, color, map, opt);

  /** 프레임 상한(60 또는 30). 30이면 시점 이동·씬 재생·입력 영상 모두 1초에 30번까지만 그린다(화질은 그대로) */
  setFpsCap(n) { this.fpsCap = n === 30 ? 30 : 60; this.requestRender(); }

  /** 화질: off(예전 화면) · low · mid · high */
  setGfx(k) {
    const q = GFX[k] ? k : 'off', g = GFX[q];
    this.gfx = q;
    this.shared.uPbr.value = g.pbr; this.shared.uTaps.value = g.taps; this.shared.uSoftR.value = g.soft;
    if (!g.post) { this.post?.dispose(); }
    else if (!this.post) this.post = new Post(this.renderer, this.scene, this.camera, () => [this.helperRoot, this.beamRoot, this.gizmoHelper]);
    this._forgetShadows();
    this.resize();
    this.invalidate();
  }
  /** 본 화면 그리기. 사실적 화면은 배치·투사 화면·무대 뷰에만 쓰고 측정 화면(히트맵 등)은 항상 그대로 그린다 */
  _draw() {
    const r = this.renderer, g = GFX[this.gfx], m = this.shared.uMode.value;
    const fx = g.pbr && (m < 2 || m === 6);
    // 실제 밝기는 밝은 곳을 누르지 않는다(누르면 밝기 비율이 틀어진다)
    const tone = fx && !this.shared.uReal.value.x ? TONE : THREE.NoToneMapping;
    if (r.toneMapping !== tone) r.toneMapping = tone;
    if (fx && g.post && this.post) {
      const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
      try { this.post.render(g, w, h, r.getPixelRatio()); r.setViewport(0, 0, w, h); return; }
      catch (e) { console.warn('후처리를 쓸 수 없어 끕니다', e); this.post.dispose(); this.post = null; }
    }
    r.render(this.scene, this.camera);
  }

  async syncObject(id) {
    const o = this.project.objects.find((x) => x.id === id);
    let g = this.objs.get(id);
    if (!o) { if (g) { this._disposeObj(g); this.objs.delete(id); } this.invalidate(); return; }
    const sig = JSON.stringify([o.type, o.size, o.modelKey, o.color, o.venue, o.material, o.pose, o.look, o.screen]);
    if (!g || g.userData.sig !== sig) {
      const reattach = this.gizmo && this.selection?.kind === 'object' && this.selection.id === id;
      if (reattach) this.gizmo.detach();   // 다시 만드는 동안 사라진 그룹을 잡고 있지 않게
      if (g) this._disposeObj(g);
      g = new THREE.Group();
      g.userData = { objId: id, sig };
      this.objs.set(id, g);
      this.surfaceRoot.add(g);
      await this._buildObject(o, g);
      g.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundsTree(); m.userData.objId = id; } });
      this._geoVer = (this._geoVer || 0) + 1;   // 새로 만든 메시: 깊이·그림자 지도를 다시 그려야 한다
      // 크기 변경 등으로 다시 만든 경우 기즈모를 새 그룹에 다시 붙인다
      if (reattach && this.selection?.kind === 'object' && this.selection.id === id && this.objs.get(id) === g) this.gizmo.attach(g);
    }
    g.position.fromArray(o.pos);
    g.rotation.set(o.rot[0] * D2R, o.rot[1] * D2R, o.rot[2] * D2R, 'YXZ');
    g.scale.setScalar(o.scale || 1);
    g.visible = o.visible !== false;
    // 스크린 종류(판·천·샤막): 앞뒤 밝기 배율과 비침. 투과하는 면은 프로젝터 깊이 지도에서 빼고 따로 그린다
    const sp = ['plane', 'box', 'model'].includes(o.type) ? screenProps(o) : screenProps(null);
    g.userData.pass = sp.pass; g.userData.see = sp.see;
    g.traverse((m) => {
      if (!m.isMesh) return;
      for (const mt of [].concat(m.material)) {
        if (!mt.uniforms?.uScr) continue;
        mt.uniforms.uScr.value.set(sp.front, sp.back);
        mt.uniforms.uGain.value.set(o.gain ?? 1, gainExponent(o));
        this._setRho(o, mt);
        if (mt.userData.op0 == null) mt.userData.op0 = mt.uniforms.uOpacity.value;
        const op = mt.userData.op0 * (1 - 0.85 * sp.see), blend = op < 1;
        mt.uniforms.uOpacity.value = op;
        if (mt.transparent !== blend) { mt.transparent = blend; mt.depthWrite = !blend; mt.needsUpdate = true; }
      }
    });
    if (g.userData.tri) g.traverse((m) => { if (m.isMesh) for (const mt of [].concat(m.material)) mt.uniforms.uTri.value = g.userData.tri; });
    this.invalidate();
  }

  /**
   * 실제 밝기의 반사율 배율. 우선순위: 직접 넣은 반사율 → 임시 재질의 값 → 1 이하 게인 → 표면색 그대로.
   * 재질에서 색을 따로 골랐으면 재질 기본색과의 밝기 차이만큼 반사율도 달라진다.
   */
  _setRho(o, mt) {
    const u = mt.uniforms, M = o.material ? MATERIALS[o.material] : null, avg = u.uUseMap.value ? texAvg(u.uMap.value) : null;
    const base = u.uBase.value.clone(); if (avg) base.multiply(avg);
    const own = Math.max(lumOf(base), 1e-3), ownGain = typeof o.gain === 'number' && o.gain <= 1 && o.gain !== M?.gain;
    let k = 1;
    if (o.refl > 0) k = o.refl / own;
    else if (ownGain) k = ['plane', 'box'].includes(o.type) ? o.gain / own : o.gain;
    else if (M) k = M.reflect / Math.max(lumOf(new THREE.Color(M.color)) * (avg ? lumOf(avg) : 1), 1e-3);
    u.uRho.value = k;
  }

  async _buildObject(o, g) {
    const color = o.color ? new THREE.Color(o.color).getHex() : undefined;
    // 재질 프리셋: 색·반사율·무늬를 한 번에. 색을 따로 고르면 그 색이 프리셋 색을 덮는다
    const M = o.material ? MATERIALS[o.material] : null;
    if (M?.tex) g.userData.tri = 1 / M.tile;   // 무늬는 오브젝트 좌표(m) 기준으로 반복
    const surf = (fallback, map) => (M
      ? this.mat(color ?? new THREE.Color(M.color).getHex(), materialTexture(M.tex), { reflect: M.reflect, tri: M.tex ? 1 / M.tile : 0, rough: M.rough ?? 0.8, metal: M.metal ?? 0 })
      : this.mat(color ?? fallback, map));
    if (o.type === 'actor') {
      // 사람 모델 파일이 있으면 그것으로, 받을 수 없으면(단일 HTML · 오프라인 첫 실행) 코드 마네킹으로
      const L = LOOKS.find((x) => x.id === o.look) || LOOKS[0], cloth = o.color || L.tint || null;
      const person = await loadPerson(L.model);
      g.add(person ? buildPerson(person, this.mat, { pose: o.pose, nominal: L.body === 'f' ? 1.64 : 1.72, cloth })
        : buildActor(this.mat, { pose: o.pose, look: o.look, cloth: o.color || null }));
    } else if (o.type === 'ground') {
      const [w, d] = o.size || [80, 80];
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), surf(0x5d6068));
      m.position.y = -0.1;
      m.userData.ground = true;   // 작업등 그림자 범위를 잡을 때는 뺀다
      g.add(m);
    } else if (o.type === 'sample-building') {
      g.add(buildSampleBuilding(this.mat));
    } else if (o.type === 'venue') {
      // 극장의 낭독자·연주자는 사람 모델로(받을 수 없으면 상자 모형)
      g.add((await buildVenuePeople(o.venue, this.mat, loadPerson, buildCrowd)) || buildVenue(o.venue, this.mat));
    } else if (o.type === 'box') {
      const [w, h, d] = o.size || [4, 3, 4];
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), surf(0xa4a7ad));
      m.position.y = h / 2;
      g.add(m);
    } else if (o.type === 'plane') {
      const [w, h] = o.size || [8, 4.5];
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), surf(0xd8d8d4));
      m.position.y = h / 2;
      g.add(m);
    } else if (o.type === 'image') {
      // 평면도: 바닥에 눕힌 이미지. 폭은 o.size[0](m), 깊이는 o.size[1]
      const file = await idbGet(o.modelKey);
      if (!file) { g.userData.missing = true; return; }
      try {
        const bmp = await createImageBitmap(new Blob([file.data]), { imageOrientation: 'flipY' });
        const tex = new THREE.Texture(bmp);
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
        g.userData.rawSize = [bmp.width, bmp.height];
        const [w, d] = o.size || [20, 15];
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.mat(0xffffff, tex));
        m.rotation.x = -Math.PI / 2;
        m.position.y = 0.012;
        g.add(m);
      } catch (err) {
        console.error('이미지 로드 실패', err);
        g.userData.missing = true;
      }
    } else if (o.type === 'model') {
      const file = await idbGet(o.modelKey);
      if (!file) {
        g.userData.missing = true;
        return;
      }
      try {
        // 함께 가져온 파일(.mtl, .bin, 텍스처)은 파일 이름으로 찾아 연결한다.
        // 그 밖의 주소(외부 URL 포함)는 불러오지 않는다.
        const urls = new Map();
        const base = (u) => decodeURIComponent(String(u).split(/[?#]/)[0]).split(/[\\/]/).pop().toLowerCase();
        for (const x of file.extras || []) urls.set(x.name.toLowerCase(), URL.createObjectURL(new Blob([x.data])));
        g.userData.urls = [...urls.values()];
        const mgr = new THREE.LoadingManager();
        mgr.setURLModifier((url) => (/^(data:|blob:)/i.test(url) ? url : urls.get(base(url)) || 'data:,'));
        let root;
        if (/\.obj$/i.test(file.name)) {
          const text = new TextDecoder().decode(file.data);
          const loader = new OBJLoader(mgr);
          const want = (text.match(/^mtllib\s+(.+)$/m) || [])[1];
          const mtl = (file.extras || []).find((x) => want && x.name.toLowerCase() === base(want.trim()))
            || (file.extras || []).find((x) => /\.mtl$/i.test(x.name));
          if (mtl) {
            const mats = new MTLLoader(mgr).parse(new TextDecoder().decode(mtl.data), '');
            mats.preload();
            loader.setMaterials(mats);
          }
          root = loader.parse(text);
        } else if (/\.fbx$/i.test(file.name)) root = new FBXLoader(mgr).parse(file.data.slice(0), '');
        else root = (await new GLTFLoader(mgr).parseAsync(file.data.slice(0), '')).scene;
        root.updateMatrixWorld(true);
        const holder = new THREE.Group();
        const convert = (src) => {
          const c = src?.color ? src.color.getHex() : 0x9a9da3;
          const map = src?.map || null;
          if (M) return surf(c);
          // 물리 기반 재질 값: GLB는 거칠기·금속을 그대로, FBX·OBJ(퐁 재질)는 광택 값에서 어림한다
          const std = src?.isMeshStandardMaterial;
          const op = src?.opacity ?? 1;
          const em = src?.emissive ? src.emissive.clone().multiplyScalar(src.emissiveIntensity ?? 1) : null;
          const opt = {
            rough: std ? src.roughness : src?.shininess != null ? Math.min(1, Math.max(0.15, Math.sqrt(2 / (src.shininess + 2)))) : 0.8,
            metal: std ? src.metalness : 0,
            normalMap: src?.normalMap || null, normalScale: src?.normalScale?.x ?? 1,
            orm: std ? (src.roughnessMap || src.metalnessMap || null) : null,
            emissive: em && (em.r + em.g + em.b > 0) ? em.getHex() : 0, emissiveMap: src?.emissiveMap || null,
            // 투명: 불투명도가 낮으면 반투명(유리), 텍스처 알파만 있으면 컷아웃(머리카락·잎·망사)
            cut: map ? (src.alphaTest || (src.transparent && op >= 1 ? 0.35 : 0)) : 0,
            opacity: src?.transparent && op < 1 ? op : 1,
          };
          if (em && opt.emissive && Math.max(em.r, em.g, em.b) > 1) opt.emissive = em;
          // 텍스처가 있는데 기본색이 검정이면 텍스처가 보이도록 흰색으로
          return this.mat(color ?? (map && c === 0 ? 0xffffff : c), map, opt);
        };
        root.traverse((m) => {
          if (!m.isMesh || !m.geometry?.attributes?.position) return;
          const geo = m.geometry.clone();
          geo.applyMatrix4(m.matrixWorld);
          if (!geo.attributes.normal) geo.computeVertexNormals();
          for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
          holder.add(new THREE.Mesh(geo, Array.isArray(m.material) ? m.material.map(convert) : convert(m.material)));
        });
        const box = new THREE.Box3().setFromObject(holder);
        if (!box.isEmpty()) {
          const c = box.getCenter(new THREE.Vector3());
          holder.position.set(-c.x, -box.min.y, -c.z); // 바닥에 놓고 XZ 중심 정렬
          g.userData.rawSize = box.getSize(new THREE.Vector3()).toArray();
        }
        g.add(holder);
      } catch (err) {
        console.error('모델 로드 실패', err);
        g.userData.missing = true;
      }
    }
  }

  _disposeObj(g) {
    g.traverse((m) => {
      if (!m.isMesh) return;
      m.geometry.disposeBoundsTree?.(); m.geometry.dispose();
      for (const mt of [].concat(m.material)) { if (mt.uniforms?.uUseMap?.value && !mt.uniforms.uMap.value.userData?.shared) mt.uniforms.uMap.value.dispose?.(); mt.dispose(); }
    });
    for (const u of g.userData.urls || []) URL.revokeObjectURL(u);
    this.surfaceRoot.remove(g);
  }

  syncProjector(id) {
    const p = this.project.projectors.find((x) => x.id === id);
    let rig = this.rigs.get(id);
    if (!p) {
      if (rig) { this.rigRoot.remove(rig.group); if (rig.hang) this.rigRoot.remove(rig.hang); this.rigs.delete(id); }
      if (this.lens.id === id) this.lens.id = null;
      this.invalidate();
      return;
    }
    if (!rig) {
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      const cam = new THREE.PerspectiveCamera();
      const frustum = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }));
      frustum.frustumCulled = false;
      group.add(cam, frustum);
      this.rigRoot.add(group);
      rig = { id, group, cam, frustum };
      this.rigs.set(id, rig);
    }
    const model = getModel(p.modelId);
    const ceiling = p.mount?.type === 'ceiling';
    const sig = JSON.stringify([model.id, ceiling, ceiling && p.mount.pole, model.custom && [model.dims, model.weightKg]]);
    if (rig.sig !== sig) {
      // 본체(모델별 크기) + 천장 행잉 리그 재생성
      for (const old of [rig.body, rig.hang]) if (old) { old.parent?.remove(old); old.traverse((m) => m.geometry?.dispose()); }
      const [bw, bh, bd] = bodyDims(model);
      const body = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), new THREE.MeshLambertMaterial({ color: 0x3a3f47 }));
      box.position.z = bd / 2;
      rig.lensM = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const lr = Math.min(bh * 0.42, 0.11);
      const lensMesh = new THREE.Mesh(new THREE.CylinderGeometry(lr, lr * 1.12, Math.min(0.16, bd * 0.3), 22), rig.lensM);
      lensMesh.rotation.x = Math.PI / 2; lensMesh.position.z = -Math.min(0.16, bd * 0.3) / 2 + 0.01;
      rig.edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color: 0xffffff }));
      rig.edges.position.copy(box.position);
      body.add(box, lensMesh, rig.edges);
      rig.bodyBox = box;
      rig.hang = null; rig.pivot = null;
      if (ceiling) {
        const spider = buildSpider(bw, bd);
        spider.position.set(0, bh / 2, bd / 2);
        body.add(spider);
        rig.pivot = new THREE.Vector3(0, bh / 2 + spider.userData.pivotY, bd / 2);
        rig.hang = buildHang(p.mount.pole);
        rig.hang.traverse((m) => { m.userData.projId = id; });
        this.rigRoot.add(rig.hang);
      }
      body.traverse((m) => { m.userData.projId = id; });
      rig.group.add(body);
      rig.body = body; rig.sig = sig;
    }
    rig.group.position.fromArray(p.pos);
    rig.group.rotation.set(p.rot[0] * D2R, p.rot[1] * D2R, p.rot[2] * D2R, 'YXZ');
    rig.group.visible = p.visible !== false;
    this._placeHang(rig, p);
    rig.lensM.color.set(p.color); rig.edges.material.color.set(p.color); rig.frustum.material.color.set(p.color);
    const o = optics(p);
    rig.o = o;
    rig.cam.projectionMatrix.makePerspective(
      (o.cx - o.W / 2) * NEAR, (o.cx + o.W / 2) * NEAR, (o.cy + o.H / 2) * NEAR, (o.cy - o.H / 2) * NEAR, NEAR, FAR);
    rig.cam.projectionMatrixInverse.copy(rig.cam.projectionMatrix).invert();
    this.invalidate();
  }

  /** 행잉 봉은 프로젝터가 기울어도 수직을 유지하고 팬(좌우 회전)만 따라간다 */
  _placeHang(rig, p) {
    if (!rig.hang) return;
    rig.group.updateMatrixWorld(true);
    rig.hang.position.copy(rig.pivot).applyMatrix4(rig.group.matrixWorld);
    rig.hang.rotation.set(0, rig.group.rotation.y, 0);
    rig.hang.visible = p.visible !== false;
    rig.ceilingY = rig.hang.position.y + rig.hang.userData.topY;
  }

  // ── 조명 ──────────────────────────────────────────────
  syncLight(id) {
    const l = (this.project.lights || []).find((x) => x.id === id);
    let lamp = this.lamps.get(id);
    if (!l) { if (lamp) this._dropLamp(id); this.invalidate(); return; }
    if (!lamp || lamp.type !== l.type) {
      const reattach = this.gizmo && this.selection?.kind === 'light' && this.selection.id === id;
      if (lamp) { if (reattach) this.gizmo.detach(); this._dropLamp(id); }
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      const fixture = buildFixture(l.type);
      // 멀리서도 눌리도록 보이지 않는 넉넉한 클릭 영역
      const pick = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
      pick.position.z = 0.15;
      const cam = new THREE.PerspectiveCamera(40, 1, LIGHT_NEAR, LIGHT_FAR);
      group.add(fixture, pick, cam);
      group.traverse((m) => { m.userData.lightId = id; });
      const beam = buildBeam();
      this.lightRoot.add(group); this.beamRoot.add(beam);
      lamp = { id, type: l.type, group, cam, beam, fixture };
      this.lamps.set(id, lamp);
      if (reattach) this.gizmo.attach(group);
    }
    lamp.group.position.fromArray(l.pos);
    lamp.group.rotation.set(l.rot[0] * D2R, l.rot[1] * D2R, l.rot[2] * D2R, 'YXZ');
    lamp.group.visible = l.visible !== false;
    lamp.fixture.userData.lensM.color.set(l.color).multiplyScalar(0.25 + 0.75 * (l.intensity / 100));
    lamp.cam.fov = Math.min(170, l.angle + 6);
    lamp.cam.updateProjectionMatrix();
    this.invalidate();
  }
  _dropLamp(id) {
    const lamp = this.lamps.get(id);
    if (!lamp) return;
    this.lightRoot.remove(lamp.group); this.beamRoot.remove(lamp.beam);
    lamp.group.traverse((m) => { m.geometry?.dispose(); m.material?.dispose?.(); });
    lamp.beam.geometry.dispose(); lamp.beam.material.dispose();
    this.lamps.delete(id);
  }
  /** 조명에서 빔 축이 처음 닿는 표면까지의 거리(m). 안 닿으면 null */
  lightThrow(id) {
    const lamp = this.lamps.get(id);
    if (!lamp) return null;
    const from = lamp.group.getWorldPosition(new THREE.Vector3()), dir = new THREE.Vector3(0, 0, -1).transformDirection(lamp.group.matrixWorld);
    return this._hit(from, dir, 120)?.distance ?? null;
  }
  activeLamps() {
    if (this.project.settings.lighting === false) return [];
    return (this.project.lights || []).filter((l) => l.visible !== false && l.intensity > 0).slice(0, MAX_LIGHTS).map((l) => ({ l, lamp: this.lamps.get(l.id) })).filter((x) => x.lamp);
  }
  /** 조명 유니폼과 그림자 지도를 다시 만든다(_updateDepth 안에서, 표면만 보이는 상태로 부른다) */
  _updateLights(geo = this._geoKey()) {
    const sh = this.shared, r = this.renderer, list = this.activeLamps();
    this._lightKeys ||= [];
    const heat = !this.stage && !['layout', 'pattern'].includes(this.project.settings.mode);
    for (const lamp of this.lamps.values()) lamp.beam.visible = false;
    if (list.some((x) => x.l.shadow) && !this.lightTarget) {
      this.lightTarget = new THREE.WebGLRenderTarget(LIGHT_SHADOW * 4, LIGHT_SHADOW * LIGHT_ROWS, { depthBuffer: true });
      this.lightTarget.depthTexture = new THREE.DepthTexture(LIGHT_SHADOW * 4, LIGHT_SHADOW * LIGHT_ROWS, THREE.UnsignedIntType);
      this.lightTarget.depthTexture.minFilter = this.lightTarget.depthTexture.magFilter = THREE.NearestFilter;
      this._lightKeys = [];
    }
    // 렌더 타깃의 칸은 타깃 자체의 viewport로 잡는다(renderer.setViewport는 화면 배율을 곱하므로 레티나에서 칸이 어긋난다)
    const lt = this.lightTarget;
    // 칸마다 따로 지우고 그린다: 그 조명이나 표면이 움직이지 않았으면 칸을 그대로 둔다(밝기·색만 바꿀 때 그림자 지도를 다시 그리지 않음)
    const expo = this.project.settings.exposure || EXPOSURE, real = !!this.project.settings.real;
    list.forEach(({ l, lamp }, i) => {
      const cam = lamp.cam;
      // 팔로우: 고른 배우(또는 오브젝트)의 가슴 높이를 계속 조준한다. 저장된 방향 값은 건드리지 않는다
      const tg = l.follow && this.objs.get(l.follow);
      if (tg && tg.visible) {
        const t = tg.getWorldPosition(new THREE.Vector3()); t.y += 1.25 * (tg.scale.y || 1);
        if (t.distanceToSquared(lamp.group.position) > 1e-4) { lamp.group.lookAt(t); lamp.group.rotateY(Math.PI); }
      } else lamp.group.rotation.set(l.rot[0] * D2R, l.rot[1] * D2R, l.rot[2] * D2R, 'YXZ');
      lamp.group.updateMatrixWorld(true);
      cam.updateMatrixWorld(true);
      cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      const lk = l.shadow ? Engine._camKey(cam, geo) : null;
      if (lk && !Engine._same(lk, this._lightKeys[i])) {
        const x = (i % 4) * LIGHT_SHADOW, y = Math.floor(i / 4) * LIGHT_SHADOW;
        lt.viewport.set(x, y, LIGHT_SHADOW, LIGHT_SHADOW); lt.scissor.set(x, y, LIGHT_SHADOW, LIGHT_SHADOW); lt.scissorTest = true;
        r.setRenderTarget(lt);
        r.clear();
        r.render(this.scene, cam);
      }
      this._lightKeys[i] = lk;
      sh.uLPV.value[i].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      lamp.group.getWorldPosition(sh.uLPos.value[i]);
      const dir = sh.uLDir.value[i].set(0, 0, -1).transformDirection(lamp.group.matrixWorld);
      const half = (l.angle / 2) * D2R, [outer, inner] = coneOf(l);
      sh.uLCone.value[i].set(outer, inner, l.shadow ? 1 : 0, Math.tan((cam.fov / 2) * D2R) / Math.tan(half));
      sh.uLColor.value[i].set(l.color).multiplyScalar(real ? candelaTrue(l) * whiteScale(l.color) / expo : candela(l) / expo);
      const c = l.cut || [0, 0, 0, 0], open = (v) => (v > 0 ? 1 - 2 * v : 9);     // 0이면 그 변은 자르지 않는다
      sh.uLCut.value[i].set(-open(c[0]), open(c[1]), -open(c[2]), open(c[3]));
      sh.uLGobo.value[i].set(GOBO_INDEX[l.gobo] || 0, (l.goboRot || 0) * D2R, l.soft, 0);
      // 빛기둥: 축이 처음 닿는 곳까지(안 닿으면 25m)
      if (l.beam && !heat) {
        const hit = this._hit(sh.uLPos.value[i], dir.clone(), 60);
        const len = Math.min(60, (hit ? hit.distance : 25) * 1.04), rad = Math.tan(half) * len;
        lamp.beam.position.copy(sh.uLPos.value[i]);
        lamp.beam.quaternion.copy(lamp.group.quaternion);
        lamp.beam.scale.set(rad, rad, len);
        lamp.beam.material.uniforms.uColor.value.set(l.color);
        lamp.beam.material.uniforms.uPower.value = (l.intensity / 100) * (this.stage ? 0.75 : 0.55);
        lamp.beam.visible = true;
      }
    });
    if (lt) { lt.scissorTest = false; lt.viewport.set(0, 0, LIGHT_SHADOW * 4, LIGHT_SHADOW * LIGHT_ROWS); }
    sh.uLCount.value = list.length;
    sh.uLShadow.value = this.lightTarget ? this.lightTarget.depthTexture : sh._blankDepth;
    this._updateSpill(list, expo);
  }

  /**
   * 조명이 바닥·벽·배우에서 튀는 빛: 빔마다 몇 가닥을 쏘아 닿은 자리를 작은 면광원으로 둔다(실제 밝기에서만).
   * 조명이나 표면이 바뀔 때만 다시 구하고, 가려짐과 두 번 이상 튄 빛은 계산하지 않는다.
   */
  _updateSpill(list = this.activeLamps(), expo = this.project.settings.exposure || EXPOSURE) {
    const sh = this.shared; let n = 0;
    if (this.project.settings.real && this.project.settings.lighting !== false && list.length) {
      const N = Math.min(8, Math.floor(MAX_LBOUNCE / list.length)), dir = new THREE.Vector3(), nrm = new THREE.Vector3();
      list.forEach(({ l, lamp }, i) => {
        const from = sh.uLPos.value[i], [outer, inner] = coneOf(l), om = 2 * Math.PI * (1 - outer), tan = Math.tan((l.angle / 2) * D2R);
        const c = sh.uLCut.value[i], lc = sh.uLColor.value[i], pass = GOBO_PASS[l.gobo] ?? 1;
        for (let k = 0; k < N; k++) {
          const cs = 1 - (1 - outer) * (k + 0.5) / N, sn = Math.sqrt(1 - cs * cs), ph = k * 2.39996 + i;   // 같은 입체각으로 나눈 나선
          const x = sn * Math.cos(ph), y = sn * Math.sin(ph), px = x / cs / tan, py = y / cs / tan;
          if (px < c.x || px > c.y || py < c.z || py > c.w) continue;
          const h = this._hit(from, dir.set(x, y, -cs).transformDirection(lamp.group.matrixWorld).clone(), LIGHT_FAR);
          if (!h) continue;
          nrm.copy(h.face.normal).applyNormalMatrix(_n3.getNormalMatrix(h.object.matrixWorld)).normalize();
          if (nrm.dot(dir) > 0) nrm.negate();
          const ci = -nrm.dot(dir); if (ci < 0.02) continue;
          const d2 = h.distance ** 2, rho = rhoOf([].concat(h.object.material)[0]);
          const E = smooth(outer, inner, cs) * pass * ci / d2;                     // × uLColor = 그 자리의 조도 ÷ 노출
          sh.uLBPos.value[n].copy(h.point).addScaledVector(nrm, 0.02);
          sh.uLBNrm.value[n].set(nrm.x, nrm.y, nrm.z, (om / N) * d2 / ci);
          sh.uLBCol.value[n].set(E * lc.r * rho.r, E * lc.g * rho.g, E * lc.b * rho.b);
          n++;
        }
      });
      const k = this.project.settings.spillK ?? 1;
      if (k !== 1) for (let i = 0; i < n; i++) sh.uLBCol.value[i].multiplyScalar(k);
    }
    sh.uLBN.value = n;
  }

  /** 한 점이 무대 조명에서 받는 조도(lx): 직접 닿는 빛과 한 번 튄 빛. 셰이더와 같은 식(고보는 평균 투과율로) */
  lightAt(point, normal) {
    let direct = 0, spill = 0;
    const s = this.project.settings, sh = this.shared, expo = s.exposure || EXPOSURE;
    if (s.lighting === false) return { direct, spill };
    for (const { l, lamp } of this.activeLamps()) {
      const from = lamp.group.getWorldPosition(new THREE.Vector3()), toL = from.clone().sub(point), d = toL.length(); toL.divideScalar(d);
      const nl = normal.dot(toL); if (nl <= 0) continue;
      const loc = point.clone().applyMatrix4(_m.copy(lamp.group.matrixWorld).invert()), [outer, inner] = coneOf(l);
      const spot = smooth(outer, inner, -loc.z / d); if (spot <= 0) continue;
      const tan = Math.tan((l.angle / 2) * D2R), px = loc.x / -loc.z / tan, py = loc.y / -loc.z / tan, c = l.cut || [0, 0, 0, 0], op = (v) => (v > 0 ? 1 - 2 * v : 9);
      if (px < -op(c[0]) || px > op(c[1]) || py < -op(c[2]) || py > op(c[3])) continue;
      if (l.shadow && this._hit(point.clone().addScaledVector(toL, 0.03), toL.clone(), d - 0.06)) continue;
      direct += candelaTrue(l) * lumOf(new THREE.Color(l.color)) * whiteScale(l.color) * (GOBO_PASS[l.gobo] ?? 1) * spot * nl / (d * d);
    }
    for (let i = 0; i < sh.uLBN.value; i++) {
      const q = sh.uLBNrm.value[i], v = sh.uLBPos.value[i].clone().sub(point), d2 = v.lengthSq(); v.normalize();
      const cs = Math.max(0, -(q.x * v.x + q.y * v.y + q.z * v.z)), cr = Math.max(0, normal.dot(v)), c = sh.uLBCol.value[i];
      spill += (0.2126 * c.x + 0.7152 * c.y + 0.0722 * c.z) * expo * q.w * cs * cr / (Math.PI * d2 + q.w);
    }
    return { direct, spill };
  }

  /** 작업등 그림자 지도(사실적 화면에서만). 표면 전체를 덮는 직교 카메라로 한 장 그린다 */
  _updateSun(geo = this._geoKey()) {
    const sh = this.shared, r = this.renderer;
    if (!GFX[this.gfx].pbr) { sh.uSunOn.value = 0; this._sunKey = null; return; }
    const key = [GFX[this.gfx].sun, ...geo];
    if (Engine._same(key, this._sunKey)) return;   // 표면이 그대로면 작업등 그림자 지도도 그대로
    this._sunKey = key;
    const box = new THREE.Box3();
    this.surfaceRoot.traverse((m) => { if (m.isMesh && m.visible && !m.userData.ground) box.expandByObject(m); });
    if (box.isEmpty()) { sh.uSunOn.value = 0; this._sunKey = null; return; }
    const sp = box.getBoundingSphere(new THREE.Sphere()), rad = Math.min(Math.max(sp.radius, 2) * 1.05, 90);
    const S = GFX[this.gfx].sun;
    if (!this.sunTarget || this.sunTarget.width !== S) {
      this.sunTarget?.dispose();
      this.sunTarget = new THREE.WebGLRenderTarget(S, S, { depthBuffer: true });
      this.sunTarget.depthTexture = new THREE.DepthTexture(S, S, THREE.UnsignedIntType);
      this.sunTarget.depthTexture.minFilter = this.sunTarget.depthTexture.magFilter = THREE.NearestFilter;
      this.sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    }
    const cam = this.sunCam;
    cam.left = cam.bottom = -rad; cam.right = cam.top = rad; cam.near = 0.1; cam.far = rad * 2 + 0.2;
    cam.position.copy(sp.center).addScaledVector(SUN_DIR, rad + 0.1);
    cam.lookAt(sp.center);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    r.setRenderTarget(this.sunTarget); r.clear();
    r.render(this.scene, cam);
    sh.uSunPV.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    sh.uSun.value = this.sunTarget.depthTexture;
    sh.uSunOn.value = 1;
  }

  applySettings() {
    this.requestRender();
    const s = this.project.settings;
    this.shared.uLit.value = s.lighting === false ? 0 : 1;
    this.shared.uWork.value = (s.work ?? 100) / 100;
    this.shared.uMode.value = this.stage ? 6 : MODES[s.mode] ?? 0;
    this.shared.uEdges.value = (this.stage ? this.stage.edges : s.showEdges !== false) ? 1 : 0;
    this.scene.background.set(this.stage ? 0x000000 : 0x15171b);
    this.shared.uFalloff.value = s.falloff === false ? 0 : 1;
    const ref = s.whiteLux || WHITE_LUX;
    const lk = `${!!s.real}|${s.exposure}|${s.lighting !== false}|${s.spillK ?? 1}`;   // 조명 유니폼(색 배율·튀는 빛)이 기대는 값
    if (this._realKey !== undefined && lk !== this._realKey) { this._realKey = lk; this.invalidate(); }
    this._realKey = lk;
    this.shared.uRealAmb.value = (s.ambient || 0) / ref;
    this.shared.uClip.value = s.showClip ? 1 : 0;
    this.shared.uReal.value.set(s.real ? 1 : 0, ref, (s.exposure || EXPOSURE) / ref, (s.workLux ?? WORK_LUX) / ref);
    this.shared.uBlend.value = s.blend ? 1 : 0;
    this.shared.uBounce.value = 1;
    for (const rig of this.rigs.values()) rig.frustum.visible = s.showFrustum !== false;   // 투사 범위 선
    this.shared.uDevRange.value = (s.devRange || 50) / 100;
    this.shared.uAmbient.value = s.ambient || 0;
    this._applyScale();
    this._updateBounce();   // 상대 밝기 기준(거리 밝기·눈금 최대)이 바뀌면 번지는 빛도 달라진다
  }

  _applyScale() {
    const s = this.project.settings, st = this.stats;
    const peak = st.peak || st.max;
    const autoMax = niceCeil(Math.max(peak * 1.05, 10));
    this.scale = {
      max: s.mode === 'norm' ? Math.max(peak, 1) : (s.maxLux || autoMax),
      target: s.target || Math.max(st.avg, 1),
      autoMax, autoTarget: Math.round(st.avg),
    };
    // 픽셀 밀도 스케일: 가장 큰 화면 중심 픽셀의 2배까지
    let px = 0;
    for (const info of st.points.values()) if (info.center) px = Math.max(px, info.center.pxMm);
    this.scale.maxPx = s.maxPx || niceCeil(Math.max(px * 2, 1));
    this.shared.uMaxPx.value = this.scale.maxPx;
    this.shared.uMaxLux.value = this.scale.max;
    this.shared.uTarget.value = this.scale.target;
  }

  /** 화면이 바뀌었으니 다음 프레임(들)을 그려 달라는 요청. 아무 요청이 없으면 렌더링을 쉰다 */
  requestRender(frames = 2) { this._want = Math.max(this._want || 0, frames); this._wake(); }

  /** 잠든 렌더 루프를 다시 돌린다 */
  _wake() {
    if (!this._sleeping) return;
    this._sleeping = false;
    clearTimeout(this._pollTimer);
    this._raf = requestAnimationFrame(this._tick);
  }
  /** 잠든 동안 1/4초마다: 코드가 직접 바꾼 값(카메라·아틀라스 등)이 있으면 깨운다 */
  _poll = () => {
    if (!this._sleeping) return;
    const cam = this.camera, key = this._camKey;
    cam.updateMatrixWorld();
    let moved = !key || key[32] !== this.container.clientWidth;
    for (let i = 0; !moved && i < 16; i++) moved = key[i] !== cam.matrixWorld.elements[i] || key[16 + i] !== cam.projectionMatrix.elements[i];
    const sel = this.selection?.kind === 'projector' ? (this.activeIds || []).indexOf(this.selection.id) : -1;
    if (moved || this.dirty || this.atlasDirty || this.atlasLive || this._want > 0 || this.dragging || this.fly.flying || sel !== this.shared.uSelected.value) this._wake();
    else this._pollTimer = setTimeout(this._poll, POLL_MS);
  };

  invalidate() {
    this.dirty = true;
    this._wake();
    clearTimeout(this.statsTimer);
    this.statsTimer = setTimeout(() => this._computeStats(), this.dragging ? 30 : 80);
  }

  // ── 측광 (CPU) ────────────────────────────────────────
  /** 프로젝터에 입력 영상을 물리거나(src) 테스트 패턴으로 되돌린다(null) */
  setContent(projId, src) {
    if (src) this.contents.set(projId, src); else this.contents.delete(projId);
    this.atlasDirty = true;
  }

  _updateAtlas() {
    const rigs = this.activeRigs();
    let live = false;
    this.atlasQuads.forEach((q, i) => {
      const rig = rigs[i];
      q.visible = !!rig;
      if (!rig) return;
      const src = this.contents.get(rig.id);
      const p = this.project.projectors.find((x) => x.id === rig.id);
      const map = src?.texture || this.patternTex;
      if (src && src.fmt !== undefined) {   // 맥 앱 NDI·Syphon: 원본 픽셀(RGBA/UYVY/BGRA)을 셰이더에서 바꾼다
        const u = q.userData.native.uniforms;
        u.map.value = map; u.fmt.value = src.fmt; u.texW.value = map.image?.width || 1;
        q.material = q.userData.native;
      } else {
        q.material = q.userData.basic;
        if (q.material.map !== map) { q.material.map = map; q.material.needsUpdate = true; }
      }
      let sx = 1, sy = 1, c = [0, 0, 1, 1];
      if (src) {
        live ||= !!src.live;
        if (Array.isArray(p?.crop)) c = p.crop;
        const [w, h] = src.size();
        const sa = (w * c[2]) / Math.max(1e-6, h * c[3]), pa = rig.o.aspect;   // 비율 유지(레터박스)
        sx = Math.min(1, sa / pa); sy = Math.min(1, pa / sa);
      }
      q.scale.set(sx, sy, 1);
      const uv = q.geometry.attributes.uv, u0 = c[0], u1 = c[0] + c[2], v1 = 1 - c[1], v0 = 1 - c[1] - c[3];
      uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
      uv.needsUpdate = true;
    });
    this.atlasLive = live;
    this.atlasDirty = false;
    const r = this.renderer;
    r.setRenderTarget(this.atlas);
    r.setViewport(0, 0, this.atlas.width, this.atlas.height);
    r.setScissorTest(false);
    r.render(this.atlasScene, this.atlasCam);
    r.setRenderTarget(null);
  }

  activeRigs() {
    return this.project.projectors.filter((p) => p.visible !== false).slice(0, MAX_PROJECTORS).map((p) => this.rigs.get(p.id)).filter(Boolean);
  }

  _hit(origin, dir, far = FAR) {
    this.raycaster.set(origin, dir);
    this.raycaster.near = 0.02; this.raycaster.far = far;
    const hits = this.raycaster.intersectObject(this.surfaceRoot, true);
    for (const h of hits) if (isShown(h.object)) return h;
    return null;
  }

  /** 월드 좌표 한 점의 조도(lx). parts: 프로젝터별 기여 */
  luxAt(point, normal, blend = this.project.settings.blend) {
    const parts = [];
    let total = 0;
    for (const rig of this.activeRigs()) {
      const o = rig.o;
      const local = _v.copy(point).applyMatrix4(_m.copy(rig.group.matrixWorld).invert());
      const z = -local.z;
      if (z <= NEAR) continue;
      const u = (local.x / z - o.cx) / o.W + 0.5, v = (local.y / z - o.cy) / o.H + 0.5;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      let iu = u, iv = v;
      if (o.warp) { [iu, iv] = warpApply(o.warp.inv, u, v); if (iu < 0 || iu > 1 || iv < 0 || iv > 1) continue; }
      const origin = rig.group.getWorldPosition(new THREE.Vector3());
      const toP = _v2.copy(origin).sub(point);
      const dist = toP.length();
      toP.divideScalar(dist);
      const start = point.clone().addScaledVector(toP, 0.03);
      if (this._hit(start, toP.clone(), dist - 0.06)) continue; // 가려짐
      const cosSurf = Math.abs(normal.dot(toP));
      const r2 = (2 * u - 1 - o.ax) ** 2 * o.wx + (2 * v - 1 - o.ay) ** 2 * (1 - o.wx);   // 렌즈 광축 기준(셰이더와 같은 식)
      const fall = Math.max(0.2, 1 - (1 - o.edge) * r2) / (1 - (1 - o.edge) / 3);
      const e = (o.flux / (o.W * o.H * z * z)) * cosSurf / (z / dist) * fall;
      parts.push({ id: rig.id, px: (o.W * z * 1000) / o.model.res[0] / Math.max(cosSurf, 0.2), lux: e, dist, angle: Math.acos(Math.min(1, cosSurf)) / D2R, w: Math.max(0, Math.min(iu, 1 - iu, iv, 1 - iv)) + 1e-5 });
    }
    // 엣지 블렌딩: 겹친 프로젝터끼리 영상 가장자리 거리 비율로 밝기를 나눈다(셰이더와 같은 식)
    if (blend && parts.length > 1) {
      const sum = parts.reduce((a, x) => a + x.w, 0);
      for (const x of parts) x.lux *= x.w / sum;
    }
    for (const x of parts) total += x.lux;
    return { total: total + (this.project.settings.ambient || 0), parts };
  }

  /** 모든 프로젝터가 검은 화면을 쏠 때 새는 빛(lx). 블렌딩으로는 줄지 않는다 */
  blackAt(point, normal) {
    return this.luxAt(point, normal, false).parts.reduce((a, x) => a + x.lux * (this.rigs.get(x.id)?.o.black || 0), 0);
  }

  rayFor(rig, u, v) {
    const o = rig.o;
    const dir = new THREE.Vector3((u - 0.5) * o.W + o.cx, (v - 0.5) * o.H + o.cy, -1).normalize().transformDirection(rig.group.matrixWorld);
    return { origin: rig.group.getWorldPosition(new THREE.Vector3()), dir };
  }

  /** u, v는 영상 좌표 — 퀵 코너가 걸려 있으면 패널 좌표로 옮겨서 쏜다 */
  castImagePoint(rig, u, v) {
    if (rig.o.warp) [u, v] = warpApply(rig.o.warp.fwd, u, v);
    const { origin, dir } = this.rayFor(rig, u, v);
    const h = this._hit(origin, dir);
    if (!h) return null;
    const normal = h.face.normal.clone().applyNormalMatrix(_n3.getNormalMatrix(h.object.matrixWorld)).normalize();
    return { point: h.point.clone(), normal, mat: h.object.material, objId: h.object.userData.objId, distance: h.distance, depth: -_v.copy(h.point).applyMatrix4(_m.copy(rig.group.matrixWorld).invert()).z };
  }

  _computeStats() {
    if (!this.project) return;
    this.scene.updateMatrixWorld(true);
    const points = new Map();
    const all = [], dense = [], cellsOf = new Map();
    for (const rig of this.activeRigs()) {
      const list = SAMPLE_UV.map(([u, v]) => {
        const hit = this.castImagePoint(rig, u, v);
        if (!hit) return null;
        const lux = this.luxAt(hit.point, hit.normal);
        all.push(lux.total);
        return { point: hit.point, depth: hit.depth, lux: lux.total, own: lux.parts.find((x) => x.id === rig.id)?.lux || 0 };
      });
      let cells = 0, shared = 0;
      // 스케일 자동 설정용 조밀 샘플(7×7) — 13점이 놓치는 중첩 영역의 최대값을 잡는다
      for (let a = 0; a < 7; a++) for (let b = 0; b < 7; b++) {
        const hit = this.castImagePoint(rig, (a + 0.5) / 7, (b + 0.5) / 7);
        if (!hit) continue;
        const lx = this.luxAt(hit.point, hit.normal);
        const area = hit.depth ** 2 * rig.o.W * rig.o.H;
        dense.push([lx.total, area]);   // 값과 그 표본이 덮는 넓이
        if (lx.parts.length) {
          const key = `${lx.parts.map((x) => x.id).join(' ')}|${hit.objId}`;
          if (!cellsOf.has(key)) cellsOf.set(key, []);
          cellsOf.get(key).push({ point: hit.point, normal: hit.normal, parts: lx.parts, area });
        }
        cells++; if (lx.parts.length > 1) shared++;
      }
      const center = this.castImagePoint(rig, 0.5, 0.5);
      const o = rig.o;
      if (center && center.normal.dot(rig.group.getWorldPosition(new THREE.Vector3()).sub(center.point)) < 0) center.normal.negate();
      const info = { list, center: null, overlap: cells ? shared / cells : 0 };
      if (center) {
        // 중심 광선이 닿는 지점의 광축 방향 깊이 기준 화면 크기
        const local = center.point.clone().applyMatrix4(_m.copy(rig.group.matrixWorld).invert());
        const depth = -local.z;
        info.center = { lux: this.luxAt(center.point, center.normal).total - (this.project.settings.ambient || 0), gain: this.project.objects.find((x) => x.id === center.objId)?.gain ?? 1, light: this.project.settings.real ? this.lightAt(center.point, center.normal) : null, black: this.blackAt(center.point, center.normal), rho: lumOf(rhoOf([].concat(center.mat)[0])), point: center.point, distance: center.distance, depth, width: o.W * depth, height: o.H * depth, pxMm: (o.W * depth * 1000) / o.model.res[0] };
      }
      const vals = list.filter(Boolean).map((x) => x.lux);
      info.avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      info.min = vals.length ? Math.min(...vals) : 0;
      info.max = vals.length ? Math.max(...vals) : 0;
      info.hits = vals.length;
      const depths = list.filter(Boolean).map((x) => x.depth);
      info.depthMin = depths.length ? Math.min(...depths) : 0; info.depthMax = depths.length ? Math.max(...depths) : 0;
      points.set(rig.id, info);
      this._updateFrustum(rig, info);
    }
    this.stats = {
      points, zones: this._luxZones(cellsOf),
      max: all.length ? Math.max(...all) : 0,
      peak: areaPeak(dense),
      min: all.length ? Math.min(...all) : 0,
      avg: all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0,
    };
    this._applyScale();
    this._updateBounce();
    this._rebuildLabels();
    this.cb.onStats?.(this.stats, this.scale);
    this.requestRender();   // 히트맵 눈금·라벨이 바뀌었으니 한 번 더 그린다
  }

  /**
   * 켜진 프로젝터를 모두 반영한 조도. 같은 프로젝터들이 비추는 구간마다 한가운데 표본 하나를 고른다
   * (같은 조합이 스크린과 바닥에 나뉘어 맺히면 넓은 쪽). lux: 프로젝터 합계만, 주변광과 무대 조명은 넣지 않는다.
   */
  _luxZones(cellsOf) {
    const best = new Map();
    for (const [key, cells] of cellsOf) {
      if (cells.length < 2) continue;                       // 가장자리에 걸린 표본 하나는 구간으로 보지 않는다
      const set = key.slice(0, key.lastIndexOf('|')), area = cells.reduce((a, c) => a + c.area, 0);
      if (!(best.get(set)?.area >= area)) best.set(set, { area, cells });
    }
    const real = !!this.project.settings.real;
    return [...best.values()].map(({ area, cells }) => {
      const mid = cells.reduce((a, c) => a.addScaledVector(c.point, c.area / area), new THREE.Vector3());
      const c = cells.reduce((a, b) => (b.point.distanceToSquared(mid) < a.point.distanceToSquared(mid) - 1e-6 ? b : a));
      const n = c.normal.clone(), from = this.rigs.get(c.parts[0].id).group.getWorldPosition(new THREE.Vector3());
      if (n.dot(from.sub(c.point)) < 0) n.negate();
      const L = real ? this.lightAt(c.point, n) : null;
      return { point: c.point, parts: c.parts.map((x) => ({ id: x.id, lux: x.lux })), lux: c.parts.reduce((a, x) => a + x.lux, 0), light: L && L.direct + L.spill, area };
    }).sort((a, b) => b.parts.length - a.parts.length || b.area - a.area);
  }

  // ── 스크린 빛 번짐 ────────────────────────────────────
  /**
   * 영상이 맺힌 면을 조각(면광원)으로 나눠 위치·법선·넓이·상대 밝기를 구한다. 조각 색은 _readBounce가 아틀라스에서 읽는다.
   * 프로젝터가 많으면 조각을 줄인다(모두 합쳐 MAX_BOUNCE개).
   */
  _updateBounce() {
    const sh = this.shared, rigs = this.project ? this.activeRigs() : [];
    const per = rigs.length ? Math.floor(MAX_BOUNCE / rigs.length) : 0;
    const [gx, gy] = per >= 8 ? [4, 2] : per >= 4 ? [2, 2] : per >= 2 ? [2, 1] : [1, 1];
    const fallOn = this.project?.settings.falloff !== false, maxLux = Math.max(this.scale?.max || 1, 1e-3);
    const real = !!this.project?.settings.real, ref = this.project?.settings.whiteLux || WHITE_LUX;
    const patches = [];
    const cast = (rig, u, v) => {
      let pu = u, pv = v;
      if (rig.o.warp) [pu, pv] = warpApply(rig.o.warp.fwd, u, v);
      const { origin, dir } = this.rayFor(rig, pu, pv);
      const h = this._hit(origin, dir);
      if (!h) return null;
      const normal = h.face.normal.clone().applyNormalMatrix(_n3.getNormalMatrix(h.object.matrixWorld)).normalize();
      return { h, origin, dir, normal, point: h.point.clone() };
    };
    rigs.forEach((rig, ri) => {
      const base = ri * gx * gy;
      sh.uRG.value[ri].set(base, gx, gy);
      sh.uRC.value[ri].set(0, 0, 0, 0);
      const o = rig.o, inv = _m.copy(rig.group.matrixWorld).invert().clone();
      let gSum = 0, gN = 0, emitN = null;
      for (let b = 0; b < gy; b++) for (let a = 0; a < gx; a++) {
        const slot = { rig: ri, cell: [a, b], grid: [gx, gy], area: 0, rho: null, pos: new THREE.Vector3(), nrm: new THREE.Vector3(0, 0, 1), k: 0 };
        patches[base + a + b * gx] = slot;
        const c = cast(rig, (a + 0.5) / gx, (b + 0.5) / gy);
        if (!c) continue;
        const u = c.h.object.material?.uniforms;
        const scr = u?.uScr?.value, reflect = u?.uReflect?.value ?? 1;
        const toP = c.origin.clone().sub(c.point).normalize();
        const n = c.normal.clone();
        if (n.dot(toP) < 0) n.negate();                      // 프로젝터 쪽 법선
        const front = scr ? scr.x : 1, back = scr ? scr.y : 1;
        const side = Math.max(front, back);
        if (back > front) n.negate();                        // 리어 스크린은 반대쪽이 밝다
        const depth = -c.point.clone().applyMatrix4(inv).z;
        const cosS = Math.max(Math.abs(c.normal.dot(c.dir)), 0.2);
        const lx = this.luxAt(c.point, c.normal).parts.find((x) => x.id === rig.id)?.lux || 0;
        const g = real ? lx / ref / 1.25 : fallOn ? Math.max(0.10, Math.sqrt(Math.min(1, lx / maxLux))) : 0.8;   // 셰이더의 밝기와 같은 식
        slot.area = (o.W * depth / gx) * (o.H * depth / gy) / cosS;
        slot.pos.copy(c.point).addScaledVector(n, 0.02);
        slot.nrm.copy(n);
        slot.k = g * 1.25 * (real ? 1 : reflect) * side * (lx > 0 ? 1 : 0);
        if (real) slot.rho = rhoOf([].concat(c.h.object.material)[0]);
        gSum += slot.k * (slot.rho ? lumOf(slot.rho) : 1); gN++;
        emitN ||= n;
      }
      // 광택 면 반사용 화면 사각형: 화면 한가운데가 닿은 평면 위에서 영상 네 귀퉁이를 구한다(영상이 스크린 밖으로 넘친 부분도 같은 평면에 있다고 본다)
      const mid = cast(rig, 0.5, 0.5);
      if (!mid || !emitN || !gN) return;
      const onPlane = (u, v) => {
        let pu = u, pv = v;
        if (rig.o.warp) [pu, pv] = warpApply(rig.o.warp.fwd, u, v);
        const { origin, dir } = this.rayFor(rig, pu, pv);
        const dn = dir.dot(mid.normal);
        if (Math.abs(dn) < 1e-4) return null;
        const t = mid.point.clone().sub(origin).dot(mid.normal) / dn;
        return t > 0 ? { point: origin.clone().addScaledVector(dir, t) } : null;
      };
      const e0 = 0, e1 = 1;
      const c00 = onPlane(0, 0), c10 = onPlane(1, 0), c01 = onPlane(0, 1), c11 = onPlane(1, 1);
      if (!c00 || !c10 || !c01 || !c11) return;
      const U = c10.point.clone().add(c11.point).sub(c00.point).sub(c01.point).multiplyScalar(0.25 / (e1 - e0));
      const V = c01.point.clone().add(c11.point).sub(c00.point).sub(c10.point).multiplyScalar(0.25 / (e1 - e0));
      const C = c00.point.clone().add(c10.point).add(c01.point).add(c11.point).multiplyScalar(0.25);
      const N = U.clone().cross(V).normalize();
      if (N.dot(emitN) < 0) N.negate();
      sh.uRC.value[ri].set(C.x + N.x * 0.02, C.y + N.y * 0.02, C.z + N.z * 0.02, gSum / gN);
      sh.uRU.value[ri].copy(U); sh.uRV.value[ri].copy(V); sh.uRN.value[ri].copy(N);
    });
    this.bounce = patches;
    sh.uBN.value = rigs.length * gx * gy;
    patches.forEach((p, i) => { sh.uBPos.value[i].copy(p.pos); sh.uBNrm.value[i].set(p.nrm.x, p.nrm.y, p.nrm.z, p.area); });
    this._bounceWant = true;
  }

  /** 아틀라스를 칸마다 8×8로 줄여 읽고 조각별 평균색을 구한다. 입력 영상이 움직이면 1초에 몇 번만 읽고 부드럽게 따라간다 */
  _readBounce(now) {
    if (!this.bounce?.length) { this._bounceWant = false; return; }
    if (this._bounceBusy || now - (this._bounceAt || 0) < BOUNCE_MS) return;
    this._bounceAt = now; this._bounceWant = false;
    const r = this.renderer, B = 8;
    if (!this.bounceRT) {
      this.bounceRT = new THREE.WebGLRenderTarget(B * 4, B * 2, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this.bounceBuf = new Uint8Array(B * 4 * B * 2 * 4);
      this.bounceMat = new THREE.ShaderMaterial({
        uniforms: { uTex: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
        // 한 픽셀이 덮는 영역을 8×8번 찍어 평균(원본이 훨씬 커서 한 번만 찍으면 영상에 따라 값이 튄다)
        fragmentShader: `uniform sampler2D uTex; varying vec2 vUv;
          void main() { vec3 s = vec3(0.0); vec2 px = vec2(1.0 / ${B * 4}.0, 1.0 / ${B * 2}.0);
            for (int j = 0; j < 8; j++) for (int i = 0; i < 8; i++) s += texture2D(uTex, vUv + (vec2(float(i), float(j)) + 0.5) / 8.0 * px - 0.5 * px).rgb;
            gl_FragColor = vec4(s / 64.0, 1.0); }`,
      });
      this.bounceScene = new THREE.Scene();
      this.bounceScene.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.bounceMat));
      this.bounceCam = new THREE.Camera();
    }
    this.bounceMat.uniforms.uTex.value = this.atlas.texture;
    const tm = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(this.bounceRT);
    r.setViewport(0, 0, B * 4, B * 2);
    r.setScissorTest(false);
    r.render(this.bounceScene, this.bounceCam);
    r.setRenderTarget(null);
    r.toneMapping = tm;
    // GPU가 다 그릴 때까지 기다리지 않고(readPixels는 맥에서 파이프라인을 통째로 멈춘다) 다 되면 받아서 반영한다
    this._bounceBusy = true;
    r.readRenderTargetPixelsAsync(this.bounceRT, 0, 0, B * 4, B * 2, this.bounceBuf)
      .then(() => { if (this.bounce?.length) { this._applyBounce(B); this.requestRender(1); } })
      .catch(() => {})
      .finally(() => { this._bounceBusy = false; });
  }

  _applyBounce(B) {
    const buf = this.bounceBuf, col = this.shared.uBCol.value, ease = this.atlasLive ? 0.45 : 1;
    this.bounce.forEach((p, n) => {
      const [gx, gy] = p.grid, w = B / gx, hh = B / gy, x0 = (p.rig % 4) * B + p.cell[0] * w, y0 = Math.floor(p.rig / 4) * B + p.cell[1] * hh;
      let R = 0, G = 0, Bl = 0;
      for (let y = y0; y < y0 + hh; y++) for (let x = x0; x < x0 + w; x++) { const i = (y * B * 4 + x) * 4; R += buf[i]; G += buf[i + 1]; Bl += buf[i + 2]; }
      const k = p.k / (255 * w * hh);
      if (p.rho) _v.set(R * k * p.rho.r, G * k * p.rho.g, Bl * k * p.rho.b); else _v.set(R * k, G * k, Bl * k);
      col[n].lerp(_v, ease);
    });
  }

  _updateFrustum(rig, info) {
    const o = rig.o;
    const d = info.center ? Math.min(info.center.depth, 150) : 15;
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [(o.cx + (sx * o.W) / 2) * d, (o.cy + (sy * o.H) / 2) * d, -d]);
    const pos = [];
    for (let i = 0; i < 4; i++) {
      pos.push(0, 0, 0, ...c[i], ...c[i], ...c[(i + 1) % 4]);
    }
    pos.push(0, 0, 0, o.cx * d, o.cy * d, -d);
    rig.frustum.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    rig.frustum.visible = this.project.settings.showFrustum !== false;
  }

  // ── 선택 · 기즈모 ─────────────────────────────────────
  select(sel, silent) {
    this.requestRender();
    this.selection = sel;
    if (this.gizmo) {
      const target = sel ? (sel.kind === 'projector' ? this.rigs.get(sel.id)?.group : sel.kind === 'light' ? this.lamps.get(sel.id)?.group : this.objs.get(sel.id)) : null;
      if (target) this.gizmo.attach(target); else this.gizmo.detach();
      this._applyGizmoMode();
    }
    this._rebuildLabels();
    if (!silent) this.cb.onSelect?.(sel);
  }

  setGizmoMode(mode) { this.gizmoPref = mode; this._applyGizmoMode(); this.requestRender(); }
  /** 지금 보이는 기즈모. 크기 모드라도 크기를 바꿀 수 없는 것(프로젝터·조명·극장)을 고르면 이동으로 보인다 */
  get gizmoMode() { return this.gizmo?.mode || 'translate'; }
  _applyGizmoMode() {
    if (!this.gizmo) return;
    const sel = this.selection, o = sel?.kind === 'object' ? this.project.objects.find((x) => x.id === sel.id) : null;
    const want = this.gizmoPref || 'translate', mode = want === 'scale' && sel && resizeBlocked(sel.kind, o) ? 'translate' : want;
    const axes = (mode === 'scale' && resizeKind(o)?.axes) || 'XYZ';
    this.gizmo.setMode(mode);
    for (const a of 'XYZ') this.gizmo[`show${a}`] = axes.includes(a);
  }

  // 크기 기즈모: 끄는 동안에는 그룹 배율만 늘려 보여 주고(조도·그림자도 따라옴), 놓을 때 새 치수로 메시를 한 번 다시 만든다
  _resizeStart() {
    this._rs = null;
    if (this.gizmo.mode !== 'scale' || this.selection?.kind !== 'object') return;
    const o = this.project.objects.find((x) => x.id === this.selection.id);
    if (!resizeKind(o)) return;
    // 손잡이의 화면상 길이를 미터로(TransformControls가 그리는 크기와 같은 식)
    const cam = this.camera, len = cam.position.distanceTo(this.objs.get(o.id).position) * Math.min(1.9 * Math.tan((cam.fov * D2R) / 2) / cam.zoom, 7) * this.gizmo.size / 8;
    this._rs = { len, o, start: { type: o.type, look: o.look, scale: o.scale || 1, size: o.size && [...o.size] }, ptr: [...this._ptr], moved: false };
  }
  _resizeMove() {
    const R = this._rs, g = this.objs.get(R.o.id), { start } = R, K = resizeKind(start), axis = this.gizmo.axis;
    // three.js 기본 배율(끝 ÷ 잡은 지점)은 손잡이 안쪽을 잡으면 크게 튀어서 직접 계산한다.
    // 축 손잡이: 손잡이 길이만큼 끌면 2배. 가운데 손잡이(전체): 오른쪽·위로 150px 끌 때마다 2배
    let f;
    if (axis === 'XYZ') f = Array(3).fill(2 ** ((this._ptr[0] - R.ptr[0] - this._ptr[1] + R.ptr[1]) / 150));
    else {
      const q = g.quaternion.clone().invert(), a = this.gizmo.pointStart.clone().applyQuaternion(q).toArray(), b = this.gizmo.pointEnd.clone().applyQuaternion(q).toArray();
      f = a.map((v, i) => (axis.includes('XYZ'[i]) ? 1 + (b[i] - v) / (Math.sign(v || 1) * Math.max(Math.abs(v), R.len)) : 1));
    }
    const next = resized(start, f, axis, this.snapStep);
    Object.assign(R.o, next);
    R.moved = true;
    if (next.size) {
      g.scale.setScalar(start.scale);
      [...K.axes].forEach((a, i) => { g.scale['xyz'['XYZ'.indexOf(a)]] *= next.size[i] / start.size[i]; });
    } else g.scale.setScalar(next.scale);
  }
  _resizeEnd() {
    const R = this._rs;
    this._rs = null;
    if (R?.moved) this.syncObject(R.o.id);
  }

  _gizmoChanged() {
    const sel = this.selection;
    if (!sel) return;
    const r = (x) => +x.toFixed(3);
    if (this._rs) this._resizeMove();   // 크기만 바꾼다(위치·회전 값은 반올림으로도 건드리지 않는다)
    else if (sel.kind === 'projector') {
      const p = this.project.projectors.find((x) => x.id === sel.id), g = this.rigs.get(sel.id).group;
      p.pos = g.position.toArray().map(r);
      p.rot = [g.rotation.x / D2R, g.rotation.y / D2R, g.rotation.z / D2R].map((x) => +x.toFixed(2));
      this._placeHang(this.rigs.get(sel.id), p);
    } else if (sel.kind === 'light') {
      const l = this.project.lights.find((x) => x.id === sel.id), g = this.lamps.get(sel.id).group;
      l.pos = g.position.toArray().map(r);
      g.rotation.reorder('YXZ');
      l.rot = [g.rotation.x / D2R, g.rotation.y / D2R, g.rotation.z / D2R].map((x) => +x.toFixed(2));
    } else {
      const o = this.project.objects.find((x) => x.id === sel.id), g = this.objs.get(sel.id);
      o.pos = g.position.toArray().map(r);
      g.rotation.reorder('YXZ');
      o.rot = [g.rotation.x / D2R, g.rotation.y / D2R, g.rotation.z / D2R].map((x) => +x.toFixed(2));
    }
    this.invalidate();
    this.cb.onGizmo?.(sel);
  }

  /** 프로젝터 광축(시프트 포함한 화면 중심)을 월드 좌표 target으로 향하게 회전 */
  aimAt(id, target, kind = 'projector') {
    if (kind === 'light') {
      const l = this.project.lights.find((x) => x.id === id), d = new THREE.Object3D();
      d.position.fromArray(l.pos);
      d.lookAt(target); d.rotateY(Math.PI);
      d.rotation.reorder('YXZ');
      l.rot = [d.rotation.x / D2R, d.rotation.y / D2R, 0].map((x) => +x.toFixed(2));
      return this.syncLight(id);
    }
    const p = this.project.projectors.find((x) => x.id === id), rig = this.rigs.get(id);
    const o = rig.o;
    const g = rig.group;
    const dummy = new THREE.Object3D();
    dummy.position.copy(g.position);
    dummy.lookAt(target);            // -Z가 아니라 +Z가 target을 향함 → 뒤집기
    dummy.rotateY(Math.PI);
    // 시프트된 화면 중심이 target에 오도록 보정
    dummy.rotateX(-Math.atan(o.cy));
    dummy.rotateY(Math.atan(o.cx));
    dummy.rotation.reorder('YXZ');
    p.rot = [dummy.rotation.x / D2R, dummy.rotation.y / D2R, 0].map((x) => +x.toFixed(2));
    this.syncProjector(id);
  }

  _bindPointer() {
    const el = this.renderer.domElement;
    let down = null;
    const ndc = (e) => {
      const r = el.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    const active = new Set();   // 화면에 닿아 있는 손가락: 두 손가락 이상이면 탭(선택)으로 보지 않는다
    let multi = false;
    el.addEventListener('pointerdown', (e) => {
      active.add(e.pointerId);
      if (active.size > 1) multi = true;
      down = { x: e.clientX, y: e.clientY };
    });
    const lift = (e) => { active.delete(e.pointerId); if (!active.size) setTimeout(() => { multi = false; }); };
    el.addEventListener('pointercancel', (e) => { lift(e); down = null; });
    el.addEventListener('pointerup', (e) => {
      const wasMulti = multi;
      lift(e);
      if (wasMulti) { down = null; return; }
      if (!down || e.button !== 0 || e.altKey || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || this.dragging) { down = null; return; }
      down = null;
      if (this.lens.expanded) return;
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc(e), this.camera);
      if (this.measure) {
        const pt = this._measurePoint(rc);
        if (!pt) return;
        if (!this.measure.a) { this.measure.a = pt; this._drawMeasures(); this.cb.onAimDone?.(); }
        else { const a = this.measure.a; this.measure.a = null; this.cb.onMeasure?.(a.toArray(), pt.toArray()); }
        return;
      }
      if (this.aimPick) {
        const h = rc.intersectObject(this.surfaceRoot, true).find((x) => isShown(x.object));
        this.aimPick = false;
        this.container.classList.remove('picking');
        if (h && ['projector', 'light'].includes(this.selection?.kind)) { this.aimAt(this.selection.id, h.point, this.selection.kind); this.cb.onGizmo?.(this.selection); this.cb.onCommit?.(); }
        this.cb.onAimDone?.();
        return;
      }
      if (e.pointerType !== 'mouse') this._hoverAt(e, ndc(e));   // 터치·펜슬: 마우스 호버 대신 탭한 지점의 조도 표시
      const ph = rc.intersectObject(this.rigRoot, true).find((x) => x.object.userData.projId && isShown(x.object));
      const lh = rc.intersectObject(this.lightRoot, true).find((x) => x.object.userData.lightId && isShown(x.object));
      if (lh && (!ph || lh.distance < ph.distance)) return this.select({ kind: 'light', id: lh.object.userData.lightId });
      if (ph) return this.select({ kind: 'projector', id: ph.object.userData.projId });
      if (this.readOnly) return this.select(null);
      const oh = rc.intersectObject(this.surfaceRoot, true).find((x) => isShown(x.object));
      const obj = oh && this.project.objects.find((o) => o.id === oh.object.userData.objId);
      this.select(obj && obj.type !== 'ground' ? { kind: 'object', id: obj.id } : null);
    });
    let last = 0;
    el.addEventListener('pointermove', (e) => {
      const now = performance.now();
      if (now - last < 40 || !this.project) return;
      last = now;
      if (this.measure?.a && !e.buttons) {   // 줄자: 첫 점에서 커서까지 미리보기
        const prc = new THREE.Raycaster();
        prc.setFromCamera(ndc(e), this.camera);
        this.measure.hover = this._measurePoint(prc);
        this._drawMeasures();
      }
      if (e.buttons) return this.cb.onHover?.(null);
      if (e.pointerType === 'touch') return;   // 손가락은 호버가 없다(탭 때 표시한 값을 그대로 둔다)
      this._hoverAt(e, ndc(e));
    });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') this.cb.onHover?.(null); });
  }

  /** 화면 지점(e: clientX/Y, p: NDC)의 조도를 onHover로 알린다. 히트맵 모드가 아니면 숨김 */
  _hoverAt(e, p) {
    if (this.stage) return this.cb.onHover?.(null);
    const mode = this.project?.settings.mode;
    if (this.lens.expanded || !(!['absolute', 'norm', 'deviation', 'density'].includes(mode) && !(mode === 'pattern' && this.project.settings.real))) return this.cb.onHover?.(null);
    const rc = this.raycaster;
    rc.setFromCamera(p, this.camera);
    rc.near = 0.05; rc.far = 2000;
    const h = rc.intersectObject(this.surfaceRoot, true).find((x) => isShown(x.object));
    if (!h) return this.cb.onHover?.(null);
    const normal = h.face.normal.clone().applyNormalMatrix(_n3.getNormalMatrix(h.object.matrixWorld)).normalize();
    const lux = this.luxAt(h.point, normal), real = mode === 'pattern';
    if (real) {
      if (normal.dot(rc.ray.direction) > 0) normal.negate();
      lux.light = this.lightAt(h.point, normal); lux.black = this.blackAt(h.point, normal);
      lux.rho = lumOf(rhoOf([].concat(h.object.material)[0]));
    }
    const r = this.renderer.domElement.getBoundingClientRect();
    this.cb.onHover?.({ x: e.clientX - r.left, y: e.clientY - r.top, gain: this.project.objects.find((x) => x.id === h.object.userData.objId)?.gain ?? 1, ...lux });
  }

  /** 현재 시점(카메라 위치와 바라보는 점) */
  getView() {
    const r = (v) => v.toArray().map((x) => +x.toFixed(3));
    const target = this.navMode === 'unreal' ? this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(this.camera.position.distanceTo(this.orbit.target) || 10).add(this.camera.position) : this.orbit.target;
    return { pos: r(this.camera.position), target: r(target) };
  }
  setView(v) {
    this.camera.position.fromArray(v.pos);
    this.orbit.target.fromArray(v.target);
    this.camera.lookAt(this.orbit.target);
    this.orbit.update();
  }
  /** 기즈모 스냅: 이동·크기 step(m), 회전 5° (0이면 끔) */
  setSnap(step) {
    this.snapStep = step || 0;
    this.gizmo?.setTranslationSnap(step || null);
    this.gizmo?.setRotationSnap(step ? 5 * D2R : null);
  }

  /** (x, z) 위치에서 사람이 설 수 있는 가장 높은 바닥의 높이(머리 위 3m 아래에서 찾는다). 없으면 null */
  floorAt(x, z) {
    this.scene.updateMatrixWorld(true);
    const hit = this._hit(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0), 60);
    return hit ? hit.point.y : null;
  }

  /**
   * 지금 시점 안에서 새 요소를 놓을 바닥 자리. 화면 가운데 조금 아래로 쏜 선이 바닥(위를 향한 면)에
   * 닿으면 그 점, 아니면 시선 앞쪽 바닥. size(m)만큼은 화면에 들어오게 카메라에서 띄운다.
   * 반환: { pos:[x,y,z], yaw(도, 카메라 쪽을 보게), right:Vector3(화면 오른쪽, 수평) }
   */
  viewSpot(size = 1) {
    this.scene.updateMatrixWorld(true);
    const cam = this.camera, cp = cam.position;
    const dir = cam.getWorldDirection(new THREE.Vector3());
    // 수평 앞 방향(바로 내려다보면 화면 위쪽을 앞으로)
    const fwd = new THREE.Vector3(dir.x, 0, dir.z);
    if (fwd.lengthSq() < 1e-4) fwd.copy(new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion)).setY(0);
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    // 물체 크기가 세로 화각의 절반쯤을 차지하는 거리 이상으로 띄운다
    const tanH = Math.tan((cam.fov * D2R) / 2);
    const minD = Math.max(2.5, (size * 1.1) / (2 * tanH * Math.min(1, cam.aspect)));
    let p = null;
    this.raycaster.setFromCamera(new THREE.Vector2(0, -0.15), cam);
    const ray = this.raycaster.ray.direction.clone();
    const h = this._hit(cp.clone(), ray, 400);
    if (h?.face && h.distance < 120) {
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      if (n.y > 0.6) p = h.point.clone();   // 바닥·단 윗면
    }
    if (!p) {
      // 시선이 바닥 높이 평면과 만나는 점(위를 보고 있으면 시선 앞쪽)
      const fy = this.floorAt(cp.x, cp.z);
      const y0 = fy != null && fy < cp.y - 0.3 ? fy : Math.min(0, cp.y - 1.5);
      let t = ray.y < -0.02 ? (y0 - cp.y) / ray.y : Infinity;
      // 벽·건물에 먼저 막히면 그 앞(카메라 쪽)에 둔다
      if (h && h.distance < Math.min(t, 120)) t = Math.max(0.5, h.distance - (size * 0.6 + 0.5) / Math.max(0.3, Math.hypot(ray.x, ray.z)));
      if (t < 120) {
        p = cp.clone().addScaledVector(ray, t);
        const fl = this.floorAt(p.x, p.z);
        p.y = fl != null && fl < cp.y ? fl : y0;
      }
      else {
        const tgt = this.navMode === 'unreal' ? null : this.orbit.target;
        const d = Math.min(30, Math.max(minD, tgt ? Math.hypot(tgt.x - cp.x, tgt.z - cp.z) : 10));
        p = cp.clone().addScaledVector(fwd, d);
        const fl = this.floorAt(p.x, p.z);
        p.y = fl != null && fl < cp.y ? fl : y0;
      }
    }
    // 너무 가까우면 화면에 다 안 들어오니 시선 방향으로 밀어낸다(화면에서는 위로 올라간다)
    const flat = Math.hypot(p.x - cp.x, p.z - cp.z);
    if (flat < minD) {
      p.addScaledVector(fwd, minD - flat);
      const fl = this.floorAt(p.x, p.z);
      if (fl != null && fl < cp.y) p.y = fl;
    }
    const yaw = Math.atan2(cp.x - p.x, cp.z - p.z) / D2R;
    return { pos: p.toArray().map((v) => +v.toFixed(2)), yaw: Math.round(yaw), right };
  }
  /** 월드 좌표 점이 지금 화면 안(가장자리 여유 margin, NDC)에 보이는지 */
  inView(pos, margin = 0.9) {
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3().fromArray(pos).project(this.camera);
    return v.z > -1 && v.z < 1 && Math.abs(v.x) <= margin && Math.abs(v.y) <= margin;
  }

  startAimPick() { this.aimPick = true; this.container.classList.add('picking'); }

  // ── 줄자 ──────────────────────────────────────────────
  /** 줄자 모드 켜기/끄기. 켜진 동안 표면이나 프로젝터를 두 번 클릭하면 onMeasure(a, b)를 부른다 */
  setMeasureMode(on) {
    this.measure = on ? { a: null, hover: null } : null;
    this.container.classList.toggle('picking', !!on);
    this._drawMeasures();
  }
  /** 클릭 지점: 프로젝터를 누르면 렌즈 중심, 아니면 표면 위 점 */
  _measurePoint(rc) {
    const ph = rc.intersectObject(this.rigRoot, true).find((x) => x.object.userData.projId && isShown(x.object));
    const sh = rc.intersectObject(this.surfaceRoot, true).find((x) => isShown(x.object));
    if (ph && (!sh || ph.distance < sh.distance)) return this.rigs.get(ph.object.userData.projId).group.getWorldPosition(new THREE.Vector3());
    return sh ? sh.point.clone() : null;
  }
  /** 저장된 치수선과 그리는 중인 선을 다시 만든다 */
  _drawMeasures() {
    if (!this.measureRoot) {
      this.measureRoot = new THREE.Group();
      this.measureRoot.renderOrder = 10;
      this.helperRoot.add(this.measureRoot);
      this.measureMat = new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true });
      this.measureDot = new THREE.MeshBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true });
      this.measureGeo = new THREE.SphereGeometry(1, 10, 8);
    }
    for (const c of [...this.measureRoot.children]) { this.measureRoot.remove(c); if (c.isLine) c.geometry.dispose(); }
    const seg = (a, b) => {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), this.measureMat);
      line.renderOrder = 10; line.frustumCulled = false;
      this.measureRoot.add(line);
      for (const p of [a, b]) {
        const dot = new THREE.Mesh(this.measureGeo, this.measureDot);
        dot.position.copy(p); dot.scale.setScalar(Math.max(0.03, a.distanceTo(b) * 0.006)); dot.renderOrder = 10;
        this.measureRoot.add(dot);
      }
    };
    for (const m of this.project?.measures || []) seg(new THREE.Vector3().fromArray(m.a), new THREE.Vector3().fromArray(m.b));
    if (this.measure?.a) seg(this.measure.a, this.measure.hover || this.measure.a);
    this._rebuildLabels();
    if (this.measure?.a && this.measure.hover) {
      const { a, hover } = this.measure;
      const el = document.createElement('div');
      el.className = 'ms-label live';
      el.innerHTML = `<b>${fmtLen(a.distanceTo(hover))}</b>`;
      this.labelLayer.appendChild(el);
      this.labels.push({ el, point: a.clone().lerp(hover, 0.5), main: true });
    }
  }

  // ── 13점 라벨 ─────────────────────────────────────────
  _rebuildLabels() {
    this.labelLayer.textContent = '';
    this.labels = [];
    const s = this.project?.settings;
    if (!s) return;
    const add = (cls, html, point, title) => {
      const el = document.createElement('div');
      el.className = cls;
      el.innerHTML = html;
      if (title) el.title = title;
      this.labelLayer.appendChild(el);
      this.labels.push({ el, point, main: cls !== 'pt-label' });
    };
    // 줄자 치수
    for (const m of this.project.measures || []) {
      const a = new THREE.Vector3().fromArray(m.a), b = new THREE.Vector3().fromArray(m.b);
      add('ms-label', `<b>${fmtLen(a.distanceTo(b))}</b>`, a.clone().lerp(b, 0.5));
    }
    const id = this.selection?.kind === 'projector' ? this.selection.id : null;
    const info = id && this.stats.points.get(id);
    const list13 = info && s.showPoints && ['absolute', 'norm', 'deviation'].includes(s.mode);
    // 켜진 모든 프로젝터의 합계 조도(13점 숫자가 나오는 동안은 겹치지 않게 뺀다)
    if (s.showLux !== false && !list13) for (const z of this.stats.zones || []) {
      const el = document.createElement('div'), box = document.createElement('div'), b = document.createElement('b');
      el.className = 'lux-label';
      b.textContent = `${z.parts.length > 1 ? '합계 ' : ''}${fmtLux(z.lux)} lx`;
      box.append(b);
      const row = document.createElement('span');
      for (const x of z.parts) {
        const i = document.createElement('i');
        i.style.background = this.project.projectors.find((p) => p.id === x.id)?.color || '#fff';
        row.append(i, ...(z.parts.length > 1 ? [fmtLux(x.lux)] : []));
      }
      if (z.parts.length > 1) box.append(row); else box.prepend(...row.childNodes);
      el.append(box);
      this.labelLayer.appendChild(el);
      this.labels.push({ el, point: z.point, main: true, lux: box });
    }
    if (!info) return;
    // 선택한 프로젝터의 화면 크기·투사 거리
    if (s.showDims !== false && info.center) {
      const c = info.center;
      add('dim-label', `<b>${fmtLen(c.width)} × ${fmtLen(c.height)} · 거리 ${fmtLen(c.distance)}</b>`, c.point);
    }
    if (!list13) return;
    info.list.forEach((pt, i) => {
      if (!pt) return;
      const el = document.createElement('div');
      el.className = 'pt-label';
      el.innerHTML = `<i></i><b>${fmtLux(pt.lux)}</b>`;
      el.title = `측정점 ${i + 1}`;
      this.labelLayer.appendChild(el);
      this.labels.push({ el, point: pt.point });
    });
  }

  _placeLabels(cam, rect) {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const taken = [];   // 이미 놓은 합계 조도 글상자: 멀리서 보아 겹침이 많은 구간부터 자리를 잡는다
    for (const l of this.labels) {
      _v.copy(l.point).project(cam);
      const ok = _v.z > -1 && _v.z < 1 && Math.abs(_v.x) <= 1 && Math.abs(_v.y) <= 1 && !(rect && l.main);
      l.el.style.display = ok ? '' : 'none';
      if (!ok) continue;
      const x = rect ? rect.x + ((_v.x + 1) / 2) * rect.w : ((_v.x + 1) / 2) * w;
      const y = rect ? rect.y + ((1 - _v.y) / 2) * rect.h : ((1 - _v.y) / 2) * h;
      if (l.lux) {
        l.w ||= l.lux.offsetWidth; l.h ||= l.lux.offsetHeight;   // 크기는 처음 한 번만 잰다
        const clash = (yy) => taken.some((t) => Math.abs(t.x - x) < (t.w + l.w) / 2 + 2 && Math.abs(t.y - yy) < (t.h + l.h) / 2 + 2);
        const at = [y, y - 32, y + 32].find((yy) => !clash(yy));   // 겹치면 위아래로 조금 비키고, 그래도 겹치면 숨긴다(값은 씬 분석 표에 남는다)
        if (at === undefined) { l.el.style.display = 'none'; continue; }
        taken.push({ x, y: at, w: l.w, h: l.h });
        l.el.style.transform = `translate(${x.toFixed(1)}px, ${at.toFixed(1)}px)`;
        continue;
      }
      l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }

  // ── 렌더 ──────────────────────────────────────────────
  setLensView(id, expanded = false) { this.lens = { id, expanded: !!id && expanded }; this._syncNav(); this.requestRender(); }

  /** 'orbit'(기본 오빗) | 'unreal'(언리얼식 비행) */
  setNavMode(mode) { this.navMode = mode === 'unreal' ? 'unreal' : 'orbit'; this._syncNav(); this._lookAtTarget(); }
  _syncNav(busy = false) {
    const free = !busy && !this.lens.expanded;
    this.orbit.enabled = free && this.navMode === 'orbit';
    this.fly.enabled = free && this.navMode === 'unreal';
  }
  _lookAtTarget() { if (this.navMode === 'unreal') this.camera.lookAt(this.orbit.target); }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    // 레티나에서 픽셀 배율 상한: 화질 단계마다 다르게(GFX.pr). 창을 다른 모니터로 옮길 때도 여기서 다시 맞춘다
    const pr = Math.min(window.devicePixelRatio || 1, GFX[this.gfx]?.pr ?? 2);
    if (this.renderer.getPixelRatio() !== pr) this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.requestRender();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /**
   * 깊이·그림자 지도가 달라지는 것만 모은 값: 표면 오브젝트의 위치·회전·크기, 표시 여부, 스크린 종류, 다시 만든 횟수.
   * 프로젝터 밝기·색, 조명 밝기·색, 선택처럼 그림자 모양과 상관없는 변경에는 이 값이 그대로라 깊이 지도를 다시 그리지 않는다
   */
  _geoKey() {
    const k = [this._geoVer || 0, this.objs.size];
    for (const g of this.objs.values()) {
      g.updateMatrixWorld();
      let n = 0;
      g.traverse((m) => { if (m.isMesh && m.visible) n++; });
      k.push(g.id, g.visible ? 1 : 0, g.userData.pass || 0, g.userData.see || 0, n, ...g.matrixWorld.elements);
    }
    return k;
  }
  /** 카메라 하나의 깊이 지도 열쇠: 그 카메라의 위치·방향·투사 행렬 + 표면 열쇠 */
  static _camKey(cam, extra) { return [...cam.matrixWorld.elements, ...cam.projectionMatrix.elements, ...extra]; }
  static _same(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  /** 깊이·그림자 지도를 다음 갱신 때 무조건 다시 그리게 한다(화질 변경·렌더 타깃 교체 등) */
  _forgetShadows() { this._depthKeys = []; this._scrimKey = null; this._lightKeys = []; this._sunKey = null; }

  _updateDepth() {
    const rigs = this.activeRigs();
    const geo = this._geoKey();
    this._depthKeys ||= []; this._lightKeys ||= [];
    const r = this.renderer;
    this.scene.updateMatrixWorld(true);
    this.helperRoot.visible = false; this.rigRoot.visible = false; this.lightRoot.visible = false; this.beamRoot.visible = false;
    const gv = this.gizmoHelper?.visible;
    if (this.gizmoHelper) this.gizmoHelper.visible = false;
    const bg = this.scene.background;
    this.scene.background = null;
    this.scene.overrideMaterial = this.depthMat;
    const sh = this.shared;
    // 빛이 지나가는 면(천·샤막)은 가리는 물체에서 빼고, 프로젝터마다 "가장 가까운 투과면까지 거리 + 투과율"을 따로 그려 둔다
    const groups = [...this.objs.values()], vis = groups.map((g) => g.visible);
    const thru = groups.filter((g, k) => vis[k] && g.userData.pass > 0);
    for (const g of thru) g.visible = false;
    rigs.forEach((rig, i) => {
      if (!this.depthTargets[i]) {
        const rt = new THREE.WebGLRenderTarget(DEPTH_SIZE, DEPTH_SIZE, { depthBuffer: true });
        rt.depthTexture = new THREE.DepthTexture(DEPTH_SIZE, DEPTH_SIZE, THREE.UnsignedIntType);
        rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.NearestFilter;
        this.depthTargets[i] = rt;
      }
      rig.cam.updateMatrixWorld(true);
      rig.cam.matrixWorldInverse.copy(rig.cam.matrixWorld).invert();
      const dk = Engine._camKey(rig.cam, geo);
      if (!Engine._same(dk, this._depthKeys[i])) {   // 프로젝터나 표면이 움직였을 때만 다시 그린다
        this._depthKeys[i] = dk;
        r.setRenderTarget(this.depthTargets[i]);
        r.clear();
        r.render(this.scene, rig.cam);
      }
      sh.uPV.value[i].multiplyMatrices(rig.cam.projectionMatrix, rig.cam.matrixWorldInverse);
      rig.group.getWorldPosition(sh.uPPos.value[i]);
      sh.uPInfo.value[i].set(rig.o.flux, rig.o.W * rig.o.H, NEAR, FAR);
      sh.uPEdge.value[i].set(rig.o.edge, rig.o.wx, rig.o.ax, rig.o.ay);
      sh.uPBlack.value[i] = rig.o.black;
      sh.uPPx.value[i] = (rig.o.W * 1000) / rig.o.model.res[0];
      if (rig.o.warp) sh.uPWarp.value[i].copy(rig.o.warp.inv); else sh.uPWarp.value[i].identity();
      sh.uPColor.value[i].set(this.project.projectors.find((p) => p.id === rig.id).color);
      sh.uDepth.value[i] = this.depthTargets[i].depthTexture;
    });
    for (let i = rigs.length; i < MAX_PROJECTORS; i++) sh.uDepth.value[i] = sh._blankDepth;
    sh.uCount.value = rigs.length;
    const scrimKey = thru.length && rigs.length ? [...this._depthKeys.slice(0, rigs.length).flat(), ...thru.map((g) => g.id)] : null;
    if (scrimKey && Engine._same(scrimKey, this._scrimKey)) { sh.uScrim.value = this.scrimTarget.texture; sh.uScrimOn.value = 1; }
    else if (scrimKey) {
      this._scrimKey = scrimKey;
      if (!this.scrimTarget) {
        this.scrimTarget = new THREE.WebGLRenderTarget(SCRIM_SIZE * 4, SCRIM_SIZE * 2, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
        this.scrimTarget.texture.colorSpace = THREE.NoColorSpace;
        this.scrimMat = new THREE.ShaderMaterial({
          side: THREE.DoubleSide, uniforms: { uFar: { value: FAR }, uT: { value: 0 } },
          vertexShader: 'varying float vW; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); vW = gl_Position.w; }',
          fragmentShader: 'uniform float uFar; uniform float uT; varying float vW; void main() { vec3 e = fract(clamp(vW / uFar, 0.0, 0.9999) * vec3(1.0, 255.0, 65025.0)); e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0); gl_FragColor = vec4(e, uT); }',
        });
      }
      const st = this.scrimTarget, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
      for (const g of groups) g.visible = false;
      this.scene.overrideMaterial = this.scrimMat;
      r.setClearColor(0xffffff, 1);
      st.viewport.set(0, 0, SCRIM_SIZE * 4, SCRIM_SIZE * 2); st.scissorTest = false;
      r.setRenderTarget(st); r.clear();
      const auto = r.autoClear; r.autoClear = false;
      rigs.forEach((rig, i) => {
        const x = (i % 4) * SCRIM_SIZE, y = Math.floor(i / 4) * SCRIM_SIZE;
        st.viewport.set(x, y, SCRIM_SIZE, SCRIM_SIZE); st.scissor.set(x, y, SCRIM_SIZE, SCRIM_SIZE); st.scissorTest = true;
        r.setRenderTarget(st);
        for (const g of thru) { g.visible = true; this.scrimMat.uniforms.uT.value = g.userData.pass; r.render(this.scene, rig.cam); g.visible = false; }
      });
      r.autoClear = auto; r.setClearColor(cc, ca);
      this.scene.overrideMaterial = this.depthMat;
      sh.uScrim.value = st.texture; sh.uScrimOn.value = 1;
    } else { sh.uScrimOn.value = 0; this._scrimKey = null; }
    // 조명과 작업등: 샤막(비쳐 보이는 면)은 빛을 막지 않는 것으로, 천과 판은 막는 것으로 본다
    groups.forEach((g, k) => { g.visible = vis[k] && !(g.userData.see > 0); });
    this._updateLights(geo);
    this._updateSun(geo);
    groups.forEach((g, k) => { g.visible = vis[k]; });
    r.setRenderTarget(null);
    this.scene.overrideMaterial = null;
    this.scene.background = bg;
    this.helperRoot.visible = true; this.rigRoot.visible = true; this.lightRoot.visible = true; this.beamRoot.visible = true;
    if (this.gizmoHelper) this.gizmoHelper.visible = gv;
    this.activeIds = rigs.map((x) => x.id);
  }

  /**
   * 입력이 있을 때만 다시 그리도록 깨우는 이벤트들. 화면을 바꾸는 일은 거의 다 마우스·키보드·입력칸에서 시작하므로
   * 여기서 몇 프레임을 요청해 두고, 그 밖의 경로(파일 로딩 등)는 _tick의 1초 간격 확인 렌더가 받아 준다.
   */
  _bindWake() {
    const wake = () => this.requestRender(3);
    const opt = { capture: true, passive: true };
    const ev = ['pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'input', 'change', 'click', 'dragend', 'drop'];
    const moveAny = (e) => { if (e.buttons) wake(); };   // 슬라이더·숫자 끌기
    for (const t of ev) window.addEventListener(t, wake, opt);
    window.addEventListener('pointermove', moveAny, opt);
    this.container.addEventListener('pointermove', wake, opt);   // 3D 화면 위에서는 호버 표시 때문에 항상
    const vis = () => { if (!document.hidden) { this._clock = performance.now(); this.requestRender(3); } };
    document.addEventListener('visibilitychange', vis);
    this.orbit.addEventListener('change', wake);
    this._unwake = () => {
      for (const t of ev) window.removeEventListener(t, wake, opt);
      window.removeEventListener('pointermove', moveAny, opt);
      document.removeEventListener('visibilitychange', vis);
    };
  }

  _tick = (t = performance.now()) => {
    if (this._sleeping) return;
    this._raf = requestAnimationFrame(this._tick);
    if (!this.project || document.hidden) return;   // 창이 가려지거나 최소화되면 아무것도 하지 않는다
    // 프레임 상한 60fps: 120Hz(ProMotion) 화면에서도 두 번에 한 번만 그린다
    // 다른 앱(애프터 이펙트 등)이 앞에 있으면 30fps로 더 낮춘다
    // 사용자가 고른 프레임 상한(60 또는 30)이 있으면 그보다 빨리 그리지 않는다
    const cap = 1000 / (this.fpsCap || 60);
    const focused = document.hasFocus(), step = Math.max(cap, focused ? FRAME_MS : FRAME_MS * 2);
    // 문턱을 한 프레임의 3/4로 둔다: rAF 간격이 조금씩 흔들려도(부하가 걸린 60Hz에서 14~19ms) 프레임을 건너뛰지 않고,
    // 120Hz(8.3ms 간격)에서는 정확히 두 번에 한 번만 그린다
    if (t - (this._frameAt || 0) < step * 0.75) return;
    this._frameAt = t;
    const now = performance.now(), dt = (now - this._clock) / 1000;
    this._clock = now;
    if (this.navMode === 'orbit') this.orbit.update(); else this.fly.update(dt);
    let draw = this._want > 0 || this.dragging || this.fly.flying;
    if (this.dirty) { this._updateDepth(); this.dirty = false; this.atlasDirty = true; draw = true; }
    // 입력 영상: 새 프레임이 들어온 때만 아틀라스를 다시 굽는다. 다른 이유 없이 영상만 바뀌면 최대 LIVE_FPS로
    let liveNew = false;
    if (this.atlasLive && !this.atlasDirty) {
      let sig = 0;
      for (const src of this.contents.values()) if (src.live) sig += src.frame ?? now;   // frame이 없으면 늘 새 프레임으로 본다
      liveNew = sig !== this._liveSig && now - (this._liveAt || 0) >= Math.max(cap, 1000 / (focused ? 60 : LIVE_FPS)) * 0.75;
      if (liveNew) { this._liveSig = sig; this._liveAt = now; }
    }
    if (this.atlasDirty || liveNew) { this._updateAtlas(); this._bounceWant = true; draw = true; }
    if (this._bounceWant && (GFX[this.gfx]?.pbr || this.shared.uReal.value.x) && now - (this._bounceAt || 0) >= BOUNCE_MS) this._readBounce(now);
    const sel = this.selection?.kind === 'projector' ? (this.activeIds || []).indexOf(this.selection.id) : -1;
    if (this.shared.uSelected.value !== sel) { this.shared.uSelected.value = sel; draw = true; }
    // 카메라가 코드로 옮겨진 경우(시점 불러오기·맞추기 등)도 잡는다
    const cam = this.camera;
    cam.updateMatrixWorld();
    const key = this._camKey || (this._camKey = new Float64Array(33));
    const me = cam.matrixWorld.elements, pe = cam.projectionMatrix.elements;
    let camMoved = false;
    for (let i = 0; i < 16; i++) {
      if (key[i] !== me[i]) { key[i] = me[i]; camMoved = true; }
      if (key[16 + i] !== pe[i]) { key[16 + i] = pe[i]; camMoved = true; }
    }
    const W = this.container.clientWidth;
    if (key[32] !== W) { key[32] = W; camMoved = true; }
    if (camMoved) draw = true;
    if (draw) this._activeAt = now;
    else if (this.atlasLive || this._bounceBusy || now - (this._activeAt || 0) < SETTLE_MS) {
      if (now - (this._drawnAt || 0) < SAFETY_MS) return;   // 바뀐 게 없으면 쉰다(변화 직후 몇 초는 1초에 한 번 확인 삼아 그림)
    } else {
      // 한동안 아무 변화가 없으면 rAF를 멈춘다: 다른 앱(애프터 이펙트 등)과 같이 켜 두었을 때 프레임마다 깨어나는 비용까지 없앤다
      cancelAnimationFrame(this._raf);
      this._sleeping = true;
      this._pollTimer = setTimeout(this._poll, POLL_MS);
      return;
    }
    if (this._want > 0) this._want--;
    this._drawnAt = now;
    this._render();
  };

  _render() {
    const r = this.renderer;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (this.stage) return this._renderStage(w, h);
    const lensRig = this.lens.id && this.rigs.get(this.lens.id);
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    r.clear();
    this.lensRect = null;
    if (lensRig && this.lens.expanded) {
      const a = lensRig.o.aspect;
      let vw = w - 32, vh = vw / a;
      if (vh > h - 32) { vh = h - 32; vw = vh * a; }
      const rect = { x: (w - vw) / 2, y: (h - vh) / 2, w: vw, h: vh };
      this._renderLens(lensRig, rect, h);
      this._placeLabels(lensRig.cam, rect);
      this.lensRect = rect;
      return;
    }
    this._draw();
    this._placeLabels(this.camera);
    if (lensRig) {
      const a = lensRig.o.aspect;
      const vw = Math.min(360, w * 0.32), vh = vw / a;
      const rect = { x: 14, y: h - vh - 14, w: vw, h: vh };
      this._renderLens(lensRig, rect, h);
      this.lensRect = rect;
    }
    this.cb.onFrame?.(this.lensRect);
  }

  /** 무대 뷰: 프로젝터·투사 범위 선·격자·줄자·기즈모·라벨 없이 무대만 */
  _renderStage(w, h) {
    const r = this.renderer;
    const gv = this.gizmoHelper?.visible;
    this.helperRoot.visible = false; this.rigRoot.visible = false; this.lightRoot.visible = false;
    if (this.gizmoHelper) this.gizmoHelper.visible = false;
    const sel = this.shared.uSelected.value;
    this.shared.uSelected.value = -1;
    const house = [];
    this.surfaceRoot.traverse((o) => { if (o.userData.house && o.visible) { house.push(o); o.visible = false; } });
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    r.clear();
    this._draw();
    this.shared.uSelected.value = sel;
    for (const o of house) o.visible = true;
    this.helperRoot.visible = true; this.rigRoot.visible = true; this.lightRoot.visible = true;
    if (this.gizmoHelper) this.gizmoHelper.visible = gv;
    this.lensRect = null;
    this.cb.onFrame?.(null);
  }

  /**
   * 무대 뷰 켜고 끄기. 켜면 지금 시점을 기억해 두고 객석 정면에서 투사 화면과 그 아래 무대 바닥이 꽉 차게 맞춘다.
   * 끄면 원래 시점과 화각으로 돌아간다.
   */
  setStageView(on) {
    if (!!on === !!this.stage) return;
    if (on) {
      this.stage = { prev: this.getView(), fov: this.camera.fov, edges: false };
      this.frameStage();
    } else {
      const { prev, fov } = this.stage;
      this.stage = null;
      this.camera.fov = fov; this.camera.updateProjectionMatrix();
      this.setView(prev);
    }
    this.labelLayer.hidden = !!on;
    this._syncNav();
    if (this.project) this.applySettings();
  }
  setStageEdges(on) { if (this.stage) { this.stage.edges = !!on; this.applySettings(); } }

  /** 투사 화면(없으면 씬 전체)을 정면에서, 무대 바닥까지 들어오게 맞춘다 */
  frameStage() {
    if (!this.project) return;
    this.scene.updateMatrixWorld(true);
    const pts = [], normal = new THREE.Vector3();
    for (const rig of this.activeRigs()) {
      const c = this.castImagePoint(rig, 0.5, 0.5);
      if (!c) continue;
      const toP = rig.group.getWorldPosition(new THREE.Vector3()).sub(c.point);
      normal.addScaledVector(c.normal, c.normal.dot(toP) < 0 ? -1 : 1);   // 프로젝터가 있는 쪽(앞 투사면 객석 쪽)
      pts.push(c.point);
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) {
        const hit = this.castImagePoint(rig, u, v);
        if (hit) pts.push(hit.point);
      }
    }
    normal.y = 0;
    if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
    normal.normalize();
    if (!pts.length) {   // 프로젝터가 없거나 아무 데도 안 닿음: 보이는 오브젝트 전체
      const box = new THREE.Box3();
      for (const g of this.objs.values()) {
        const o = this.project.objects.find((x) => x.id === g.userData.objId);
        if (o && o.type !== 'ground' && g.visible) box.expandByObject(g);
      }
      if (box.isEmpty()) box.set(new THREE.Vector3(-8, 0, -2), new THREE.Vector3(8, 6, 2));
      for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    }
    // 화면 아래의 무대 바닥: 화면 앞 0.5m에서 아래로 쏜 첫 면
    let floorY = Infinity;
    const down = new THREE.Vector3(0, -1, 0);
    for (const p of pts.slice()) {
      const hit = this._hit(p.clone().addScaledVector(normal, 0.5).setY(p.y + 0.05), down);
      if (hit && hit.point.y < floorY) floorY = hit.point.y;
    }
    if (floorY === Infinity) floorY = Math.min(...pts.map((p) => p.y));
    // 정면 기준 좌우(right)·위(y)·앞(normal) 좌표로 범위를 잰다
    const right = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
    let x0 = Infinity, x1 = -Infinity, y1 = -Infinity, back = Infinity;
    for (const p of pts) {
      const x = p.dot(right);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, p.y); back = Math.min(back, p.dot(normal));
    }
    const y0 = Math.min(floorY, y1 - 1), cx = (x0 + x1) / 2;
    // 무대 앞 끝: 화면 아래에서 객석 쪽으로 가며 바닥이 같은 높이로 이어지는 데까지. 앞 끝 바닥까지 아래쪽에 들어오게 한다(그 위에 선 배우 발이 잘리지 않게)
    const base = right.clone().multiplyScalar(cx).addScaledVector(normal, back);
    let edge = back;
    for (let d = 0.5; d < 30; d += 0.25) {
      const o = base.clone().addScaledVector(normal, d).setY(floorY + 0.3);
      const hit = this._hit(o, down, 1);
      if (!hit || hit.point.y < floorY - 0.1) break;
      edge = back + d;
    }
    const fit = [...pts.map((p) => [p.dot(right), p.y, p.dot(normal)]), [x0, y0, back], [x1, y0, back], [cx, y0, edge]];
    // 정면 원근 맞춤: 화면 높이 가운데를 수평으로 바라보는 카메라가 모든 점을 담는 가장 가까운 거리
    // 세로로 긴 화면(휴대폰)은 같은 화각이면 카메라가 객석 뒤쪽 깊숙이 물러나 객석 단에 무대가 가린다 → 가로 화각이 유지되게 세로 화각을 넓힌다
    const a = this.camera.aspect, fov = a >= 1 ? 30 : Math.min(75, 2 * Math.atan(Math.tan(22 * D2R) / a) / D2R);
    const t = Math.tan((fov * D2R) / 2), margin = 1.05, cy = (y0 + y1) / 2;
    let camN = edge + 2;
    for (const [x, y, n] of fit) camN = Math.max(camN, n + margin * Math.max(Math.abs(x - cx) / (t * a), Math.abs(y - cy) / t));
    const target = right.clone().multiplyScalar(cx).addScaledVector(normal, back).setY(cy);
    const pos = right.clone().multiplyScalar(cx).addScaledVector(normal, camN).setY(cy);
    this.camera.fov = fov;
    this.camera.far = Math.max(this.camera.far, (camN - back) * 4); this.camera.updateProjectionMatrix();
    this.setView({ pos: pos.toArray(), target: target.toArray() });
    this.shared.uStage.value.set(normal.x * 0.8, 0.6, normal.z * 0.8, floorY);
  }

  _renderLens(rig, rect, h) {
    const r = this.renderer;
    this.helperRoot.visible = false; rig.group.visible = false; this.lightRoot.visible = false; this.beamRoot.visible = false;
    if (rig.hang) rig.hang.visible = false;
    const gv = this.gizmoHelper?.visible;
    if (this.gizmoHelper) this.gizmoHelper.visible = false;
    const others = [];
    for (const x of this.rigs.values()) if (x !== rig) { others.push([x.frustum, x.frustum.visible]); x.frustum.visible = false; }
    r.setScissorTest(true);
    r.setScissor(rect.x, h - rect.y - rect.h, rect.w, rect.h);
    r.setViewport(rect.x, h - rect.y - rect.h, rect.w, rect.h);
    r.clear();
    r.render(this.scene, rig.cam);
    r.setScissorTest(false);
    const p = this.project.projectors.find((x) => x.id === rig.id);
    this.helperRoot.visible = true; rig.group.visible = p.visible !== false; this.lightRoot.visible = true; this.beamRoot.visible = true;
    if (rig.hang) rig.hang.visible = p.visible !== false;
    if (this.gizmoHelper) this.gizmoHelper.visible = gv;
    for (const [f, v] of others) f.visible = v;
    this.cb.onFrame?.(rect);
  }

  /** 아틀라스 한 칸의 가로 픽셀을 정해 렌더 타깃을 만든다(GPU 최대 텍스처 크기에 맞춰 줄임) */
  /** 아틀라스: 4×2칸, 한 칸이 입력 화질([가로, 세로]) 크기. GPU 텍스처 한도를 넘으면 비율을 지키며 줄인다 */
  _makeAtlas([w, h]) {
    const max = this.renderer.capabilities.maxTextureSize;
    const k = Math.min(1, Math.floor(max / 4) / w, Math.floor(max / 2) / h);
    const cw = Math.max(1, Math.floor(w * k)), ch = Math.max(1, Math.floor(h * k));
    return new THREE.WebGLRenderTarget(cw * 4, ch * 2, { depthBuffer: false });
  }
  /** 입력 화질([가로, 세로])을 바꾸면 아틀라스를 새 크기로 다시 만든다 */
  setInputQuality(quality) {
    const next = this._makeAtlas(quality);
    this.atlas.dispose();
    this.atlas = next;
    this.shared.uPattern.value = next.texture;
    this.atlasDirty = true;
  }

  snapshot(maxW = 1280) {
    const prev = this.gizmoHelper?.visible;
    if (this.gizmoHelper) this.gizmoHelper.visible = false;
    this._render();
    if (this.gizmoHelper) this.gizmoHelper.visible = prev;
    const src = this.renderer.domElement;
    const s = Math.min(1, maxW / src.width);
    const c = document.createElement('canvas');
    c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  }

  /**
   * 지금 3D 화면을 PNG로 (이동·회전 기즈모는 빼고 찍는다).
   * scale > 1이면 같은 구도를 화면 해상도의 scale배 픽셀로 다시 렌더링한다(GPU 한도에 맞춰 줄임).
   */
  screenshot(scale = 1) {
    const prev = this.gizmoHelper?.visible;
    if (this.gizmoHelper) this.gizmoHelper.visible = false;
    const r = this.renderer, pr = r.getPixelRatio();
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const limit = Math.min(8192, r.capabilities.maxTextureSize);
    const s = Math.max(1, Math.min(scale, limit / (Math.max(w, h) * pr)));
    if (s > 1) { r.setPixelRatio(pr * s); r.setSize(w, h); }
    this._render();
    if (this.gizmoHelper) this.gizmoHelper.visible = prev;
    // preserveDrawingBuffer라 다음 프레임 전까지 버퍼가 남아 있다. 2D 캔버스로 옮겨 두고 PNG로 굽는다
    const src = this.renderer.domElement;
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    if (s > 1) { r.setPixelRatio(pr); r.setSize(w, h); this._render(); }
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('PNG 변환 실패'))), 'image/png'));
  }

  /** 본체(렌즈·행잉 리그 제외)의 월드 기준 최저·최고 높이 — 설치 간격 확인용 */
  bodyExtent(id) {
    const rig = this.rigs.get(id);
    if (!rig?.bodyBox) return null;
    rig.group.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(rig.bodyBox);
    return { bottom: b.min.y, top: b.max.y };
  }

  /** 선택한 프로젝터(행잉 리그 포함)나 오브젝트를 가까이서 보기 */
  frameSelection() {
    const sel = this.selection;
    if (!sel) return this.frameAll();
    const box = new THREE.Box3();
    if (sel.kind === 'projector') {
      const rig = this.rigs.get(sel.id);
      box.expandByObject(rig.body);
      if (rig.hang) box.expandByObject(rig.hang);
    } else if (sel.kind === 'light') box.expandByObject(this.lamps.get(sel.id).group);
    else box.expandByObject(this.objs.get(sel.id));
    if (box.isEmpty()) return this.frameAll();
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    if (sel.kind === 'projector') { dir.set(0.75, 0.25, 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rigs.get(sel.id).group.rotation.y).normalize(); }
    this.orbit.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, size * 1.25 + 0.35);
    this._lookAtTarget();
  }

  frameAll() {
    const box = new THREE.Box3();
    for (const g of this.objs.values()) {
      const o = this.project.objects.find((x) => x.id === g.userData.objId);
      if (o && o.type !== 'ground' && g.visible) box.expandByObject(g);
    }
    for (const r of this.rigs.values()) box.expandByPoint(r.group.position);
    for (const l of this.lamps.values()) box.expandByPoint(l.group.position);
    if (box.isEmpty()) box.set(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 8, 10));
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
    this.orbit.target.copy(c);
    this.camera.position.copy(c).add(new THREE.Vector3(0.55, 0.42, 0.95).normalize().multiplyScalar(size * 0.95 + 4));
    this.camera.far = Math.max(2000, size * 6); this.camera.updateProjectionMatrix();
    this._lookAtTarget();
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    clearTimeout(this._pollTimer); this._sleeping = false;
    this._unwake?.();
    clearTimeout(this.statsTimer);
    this._ro.disconnect();
    this.gizmo?.dispose();
    this.orbit.dispose();
    this.fly.dispose();
    for (const g of this.objs.values()) this._disposeObj(g);
    for (const t of this.depthTargets) t.dispose();
    for (const id of [...this.lamps.keys()]) this._dropLamp(id);
    this.lightTarget?.dispose(); this.scrimTarget?.dispose(); this.scrimMat?.dispose();
    this.atlas.dispose(); this.patternTex.dispose();
    this.bounceRT?.dispose(); this.bounceMat?.dispose();
    this.measureGeo?.dispose(); this.measureMat?.dispose(); this.measureDot?.dispose();
    this.post?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
    this.container.textContent = '';
  }
}

function isShown(o) {
  for (let x = o; x; x = x.parent) if (!x.visible) return false;
  return true;
}
export function niceCeil(x) {
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= x) return m * p;
  return 10 * p;
}
/** 길이 표시: 1 m 미만은 cm */
export function fmtLen(x) {
  return x < 1 ? `${Math.round(x * 100)} cm` : `${x.toFixed(2)} m`;
}
export function fmtLux(x) {
  if (x >= 10000) return Math.round(x / 100) / 10 + 'k';
  return String(Math.round(x));
}
