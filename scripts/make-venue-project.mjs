// 극장 프로젝트 파일(projects/*.onesim)을 만든다: node scripts/make-venue-project.mjs
// 극장 모형(무대·막·배튼·객석·좌석·악기)은 앱에 들어 있고, 파일에는 그 모형을 가리키는 오브젝트와 막·프로젝터·시점만 담긴다.
import { writeFileSync, mkdirSync } from 'node:fs';
import { venueProject, seoul101Project, seoul202Project, yeonheeProject, bogwangProject, arkoSmallProject, daehakroSmallProject, arkoMainProject, daehakroMainProject, exportBundle, sanitizeProject } from '../src/store.js';

async function write(p, id, day, file, objCount) {
  p.id = id; p.created = p.updated = day;
  const check = sanitizeProject(JSON.parse(JSON.stringify(p)), { keepId: true });
  if (check.objects.length !== p.objects.length || check.projectors.length !== p.projectors.length) throw new Error('검증에서 빠진 항목이 있습니다');
  const { blob } = await exportBundle(p);
  mkdirSync(new URL('../projects/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../projects/${file}`, import.meta.url), Buffer.from(await blob.arrayBuffer()));
  console.log(`projects/${file}`, blob.size, 'bytes');
}
await write(venueProject('arabian-2026'), 'arabian2026', Date.UTC(2026, 11, 7), 'arabian-night-2026.onesim');
await write(seoul101Project(), 'seoul101', Date.UTC(2026, 11, 19), 'seoul-theater-101.onesim');
await write(seoul202Project(), 'seoul202', Date.UTC(2026, 11, 26), 'seoul-theater-202.onesim');
await write(yeonheeProject(), 'yeonhee', Date.UTC(2026, 11, 26), 'yeonhee-art-theater.onesim');
await write(bogwangProject(), 'bogwang', Date.UTC(2026, 11, 26), 'bogwang-theater.onesim');
await write(arkoSmallProject(), 'arko-small', Date.UTC(2026, 11, 26), 'arko-small.onesim');
await write(daehakroSmallProject(), 'daehakro-small', Date.UTC(2026, 11, 26), 'daehakro-small.onesim');
await write(arkoMainProject(), 'arko-main', Date.UTC(2026, 11, 26), 'arko-main.onesim');
await write(daehakroMainProject(), 'daehakro-main', Date.UTC(2026, 11, 26), 'daehakro-main.onesim');
