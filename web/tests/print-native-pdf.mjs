// 앱이 PDF를 직접 만드는 인쇄(안드로이드 AndroidPdf): hwpx 쪽 SVG가 모두 차례로 앱에 넘어가고, 진행·취소·실패를 알리는지 본다.
// 앱이 없으면(데스크톱) 지금처럼 WebView 인쇄(printReady)로 간다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { chromium } from 'playwright';
import { createServer } from 'vite';

/** 앱 스토어 표본 hwpx의 본문 문단을 count번 되풀이해 쪽마다 쪽 나눔을 넣은 긴 문서 */
async function longHwpx(count) {
  const zip = await JSZip.loadAsync(readFileSync(new URL('./fixtures/reading-club.hwpx', import.meta.url)));
  const xml = await zip.file('Contents/section0.xml').async('string');
  // 최상위 문단 경계(표 안 문단은 건너뛴다). 첫 문단에는 구역 정의가 있어 그대로 둔다.
  const tops = [];
  let depth = 0;
  for (const match of xml.matchAll(/<hp:p[ >]|<\/hp:p>/g)) {
    if (match[0].startsWith('</')) {
      depth--;
      if (depth === 0) tops.at(-1).end = match.index + match[0].length;
    } else {
      if (depth === 0) tops.push({ start: match.index });
      depth++;
    }
  }
  const body = xml.slice(tops[1].start, tops.at(-1).end).replace('pageBreak="0"', 'pageBreak="1"');
  zip.file('Contents/section0.xml', xml.slice(0, tops[1].start) + body.repeat(count) + xml.slice(tops.at(-1).end));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const REPEATS = 60;
/** 표본 첫 쪽 + 되풀이한 쪽 */
const PAGES = REPEATS + 1;
const fixtures = { '/long.hwpx': ['application/octet-stream', await longHwpx(REPEATS)] };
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

/**
 * 문서를 열고 렌더러가 앱에 보내는 알림(report)을 모은다. sink가 있으면 가짜 AndroidPdf를 둔다:
 * 받은 쪽은 window.pdfCalls에 쌓고, end()는 sink.end 값을 돌려준다. page()는 sink.pageMs만큼 붙잡는다(앱이 그리는 동안처럼).
 * sink.cancelAt쪽을 받으면 앱의 취소 버튼처럼 다음 태스크로 cancelPrint()를 부른다.
 */
async function open(sink) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const events = [];
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('[viewer] ')) events.push(JSON.parse(text.slice(9)));
  });
  if (sink) {
    await page.addInitScript(({ endResult, pageMs, cancelAt }) => {
      window.pdfCalls = [];
      window.AndroidPdf = {
        begin: () => window.pdfCalls.push({ call: 'begin' }),
        page: (svg) => {
          const until = performance.now() + pageMs;
          while (performance.now() < until);
          window.pdfCalls.push({ call: 'page', length: svg.length, families: [...new Set(svg.match(/font-family="[^"]*"/g) ?? [])] });
          if (window.pdfCalls.length - 1 === cancelAt) setTimeout(() => window.viewer.cancelPrint(), 0);
        },
        end: () => (window.pdfCalls.push({ call: 'end' }), endResult),
        abort: () => window.pdfCalls.push({ call: 'abort' }),
      };
    }, { endResult: sink.end, pageMs: sink.pageMs ?? 0, cancelAt: sink.cancelAt ?? -1 });
  }
  await page.goto(url);
  await page.evaluate(() => window.viewer.open({ fmt: 'hwpx', src: '/long.hwpx' }));
  await page.waitForFunction(() => document.querySelector('.hwp-page svg'), null, { timeout: 120000 });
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
  // 모든 쪽이 차례로 앱에 넘어가고, 글자의 글꼴은 일반 이름만 남는다.
  {
    const { page, events } = await open({ end: true });
    await page.evaluate(() => window.viewer.preparePrint());
    const end = await until(events, ['pdfReady', 'printReady', 'printFailed', 'printCancelled']);
    assert.equal(end.event, 'pdfReady', `PDF 준비 실패: ${JSON.stringify(end)}`);
    assert.equal(end.pages, PAGES);
    const calls = await page.evaluate(() => window.pdfCalls);
    assert.equal(calls[0].call, 'begin');
    assert.equal(calls.at(-1).call, 'end');
    const pages = calls.filter((c) => c.call === 'page');
    assert.equal(pages.length, PAGES);
    const families = new Set(pages.flatMap((c) => c.families));
    for (const family of families) assert.match(family, /^font-family="(serif|sans-serif|monospace)"$/, `줄이지 않은 글꼴: ${family}`);
    const progress = events.filter((e) => e.event === 'printProgress');
    assert.deepEqual(progress.at(-1), { event: 'printProgress', fmt: 'hwpx', done: PAGES, total: PAGES });
    assert.equal(await page.evaluate(() => document.querySelector('.print-root, .print-page')), null, '인쇄용 층을 만들지 않는다');
    console.log(`ok   앱으로 ${PAGES}쪽, 글꼴 ${[...families].join(' ')}, 쪽 SVG 평균 ${Math.round(pages.reduce((s, c) => s + c.length, 0) / PAGES / 1024)}KB`);
    await page.close();
  }

  // 취소하면 앱에 abort를 알리고 printCancelled로 끝난다. 다음 쪽 SVG가 이미 만들어져 있어도 취소 요청(다음 태스크)이 곧 처리된다.
  {
    const { page, events } = await open({ end: true, cancelAt: 3, pageMs: 30 });
    await page.evaluate(() => window.viewer.preparePrint());
    const end = await until(events, ['pdfReady', 'printCancelled', 'printFailed']);
    assert.equal(end.event, 'printCancelled');
    const calls = await page.evaluate(() => window.pdfCalls.map((c) => c.call));
    assert.equal(calls.at(-1), 'abort');
    assert.ok(!calls.includes('end'));
    assert.ok(calls.filter((c) => c === 'page').length < PAGES / 2, '취소가 늦게 처리됨');
    console.log(`ok   취소: ${calls.filter((c) => c === 'page').length}쪽에서 멈추고 abort`);
    await page.close();
  }

  // 앱이 PDF를 만들지 못하면 printFailed.
  {
    const { page, events } = await open({ end: false });
    await page.evaluate(() => window.viewer.preparePrint());
    const end = await until(events, ['pdfReady', 'printCancelled', 'printFailed']);
    assert.equal(end.event, 'printFailed');
    assert.equal(await page.evaluate(() => window.pdfCalls.at(-1).call), 'abort');
    console.log('ok   앱 실패 → printFailed');
    await page.close();
  }

  // 앱이 없으면(데스크톱) 지금처럼 인쇄용 층에 그려 printReady.
  {
    const { page, events } = await open(null);
    await page.evaluate(() => window.viewer.preparePrint());
    const end = await until(events, ['printReady', 'pdfReady', 'printFailed']);
    assert.equal(end.event, 'printReady');
    assert.equal(await page.evaluate(() => document.querySelectorAll('.print-page').length), PAGES);
    console.log('ok   AndroidPdf 없음 → printReady');
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
