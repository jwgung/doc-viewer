// 100쪽이 넘는 문서도 인쇄 준비가 끝나는지(쪽 수 상한 없음), 진행을 알리고 취소되는지 본다.
// 예전에는 100쪽(doc·docx는 500쪽)을 넘으면 인쇄를 막았다.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

/** 글자 한 줄씩 있는 count쪽짜리 최소 PDF */
function makePdf(count, box = [612, 792]) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (let i = 0; i < count; i++) {
    const text = `BT /F1 24 Tf 72 700 Td (Page ${i + 1}) Tj ET`;
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${box[0]} ${box[1]}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`);
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${count} >>`;
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

const PDF_PAGES = 150;
const csv = ['no,name,value', ...Array.from({ length: 8000 }, (_, i) => `${i},item ${i},${i * 7}`)].join('\n');
const fixtures = {
  '/fixture.pdf': ['application/pdf', makePdf(PDF_PAGES)],
  '/fixture.csv': ['text/csv; charset=utf-8', Buffer.from(csv)],
  // 쪽 크기를 터무니없이 크게 적은 PDF(약 7m 정사각형). 200dpi로 그리면 캔버스가 수십억 픽셀이 된다.
  '/huge-page.pdf': ['application/pdf', makePdf(1, [20000, 20000])],
};
const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'print-fixtures', configureServer(vite) {
    vite.middlewares.use((req, res, next) => {
      const fixture = fixtures[req.url];
      if (!fixture) return next();
      res.setHeader('Content-Type', fixture[0]);
      res.end(fixture[1]);
    });
  } }],
});
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/viewer.html`;
const browser = await chromium.launch({ headless: true });

/** 문서를 열고, 렌더러가 앱에 보내는 알림(report)을 모은다(앱이 없으면 console.log('[viewer]', json)로 나온다). */
async function open(fmt, src) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const events = [];
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('[viewer] ')) events.push(JSON.parse(text.slice(9)));
  });
  await page.goto(url);
  await page.evaluate(([f, s]) => window.viewer.open({ fmt: f, src: s }), [fmt, src]);
  // 다른 테스트와 함께 돌아 부하가 크면 첫 쪽이 30초(기본값)를 넘길 수 있다.
  await page.waitForFunction(() => document.querySelector('.page, .sheet-body'), null, { timeout: 120000 });
  return { page, events };
}

async function until(events, names, timeout = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const found = events.find((event) => names.includes(event.event));
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${names.join('/')} 알림이 오지 않음`);
}

try {
  // PDF 150쪽: 모든 쪽이 인쇄용 층에 그림으로 들어가고, 진행이 마지막 쪽까지 온다.
  {
    const { page, events } = await open('pdf', '/fixture.pdf');
    await page.evaluate(() => window.viewer.preparePrint());
    const end = await until(events, ['printReady', 'printFailed', 'printCancelled']);
    assert.equal(end.event, 'printReady', `인쇄 준비 실패: ${JSON.stringify(end)}`);
    const progress = events.filter((event) => event.event === 'printProgress');
    assert.ok(progress.length >= 2, '진행 알림이 없음');
    assert.deepEqual(progress.at(-1), { event: 'printProgress', fmt: 'pdf', done: PDF_PAGES, total: PDF_PAGES });
    const pages = await page.evaluate(() => [...document.querySelectorAll('.print-root .print-page')].map((el) => !!el.querySelector('img.print-image')));
    assert.equal(pages.length, PDF_PAGES);
    assert.ok(pages.every(Boolean), '그림이 없는 인쇄용 쪽이 있음');
    const pdf = await page.pdf({ preferCSSPageSize: true });
    const printed = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    assert.equal(printed, PDF_PAGES, `인쇄 결과 쪽 수가 다름: ${printed}`);
    await page.evaluate(() => window.viewer.finishPrint());
    assert.equal(await page.evaluate(() => document.querySelectorAll('.print-root').length), 0);
    console.log(`PDF ${PDF_PAGES} pages prepare for printing with progress: ok`);
    await page.close();
  }

  // 취소: 그리는 도중 멈추면 printCancelled를 알리고 인쇄용 층을 걷는다.
  {
    const { page, events } = await open('pdf', '/fixture.pdf');
    // 끝나기를 기다리지 않고 시작만 한다.
    await page.evaluate(() => {
      window.viewer.preparePrint();
    });
    await page.waitForFunction(() => document.querySelectorAll('.print-root .print-page').length >= 3);
    await page.evaluate(() => window.viewer.cancelPrint());
    const end = await until(events, ['printReady', 'printFailed', 'printCancelled']);
    assert.equal(end.event, 'printCancelled');
    assert.equal(await page.evaluate(() => document.querySelectorAll('.print-root').length), 0);
    assert.equal(await page.evaluate(() => document.body.classList.contains('printing')), false);
    console.log('cancelling print preparation removes the print layer: ok');
    await page.close();
  }

  // 준비 중에 다시 부르면: 앞 작업은 조용히 멈추고(취소 알림 없음) 새 작업이 모든 쪽을 그린다.
  {
    const { page, events } = await open('pdf', '/fixture.pdf');
    await page.evaluate(() => {
      window.viewer.preparePrint();
    });
    await page.waitForFunction(() => document.querySelectorAll('.print-root .print-page').length >= 3);
    await page.evaluate(() => window.viewer.preparePrint());
    const ends = events.filter((event) => ['printReady', 'printFailed', 'printCancelled'].includes(event.event));
    assert.deepEqual(ends.map((event) => event.event), ['printReady'], `알림: ${JSON.stringify(ends)}`);
    const roots = await page.evaluate(() => [...document.querySelectorAll('.print-root')].map((root) => root.querySelectorAll('.print-page').length));
    assert.deepEqual(roots, [PDF_PAGES]);
    console.log('a second preparePrint replaces the first without a cancel report: ok');
    await page.close();
  }

  // 큰 쪽: 캔버스 픽셀 상한으로 해상도를 낮춰 그림을 만든다(빈 쪽이 되지 않는다).
  {
    const { page, events } = await open('pdf', '/huge-page.pdf');
    await page.evaluate(() => window.viewer.preparePrint());
    const end = await until(events, ['printReady', 'printFailed', 'printCancelled']);
    assert.equal(end.event, 'printReady');
    const size = await page.evaluate(async () => {
      const img = document.querySelector('.print-root img.print-image');
      await img?.decode();
      return img && { width: img.naturalWidth, height: img.naturalHeight };
    });
    assert.ok(size && size.width * size.height <= 2 ** 24 && size.width > 1000, `큰 쪽 그림 크기: ${JSON.stringify(size)}`);
    console.log(`a huge PDF page prints as a capped ${size.width}x${size.height} image: ok`);
    await page.close();
  }

  // 표(엑셀 인쇄 경로): 8000행이면 100쪽이 넘는다.
  {
    const { page, events } = await open('csv', '/fixture.csv');
    await page.evaluate(() => window.viewer.preparePrint());
    const end = await until(events, ['printReady', 'printFailed', 'printCancelled']);
    assert.equal(end.event, 'printReady', `인쇄 준비 실패: ${JSON.stringify(end)}`);
    const count = await page.evaluate(() => document.querySelectorAll('.print-root .print-page').length);
    assert.ok(count > 100, `표 인쇄 쪽이 100쪽 이하: ${count}`);
    const last = events.filter((event) => event.event === 'printProgress').at(-1);
    assert.equal(last.done, count);
    assert.equal(last.total, count);
    console.log(`spreadsheet with ${count} print pages prepares for printing: ok`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
