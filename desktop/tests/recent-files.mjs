// 최근 문서·즐겨찾기·파일 열기: 폴더 없이 파일을 열면 목록에 남고, 별을 붙이면 맨 앞에 온다. 목록에서 다시 열고 뺄 수 있다.
import assert from 'node:assert/strict';
import { openShell, shownFrame } from './helpers/shell.mjs';

const { page, app, errors, close } = await openShell({ files: { '/a/one.txt': 'one', '/b/two.txt': 'two', '/b/three.txt': 'three' } });
const names = () => page.locator('#recent .tree-name').allTextContents();
const until = (expected) => page.waitForFunction((list) => [...document.querySelectorAll('#recent .tree-name')].map((e) => e.textContent).join() === list, expected.join());
const row = (name) => page.locator('#recent li', { hasText: name });
try {
  await page.locator('#tab-recent').click();
  app.picked = ['/a/one.txt', '/b/two.txt', '/b/three.txt'];
  await page.keyboard.press('Control+Shift+O');
  await until(['three.txt', 'two.txt', 'one.txt']);
  await (await shownFrame(page)).waitForSelector('.plaintext');
  assert.deepEqual(await page.locator('.tab-name').allTextContents(), ['one.txt', 'two.txt', 'three.txt']);
  console.log('open files without a folder: ok');

  assert.equal(await page.locator('#favorite-list + .recent-hint').isVisible(), true);
  await row('one.txt').hover();
  await row('one.txt').locator('.recent-star').click();
  await until(['one.txt', 'three.txt', 'two.txt']);
  assert.equal(await row('one.txt').locator('.recent-star').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await page.locator('#favorite-list .tree-name').allTextContents(), ['one.txt']);
  assert.deepEqual(await page.locator('#recent-list .tree-name').allTextContents(), ['three.txt', 'two.txt'], '별을 붙인 문서는 최근 문서에 다시 보이지 않는다');
  assert.equal(await page.locator('#favorite-list + .recent-hint').isHidden(), true);
  await page.locator('.tab', { hasText: 'two.txt' }).click({ button: 'right' });
  await page.locator('.menu button', { hasText: '즐겨찾기에 추가' }).click();
  await until(['two.txt', 'one.txt', 'three.txt']);
  console.log('favorites come first: ok');

  // 열린 뒤에도 마우스가 목록 위에 있는 동안은 줄 순서를 바꾸지 않는다(두 번 누르기).
  await page.locator('.tab', { hasText: 'one.txt' }).click({ button: 'middle' });
  await row('one.txt').locator('.tree-row').dblclick();
  await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent === 'one.txt');
  await page.waitForFunction(() => document.querySelectorAll('.tab').length === 3);
  assert.deepEqual(await names(), ['two.txt', 'one.txt', 'three.txt']);
  await page.mouse.move(800, 400);
  await until(['one.txt', 'two.txt', 'three.txt']);
  console.log('the list keeps still under the pointer: ok');

  app.files.delete('/b/three.txt');
  await row('two.txt').click({ button: 'right' });
  await page.locator('.menu button', { hasText: '목록에서 지우기' }).click();
  await until(['one.txt', 'three.txt']);
  assert.match(await row('three.txt').getAttribute('class'), /missing/);
  await row('three.txt').locator('.tree-row').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('파일을 찾을 수 없습니다'));
  console.log('missing files say so: ok');
  assert.deepEqual(errors, []);
} finally {
  await close();
}
