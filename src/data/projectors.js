// 프로젝터 · 렌즈 데이터베이스
// 모든 수치는 제조사 공개 스펙 문서에서 옮긴 값입니다(2026-11 확인). 출처는 SOURCES 참조.
// - lumens: 제조사 정격 광출력(lm). Epson은 ISO 21118 Normal 모드, Panasonic은 NORMAL 모드 기준.
// - dims: 본체 크기 [폭, 높이, 깊이] (m). 렌즈·돌출부·다리 제외 기준.
// - tr: 투사비(투사거리 ÷ 화면 폭) [최소, 최대]. 단초점 렌즈는 두 값이 같습니다.
// - shiftV / shiftH: 렌즈 시프트 범위(%). V는 화면 높이, H는 화면 폭 대비.
// 실제 설치 전에는 반드시 제조사 최신 데이터시트와 투사거리 계산기로 재확인하세요.

export const SOURCES = {
  epsonPQ: {
    label: 'Epson EB-PQ2220B/PQ2216B/PQ2213B Specifications (Rev.02)',
    url: 'https://download3.ebz.epson.net/dsc/f/03/00/15/88/32/3fe37a314a2f5816b0569acfb2d9262dc5eddfab/Specifications_EBPQ2220B_EBPQ2216BW_EBPQ2213B_EN_Rev02.pdf',
  },
  epsonPQweb: {
    label: 'Epson EB-PQ2213B/PQ2220B General Projector Specifications',
    url: 'https://files.support.epson.com/docid/cpd6/cpd64112/source/specifications/reference/ebpq2213b_2220b/spex_general_ebpq2213b_2220b.html',
  },
  epsonPU: {
    label: 'Epson EB-PU2220 Series Specifications',
    url: 'https://files.support.epson.com/pdf/specs/specifications_ebpu2220series_en_r103.pdf',
  },
  epsonL200: {
    label: 'Epson EB-L200SW Specification (Rev.1.0)',
    url: 'https://download3.ebz.epson.net/dsc/f/03/00/13/38/19/7ea3cf85f6183b5b528a8f8a36807b3a02d34f6f/Specification_EB-L200SW_EN_Rev.1.0.pdf',
    url2: 'https://www.epson.eu/en_EU/products/projector/short-throw/epson-eb-l200sw/p/30533',
  },
  panaRQ35: {
    label: 'Panasonic PT-RQ35K2 Series — Specifications / Optional lenses',
    url: 'https://docs.connect.panasonic.com/projector/products/rq35k/spec/',
    url2: 'https://docs.connect.panasonic.com/projector/products/rq35k/options/',
  },
  panaRQ25: {
    label: 'Panasonic PT-RQ25K Series — Specifications / Optional lenses',
    url: 'https://docs.connect.panasonic.com/projector/products/rq25k/spec/',
    url2: 'https://docs.connect.panasonic.com/projector/products/rq25k/options/',
  },
  panaCatalog: {
    label: 'Panasonic Projector Lineup Catalog (2025-02)',
    url: 'https://docs.connect.panasonic.com/projector/download/catalog/pdf/Lineup-G59.pdf',
  },
  panaREQ12: {
    label: 'Panasonic PT-REQ12 Series — Specifications / Optional lenses',
    url: 'https://docs.connect.panasonic.com/projector/products/req12/spec/',
    url2: 'https://docs.connect.panasonic.com/projector/products/req12/options/',
  },
  panaREZ12: {
    label: 'Panasonic PT-REZ12 Series — Specifications',
    url: 'https://docs.connect.panasonic.com/projector/products/rez12/spec/',
    url2: 'https://docs.connect.panasonic.com/projector/products/req12/options/',
  },
  panaMZ20: {
    label: 'Panasonic PT-MZ20K Series — Specifications / Optional lenses',
    url: 'https://docs.connect.panasonic.com/projector/products/mz20k/spec/',
    url2: 'https://docs.connect.panasonic.com/projector/products/mz20k/options/',
  },
};

