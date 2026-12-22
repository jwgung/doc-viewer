// 앱의 WebView가 viewer.html을 먼저 띄워 두고, 문서가 준비되면 window.viewer.open({...})으로 연다.
// (WebView 준비와 파일 준비를 겹쳐 여는 시간을 줄인다. 검증 도구는 viewer.html?fmt=&src=로 바로 연다.)
// 형식에 맞는 렌더러만 불러와 그리고, 측정값·읽던 위치·화면 탭은 앱이 주입한 AndroidViewer 통로로 넘긴다.
// 앱은 window.viewer.setMode('scroll' | 'page' | 'spread'), applyFit('width' | 'page'), setChrome(보임 여부),
// setNotes(발표자 노트 보임 여부), resetShrink(), flushPosition() 등을 부른다(아래 window.viewer).
// 윈도우 셸은 setZoom(비율)으로 확대·축소한다.
import { PagedViewer } from './paged-viewer.js';
import { openSheet } from './sheet.js';
import { t } from './strings.js';
import { connect } from './worker-client.js';

const RENDERERS = {
  pdf: () => import('./renderers/pdf.js'),
  hwp: () => import('./renderers/hwp.js'),
  hwpx: () => import('./renderers/hwp.js'),
  docx: () => import('./renderers/docx.js'),
  doc: () => import('./renderers/doc.js'),
  ppt: () => import('./renderers/slides.js'),
  pptx: () => import('./renderers/slides.js'),
  xls: () => import('./renderers/sheet.js'),
  xlsx: () => import('./renderers/sheet.js'),
  csv: () => import('./renderers/sheet.js'),
  md: () => import('./renderers/md.js'),
  txt: () => import('./renderers/txt.js'),
  json: () => import('./renderers/code.js'),
  xml: () => import('./renderers/code.js'),
  toml: () => import('./renderers/code.js'),
  yaml: () => import('./renderers/code.js'),
  log: () => import('./renderers/code.js'),
  image: () => import('./renderers/image.js'),
};

const PASSWORD_CANCELLED = 'password cancelled';
// 압축을 풀면 이보다 커지는 ZIP 문서(docx·xlsx·pptx·hwpx)는 열지 않는다. 풀다가 기기 메모리를 넘겨 렌더러가 죽거나
// 기기 전체가 느려지기 전에 거른다(압축 폭탄 등). 시험 문서 1,007개 중 가장 큰 것은 87MB다.
const MAX_EXPANDED_BYTES = 1024 ** 3;
/** 압축을 풀면 너무 커서 열지 않는 문서. 최후 대안(본문 글자 뽑기)도 압축을 풀어야 하므로 건너뛴다. */
class TooLargeError extends Error {}
const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
// 윈도우 셸 확대·축소의 범위. 쪽 없는 문서(엑셀·마크다운·텍스트)는 글자가 읽히는 만큼만 줄인다.
const MAX_ZOOM = 4;
const MIN_FLOW_ZOOM = 0.5;
// 확대·줄인 상태에서 두 번 탭으로 볼 두 탭 사이의 시간(ms)과 거리(px)
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 40;
// 확대·축소가 이만큼(ms) 멈추면 바뀐 크기로 쪽을 다시 그린다.
const ZOOM_SETTLE_MS = 250;
const container = document.getElementById('doc');
const status = document.getElementById('status');
let fmt = null;
let viewer = null;
let printer = null;
/** PDF 인쇄 정보 { allowed, original }. pdf 렌더러가 ctx.setPdfPrint로 준다(원본 그대로 인쇄·인쇄 금지). */
let pdfPrint = null;
/** 진행 중인 인쇄 준비 { abort, done, superseded }. window.viewer.cancelPrint가 멈추고, 새 준비가 끝나기를 기다린다. */
let printJob = null;
let opened = false;
/** 쪽 있는 문서의 쪽별 글자(검색용). 렌더러가 ctx.setTextSource로 준다. */
let textSource = null;
/** 렌더러가 직접 찾고 보여 주는 검색(가상 스크롤 표). ctx.setSearchProvider로 준다. */
let searchProvider = null;
let search = null;
/** 여러 문서에서 찾기(searchFiles) */
let folderSearch = null;
/** 목차 항목을 돌려주는 함수. 렌더러가 ctx.setOutline으로 주거나, 쪽 없는 문서는 그려진 제목으로 만든다. */
let outlineLoader = null;
/** 쪽 번호 → 그 쪽의 발표자 노트 글자. 노트가 있는 발표 자료만 ctx.setNotes로 준다. */
let notesOf = null;
/** 슬라이드 쇼를 할 수 있는 렌더러(발표 자료)가 ctx.setSlideshow로 준다: { count, size, steps(index), render(index, step, el) } */
let slideshowSource = null;
/** 진행 중인 슬라이드 쇼 */
let slideshow = null;
/** 데스크톱 목차 칸(열었을 때만 있다) */
let outlinePanel = null;
/** 발표자 노트 칸(켰을 때만 있다) */
let notesPanel = null;
/** 확대·축소를 스스로 하는 렌더러(그림)가 ctx.setZoomer로 준다: (비율, focusX, focusY) → 적용된 비율 */
let zoomer = null;
/** 문서 창이 아니라 안쪽 상자에서 스크롤하는 렌더러(표)의 그 상자. ctx.setScrollArea로 준다. */
let scrollArea = null;
/** 쪽 없는 문서의 확대 비율(CSS zoom) */
let flowZoom = 1;
let zoomTimer = null;

