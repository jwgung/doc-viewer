// 폴더 검색: 고른 폴더 아래(하위 폴더 포함) 모든 문서의 본문에서 글을 찾는다.
// 글자는 탭과 같은 웹 렌더러로 뽑는다: 보이지 않는 iframe에 viewer.html을 하나씩 띄워 다 그리면 viewer.extractText()로
// 쪽(표는 시트)마다 글자를 받는다. 그래서 탭으로 열리는 형식(HWP·PDF·워드·엑셀·파워포인트·글자 파일)은 모두 찾힌다.
// 뽑은 글자는 앱을 끌 때까지 기억하고(파일 크기·수정 시각이 같으면 다시 쓴다), 검색어가 바뀌면 기억한 글자에서 바로 찾는다.
// 찾는 규칙은 문서 안 검색(web/src/search.js)과 같다: 공백을 빼고 대소문자를 가리지 않는다.

/** 문서 하나를 다 그리기를 기다리는 시간. 넘으면 그 문서는 건너뛴다. */
const EXTRACT_TIMEOUT_MS = 60_000;
/** 문서마다 보이는 결과 줄 수(나머지는 개수만) */
const SNIPPETS_PER_DOC = 3;
/** 결과 줄에서 찾은 글 앞뒤로 보이는 글자 수 */
const CONTEXT_BEFORE = 16;
const CONTEXT_AFTER = 60;
/** 그림은 글자가 없어 훑지 않는다. */
const SKIP_FORMATS = new Set(['image']);

/** 찾을 때 건너뛰는 글자(web/src/search.js의 skipsChar와 같다): 제어 문자, 모든 공백, 폭 없는 공백 */
const SKIPPED = /[\u0000-\u0020\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]/;

/** 글을 찾는 모양으로(공백을 빼고 소문자로) 바꾸고, 바꾼 글의 글자마다 원문 위치를 함께 준다. */
export function normalizeWithMap(text) {
  let norm = '';
  const map = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (SKIPPED.test(ch)) continue;
    const lower = ch.toLowerCase();
    norm += lower.length === 1 ? lower : ch;
    map.push(i);
  }
  return { norm, map };
}

export const normalize = (text) => normalizeWithMap(text).norm;

/**
 * 뽑은 글자 묶음(units)에서 query(normalize한 글)를 찾는다.
 * @returns {{ count: number, snippets: Array<{ page?: number, label?: string, before: string, match: string, after: string }> }}
 */
export function findInUnits(units, query, limit = SNIPPETS_PER_DOC) {
  let count = 0;
  const snippets = [];
  if (!query) return { count, snippets };
  for (const unit of units) {
    unit.index ??= normalizeWithMap(unit.text);
    const { norm, map } = unit.index;
    for (let at = norm.indexOf(query); at >= 0; at = norm.indexOf(query, at + query.length)) {
      count++;
      if (snippets.length >= limit) continue;
      const start = map[at];
      const end = map[at + query.length - 1] + 1;
      const squash = (s) => s.replace(/\s+/g, ' ');
      let before = squash(unit.text.slice(Math.max(0, start - CONTEXT_BEFORE * 2), start)).trimStart();
      if (before.length > CONTEXT_BEFORE) before = `…${before.slice(-CONTEXT_BEFORE)}`;
      let after = squash(unit.text.slice(end, end + CONTEXT_AFTER * 2)).trimEnd();
      if (after.length > CONTEXT_AFTER) after = `${after.slice(0, CONTEXT_AFTER)}…`;
      snippets.push({ page: unit.page, label: unit.label, before, match: squash(unit.text.slice(start, end)), after });
    }
  }
  return { count, snippets };
}

/**
 * @param {object} options
 * @param {(cmd: string, args?: object) => Promise<any>} options.invoke Tauri invoke
 * @param {string[]} options.extensions 훑을 확장자
 * @param {(opened: object) => string | null} options.formatOf 연 문서의 렌더러 형식
 * @param {(doc: object, hit: { query: string, page?: number }) => void} options.onOpen 결과를 눌렀을 때
 * @param {object} options.t 화면 글
 * @param {(fmt: string) => Element} options.fileIcon
 * @param {(name: string) => Element} options.lineIcon
 */