const L = (id, type, tr, extra = {}) => ({ id, name: id, type, tr: Array.isArray(tr) ? tr : [tr, tr], ...extra });

// Epson: 스펙 문서의 "수직 최대 시프트 / 그때의 수평" 값 중 수직 최대값과 본체 수평 범위를 사용.
const epsonLenses = (pq) => {
  const lim = pq ? 18 : 24;
  const limited = { shiftV: [-lim, lim], note: '시프트 제한 렌즈 — 수평 시프트는 데이터시트 확인' };
  const p = (a, b) => (pq ? a : b);
  return [
    L('ELPLX02S', '초단초점 (고정)', p(0.34, 0.35), { shiftV: [0, 0], shiftH: [0, 0], note: '제로 오프셋 초단초점 — 시프트 범위는 데이터시트 도면 확인' }),
    L('ELPLU03S', '단초점 줌 #1', p([0.46, 0.56], [0.48, 0.57]), limited),
    L('ELPLU04', '단초점 줌 #2', p([0.62, 0.75], [0.64, 0.77])),
    L('ELPLW05', '광각 줌 #1', p([0.74, 1.04], [0.77, 1.07]), limited),
    L('ELPLW08', '광각 줌 #3', p([0.83, 1.17], [0.86, 1.21])),
    L('ELPLW06', '광각 줌 #2', p([1.15, 1.57], [1.19, 1.62])),
    L('ELPLM08', '중간 줌 #1', p([1.02, 1.64], [1.06, 1.69]), limited),
    L('ELPLM15', '중간 줌 #2 (표준)', p([1.52, 2.47], [1.57, 2.56])),
    L('ELPLM10', '중간 줌 #3', p([2.34, 3.59], [2.42, 3.71])),
    L('ELPLM11', '중간 줌 #4', p([3.42, 5.23], [3.54, 5.41])),
    L('ELPLL08', '장초점 줌', p([5.09, 7.16], [5.27, 7.41])),
  ];
};

const s = (v, h) => ({ shiftV: Array.isArray(v) ? v : [-v, v], shiftH: Array.isArray(h) ? h : [-h, h] });

