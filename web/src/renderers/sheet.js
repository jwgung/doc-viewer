// 스프레드시트(xls·xlsx·csv) 렌더러. 파싱은 워커가 하고, 화면은 보이는 행·열만 그리는 가상 스크롤 표다.
import './sheet.css';
import { t } from '../strings.js';
import { connect } from '../worker-client.js';
import { SheetGrid } from './sheet-grid.js';

const THUMB_PX = 44;

export async function render(bytes, container, ctx) {
  const worker = new Worker(new URL('../workers/sheet-worker.js', import.meta.url), { type: 'module' });
  const request = connect(worker);
  const opened = await request({ type: 'open', fmt: ctx.fmt, bytes: bytes.buffer }, 'opened', [bytes.buffer]);
  addEventListener('pagehide', () => worker.terminate(), { once: true });

  container.classList.add('sheet-doc');
  const tabs = document.createElement('nav');
  tabs.className = 'sheet-tabs';
  const body = document.createElement('div');
  body.className = 'sheet-body';
  const note = document.createElement('p');
  note.className = 'sheet-note';
  container.append(tabs, body, note);

  let requestId = 0;
  const scrubber = new Scrubber(body);
  const grid = new SheetGrid(body, {
    fetchBlock: (sheet, block) => request({ type: 'rows', index: ++requestId, sheet, block }, 'rows'),
    onScroll: () => scrubber.follow(),
  });
  scrubber.grid = grid;
  // 표만 확대한다. 탭과 안내 문구는 앱 UI이므로 원래 크기를 유지한다.
  let sheetZoom = 1;
  ctx.setZoomer((value, focusX, focusY) => {
    const next = Math.min(4, Math.max(0.5, value));
    if (next === sheetZoom) return next;
    const rect = body.getBoundingClientRect();
    const x = Math.min(rect.width, Math.max(0, focusX - rect.left));
    const y = Math.min(rect.height, Math.max(0, focusY - rect.top));
    const contentX = body.scrollLeft + x / sheetZoom;
    const contentY = body.scrollTop + y / sheetZoom;
    body.style.zoom = next === 1 ? '' : String(next);
    sheetZoom = next;
    if (grid.meta) {
      grid.layout();
      body.scrollLeft = contentX - x / next;
      body.scrollTop = contentY - y / next;
      grid.render(true);
      scrubber.reset();
    }
    return next;
  });

  // 숨긴 시트는 엑셀처럼 탭에 두지 않는다(전부 숨겨져 있으면 모두 보인다).
  const all = opened.sheets.map((sheet, index) => ({ ...sheet, index }));
  const list = all.some((s) => !s.hidden) ? all.filter((s) => !s.hidden) : all;
  tabs.hidden = list.length < 2;
  // current: 표에 보이는 시트, wanted: 마지막으로 고른 시트. 시트 내용과 차트 렌더러를 기다리는 동안 다른 탭을 누를 수 있어,
  // 늦게 도착한 앞 시트가 나중에 고른 시트를 덮지 않게 그릴 때마다 wanted와 맞는지 본다.
  let current = -1;
  let wanted = -1;
  const highlight = (index) =>
    tabs.querySelectorAll('button').forEach((button) => button.setAttribute('aria-selected', String(Number(button.dataset.index) === index)));
  const show = async (index, payload) => {
    const meta = payload.meta;
    // 차트·도형은 슬라이드 렌더러의 차트·도형 코드로 그린다. 그런 시트를 처음 열 때만 불러온다.
    if (!grid.renderChart && payload.media?.some((m) => m?.type === 'chart' || m?.type === 'shapes')) {
      try {
        const drawing = await import('@web-ppt/core/chart');
        grid.renderChart = drawing.chartToSvg;
        grid.renderShapes = drawing.shapesToSvg;
      } catch (error) {
        console.warn('[sheet] chart renderer unavailable', error);
      }
    }
    if (wanted !== index) return;
    current = index;
    if (!grid.renderChartEx && payload.media?.some((m) => m?.type === 'chartex')) {
      grid.renderChartEx = (await import('../spreadsheet/chartex.js')).chartExToSvg;
    }
    note.textContent =
      meta.kind !== 'sheet' && !meta.pictures.length
        ? t.chartSheet
        : meta.truncatedRow >= 0
          ? t.rowsLimited(meta.truncatedRow.toLocaleString(), meta.totalRows.toLocaleString())
          : '';
    await grid.show(index, payload);
    scrubber.reset();
  };
  const select = async (index) => {
    wanted = index;
    highlight(index);
    if (index === current) return;
    const reply = await request({ type: 'sheet', index }, 'sheet');
    if (wanted === index) await show(index, reply);
  };
  for (const sheet of list) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = sheet.name;
    button.dataset.index = String(sheet.index);
    button.addEventListener('click', () => select(sheet.index));
    tabs.appendChild(button);
  }
  // 문서 안 검색: 표는 보이는 칸만 그리므로 워커가 모든 칸의 표시 문자열에서 찾고, 결과 칸으로 스크롤해 표시한다.
  ctx.setSearchProvider({
    async find(query) {
      const reply = await request({ type: 'search', index: ++requestId, sheet: Math.max(0, current), query }, 'found');
      const hits = [];
      for (let i = 0; i < reply.hits.length; i += 3) hits.push({ sheet: reply.hits[i], row: reply.hits[i + 1], col: reply.hits[i + 2] });
      return hits;
    },
    async show(hit) {
      await select(hit.sheet);
      tabs.querySelector(`[data-index="${hit.sheet}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      grid.reveal(hit.row, hit.col);
    },
    clear: () => grid.clearFound(),
    /** 폴더 검색: 숨기지 않은 시트마다 모든 칸의 표시 문자열 { label: 시트 이름, sheet, text } */
    async texts() {
      const reply = await request({ type: 'text', index: ++requestId }, 'text');
      return reply.sheets.map(({ sheet, text }) => ({ label: all.find((s) => s.index === sheet)?.name ?? '', sheet, text }));
    },
  });
  wanted = opened.initial;
  highlight(opened.initial);
  // 인쇄·PDF로 저장: 지금 보는 시트를 파일의 인쇄 설정대로 쪽으로 나눈다.
  ctx.setPrinter(async (root, options) => {
    const { buildSheetPrint } = await import('./sheet-print.js');
    const sheetName = all.find((s) => s.index === current)?.name ?? '';
    return buildSheetPrint(grid, root, { ...options, file: ctx.name, sheetName });
  });
  await show(opened.initial, opened.sheet);
  tabs.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  ctx.markFirstPage();
  return {
    pages: list.length,
    extra: { reader: opened.reader, parseMs: opened.parseMs, rows: opened.sheet.meta.rowCount, cells: opened.sheet.meta.cellCount },
  };
}

/** 오른쪽 가장자리의 빠른 이동 손잡이. 행이 많을 때만 보이고, 끄는 동안 맨 위 행 번호를 띄운다. */
class Scrubber {
  constructor(body) {
    this.body = body;
    this.track = document.createElement('div');
    this.track.className = 'scrubber sheet-scrubber';
    this.thumb = document.createElement('div');
    this.thumb.className = 'scrubber-thumb';
    this.bubble = document.createElement('div');
    this.bubble.className = 'scrubber-bubble';
    this.track.append(this.thumb, this.bubble);
    this.track.hidden = true;
    document.body.appendChild(this.track);
    let dragging = false;
    const move = (y) => {
      const rect = this.track.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (y - rect.top - THUMB_PX / 2) / (rect.height - THUMB_PX)));
      body.scrollTop = ratio * (body.scrollHeight - body.clientHeight);
      this.place(ratio);
    };
    this.track.addEventListener('pointerdown', (e) => {
      dragging = true;
      this.track.setPointerCapture(e.pointerId);
      this.track.classList.add('active');
      move(e.clientY);
    });
    this.track.addEventListener('pointermove', (e) => dragging && move(e.clientY));
    const end = () => {
      dragging = false;
      this.track.classList.remove('active');
    };
    this.track.addEventListener('pointerup', end);
    this.track.addEventListener('pointercancel', end);
    this.dragging = () => dragging;
  }

  reset() {
    const rect = this.body.getBoundingClientRect();
    this.track.style.top = `${rect.top + 24}px`;
    this.track.hidden = this.body.scrollHeight < this.body.clientHeight * 4;
    this.follow();
  }

  follow() {
    if (this.track.hidden) return;
    const range = this.body.scrollHeight - this.body.clientHeight;
    if (!this.dragging()) this.place(range > 0 ? this.body.scrollTop / range : 0);
    this.bubble.textContent = String((this.grid?.topRow() ?? 0) + 1);
  }

  place(ratio) {
    const top = `calc(${ratio} * (100% - ${THUMB_PX}px))`;
    this.thumb.style.top = top;
    this.bubble.style.top = top;
  }
}
