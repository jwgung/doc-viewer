// 폴더에서 찾기(folder-search.js)의 글자 뽑기. 큰 문서를 푸는 동안 화면이 멈추지 않게 워커에서 한다.
// 메시지
//   extract { index(요청 번호), fmt, bytes } → extracted { index, text } | { index, locked: true }(암호)
//     | { index, hwp: 원본 바이트 }(배포용 HWP: HWP 렌더러로 읽어야 한다) | { index }(읽지 못함)
// 본문은 렌더러가 실패했을 때 쓰는 추출기(fallback.js)로 뽑고, 스프레드시트는 화면에 보이는 표시 문자열로 만든다.
import { isCompound, isZip, readCompound, zipExpandedSize } from '../containers.js';
import { extractFallback } from '../fallback.js';
import { BLOCK_ROWS } from '../spreadsheet/sheet-store.js';
import { openWorkbook } from '../spreadsheet/workbook.js';
import { decodeText } from '../text.js';

/** 압축을 풀면 이보다 커지는 ZIP 문서는 읽지 않는다(main.js의 MAX_EXPANDED_BYTES와 같은 까닭). */
const MAX_EXPANDED_BYTES = 1024 ** 3;
const MAX_TEXT = 5_000_000;
/** 글자 그대로 보여 주는 형식 */
const PLAIN = new Set(['txt', 'md', 'json', 'xml', 'toml', 'yaml', 'log']);
const SHEETS = new Set(['xls', 'xlsx', 'csv']);
/** 칸 구분. 찾을 때 공백은 건너뛰므로(search.js skipsChar) 옆 칸의 글자와 이어져 찾히지 않게 공백이 아닌 글자를 둔다. */
const CELL_BREAK = '\ufffc';

async function extract(fmt, bytes) {
  const zip = isZip(bytes);
  if (zip && zipExpandedSize(bytes) > MAX_EXPANDED_BYTES) return {};
  if (PLAIN.has(fmt) && !zip && !isCompound(bytes)) return { text: decodeText(bytes) };
  if (isCompound(bytes) && readCompound(bytes).has('EncryptedPackage')) return { locked: true };
  if (SHEETS.has(fmt)) {
    try {
      return { text: await sheetText(bytes, fmt) };
    } catch {
      // 확장자만 스프레드시트인 파일(HTML 표 등)이나 암호 문서는 아래에서 다시 본다.
    }
  }
  const found = await extractFallback(bytes);
  if (found?.encrypted) return { locked: true };
  if (found?.html !== undefined) return { text: found.html.replace(/<(style|script)\b[\s\S]*?<\/\1>|<[^>]*>/gi, ' ') };
  // 슬라이드 번호·시트 이름(heading)은 본문이 아니므로 뺀다.
  if (found) return { text: found.blocks.map((block) => block.cells?.join(CELL_BREAK) ?? block.text ?? '').join('\n') };
  if (isCompound(bytes) && readCompound(bytes).has('FileHeader')) return { hwp: bytes.buffer };
  return {};
}

async function sheetText(bytes, fmt) {
  const book = await openWorkbook(bytes, fmt);
  let text = '';
  for (const [index, sheet] of book.sheets.entries()) {
    if (sheet.hidden) continue; // 문서 안 검색과 같이 숨긴 시트는 뺀다
    const model = await book.load(index, { drawing: false });
    if (model.kind !== 'sheet') continue;
    for (let b = 0; b * BLOCK_ROWS < model.rowCount && text.length < MAX_TEXT; b++) {
      const texts = model.block(b).texts.filter(Boolean);
      if (texts.length) text += texts.join(CELL_BREAK) + CELL_BREAK;
    }
  }
  return text;
}

self.onmessage = async ({ data }) => {
  const reply = await extract(data.fmt, new Uint8Array(data.bytes)).catch(() => ({}));
  self.postMessage({ type: 'extracted', index: data.index, ...reply }, reply.hwp ? [reply.hwp] : []);
};