window.viewer = {
  open: (options) => open(options),
  /** 앱 화면이 가려진다(목록에서 다른 문서를 골라 이 화면이 닫히는 경우 포함): 묶어 두었던 읽던 위치를 바로 알린다. */
  flushPosition: () => flushPosition(),
  setMode: (next) => viewer?.setMode(next),
  applyFit: (next) => viewer?.applyFit(next),
  /** 오므려 줄인 쪽을 처음 크기로(앱의 '원래 크기' 버튼). WebView 확대는 앱이 되돌린다. */
  resetShrink: () => viewer?.resetShrink?.(),
  /** 윈도우 셸의 확대·축소(Ctrl+휠·Ctrl+±). focusX·focusY 아래의 문서 자리를 그대로 둔다. 적용된 비율을 돌려준다. */
  setZoom: (value, focusX, focusY) => setZoom(value, focusX, focusY),
  /** 읽기 모드: 앱이 상단바를 숨기면 쪽 번호·빠른 이동 손잡이도 숨긴다. */
  setChrome: (visible) => document.body.classList.toggle('reading', !visible),
  /** 발표자 노트 칸을 켜고 끈다(앱의 '더 보기' → 발표자 노트). 노트가 없는 문서면 아무것도 하지 않는다. */
  setNotes: (visible) => setNotes(visible),
  /**
   * 문서 안 검색 막대를 연다(앱 상단바의 검색 버튼). 윈도우 셸의 폴더에서 찾기는 찾을 글(query)과, 알면 그 쪽(page, 0부터)을
   * 넘겨 바로 찾는다.
   */
  openSearch: async ({ query, page } = {}) => {
    if (!search) {
      const { createSearch } = await import('./search.js');
      search ??= createSearch({ container, viewer: () => viewer, textOf: () => textSource, provider: () => searchProvider });
    }
    search.open(query, page);
  },
  /** 여러 문서의 본문에서 찾는다(윈도우 셸의 폴더에서 찾기). 셸이 문서 없이 띄운 창에서 부른다. folder-search.js 참고. */
  searchFiles: async (files, query, options) => {
    folderSearch ??= (await import('./folder-search.js')).createFolderSearch();
    return folderSearch.search(files, query, options);
  },
  /**
   * 슬라이드 쇼를 시작한다(발표 자료만, 앱이 'slideshow' 알림을 받은 뒤). fromCurrent면 지금 슬라이드부터, 아니면 처음부터.
   * 끝나면 'slideshowEnd'(page: 마지막으로 본 슬라이드, 0부터)를 알리고 보기도 그 슬라이드로 옮긴다.
   */
  startSlideshow: async (fromCurrent = false) => {
    if (!slideshowSource || slideshow) return;
    search?.close();
    const { startSlideshow } = await import('./slideshow.js');
    slideshow = startSlideshow({
      ...slideshowSource,
      start: fromCurrent ? (viewer?.current ?? 0) : 0,
      onEnd: (page) => {
        slideshow = null;
        viewer?.goTo(page);
        report('slideshowEnd', { page });
      },
    });
  },
  /** 슬라이드 쇼를 끝낸다(앱이 창 전체 화면을 끝냈을 때 등). */
  stopSlideshow: () => slideshow?.stop(),
  /**
   * 나눈 화면 함께 스크롤(데스크톱 셸): 지금 보는 자리. 쪽 있는 문서는 { page, within(그 쪽에서 내려온 비율) },
   * 모든 문서는 { ratio(문서 전체에서 내려온 비율) }도 준다(쪽 있는 문서와 없는 문서를 나란히 볼 때 쓴다).
   * 표는 { left, top(px), ratio }를 준다: 표끼리는 같은 행·열 자리로 맞춘다.
   */
  getSyncPosition: () => {
    if (scrollArea) {
      const range = scrollArea.scrollHeight - scrollArea.clientHeight;
      return { left: scrollArea.scrollLeft, top: scrollArea.scrollTop, ratio: range > 0 ? scrollArea.scrollTop / range : 0 };
    }
    const max = document.documentElement.scrollHeight - innerHeight;
    const position = { ratio: max > 0 ? scrollY / max : 0 };
    if (!viewer) return position;
    if (viewer.mode !== 'scroll' || !viewer.slots) return { ...position, page: viewer.current, within: 0 };
    const slot = viewer.pageAt(0) ?? viewer.slots[viewer.current];
    if (!slot) return position;
    const rect = slot.getBoundingClientRect();
    return { ...position, page: viewer.slots.indexOf(slot), within: Math.max(0, Math.min(1, -rect.top / rect.height)) };
  },
  /** getSyncPosition이 준 자리로 간다. 쪽 있는 문서끼리는 쪽과 쪽 안 비율로, 그 밖에는 전체 비율로 맞춘다. */
  setSyncPosition: (position) => {
    if (scrollArea) {
      if (position.top !== undefined) scrollArea.scrollTo(position.left, position.top);
      else scrollArea.scrollTop = position.ratio * (scrollArea.scrollHeight - scrollArea.clientHeight);
      return;
    }
    if (viewer && position.page !== undefined) {
      const page = Math.max(0, Math.min(position.page, viewer.doc.count - 1));
      if (viewer.mode !== 'scroll' || !viewer.slots) {
        if (viewer.current !== page) viewer.goTo(page);
        return;
      }
      const slot = viewer.slots[page];
      if (!slot) return;
      scrollTo(scrollX, slot.getBoundingClientRect().top + scrollY + position.within * slot.offsetHeight);
      return;
    }
    const max = document.documentElement.scrollHeight - innerHeight;
    if (max > 0) scrollTo(scrollX, position.ratio * max);
  },
  /**
   * 인쇄 준비: 모든 쪽을 인쇄용 층에 그린 뒤 'printReady'(첫 쪽 크기)를 알린다. 그리는 동안 'printProgress'(done, total)를,
   * cancelPrint()로 멈추면 'printCancelled'를, 그 밖의 오류면 'printFailed'(message)를 알린다.
   * 작성자가 인쇄를 막은 PDF면 'printBlocked'를 알린다.
   * original이면(윈도우 셸) PDF는 다시 그리지 않고 원본을 내장 PDF 뷰어로 인쇄한다: 인쇄 창을 띄우기 직전에 'printOriginal'을
   * 알리고, 그 뒤 인쇄 창은 렌더러가 맡는다. 원본으로 인쇄하지 못하면 지금 방식으로 넘어간다.
   * 앱이 PDF를 직접 만들 수 있으면(안드로이드 AndroidPdf) 쪽 SVG를 주는 문서(hwp·hwpx)는 앱에 쪽을 넘기고 'pdfReady'를 알린다.
   * 그러면 앱이 만든 PDF를 인쇄하고, finishPrint는 부르지 않아도 된다.
   */
  preparePrint: async ({ original = false } = {}) => {
    const { preparePrint, exportPdf, PrintCancelled } = await import('./print.js');
    // 이미 준비 중이면 그것을 멈추고 끝나기를 기다린다. 멈춘 작업이 뒷정리(finishPrint)로 새 인쇄용 층을 지우지 않게.
    // 새 작업에 밀려 멈춘 것은 앱에 취소로 알리지 않는다.
    if (printJob) {
      printJob.superseded = true;
      printJob.abort.abort();
      await printJob.done;
    }
    let finished;
    const job = { abort: new AbortController(), done: new Promise((resolve) => (finished = resolve)), superseded: false };
    printJob = job;
    try {
      if (pdfPrint && !pdfPrint.allowed) {
        report('printBlocked');
        return;
      }
      if (original && pdfPrint && (await printPdfOriginal(job.abort.signal))) return;
      const onProgress = (done, total) => report('printProgress', { done, total });
      const sink = globalThis.AndroidPdf;
      if (sink && viewer?.doc.pdfSvg) {
        await exportPdf(viewer, sink, { signal: job.abort.signal, onProgress });
        report('pdfReady', { pages: viewer.doc.count });
        return;
      }
      const size = await preparePrint(viewer, printer, { signal: job.abort.signal, onProgress });
      report('printReady', size ?? {});
    } catch (error) {
      if (error instanceof PrintCancelled) {
        if (!job.superseded) report('printCancelled');
      } else report('printFailed', { message: String(error?.message ?? error) });
    } finally {
      if (printJob === job) printJob = null;
      finished();
    }
  },
  /** 인쇄 준비를 멈춘다(앱의 진행 표시 '취소'). */
  cancelPrint: () => printJob?.abort.abort(),
  finishPrint: async () => (await import('./print.js')).finishPrint(viewer),
  /**
   * 목차를 연다(앱의 '더 보기' → 목차). 휴대전화는 아래에서 올라오는 시트로, 데스크톱 셸에서는 문서 왼쪽 칸으로 보이고
   * 다시 부르면 칸을 닫는다. 칸을 열고 닫으면 'outlinePanel'(open)을 알린다.
   */
  openOutline: async () => {
    const { openOutline, openOutlinePanel } = await import('./outline.js');
    if (!desktopHost()) {
      openOutline((await outlineLoader?.().catch(() => [])) ?? []);
      return;
    }
    if (outlinePanel) {
      closeOutlinePanel();
      return;
    }
    const items = (await outlineLoader?.().catch(() => [])) ?? [];
    if (outlinePanel) return; // 기다리는 사이 이미 열렸다(두 번 누름)
    relayout(() => (outlinePanel = openOutlinePanel(items, { current: viewer?.current ?? 0, onClose: closeOutlinePanel })));
    report('outlinePanel', { open: true });
  },
  /** 앱의 뒤로 가기: 열린 시트(입력·목차)나 검색 막대가 있으면 그것만 닫고 true를 돌려준다. */
  closeOverlay: () => {
    const backdrop = document.querySelector('.sheet-backdrop');
    if (backdrop) {
      const cancel = backdrop.querySelector('.sheet-cancel');
      if (cancel) cancel.click();
      else backdrop.remove();
      return true;
    }
    if (search?.isOpen()) {
      search.close();
      return true;
    }
    flushPosition(); // 곧 닫힌다: 묶어 두었던 읽던 위치를 바로 알린다.
    return false;
  },
};

