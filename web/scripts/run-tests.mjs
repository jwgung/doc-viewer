// web/tests/*.mjs를 하나씩 따로 돌린다(파일마다 vite 서버·브라우저를 띄우므로 겹치지 않게). 하나라도 실패하면 끝에 실패로 끝낸다.
// 이름을 주면 그 파일만: node scripts/run-tests.mjs sheet-zoom xlsx-date-cells
// --dir=<폴더>면 그 폴더의 시험을 돌린다(셸 시험 desktop/tests: desktop/package.json).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const other = args.find((arg) => arg.startsWith('--dir='))?.slice('--dir='.length);
const dir = other ? resolve(other) : fileURLToPath(new URL('../tests', import.meta.url));
const only = args.filter((arg) => !arg.startsWith('--')).map((name) => name.replace(/\.mjs$/, ''));
const files = readdirSync(dir)
  .filter((name) => name.endsWith('.mjs') && (!only.length || only.includes(name.slice(0, -4))))
  .sort();
const failed = [];
for (const name of files) {
  const start = Date.now();
  console.log(`\n▶ ${name}`);
  const { status } = spawnSync(process.execPath, [resolve(dir, name)], { stdio: 'inherit', cwd: resolve(dir, '..') });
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
