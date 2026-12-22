// 날짜 칸(t="d", 시간대 없는 ISO 8601)은 벽시계 시각이다. 컴퓨터의 시간대와 상관없이 같은 일련번호가 나와야 한다.
// Date.parse가 날짜·시간을 지역 시각으로 읽던 때는 서울에서 10:00이 01:00(9시간 앞)으로 보였다.
process.env.TZ = 'Asia/Seoul';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { openWorkbook } from '../src/spreadsheet/workbook.js';

const cells = [
  ['2024-01-01T10:00:00', 45292 + 10 / 24],
  ['2024-01-01T10:00:00.500', 45292 + (10 * 3600 + 0.5) / 86400],
  ['2024-01-01', 45292],
  ['2024-01-01T10:00:00Z', 45292 + 10 / 24],
  ['2024-01-01T19:00:00+09:00', 45292 + 10 / 24],
];

const zip = new JSZip();
zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
zip.file('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>');
zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
const rows = cells.map(([value], r) => `<row r="${r + 1}"><c r="A${r + 1}" t="d"><v>${value}</v></c></row>`).join('');
zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`);

const model = await (await openWorkbook(new Uint8Array(await zip.generateAsync({ type: 'uint8array' })), 'xlsx')).load(0);
cells.forEach(([value, serial], r) => assert.ok(Math.abs(model.cellValue(r, 0).num - serial) < 1e-9, `${value}: ${model.cellValue(r, 0).num} ≠ ${serial}`));
console.log('xlsx date cells: ok');
