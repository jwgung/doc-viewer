// 화면 배치: 탐색기 탭과 폴더 바꾸기, 상단바 '열기', 빈 화면의 단추와 최근 문서, 가장 좁은 창의 상단바.
import assert from 'node:assert/strict';
import { makePdf, makePptx } from './helpers/fixtures.mjs';
import { openFromTree, openShell, shownFrame } from './helpers/shell.mjs';

const files = {
  '/docs/deck.pptx': await makePptx([{ lines: ['first'], notes: 'note' }, { lines: ['second'] }]),
  '/docs/report.pdf': makePdf(['one', 'two']),
  '/other/memo.txt': 'memo',
};
const top = async (locator) => (await locator.boundingBox()).y;

// 폴더를 고르기 전
{
  const { page, app, errors, close } = await openShell({ files });
  try {
    assert.ok((await top(page.locator('#pick-folder-empty'))) < 200, '폴더 안내가 탐색기 위쪽에 있다');
    assert.equal(await page.locator('#start-recent section:visible').count(), 0);
    await page.locator('#tab-recent').click();
    assert.equal(await page.locator('.recent-hint:visible').count(), 2, '빈 목록마다 안내를 보인다');
    app.picked = ['/other/memo.txt'];
    await page.locator('#start-files').click();
    await (await shownFrame(page)).waitForSelector('.plaintext');
    assert.equal(await page.locator('#empty').isHidden(), true);
    await page.keyboard.press('Control+w');
    app.root = '/docs';
    await page.locator('#start-folder').click();
    await page.waitForSelector('#tree .tree-row');
    assert.equal(await page.locator('#folder-panel').isVisible(), true);
    assert.equal(await page.locator('#folder-name').textContent(), 'docs');
    assert.deepEqual(errors, []);
    console.log('the start page opens files and folders: ok');
  } finally {
    await close();
  }
}

const { page, app, errors, close } = await openShell({ root: '/docs', files });
try {
  app.picked = ['/other/memo.txt'];
  await page.locator('#open-menu').click();
  assert.deepEqual(await page.locator('.menu .menu-label').allTextContents(), ['파일 열기', '폴더 열기']);
  await page.locator('.menu button', { hasText: '파일 열기' }).click();
  await (await shownFrame(page)).waitForSelector('.plaintext');
  await page.keyboard.press('Control+w');
  console.log('the toolbar opens files: ok');

  // 탐색기는 폴더와 즐겨찾기·최근을 하나씩 보인다. 최근 문서는 탐색기에서 보고 있지 않을 때만 빈 화면에도 있다.
  const selected = () => page.locator('.explorer-tabs [aria-selected="true"]').getAttribute('id');
  assert.equal(await selected(), 'tab-folder');
  assert.equal(await page.locator('#recent').isHidden(), true);
  await page.locator('#start-recent-list .tree-row', { hasText: 'memo.txt' }).click();
  await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent === 'memo.txt');
  await page.keyboard.press('Control+w');
  await page.locator('#tab-folder').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await selected(), 'tab-recent');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tab-recent');
  assert.equal(await page.locator('#folder-panel').isHidden(), true);
  assert.equal(await page.locator('#recent-list li').count(), 1);
  assert.ok((await top(page.locator('#favorite-title'))) < (await top(page.locator('#recent-title'))), '즐겨찾기가 위, 최근 문서가 아래');
  assert.equal(await page.locator('#start-recent').isHidden(), true);
  await page.locator('#toggle-explorer').click();
  assert.equal(await page.locator('#start-recent').isVisible(), true);
  await page.locator('#toggle-explorer').click();
  await page.reload();
  await page.waitForSelector('#recent-list li');
  assert.equal(await selected(), 'tab-recent', '마지막으로 고른 탭을 기억한다');
  await page.keyboard.press('Control+Shift+F');
  assert.equal(await selected(), 'tab-folder');
  assert.equal(await page.locator('.find-input').isVisible(), true);
  await page.locator('.find-input').press('Escape');
  console.log('the sidebar tabs switch and are remembered: ok');

  app.root = '/other';
  await page.locator('#folder-name').click();
  await page.waitForFunction(() => document.querySelector('#folder-name').textContent === 'other');
  assert.deepEqual(await page.locator('#tree .tree-name').allTextContents(), ['memo.txt']);
  app.root = '/docs';
  await page.locator('#folder-name').click();
  await page.waitForFunction(() => document.querySelector('#folder-name').textContent === 'docs');
  console.log('the folder name picks another folder: ok');

  // 가장 좁은 창(main.rs min_inner_size)에서 나눈 발표 자료의 단추가 모두 들어간다.
  await openFromTree(page, 'report.pdf');
  await shownFrame(page);
  await openFromTree(page, 'deck.pptx');
  await shownFrame(page);
  await page.keyboard.press('Control+\\');
  await shownFrame(page);
  await page.waitForSelector('#notes:not([hidden])');
  await page.setViewportSize({ width: 480, height: 360 });
  const bar = await page.locator('.toolbar').evaluate((el) => ({
    over: el.scrollWidth - el.clientWidth,
    buttons: [...el.querySelectorAll('button')].filter((button) => button.offsetWidth).map((button) => button.getBoundingClientRect()).map(({ left, right, top, bottom }) => ({ left, right, top, bottom })),
  }));
  assert.ok(bar.over <= 0);
  bar.buttons.forEach(({ left, right, top, bottom }, i) => {
    assert.ok(left >= (bar.buttons[i - 1]?.right ?? 0) && right <= 480 && top >= 0 && bottom <= 44, `단추 ${i}이(가) 겹치거나 넘친다`);
  });
  console.log('the toolbar fits the smallest window: ok');
  assert.deepEqual(errors, []);
} finally {
  await close();
}
