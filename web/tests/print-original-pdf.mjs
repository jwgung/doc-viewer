// PDF를 원본 그대로 인쇄하는지(쪽을 다시 그리지 않음), 암호 PDF는 열 때 받은 암호로 푼 사본을 넘기는지,
// 작성자가 인쇄를 막은 PDF는 인쇄하지 않는지 본다. 내장 PDF 뷰어가 있는 Chromium(새 headless)으로 돌린다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import createQpdf from '@neslinesli93/qpdf-wasm';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const qpdfWasm = readFileSync(require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));

/** qpdf를 한 번 돌려 /out.pdf를 돌려준다(없으면 null). */
async function qpdf(args, input) {
  const module = await createQpdf({ wasmBinary: qpdfWasm, noInitialRun: true, print: () => {}, printErr: () => {} });
  module.FS.writeFile('/in.pdf', input);
  const code = module.callMain(args);
  let out = null;
  try {
    out = module.FS.readFile('/out.pdf');
  } catch {}
  return { code, out };
}

/** 암호 없이 pdf.js로 열어 본다: 열리면 쪽 수, 암호를 요구하면 'password' */
async function openWithoutPassword(bytes) {
  try {
    // pdf.js 6의 문서 객체에는 destroy가 없어 불러오기 작업으로 정리한다.
    const task = getDocument({ data: bytes, isEvalSupported: false });
    const pages = (await task.promise).numPages;
    await task.destroy();
    return pages;
  } catch (error) {
    if (error?.name === 'PasswordException') return 'password';
    throw error;
  }
}

/** 글자 한 줄씩 있는 count쪽짜리 최소 PDF */
function makePdf(count) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (let i = 0; i < count; i++) {
    const text = `BT /F1 24 Tf 72 700 Td (Page ${i + 1}) Tj ET`;
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`);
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

const PAGES = 300;
// RC4·AES-128 암호는 PDFDocEncoding 글자만 쓸 수 있어 영문으로, AES-256은 한글(UTF-8)로 시험한다.
const PASSWORD = 'print-secret';
const PASSWORD_UTF8 = '인쇄 암호';
const plain = makePdf(PAGES);
// 암호 방식마다 하나씩: RC4 40비트·128비트, AES-128, AES-256 → [qpdf 인자, 암호]
const ENCRYPTIONS = {
  rc4_40: [['--allow-weak-crypto', '--encrypt', PASSWORD, 'owner-secret', '40', '--'], PASSWORD],
  rc4_128: [['--allow-weak-crypto', '--encrypt', PASSWORD, 'owner-secret', '128', '--use-aes=n', '--'], PASSWORD],
  aes_128: [['--encrypt', PASSWORD, 'owner-secret', '128', '--use-aes=y', '--'], PASSWORD],
  aes_256: [['--encrypt', PASSWORD_UTF8, 'owner-secret', '256', '--'], PASSWORD_UTF8],
};
const encrypted = {};
for (const [name, [args]] of Object.entries(ENCRYPTIONS)) encrypted[name] = (await qpdf(['/in.pdf', ...args, '/out.pdf'], plain)).out;
const restricted = (await qpdf(['/in.pdf', '--encrypt', '', 'owner-secret', '256', '--print=none', '--', '/out.pdf'], plain)).out;
assert.ok(Object.values(encrypted).every(Boolean) && restricted, '시험 문서를 만들지 못함');
const fixtures = { '/plain.pdf': plain, '/restricted.pdf': Buffer.from(restricted) };
for (const [name, bytes] of Object.entries(encrypted)) fixtures[`/${name}.pdf`] = Buffer.from(bytes);

const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'pdf-fixtures', configureServer(vite) {
    vite.middlewares.use((req, res, next) => {
      const fixture = fixtures[req.url];
      if (!fixture) return next();
      res.setHeader('Content-Type', 'application/pdf');
      res.end(fixture);
    });
  } }],
});
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/viewer.html`;
// 새 headless(channel 'chromium')에는 내장 PDF 뷰어가 있다(navigator.pdfViewerEnabled). 예전 headless shell에는 없다.
const withViewer = await chromium.launch({ channel: 'chromium', headless: true });
const withoutViewer = await chromium.launch({ headless: true });

async function open(browser, src, password) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const events = [];
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('[viewer] ')) events.push(JSON.parse(text.slice(9)));
  });
  // 인쇄 창 대신 부른 횟수만 센다(원본을 띄운 iframe 창에서도). 인쇄 창이 닫힌 것처럼 afterprint를 보낸다.
  // 원본으로 넘긴 blob도 붙잡아 둔다(렌더러 CSP가 blob 주소 fetch를 막는다).
  await page.addInitScript(() => {
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      const made = createObjectURL(blob);
      (top.__blobs ??= {})[made] = blob;
      return made;
    };
    window.print = () => {
      top.__printed = (top.__printed ?? 0) + 1;
      top.__printedFrom = location.href;
      setTimeout(() => dispatchEvent(new Event('afterprint')), 500);
    };
  });
  await page.goto(url);
  const opening = page.evaluate((s) => window.viewer.open({ fmt: 'pdf', src: s }), src);
  if (password !== undefined) {
    await page.waitForSelector('.sheet-backdrop input');
    await page.fill('.sheet-backdrop input', password);
    await page.keyboard.press('Enter');
  }
  // 암호가 틀려 다시 물으면 기다리지 않고 실패한다.
  let opened = false;
  await Promise.race([
    opening.finally(() => (opened = true)),
    (async () => {
      while (!opened) {
        if (events.some((event) => event.event === 'needsPassword' && event.incorrect)) throw new Error(`${src}: 암호가 맞지 않음`);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    })(),
  ]);
  await page.waitForFunction(() => document.querySelector('.page canvas'), null, { timeout: 120000 });
  return { page, events };
}

