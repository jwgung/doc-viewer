// PDF 원본 그대로 인쇄: 쪽을 다시 그리지 않고 원본 PDF를 숨은 iframe에 띄워 WebView 내장 PDF 뷰어로 인쇄한다.
// 쪽 수와 상관없이 인쇄 창이 바로 뜬다(다시 그리면 2000쪽에 2분 넘게 걸렸다). 내장 PDF 뷰어가 없거나 띄우지 못하면
// printOriginal이 false를 돌려주고, 부르는 쪽이 지금 방식(print.js preparePrint)으로 인쇄한다.
import { PrintCancelled } from './print.js';

// 원본을 띄운 iframe이 이 시간 안에 열리지 않으면 지금 방식으로 인쇄한다.
const LOAD_TIMEOUT_MS = 15000;

/** 지금 인쇄 창에 넘긴 원본 { frame, url }. 인쇄 창이 닫히거나(afterprint) 다음 인쇄·화면을 닫을 때 버린다. */
let current = null;

/** 이 WebView에 내장 PDF 뷰어가 있다. 없으면 blob PDF를 띄울 때 보여 주지 않고 내려받기로 넘긴다. */
export function canPrintOriginal() {
  return navigator.pdfViewerEnabled === true;
}

/**
 * 암호 걸린 PDF(bytes)를 password로 풀어 암호 없는 사본을 돌려준다. 워커(qpdf)에서 메모리 안에서만 푼다.
 * signal로 멈추면 워커를 끝내고 PrintCancelled를 던진다.
 */
export function decryptPdf(bytes, password, signal) {
  const worker = new Worker(new URL('./workers/qpdf-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const stop = () => {
      worker.terminate();
      reject(new PrintCancelled());
    };
    signal?.addEventListener('abort', stop, { once: true });
    const settle = (fn) => (value) => {
      signal?.removeEventListener('abort', stop);
      worker.terminate();
      fn(value);
    };
    worker.onmessage = ({ data }) =>
      data.type === 'decrypted' ? settle(resolve)(new Uint8Array(data.bytes)) : settle(reject)(new Error(data.message));
    worker.onerror = (event) => settle(reject)(new Error(event.message));
    worker.postMessage({ bytes, password });
  });
}

/**
 * 원본 PDF(bytes)를 숨은 iframe에 띄우고 그 창을 인쇄한다. 인쇄 창을 띄우기 직전에 beforePrint()를 부른다.
 * 띄우지 못하면 false. signal로 멈추면 PrintCancelled를 던진다.
 */
export async function printOriginal(bytes, { signal, beforePrint } = {}) {
  finishOriginal();
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const frame = document.createElement('iframe');
  frame.className = 'print-original';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  current = { frame, url };
  let timer;
  let onAbort;
  const loaded = new Promise((resolve) => {
    frame.onload = () => resolve(true);
    timer = setTimeout(() => resolve(false), LOAD_TIMEOUT_MS);
    onAbort = () => resolve(false);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  frame.src = url;
  document.body.appendChild(frame);
  const ok = await loaded;
  clearTimeout(timer);
  signal?.removeEventListener('abort', onAbort);
  if (signal?.aborted) {
    finishOriginal();
    throw new PrintCancelled();
  }
  if (!ok || current?.frame !== frame) {
    finishOriginal();
    return false;
  }
  // 띄운 창에 손댈 수 없으면(뷰어 대신 다른 출처의 오류 쪽이 뜸 등) 원본 인쇄를 포기한다.
  const win = frame.contentWindow;
  try {
    win.addEventListener('afterprint', () => current?.frame === frame && finishOriginal(), { once: true });
  } catch {
    finishOriginal();
    return false;
  }
  beforePrint?.();
  win.focus();
  win.print();
  return true;
}

/** 원본을 띄운 iframe과 그 사본(암호를 푼 것일 수 있다)을 버린다. */
function finishOriginal() {
  if (!current) return;
  current.frame.remove();
  URL.revokeObjectURL(current.url);
  current = null;
}

addEventListener('pagehide', finishOriginal);
