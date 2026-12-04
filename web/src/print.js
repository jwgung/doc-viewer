// 인쇄·PDF로 저장. 화면에는 보이는 근처 쪽만 그려 두므로, 인쇄할 때는 모든 쪽을 인쇄용 층에 따로 그린다.
// 앱이 window.viewer.preparePrint()를 부르면 다 그린 뒤 'printReady'를 알리고, 앱이 WebView 인쇄를 시작한다.
// 인쇄가 끝나면 앱이 finishPrint()를 불러 인쇄용 층을 걷어 낸다. 쪽 없는 문서는 화면의 문서를 그대로 인쇄한다.
// 뒤에서 쪽을 나누는 문서(doc·docx)는 다 나눈 뒤에 그린다.
// 쪽 수 상한은 두지 않는다(오피스처럼 긴 문서도 인쇄한다). 대신 쪽마다 진행을 알리고(onProgress), 취소(signal)를 받는다.
// 렌더러가 인쇄용으로 가볍게 그리는 printInto(index, el)를 주면 renderInto 대신 그것을 쓴다(PDF·긴 HWP는 압축 비트맵).

/** 긴 문서를 비트맵으로 인쇄할 때의 해상도(dpi). 글자가 읽기 좋게 또렷하면서 쪽당 수백 KB로 압축된다. */
const PRINT_DPI = 200;
/** 인쇄용 캔버스 픽셀 수 상한. 쪽 크기를 터무니없이 크게 적은 문서도 캔버스를 만들 수 있게 이보다 크면 해상도를 낮춘다(화면용 pdf.js와 같은 값). */
const MAX_PRINT_PIXELS = 2 ** 24;
/** 이만큼(ms)마다 한 번씩만 진행을 알린다(쪽이 가벼우면 수천 번 알리게 된다). */
const PROGRESS_MS = 100;
/** 이만큼(ms) 그렸으면 한 번 쉬어 취소 누름·진행 표시가 처리되게 한다. */
const PRINT_SLICE_MS = 50;

/** 취소했을 때 preparePrint가 던지는 오류 */
export class PrintCancelled extends Error {
  constructor() {
    super('print cancelled');
    this.name = 'PrintCancelled';
  }
}

/**
 * 인쇄용 쪽 el에 비트맵 그림을 넣는다. draw(ctx, scale)가 CSS 픽셀(96dpi) 크기 width×height 쪽을 scale배로 그린다.
 * 캔버스는 JPEG로 압축해 <img>로 넣고 바로 놓아준다(캔버스를 쪽마다 남기면 A4 한 쪽에 수 MB). 주소는 finishPrint가 놓는다.
 */
