// 셀 값이 전부 inlineStr(<is><t>)인 큰 시트: 값이 맞게 읽히는지와, <v>가 있는 같은 크기 시트보다 크게 느리지 않은지 본다.
// 셀마다 <v>를 시트 조각 끝까지 찾던 때는 행 수의 제곱으로 느려졌다(10만 행 4.8초 → 0.85초).
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openWorkbook } from '../src/spreadsheet/workbook.js';

const ROWS = 40000;

async function book(cell) {
  const rows = [];
  for (let r = 1; r <= ROWS; r++) rows.push(`<row r="${r}">${cell(`A${r}`, `2026-01-01 ${r}`)}${cell(`B${r}`, String(r * 1.5))}</row>`);
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`);
  return new Uint8Array(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
}

async function parse(bytes) {
  const t0 = performance.now();
  const model = await (await openWorkbook(bytes, 'xlsx')).load(0);
  return { model, ms: performance.now() - t0 };
}

const inline = await parse(await book((ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`));
const plain = await parse(await book((ref, text) => `<c r="${ref}" t="str"><v>${text}</v></c>`));

assert.equal(inline.model.rowCount, ROWS);
assert.equal(inline.model.cellValue(0, 0)?.text, '2026-01-01 1');
assert.equal(inline.model.cellValue(ROWS - 1, 1)?.text, String(ROWS * 1.5));
for (const r of [0, 1234, ROWS - 1]) for (const c of [0, 1]) assert.deepEqual(inline.model.cellValue(r, c), plain.model.cellValue(r, c));
// 고치기 전에는 이 크기에서 inlineStr 쪽이 몇 배 이상 느렸다. 기계 차이를 감안해 넉넉히 잡는다.
assert.ok(inline.ms < plain.ms * 2 + 100, `inlineStr 시트가 너무 느림: ${inline.ms.toFixed(0)}ms (<v> 시트 ${plain.ms.toFixed(0)}ms)`);
console.log(`xlsx inlineStr rows: ok (${inline.ms.toFixed(0)}ms vs ${plain.ms.toFixed(0)}ms)`);
