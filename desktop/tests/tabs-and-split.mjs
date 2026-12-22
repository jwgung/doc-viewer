// 셸의 기본 동작: 사이드바에서 문서를 열면 탭이 생기고, 나누기·찾기·닫기·다시 열기 단축키가 동작한다.
import assert from 'node:assert/strict';
import { makePdf } from './helpers/fixtures.mjs';
import { openFromTree, openShell, shownFrame } from './helpers/shell.mjs';

const { page, errors, close } = await openShell({
  root: '/docs',
  files: { '/docs/a.pdf': makePdf(['alpha one', 'alpha two']), '/docs/sub/note.md': '# Note\n\nhello world\n', '/docs/plain.txt': 'plain text' },
});
try {
  assert.deepEqual(await page.locator('#tree .tree-name').allTextContents(), ['sub', 'a.pdf', 'plain.txt']);
  await openFromTree(page, 'a.pdf');
  const pdf = await shownFrame(page);
  await pdf.waitForSelector('.page canvas');
  assert.equal(await pdf.locator('.page-indicator').textContent(), '1 / 2');
  await openFromTree(page, 'plain.txt');
  await (await shownFrame(page)).waitForSelector('.plaintext');
  assert.deepEqual(await page.locator('.tab-name').allTextContents(), ['a.pdf', 'plain.txt']);
  console.log('files open as tabs: ok');

  await page.keyboard.press('Control+\\');
  await page.waitForFunction(() => document.querySelectorAll('.pane').length === 2);
  assert.equal(await page.locator('.pane.focused .tab-name').textContent(), 'plain.txt');
  console.log('split right moves the tab into a new pane: ok');

  await shownFrame(page);
  await page.keyboard.press('Control+f');
  const text = await shownFrame(page);
  await text.fill('.search-bar input', 'plain');
  await text.waitForFunction(() => document.querySelector('.search-count').textContent === '1/1');
  console.log('find in the focused document: ok');

  await page.keyboard.press('Control+w');
  await page.waitForFunction(() => document.querySelectorAll('.pane').length === 1);
  await page.keyboard.press('Control+Shift+T');
  await page.waitForFunction(() => document.querySelectorAll('.pane').length === 2);
  assert.equal(await page.locator('.pane.focused .tab-name').textContent(), 'plain.txt');
  console.log('close and reopen a tab in its own pane: ok');
  assert.deepEqual(errors, []);
} finally {
  await close();
}