export function createFolderSearch({ invoke, extensions, formatOf, onOpen, t, fileIcon, lineIcon }) {
  const panel = document.createElement('div');
  panel.className = 'folder-search';
  panel.hidden = true;
  panel.innerHTML =
    '<div class="folder-search-box"><input type="search" autocomplete="off" spellcheck="false"><button type="button" class="icon-button small folder-search-close"></button></div>' +
    '<div class="folder-search-status" role="status" aria-live="polite"></div>' +
    '<ul class="folder-search-results" role="list"></ul>';
  const input = panel.querySelector('input');
  input.placeholder = t.folderSearchPlaceholder;
  input.setAttribute('aria-label', t.folderSearchPlaceholder);
  const closeButton = panel.querySelector('.folder-search-close');
  closeButton.append(lineIcon('close'));
  closeButton.title = t.folderSearchClose;
  closeButton.setAttribute('aria-label', t.folderSearchClose);
  const status = panel.querySelector('.folder-search-status');
  const results = panel.querySelector('.folder-search-results');

  // 글자를 뽑을 보이지 않는 자리. 렌더러가 화면 폭을 재므로 크기는 두되 화면 밖에 둔다.
  const stage = document.createElement('div');
  stage.className = 'folder-search-stage';
  stage.setAttribute('aria-hidden', 'true');
  document.body.appendChild(stage);

  /** 경로 → { size, modified, units | null(뽑지 못함) } */
  const cache = new Map();
  /** 지금 폴더의 문서 목록(훑는 순서) */
  let docs = [];
  let indexing = null; // 훑는 중인 작업의 Promise
  let folderToken = 0; // 폴더가 바뀌면 앞선 훑기를 버린다.
  let indexed = 0;
  let failed = 0;
  let query = '';
  let timer = null;
  /** 지금 글자를 뽑는 문서의 iframe 창과 알림을 받을 함수 */
  let extracting = null;

  function open() {
    panel.hidden = false;
    panel.parentElement?.classList.add('folder-searching');
    input.focus();
    input.select();
    if (!indexing) indexing = indexFolder();
  }

  function close() {
    panel.hidden = true;
    panel.parentElement?.classList.remove('folder-searching');
  }

  const isOpen = () => !panel.hidden;

  /** 폴더가 바뀌었다: 목록을 다시 읽는다(기억한 글자는 경로로 찾으므로 그대로 둔다). */
  function reset() {
    folderToken++;
    indexing = null;
    docs = [];
    indexed = failed = 0;
    if (isOpen()) indexing = indexFolder();
    else render();
  }

  async function indexFolder() {
    const token = folderToken;
    try {
      docs = (await invoke('list_documents', { extensions })).filter((doc) => !SKIP_FORMATS.has(formatOf({ name: doc.name })));
    } catch {
      docs = [];
    }
    if (token !== folderToken) return;
    indexed = failed = 0;
    render();
    for (const doc of docs) {
      if (token !== folderToken) return;
      const known = cache.get(doc.path);
      if (!known || known.size !== doc.size || known.modified !== doc.modified) {
        const units = await extract(doc).catch(() => null);
        if (token !== folderToken) return;
        cache.set(doc.path, { size: doc.size, modified: doc.modified, units });
      }
      if (!cache.get(doc.path).units) failed++;
      indexed++;
      // 결과는 문서마다 바로 늘린다(앞 문서를 다 읽기 전에도 찾은 것부터 보인다).
      if (query) renderDoc(doc);
      renderStatus();
    }
  }

  /** 문서 하나를 보이지 않는 iframe에 띄워 글자를 받는다. 암호 문서·여는 데 실패한 문서·너무 오래 걸리는 문서는 null. */
  async function extract(doc) {
    const opened = await invoke('open_for_search', { path: doc.path });
    const fmt = formatOf(opened);
    try {
      if (!fmt || SKIP_FORMATS.has(fmt)) return [];
      const frame = document.createElement('iframe');
      frame.sandbox = 'allow-scripts allow-same-origin';
      frame.tabIndex = -1;
      const params = new URLSearchParams({ fmt, src: opened.src, name: opened.name, mode: 'scroll', fit: 'width', page: 0, scroll: 0 });
      const done = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('timeout')), EXTRACT_TIMEOUT_MS);
        extracting = {
          frame,
          report(event) {
            if (event === 'done') resolve();
            else if (event === 'error' || event === 'needsPassword') reject(new Error(event));
            else return;
            clearTimeout(timeout);
          },
        };
      });
      frame.src = `viewer/viewer.html?${params}`;
      stage.appendChild(frame);
      try {
        await done;
        return await frame.contentWindow.viewer.extractText();
      } finally {
        extracting = null;
        frame.remove();
      }
    } finally {
      invoke('close_for_search', { id: opened.id });
    }
  }

  /** 렌더러 알림(셸의 viewerHost.report가 탭이 아닌 창의 알림을 넘긴다). 글자를 뽑는 iframe의 것이면 true. */
  function report(json, source) {
    if (!extracting || extracting.frame.contentWindow !== source) return false;
    extracting.report(JSON.parse(json).event);
    return true;
  }

  function run() {
    query = normalize(input.value);
    render();
  }

  function render() {
    results.replaceChildren();
    if (query) for (const doc of docs) if (cache.has(doc.path)) renderDoc(doc);
    renderStatus();
  }

  /** 문서 하나의 결과를 목록에 (다시) 단다. 훑는 순서를 지킨다. */
  function renderDoc(doc) {
    results.querySelector(`[data-path="${CSS.escape(doc.path)}"]`)?.remove();
    const units = cache.get(doc.path)?.units;
    if (!units) return;
    const found = findInUnits(units, query);
    if (!found.count) return;
    const item = document.createElement('li');
    item.className = 'folder-search-doc';
    item.dataset.path = doc.path;
    item.dataset.order = String(docs.indexOf(doc));
    item.found = found.count;
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'folder-search-file';
    head.title = doc.folder ? `${doc.folder}/${doc.name}` : doc.name;
    const name = Object.assign(document.createElement('span'), { className: 'folder-search-name', textContent: doc.name });
    const count = Object.assign(document.createElement('span'), { className: 'folder-search-count', textContent: String(found.count) });
    head.append(fileIcon(formatOf({ name: doc.name }) ?? 'txt'), name, count);
    if (doc.folder) head.append(Object.assign(document.createElement('span'), { className: 'folder-search-folder', textContent: doc.folder }));
    head.addEventListener('click', () => onOpen(doc, { query: input.value, page: found.snippets[0]?.page }));
    item.appendChild(head);
    for (const snippet of found.snippets) {
      const line = document.createElement('button');
      line.type = 'button';
      line.className = 'folder-search-line';
      const where = snippet.page !== undefined ? t.folderSearchPage(snippet.page + 1) : snippet.label ?? '';
      if (where) line.append(Object.assign(document.createElement('span'), { className: 'folder-search-where', textContent: where }));
      const text = document.createElement('span');
      text.className = 'folder-search-text';
      text.append(snippet.before, Object.assign(document.createElement('mark'), { textContent: snippet.match }), snippet.after);
      line.appendChild(text);
      line.addEventListener('click', () => onOpen(doc, { query: input.value, page: snippet.page }));
      item.appendChild(line);
    }
    if (found.count > found.snippets.length) {
      item.appendChild(Object.assign(document.createElement('div'), { className: 'folder-search-more', textContent: t.folderSearchMore(found.count - found.snippets.length) }));
    }
    const next = [...results.children].find((other) => Number(other.dataset.order) > Number(item.dataset.order));
    results.insertBefore(item, next ?? null);
  }

  function renderStatus() {
    const total = docs.length;
    const scanning = indexed < total || !indexing;
    const parts = [];
    if (query) {
      const files = results.children.length;
      const hits = [...results.children].reduce((sum, item) => sum + item.found, 0);
      parts.push(files ? t.folderSearchFound(files, hits) : scanning ? '' : t.folderSearchNone);
    }
    if (scanning && total) parts.push(t.folderSearchReading(indexed, total));
    else if (!query && total) parts.push(t.folderSearchReady(total));
    else if (!total && indexing) parts.push(t.folderSearchEmpty);
    if (!scanning && failed) parts.push(t.folderSearchFailed(failed));
    status.textContent = parts.filter(Boolean).join(' · ');
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 250);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      clearTimeout(timer);
      run();
      results.querySelector('button')?.focus();
    } else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  closeButton.addEventListener('click', close);
  results.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const buttons = [...results.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement);
    buttons[Math.max(0, Math.min(buttons.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    e.preventDefault();
  });

  return { panel, open, close, isOpen, reset, report };
}