/**
 * 쪽 있는 문서는 쪽 칸을 키우거나 줄이고(멈추면 그 크기로 다시 그려 선명하다), 그림은 렌더러가 그림 크기를 바꾸고,
 * 나머지는 문서 영역을 CSS zoom으로 바꾼다.
 * 바뀐 비율은 'shrink'로 알린다(쪽 뷰어는 viewershrink 이벤트로).
 */
function setZoom(value, focusX = innerWidth / 2, focusY = innerHeight / 2) {
  if (zoomer) {
    const applied = zoomer(value, focusX, focusY);
    report('shrink', { value: applied });
    return applied;
  }
  if (viewer) {
    viewer.maxShrink = MAX_ZOOM;
    viewer.setShrink(value, focusY, focusX);
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => viewer?.settleShrink(), ZOOM_SETTLE_MS);
    return viewer.shrink;
  }
  const next = Math.min(MAX_ZOOM, Math.max(MIN_FLOW_ZOOM, value));
  if (next === flowZoom) return flowZoom;
  // 보던 자리(세로 비율)를 그대로 둔다.
  const root = document.documentElement;
  const ratio = (scrollY + focusY) / root.scrollHeight;
  flowZoom = next;
  container.style.zoom = next === 1 ? '' : String(next);
  if (next > 1) container.dataset.zoomed = '';
  else delete container.dataset.zoomed;
  scrollTo(scrollX, ratio * root.scrollHeight - focusY);
  report('shrink', { value: next });
  return next;
}