export const LENS_SETS = {
  'epson-pq': epsonLenses(true),
  'epson-pu': epsonLenses(false),
  // 렌즈 일체형 단초점. 광학 줌 없이 디지털 줌(1.0–1.35)만 있어 줌을 조이면 화면만 작아지고 조도는 그대로다.
  // 오프셋 10:1(Epson EU 제품 페이지) → 화면 중심이 렌즈 축보다 높이의 약 41% 위.
  'epson-l200sw': [
    L('내장 단초점 렌즈', '단초점 고정 렌즈 (F1.6, 6.4mm) · 디지털 줌', [0.48, 0.65], { shiftV: [41, 41], shiftH: [0, 0], digitalZoom: true, note: '렌즈 시프트 없음 · 오프셋 10:1 고정 · 투사비는 디지털 줌 범위' }),
  ],
  'pana-rq35': [
    L('ET-D75LE95', '초단초점 (미러, 고정)', 0.364, s([68, 78], 12)),
    L('ET-D3LEU100', '초단초점 (고정)', 0.370, { shiftH: [0, 25] }),
    L('ET-D3LEW50', '단초점 (고정)', 0.694, { ...s(0, 0), note: '렌즈 시프트 미지원' }),
    L('ET-D3LEW200', '줌', [0.645, 0.850], s(48, 15)),
    L('ET-D3LEW300', '줌', [0.770, 0.933], s(44, 15)),
    L('ET-D3LEW60', '줌', [0.924, 1.10], s(44, 15)),
    L('ET-D3LEW600', '줌', [0.924, 1.28], s(44, 15)),
    L('ET-D3LEW10', '줌', [1.26, 1.72]),
    L('ET-D3LES20', '줌 (표준)', [1.67, 2.41]),
    L('ET-D3LET30', '줌', [2.40, 4.66]),
    L('ET-D3LET40', '줌', [4.61, 7.41]),
    L('ET-D3LET80', '줌', [7.34, 13.8]),
  ],
  'pana-rq25': [
    L('ET-D75LE95', '초단초점 (미러, 고정)', 0.437, s([71, 93], 14)),
    L('ET-D3LEU100', '초단초점 (고정)', 0.447, s(66, [-25, 30])),
    L('ET-D3LEW50', '단초점 (고정)', 0.838, { ...s(0, 0), note: '렌즈 시프트는 데이터시트 확인' }),
    L('ET-D3LEW200', '줌', [0.779, 1.03], s(57, 18)),
    L('ET-D3LEW300', '줌', [0.924, 1.12], s(52, 18)),
    L('ET-D3LEW60', '줌', [1.11, 1.32], s(52, 18)),
    L('ET-D3LEW600', '줌', [1.12, 1.55], s(52, 18)),
    L('ET-D3LEW10', '줌', [1.52, 2.07]),
    L('ET-D3LES20', '줌 (표준)', [2.00, 2.90]),
    L('ET-D3LET30', '줌', [2.88, 5.61]),
    L('ET-D3LET40', '줌', [5.54, 8.90]),
    L('ET-D3LET80', '줌', [8.83, 16.6]),
  ],
  'pana-c1': [
    L('ET-C1U100', '초단초점 줌', [0.308, 0.330], s(50, 23)),
    L('ET-C1U200', '초단초점 (미러, 고정)', 0.380, { note: '2025년 2분기 출시 — 시프트는 데이터시트 확인' }),
    L('ET-C1W300', '줌', [0.550, 0.690], s(50, 23)),
    L('ET-C1W400', '줌', [0.680, 0.950]),
    L('ET-C1W500', '줌', [0.940, 1.39]),
    L('ET-C1S600', '줌 (기본 제공 렌즈와 동급)', [1.36, 2.10]),
    L('ET-C1T700', '줌', [2.07, 3.38]),
  ],
  'pana-em': [
    L('ET-EMU100', '초단초점 줌', [0.330, 0.353], s([-20, 50], 20)),
    L('ET-EMW200', '줌', [0.480, 0.550], s(40, 19)),
    L('ET-EMW300', '줌', [0.550, 0.690], s(50, 20)),
    L('ET-EMW400', '줌', [0.690, 0.950]),
    L('ET-EMW500', '줌', [0.950, 1.36]),
    L('ET-EMS650', '줌 (표준)', [1.35, 2.10]),
    L('ET-EMT750', '줌', [2.10, 4.14]),
    L('ET-EMT850', '줌', [4.14, 7.40]),
  ],
};

