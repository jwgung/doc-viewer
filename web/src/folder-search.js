// 여러 문서의 본문에서 한 번에 찾는다(윈도우 셸의 '폴더에서 찾기'). 셸이 문서 없이 띄워 둔 viewer.html에서
// window.viewer.searchFiles(files, query, options)를 부른다. 앱(Android)은 쓰지 않으므로 처음 부를 때 불러온다.
// 문서를 그리지 않고 글자만 뽑는다: PDF는 pdf.js, 나머지는 워커(workers/extract-worker.js)가 뽑고, 워커가 못 읽는
// 배포용 HWP만 HWP 렌더러의 워커로 조판해 읽는다. 뽑은 글자는 들고 있다가 다음 검색에 다시 쓴다.
import { normalize, skipsChar } from './search.js';
import { connect } from './worker-client.js';

/** 이보다 큰 파일은 읽지 않는다(글자를 뽑으려고 통째로 메모리에 올린다). */
const MAX_FILE_BYTES = 300 * 1024 * 1024;
/** 문서 하나에서 이만큼까지만 찾는다. */
const MAX_TEXT = 5_000_000;
/** 들고 있을 글자 수의 합. 넘으면 오래전에 쓴 문서부터 버리고, 다시 찾을 때 새로 읽는다. */
const MAX_CACHED_TEXT = 60_000_000;
/** 앞 문서를 읽는 동안 함께 읽어 둘 문서 수(결과는 파일 순서대로 알린다) */
const AHEAD = 3;
/** 문서마다 앞뒤 글을 함께 보여 줄 결과 수 */
const SNIPPETS = 3;
const BEFORE = 24;
const AFTER = 60;

/** 암호가 걸려 읽지 못한 문서 */
class LockedError extends Error {}

/**
 * @typedef {{ path: string, src: string, fmt: string, size: number, modified: number }} SearchFile
 * @typedef {{ page?: number, before: string, match: string, after: string }} Snippet page는 0부터(쪽을 아는 문서만)
 */