function closeOutlinePanel() {
  relayout(() => outlinePanel.close());
  outlinePanel = null;
  report('outlinePanel', { open: false });
}

/**
 * 문서 자리 폭을 바꾸고(목차 칸을 열고 닫음) 쪽을 새 폭에 맞춘다. 폭이 바뀌면 앞쪽들의 높이도 바뀌므로 보던 자리로 되돌린다.
 * 창 크기가 바뀐 것은 쪽 뷰어가 스스로 맞춘다.
 */
function relayout(change) {
  const place = window.viewer.getSyncPosition();
  change();
  if (viewer && (viewer.mode !== 'scroll' || viewer.fit === 'page')) viewer.render();
  else viewer?.redrawResized?.();
  window.viewer.setSyncPosition(place);
}

/**
 * 발표자 노트 칸: 화면 아래에 높이를 정해 두고 붙인다. 쪽 뷰어는 그만큼 위에서 쪽을 맞추고(setBottomInset),
 * 쪽 번호·빠른 이동 손잡이는 칸 위로 올린다(CSS --notes-height).
 */
function setNotes(visible) {
  if (!notesOf || !viewer || visible === Boolean(notesPanel)) return;
  if (visible) {
    notesPanel = document.createElement('aside');
    notesPanel.className = 'notes-panel';
    document.body.appendChild(notesPanel);
    showNotes();
  } else {
    notesPanel.remove();
    notesPanel = null;
  }
  measureNotes();
}

