// 언리얼로 내보내기: 지금 화면의 극장·스크린·소품을 GLB 한 파일로 굽고, 프로젝터·조명 정보를 그 안(scene extras)에 넣는다.
// 언리얼 플러그인(unreal/OneSimulation)이 이 파일을 읽어 메시·프로젝터·조명을 자동으로 세운다. 블렌더 등에서도 열린다.
// 좌표는 glTF 그대로(미터, Y 위, 오른손). 언리얼 쪽 변환은 플러그인이 한 곳에서 한다.
// 한계: 재질은 색·거칠기·금속·발광·불투명도만(무늬 텍스처·평면도 이미지는 빠짐), 씬 키프레임·퀵 코너 보정은 아직 안 넘김.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { optics } from './engine.js';
import { getSource } from './sources.js';
import { candela } from './lights.js';
import { bodyDims } from './mount.js';

export const UE_FORMAT = 'one-simulation/unreal';
export const UE_FORMAT_VERSION = 1;

const round = (x, d = 5) => +x.toFixed(d);
const vec = (v) => [round(v.x), round(v.y), round(v.z)];

/** 화면에 보이는(조상까지 모두 visible) 메시만 */
function visibleChain(o, stop) {
  for (let x = o; x && x !== stop; x = x.parent) if (!x.visible) return false;
  return true;
}

/** 셰이더 재질(createSurfaceMaterial)이나 일반 three 재질에서 색·거칠기 등을 뽑는다 */
function materialInfo(mt) {
  const u = mt?.uniforms;
  if (u?.uBase) {
    return {
      color: u.uBase.value.clone(), rough: u.uRough?.value ?? 0.8, metal: u.uMetal?.value ?? 0,
      emissive: u.uEmis?.value?.clone() ?? new THREE.Color(0, 0, 0), opacity: u.uOpacity?.value ?? 1,
      reflect: u.uReflect?.value ?? 1,
    };
  }
  return {
    color: mt?.color?.clone() ?? new THREE.Color(0.6, 0.6, 0.6), rough: mt?.roughness ?? 0.8, metal: mt?.metalness ?? 0,
    emissive: mt?.emissive?.clone() ?? new THREE.Color(0, 0, 0), opacity: mt?.opacity ?? 1, reflect: 1,
  };
}
const matKey = (m) => [m.color.r, m.color.g, m.color.b, m.rough, m.metal, m.emissive.r, m.emissive.g, m.emissive.b, m.opacity, m.reflect].map((x) => x.toFixed(3)).join(',');

/** 위치·법선만 남기고 월드 좌표로 구운 인덱스 지오메트리(그룹별 재질은 쪼갠다) */
function bakedParts(mesh) {
  const src = mesh.geometry;
  if (!src?.attributes?.position) return [];
  const mats = [].concat(mesh.material);
  const groups = Array.isArray(mesh.material) && src.groups.length ? src.groups : [{ start: 0, count: src.index ? src.index.count : src.attributes.position.count, materialIndex: 0 }];
  const out = [];
  for (const gr of groups) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position.clone());
    if (src.attributes.normal) g.setAttribute('normal', src.attributes.normal.clone());
    const full = src.index ? Array.from(src.index.array) : Array.from({ length: src.attributes.position.count }, (_, i) => i);
    const idx = full.slice(gr.start, gr.start + Math.min(gr.count, full.length - gr.start));
    if (idx.length < 3) continue;
    g.setIndex(idx);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(mesh.matrixWorld);   // 음수 배율(거울)이면 감기 방향이 뒤집히지만, 플러그인이 양면 재질을 써서 보이는 데는 문제없다
    out.push({ geo: g, mat: materialInfo(mats[gr.materialIndex ?? 0] || mats[0]) });
  }
  return out;
}

