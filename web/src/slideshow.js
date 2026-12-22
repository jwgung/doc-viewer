// 슬라이드 쇼: 화면 전체에 슬라이드를 한 장씩 띄운다. 애니메이션이 있는 슬라이드는 누를 때마다 다음 단계(같이 나오는 묶음)를 보인다.
// 단계는 슬라이드를 다시 그려 보인다(나올 요소를 숨겼다가 드러낸다). 움직임 효과는 흉내 내지 않고 새 화면을 짧게 겹쳐 바꾼다.
// 조작: 다음 → · ↓ · Space · Enter · PageDown · N · 누르기 · 휠 아래, 이전 ← · ↑ · Backspace · PageUp · P · 휠 위,
// 처음·끝 Home · End, 끝내기 Esc. 마지막 슬라이드 뒤에는 검은 화면을 한 번 보이고, 한 번 더 넘기면 끝난다.
import { t } from './strings.js';

/** 겹쳐 바꾸는 시간(ms) */
const FADE_MS = 180;
/** 마우스를 이만큼 움직이지 않으면 포인터를 숨긴다(ms). */
const HIDE_CURSOR_MS = 2000;
/** 휠 한 번으로 여러 장 넘어가지 않게 이 사이에 온 휠은 무시한다(ms). */
const WHEEL_GAP_MS = 350;

/**
 * @param {object} options
 * @param {number} options.count 슬라이드 수
 * @param {{ width: number, height: number }} options.size 슬라이드 크기(비율만 쓴다)
 * @param {(index: number) => number} options.steps 슬라이드의 애니메이션 단계 수(0이면 한 번에 다 보인다)
 * @param {(index: number, step: number, el: HTMLElement) => void} options.render step번째 단계 직전 모습을 el에 그린다(step === steps면 다 보인 모습)
 * @param {number} [options.start] 시작 슬라이드
 * @param {(index: number) => void} [options.onEnd] 끝났을 때(마지막으로 본 슬라이드)
 */
export function startSlideshow({ count, size, steps, render, start = 0, onEnd }) {
  const root = document.createElement('div');
  root.className = 'slideshow';
  root.tabIndex = -1;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', t.slideshow);
  document.body.appendChild(root);
  document.body.classList.add('presenting');

  let index = Math.max(0, Math.min(start, count - 1));
  let step = 0;
  let ended = false; // 마지막 뒤 검은 화면
  let current = null;
  let lastWheel = 0;
  let cursorTimer = null;

  function layout(el) {
    const scale = Math.min(innerWidth / size.width, innerHeight / size.height);
    el.style.width = `${size.width * scale}px`;
    el.style.height = `${size.height * scale}px`;
  }

  function show(fade = true) {
    const next = document.createElement('div');
    next.className = 'slideshow-slide';
    if (ended) {
      next.classList.add('slideshow-end');
      next.textContent = t.slideshowEnd;
    } else {
      layout(next);
      render(index, step, next);
    }
    const old = current;
    current = next;
    root.appendChild(next);
    if (old && fade) {
      next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' }).finished.then(() => old.remove(), () => old.remove());
    } else old?.remove();
    root.dataset.slide = String(index);
    root.dataset.step = String(step);
  }

  function forward() {
    if (ended) return stop();
    if (step < steps(index)) step++;
    else if (index < count - 1) {
      index++;
      step = 0;
    } else ended = true;
    show();
  }

  function back() {
    if (ended) ended = false;
    else if (step > 0) step--;
    else if (index > 0) {
      index--;
      step = steps(index); // 앞 슬라이드는 다 보인 모습으로 돌아간다
    } else return;
    show();
  }

  function goTo(target, atEnd = false) {
    ended = false;
    index = Math.max(0, Math.min(target, count - 1));
    step = atEnd ? steps(index) : 0;
    show();
  }

  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(key)) forward();
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(key)) back();
    else if (key === 'Home') goTo(0);
    else if (key === 'End') goTo(count - 1, true);
    else if (key === 'Escape') stop();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function onWheel(e) {
    if (e.ctrlKey) return;
    e.preventDefault();
    const now = performance.now();
    if (now - lastWheel < WHEEL_GAP_MS || Math.abs(e.deltaY) < 1) return;
    lastWheel = now;
    if (e.deltaY > 0) forward();
    else back();
  }

  function onClick(e) {
    // 동영상·소리 재생 단추와 재생기는 그대로 둔다.
    if (e.target instanceof Element && e.target.closest('[data-media], .media-player, video, audio, button')) return;
    if (e.button === 0) forward();
  }

  function onContextMenu(e) {
    e.preventDefault();
    back();
  }

  function onMove() {
    root.classList.remove('hide-cursor');
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(() => root.classList.add('hide-cursor'), HIDE_CURSOR_MS);
  }

  const onResize = () => current && !ended && layout(current);

  function stop() {
    if (!root.isConnected) return;
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onResize);
    clearTimeout(cursorTimer);
    root.remove();
    document.body.classList.remove('presenting');
    onEnd?.(index);
  }

  addEventListener('keydown', onKey, true);
  addEventListener('resize', onResize);
  root.addEventListener('wheel', onWheel, { passive: false });
  root.addEventListener('click', onClick);
  root.addEventListener('contextmenu', onContextMenu);
  root.addEventListener('pointermove', onMove);
  show(false);
  onMove();
  root.focus();
  return { stop, forward, back, goTo, state: () => ({ index, step, ended }) };
}