/** 노트 칸 높이(화면 높이의 30%, 최대 240px)를 다시 재어 쪽 배치에 알린다. 화면을 돌리면 높이가 바뀐다. */
function measureNotes() {
  const height = notesPanel?.offsetHeight ?? 0;
  document.documentElement.style.setProperty('--notes-height', `${height}px`);
  viewer?.setBottomInset(height);
}
addEventListener('resize', () => notesPanel && measureNotes());

/** 지금 보는 쪽(두 쪽씩이면 두 쪽)의 노트를 칸에 채운다. */
function showNotes() {
  if (!notesPanel || !viewer) return;
  const first = viewer.current;
  const indexes = viewer.mode === 'spread' ? [first, first + 1].filter((i) => i < viewer.doc.count) : [first];
  notesPanel.replaceChildren(
    ...indexes.flatMap((index) => {
      const label = document.createElement('h2');
      label.textContent = t.notesTitle(index + 1);
      const body = document.createElement('p');
      const text = notesOf(index)?.trim();
      body.textContent = text || t.notesEmpty;
      body.classList.toggle('empty', !text);
      return [label, body];
    }),
  );
  notesPanel.scrollTop = 0;
}

/**
 * 윈도우 셸(desktop/)은 탭마다 viewer.html을 같은 출처 iframe으로 띄우고 부모 창에 viewerHost를 둔다.
 * 어느 탭의 알림인지 알도록 이 창을 함께 넘긴다(AndroidViewer.report는 인자 하나만 받는다).
 */
function desktopHost() {
  try {
    const host = parent !== window ? parent.viewerHost : null;
    return host ? { report: (payload) => host.report(payload, window) } : null;
  } catch {
    return null; // 다른 출처가 띄운 경우
  }
}

/**
 * PDF를 원본 그대로 인쇄한다(내장 PDF 뷰어). 인쇄 창을 띄웠으면 true. 내장 뷰어가 없거나 원본을 띄우지 못하면 false —
 * 지금 방식(쪽을 다시 그림)으로 인쇄한다. 멈추면 PrintCancelled를 던진다.
 */
async function printPdfOriginal(signal) {
  const { canPrintOriginal, printOriginal } = await import('./print-original.js');
  const { PrintCancelled } = await import('./print.js');
  if (!canPrintOriginal()) return false;
  try {
    const bytes = await pdfPrint.original(signal);
    if (signal.aborted) throw new PrintCancelled();
    return await printOriginal(bytes, { signal, beforePrint: () => report('printOriginal') });
  } catch (error) {
    if (error instanceof PrintCancelled) throw error;
    console.warn('PDF 원본으로 인쇄하지 못해 쪽을 그려 인쇄함:', error);
    return false;
  }
}

function report(event, data = {}) {
  const payload = JSON.stringify({ event, fmt, ...data });
  const host = window.AndroidViewer ?? desktopHost();
  if (host) host.report(payload);
  else console.log('[viewer]', payload);
}

const heap = () => (performance.memory ? { jsHeapUsedBytes: performance.memory.usedJSHeapSize } : {});

/** 문서를 통째로 받지 않고 스스로 읽는 형식(renderers/pdf.js의 구간 읽기) */
const SELF_READING = new Set(['pdf']);
/** 본문 글자가 없어 최후 대안(글자 뽑기)을 건너뛰고 바로 오류 안내를 보이는 형식. 깨진 SVG의 원문이 글자로 보이지 않게. */
const NO_FALLBACK = new Set(['image']);