export async function placePrintImage(el, draw, width, height) {
  const scale = Math.min(PRINT_DPI / 96, Math.sqrt(MAX_PRINT_PIXELS / Math.max(1, width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  try {
    await draw(g, scale);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) {
      console.warn('인쇄용 쪽 그림을 만들지 못해 빈 쪽으로 둡니다:', width, height);
      return;
    }
    const img = document.createElement('img');
    img.src = URL.createObjectURL(blob);
    img.dataset.printUrl = '';
    img.alt = '';
    img.className = 'print-image';
    el.replaceChildren(img);
    // 다 받을 때까지만 기다린다. decode()로 미리 풀면 쪽마다 비트맵이 메모리에 남는다.
    await new Promise((resolve) => {
      img.onload = img.onerror = resolve;
    });
  } finally {
    canvas.width = canvas.height = 0; // 캔버스 메모리를 바로 놓는다
  }
}

/** 진행 알림을 PROGRESS_MS 간격으로 줄인다. 처음(0쪽)과 마지막 쪽은 늘 알린다. */
export function throttleProgress(onProgress) {
  let last = 0;
  return (done, total) => {
    const now = performance.now();
    if (done !== 0 && done !== total && now - last < PROGRESS_MS) return;
    last = now;
    onProgress?.(done, total);
  };
}

/** 쪽 사이마다 부른다. PRINT_SLICE_MS가 지났으면 한 번 쉬고, 취소했으면 PrintCancelled를 던진다. */
export function checkpoints(signal) {
  let last = performance.now();
  return async () => {
    if (performance.now() - last >= PRINT_SLICE_MS) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      last = performance.now();
    }
    if (signal?.aborted) throw new PrintCancelled();
  };
}

/**
 * 앱이 PDF를 직접 만드는 인쇄(안드로이드). 렌더러가 주는 쪽 SVG(doc.pdfSvg)를 차례로 앱의 sink(AndroidPdf)에 넘기면
 * 앱이 벡터 PDF로 그린다. WebView 인쇄는 모든 쪽을 DOM에 올려야 해서 긴 문서에서 느리고 메모리가 모자라다.
 * 이 길은 쪽을 하나씩만 들고, 앱이 앞 쪽을 그리는 동안 다음 쪽 SVG를 만든다. sink.page는 앱이 받을 자리가 날 때까지
 * 기다리므로 몇 쪽이든 메모리가 일정하다.
 * sink: begin(), page(svg), end() → 성공이면 true, abort()
 */
export async function exportPdf(viewer, sink, { onProgress, signal } = {}) {
  const progress = throttleProgress(onProgress);
  // 인쇄용 층 그리기와 같이 틈틈이 쉬어 취소·진행 알림이 처리되게 하고, 취소했으면 멈춘다.
  const checkpoint = checkpoints(signal);
  const total = viewer.doc.count;
  const svgOf = viewer.doc.pdfSvg;
  let next = null;
  sink.begin();
  try {
    progress(0, total);
    next = svgOf(0);
    for (let index = 0; index < total; index++) {
      const svg = await next;
      next = index + 1 < total ? svgOf(index + 1) : null;
      await checkpoint();
      sink.page(svg);
      progress(index + 1, total);
    }
    if (!sink.end()) throw new Error('앱이 PDF를 만들지 못함');
  } catch (error) {
    next?.catch(() => {});
    sink.abort();
    throw error;
  }
}

/**
 * @param {object} options
 * @param {(done: number, total: number) => void} [options.onProgress] 쪽을 하나 그릴 때마다
 * @param {AbortSignal} [options.signal] 취소
 * @returns {Promise<{width: number, height: number} | null>} 첫 쪽 크기(앱이 용지 방향을 고르는 데 쓴다)
 */
export async function preparePrint(viewer, printer = null, { onProgress, signal } = {}) {
  finishPrint(null);
  const progress = throttleProgress(onProgress);
  const checkpoint = checkpoints(signal);
  // 쪽 뷰어 없이 인쇄용 쪽을 직접 만드는 렌더러(엑셀)
  if (printer) {
    const root = openRoot();
    try {
      return await printer(root, { onProgress: progress, checkpoint });
    } catch (error) {
      finishPrint(null);
      throw error;
    }
  }
  await viewer?.doc.paginated;
  if (signal?.aborted) throw new PrintCancelled();
  if (!viewer) {
    document.body.classList.add('printing');
    return null;
  }
  const root = openRoot();
  const draw = viewer.doc.printInto ?? viewer.doc.renderInto;
  const total = viewer.doc.count;
  let first = null;
  try {
    progress(0, total);
    for (let index = 0; index < total; index++) {
      const size = viewer.doc.measure?.(index) ?? viewer.doc.sizes[index];
      first ??= size;
      const page = document.createElement('div');
      page.className = 'page print-page';
      setPrintRatio(page, size.width, size.height);
      root.appendChild(page);
      await draw(index, page);
      progress(index + 1, total);
      await checkpoint();
    }
  } catch (error) {
    finishPrint(viewer);
    throw error;
  }
  return first;
}

/** 인쇄용 쪽의 가로세로 비율. 인쇄할 때 용지에 맞춰 키우는 데 쓴다(viewer.css .print-page). */
export function setPrintRatio(page, width, height) {
  page.style.aspectRatio = `${width} / ${height}`;
  page.style.setProperty('--ratio', String(width / height));
}

function openRoot() {
  document.body.classList.add('printing');
  const root = document.createElement('div');
  root.className = 'print-root';
  document.body.appendChild(root);
  return root;
}

/** 인쇄용 층을 걷어 낸다. 쪽 요소를 옮겨 다는 렌더러(docx)가 있으므로 화면의 쪽을 다시 그린다. */
export function finishPrint(viewer) {
  const root = document.querySelector('.print-root');
  document.body.classList.remove('printing');
  if (!root) return;
  // 인쇄용으로 만든 그림 주소(printInto가 data-print-url로 표시)만 놓아준다. 화면과 함께 쓰는 주소(엑셀 그림)는 둔다.
  for (const img of root.querySelectorAll('img[data-print-url]')) URL.revokeObjectURL(img.src);
  root.remove();
  viewer?.render();
}
