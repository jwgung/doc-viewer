// 폴더에서 찾기: 사이드바에서 고른 폴더 아래 모든 문서의 본문을 한 번에 찾는다(Ctrl+Shift+F).
// 파일 목록은 Rust가 만들고(scan_folder), 본문은 문서 없이 숨겨 둔 viewer.html이 뽑아 찾는다(web/src/folder-search.js).
// 이미 뽑은 본문은 그 창이 들고 있어 검색어를 바꾸면 바로 찾는다. 판을 닫고 KEEP_MS가 지나면 창을 버려 메모리를 돌려준다.
import { EXTENSIONS, formatOf } from './formats.js';
import { fileIcon, lineIcon } from './icons.js';

const STRINGS = {
  ko: {
    title: '폴더에서 찾기 (Ctrl+Shift+F)',
    placeholder: '폴더 전체에서 찾기',
    close: '찾기 닫기',
    reading: (done, total) => `찾는 중… ${done} / ${total}개 문서`,
    listing: '문서 목록을 만드는 중…',
    found: (hits, files) => `문서 ${files}개에서 ${hits}건`,
    none: '찾은 문서가 없습니다.',
    more: (limit) => `결과가 많아 앞 ${limit}개 문서만 보입니다.`,
    truncated: (limit) => `문서가 많아 앞 ${limit}개에서만 찾았습니다.`,
    locked: (n) => `암호가 걸린 문서 ${n}개는 찾지 못했습니다.`,
    failed: (n) => `읽지 못한 문서 ${n}개는 뺐습니다.`,
    online: (n) => `내려받지 않은 클라우드 파일 ${n}개는 뺐습니다.`,
    error: '폴더에서 찾지 못했습니다.',
    page: (n) => `${n}쪽`,
    rest: (n) => `${n}건 더`,
  },
  en: {
    title: 'Find in folder (Ctrl+Shift+F)',
    placeholder: 'Find in the whole folder',
    close: 'Close folder search',
    reading: (done, total) => `Searching… ${done} / ${total} documents`,
    listing: 'Listing documents…',
    found: (hits, files) => `${hits} results in ${files} documents`,
    none: 'No documents found.',
    more: (limit) => `Only the first ${limit} documents are shown.`,
    truncated: (limit) => `Only the first ${limit} documents were searched.`,
    locked: (n) => `${n} password-protected documents weren't searched.`,
    failed: (n) => `${n} documents couldn't be read.`,
    online: (n) => `${n} online-only cloud files were skipped.`,
    error: "Couldn't search the folder.",
    page: (n) => `p. ${n}`,
    rest: (n) => `${n} more`,
  },
};

/** 그림은 본문이 없다. */
const SEARCHED = EXTENSIONS.filter((ext) => formatOf(`x.${ext}`) !== 'image');
/** 이만큼의 문서에서 찾으면 멈춘다. */
const MAX_FILES = 500;
/** 입력을 멈추고 이만큼(ms) 뒤에 찾는다. 한 글자는 결과가 너무 많아 Enter를 눌러야 찾는다. */
const TYPE_DELAY_MS = 400;
const KEEP_MS = 5 * 60 * 1000;

/**
 * @param {object} options
 * @param {HTMLElement} options.head 사이드바 머리(찾기 단추를 넣을 곳)
 * @param {HTMLElement} options.tree 폴더 나무(찾는 동안 이 자리에 결과를 보인다)
 * @param {(command: string, args?: object) => Promise<any>} options.invoke
 * @param {(file: { name: string, path: string }, find: { query: string, page?: number }) => void} options.openFound 결과를 눌렀다
 */
