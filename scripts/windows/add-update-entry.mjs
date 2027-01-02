// 맥 빌드가 만든 latest.json에 윈도우 항목만 더한다. 맥 항목, 버전, 설명은 바꾸지 않는다.
// node add-update-entry.mjs <latest.json> <setup.exe.sig>   (환경 변수 VERSION, GITHUB_REPOSITORY)
import { readFileSync, writeFileSync } from 'node:fs';

const [file, sig] = process.argv.slice(2);
const { VERSION, GITHUB_REPOSITORY } = process.env;
const j = JSON.parse(readFileSync(file, 'utf8'));
if (j.version !== VERSION) throw new Error(`latest.json은 ${j.version}, 빌드는 ${VERSION}: 버전이 달라 그만둡니다`);
if (!j.platforms?.['darwin-aarch64']?.signature) throw new Error('latest.json에 맥 항목이 없습니다');
j.platforms['windows-x86_64'] = {
  signature: readFileSync(sig, 'utf8').trim(),
  url: `https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/One-Simulation-windows-x64-setup.exe`,
};
writeFileSync(file, JSON.stringify(j, null, 2));
