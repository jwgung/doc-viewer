// 스프레드시트 워커: 문서를 읽어 압축 저장소로 들고 있다가, 화면이 요청하는 행 묶음만 표시 문자열로 만들어 보낸다.
// 메시지
//   open { fmt, bytes }        → opened { reader, sheets, initial, parseMs, sheet: 시트 내용 }
//   sheet { index }            → sheet { index, ...시트 내용 }
//   rows { index(요청 번호), sheet, block } → rows { index, sheet, block: 행 묶음, styles }
//   search { index(요청 번호), sheet, query(소문자) } → found { index, hits: [시트, 행, 열]을 이어 붙인 Int32Array }
//   text { index(요청 번호) } → text { index, sheets: [{ sheet, text }] } (폴더 검색: 숨기지 않은 시트마다 칸 글자, 행마다 한 줄)
// 시트 내용 = { meta(배치 정보·그림 자리), blocks(처음 화면의 행 묶음), styles(새 서식 CSS), baseCss, media(그림 바이트) }
import { BLOCK_ROWS } from '../spreadsheet/sheet-store.js';
import { openWorkbook } from '../spreadsheet/workbook.js';

const FIRST_BLOCKS = 2;
const KEEP_SHEETS = 2;
const MAX_HITS = 10000; // 검색 결과 상한(화면 검색과 같다)

let book = null;
const loading = new Map(); // 시트 번호 → Promise<SheetModel>

function loadSheet(index) {
  let promise = loading.get(index);
  if (!promise) {
    promise = Promise.resolve(book.load(index));
    loading.set(index, promise);
    // 최근 시트 몇 개만 들고 있는다(큰 시트 여러 개를 다 들고 있지 않게).
    while (loading.size > KEEP_SHEETS) loading.delete(loading.keys().next().value);
  } else {
    loading.delete(index);
    loading.set(index, promise);
  }
  return promise;
}

/**
 * 문서 안 검색: 화면에 보이는 표시 문자열(서식 적용 후)에서 찾는다. 지금 시트부터, 그다음 숨기지 않은 시트 순서로.
 * 다른 시트는 캐시에 넣지 않고 읽어(지금 보는 시트가 캐시에서 밀려나지 않게) 찾은 뒤 버린다.
 */
async function search(current, query) {
  const hits = [];
  // 차트 시트는 찾을 글자가 없다. 다른 시트는 그림·차트 없이 셀만 읽는다(검색할 때마다 그림을 풀고 차트를 바꾸지 않게).
  const order = [current, ...book.sheets.map((_, i) => i).filter((i) => i !== current && !book.sheets[i].hidden && book.sheets[i].kind === 'sheet')];
  for (const sheet of order) {
    let model;
    try {
      model = sheet === current ? await loadSheet(sheet) : await book.load(sheet, { drawing: false });
    } catch {
      continue;
    }
    if (model.kind !== 'sheet') continue;
    const blocks = Math.ceil(model.rowCount / BLOCK_ROWS);
    for (let b = 0; b < blocks; b++) {
      const block = model.block(b);
      for (let r = 0; r < block.count; r++) {
        for (let i = block.offsets[r]; i < block.offsets[r + 1]; i++) {
          const text = block.texts[i];
          // 화면 검색과 같이 공백을 빼고 대소문자를 가리지 않는다(query는 이미 그 모양이다).
          if (!text || !text.replace(/\s+/g, '').toLowerCase().includes(query)) continue;
          hits.push(sheet, block.start + r, block.cols[i]);
          if (hits.length >= MAX_HITS * 3) return Int32Array.from(hits);
        }
      }
    }
  }
  return Int32Array.from(hits);
}

/** 폴더 검색이 모으는 글자 수 상한(문서 하나). 화면의 MAX_EXTRACT_CHARS와 같다. */
const MAX_TEXT_CHARS = 2_000_000;