/** 프로젝터 한 대: 위치·방향(월드), 1m 거리의 화면 경계(시프트 포함), 실제 광속 */
function projectorInfo(engine, p) {
  const rig = engine.rigs.get(p.id);
  if (!rig) return null;
  rig.group.updateMatrixWorld(true);
  const m = rig.cam.matrixWorld;
  const pos = new THREE.Vector3().setFromMatrixPosition(m);
  const fwd = new THREE.Vector3(0, 0, -1).transformDirection(m);
  const up = new THREE.Vector3(0, 1, 0).transformDirection(m);
  const right = new THREE.Vector3(1, 0, 0).transformDirection(m);
  const o = optics(p);
  const src = p.source ? getSource(p.source.id) : null;
  return {
    id: p.id, name: p.name, color: p.color, visible: p.visible !== false,
    model: [o.model.brand, o.model.model].filter(Boolean).join(' ') || o.model.id, modelId: o.model.id, lens: o.lens.name || o.lens.id,
    resolution: [o.model.res[0], o.model.res[1]], throwRatio: round(p.tr, 4),
    shift: [p.shiftH, p.shiftV], ceiling: p.mount?.type === 'ceiling',
    position: vec(pos), forward: vec(fwd), up: vec(up), right: vec(right),
    // 투사 방향 1m 앞 평면에서의 화면 경계(m). 오른쪽·위가 +. 언리얼 쪽은 이것으로 투사 행렬을 만든다
    frustum: { left: round(o.cx - o.W / 2), right: round(o.cx + o.W / 2), bottom: round(o.cy - o.H / 2), top: round(o.cy + o.H / 2) },
    body: bodyDims(o.model).map((x) => round(x, 3)),   // 본체 폭·높이·깊이(m). 렌즈가 원점, 본체는 뒤쪽(+Z)
    lumens: Math.round(o.flux), ratedLumens: o.model.lumens, edge: o.edge,
    // 언리얼 플러그인의 프로젝터 목록으로 다시 계산·조절할 수 있게 원래 설정도 넣는다(직접 입력 모델은 목록에 없어 frustum을 쓴다)
    spec: { modelId: o.model.custom ? null : o.model.id, lensId: o.lens.id, tr: p.tr, shiftV: p.shiftV, shiftH: p.shiftH,
      brightness: p.brightness, picMode: p.picMode || null, hours: p.hours || 0, calib: p.calib > 0 ? p.calib : 1 },
    // 웹앱에서 고른 입력. NDI면 같은 이름의 소스를 언리얼이 바로 잡는다
    input: src ? { kind: src.kind, name: src.label } : p.source ? { kind: 'unknown', name: p.source.label } : null,
  };
}

function lightInfo(engine, l) {
  const lamp = engine.lamps.get(l.id);
  if (!lamp) return null;
  lamp.group.updateMatrixWorld(true);
  const m = lamp.group.matrixWorld;
  return {
    id: l.id, name: l.name, type: l.type, visible: l.visible !== false,
    position: vec(new THREE.Vector3().setFromMatrixPosition(m)), forward: vec(new THREE.Vector3(0, 0, -1).transformDirection(m)),
    color: l.color, angle: l.angle, soft: l.soft, candela: Math.round(candela(l)), lumens: Math.round((l.lm ?? 0) * (l.intensity ?? 100) / 100),
    shadow: l.shadow !== false, gobo: l.gobo || 'none',
  };
}

