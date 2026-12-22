// 나눈 화면 함께 스크롤: 만진 칸을 다른 칸이 따라가고, 켤 때 어긋나 있던 쪽 차이를 지키며, 짧은 문서가 긴 문서를 되돌리지 않는다.
import assert from 'node:assert/strict';
import { makePdf, makeXlsx } from './helpers/fixtures.mjs';
import { openFromTree, openShell, shownFrame } from './helpers/shell.mjs';

const pages = (name, count) => makePdf(Array.from({ length: count }, (_, i) => `${name} ${i + 1}`));
const rows = (name) => Array.from({ length: 400 }, (_, i) => [`${name} ${i}`, i]);
const { page, errors, close } = await openShell({
  root: '/docs',
  files: { '/docs/v1.pdf': pages('old', 8), '/docs/v2.pdf': pages('new', 14), '/docs/x1.xlsx': await makeXlsx(rows('a')), '/docs/x2.xlsx': await makeXlsx(rows('b')) },
});
const LEFT = '.pane >> nth=0';
const position = (frame) => frame.evaluate(() => window.viewer.getSyncPosition());
const pageOf = (frame) => position(frame).then(({ page: index, within }) => index + within);
const settle = () => page.waitForTimeout(400);
/** 그 칸 가운데에서 휠을 굴린다. */
async function wheel(side, dy) {
  const box = await page.locator('.pane .frames').nth(side).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, dy);
  await settle();
}
async function split(first, second) {
  await openFromTree(page, first);
  const a = await shownFrame(page);
  await openFromTree(page, second);
  await shownFrame(page);
  await page.keyboard.press('Control+\\');
  await page.waitForFunction(() => document.querySelectorAll('.pane').length === 2);
  const b = await shownFrame(page);
  return [a, b];
}
try {
  assert.equal(await page.locator('#sync-scroll').isHidden(), true);
  const [left, right] = await split('v1.pdf', 'v2.pdf');
  await page.waitForSelector(LEFT);
  await settle();
  await page.locator('#sync-scroll').click();
  await wheel(0, 1500);
  const at = await pageOf(left);
  assert.ok(at > 1, `왼쪽이 스크롤되지 않음: ${at}`);
  assert.ok(Math.abs((await pageOf(right)) - at) < 0.05);
  await wheel(1, -700);
  assert.ok(Math.abs((await pageOf(left)) - (await pageOf(right))) < 0.05);
  console.log('the other pane follows the one being scrolled: ok');

  // 긴 문서를 끝까지 내리면 짧은 문서는 끝에서 멈추고, 긴 문서를 되돌리지 않는다.
  await wheel(1, 100000);
  const end = await pageOf(right);
  await page.waitForTimeout(700);
  assert.ok(end > 12, `오른쪽이 끝까지 내려가지 않음: ${end}`);
  assert.equal(await pageOf(right), end);
  console.log('a shorter document does not pull the longer one back: ok');

  // 끈 채로 오른쪽만 2쪽 뒤로 맞춰 놓고 켜면 그 차이로 함께 움직인다.
  await page.locator('#sync-scroll').click();
  await left.evaluate(() => window.viewer.setSyncPosition({ page: 1, within: 0 }));
  await right.evaluate(() => window.viewer.setSyncPosition({ page: 3, within: 0 }));
  await settle();
  await page.locator('#sync-scroll').click();
  await settle();
  await wheel(1, 900);
  assert.ok(Math.abs((await pageOf(right)) - (await pageOf(left)) - 2) < 0.05, '쪽 차이를 지키지 않음');
  console.log('keeps the page offset set before turning it on: ok');

  await page.keyboard.press('Control+w');
  await page.waitForFunction(() => document.querySelectorAll('.pane').length === 1);
  const [a, b] = await split('x1.xlsx', 'x2.xlsx');
  await settle();
  await wheel(0, 1200);
  const top = (await position(a)).top;
  assert.ok(top > 500, `표가 스크롤되지 않음: ${top}`);
  assert.equal((await position(b)).top, top);
  assert.deepEqual(errors, []);
  console.log('spreadsheets follow by row: ok');
} finally {
  await close();
}
