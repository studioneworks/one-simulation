// 프로젝터 · 렌즈 데이터베이스
// 모든 수치는 제조사 공개 스펙 문서에서 옮긴 값입니다(2026-11 확인). 출처는 SOURCES 참조.
// - lumens: 제조사 정격 광출력(lm). Epson은 ISO 21118 Normal 모드, Panasonic은 NORMAL 모드 기준.
// - dims: 본체 크기 [폭, 높이, 깊이] (m). 렌즈·돌출부·다리 제외 기준.
// - tr: 투사비(투사거리 ÷ 화면 폭) [최소, 최대]. 단초점 렌즈는 두 값이 같습니다.
// - shiftV / shiftH: 렌즈 시프트 범위(%). V는 화면 높이, H는 화면 폭 대비.
// - lensOffset: 본체 중심(다리·돌출부 제외)에서 렌즈 중심 [x 프로젝터 뒤에서 볼 때 오른쪽+, y 위+] (m). 제조사 외형 치수도에서 읽음(2026-12-30). dims 높이에 다리가 포함된 기종은 몇 mm~2cm 어긋날 수 있음.
// 실제 설치 전에는 반드시 제조사 최신 데이터시트와 투사거리 계산기로 재확인하세요.

export const SOURCES = {
  optomaUHD35p: {
    label: 'ProjectorCentral Optoma UHD35+ Specifications · Optoma Europe UHD35 Datasheet (형제 모델: 오프셋·키스톤)',
    url: 'https://www.projectorcentral.com/optoma-uhd35+.htm',
    url2: 'https://www.optomaeurope.com/ContentStorage/Documents/2942c0fc-0ce1-413c-a63f-cccbed9e3ff4.pdf',
  },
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
  epsonL1755: {
    label: 'Epson EB-L1755U Specifications (Rev.05) · Epson NZ EB-L1755U product specs',
    url: 'https://download3.ebz.epson.net/dsc/f/03/00/14/88/75/adf399b3ab3b55af5cca15cb037cad323c72f5d7/Specifications_EBL1755U_EN_Rev05.pdf',
    url2: 'https://www.epson.co.nz/products/projector/EB-L1755UNL_Specs.asp',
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
  epsonL730: {
    label: 'Epson EB-L520U/L630U/L630SU/L730U Brochure · General Specifications',
    url: 'https://download.epson.com.sg/brochure/Projectors/EB-L520U_L630U_L630SU_L730U_EN.pdf',
    url2: 'https://files.support.epson.com/docid/cpd6/cpd61218/source/specifications/reference/plebl520u_735u/spex_general_plebl520u_l735u.html',
  },
  epsonPU2010: {
    label: 'Epson EB-PU2010/PU1000 Series Specifications (Rev.06)',
    url: 'https://files.support.epson.com/pdf/specs/specifications_ebpu2010series_en_r106.pdf',
    url2: 'https://files.support.epson.com/docid/cpd6/cpd61020/source/specifications/reference/ebpu1006w_pu2010w/spex_general_ebpu1006w_2010w.html',
  },
  sonyFHZ: {
    label: 'Sony VPL-FHZ131L/FHZ101L/FHZ91L Specifications · Brochure',
    url: 'https://pro.sony/en_CA/pdf/vpl-fhz91l',
    url2: 'https://projectisle.com.au/Images/Products/75203/Sony_VPL-FHZ131L_Brochure.pdf',
  },
  sonyGTZ: { label: 'Sony VPL-GTZ380 Specifications', url: 'https://pro.sony/en_GB/pdf/vpl-gtz380-home' },
  barcoUDX: {
    label: 'Barco UDX User Manual — Specifications (UDX-W32 / UDX-4K22)',
    url: 'https://www.barco.com/manuals/R5906112/zh47py8bn5bj.html',
    url2: 'https://www.barco.com/manuals/R5906112/nw607jqo2w3i.html',
  },
  barcoUDM: {
    label: 'Barco UDM-4K22 / UDM-W22 Product Specifications',
    url: 'https://www.barco.com/en/product/udm-4k22',
    url2: 'https://www.barco.com/en/product/udm-w22',
  },
  necPA: {
    label: 'Sharp/NEC PA1004UL · PA1505UL Datasheets',
    url: 'https://www.sharpdisplays.eu/p/datasheet/en/datasheet/rp/pa1004ul.pdf',
    url2: 'https://www.sharpdisplays.eu/p/datasheet/en/datasheet/t/projectors/installation-projectors/rp/pa1505ul.pdf',
  },
  necPX: {
    label: 'Sharp/NEC PX2201UL Spec Brochure · Projector At-a-Glance (2025-06)',
    url: 'https://assets.sharpnecdisplays.us/documents/colorbrochures/px2201ul-specbrochure.pdf',
    url2: 'https://assets.sharpnecdisplays.us/documents/whats-new/0625-sharp-aag-pj.pdf',
  },
  panaRZ120: { label: 'Panasonic PT-RZ120 Series Specifications', url: 'https://docs.connect.panasonic.com/projector/products/rz120/spec' },
  epsonL1075: { label: 'Epson EB-L1075U/L1070U Series Specifications (Rev.1.10)', url: 'https://download3.ebz.epson.net/' },
  barcoG62: { label: 'Barco G62 User Manual (R5914653) · ProjectorCentral G62-W14 lens list', url: 'https://www.barco.com/manuals/R5914653/fn6bqkmcefbg.html', url2: 'https://www.projectorcentral.com/Barco-G62-W14.htm' },
  christieGriffyn: { label: 'Christie Griffyn Series Technical Reference (020-103422-08) · ProjectorCentral Griffyn 4K35-RGB', url: 'https://www.christiedigital.com/globalassets/resources/public/020-103422-08-Christie-LIT-TECH-REF-Griffyn-Series-LTR.pdf', url2: 'https://www.projectorcentral.com/Christie-Griffyn-4K35-RGB.htm' },
  christieGS: { label: 'Christie GS Series Datasheet', url: 'https://www.christiedigital.com/globalassets/resources/public/Christie-GS-Series-Datasheet.pdf' },
  sonyPHZ61: { label: 'Sony VPL-PHZ61 Specifications', url: 'https://pro.sony/en_IN/pdf/products/laser-projectors/vpl-phz61' },
  necPV: { label: 'Sharp/NEC NP-PV710UL/PV800UL Spec Sheet', url: 'https://productadmin.sharp.ca/uploads/product_downloads/NPPV710UL_NPPV800UL_SpecSheet_EN.pdf' },
  dpTitan: { label: 'Digital Projection TITAN Laser 37000 WU Spec Sheet (2024)', url: 'https://www.procom-me.com/wp-content/uploads/2024/01/TITAN-Laser-37000-WUXGA.pdf' },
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
  // 렌즈 고정·시프트 없음. 오프셋 105%(UHD35 자료)는 화면 중심이 렌즈 축보다 반높이의 1.05배(화면 높이의 52.5%) 위라는 뜻으로 넣었다.
  'optoma-uhd35p': [
    L('내장 줌 렌즈', '1.1배 수동 줌 (고정 렌즈)', [1.50, 1.66], { shiftV: [52.5, 52.5], shiftH: [0, 0], note: '렌즈 시프트 없음 · 오프셋 105% 고정(UHD35 자료) · 키스톤 보정은 화질을 깎으므로 앱에서 다루지 않음' }),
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
  'pana-frq': [
    L('내장 줌 렌즈', '표준 줌 2.0배 (F2.0–3.4, 21.5–43.0mm)', [1.46, 2.93], { note: '렌즈 교체 불가 · 수동 렌즈 시프트' }),
  ],
  'pana-frz': [
    L('내장 줌 렌즈', '표준 줌 2.0배 (F2.0–3.4, 21.5–43.0mm)', [1.46, 2.94], { note: '렌즈 교체 불가 · 수동 렌즈 시프트' }),
  ],
  'pana-mz882': [
    L('기본 제공 줌 렌즈', '표준 줌 (F1.7–2.3, 26.8–45.5mm)', [1.6, 2.8], { note: '교환 렌즈는 카탈로그 확인' }),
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
  // PU1000 시리즈(0.76" 패널)는 같은 렌즈라도 투사비가 PU2010/PU2200과 다르다. 렌즈별 시프트 제한은 스펙 문서 확인.
  'epson-pu1000': [
    L('ELPLX01S', '초단초점 (고정)', 0.35, { shiftV: [0, 0], shiftH: [0, 0], note: '제로 오프셋 초단초점 — 시프트 범위는 데이터시트 도면 확인' }),
    L('ELPLU03S', '단초점 줌 #1', [0.65, 0.78]),
    L('ELPLU04', '단초점 줌 #2', [0.87, 1.05]),
    L('ELPLW05', '광각 줌 #1', [1.04, 1.46]),
    L('ELPLW08', '광각 줌 #3', [1.18, 1.66]),
    L('ELPLM08', '중간 줌 #1 (표준)', [1.44, 2.32]),
    L('ELPLW06', '광각 줌 #2', [1.62, 2.22]),
    L('ELPLM15', '중간 줌 #2', [2.16, 3.48]),
    L('ELPLM10', '중간 줌 #3', [3.32, 5.06]),
    L('ELPLM11', '중간 줌 #4', [4.85, 7.38]),
    L('ELPLL08', '장초점 줌', [7.21, 10.11]),
  ],
  // 렌즈 일체형. 수동 렌즈 시프트(브로슈어 도식 기준 V ±50%, H ±20%).
  'epson-l730': [
    L('내장 줌 렌즈', '표준 줌 1.6배 (F1.5–1.7, 20–31.8mm)', [1.35, 2.20], { note: '렌즈 교체 불가 · 수동 렌즈 시프트' }),
  ],
  'sony-z4': [
    L('VPLL-Z4107', '단초점 줌', [0.75, 0.94], s(50, 24)),
    L('VPLL-4008', '단초점 (고정)', 1.00, s(32, 15)),
    L('VPLL-Z4111', '표준 줌', [1.30, 1.96], s(99, 51)),
    L('VPLL-Z4015', '줌', [1.85, 2.44], s(98, 51)),
    L('VPLL-Z4019', '줌', [2.41, 3.07], s(107, 57)),
    L('VPLL-Z4025', '줌', [3.02, 5.58], s(107, 57)),
    L('VPLL-Z4045', '장초점 줌', [5.56, 7.50], s(107, 57)),
  ],
  'sony-z8': [
    L('VPLL-Z8008', '단초점 줌', [0.85, 1.09], s(50, 19)),
    L('VPLL-Z8014', '표준 줌', [1.49, 2.91], s(80, 33)),
  ],
  // 렌즈 일체형 (1.7–2.4, F1.7–1.9). 시프트 V +50/−16%, H +30/−10%.
  'pana-rz120': [
    L('내장 줌 렌즈', '표준 줌 (F1.7–1.9)', [1.7, 2.4], { note: '렌즈 교체 불가' }),
  ],
  // EB-L1075U/L1070U 교환 렌즈(16:10 투사비). 시프트는 본체 범위(렌즈별 제한은 데이터시트).
  'epson-l1000': [
    L('ELPLX01', '초단초점 (고정)', 0.35, s(17, 10)),
    L('ELPLU03', '단초점 줌', [0.65, 0.78]),
    L('ELPLU04', '단초점 줌', [0.87, 1.05]),
    L('ELPLR04', '후면 투사 (고정)', 0.95, s(0, 0)),
    L('ELPLW05', '광각 줌', [1.04, 1.46]),
    L('ELPLW08', '광각 줌', [1.18, 1.66]),
    L('ELPLM08', '표준 줌', [1.44, 2.32]),
    L('ELPLW06', '줌', [1.62, 2.22]),
    L('ELPLM15', '중간 줌', [2.16, 3.48]),
    L('ELPLM10', '중간 줌', [3.32, 5.06]),
    L('ELPLM11', '장초점 줌', [4.85, 7.38]),
    L('ELPLL08', '장초점 줌', [7.21, 10.11]),
  ],
  // Barco G 렌즈. 렌즈별 시프트 표를 못 찾아 본체 최대(V 100%, H 30%)를 씀 — 실제는 렌즈마다 더 좁음.
  'barco-g': [
    L('R9801840', '단초점 줌', [0.75, 0.95], { note: '시프트는 본체 최대값 — 렌즈별 제한 확인 필요' }),
    L('R9802300', '단초점 줌', [0.65, 0.75], { note: '시프트는 본체 최대값 — 렌즈별 제한 확인 필요' }),
    L('R9801785', '초단초점 (고정)', 0.36, s(0, 0)),
    L('R9832755', '광각 줌', [0.95, 1.22], { note: '시프트는 본체 최대값 — 렌즈별 제한 확인 필요' }),
    L('R9801784', '표준 줌', [1.22, 1.53]),
    L('R9832756', '줌', [1.52, 2.92]),
    L('R9832778', '장초점 줌', [2.90, 5.50]),
  ],
  // Christie GS 렌즈(Barco G와 같은 투사비 계열). 시프트는 본체 범위.
  'christie-gs': [
    L('140-133108', '초단초점 (고정)', 0.36, s(0, 0)),
    L('140-143109', '단초점 줌', [0.65, 0.75]),
    L('140-119102', '단초점 줌', [0.75, 0.95]),
    L('140-101103', '광각 줌', [0.95, 1.22]),
    L('140-100102', '표준 줌', [1.22, 1.53]),
    L('140-102104', '줌', [1.52, 2.89]),
    L('140-107109', '장초점 줌', [2.90, 5.50]),
  ],
  // Christie Griffyn 렌즈(기술 참조서 표의 렌즈별 오프셋).
  'christie-griffyn': [
    L('0.38:1 HB', '초단초점 (고정)', 0.38, s([-60, 85], [-35, 15])),
    L('0.72:1', '단초점 (고정)', 0.72, s(0, 0)),
    L('0.9:1', '단초점 (고정)', 0.90, s(45, 15)),
    L('1.13-1.66:1', '광각 줌', [1.13, 1.66], s(45, 20)),
    L('1.45-2.17:1', '표준 줌', [1.45, 2.17], s(55, 20)),
    L('1.95-3.26:1', '줌', [1.95, 3.26], s(45, 30)),
    L('2.71-3.89:1', '줌', [2.71, 3.89], s(45, 15)),
    L('3.89-5.43:1', '장초점 줌', [3.89, 5.43], s(85, 25)),
    L('4.98-7.69:1 HB', '장초점 줌', [4.98, 7.69], s(90, 40)),
  ],
  // 렌즈 일체형 1.6배 줌. 시프트 V −35/+55%, H ±15%.
  'sony-phz61': [
    L('내장 줌 렌즈', '표준 줌 1.6배', [1.23, 1.97], { note: '렌즈 교체 불가' }),
  ],
  // PV710UL/PV800UL 교환 렌즈. 렌즈별 시프트 표 미확인 → 본체 범위(V +50/−10, H ±30).
  'nec-pv': [
    L('NP44ML-01LK', '초단초점 (미러, 고정)', 0.32, s(0, 0)),
    L('NP50ZL', '단초점 줌', [0.60, 0.76]),
    L('NP11FL', '단초점 (고정)', 0.79),
    L('NP40ZL', '광각 줌', [0.79, 1.11]),
    L('NP12ZL', '표준 줌', [1.16, 1.52]),
    L('NP41ZL', '줌', [1.30, 3.02]),
    L('NP13ZL', '줌', [1.46, 2.95]),
    L('NP14ZL', '장초점 줌', [2.90, 4.64]),
    L('NP43ZL', '장초점 줌', [2.99, 5.93]),
    L('NP15ZL', '장초점 줌', [4.59, 7.02]),
  ],
  // Barco TLD+ 렌즈: 같은 렌즈라도 DMD 크기에 따라 투사비가 달라 WUXGA(0.96")용과 4K UHD(0.9" WQ)용을 나눈다.
  'barco-tld-wu': [
    L('TLD+ 0.37', '초단초점 (고정)', 0.39),
    L('TLD+ 0.65-0.85', '단초점 줌', [0.67, 0.88]),
    L('TLD+ Ultra 0.8-1.16', '광각 줌', [0.86, 1.25]),
    L('TLD+ Ultra 1.25-1.6', '줌', [1.17, 1.50]),
    L('TLD+ 1.5-2.0', '줌', [1.39, 1.89]),
    L('TLD+ 2.0-2.8', '줌', [1.89, 2.55]),
    L('TLD+ 2.8-4.5', '줌', [2.56, 4.13]),
    L('TLD+ 4.5-7.5', '장초점 줌', [4.12, 6.97]),
    L('TLD+ 7.5-11.5', '장초점 줌', [6.92, 10.21]),
  ],
  'barco-tld-wq': [
    L('TLD+ 0.37', '초단초점 (고정)', 0.42),
    L('TLD+ 0.65-0.85', '단초점 줌', [0.71, 0.93]),
    L('TLD+ Ultra 0.8-1.16', '광각 줌', [0.93, 1.33]),
    L('TLD+ Ultra 1.25-1.6', '줌', [1.25, 1.60]),
    L('TLD+ 1.5-2.0', '줌', [1.49, 2.03]),
    L('TLD+ 2.0-2.8', '줌', [2.02, 2.73]),
    L('TLD+ 2.8-4.5', '줌', [2.74, 4.43]),
    L('TLD+ 4.5-7.5', '장초점 줌', [4.42, 7.46]),
    L('TLD+ 7.5-11.5', '장초점 줌', [7.41, 11.03]),
  ],
  'nec-pa10': [
    L('NP44ML', '초단초점 (미러, 고정)', 0.32, { note: '시프트 범위는 데이터시트 확인' }),
    L('NP50ZL', '단초점 줌', [0.60, 0.75]),
    L('NP40ZL', '광각 줌', [0.79, 1.11]),
    L('NP41ZL', '표준 줌', [1.30, 3.02]),
    L('NP43ZL', '장초점 줌', [2.99, 5.93]),
  ],
  'nec-pa15': [
    L('NP51ZL', '단초점 줌', [0.53, 0.65]),
    L('NP52ZL', '단초점 줌', [0.65, 0.86]),
    L('NP53ZL', '광각 줌', [0.86, 1.25]),
    L('NP54ZL', '표준 줌', [1.24, 2.01]),
    L('NP55ZL', '장초점 줌', [1.98, 3.95]),
    L('NP56ZL', '장초점 줌', [3.92, 7.50]),
  ],
  'nec-px': [
    L('NP45ZL', '광각 줌', [0.90, 1.20]),
    L('NP46ZL', '줌', [1.20, 1.56]),
    L('NP47ZL', '표준 줌', [1.50, 2.00]),
    L('NP48ZL', '장초점 줌', [2.00, 4.00]),
    L('NP49ZL', '장초점 줌', [4.00, 7.00]),
  ],
  // 시프트는 스펙 시트의 "Lens Shift (Frame)" 값(화면 높이·폭 대비)
  'dp-titan': [
    L('0.37:1', '초단초점 (직각, 고정)', 0.37, s(60, 31)),
    L('0.65-0.85:1', '단초점 줌 (직각)', [0.65, 0.85], s(51, 24)),
    L('0.67:1 HB', '단초점 (고정)', 0.67, s(10.8, 4.4)),
    L('1.12:1 HB', '고정', 1.12, s(56.7, 27.3)),
    L('1.39-1.87:1 HB', '줌', [1.39, 1.87], s([-45, 56.7], 27.3)),
    L('1.87-2.56:1 HB', '줌', [1.87, 2.56], s([-45, 56.7], 27.3)),
    L('2.56-4.16:1 HB', '줌', [2.56, 4.16], s([-45, 56.7], 27.3)),
    L('4.16-6.96:1 HB', '장초점 줌', [4.16, 6.96], s([-45, 56.7], 27.3)),
    L('6.92-10.36:1 HB', '장초점 줌', [6.92, 10.36], s([-45, 56.7], 27.3)),
  ],
};

const M = (o) => o;
export const MODELS = [
  // ── Epson ─────────────────────────────────────────────
  M({ id: 'epson-eb-pq2220b', lensOffset: [0, -0.0005], brand: 'Epson', model: 'EB-PQ2220B', dims: [0.586, 0.185, 0.492], lumens: 20000, res: [3840, 2160], resLabel: '4K (3840×2160, 4K 인핸스먼트)', tech: '3LCD 레이저', weightKg: 29.2, weightNote: '스펙 문서 기재 약 28.8–29.2 kg', shiftV: [-58, 58], shiftH: [-16, 16], lensSet: 'epson-pq', defaultLens: 'ELPLM15', sources: ['epsonPQ', 'epsonPQweb'] }),
  M({ id: 'epson-eb-pq2216b', lensOffset: [0, -0.0005], brand: 'Epson', model: 'EB-PQ2216B', dims: [0.586, 0.185, 0.492], lumens: 16000, res: [3840, 2160], resLabel: '4K (3840×2160, 4K 인핸스먼트)', tech: '3LCD 레이저', weightKg: 29.2, weightNote: '스펙 문서 기재 약 28.8–29.2 kg', shiftV: [-58, 58], shiftH: [-16, 16], lensSet: 'epson-pq', defaultLens: 'ELPLM15', sources: ['epsonPQ', 'epsonPQweb'] }),
  M({ id: 'epson-eb-pq2213b', lensOffset: [0, -0.0005], brand: 'Epson', model: 'EB-PQ2213B', dims: [0.586, 0.185, 0.492], lumens: 13000, res: [3840, 2160], resLabel: '4K (3840×2160, 4K 인핸스먼트)', tech: '3LCD 레이저', weightKg: 28.8, weightNote: '스펙 문서 기재 약 28.8–29.2 kg', shiftV: [-58, 58], shiftH: [-16, 16], lensSet: 'epson-pq', defaultLens: 'ELPLM15', excludeLenses: ['ELPLX02S'], sources: ['epsonPQ', 'epsonPQweb'] }),
  M({ id: 'epson-eb-pu2220b', lensOffset: [0, -0.0005], brand: 'Epson', model: 'EB-PU2220B', dims: [0.586, 0.185, 0.492], lumens: 20000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 24.4, shiftV: [-60, 60], shiftH: [-18, 18], lensSet: 'epson-pu', defaultLens: 'ELPLM15', sources: ['epsonPU'] }),
  M({ id: 'epson-eb-pu2216b', lensOffset: [0, -0.0005], brand: 'Epson', model: 'EB-PU2216B', dims: [0.586, 0.185, 0.492], lumens: 16000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 24.2, shiftV: [-60, 60], shiftH: [-18, 18], lensSet: 'epson-pu', defaultLens: 'ELPLM15', sources: ['epsonPU'] }),
  M({ id: 'epson-eb-pu2213b', lensOffset: [0, -0.0005], brand: 'Epson', model: 'EB-PU2213B', dims: [0.586, 0.185, 0.492], lumens: 13000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 23.7, shiftV: [-60, 60], shiftH: [-18, 18], lensSet: 'epson-pu', defaultLens: 'ELPLM15', sources: ['epsonPU'] }),
  // EB-L1755U: 렌즈 투사비는 사양서의 U 모델(16:10) 값이 PU 계열과 같아 같은 렌즈 목록을 쓴다. 사양서에 없는 ELPLM08·ELPLX02S는 제외.
  M({ id: 'epson-eb-l1755u', lensOffset: [0, -0.0055], brand: 'Epson', model: 'EB-L1755U', dims: [0.586, 0.185, 0.492], dimsNote: '돌출부 제외, 다리 포함 높이 211mm', lumens: 15000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 24.1, weightNote: 'ELPLM15 렌즈 포함', powerW: 1024, shiftV: [-60, 60], shiftH: [-18, 18], lensSet: 'epson-pu', defaultLens: 'ELPLM15', excludeLenses: ['ELPLM08', 'ELPLX02S'], sources: ['epsonL1755'] }),
  M({ id: 'epson-eb-pu2010b', lensOffset: [0, -0.016], brand: 'Epson', model: 'EB-PU2010B', dims: [0.545, 0.164, 0.436], lumens: 10000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 16.8, shiftV: [-60, 60], shiftH: [-18, 18], lensSet: 'epson-pu', defaultLens: 'ELPLM15', sources: ['epsonPU2010'] }),
  M({ id: 'epson-eb-pu1008b', lensOffset: [0, -0.016], brand: 'Epson', model: 'EB-PU1008B', dims: [0.545, 0.164, 0.436], lumens: 8500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 16.3, shiftV: [-67, 67], shiftH: [-30, 30], lensSet: 'epson-pu1000', defaultLens: 'ELPLM08', sources: ['epsonPU2010'] }),
  M({ id: 'epson-eb-pu1007b', lensOffset: [0, -0.016], brand: 'Epson', model: 'EB-PU1007B', dims: [0.545, 0.164, 0.436], lumens: 7000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 16.3, shiftV: [-67, 67], shiftH: [-30, 30], lensSet: 'epson-pu1000', defaultLens: 'ELPLM08', sources: ['epsonPU2010'] }),
  M({ id: 'epson-eb-pu1006w', lensOffset: [0, -0.016], brand: 'Epson', model: 'EB-PU1006W', dims: [0.545, 0.164, 0.436], lumens: 6000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 15.4, shiftV: [-67, 67], shiftH: [-30, 30], lensSet: 'epson-pu1000', defaultLens: 'ELPLM08', sources: ['epsonPU2010'] }),
  M({ id: 'epson-eb-l730u', lensOffset: [0, 0.001], brand: 'Epson', model: 'EB-L730U', dims: [0.44, 0.122, 0.304], dimsNote: '다리 제외', lumens: 7000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저 · 렌즈 일체형', weightKg: 8.4, shiftV: [-50, 50], shiftH: [-20, 20], lensSet: 'epson-l730', defaultLens: '내장 줌 렌즈', sources: ['epsonL730'] }),
  M({ id: 'epson-eb-l630u', lensOffset: [0, 0.001], brand: 'Epson', model: 'EB-L630U', dims: [0.44, 0.122, 0.304], dimsNote: '다리 제외', lumens: 6200, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저 · 렌즈 일체형', weightKg: 8.4, shiftV: [-50, 50], shiftH: [-20, 20], lensSet: 'epson-l730', defaultLens: '내장 줌 렌즈', sources: ['epsonL730'] }),
  M({ id: 'optoma-uhd35p', lensOffset: [-0.0557, 0.0052], brand: 'Optoma', model: 'UHD35+', dims: [0.315, 0.118, 0.27], lumens: 4000, res: [3840, 2160], resLabel: '4K UHD (3840×2160, XPR)', tech: 'DLP 램프 · 렌즈 일체형', weightKg: 4.2, weightNote: '9.3 lb(ProjectorCentral). 램프 수명 밝은 모드 4,000시간이라 광원 시간 손실(레이저 기준)과 다름', shiftV: [52.5, 52.5], shiftH: [0, 0], lensSet: 'optoma-uhd35p', defaultLens: '내장 줌 렌즈', sources: ['optomaUHD35p'] }),
  M({ id: 'epson-eb-l200sw', lensOffset: [-0.049, -0.0041], brand: 'Epson', model: 'EB-L200SW', lumens: 3800, res: [1280, 800], resLabel: 'WXGA (1280×800)', tech: '3LCD 레이저 · 단초점 일체형', weightKg: 4.5, dims: [0.325, 0.09, 0.337], shiftV: [41, 41], shiftH: [0, 0], lensSet: 'epson-l200sw', defaultLens: '내장 단초점 렌즈', sources: ['epsonL200'] }),
  // ── Panasonic ─────────────────────────────────────────
  M({ id: 'pana-pt-rq35k', lensOffset: [0, 0.0485], brand: 'Panasonic', model: 'PT-RQ35K2', dims: [0.598, 0.353, 0.78], lumens: 30500, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '3-Chip DLP 레이저', weightKg: 69.8, shiftV: [-55, 55], shiftH: [-20, 20], lensSet: 'pana-rq35', defaultLens: 'ET-D3LES20', sources: ['panaRQ35', 'panaCatalog'] }),
  M({ id: 'pana-pt-rz34k', lensOffset: [0, 0.0485], brand: 'Panasonic', model: 'PT-RZ34K2', dims: [0.598, 0.353, 0.78], lumens: 30500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 68.6, shiftV: [-55, 55], shiftH: [-20, 20], lensSet: 'pana-rq35', defaultLens: 'ET-D3LES20', sources: ['panaRQ35', 'panaCatalog'] }),
  M({ id: 'pana-pt-rq25k', lensOffset: [0, 0], brand: 'Panasonic', model: 'PT-RQ25K', dims: [0.55, 0.22, 0.57], lumens: 20000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '3-Chip DLP 레이저', weightKg: 35.0, shiftV: [-66, 66], shiftH: [-24, 24], lensSet: 'pana-rq25', defaultLens: 'ET-D3LES20', sources: ['panaRQ25', 'panaCatalog'] }),
  M({ id: 'pana-pt-rz24k', lensOffset: [0, 0], brand: 'Panasonic', model: 'PT-RZ24K', dims: [0.55, 0.22, 0.57], dimsNote: '시리즈 공통 치수', lumens: 20000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 35.0, shiftV: [-66, 66], shiftH: [-24, 24], lensSet: 'pana-rq25', defaultLens: 'ET-D3LES20', sources: ['panaRQ25', 'panaCatalog'] }),
  M({ id: 'pana-pt-rq18k', lensOffset: [0, 0], brand: 'Panasonic', model: 'PT-RQ18K', dims: [0.55, 0.22, 0.57], lumens: 16000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '3-Chip DLP 레이저', weightKg: 35.0, shiftV: [-66, 66], shiftH: [-24, 24], lensSet: 'pana-rq25', defaultLens: 'ET-D3LES20', sources: ['panaRQ25', 'panaCatalog'] }),
  M({ id: 'pana-pt-rz17k', lensOffset: [0, 0], brand: 'Panasonic', model: 'PT-RZ17K', dims: [0.55, 0.22, 0.57], dimsNote: '시리즈 공통 치수', lumens: 16000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 35.0, shiftV: [-66, 66], shiftH: [-24, 24], lensSet: 'pana-rq25', defaultLens: 'ET-D3LES20', sources: ['panaRQ25', 'panaCatalog'] }),
  M({ id: 'pana-pt-req12', lensOffset: [0, 0.006], brand: 'Panasonic', model: 'PT-REQ12', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 12000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaREQ12'] }),
  M({ id: 'pana-pt-req10', lensOffset: [0, 0.006], brand: 'Panasonic', model: 'PT-REQ10', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 10000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaREQ12'] }),
  M({ id: 'pana-pt-rez12', lensOffset: [0, 0.006], brand: 'Panasonic', model: 'PT-REZ12', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 12000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaREZ12'] }),
  M({ id: 'pana-pt-rez80', lensOffset: [0, 0.006], brand: 'Panasonic', model: 'PT-REZ80', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 8000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaREZ12'] }),
  M({ id: 'pana-pt-mz20kl', lensOffset: [0, -0.0055], brand: 'Panasonic', model: 'PT-MZ20KL', dims: [0.65, 0.185, 0.44], lumens: 20000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 23.0, shiftV: [-60, 60], shiftH: [-20, 20], lensSet: 'pana-em', defaultLens: 'ET-EMS650', sources: ['panaMZ20'] }),
  M({ id: 'pana-pt-mz17kl', lensOffset: [0, -0.0055], brand: 'Panasonic', model: 'PT-MZ17KL', dims: [0.65, 0.185, 0.44], dimsNote: '시리즈 공통 치수', lumens: 16500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 22.5, shiftV: [-60, 60], shiftH: [-20, 20], lensSet: 'pana-em', defaultLens: 'ET-EMS650', sources: ['panaMZ20'] }),
  M({ id: 'pana-pt-mz14kl', lensOffset: [0, -0.0055], brand: 'Panasonic', model: 'PT-MZ14KL', dims: [0.65, 0.185, 0.44], lumens: 14000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 22.5, shiftV: [-60, 60], shiftH: [-20, 20], lensSet: 'pana-em', defaultLens: 'ET-EMS650', sources: ['panaMZ20'] }),
  M({ id: 'pana-pt-mz11kl', lensOffset: [0, -0.0055], brand: 'Panasonic', model: 'PT-MZ11KL', dims: [0.65, 0.185, 0.44], dimsNote: '시리즈 공통 치수', lumens: 11000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: null, shiftV: [-60, 60], shiftH: [-20, 20], lensSet: 'pana-em', defaultLens: 'ET-EMS650', sources: ['panaMZ20'] }),
  M({ id: 'pana-pt-req15', lensOffset: [0, 0.006], brand: 'Panasonic', model: 'PT-REQ15', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 15000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-rez15', lensOffset: [0, 0.006], brand: 'Panasonic', model: 'PT-REZ15', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 15000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-req80', lensOffset: [0, 0.006], brand: 'Panasonic', model: 'PT-REQ80', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 8000, res: [3840, 2400], resLabel: '4K (3840×2400, Quad Pixel Drive)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-rez10', lensOffset: [0, 0.006], brand: 'Panasonic', model: 'PT-REZ10', dims: [0.498, 0.212, 0.538], dimsNote: '렌즈 제외 본체(L 모델) 기준, 기본 렌즈 포함 깊이 648 mm', lumens: 10000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 28.7, weightNote: '기본 렌즈 포함', shiftV: [-60, 60], shiftH: [-29, 29], lensSet: 'pana-c1', defaultLens: 'ET-C1S600', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-frq60', lensOffset: [0, 0.0035], brand: 'Panasonic', model: 'PT-FRQ60', dims: [0.498, 0.168, 0.492], lumens: 6000, res: [3840, 2160], resLabel: '4K (3840×2160, Quad Pixel Drive)', tech: '1-Chip DLP 레이저 · 렌즈 일체형', weightKg: 16.4, shiftV: [-48, 71], shiftH: [-27, 34], lensSet: 'pana-frq', defaultLens: '내장 줌 렌즈', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-frq50', lensOffset: [0, 0.0035], brand: 'Panasonic', model: 'PT-FRQ50', dims: [0.498, 0.168, 0.492], lumens: 5200, res: [3840, 2160], resLabel: '4K (3840×2160, Quad Pixel Drive)', tech: '1-Chip DLP 레이저 · 렌즈 일체형', weightKg: 16.1, shiftV: [-48, 71], shiftH: [-27, 34], lensSet: 'pana-frq', defaultLens: '내장 줌 렌즈', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-frz60', lensOffset: [0, 0.0035], brand: 'Panasonic', model: 'PT-FRZ60', dims: [0.498, 0.168, 0.492], lumens: 6000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저 · 렌즈 일체형', weightKg: 16.1, shiftV: [-44, 64], shiftH: [-27, 34], lensSet: 'pana-frz', defaultLens: '내장 줌 렌즈', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-frz50', lensOffset: [0, 0.0035], brand: 'Panasonic', model: 'PT-FRZ50', dims: [0.498, 0.168, 0.492], lumens: 5200, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저 · 렌즈 일체형', weightKg: 16.0, shiftV: [-44, 64], shiftH: [-27, 34], lensSet: 'pana-frz', defaultLens: '내장 줌 렌즈', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-mz882', lensOffset: [0, -0.008], brand: 'Panasonic', model: 'PT-MZ882', dims: [0.561, 0.224, 0.439], lumens: 8200, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 18.6, shiftV: [-67, 67], shiftH: [-35, 35], lensSet: 'pana-mz882', defaultLens: '기본 제공 줌 렌즈', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-mz782', lensOffset: [0, -0.008], brand: 'Panasonic', model: 'PT-MZ782', dims: [0.561, 0.224, 0.439], lumens: 7500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 18.6, shiftV: [-67, 67], shiftH: [-35, 35], lensSet: 'pana-mz882', defaultLens: '기본 제공 줌 렌즈', sources: ['panaCatalog'] }),
  M({ id: 'pana-pt-mz682', lensOffset: [0, -0.008], brand: 'Panasonic', model: 'PT-MZ682', dims: [0.561, 0.224, 0.439], lumens: 6500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 17.6, shiftV: [-67, 67], shiftH: [-35, 35], lensSet: 'pana-mz882', defaultLens: '기본 제공 줌 렌즈', sources: ['panaCatalog'] }),
  // ── Sony ─────────────────────────────────────────────
  M({ id: 'sony-vpl-fhz131l', lensOffset: [0, 0.0075], brand: 'Sony', model: 'VPL-FHZ131L', dims: [0.544, 0.205, 0.564], lumens: 13000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 27, shiftV: [-107, 107], shiftH: [-57, 57], lensSet: 'sony-z4', defaultLens: 'VPLL-Z4111', sources: ['sonyFHZ'] }),
  M({ id: 'sony-vpl-fhz101l', lensOffset: [0, 0.0075], brand: 'Sony', model: 'VPL-FHZ101L', dims: [0.544, 0.205, 0.564], lumens: 10000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 26, shiftV: [-107, 107], shiftH: [-57, 57], lensSet: 'sony-z4', defaultLens: 'VPLL-Z4111', sources: ['sonyFHZ'] }),
  M({ id: 'sony-vpl-fhz91l', lensOffset: [0, 0.0075], brand: 'Sony', model: 'VPL-FHZ91L', dims: [0.544, 0.205, 0.564], lumens: 9000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 26, shiftV: [-107, 107], shiftH: [-57, 57], lensSet: 'sony-z4', defaultLens: 'VPLL-Z4111', sources: ['sonyFHZ'] }),
  M({ id: 'sony-vpl-gtz380', lensOffset: [0, 0.006], brand: 'Sony', model: 'VPL-GTZ380', dims: [0.56, 0.228, 0.76], lumens: 10000, res: [4096, 2160], resLabel: '4K (4096×2160)', tech: 'SXRD 레이저', weightKg: 51, shiftV: [-80, 80], shiftH: [-33, 33], lensSet: 'sony-z8', defaultLens: 'VPLL-Z8014', sources: ['sonyGTZ'] }),
  // ── Barco ─────────────────────────────────────────────
  // 광출력은 center lumens. 렌즈 시프트는 제조사 표기(예: 수직 −100~+130%)를 화면 절반 높이 기준으로 보고 이 앱의 기준(화면 높이 대비)으로 환산했으며, 렌즈마다 다르다.
  M({ id: 'barco-udx-w32', lensOffset: [-0.125, 0.0125], brand: 'Barco', model: 'UDX-W32', dims: [0.66, 0.35, 0.83], lumens: 32000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 92, shiftV: [-50, 65], shiftH: [-20, 20], lensSet: 'barco-tld-wu', defaultLens: 'TLD+ 1.5-2.0', sources: ['barcoUDX'] }),
  M({ id: 'barco-udx-4k22', lensOffset: [-0.125, 0.0125], brand: 'Barco', model: 'UDX-4K22', dims: [0.66, 0.35, 0.83], lumens: 20000, res: [3840, 2400], resLabel: '4K UHD (3840×2400, 네이티브 2560×1600)', tech: '3-Chip DLP 레이저', weightKg: 87.5, shiftV: [-50, 65], shiftH: [-20, 20], lensSet: 'barco-tld-wq', defaultLens: 'TLD+ 1.5-2.0', sources: ['barcoUDX'] }),
  M({ id: 'barco-udm-w22', lensOffset: [-0.0945, 0.0159], brand: 'Barco', model: 'UDM-W22', dims: [0.54, 0.339, 0.725], lumens: 21000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 48, shiftV: [-75, 80], shiftH: [-25, 25], lensSet: 'barco-tld-wu', defaultLens: 'TLD+ 1.5-2.0', sources: ['barcoUDM'] }),
  M({ id: 'barco-udm-4k22', lensOffset: [-0.0945, 0.0159], brand: 'Barco', model: 'UDM-4K22', dims: [0.54, 0.339, 0.725], lumens: 20000, res: [3840, 2400], resLabel: '4K UHD (3840×2400, 네이티브 2560×1600)', tech: '3-Chip DLP 레이저', weightKg: 48, shiftV: [-75, 80], shiftH: [-25, 25], lensSet: 'barco-tld-wq', defaultLens: 'TLD+ 1.5-2.0', sources: ['barcoUDM'] }),
  // ── Sharp/NEC ─────────────────────────────────────────
  M({ id: 'nec-np-px2201ul', lensOffset: [0, 0], brand: 'Sharp/NEC', model: 'NP-PX2201UL', dims: [0.53, 0.275, 0.748], lumens: 20000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 51, shiftV: [-10, 50], shiftH: [-30, 30], lensSet: 'nec-px', defaultLens: 'NP47ZL', sources: ['necPX'] }),
  M({ id: 'nec-np-pa1505ul', lensOffset: [0.0015, 0.0123], brand: 'Sharp/NEC', model: 'NP-PA1505UL', dims: [0.599, 0.238, 0.49], lumens: 14000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 28.7, shiftV: [-65, 65], shiftH: [-25, 25], lensSet: 'nec-pa15', defaultLens: 'NP54ZL', sources: ['necPA'] }),
  M({ id: 'nec-np-pa1004ul', lensOffset: [0, 0.0222], brand: 'Sharp/NEC', model: 'NP-PA1004UL', dims: [0.599, 0.208, 0.49], lumens: 9000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 24.4, shiftV: [-10, 50], shiftH: [-20, 20], lensSet: 'nec-pa10', defaultLens: 'NP41ZL', sources: ['necPA'] }),
  // ── Digital Projection ────────────────────────────────
  M({ id: 'dp-titan-37000-wu', lensOffset: [-0.1039, 0.0264], brand: 'Digital Projection', model: 'TITAN Laser 37000 WU', dims: [0.65, 0.397, 0.969], lumens: 37000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3-Chip DLP 레이저', weightKg: 95, shiftV: [-45, 56.7], shiftH: [-27.3, 27.3], lensSet: 'dp-titan', defaultLens: '1.39-1.87:1 HB', sources: ['dpTitan'] }),
  // ── 2026-12-29 추가: 공연·전시에서 많이 쓰는 기종 ─────────
  M({ id: 'epson-eb-l1075u', lensOffset: [0, -0.016], brand: 'Epson', model: 'EB-L1075U', dims: [0.545, 0.164, 0.436], lumens: 7000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 16.9, shiftV: [-67, 67], shiftH: [-30, 30], lensSet: 'epson-l1000', defaultLens: 'ELPLM08', sources: ['epsonL1075'] }),
  M({ id: 'epson-eb-l1070u', lensOffset: [0, -0.016], brand: 'Epson', model: 'EB-L1070U', dims: [0.545, 0.164, 0.436], lumens: 6000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 16.9, shiftV: [-67, 67], shiftH: [-30, 30], lensSet: 'epson-l1000', defaultLens: 'ELPLM08', sources: ['epsonL1075'] }),
  M({ id: 'pana-pt-rz120', lensOffset: [0, 0.0135], brand: 'Panasonic', model: 'PT-RZ120', dims: [0.498, 0.200, 0.581], dimsNote: '렌즈 포함', lumens: 12000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저 · 렌즈 일체형', weightKg: 23.6, shiftV: [-16, 50], shiftH: [-10, 30], lensSet: 'pana-rz120', defaultLens: '내장 줌 렌즈', sources: ['panaRZ120'] }),
  M({ id: 'sony-vpl-phz61', lensOffset: [-0.069, -0.008], brand: 'Sony', model: 'VPL-PHZ61', dims: [0.422, 0.129, 0.338], lumens: 6400, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저 · 렌즈 일체형', weightKg: 7.0, shiftV: [-35, 55], shiftH: [-15, 15], lensSet: 'sony-phz61', defaultLens: '내장 줌 렌즈', sources: ['sonyPHZ61'] }),
  M({ id: 'barco-g62-w14', lensOffset: [0, -0.0189], brand: 'Barco', model: 'G62-W14', dims: [0.484, 0.195, 0.529], lumens: 11500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 22.7, shiftV: [-100, 100], shiftH: [-30, 30], lensSet: 'barco-g', defaultLens: 'R9801784', sources: ['barcoG62'] }),
  M({ id: 'christie-dwu1075-gs', lensOffset: [0, -0.016], brand: 'Christie', model: 'DWU1075-GS', dims: [0.480, 0.190, 0.555], lumens: 9500, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '1-Chip DLP 레이저', weightKg: 24.9, shiftV: [-100, 100], shiftH: [-30, 30], lensSet: 'christie-gs', defaultLens: '140-100102', sources: ['christieGS'] }),
  M({ id: 'christie-griffyn-4k35', brand: 'Christie', model: 'Griffyn 4K35-RGB', dims: [0.635, 0.381, 0.922], lumens: 32500, res: [4096, 2160], resLabel: '4K (4096×2160)', tech: '3-Chip DLP RGB 레이저', weightKg: 81.2, shiftV: [-90, 90], shiftH: [-40, 40], lensSet: 'christie-griffyn', defaultLens: '1.45-2.17:1', sources: ['christieGriffyn'] }),
  M({ id: 'nec-np-pv800ul', lensOffset: [0, 0.004], brand: 'Sharp/NEC', model: 'NP-PV800UL', dims: [0.503, 0.168, 0.411], lumens: 8000, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 11.2, shiftV: [-10, 50], shiftH: [-30, 30], lensSet: 'nec-pv', defaultLens: 'NP13ZL', sources: ['necPV'] }),
  M({ id: 'nec-np-pv710ul', lensOffset: [0, 0.004], brand: 'Sharp/NEC', model: 'NP-PV710UL', dims: [0.503, 0.168, 0.411], lumens: 7100, res: [1920, 1200], resLabel: 'WUXGA (1920×1200)', tech: '3LCD 레이저', weightKg: 11.2, shiftV: [-10, 50], shiftH: [-30, 30], lensSet: 'nec-pv', defaultLens: 'NP13ZL', sources: ['necPV'] }),
];

export const BRANDS = [...new Set(MODELS.map((m) => m.brand))];

// ── 직접 입력 모델 (프로젝트에 저장되는 사용자 사양) ─────────
// spec: { id, name, lumens, res:[w,h], tr:[min,max], shiftV:[lo,hi], shiftH:[lo,hi], weightKg|null, dims:[w,h,d](m)|null }
export const CUSTOM_BRAND = '직접 입력';
export const CUSTOM_LENS = '직접 입력 렌즈';
let customSpecs = [], customModels = [];
const toModel = (c) => ({
  id: c.id, brand: CUSTOM_BRAND, model: c.name, custom: true,
  lumens: c.lumens, res: c.res, resLabel: `${c.res[0]}×${c.res[1]}`, tech: '직접 입력한 사양',
  weightKg: c.weightKg || null, dims: c.dims || null, shiftV: c.shiftV, shiftH: c.shiftH,
  lenses: [L(CUSTOM_LENS, c.tr[0] === c.tr[1] ? '고정 초점' : '줌', c.tr)], defaultLens: CUSTOM_LENS, sources: [],
});
/** 열려 있는 프로젝트의 직접 입력 모델을 등록한다(getModel이 찾을 수 있게) */
export function setCustomModels(list) {
  customSpecs = Array.isArray(list) ? list : [];
  customModels = customSpecs.map(toModel);
}
export const getCustomSpecs = () => customSpecs;
export const allModels = () => (customModels.length ? [...MODELS, ...customModels] : MODELS);

export const getModel = (id) => MODELS.find((m) => m.id === id) || customModels.find((m) => m.id === id) || MODELS[0];
export const lensesFor = (model) =>
  model.lenses || LENS_SETS[model.lensSet].filter((l) => !(model.excludeLenses || []).includes(l.id));
export const getLens = (model, lensId) => {
  const list = lensesFor(model);
  return list.find((l) => l.id === lensId) || list.find((l) => l.id === model.defaultLens) || list[0];
};
/** 모델+렌즈 조합의 실제 시프트 범위(렌즈별 제한 우선) */
// 상하·좌우 시프트를 같이 쓸 때의 한계. 실제 렌즈는 둘을 동시에 최대로 쓸 수 없고
// 범위가 마름모·타원 모양으로 줄어든다. 기종별 도표가 없어 타원 (v/V)²+(h/H)² ≤ 1로 근사하고,
// 막지 않고 경고만 한다(값은 각 방향 한계 안이면 그대로 둠).
export const shiftCombo = (shiftV, shiftH, r) => {
  const lim = (x, [lo, hi]) => (x >= 0 ? hi : -lo);
  const a = lim(shiftV, r.v), b = lim(shiftH, r.h);
  if (!shiftV || !shiftH || a <= 0 || b <= 0) return 0;
  return (shiftV / a) ** 2 + (shiftH / b) ** 2;
};
export const SHIFT_COMBO_WARN = '상하·좌우 시프트를 함께 크게 썼습니다. 실제 렌즈는 둘을 동시에 최대로 쓰지 못하는 경우가 많으니 제조사 시프트 도표로 확인하세요(타원 근사로 판단).';

export const shiftRange = (model, lens) => ({
  v: lens.shiftV || model.shiftV,
  h: lens.shiftH || model.shiftH,
});
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ── 실제 광량 손실 (추정 모델) ─────────────────────────────
// 제조사 정격 광출력은 줌을 가장 넓게(광각) 하고 가장 밝은 모드로 잰 값이다(ISO 21118).
// 실제 현장에서는 아래 세 가지로 더 어두워진다.
/** 광학 줌: 망원 쪽으로 갈수록 렌즈 유효 조리개가 작아져 어두워진다.
 *  공개 리뷰 실측 경향(1.2배 줌 약 −8%, 1.6배 약 −20%, 2배 약 −30%)에 맞춘 로그 근사. 렌즈별 실측값이 아니다. */
export const ZOOM_LOSS_PER_DOUBLING = 0.30;
export function zoomFactor(lens, tr) {
  if (lens.digitalZoom) return (lens.tr[0] / tr) ** 2;              // 디지털 줌: 쓰는 패널 면적만큼
  if (!(lens.tr[1] > lens.tr[0]) || !(tr > lens.tr[0])) return 1;
  return Math.max(0.5, 1 - ZOOM_LOSS_PER_DOUBLING * Math.log2(tr / lens.tr[0]));
}
/** 화질 모드: 정격은 가장 밝은(색이 녹색으로 치우친) 모드 기준. 흰색을 맞추면 그만큼 빛을 버린다. 일반적인 범위의 대표값. */
export const PIC_MODES = {
  bright: { name: '가장 밝은 모드 (정격값)', k: 1 },
  standard: { name: '표준 · 화이트 보정', k: 0.85 },
  accurate: { name: '색 정확 (sRGB · Rec.709)', k: 0.7 },
};
export const PIC_MODE_DEFAULT = 'standard';
/** 광원 사용 시간: 레이저 광원 수명 20,000시간 = 밝기가 처음의 50%가 되는 시간(Epson·Panasonic 정의). 지수 감소로 근사 */
export const LIGHT_LIFE_H = 20000;
export const ageFactor = (hours) => 0.5 ** (Math.max(0, hours || 0) / LIGHT_LIFE_H);
/** 주변부 밝기 기본값(중심 대비 %). 데이터시트의 균일도는 보통 80–90% */
export const EDGE_DEFAULT = 85;
