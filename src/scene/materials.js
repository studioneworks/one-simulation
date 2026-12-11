import * as THREE from 'three';

// 임시 무대 재질: 무대디자이너에게 재질을 받기 전에 넣어 두는 기본값.
// color = 표면색, reflect = 투사 영상·조명이 되비치는 정도(1 = 흰 무광면), gain = 스크린 게인(휘도 계산용),
// rough = 거칠기(낮을수록 광택), metal = 금속. 화질을 켰을 때만 쓰인다.
// tex = 절차적으로 그리는 무늬(tile m마다 반복). 측정한 값이 아니라 눈대중으로 맞춘 근사값이다.
export const MATERIALS = {
  'screen-white': { name: '흰 무광 스크린', group: '스크린 · 막', color: '#f1f0ea', reflect: 1, gain: 1, rough: 0.95 },
  'screen-gray': { name: '회색 스크린', group: '스크린 · 막', color: '#9b9d9f', reflect: 0.78, gain: 0.8, rough: 0.9 },
  'cyc-white': { name: '흰 배경막 (천)', group: '스크린 · 막', color: '#e6e3da', reflect: 0.9, gain: 0.9, tex: 'cloth', tile: 0.6, rough: 1 },
  'velvet-black': { name: '검은 벨벳 (암막)', group: '스크린 · 막', color: '#0c0c0e', reflect: 0.03, gain: 0.1, tex: 'cloth', tile: 0.6, rough: 1 },
  'stage-black': { name: '블랙 무대 바닥 (댄스플로어)', group: '바닥', color: '#1a1b1d', reflect: 0.12, gain: 0.1, tex: 'panel', tile: 2.4, rough: 0.38 },
  wood: { name: '나무 마루', group: '바닥', color: '#b08456', reflect: 0.5, gain: 0.5, tex: 'wood', tile: 2.4, rough: 0.32 },
  'plywood-black': { name: '검게 칠한 합판', group: '바닥', color: '#232221', reflect: 0.15, gain: 0.15, tex: 'panel', tile: 2.44, rough: 0.6 },
  'wall-white': { name: '흰 페인트 벽', group: '벽 · 구조물', color: '#deddd8', reflect: 0.85, gain: 0.85, rough: 0.85 },
  concrete: { name: '콘크리트', group: '벽 · 구조물', color: '#8b8c8a', reflect: 0.45, gain: 0.45, tex: 'noise', tile: 3, rough: 0.9 },
  metal: { name: '금속 (트러스 · 철골)', group: '벽 · 구조물', color: '#9aa1a8', reflect: 0.55, gain: 0.6, rough: 0.35, metal: 1 },
  'led-off': { name: 'LED 패널 (꺼짐)', group: '벽 · 구조물', color: '#0e1013', reflect: 0.05, gain: 0.1, tex: 'led', tile: 1, rough: 0.22 },
};

const cache = new Map();
/** 무늬 텍스처(밝기 변화만 담은 회색조 — 표면색에 곱해진다). 같은 무늬는 한 번만 만들어 함께 쓴다 */
export function materialTexture(kind) {
  if (!kind) return null;
  if (cache.has(kind)) return cache.get(kind);
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const gray = (v) => { const x = Math.round(Math.max(0, Math.min(1, v)) * 255); return `rgb(${x},${x},${x})`; };
  g.fillStyle = gray(0.92); g.fillRect(0, 0, S, S);
  const speckle = (n, amp, size = 2) => { for (let i = 0; i < n; i++) { g.fillStyle = gray(0.92 + (rnd() - 0.5) * amp); g.fillRect(rnd() * S, rnd() * S, size, size); } };
  if (kind === 'wood') {
    const rows = 16, ph = S / rows;   // 널 폭 0.15m(타일 2.4m 기준), 길이는 엇갈리게
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * S * 0.6;
      while (x < S) {
        const len = S * (0.45 + rnd() * 0.4), tone = 0.78 + rnd() * 0.2;
        g.fillStyle = gray(tone); g.fillRect(x, r * ph, len, ph);
        for (let i = 0; i < 26; i++) { g.fillStyle = gray(tone + (rnd() - 0.5) * 0.09); g.fillRect(x + rnd() * len, r * ph + rnd() * ph, 30 + rnd() * 90, 1); }
        g.fillStyle = gray(0.45); g.fillRect(x + len - 1, r * ph, 1.5, ph);
        x += len;
      }
      g.fillStyle = gray(0.5); g.fillRect(0, r * ph, S, 1);
    }
  } else if (kind === 'panel') {
    speckle(5000, 0.07);
    g.fillStyle = gray(0.62);   // 1.2m 폭 판 이음매
    g.fillRect(0, 0, S, 1.5); g.fillRect(0, S / 2, S, 1.5);
  } else if (kind === 'cloth') {
    speckle(9000, 0.1, 1.5);
    for (let x = 0; x < S; x += 4) { g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.04})`; g.fillRect(x, 0, 1, S); }
  } else if (kind === 'noise') {
    speckle(14000, 0.14, 3);
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.05})`; g.beginPath(); g.arc(rnd() * S, rnd() * S, 20 + rnd() * 60, 0, 7); g.fill(); }
  } else if (kind === 'led') {
    g.fillStyle = gray(0.55); g.fillRect(0, 0, S, S);   // 0.5m 캐비닛 이음매 + 픽셀 점
    for (let y = 0; y < S; y += 8) for (let x = 0; x < S; x += 8) { g.fillStyle = gray(0.95); g.fillRect(x + 2, y + 2, 4, 4); }
    g.fillStyle = gray(0.3);
    for (const p of [0, S / 2]) { g.fillRect(p, 0, 2, S); g.fillRect(0, p, S, 2); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.userData.shared = true;   // 오브젝트를 지울 때 같이 버리지 않는다
  cache.set(kind, t);
  return t;
}
