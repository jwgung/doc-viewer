// 목차 칸: 문서 왼쪽에 붙고, 보던 자리를 지키며, 지금 쪽의 항목을 표시한다. 열어 두면 다음 문서에서도 열리고 좁은 칸·인쇄에서는 빠진다.
import assert from 'node:assert/strict';
import { makePdf } from './helpers/fixtures.mjs';
import { openFromTree, openShell, shownFrame } from './helpers/shell.mjs';

const { page, errors, close } = await openShell({
  root: '/docs',
  files: {
    '/docs/book.pdf': makePdf(Array.from({ length: 20 }, (_, i) => `page ${i + 1}`), { bookmarks: [['Intro', 1], ['Middle', 8], ['End', 15]] }),
    '/docs/note.md': `# One\n\n${'text\n\n'.repeat(80)}# Two\n\n${'text\n\n'.repeat(80)}`,
  },
});
const current = (frame, title) => frame.waitForFunction((text) => document.querySelector('.outline-panel .current span')?.textContent === text, title);
try {
  await openFromTree(page, 'book.pdf');
  const book = await shownFrame(page);
  await page.waitForSelector('#outline:not([hidden])');
  await book.evaluate(() => window.viewer.setSyncPosition({ page: 9, within: 0.5 }));
  await page.locator('#outline').click();
  await current(book, 'Middle');
  assert.equal(await page.locator('#outline').getAttribute('aria-pressed'), 'true');
  const place = await book.evaluate(() => ({ ...window.viewer.getSyncPosition(), left: document.querySelector('#doc').getBoundingClientRect().left }));
  assert.equal(place.page, 9);
  assert.ok(Math.abs(place.within - 0.5) < 0.05, `보던 자리가 밀렸다: ${place.within}`);
  assert.equal(place.left, 260);
  console.log('the panel docks without losing the place: ok');

  await book.locator('.outline-panel li button', { hasText: 'End' }).click();
  await current(book, 'End');
  assert.equal(await book.evaluate(() => window.viewer.getSyncPosition().page), 14);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await book.locator('.outline-panel').isHidden(), true);
  await page.emulateMedia({ media: null });
  console.log('items jump to their page: ok');

  await openFromTree(page, 'note.md');
  const note = await shownFrame(page);
  await note.waitForSelector('.outline-panel');
  assert.deepEqual(await note.locator('.outline-panel li button').allTextContents(), ['One', 'Two']);
  console.log('the panel opens again for the next document: ok');

  await page.keyboard.press('Control+\\');
  await page.waitForFunction(() => document.querySelectorAll('.pane').length === 2);
  const narrow = await shownFrame(page);
  await narrow.waitForSelector('h1');
  await page.waitForTimeout(500);
  assert.equal(await narrow.locator('.outline-panel').count(), 0);
  await page.locator('#outline').click();
  await narrow.waitForSelector('.outline-panel');
  await narrow.locator('.outline-panel-close').click();
  await narrow.waitForSelector('.outline-panel', { state: 'detached' });
  assert.equal(await page.locator('#outline').getAttribute('aria-pressed'), 'false');
  console.log('narrow panes open it only on request: ok');
  assert.deepEqual(errors, []);
} finally {
  await close();
}