const M = (o) => o;
export const MODELS = [
  // ── Epson ─────────────────────────────────────────────
  M({ id: 'epson-eb-pq2220b', brand: 'Epson', model: 'EB-PQ2220B', dims: [0.586, 0.185, 0.492], lumens: 20000, res: [3840, 2160], resLabel: '4K (3840×2160, 4K 인핸스먼트)', tech: '3LCD 레이저', weightKg: 29.2, weightNote: '스펙 문서 기재 약 28.8–29.2 kg', shiftV: [-58, 58], shiftH: [-16, 16], lensSet: 'epson-pq', defaultLens: 'ELPLM15', sources: ['epsonPQ', 'epsonPQweb'] }),
  M({ id: 'epson-eb-pq2216b', brand: 'Epson', model: 'EB-PQ2216B', dims: [0.586, 0.185, 0.492], lumens: 16000, res: [3840, 2160], resLabel: '4K (3840×2160, 4K 인핸스먼트)', tech: '3LCD 레이저', weightKg: 29.2, weightNote: '스펙 문서 기재 약 28.8–29.2 kg', shiftV: [-58, 58], shiftH: [-16, 16], lensSet: 'epson-pq', defaultLens: 'ELPLM15', sources: ['epsonPQ', 'epsonPQweb'] }),
  M({ id: 'epson-eb-pq2213b', brand: 'Epson', model: 'EB-PQ2213B', dims: [0.586, 0.185, 0.492], lumens: 13000, res: [3840, 2160], resLabel: '4K (3840×2160, 4K 인핸스먼트)', tech: '3LCD 레이저', weightKg: 28.8, weightNote: '스펙 문서 기재 약 28.8–29.2 kg', shiftV: [-58, 58], shiftH: [-16, 16], lensSet: 'epson-pq', defaultLens: 'ELPLM15', excludeLenses: ['ELPLX02S'], sources: ['epsonPQ', 'epsonPQweb'] }),
  M({ id: 'epson-eb-pu2220b', brand: 'Epson', model: 'EB-PU2220B', dims: [0.586, 0.185, 0.492], lumens: 20000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 24.4, shiftV: [-60, 60], shiftH: [-18, 18], lensSet: 'epson-pu', defaultLens: 'ELPLM15', sources: ['epsonPU'] }),
  M({ id: 'epson-eb-pu2216b', brand: 'Epson', model: 'EB-PU2216B', dims: [0.586, 0.185, 0.492], lumens: 16000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 24.2, shiftV: [-60, 60], shiftH: [-18, 18], lensSet: 'epson-pu', defaultLens: 'ELPLM15', sources: ['epsonPU'] }),
  M({ id: 'epson-eb-pu2213b', brand: 'Epson', model: 'EB-PU2213B', dims: [0.586, 0.185, 0.492], lumens: 13000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 23.7, shiftV: [-60, 60], shiftH: [-18, 18], lensSet: 'epson-pu', defaultLens: 'ELPLM15', sources: ['epsonPU'] }),
  M({ id: 'epson-eb-l200sw', brand: 'Epson', model: 'EB-L200SW', lumens: 3800, res: [1280, 800], resLabel: 'WXGA (1280×800)', tech: '3LCD 레이저 · 단초점 일체형', weightKg: 4.5, dims: [0.325, 0.09, 0.337], shiftV: [41, 41], shiftH: [0, 0], lensSet: 'epson-l200sw', defaultLens: '내장 단초점 렌즈', sources: ['epsonL200'] }),
  // ── Panasonic ─────────────────────────────────────────
  M({ id: 'pana-pt-rq35k', brand: 'Panasonic', model: 'PT-RQ35K2', dims: [0.598, 0.353, 0.78], lumens: 30500, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '3-Chip DLP 레이저', weightKg: 69.8, shiftV: [-55, 55], shiftH: [-20, 20], lensSet: 'pana-rq35', defaultLens: 'ET-D3LES20', sources: ['panaRQ35', 'panaCatalog'] }),
  M({ id: 'pana-pt-rz34k', brand: 'Panasonic', model: 'PT-RZ34K2', dims: [0.598, 0.353, 0.78], lumens: 30500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 68.6, shiftV: [-55, 55], shiftH: [-20, 20], lensSet: 'pana-rq35', defaultLens: 'ET-D3LES20', sources: ['panaRQ35', 'panaCatalog'] }),
  M({ id: 'pana-pt-rq25k', brand: 'Panasonic', model: 'PT-RQ25K', dims: [0.55, 0.22, 0.57], lumens: 20000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '3-Chip DLP 레이저', weightKg: 35.0, shiftV: [-66, 66], shiftH: [-24, 24], lensSet: 'pana-rq25', defaultLens: 'ET-D3LES20', sources: ['panaRQ25', 'panaCatalog'] }),
  M({ id: 'pana-pt-rz24k', brand: 'Panasonic', model: 'PT-RZ24K', dims: [0.55, 0.22, 0.57], dimsNote: '시리즈 공통 치수', lumens: 20000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 35.0, shiftV: [-66, 66], shiftH: [-24, 24], lensSet: 'pana-rq25', defaultLens: 'ET-D3LES20', sources: ['panaRQ25', 'panaCatalog'] }),
  M({ id: 'pana-pt-rq18k', brand: 'Panasonic', model: 'PT-RQ18K', dims: [0.55, 0.22, 0.57], lumens: 16000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '3-Chip DLP 레이저', weightKg: 35.0, shiftV: [-66, 66], shiftH: [-24, 24], lensSet: 'pana-rq25', defaultLens: 'ET-D3LES20', sources: ['panaRQ25', 'panaCatalog'] }),
  M({ id: 'pana-pt-rz17k', brand: 'Panasonic', model: 'PT-RZ17K', dims: [0.55, 0.22, 0.57], dimsNote: '시리즈 공통 치수', lumens: 16000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 35.0, shiftV: [-66, 66], shiftH: [-24, 24], lensSet: 'pana-rq25', defaultLens: 'ET-D3LES20', sources: ['panaRQ25', 'panaCatalog'] }),
  M({ id: 'pana-pt-req12', brand: 'Panasonic', model: 'PT-REQ12', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 12000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaREQ12'] }),
  M({ id: 'pana-pt-req10', brand: 'Panasonic', model: 'PT-REQ10', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 10000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaREQ12'] }),
  M({ id: 'pana-pt-rez12', brand: 'Panasonic', model: 'PT-REZ12', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 12000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaREZ12'] }),
  M({ id: 'pana-pt-rez80', brand: 'Panasonic', model: 'PT-REZ80', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 8000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaREZ12'] }),
  M({ id: 'pana-pt-mz20kl', brand: 'Panasonic', model: 'PT-MZ20KL', dims: [0.65, 0.185, 0.44], lumens: 20000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 23.0, shiftV: [-60, 60], shiftH: [-20, 20], lensSet: 'pana-em', defaultLens: 'ET-EMS650', sources: ['panaMZ20'] }),
  M({ id: 'pana-pt-mz17kl', brand: 'Panasonic', model: 'PT-MZ17KL', dims: [0.65, 0.185, 0.44], dimsNote: '시리즈 공통 치수', lumens: 16500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 22.5, shiftV: [-60, 60], shiftH: [-20, 20], lensSet: 'pana-em', defaultLens: 'ET-EMS650', sources: ['panaMZ20'] }),
  M({ id: 'pana-pt-mz14kl', brand: 'Panasonic', model: 'PT-MZ14KL', dims: [0.65, 0.185, 0.44], lumens: 14000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 22.5, shiftV: [-60, 60], shiftH: [-20, 20], lensSet: 'pana-em', defaultLens: 'ET-EMS650', sources: ['panaMZ20'] }),
  M({ id: 'pana-pt-mz11kl', brand: 'Panasonic', model: 'PT-MZ11KL', dims: [0.65, 0.185, 0.44], dimsNote: '시리즈 공통 치수', lumens: 11000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: null, shiftV: [-60, 60], shiftH: [-20, 20], lensSet: 'pana-em', defaultLens: 'ET-EMS650', sources: ['panaMZ20'] }),
];

export const BRANDS = [...new Set(MODELS.map((m) => m.brand))];
export const getModel = (id) => MODELS.find((m) => m.id === id) || MODELS[0];
export const lensesFor = (model) =>
  LENS_SETS[model.lensSet].filter((l) => !(model.excludeLenses || []).includes(l.id));
export const getLens = (model, lensId) => {
  const list = lensesFor(model);
  return list.find((l) => l.id === lensId) || list.find((l) => l.id === model.defaultLens) || list[0];
};
/** 모델+렌즈 조합의 실제 시프트 범위(렌즈별 제한 우선) */
export const shiftRange = (model, lens) => ({
  v: lens.shiftV || model.shiftV,
  h: lens.shiftH || model.shiftH,
});
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