export function createFolderSearch() {
  /** 파일(경로·크기·고친 때) → Promise<{ parts: Array<{ page?: number, text: string, norm: string }>, length: number }> */
  const cache = new Map();
  let cached = 0;
  let extractor = null;
  let serial = 0;

  /**
   * 파일 순서대로 찾으며 알린다. signal로 멈추면 그 자리에서 끝난다.
   * @param {SearchFile[]} files
   * @param {{ signal?: AbortSignal, onFound(file: SearchFile, found: { count: number, snippets: Snippet[] }): void, onProgress?(done: number, total: number): void }} options
   * @returns {Promise<{ locked: number, failed: number }>} 읽지 못한 문서 수
   */
  async function search(files, text, { signal, onFound, onProgress }) {
    const query = normalize(text);
    const skipped = { locked: 0, failed: 0 };
    if (!query) return skipped;
    for (let i = 0; i < files.length; i++) {
      for (const file of files.slice(i, i + AHEAD)) read(file).catch(() => {});
      try {
        const { parts } = await read(files[i]);
        if (signal?.aborted) break;
        const found = findIn(parts, query);
        if (found.count) onFound(files[i], found);
      } catch (error) {
        if (signal?.aborted) break;
        if (error instanceof LockedError) skipped.locked++;
        else skipped.failed++;
      }
      onProgress?.(i + 1, files.length);
    }
    return skipped;
  }

  function read(file) {
    const key = `${file.path}\n${file.size}\n${file.modified}`;
    let entry = cache.get(key);
    if (entry) {
      cache.delete(key); // 최근에 쓴 것을 뒤로
      cache.set(key, entry);
      return entry;
    }
    entry = extract(file).then((parts) => {
      let length = 0;
      const kept = [];
      for (const part of parts) {
        const text = part.text.slice(0, MAX_TEXT - length);
        length += text.length;
        kept.push({ ...part, text, norm: normalize(text) });
        if (length >= MAX_TEXT) break;
      }
      if (cache.get(key) === entry) {
        cached += length;
        trim(key);
      }
      return { parts: kept, length };
    });
    cache.set(key, entry);
    return entry;
  }

  /** 들고 있는 글자가 너무 많으면 오래전에 쓴 문서부터 버린다. */
  async function trim(latest) {
    for (const [key, entry] of [...cache]) {
      if (cached <= MAX_CACHED_TEXT) return;
      if (key === latest) continue;
      const length = await entry.then((doc) => doc.length, () => 0);
      if (cache.delete(key)) cached -= length;
    }
  }

  async function extract({ src, fmt, size }) {
    if (size > MAX_FILE_BYTES) throw new Error('너무 큰 파일');
    const response = await fetch(src);
    if (!response.ok) throw new Error(`문서를 읽지 못했습니다 (${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (isPdf(bytes)) return pdfParts(bytes);
    extractor ??= connect(new Worker(new URL('./workers/extract-worker.js', import.meta.url), { type: 'module' }));
    const reply = await extractor({ type: 'extract', index: ++serial, fmt, bytes: bytes.buffer }, 'extracted', [bytes.buffer]);
    if (reply.locked) throw new LockedError();
    if (reply.text !== undefined) return [{ text: reply.text }];
    if (reply.hwp) return hwpParts(new Uint8Array(reply.hwp));
    throw new Error('본문을 읽지 못함');
  }

  return { search };
}

const isPdf = (bytes) => new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-');

async function pdfParts(data) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
  GlobalWorkerOptions.workerSrc ||= (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const task = getDocument({ data, cMapUrl: './cmaps/', cMapPacked: true, isEvalSupported: false, enableXfa: false, disableFontFace: true });
  let locked = false;
  task.onPassword = () => {
    locked = true;
    task.destroy();
  };
  try {
    const pdf = await task.promise;
    const parts = [];
    for (let page = 0; page < pdf.numPages; page++) {
      const loaded = await pdf.getPage(page + 1);
      const { items } = await loaded.getTextContent();
      loaded.cleanup();
      parts.push({ page, text: items.map((item) => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('') });
    }
    return parts;
  } catch (error) {
    throw locked ? new LockedError() : error;
  } finally {
    task.destroy();
  }
}

/** 배포용 HWP: 본문이 암호화돼 있어 렌더러로 열어 쪽마다 글자를 받는다. */
async function hwpParts(bytes) {
  const worker = new Worker(new URL('./workers/hwp-worker.js', import.meta.url), { type: 'module' });
  try {
    const request = connect(worker);
    const opened = await request({ type: 'open', bytes: bytes.buffer }, 'opened', [bytes.buffer]);
    if (opened.needsPassword) throw new LockedError();
    const parts = [];
    for (let page = 0; page < opened.pages; page++) parts.push({ page, text: (await request({ type: 'text', index: page }, 'text')).text });
    return parts;
  } finally {
    worker.terminate();
  }
}

/** 문서 안의 결과 수와 앞쪽 결과 몇 개의 앞뒤 글 */
function findIn(parts, query) {
  let count = 0;
  const snippets = [];
  for (const { page, text, norm } of parts) {
    let from = 0; // 원문에서 여기까지 읽었고, 그 앞에 건너뛰지 않은 글자가 seen개 있다
    let seen = 0;
    /** 공백을 뺀 글의 위치를 원문 위치로 */
    const originalAt = (index) => {
      for (; ; from++) {
        if (skipsChar(text.charCodeAt(from))) continue;
        if (seen === index) return from;
        seen++;
      }
    };
    for (let at = norm.indexOf(query); at >= 0; at = norm.indexOf(query, at + query.length)) {
      count++;
      if (snippets.length >= SNIPPETS) continue;
      const start = originalAt(at);
      const end = originalAt(at + query.length - 1) + 1;
      snippets.push({
        ...(page === undefined ? {} : { page }),
        before: (start > BEFORE ? '…' : '') + flat(text.slice(Math.max(0, start - BEFORE), start)).trimStart(),
        match: flat(text.slice(start, end)),
        after: flat(text.slice(end, end + AFTER)).trimEnd(),
      });
    }
  }
  return { count, snippets };
}

/** 한 줄로: 줄바꿈·탭·칸 구분(CELL_BREAK)을 빈칸 하나로 */
const flat = (text) => text.replace(/[\s\ufffc]+/g, ' ');