export function createFolderSearch({ head, tree, invoke, openFound }) {
  const t = STRINGS[navigator.language?.slice(0, 2)] ?? STRINGS.en;
  const button = Object.assign(document.createElement('button'), { type: 'button', id: 'find-in-folder', className: 'icon-button small', title: t.title });
  button.setAttribute('aria-label', t.title);
  button.setAttribute('aria-pressed', 'false');
  button.append(lineIcon('search'));
  head.querySelector('.icon-button').before(button);

  const panel = Object.assign(document.createElement('div'), { className: 'find-panel', hidden: true });
  panel.setAttribute('role', 'search');
  const input = Object.assign(document.createElement('input'), { type: 'search', className: 'find-input', placeholder: t.placeholder, autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', t.placeholder);
  const status = Object.assign(document.createElement('div'), { className: 'find-status' });
  status.setAttribute('role', 'status');
  const results = Object.assign(document.createElement('ul'), { className: 'find-results' });
  panel.append(input, status, results);
  tree.before(panel);

  /** 본문을 뽑는 숨은 창: Promise<window> */
  let host = null;
  /** 이번에 훑은 파일 목록: Promise<{ files, truncated, onlineOnly }> */
  let scan = null;
  let running = null;
  let typing = null;
  let dropping = null;

  function openHost() {
    host ??= new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.id = 'find-host';
      frame.hidden = true;
      frame.sandbox = 'allow-scripts allow-same-origin';
      frame.addEventListener('load', () => resolve(frame.contentWindow), { once: true });
      frame.src = 'viewer/viewer.html';
      document.body.appendChild(frame);
    });
    return host;
  }

  /** 훑은 목록과 숨은 창을 버린다. */
  function drop() {
    stop();
    document.getElementById('find-host')?.remove();
    host = null;
    if (scan) invoke('end_scan');
    scan = null;
  }

  function stop() {
    clearTimeout(typing);
    running?.abort();
    running = null;
  }

  function open() {
    clearTimeout(dropping);
    show(true);
    input.focus();
    input.select();
  }

  function close() {
    if (panel.hidden) return;
    stop();
    show(false);
    dropping = setTimeout(drop, KEEP_MS);
  }

  function show(visible) {
    panel.hidden = !visible;
    tree.hidden = visible;
    button.setAttribute('aria-pressed', String(visible));
  }

  async function run() {
    stop();
    const query = input.value.trim();
    results.replaceChildren();
    delete results.dataset.query;
    status.textContent = '';
    if (!query) return;
    const job = (running = new AbortController());
    const { signal } = job;
    let hits = 0;
    let files = 0;
    try {
      status.textContent = t.listing;
      scan ??= invoke('scan_folder', { extensions: SEARCHED });
      const [list, win] = await Promise.all([scan, openHost()]);
      if (signal.aborted) return;
      const skipped = await win.viewer.searchFiles(
        list.files.map((file) => ({ ...file, fmt: formatOf(file.name) })),
        query,
        {
          signal,
          onFound: (file, found) => {
            hits += found.count;
            files++;
            results.append(resultItem(file, found, query));
            if (files === MAX_FILES) job.abort();
          },
          onProgress: (done, total) => (status.textContent = t.reading(done, total)),
        },
      );
      if (running !== job) return;
      results.dataset.query = query; // 이 글로 다 찾았다
      const notes = [
        files ? t.found(hits, files) : t.none,
        files === MAX_FILES && t.more(MAX_FILES),
        list.truncated && t.truncated(list.files.length),
        skipped.locked && t.locked(skipped.locked),
        skipped.failed && t.failed(skipped.failed),
        list.onlineOnly && t.online(list.onlineOnly),
      ].filter(Boolean);
      status.replaceChildren(...notes.map((note) => Object.assign(document.createElement('div'), { textContent: note })));
    } catch {
      if (running !== job) return;
      scan = null; // 다음에 목록부터 다시 만든다
      status.textContent = t.error;
    }
  }

  function resultItem(file, { count, snippets }, query) {
    const item = document.createElement('li');
    const row = Object.assign(document.createElement('button'), { type: 'button', className: 'tree-row find-file', title: file.path });
    row.append(
      fileIcon(formatOf(file.name)),
      Object.assign(document.createElement('span'), { className: 'tree-name', textContent: file.name }),
      Object.assign(document.createElement('span'), { className: 'find-folder', textContent: file.folder }),
      Object.assign(document.createElement('span'), { className: 'find-count', textContent: String(count) }),
    );
    row.addEventListener('click', () => openFound(file, { query, page: snippets[0].page }));
    item.append(row);
    for (const { page, before, match, after } of snippets) {
      const line = Object.assign(document.createElement('button'), { type: 'button', className: 'find-snippet' });
      if (page !== undefined) line.append(Object.assign(document.createElement('span'), { className: 'find-page', textContent: t.page(page + 1) }));
      line.append(before, Object.assign(document.createElement('mark'), { textContent: match }), after);
      line.addEventListener('click', () => openFound(file, { query, page }));
      item.append(line);
    }
    if (count > snippets.length) item.append(Object.assign(document.createElement('div'), { className: 'find-rest', textContent: t.rest(count - snippets.length) }));
    return item;
  }

  button.addEventListener('click', () => (panel.hidden ? open() : close()));
  input.addEventListener('input', () => {
    stop();
    if (input.value.trim().length !== 1) typing = setTimeout(run, TYPE_DELAY_MS);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) run();
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopPropagation(); // 셸의 Esc(문서 안 찾기 닫기)로 가지 않게
  });

  // 위·아래 키로 결과 사이를 옮긴다. 찾을 글 칸에서 아래 키면 첫 결과로 간다.
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const stops = [input, ...results.querySelectorAll('button')];
    stops[stops.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    e.preventDefault();
  });

  return {
    open,
    /** 폴더를 새로 고쳤으면 목록부터 다시 만들어 찾는다. */
    refresh() {
      if (panel.hidden) return;
      scan = null;
      run();
    },
    /** 다른 폴더를 열었다. */
    reset() {
      clearTimeout(dropping);
      show(false);
      drop();
      input.value = '';
      results.replaceChildren();
      status.textContent = '';
    },
  };
}
