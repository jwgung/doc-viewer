// web/tests/*.mjs를 하나씩 따로 돌린다(파일마다 vite 서버·브라우저를 띄우므로 겹치지 않게). 하나라도 실패하면 끝에 실패로 끝낸다.
// 이름을 주면 그 파일만: node scripts/run-tests.mjs sheet-zoom xlsx-date-cells
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../tests/', import.meta.url));
const only = process.argv.slice(2).map((name) => name.replace(/\.mjs$/, ''));
const files = readdirSync(dir)
  .filter((name) => name.endsWith('.mjs') && (!only.length || only.includes(name.slice(0, -4))))
  .sort();
const failed = [];
for (const name of files) {
  const start = Date.now();
  console.log(`\n▶ ${name}`);
  const { status } = spawnSync(process.execPath, [dir + name], { stdio: 'inherit', cwd: fileURLToPath(new URL('..', import.meta.url)) });
  console.log(`${status === 0 ? '✓' : '✗'} ${name} (${((Date.now() - start) / 1000).toFixed(1)}s)`);
  if (status !== 0) failed.push(name);
}
if (!files.length) {
  console.error('no tests matched');
  process.exit(1);
}
if (failed.length) {
  console.error(`\n${failed.length} of ${files.length} failed: ${failed.join(', ')}`);
  process.exit(1);
}
console.log(`\nall ${files.length} passed`);