/** GLB(glTF 2.0 바이너리) 쓰기. parts: [{ name, extras, items: [{ geo, mat }] }] */
function writeGlb(parts, sceneExtras) {
  const json = { asset: { version: '2.0', generator: 'One Simulation' }, scene: 0, scenes: [{ name: sceneExtras.project, nodes: [], extras: sceneExtras }],
    nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  const chunks = []; let off = 0;
  const push = (typed, target) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (bytes.byteLength % 4)) % 4;
    json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: bytes.byteLength, target });
    chunks.push(bytes); if (pad) chunks.push(new Uint8Array(pad));
    off += bytes.byteLength + pad;
    return json.bufferViews.length - 1;
  };
  const matIndex = new Map();
  const material = (m) => {
    const k = matKey(m);
    if (matIndex.has(k)) return matIndex.get(k);
    json.materials.push({
      name: `OneSim_${json.materials.length}`, doubleSided: true,
      pbrMetallicRoughness: { baseColorFactor: [round(m.color.r), round(m.color.g), round(m.color.b), round(m.opacity, 3)], metallicFactor: round(m.metal, 3), roughnessFactor: round(m.rough, 3) },
      emissiveFactor: [round(m.emissive.r), round(m.emissive.g), round(m.emissive.b)],
      ...(m.opacity < 0.999 ? { alphaMode: 'BLEND' } : {}),
      extras: { reflect: round(m.reflect, 3) },
    });
    matIndex.set(k, json.materials.length - 1);
    return json.materials.length - 1;
  };
  for (const part of parts) {
    // 같은 재질끼리 합쳐 메시(=언리얼 섹션) 수를 줄인다
    const byMat = new Map();
    for (const it of part.items) { const k = matKey(it.mat); if (!byMat.has(k)) byMat.set(k, { mat: it.mat, geos: [] }); byMat.get(k).geos.push(it.geo); }
    const prims = [];
    for (const { mat, geos } of byMat.values()) {
      const g = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!g) continue;
      const P = g.attributes.position, N = g.attributes.normal;
      const pos = new Float32Array(P.count * 3), nrm = new Float32Array(P.count * 3);
      const box = new THREE.Box3();
      const t = new THREE.Vector3();
      for (let i = 0; i < P.count; i++) {
        t.fromBufferAttribute(P, i); pos.set([t.x, t.y, t.z], i * 3); box.expandByPoint(t);
        t.fromBufferAttribute(N, i); if (!(t.lengthSq() > 1e-12)) t.set(0, 1, 0); t.normalize(); nrm.set([t.x, t.y, t.z], i * 3);
      }
      const idx = new Uint32Array(g.index.array);
      const a = json.accessors.length;
      json.accessors.push(
        { bufferView: push(pos, 34962), componentType: 5126, count: P.count, type: 'VEC3', min: box.min.toArray(), max: box.max.toArray() },
        { bufferView: push(nrm, 34962), componentType: 5126, count: P.count, type: 'VEC3' },
        { bufferView: push(idx, 34963), componentType: 5125, count: idx.length, type: 'SCALAR' },
      );
      prims.push({ attributes: { POSITION: a, NORMAL: a + 1 }, indices: a + 2, material: material(mat), mode: 4 });
    }
    if (!prims.length) continue;
    json.meshes.push({ name: part.name, primitives: prims });
    json.nodes.push({ name: part.name, mesh: json.meshes.length - 1, extras: part.extras });
    json.scenes[0].nodes.push(json.nodes.length - 1);
  }
  json.buffers.push({ byteLength: off });
  const bin = new Uint8Array(off); let o2 = 0;
  for (const c of chunks) { bin.set(c, o2); o2 += c.byteLength; }
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jpad = (4 - (jsonBytes.byteLength % 4)) % 4;
  if (jpad) { const j = new Uint8Array(jsonBytes.byteLength + jpad); j.set(jsonBytes); j.fill(0x20, jsonBytes.byteLength); jsonBytes = j; }
  const total = 12 + 8 + jsonBytes.byteLength + 8 + bin.byteLength;
  const out = new ArrayBuffer(total), dv = new DataView(out), u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.byteLength, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(jsonBytes, 20);
  const b0 = 20 + jsonBytes.byteLength;
  dv.setUint32(b0, bin.byteLength, true); dv.setUint32(b0 + 4, 0x004e4942, true); u8.set(bin, b0 + 8);
  return { glb: out, json };
}

/**
 * 지금 엔진에 올라간 프로젝트를 언리얼용 GLB로. 반환: { blob, summary }
 * summary: 메시·프로젝터·조명 수와 빠진 것(사용자 안내용)
 */
export function exportForUnreal(engine, project) {
  engine.surfaceRoot.updateMatrixWorld(true);
  const parts = [], skipped = [];
  for (const o of project.objects) {
    const g = engine.objs.get(o.id);
    if (!g || o.visible === false) continue;
    if (o.type === 'image') { skipped.push(`${o.name}(평면도 이미지)`); continue; }
    const items = [];
    g.traverse((m) => { if (m.isMesh && !m.isInstancedMesh && visibleChain(m, engine.surfaceRoot)) items.push(...bakedParts(m)); });
    if (!items.length) continue;
    const sp = o.type === 'plane' || o.type === 'box' || o.type === 'model';
    parts.push({ name: o.name || o.type, items, extras: { oneSim: { id: o.id, type: o.type, venue: o.venue || null, screen: sp ? (o.screen || null) : null, gain: o.gain ?? 1 } } });
  }
  const projectors = project.projectors.map((p) => projectorInfo(engine, p)).filter(Boolean);
  const lights = (project.lights || []).map((l) => lightInfo(engine, l)).filter(Boolean);
  const extras = {
    format: UE_FORMAT, version: UE_FORMAT_VERSION, project: project.name, exported: new Date().toISOString(),
    units: 'meters', up: 'Y', handedness: 'right',
    projectors, lights,
  };
  const { glb, json } = writeGlb(parts, { ...extras });
  for (const p of parts) for (const it of p.items) it.geo.dispose();
  return {
    blob: new Blob([glb], { type: 'model/gltf-binary' }),
    summary: { meshes: json.meshes.length, materials: json.materials.length, projectors: projectors.length, lights: lights.length, skipped, bytes: glb.byteLength },
  };
}
