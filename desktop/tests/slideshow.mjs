// 슬라이드 쇼: 창 전체 화면으로 바꾸고, 클릭 애니메이션을 한 단계씩 보이고, 숨긴 슬라이드를 건너뛰고, 끝나면 그 슬라이드로 돌아온다.
import assert from 'node:assert/strict';
import { makePptx } from './helpers/fixtures.mjs';
import { openFromTree, openShell, shownFrame } from './helpers/shell.mjs';

const { page, errors, close } = await openShell({
  root: '/docs',
  files: {
    '/docs/deck.pptx': await makePptx([{ lines: ['first'] }, { lines: ['title', 'click one', 'click two'], animate: [1, 2] }, { lines: ['secret'], hidden: true }, { lines: ['last'] }]),
    '/docs/note.txt': 'text',
  },
});
try {
  await openFromTree(page, 'note.txt');
  await shownFrame(page);
  assert.equal(await page.locator('#slideshow').isHidden(), true);
  await openFromTree(page, 'deck.pptx');
  const deck = await shownFrame(page);
  await page.waitForSelector('#slideshow:not([hidden])');

  /** 지금 화면에 보이는 글(아직 나오지 않은 요소는 뺀다). 바뀌는 동안 겹친 앞 화면이 사라지기를 기다린다. */
  const shown = async () => {
    await deck.waitForFunction(() => document.querySelectorAll('.slideshow-slide').length === 1);
    return deck.evaluate(() => {
      const walker = document.createTreeWalker(document.querySelector('.slideshow-slide'), NodeFilter.SHOW_TEXT);
      const words = [];
      while (walker.nextNode()) if (walker.currentNode.data.trim() && getComputedStyle(walker.currentNode.parentElement).visibility !== 'hidden') words.push(walker.currentNode.data.trim());
      return words.join(' | ');
    });
  };

  await page.keyboard.press('F5');
  await deck.waitForSelector('.slideshow');
  assert.equal(await page.evaluate(() => document.body.dataset.fullscreen), 'true');
  assert.equal(await page.locator('.toolbar').isHidden(), true);
  assert.equal(await shown(), 'first');
  const steps = [];
  for (const key of ['ArrowRight', 'Space', 'Enter', 'PageDown']) {
    await page.keyboard.press(key);
    steps.push(await shown());
  }
  assert.deepEqual(steps, ['title', 'title | click one', 'title | click one | click two', 'last']);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await shown(), 'title | click one | click two');
  console.log('click animations appear step by step and the hidden slide is skipped: ok');

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.body.dataset.fullscreen === 'false');
  assert.equal(await page.locator('.toolbar').isVisible(), true);
  await deck.waitForFunction(() => document.querySelector('.page-indicator').textContent === '2 / 4');
  await page.keyboard.press('Shift+F5');
  await deck.waitForSelector('.slideshow');
  assert.equal(await shown(), 'title');
  // 초점이 셸에 남아 있어도 Esc로 끝난다.
  await page.evaluate(() => {
    document.activeElement?.blur();
    dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', view: window, cancelable: true }));
  });
  await page.waitForFunction(() => document.body.dataset.fullscreen === 'false');
  assert.equal(await deck.locator('.slideshow').count(), 0);
  assert.deepEqual(errors, []);
  console.log('starts from the current slide and returns to it: ok');
} finally {
  await close();
}