/** 숨기지 않은 시트마다 모든 칸의 표시 문자열(서식 적용 후). 칸은 탭으로, 행은 줄바꿈으로 잇는다. 검색과 같이 캐시에 넣지 않는다. */
async function allText() {
  const sheets = [];
  let total = 0;
  for (let sheet = 0; sheet < book.sheets.length && total < MAX_TEXT_CHARS; sheet++) {
    if (book.sheets[sheet].hidden || book.sheets[sheet].kind !== 'sheet') continue;
    let model;
    try {
      model = await book.load(sheet, { drawing: false });
    } catch {
      continue;
    }
    if (model.kind !== 'sheet') continue;
    const lines = [];
    const blocks = Math.ceil(model.rowCount / BLOCK_ROWS);
    for (let b = 0; b < blocks && total < MAX_TEXT_CHARS; b++) {
      const block = model.block(b);
      for (let r = 0; r < block.count; r++) {
        const cells = [];
        for (let i = block.offsets[r]; i < block.offsets[r + 1]; i++) if (block.texts[i]) cells.push(block.texts[i]);
        if (!cells.length) continue;
        const line = cells.join('\t');
        lines.push(line);
        total += line.length + 1;
      }
    }
    sheets.push({ sheet, text: lines.join('\n') });
  }
  return sheets;
}

function blockPayload(model, index) {
  const block = model.block(index);
  return { block, styles: book.styles.take(model.usedXfs(block)), transfer: [block.offsets.buffer, block.cols.buffer, block.xfs.buffer, block.kinds.buffer] };
}

function sheetPayload(model) {
  const meta = model.meta();
  meta.cellCount = model.cellCount;
  const blocks = [];
  const styles = {};
  const transfer = [meta.merges.buffer];
  const blockCount = Math.ceil(model.rowCount / meta.blockRows);
  for (let i = 0; i < Math.min(FIRST_BLOCKS, blockCount); i++) {
    const p = blockPayload(model, i);
    blocks.push(p.block);
    Object.assign(styles, p.styles);
    transfer.push(...p.transfer);
  }
  // 행·열 기본 서식(빈 칸 채우기)도 미리 보낸다.
  Object.assign(styles, book.styles.take([...meta.rowStyles.value, ...meta.colStyles.value]));
  // 그림 바이트는 옮기지 않고 복사한다(시트를 다시 보일 때 또 보낸다).
  return { payload: { meta, blocks, styles, baseCss: book.styles.baseCss(), media: model.drawing?.media ?? [], background: model.background ?? null }, transfer };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'open') {
      const t0 = performance.now();
      book = await openWorkbook(new Uint8Array(data.bytes), data.fmt);
      const visible = book.sheets.findIndex((s) => !s.hidden);
      const initial = book.sheets[book.active] && !book.sheets[book.active].hidden ? book.active : Math.max(0, visible);
      const model = await loadSheet(initial);
      const parseMs = Math.round(performance.now() - t0);
      const { payload, transfer } = sheetPayload(model);
      self.postMessage({ type: 'opened', reader: book.reader, sheets: book.sheets, initial, parseMs, sheet: payload }, transfer);
    } else if (data.type === 'sheet') {
      const model = await loadSheet(data.index);
      const { payload, transfer } = sheetPayload(model);
      self.postMessage({ type: 'sheet', index: data.index, ...payload }, transfer);
    } else if (data.type === 'search') {
      self.postMessage({ type: 'found', index: data.index, hits: await search(data.sheet, data.query) });
    } else if (data.type === 'text') {
      self.postMessage({ type: 'text', index: data.index, sheets: await allText() });
    } else if (data.type === 'rows') {
      try {
        const model = await loadSheet(data.sheet);
        const { block, styles, transfer } = blockPayload(model, data.block);
        self.postMessage({ type: 'rows', index: data.index, sheet: data.sheet, block, styles }, transfer);
      } catch (error) {
        self.postMessage({ type: 'rows', index: data.index, sheet: data.sheet, error: String(error?.message ?? error) });
      }
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error?.message ?? error) });
  }
};