async function until(events, names, timeout = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const found = events.find((event) => names.includes(event.event));
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${names.join('/')} 알림이 오지 않음`);
}

const ENDS = ['printOriginal', 'printReady', 'printFailed', 'printCancelled', 'printBlocked'];

/** 원본을 띄운 iframe의 PDF 바이트 */
const originalBytes = (page) =>
  page.evaluate(async () => {
    const frame = document.querySelector('iframe.print-original');
    if (!frame) return null;
    return Array.from(new Uint8Array(await top.__blobs[frame.src].arrayBuffer()));
  });

try {
  // 원본 그대로: 쪽을 그리지 않고(인쇄용 층 없음) 원본을 띄운 창을 인쇄한다.
  {
    const { page, events } = await open(withViewer, '/plain.pdf');
    const started = Date.now();
    await page.evaluate(() => window.viewer.preparePrint({ original: true }));
    const end = await until(events, ENDS);
    assert.equal(end.event, 'printOriginal', `알림: ${JSON.stringify(events.filter((e) => ENDS.includes(e.event)))}`);
    await page.waitForFunction(() => top.__printed === 1, null, { timeout: 10000 });
    assert.match(await page.evaluate(() => top.__printedFrom), /^blob:/);
    assert.equal(await page.evaluate(() => document.querySelectorAll('.print-root').length), 0, '쪽을 다시 그렸음');
    assert.ok(!events.some((event) => event.event === 'printProgress'), '쪽 진행 알림이 왔음');
    const bytes = Buffer.from(await originalBytes(page));
    assert.ok(bytes.equals(plain), '원본과 다른 바이트를 인쇄함');
    // 인쇄 창이 닫히면(afterprint) 원본을 띄운 iframe을 걷는다.
    await page.waitForFunction(() => !document.querySelector('iframe.print-original'), null, { timeout: 10000 });
    console.log(`PDF ${PAGES} pages print from the original in ${Date.now() - started} ms without redrawing: ok`);
    await page.close();
  }

  // 암호 PDF: 열 때 받은 암호로 푼 사본(암호 없음, 같은 쪽 수)을 넘기고 암호를 다시 묻지 않는다.
  for (const [name, [, password]] of Object.entries(ENCRYPTIONS)) {
    const { page, events } = await open(withViewer, `/${name}.pdf`, password);
    const asked = events.filter((event) => event.event === 'needsPassword').length;
    await page.evaluate(() => window.viewer.preparePrint({ original: true }));
    const end = await until(events, ENDS);
    assert.equal(end.event, 'printOriginal', `알림: ${JSON.stringify(events.filter((e) => ENDS.includes(e.event)))}`);
    const bytes = Uint8Array.from(await originalBytes(page));
    assert.equal(await openWithoutPassword(Uint8Array.from(encrypted[name])), 'password', '시험 문서에 암호가 없음');
    assert.equal(await openWithoutPassword(bytes), PAGES, '넘긴 사본이 암호 없이 열리지 않음');
    assert.equal(events.filter((event) => event.event === 'needsPassword').length, asked, '인쇄할 때 암호를 다시 물음');
    assert.equal(await page.evaluate(() => document.querySelectorAll('.sheet-backdrop').length), 0);
    console.log(`an encrypted PDF (${name}) prints a decrypted copy without asking for the password again: ok`);
    await page.close();
  }

  // 인쇄 금지 PDF: 인쇄하지 않고 printBlocked를 알린다(원본·다시 그리기 모두).
  for (const original of [true, false]) {
    const { page, events } = await open(withViewer, '/restricted.pdf');
    await page.evaluate((o) => window.viewer.preparePrint({ original: o }), original);
    const end = await until(events, ENDS);
    assert.equal(end.event, 'printBlocked');
    assert.equal(await page.evaluate(() => document.querySelectorAll('.print-root, iframe.print-original').length), 0);
    assert.equal(await page.evaluate(() => top.__printed ?? 0), 0);
    console.log(`a PDF whose author forbids printing is not printed (original: ${original}): ok`);
    await page.close();
  }

  // 내장 PDF 뷰어가 없으면 지금 방식(쪽을 그려 인쇄)으로 넘어간다.
  {
    const { page, events } = await open(withoutViewer, '/aes_256.pdf', PASSWORD_UTF8);
    assert.equal(await page.evaluate(() => navigator.pdfViewerEnabled), false);
    await page.evaluate(() => window.viewer.preparePrint({ original: true }));
    const end = await until(events, ENDS, 120000);
    assert.equal(end.event, 'printReady');
    assert.equal(await page.evaluate(() => document.querySelectorAll('.print-root .print-page').length), PAGES);
    assert.equal(await page.evaluate(() => document.querySelectorAll('iframe.print-original').length), 0);
    console.log('without a built-in PDF viewer the pages are drawn for printing as before: ok');
    await page.close();
  }
} finally {
  await withViewer.close();
  await withoutViewer.close();
  await server.close();
}