async function fetchDocument(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`문서를 읽지 못했습니다 (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

/** 읽던 위치를 앱에 알린다. 스크롤 중 너무 자주 쓰지 않게 묶어서 보낸다. */
let positionTimer = null;
let pendingPosition = null;
function reportPosition(position) {
  clearTimeout(positionTimer);
  pendingPosition = position;
  positionTimer = setTimeout(flushPosition, 500);
}

/** 기다리던 위치 알림을 바로 보낸다(문서를 닫거나 앱 화면이 가려지기 직전). */
function flushPosition() {
  clearTimeout(positionTimer);
  if (pendingPosition) report('position', pendingPosition);
  pendingPosition = null;
}

async function open({ fmt: format, src, name = '', mode = 'scroll', fit, page = 0, scroll = 0, notes = false }) {
  if (opened) return;
  opened = true;
  fmt = format;
  const t0 = performance.now();
  let firstPageMs = null;
  const ctx = {
    markFirstPage() {
      if (firstPageMs !== null) return;
      firstPageMs = Math.round(performance.now() - t0);
      report('firstPage', { ms: firstPageMs });
    },
    fmt,
    mode,
    fit,
    /** 이어보기로 열 쪽. 뒤에서 쪽을 나누는 렌더러는 이 쪽까지 먼저 나눈 뒤 보여 준다. */
    startPage: page,
    setViewer(paged) {
      viewer = paged;
      // 이어보기: 렌더러가 첫 화면을 그리기 전에 시작 쪽을 정한다.
      paged.current = Math.max(0, Math.min(page, paged.doc.count - 1));
      paged.onPageChange = (index) => {
        reportPosition({ page: index });
        showNotes();
        // 같은 창의 앱(데스크톱 셸의 나눈 화면 함께 스크롤)이 바로 알 수 있게 창에도 알린다(위치 알림은 묶어서 늦게 간다).
        dispatchEvent(new CustomEvent('viewerpagechange', { detail: index }));
        outlinePanel?.setCurrent(index);
      };
    },
    askPassword(incorrect) {
      report('needsPassword', { incorrect });
      return promptPassword(incorrect);
    },
    /** 쪽 있는 렌더러가 쪽별 글자를 주면, 아직 그리지 않은 쪽까지 검색할 수 있다. */
    setTextSource(source) {
      textSource = source;
    },
    setSearchProvider(provider) {
      searchProvider = provider;
    },
    /** 쪽 뷰어 없이 인쇄용 쪽을 직접 만드는 렌더러(엑셀): printer(root, { onProgress, checkpoint }) → 첫 쪽 크기 */
    setPrinter(fn) {
      printer = fn;
    },
    /**
     * PDF 인쇄 정보: allowed(작성자가 인쇄를 허락함), original() → 원본 그대로 인쇄할 바이트(암호를 푼 사본일 수 있다).
     * signal로 멈출 수 있다.
     */
    setPdfPrint(info) {
      pdfPrint = info;
    },
    /** 확대·축소를 스스로 하는 렌더러(그림). 윈도우 셸의 setZoom이 CSS zoom 대신 이 함수를 부른다. */
    setZoomer(fn) {
      zoomer = fn;
    },
    /** 문서 이름(머리글·바닥글의 &F 등) */
    name,
    /** 목차가 있는 렌더러가 항목을 돌려주는 함수를 준다. 앱은 이 알림을 받으면 '목차' 메뉴를 보인다. */
    setOutline(loader) {
      outlineLoader = loader;
      report('outline');
    },
    setScrollArea(element) {
      scrollArea = element;
    },
    /** 발표 자료가 슬라이드 쇼에 쓸 그리기 함수를 준다. 앱은 이 알림을 받으면 '슬라이드 쇼' 단추를 보인다. */
    setSlideshow(source) {
      slideshowSource = source;
      report('slideshow');
    },
    /** 발표자 노트가 있는 발표 자료가 쪽별 노트를 주는 함수를 준다. 앱은 이 알림을 받으면 '발표자 노트' 메뉴를 보인다. */
    setNotes(source) {
      notesOf = source;
      report('notes');
      if (notes) setNotes(true);
    },
  };
  try {
    const load = RENDERERS[fmt];
    if (!load) throw new Error(`지원하지 않는 형식입니다: ${fmt}`);
    // 스스로 읽는 렌더러(PDF: 큰 문서는 필요한 구간만 읽는다)에는 바이트 대신 주소를 넘긴다.
    // 나머지는 렌더러를 불러오는 동안 문서를 함께 읽는다.
    const selfReading = SELF_READING.has(fmt);
    if (selfReading) Object.assign(ctx, { src, fetchAll: () => fetchDocument(src) });
    let [renderer, bytes] = await Promise.all([load(), selfReading ? null : fetchDocument(src)]);
    if (bytes && (await isEncryptedOoxml(bytes))) {
      bytes = await unlockOoxml(bytes, ctx);
      // 확장자와 실제 형식이 다를 수 있어(암호 문서는 앱이 확장자로 형식을 정한다) 풀린 ZIP의 경로로 다시 정한다.
      const actual = await ooxmlFormat(bytes);
      if (actual && actual !== fmt) {
        fmt = ctx.fmt = actual;
        renderer = await RENDERERS[fmt]();
      }
    }
    if (bytes?.[0] === 0x50 && bytes[1] === 0x4b) {
      const { zipExpandedSize } = await import('./containers.js');
      const expanded = zipExpandedSize(bytes);
      if (expanded > MAX_EXPANDED_BYTES) throw new TooLargeError(`압축을 풀면 ${expanded}바이트`);
    }
    const loadMs = Math.round(performance.now() - t0);
    const size = bytes?.length; // 워커로 넘기면 bytes가 비워지므로 미리 잰다.
    const result = (await renderer.render(bytes, container, ctx)) ?? {};
    ctx.markFirstPage();
    if (!viewer) restoreScroll(scroll);
    // 쪽 없는 문서는 그려진 제목으로 목차를 만든다(제목이 있을 때만).
    if (!outlineLoader && container.querySelector('h1, h2, h3, h4')) {
      ctx.setOutline(async () => (await import('./outline.js')).headingOutline(container));
    }
    report('done', {
      loadMs,
      firstPageMs,
      totalMs: Math.round(performance.now() - t0),
      pages: result.pages ?? null,
      bytes: size ?? result.bytes ?? null,
      ...heap(),
      ...(result.extra ?? {}),
    });
    // 뒤에서 쪽을 나누는 문서(doc·docx): 다 나눈 시각과 쪽 수(측정용)
    viewer?.doc.paginated?.then(() => report('paginated', { pages: viewer?.doc.count ?? null, ms: Math.round(performance.now() - t0), ...heap() }));
  } catch (error) {
    // 암호 입력을 취소했거나 너무 큰 문서면 대안 없이 안내만 한다. 그 밖의 실패는 본문 글자라도 보여 준다(최후 대안).
    const cancelled = error?.message === PASSWORD_CANCELLED;
    const tooLarge = error instanceof TooLargeError || error?.tooLarge === true;
    const fallback = cancelled ? 'cancelled' : tooLarge ? 'tooLarge' : NO_FALLBACK.has(fmt) ? 'failed' : await showFallback(src).catch(() => 'failed');
    report('error', { message: String(error?.message ?? error), stack: String(error?.stack ?? '').slice(0, 1000), fallback });
    if (fallback === 'text') return;
    status.dataset.kind = 'error';
    status.textContent = { cancelled: t.passwordRequired, encrypted: t.encryptedUnsupported, tooLarge: fmt === 'image' ? t.tooLargeImage : t.tooLargeExpanded }[fallback] ?? t.renderFailed;
  }
}

/**
 * 렌더러가 실패한 문서의 본문 글자를 뽑아 보여 준다. 렌더러가 워커로 넘긴 바이트는 비어 있으므로 다시 받는다.
 * @returns {'text' | 'encrypted' | 'empty'}
 */
async function showFallback(src) {
  // 실패한 렌더러가 남긴 쪽 뷰어 부품(쪽 번호·빠른 이동 손잡이·임시 그리기 영역)을 걷어 낸다.
  viewer = null;
  printer = null;
  pdfPrint = null;
  document.querySelectorAll('.page-indicator, .scrubber, .offscreen').forEach((el) => el.remove());
  const [{ extractFallback, renderFallback }, bytes] = await Promise.all([import('./fallback.js'), fetchDocument(src)]);
  const extracted = await extractFallback(bytes);
  if (extracted?.encrypted) return 'encrypted';
  return extracted && renderFallback(extracted, container) ? 'text' : 'empty';
}

/** CFB 안에 EncryptedPackage가 있으면 암호 걸린 docx·xlsx·pptx다. */
async function isEncryptedOoxml(bytes) {
  if (bytes.length < 512 || !CFB_MAGIC.every((b, i) => bytes[i] === b)) return false;
  const { readCompound } = await import('./containers.js');
  try {
    return readCompound(bytes).has('EncryptedPackage');
  } catch {
    return false; // CFB가 깨졌으면 렌더러와 최후 대안이 처리한다.
  }
}

/** 암호를 물어 워커에서 푼다. 틀리면 다시 묻고, 취소하면 PASSWORD_CANCELLED로 끝난다. */
async function unlockOoxml(bytes, ctx) {
  const worker = new Worker(new URL('./workers/decrypt-worker.js', import.meta.url), { type: 'module' });
  try {
    const request = connect(worker);
    await request({ type: 'open', bytes: bytes.slice().buffer }, 'opened');
    for (let incorrect = false; ; incorrect = true) {
      const password = await ctx.askPassword(incorrect);
      status.textContent = t.unlocking;
      const reply = await request({ type: 'decrypt', password }, 'decrypted');
      status.textContent = '';
      if (reply.zip) return new Uint8Array(reply.zip);
    }
  } finally {
    status.textContent = '';
    worker.terminate();
  }
}

async function ooxmlFormat(bytes) {
  const { readZip } = await import('./containers.js');
  const zip = readZip(bytes);
  if (zip.has('word/document.xml')) return 'docx';
  if (zip.has('xl/workbook.xml')) return 'xlsx';
  if (zip.has('ppt/presentation.xml')) return 'pptx';
  return null;
}

/** 쪽 구분이 없는 문서(doc·마크다운·엑셀)는 스크롤 비율로 이어본다. */
function restoreScroll(ratio) {
  const max = () => document.documentElement.scrollHeight - innerHeight;
  if (ratio > 0) scrollTo(0, ratio * max());
  addEventListener('scroll', () => max() > 0 && reportPosition({ scroll: Math.min(1, scrollY / max()) }), { passive: true });
}

/**
 * 문서를 한 번 탭하면 앱이 상단바를 숨기거나 다시 보인다(읽기 모드).
 * 쪽 넘기기(가장자리 탭), 화면 위 버튼·시트, 글자 선택 중인 경우는 제외한다.
 * 손가락으로 확대했거나 줄였을 때 두 번 탭하면 앱이 처음 크기로 되돌린다('원래 크기' 버튼과 같다).
 * 그때만 한 번 탭을 DOUBLE_TAP_MS 미뤄 두 번째 탭을 기다리고, 처음 크기에서의 탭은 바로 알린다.
 */
function bindChromeToggle() {
  let start = null;
  /** 두 번째 탭을 기다리는 첫 탭 { x, y, timer } */
  let pending = null;
  // 앱이 '원래 크기' 버튼을 띄우는 기준(ViewerActivity: 줄임 0.99 미만)과 맞춘다.
  const zoomed = () => (visualViewport?.scale ?? 1) > 1.01 || Math.abs((viewer?.shrink ?? 1) - 1) > 0.01;
  addEventListener(
    'touchstart',
    (e) => {
      const touch = e.touches.length === 1 ? e.touches[0] : null;
      // 화면 위 부품(검색 막대·시트·입력칸·버튼)을 누른 것은 문서 탭이 아니다.
      const onUi =
        e.target instanceof Element && e.target.closest('.scrubber, .page-indicator, .notes-panel, .sheet-backdrop, .sheet-tabs, .search-bar, a, button, input, textarea, select');
      start = touch && !onUi ? { x: touch.clientX, y: touch.clientY, t: performance.now() } : null;
    },
    { passive: true },
  );
  addEventListener(
    'touchend',
    (e) => {
      const touch = e.changedTouches[0];
      if (!start || !touch || e.touches.length > 0) return;
      const tap = performance.now() - start.t < 400 && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) < 10;
      start = null;
      if (!tap) return;
      const { clientX: x, clientY: y } = touch;
      // 같은 탭을 쪽 뷰어가 쪽 넘기기로 썼는지는 모든 처리기가 끝난 뒤에 확인한다.
      setTimeout(() => {
        if (getSelection()?.toString()) return;
        if (PagedViewer.flippedBy === e) return;
        const first = pending;
        pending = null;
        if (first) clearTimeout(first.timer);
        if (first && Math.hypot(x - first.x, y - first.y) < DOUBLE_TAP_PX) return report('resetZoom');
        if (first) report('toggleChrome'); // 멀리 떨어진 탭: 기다리던 첫 탭은 한 번 탭으로 확정한다
        if (!zoomed()) return report('toggleChrome');
        const timer = setTimeout(() => {
          pending = null;
          report('toggleChrome');
        }, DOUBLE_TAP_MS);
        pending = { x, y, timer };
      }, 0);
    },
    { passive: true },
  );
}

/** 암호 입력 시트. 확인하면 암호를, 취소하면 reject한다. */
async function promptPassword(incorrect) {
  const value = await openSheet({
    title: t.passwordTitle,
    message: incorrect ? t.passwordWrong : t.passwordPrompt,
    inputType: 'password',
    confirmLabel: t.ok,
    cancelLabel: t.cancel,
  });
  if (value === null) throw new Error(PASSWORD_CANCELLED);
  return value;
}

bindChromeToggle();
// 시트·검색 막대가 입력칸을 열면 앱에 알려 키보드를 띄운다. 웹에서 초점을 줘도 사용자 탭이 아니면
// Android가 키보드를 띄우지 않고, 웹뷰가 아직 초점이 없으면 focus 이벤트조차 오지 않아 직접 알린다.
addEventListener('viewerinputopen', () => report('inputFocused'));
addEventListener('viewershrink', (e) => report('shrink', { value: e.detail }));
const params = new URLSearchParams(location.search);
if (params.get('fmt')) {
  open({
    fmt: params.get('fmt'),
    src: params.get('src'),
    name: params.get('name') ?? '',
    mode: params.get('mode') ?? 'scroll',
    fit: params.get('fit') ?? undefined,
    page: Number(params.get('page') ?? 0),
    scroll: Number(params.get('scroll') ?? 0),
  });
}
