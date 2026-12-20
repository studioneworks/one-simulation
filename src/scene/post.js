import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// 톤매핑: 어두운 무대 장면과 투사 영상의 색을 건드리지 않도록 0.8까지는 그대로 두고, 그보다 밝은 부분만 색조를 지키며 부드럽게 눌러 준다
// (ACES·Neutral 같은 기본 곡선은 어두운 회색을 더 어둡게 하거나 채도를 바꿔 영상 색 확인에 맞지 않는다)
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < 0.8 ) return color;
  float d = 0.2;
  float np = 1.0 - d * d / ( peak + d - 0.8 );
  color *= np / peak;
  float g = 1.0 - 1.0 / ( 0.15 * ( peak - np ) + 1.0 );
  return mix( color, vec3( np ), g );
}`);
export const TONE = THREE.CustomToneMapping;

// 화질 단계. off는 예전의 가벼운 화면 그대로, low는 물리 기반 재질·환경광·부드러운 그림자·톤매핑까지,
// mid·high는 여기에 구석 음영(AO)과 빛 번짐(블룸) 후처리를 더한다.
// pr: 레티나 화면에서 쓸 픽셀 배율 상한. 끔은 가벼워 2배 그대로, 낮음·중간은 1.5배(픽셀 수 약 44% 감소), 높음은 2배
export const GFX = {
  off: { name: '끔', pr: 2, pbr: 0, taps: 4, soft: 1, post: false, sun: 0 },
  low: { name: '낮음', pr: 1.5, pbr: 1, taps: 8, soft: 2, post: false, sun: 2048 },
  mid: { name: '중간', pr: 1.5, pbr: 1, taps: 12, soft: 2.5, post: true, aoScale: 0.5, aoSamples: 8, msaa: 2, sun: 2048 },
  high: { name: '높음', pr: 2, pbr: 1, taps: 20, soft: 3, post: true, aoScale: 1, aoSamples: 16, msaa: 4, sun: 4096 },
};
export const GFX_ORDER = ['off', 'low', 'mid', 'high'];

/** 구석 음영을 계산할 때 격자·기즈모·빛기둥처럼 표면이 아닌 것은 빼고 그린다 */
class AOPass extends GTAOPass {
  _overrideVisibility() {
    super._overrideVisibility();
    this._hid = (this.hide ? this.hide() : []).filter((o) => o && o.visible);
    for (const o of this._hid) o.visible = false;
  }
  _restoreVisibility() {
    for (const o of this._hid || []) o.visible = true;
    super._restoreVisibility();
  }
}

export class Post {
  constructor(renderer, scene, camera, hide) {
    this.renderer = renderer;
    this.key = '';
    this.scene = scene; this.camera = camera; this.hide = hide;
  }
  _build(q, w, h, pr) {
    this.dispose();
    const r = this.renderer, W = Math.max(1, Math.round(w * pr)), H = Math.max(1, Math.round(h * pr));
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: q.msaa });
    const c = (this.composer = new EffectComposer(r, rt));
    c.setPixelRatio(1); c.setSize(W, H);
    c.addPass((this.rp = new RenderPass(this.scene, this.camera)));
    this.rp.clearAlpha = 1;
    const ao = (this.ao = new AOPass(this.scene, this.camera, W, H));
    ao.hide = this.hide;
    ao.blendIntensity = 1;
    ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 2, thickness: 1.2, scale: 1.5, samples: q.aoSamples, screenSpaceRadius: false });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 12 });
    c.addPass(ao);
    c.addPass(new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), 0.16, 0.5, 1.05));
    c.addPass(new OutputPass());
    if (q.aoScale < 1) ao.setSize(Math.round(W * q.aoScale), Math.round(H * q.aoScale));
  }
  render(q, w, h, pr) {
    const key = `${q.name}|${w}|${h}|${pr}`;
    if (key !== this.key) { this._build(q, w, h, pr); this.key = key; }
    this.rp.clearColor = this.scene.background;   // 엔진이 autoClear를 꺼 두므로 배경색은 여기서 직접 지운다
    this.composer.render();
    this.renderer.setRenderTarget(null);
  }
  dispose() {
    if (!this.composer) return;
    for (const p of this.composer.passes) p.dispose?.();
    this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose();
    this.composer = null; this.key = '';
  }
}
