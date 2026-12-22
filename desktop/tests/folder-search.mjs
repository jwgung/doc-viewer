// 폴더에서 찾기: 형식이 다른 문서들의 본문에서 찾고, 결과를 누르면 그 문서를 열어 같은 글을 찾아 보인다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDocx, makePdf, makePptx, makeXlsx } from './helpers/fixtures.mjs';
import { openShell, shownFrame } from './helpers/shell.mjs';

const files = {
  '/docs/2024/plan.docx': await makeDocx(['# 개요', '산불 조심 기간의 budget은 300만원이다.', '끝']),
  '/docs/2024/slides.pptx': await makePptx([{ lines: ['첫 장'] }, { lines: ['산불조심 안내'], notes: '노트' }]),
  '/docs/2024/table.xlsx': await makeXlsx([['산불', 'budget'], ['합계', 1200]]),
  '/docs/club.hwpx': readFileSync(new URL('../../web/tests/fixtures/reading-club.hwpx', import.meta.url)),
  '/docs/cp949.txt': Buffer.from([0xbb, 0xea, 0xba, 0xd2, 0x20, 0xc1, 0xb6, 0xbd, 0xc9]), // '산불 조심'(CP949)
  '/docs/guide.pdf': makePdf(Array.from({ length: 12 }, (_, i) => (i === 8 ? 'the budget plan' : `page ${i + 1}`))),
  '/docs/locked.xlsx': Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]), // 깨진 파일
};
let scans = 0;
const { page, app, errors, close } = await openShell({
  root: '/docs',
  files,
  handlers: {
    scan_folder: ({ extensions }, fake) => {
      scans++;
      assert.ok(!extensions.includes('png'), '그림은 찾지 않는다');
      const list = [...fake.files.keys()].map((path) => {
        const { src, name } = fake.register(path, false);
        return { name, path, folder: path.split('/').slice(2, -1).join('/'), src, size: fake.files.get(path).length, modified: 1 };
      });
      return { files: list, truncated: false, onlineOnly: 0 };
    },
    end_scan: () => null,
  },
});

const found = () =>
  page.locator('.find-results > li').evaluateAll((items) =>
    items.map((item) => [item.querySelector('.tree-name').textContent, item.querySelector('.find-count').textContent, item.querySelector('.find-page')?.textContent ?? '']),
  );
const search = async (text) => {
  await page.locator('.find-input').fill(text);
  await page.waitForFunction((query) => document.querySelector('.find-results').dataset.query === query, text);
};

try {
  await page.waitForSelector('.tree-row');
  await page.keyboard.press('Control+Shift+F');
  assert.equal(await page.locator('#tree').isHidden(), true);
  await search('budget');
  assert.deepEqual(await found(), [['plan.docx', '1', ''], ['table.xlsx', '1', ''], ['guide.pdf', '1', '9쪽']]);
  assert.match(await page.locator('.find-status').innerText(), /문서 3개에서 3건/);
  assert.match(await page.locator('.find-status').innerText(), /읽지 못한 문서 1개/);
  assert.match(await page.locator('.find-snippet').first().innerText(), /조심 기간의 budget은 300만원/);
  console.log('finds text in docx, xlsx and pdf: ok');

  // 문서 안 찾기와 같이 띄어쓰기를 가리지 않는다. 옆 칸과 이어진 글('산불' + 'budget')은 찾지 않는다.
  await search('산불조심');
  assert.deepEqual((await found()).map(([name]) => name), ['plan.docx', 'slides.pptx', 'cp949.txt']);
  await search('산불budget');
  assert.equal(await page.locator('.find-status').innerText().then((text) => text.split('\n')[0]), '찾은 문서가 없습니다.');
  await search('함께 읽는 저녁');
  assert.deepEqual((await found()).map(([name]) => name), ['club.hwpx']);
  assert.equal(scans, 1, '판을 열어 둔 동안에는 파일 목록을 다시 만들지 않는다');
  console.log('ignores spacing like the in-document search: ok');

  await search('budget');
  await page.locator('.find-snippet', { hasText: 'budget plan' }).click();
  const pdf = await shownFrame(page);
  await pdf.waitForFunction(() => document.querySelector('.search-count')?.textContent === '1/1');
  await pdf.waitForFunction(() => document.querySelector('.page-indicator').textContent === '9 / 12');
  assert.equal(await pdf.evaluate(() => [...CSS.highlights.get('search-current')][0].toString()), 'budget');
  await page.locator('.find-file', { hasText: 'table.xlsx' }).click();
  const sheet = await shownFrame(page);
  await sheet.waitForFunction(() => document.querySelector('.search-count')?.textContent === '1/1');
  console.log('a result opens the document at the match: ok');

  // 이미 연 문서의 결과를 다시 눌러도 그 탭에서 찾는다.
  await page.locator('.find-snippet', { hasText: 'budget plan' }).click();
  assert.equal(await page.locator('.tab').count(), 2);
  assert.equal(await page.locator('.tab.active .tab-name').textContent(), 'guide.pdf');

  await page.locator('.find-input').press('Escape');
  assert.equal(await page.locator('#tree').isVisible(), true);
  assert.equal(app.calls.filter(([command]) => command === 'end_scan').length, 0);
  assert.deepEqual(errors, []);
  console.log('escape goes back to the folder tree: ok');
} finally {
  await close();
}
