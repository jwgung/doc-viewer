// 윈도우 셸: 상단바, 왼쪽 폴더 탐색기, 문서 탭. 탭마다 iframe으로 viewer.html(웹 렌더러)을 띄우고 window.viewer API로만 부른다.
// 문서 파일은 Rust가 탭 번호를 붙여 doc 스킴으로 내준다(src-tauri/src/main.rs).
import { createFolderSearch } from './folder-search.js';
import { EXTENSIONS, defaultSettings, formatOf, isPaged, settingsGroup } from './formats.js';
import { fileIcon, folderIcon, lineIcon } from './icons.js';

const STRINGS = {
  ko: {
    openFolder: '폴더 열기',
    openFile: '파일 열기',
    openMenu: '파일·폴더 열기',
    favoriteTitle: '즐겨찾기',
    favoriteHint: '문서 이름 옆의 별을 누르면 여기에 표시됩니다.',
    recentTitle: '최근 문서',
    explorerTabs: '탐색기 보기',
    folderTab: '폴더',
    recentTab: '즐겨찾기·최근',
    recentHint: '문서를 열면 여기에 표시됩니다.',
    changeFolder: '다른 폴더 열기 (Ctrl+O)',
    favoriteAdd: '즐겨찾기에 추가',
    favoriteRemove: '즐겨찾기에서 빼기',
    recentForget: '목록에서 지우기',
    recentMissing: '파일을 찾을 수 없습니다(옮겼거나 지웠습니다).',
    toggleExplorer: '폴더 탐색기 보이기·숨기기',
    folderHint: '폴더를 열면 그 안의 문서를 여기서 골라 볼 수 있습니다.',
    viewMode: '보기 방식',
    viewModeScroll: '연속 스크롤',
    viewModePage: '한 쪽씩',
    viewModeSpread: '두 쪽씩',
    opening: '여는 중…',
    fit: '맞춤',
    fitWidth: '화면 가득',
    fitPage: '용지 맞춤',
    search: '찾기 (Ctrl+F)',
    outline: '목차',
    notes: '발표자 노트',
    slideshow: '슬라이드 쇼 (F5, 지금 슬라이드부터 Shift+F5)',
    syncScroll: '나눈 화면 함께 스크롤',
    print: '인쇄 (Ctrl+P)',
    zoom: '확대·축소',
    zoomIn: '확대 (Ctrl++)',
    zoomOut: '축소 (Ctrl+-)',
    zoomReset: '원래 크기 (Ctrl+0)',
    closeTab: '닫기 (Ctrl+W)',
    closeOthers: '다른 탭 닫기',
    reopenClosed: '닫은 탭 다시 열기',
    duplicateTab: '탭 복제',
    duplicateFailed: '탭을 복제하지 못했습니다',
    reopenFailed: '닫은 탭을 다시 열지 못했습니다(파일이 옮겨졌거나 지워졌습니다)',
    splitRight: '오른쪽으로 나누기',
    splitDown: '아래로 나누기',
    emptyHint: '문서를 여기에 끌어다 놓아도 열립니다.',
    unsupported: '지원하지 않는 형식의 파일입니다.',
    folderFailed: '폴더를 읽지 못했습니다.',
    refresh: '새로 고침',
    open: '열기',
    rename: '이름 바꾸기',
    reveal: '탐색기에서 보기',
    copyPath: '경로 복사',
    trash: '삭제',
    trashMessage: (name) => `'${name}'을(를) 휴지통으로 보낼까요?`,
    renameExists: '같은 이름이 이미 있습니다.',
    renameInvalid: '파일 이름으로 쓸 수 없는 이름입니다.',
    actionFailed: '작업을 하지 못했습니다.',
    pathCopied: '경로를 복사했습니다.',
    printFailed: '인쇄할 쪽을 준비하지 못했습니다.',
    printBlocked: '작성자가 인쇄를 막아 둔 문서입니다.',
    printPreparing: '인쇄 준비 중',
    printPages: (done, total) => `${done} / ${total}쪽`,
    printCancel: '취소',
    updateAvailable: (version) => `새 버전 ${version}을(를) 설치할 수 있습니다.`,
    updateNow: '지금 업데이트',
    updateLater: '나중에',
    updateDownloading: (percent) => (percent === null ? '새 버전을 받는 중…' : `새 버전을 받는 중… ${percent}%`),
    updateInstalling: '설치하고 다시 시작합니다…',
    updateFailed: '업데이트하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    more: '더보기',
    appVersion: (version) => `Doc Viewer ${version}`,
    checkUpdate: '업데이트 확인',
    updateChecking: '업데이트를 확인하는 중…',
    upToDate: '최신 버전입니다.',
    updateDevBuild: '시험 빌드는 업데이트를 확인하지 않습니다.',
    updateCheckFailed: '업데이트를 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  },
  en: {
    openFolder: 'Open folder',
    openFile: 'Open file',
    openMenu: 'Open a file or folder',
    favoriteTitle: 'Favorites',
    favoriteHint: 'Select the star next to a document to list it here.',
    recentTitle: 'Recent',
    explorerTabs: 'Sidebar view',
    folderTab: 'Folder',
    recentTab: 'Favorites & recent',
    recentHint: 'Documents you open are listed here.',
    changeFolder: 'Open another folder (Ctrl+O)',
    favoriteAdd: 'Add to favorites',
    favoriteRemove: 'Remove from favorites',
    recentForget: 'Remove from list',
    recentMissing: "Can't find the file (it was moved or deleted).",
    toggleExplorer: 'Show or hide the folder explorer',
    folderHint: 'Open a folder to pick its documents here.',
    viewMode: 'View mode',
    viewModeScroll: 'Continuous scroll',
    viewModePage: 'Single page',
    viewModeSpread: 'Two pages',
    opening: 'Opening…',
    fit: 'Fit',
    fitWidth: 'Fit width',
    fitPage: 'Fit page',
    search: 'Find (Ctrl+F)',
    outline: 'Contents',
    notes: 'Speaker notes',
    slideshow: 'Slide show (F5, from this slide Shift+F5)',
    syncScroll: 'Scroll split panes together',
    print: 'Print (Ctrl+P)',
    zoom: 'Zoom',
    zoomIn: 'Zoom in (Ctrl++)',
    zoomOut: 'Zoom out (Ctrl+-)',
    zoomReset: 'Actual size (Ctrl+0)',
    closeTab: 'Close (Ctrl+W)',
    closeOthers: 'Close other tabs',
    reopenClosed: 'Reopen closed tab',
    duplicateTab: 'Duplicate tab',
    duplicateFailed: 'Could not duplicate the tab',
    reopenFailed: 'Could not reopen the closed tab (the file was moved or deleted)',
    splitRight: 'Split right',
    splitDown: 'Split down',
    emptyHint: 'You can also drop documents here.',
    unsupported: 'This file type is not supported.',
    folderFailed: "Couldn't read the folder.",
    refresh: 'Refresh',
    open: 'Open',
    rename: 'Rename',
    reveal: 'Show in File Explorer',
    copyPath: 'Copy path',
    trash: 'Delete',
    trashMessage: (name) => `Move '${name}' to the Recycle Bin?`,
    renameExists: 'An item with that name already exists.',
    renameInvalid: "That name can't be used for a file.",
    actionFailed: "Couldn't complete the action.",
    pathCopied: 'Path copied.',
    printFailed: "Couldn't prepare the document for printing.",
    printBlocked: "The author of this document doesn't allow printing.",
    printPreparing: 'Preparing to print',
    printPages: (done, total) => `${done} / ${total} pages`,
    printCancel: 'Cancel',
    updateAvailable: (version) => `Version ${version} is available.`,
    updateNow: 'Update now',
    updateLater: 'Later',
    updateDownloading: (percent) => (percent === null ? 'Downloading the update…' : `Downloading the update… ${percent}%`),
    updateInstalling: 'Installing and restarting…',
    updateFailed: "Couldn't update. Please try again later.",
    more: 'More',
    appVersion: (version) => `Doc Viewer ${version}`,
    checkUpdate: 'Check for updates',
    updateChecking: 'Checking for updates…',
    upToDate: "You're on the latest version.",
    updateDevBuild: "Test builds don't check for updates.",
    updateCheckFailed: "Couldn't check for updates. Check your connection and try again.",
  },
};
const t = STRINGS[navigator.language?.slice(0, 2)] ?? STRINGS.en;

// 보기 방식·맞춤의 아이콘과 이름(상단바 단추와 메뉴)
const VIEW_ICONS = { scroll: 'viewScroll', page: 'viewPage', spread: 'viewSpread' };
const FIT_ICONS = { width: 'fitWidth', page: 'fitPage' };
const MODE_LABELS = { scroll: t.viewModeScroll, page: t.viewModePage, spread: t.viewModeSpread };
const FIT_LABELS = { width: t.fitWidth, page: t.fitPage };
/** 줄 단위 휠(마우스 설정 '한 번에 여러 줄')을 픽셀로 바꾸는 값. web/src/paged-viewer.js의 WHEEL_LINE_PX와 같다. */
const WHEEL_LINE_PX = 40;

const { invoke } = window.__TAURI__.core;
const { getCurrentWebviewWindow } = window.__TAURI__.webviewWindow;
const appWindow = getCurrentWebviewWindow();

const $ = (id) => document.getElementById(id);
const viewButton = $('view-menu');
const notesButton = $('notes');
const slideshowButton = $('slideshow');
const outlineButton = $('outline');
const zoomLabel = $('zoom-reset');

document.documentElement.lang = t === STRINGS.ko ? 'ko' : 'en';
document.querySelectorAll('[data-label]').forEach((el) => (el.textContent = t[el.dataset.label]));
document.querySelectorAll('[data-label-attr]').forEach((el) => {
  el.setAttribute('aria-label', t[el.dataset.labelAttr]);
  if (el.tagName === 'BUTTON') el.title = t[el.dataset.labelAttr];
});
document.querySelectorAll('[data-icon]').forEach((el) => el.prepend(lineIcon(el.dataset.icon)));

// ---- 저장해 두는 작은 설정(보기 설정 묶음, 탐색기 보임). 저장소를 못 써도 동작한다.

function loadPref(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function savePref(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 기억하지 못해도 화면은 바뀐다.
  }
}

/** 같은 묶음(발표 자료·나머지)에서 마지막으로 고른 보기 설정을 다음 문서에 쓴다(Android ViewSettings.lastUsed). */
function loadSettings(fmt) {
  const saved = loadPref(`view:${settingsGroup(fmt)}`);
  return saved?.mode && saved?.fit ? saved : defaultSettings(fmt);
}

// ---- 탭: { id, name, fmt, pane, frame, button, mode, fit, zoom, page, scroll, lastUsed, loading, hasOutline, hasNotes, notesShown, printing, print }
// printing: false | 'preparing'(인쇄용 쪽을 그리는 중) | 'printing'(WebView 인쇄 창을 띄움, afterprint를 기다림)
// 문서는 탭을 처음 볼 때 불러온다(지난번 탭을 여러 개 되살려도 보는 탭만 그린다).
// 탭을 많이 열어도 메모리가 쌓이지 않게, 최근에 본 MAX_AWAKE개 밖이거나 오래 안 본 탭은 재운다:
// 렌더러(iframe)를 버리고 보던 상태(쪽·스크롤·확대·보기 방식)만 남겼다가, 다시 보면 그 상태로 새로 불러온다.

const MAX_AWAKE = 4;
const IDLE_SLEEP_MS = 15 * 60 * 1000;

/** @type {Array<object>} */
const tabs = [];
/** 초점 칸에서 보이는 탭. 상단바·단축키가 다룬다(syncActive가 맞춘다). */
let active = null;

const viewerOf = (tab) => tab?.frame.contentWindow?.viewer;
const viewer = () => viewerOf(active);
const tabOfWindow = (win) => tabs.find((tab) => tab.frame.contentWindow === win);

// ---- 칸(pane): 최대 MAX_PANES칸. 칸마다 탭 줄·문서 자리·로딩 화면이 있고 보이는 탭(active)이 하나다.
// 상단바·단축키는 마지막으로 누른 칸(focused)에 적용한다.
// 배치는 나눔 나무(layout)로 둔다: 잎은 칸, 가지는 같은 방향(row: 좌우, column: 위아래)으로 나란한 자식들과 그 몫(sizes).
// 칸 요소는 늘 #docs 바로 아래에 두고 나무에서 계산한 자리에 절대 위치로 놓는다. 나누거나 합칠 때 칸 요소를 다른 부모로
// 옮기면 그 안의 iframe이 처음부터 다시 읽히기 때문이다. 칸 사이 경계선을 끌어 몫을 바꾸고, 두 번 누르면 고르게 나눈다.

const MAX_PANES = 4;
/** 경계선을 끌어 줄일 수 있는 칸의 가장 작은 폭·높이(px). 같은 방향으로 여러 번 나눈 좁은 칸끼리도 경계선이 움직이도록 몫이 아니라 픽셀로 둔다 */
const MIN_PANE_PX = 80;
/** 목차 칸을 저절로 여는 칸의 가장 작은 폭(px) */
const OUTLINE_MIN_PANE_PX = 700;

const docs = $('docs');
/** @type {Array<{ el: HTMLElement, bar: HTMLElement, frames: HTMLElement, loading: HTMLElement, active: object | null }>} */
const panes = [];
let focused = null;
/** @type {{ pane: object } | { dir: 'row' | 'column', children: Array<object>, sizes: number[] } | null} */
let layout = null;
const splitResizers = [];

function createPane() {
  const pane = { el: document.createElement('section'), bar: document.createElement('nav'), frames: document.createElement('main'), active: null };
  pane.el.className = 'pane';
  pane.bar.className = 'tabs';
  pane.bar.setAttribute('role', 'tablist');
  pane.frames.className = 'frames';
  pane.loading = document.createElement('div');
  pane.loading.className = 'loading';
  pane.loading.setAttribute('role', 'status');
  pane.loading.hidden = true;
  pane.loading.append(
    Object.assign(document.createElement('span'), { className: 'spinner' }),
    Object.assign(document.createElement('span'), { className: 'loading-name' }),
    Object.assign(document.createElement('span'), { textContent: t.opening }),
  );
  pane.frames.appendChild(pane.loading);
  pane.print = createPrintProgress();
  pane.frames.appendChild(pane.print.el);
  pane.el.append(pane.bar, pane.frames);
  // 칸 안(탭 줄·빈 자리)을 누르면 그 칸이 초점 칸이 된다. 문서(iframe) 안을 누른 것은 createFrame이 알린다.
  pane.el.addEventListener('pointerdown', () => focusPane(pane), true);
  docs.appendChild(pane.el);
  panes.push(pane);
  return pane;
}

/** 나무에서 칸의 잎과 그 부모 가지를 찾는다. */
function findLeaf(pane, node = layout, parent = null) {
  if (node.pane) return node.pane === pane ? { node, parent } : null;
  for (const child of node.children) {
    const found = findLeaf(pane, child, node);
    if (found) return found;
  }
  return null;
}

/**
 * target 칸의 side(left·right·top·bottom) 쪽에 새 칸을 만든다. 같은 방향 가지 안이면 형제로 끼우고(세 칸 나란히),
 * 아니면 그 칸 자리를 새 가지로 바꾼다(한쪽을 위아래로 나누기). target이 가졌던 몫을 반씩 나눈다.
 */
function splitPane(target, side) {
  return splitNode(findLeaf(target).node, side);
}

/** 나무의 node(칸 또는 가지) 자리를 side 쪽으로 나눠 새 칸을 만든다(splitPane, 닫은 칸 되살리기). */
function splitNode(node, side) {
  const dir = side === 'left' || side === 'right' ? 'row' : 'column';
  const after = side === 'right' || side === 'bottom';
  const pane = createPane();
  const leaf = { pane };
  const parent = findParent(node);
  if (parent?.dir === dir) {
    const index = parent.children.indexOf(node);
    const half = parent.sizes[index] / 2;
    parent.sizes[index] = half;
    parent.children.splice(index + (after ? 1 : 0), 0, leaf);
    parent.sizes.splice(index + (after ? 1 : 0), 0, half);
  } else {
    const branch = { dir, children: after ? [node, leaf] : [leaf, node], sizes: [0.5, 0.5] };
    if (parent) parent.children[parent.children.indexOf(node)] = branch;
    else layout = branch;
  }
  applyLayout();
  return pane;
}

/** node가 아직 나무 안에 있는지(닫은 칸을 되살릴 기준 자리가 그 뒤 합쳐져 사라졌을 수 있다) */
const inLayout = (node) => node === layout || findParent(node) !== null;

/**
 * 닫은 칸을 되살릴 기준 자리를 나무에 다시 둔다. 같은 방향 바깥 가지에 펼쳐져 사라진 가지면, 그 자식들이 아직 그대로
 * 이어 있을 때 다시 하나로 묶는다(예: 위 칸을 닫아 row[C, D]가 바깥 row에 펼쳐진 뒤 위 칸을 되살릴 때). 못 두면 false.
 */
function reviveAnchor(anchor) {
  if (inLayout(anchor)) return true;
  const spread = anchor.spread;
  if (!spread || !inLayout(spread.into)) return false;
  const { into, children } = spread;
  const start = into.children.indexOf(children[0]);
  if (start < 0 || children.some((child, i) => into.children[start + i] !== child)) return false;
  const sizes = into.sizes.slice(start, start + children.length);
  const share = sizes.reduce((sum, size) => sum + size, 0);
  Object.assign(anchor, { children, sizes: sizes.map((size) => size / share) });
  delete anchor.spread;
  into.children.splice(start, children.length, anchor);
  into.sizes.splice(start, children.length, share);
  return true;
}

/**
 * 빈 칸을 없앤다(칸이 하나면 그대로 둔다). 그 몫은 앞 형제(왼쪽·위, 맨 앞이면 뒤 형제)가 받고, 초점도 그 자리로 옮긴다.
 * 자식이 하나 남은 가지는 풀어 준다.
 */
function removePane(pane) {
  if (panes.length < 2) return;
  panes.splice(panes.indexOf(pane), 1);
  pane.el.remove();
  const { node, parent } = findLeaf(pane);
  const index = parent.children.indexOf(node);
  const share = parent.sizes[index];
  parent.children.splice(index, 1);
  parent.sizes.splice(index, 1);
  const heir = Math.max(0, index - 1);
  parent.sizes[heir] += share;
  // 닫은 탭을 다시 열 때(Ctrl+Shift+T) 이 칸을 같은 자리에 되살리도록, 몫을 받은 형제와 그 형제에서 본 방향을 남긴다.
  const before = index > heir;
  pane.gone = { anchor: parent.children[heir], side: parent.dir === 'row' ? (before ? 'right' : 'left') : before ? 'bottom' : 'top' };
  const firstPane = (tree) => (tree.pane ? tree.pane : firstPane(tree.children[0]));
  const next = firstPane(parent.children[heir]);
  if (parent.children.length === 1) replaceNode(parent, parent.children[0]);
  if (focused === pane) focusPane(next);
  applyLayout();
}

/** 나무에서 old 자리를 replacement로 바꾼다. 같은 방향 가지 안에 같은 방향 가지가 들어가면 하나로 펼친다. */
function replaceNode(old, replacement) {
  const grand = findParent(old);
  if (!grand) {
    layout = replacement;
    return;
  }
  const index = grand.children.indexOf(old);
  if (replacement.dir && replacement.dir === grand.dir) {
    const share = grand.sizes[index];
    // 펼쳐진 가지가 닫은 칸을 되살릴 기준 자리일 수 있어, 어디로 펼쳐졌는지 남긴다(reviveAnchor가 다시 묶는다).
    replacement.spread = { into: grand, children: [...replacement.children] };
    grand.children.splice(index, 1, ...replacement.children);
    grand.sizes.splice(index, 1, ...replacement.sizes.map((size) => size * share));
  } else grand.children[index] = replacement;
}

function findParent(target, node = layout) {
  if (node.pane) return null;
  if (node.children.includes(target)) return node;
  for (const child of node.children) {
    const found = findParent(target, child);
    if (found) return found;
  }
  return null;
}

const tabsOf = (pane) => tabs.filter((tab) => tab.pane === pane);

function focusPane(pane) {
  if (!pane || focused === pane) return;
  focused = pane;
  for (const candidate of panes) candidate.el.classList.toggle('focused', candidate === pane);
  syncActive();
}

/** 상단바가 다룰 탭을 초점 칸의 보이는 탭으로 맞춘다(여는 중인 탭을 보고 있으면 없음). */
function syncActive() {
  active = focused?.shownPending ? null : (focused?.active ?? null);
  showToolbar();
}

function showPaneLoading(pane) {
  const shown = pane.shownPending ?? pane.active;
  pane.loading.hidden = !(pane.shownPending || pane.active?.loading);
  if (shown) pane.loading.querySelector('.loading-name').textContent = shown.name;
  showPrintProgress(pane);
}

// ---- 여는 중인 탭: 문서를 고르자마자 탭을 만들고 그 탭에서 로딩 화면을 보인다. 앱이 파일을 열어 형식을 가리는 동안
// (Windows는 백신 검사 등으로 몇 초 걸릴 수 있다) 다른 탭을 봐도 되고, 끝나면 그 자리에 진짜 탭이 들어선다.
// 여는 중인 탭은 tabs에 넣지 않는다(문서 번호·형식이 아직 없어 세션·상단바·단축키가 다루지 않는다).

/** @type {Array<{ pane: object, name: string, path: string, button: HTMLElement, canceled: boolean }>} */
const pendingTabs = [];

function addPendingTab(pane, name, path, index = Infinity) {
  const pending = { pane, name, path, canceled: false };
  const button = document.createElement('div');
  button.className = 'tab pending';
  button.setAttribute('role', 'tab');
  button.tabIndex = 0;
  button.title = name;
  const label = Object.assign(document.createElement('span'), { className: 'tab-name', textContent: name });
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'tab-close';
  close.appendChild(lineIcon('close'));
  close.setAttribute('aria-label', t.closeTab);
  close.title = t.closeTab;
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    closePendingTab(pending);
  });
  button.append(Object.assign(document.createElement('span'), { className: 'spinner tab-spinner' }), label, close);
  button.addEventListener('click', () => showPendingTab(pending));
  button.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && showPendingTab(pending));
  button.addEventListener('auxclick', (e) => e.button === 1 && close.click());
  pane.bar.insertBefore(button, tabsOf(pane)[index]?.button ?? null);
  pending.button = button;
  pendingTabs.push(pending);
  showPendingTab(pending);
  return pending;
}

function showPendingTab(pending) {
  const { pane } = pending;
  pane.shownPending = pending;
  for (const other of tabsOf(pane)) {
    other.button.classList.remove('active');
    other.button.setAttribute('aria-selected', 'false');
  }
  for (const other of pendingTabs) if (other.pane === pane) other.button.classList.toggle('active', other === pending);
  pending.button.setAttribute('aria-selected', 'true');
  pending.button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  showPaneLoading(pane);
  focused = null;
  focusPane(pane);
}

/** 여는 중인 탭을 닫는다(열기 취소). 연 문서는 열기가 끝난 뒤 openWithPendingTab이 닫는다. */
function closePendingTab(pending) {
  pending.canceled = true;
  removePendingTab(pending);
}

/** 여는 중인 탭을 걷는다. 그 탭을 보고 있었으면 칸의 보이는 탭(없으면 빈 칸)으로 돌아간다. */
function removePendingTab(pending) {
  pendingTabs.splice(pendingTabs.indexOf(pending), 1);
  pending.button.remove();
  const { pane } = pending;
  if (pane.shownPending !== pending) return;
  pane.shownPending = null;
  restorePane(pane);
}

/**
 * 여는 중인 탭을 보던 칸을 그 칸의 보이는 탭으로 되돌린다(초점은 옮기지 않는다: 다른 칸을 보고 있을 수 있다).
 * 탭도 여는 중인 탭도 없으면 빈 칸을 거둔다(칸이 하나뿐이면 빈 안내).
 */
function restorePane(pane) {
  if (!panes.includes(pane)) return;
  const other = pendingTabs.find((each) => each.pane === pane);
  if (!pane.active && other) return showPendingTab(other);
  if (!pane.active && tabsOf(pane).length) pane.active = tabsOf(pane)[0]; // 뒤에서 연 탭만 있던 칸
  if (pane.active) showInPane(pane.active);
  else if (panes.length > 1) return removePane(pane);
  else showPaneLoading(pane);
  if (focused === pane) syncActive();
  else showToolbar();
}

/** 새 탭을 그 칸 탭 줄의 index 자리로 옮긴다(보이게 하지는 않는다). */
function placeTab(tab, index) {
  const before = tabsOf(tab.pane).filter((other) => other !== tab)[index] ?? null;
  tabs.splice(tabs.indexOf(tab), 1);
  tabs.splice(before ? tabs.indexOf(before) : tabs.length, 0, tab);
  tab.pane.bar.insertBefore(tab.button, before?.button ?? null);
}

/** 탭 줄에서 여는 중인 탭 앞에 있는 진짜 탭 수(진짜 탭이 들어설 자리) */
const pendingIndex = (pending) => tabsOf(pending.pane).filter((tab) => tab.button.compareDocumentPosition(pending.button) & Node.DOCUMENT_POSITION_FOLLOWING).length;

/**
 * 여는 중인 탭을 pane에 만들고 앱이 파일을 열게(open) 한 뒤, 그 자리에 진짜 탭을 둔다. 여는 중 그 탭을 닫았으면 연 문서를
 * 바로 닫고, 이미 열린 문서면 그 탭으로 간다. 기다리는 동안 다른 탭을 보고 있었으면 새 탭은 뒤에서 열린다.
 * 문서를 열어 보였으면 그 탭을 돌려준다.
 */
async function openWithPendingTab(pane, entry, open, index = Infinity) {
  // 같은 파일을 여는 중이면(두 번 누름) 그 탭을 보인다.
  const same = pendingTabs.find((other) => other.path === entry.path);
  if (same) {
    if (pane !== same.pane && !tabsOf(pane).length && panes.length > 1) removePane(pane); // 끌어 놓으며 새로 나눈 칸
    return showPendingTab(same);
  }
  const pending = addPendingTab(pane, entry.name, entry.path, index);
  let opened;
  try {
    opened = await open();
  } catch {
    if (!pending.canceled) removePendingTab(pending);
    toast(t.folderFailed);
    return;
  }
  const existing = tabs.find((tab) => tab.id === opened.id);
  if (pending.canceled) {
    // 취소한 사이 같은 파일을 다시 여는 중이면 Rust는 같은 문서 번호를 주므로 닫지 않는다(그쪽이 쓴다).
    if (!existing && !pendingTabs.some((other) => other.path === pending.path)) invoke('close_document', { id: opened.id, remember: false });
    return;
  }
  const shown = pending.pane.shownPending === pending;
  const at = pendingIndex(pending);
  const home = panes.includes(pending.pane) ? pending.pane : focused;
  // 보던 여는 중인 탭이면 그 자리에 들어선 탭(또는 이미 열린 탭)을 보이고, 아니면 뒤에서 연다. 그 사이 다른 칸으로
  // 초점을 옮겼으면 초점은 그대로 둔다.
  const tab = existing ?? openTab(opened, null, false, home);
  if (tab && !existing) placeTab(tab, at);
  if (!tab || !shown) return removePendingTab(pending); // 열지 못했으면(지원하지 않는 형식) openTab이 알린다
  pendingTabs.splice(pendingTabs.indexOf(pending), 1); // removePendingTab은 보던 탭으로 되돌리므로 여기서는 직접 걷는다
  pending.button.remove();
  home.shownPending = null;
  if (tab.pane !== home) restorePane(home); // 이미 다른 칸에 열린 문서
  const keep = focused;
  activate(tab);
  if (keep !== tab.pane && panes.includes(keep)) {
    focused = null;
    focusPane(keep);
  }
  return tab;
}

/**
 * 나무대로 칸을 놓고 경계선을 다시 단다(#docs 안의 비율로 두므로 창 크기가 바뀌어도 따라간다).
 * save가 false면 배치를 적지 않는다(시작할 때: 지난번 배치를 되살리기 전에 덮어쓰지 않게).
 */
function applyLayout(save = true) {
  docs.classList.toggle('split', panes.length > 1);
  document.body.classList.toggle('split', panes.length > 1);
  // 끌던 경계선이 지워지면(끄는 중 Ctrl+W로 칸이 사라짐) pointerup이 오지 않으므로 끄는 상태를 여기서 푼다.
  document.body.classList.remove('resizing', 'rows');
  for (const resizer of splitResizers.splice(0)) resizer.remove();
  place(layout, ROOT_BOX);
  if (save) savePref('layout', serializeLayout(layout));
}

const ROOT_BOX = { left: 0, top: 0, width: 1, height: 1 };
const percent = (value) => `${(value * 100).toFixed(4)}%`;

/** node를 box(#docs에 대한 비율)에 놓는다. move면 경계선을 새로 만들지 않고 있던 것만 옮긴다(끄는 중: 포인터를 붙든 경계선이 남아야 한다). */
function place(node, box, move = false) {
  if (node.pane) {
    Object.assign(node.pane.el.style, { left: percent(box.left), top: percent(box.top), width: percent(box.width), height: percent(box.height) });
    return;
  }
  const row = node.dir === 'row';
  if (!move) node.resizers = [];
  let offset = 0;
  node.children.forEach((child, index) => {
    const share = node.sizes[index];
    const childBox = row
      ? { left: box.left + offset * box.width, top: box.top, width: share * box.width, height: box.height }
      : { left: box.left, top: box.top + offset * box.height, width: box.width, height: share * box.height };
    place(child, childBox, move);
    offset += share;
    if (index === node.children.length - 1) return;
    if (!move) node.resizers.push(createSplitResizer(node, index));
    Object.assign(
      node.resizers[index].style,
      row
        ? { left: percent(box.left + offset * box.width), top: percent(box.top), height: percent(box.height) }
        : { top: percent(box.top + offset * box.height), left: percent(box.left), width: percent(box.width) },
    );
  });
  node.box = box;
}

/** node 가지의 index번째와 그다음 자식 사이 경계선 */
function createSplitResizer(node, index) {
  const row = node.dir === 'row';
  const resizer = document.createElement('div');
  resizer.className = `resizer split-resizer ${row ? 'vertical' : 'horizontal'}`;
  resizer.setAttribute('role', 'separator');
  resizer.setAttribute('aria-orientation', row ? 'vertical' : 'horizontal');
  resizer.addEventListener('pointerdown', (e) => {
    resizer.setPointerCapture(e.pointerId);
    resizer.classList.add('held');
    document.body.classList.add('resizing');
    document.body.classList.toggle('rows', !row);
  });
  resizer.addEventListener('pointermove', (e) => {
    if (!resizer.hasPointerCapture(e.pointerId)) return;
    const rect = docs.getBoundingClientRect();
    const { box } = node;
    const position = row ? ((e.clientX - rect.left) / rect.width - box.left) / box.width : ((e.clientY - rect.top) / rect.height - box.top) / box.height;
    // 두 이웃 칸의 몫 합은 그대로 두고 경계만 옮긴다.
    const before = node.sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
    const pair = node.sizes[index] + node.sizes[index + 1];
    // 가장 작은 칸 크기를 이 가지 안의 몫으로 바꾼다(두 칸 합보다 크면 반씩).
    const min = Math.min(pair / 2, MIN_PANE_PX / (row ? rect.width * box.width : rect.height * box.height));
    const first = Math.min(pair - min, Math.max(min, position - before));
    node.sizes[index] = first;
    node.sizes[index + 1] = pair - first;
    place(layout, ROOT_BOX, true);
  });
  const end = (e) => {
    if (!resizer.hasPointerCapture(e.pointerId)) return;
    resizer.releasePointerCapture(e.pointerId);
    resizer.classList.remove('held');
    document.body.classList.remove('resizing', 'rows');
    savePref('layout', serializeLayout(layout));
  };
  resizer.addEventListener('pointerup', end);
  resizer.addEventListener('pointercancel', end);
  resizer.addEventListener('dblclick', () => {
    node.sizes = node.children.map(() => 1 / node.children.length);
    applyLayout();
  });
  docs.appendChild(resizer);
  splitResizers.push(resizer);
  return resizer;
}

/** 저장용: 칸은 panes 안의 번호로 적는다(탭도 칸 번호를 적는다). */
function serializeLayout(node) {
  return node.pane ? { pane: panes.indexOf(node.pane) } : { dir: node.dir, sizes: node.sizes, children: node.children.map(serializeLayout) };
}

/** 저장해 둔 나무를 칸을 만들며 되살린다. 모양이 이상하면 null(한 칸으로 시작). */
function restoreLayout(saved, made = new Map(), depth = 0) {
  // 칸이 MAX_PANES개면 가지는 그보다 깊을 수 없다(손상된 값이 아주 깊으면 재귀가 넘친다).
  if (!saved || typeof saved !== 'object' || depth > MAX_PANES) return null;
  if (Number.isInteger(saved.pane)) {
    if (made.has(saved.pane) || made.size >= MAX_PANES) return null;
    made.set(saved.pane, true);
    return { saved: saved.pane };
  }
  const { dir, sizes, children } = saved;
  if (!['row', 'column'].includes(dir) || !Array.isArray(children) || children.length < 2 || !Array.isArray(sizes) || sizes.length !== children.length) return null;
  const restored = children.map((child) => restoreLayout(child, made, depth + 1));
  if (restored.some((child) => !child)) return null;
  const shares = sizes.map((size) => (Number.isFinite(Number(size)) ? Math.max(0, Number(size)) : 0));
  const total = shares.reduce((sum, size) => sum + size, 0);
  return { dir, children: restored, sizes: shares.map((size) => (total > 0 ? size / total : 1 / shares.length)) };
}

/**
 * 문서를 탭으로 연다. view는 지난번에 보던 상태(되살릴 때)다: { mode, fit, zoom, page, scroll }.
 * select가 false면 탭만 만들고 보지 않는다(되살리기). 이미 연 파일이면 그 탭(어느 칸이든)으로 간다.
 */
function openTab(opened, view = null, select = true, pane = focused) {
  const existing = tabs.find((tab) => tab.id === opened.id);
  if (existing) {
    if (select) activate(existing);
    return existing;
  }
  // 내용으로 가린 형식이 확장자보다 앞서고, 확장자로도 모르는 글자 파일은 첫 글자로 가린 형식을 쓴다.
  const fmt = opened.contentFmt ?? formatOf(opened.name) ?? opened.textFmt;
  if (!fmt) {
    invoke('close_document', { id: opened.id, remember: false }); // 열지 못한 문서는 다시 열기 목록에 두지 않는다
    toast(t.unsupported);
    return;
  }
  const settings = isPaged(fmt) ? loadSettings(fmt) : defaultSettings('txt');
  const tab = {
    ...opened,
    fmt,
    pane,
    mode: view?.mode ?? settings.mode,
    fit: view?.fit ?? settings.fit,
    zoom: 1,
    /** 그린 뒤 되돌릴 확대 비율 */
    savedZoom: view?.zoom ?? 1,
    page: view?.page ?? 0,
    scroll: view?.scroll ?? 0,
    lastUsed: 0,
    hasOutline: false,
    hasNotes: false,
    hasSlideshow: false,
    notesShown: false,
    printing: false,
    print: null,
    endPrint: null,
  };

  tab.frame = createFrame(tab);

  tab.button = document.createElement('div');
  tab.button.className = 'tab';
  tab.button.setAttribute('role', 'tab');
  tab.button.tabIndex = 0;
  tab.button.title = opened.name;
  const label = document.createElement('span');
  label.className = 'tab-name';
  label.textContent = opened.name;
  tab.label = label;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'tab-close';
  close.appendChild(lineIcon('close'));
  close.setAttribute('aria-label', t.closeTab);
  close.title = t.closeTab;
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    closeTab(tab);
  });
  tab.button.append(fileIcon(fmt), label, close);
  tab.button.addEventListener('click', () => !dragJustEnded && activate(tab));
  tab.button.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && activate(tab));
  // 가운데 단추로 누르면 닫는다(브라우저 탭과 같이).
  tab.button.addEventListener('auxclick', (e) => e.button === 1 && closeTab(tab));
  tab.button.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    const favorite = await invoke('is_favorite', { id: tab.id }).catch(() => null);
    showMenu(e.clientX, e.clientY, tabActions(tab, favorite));
  });
  tab.button.addEventListener('pointerdown', (e) => startTabDrag(tab, e));
  pane.bar.appendChild(tab.button);

  tabs.push(tab);
  if (select) activate(tab);
  else saveSession();
  return tab;
}

function createFrame(tab) {
  const frame = document.createElement('iframe');
  frame.title = tab.name;
  frame.hidden = tab.pane.active !== tab;
  // 문서가 창 전체를 다른 곳으로 옮기거나 새 창을 띄우지 못하게 한다(인쇄 대화상자는 허용).
  frame.sandbox = 'allow-scripts allow-same-origin allow-modals';
  frame.addEventListener('load', () => {
    const win = frame.contentWindow;
    win?.addEventListener('keydown', onKey);
    win?.addEventListener('wheel', onWheel, { passive: false });
    win?.addEventListener('click', blockExternalLink, true);
    // 문서 안을 누르면 그 칸이 초점 칸이 된다(iframe 안 포인터는 셸 칸까지 올라오지 않는다).
    win?.addEventListener('pointerdown', () => focusPane(tab.pane), true);
    // 나눈 화면 함께 스크롤: 이 탭이 움직이면 다른 칸의 보이는 탭을 같은 자리로 옮긴다.
    // 표는 문서 안쪽 상자에서 스크롤하므로 capture로 듣는다.
    win?.addEventListener('scroll', () => followScroll(tab), { passive: true, capture: true });
    for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart']) win?.addEventListener(type, () => (syncLeader = tab), { passive: true, capture: true });
    win?.addEventListener('viewerpagechange', () => followScroll(tab));
  });
  tab.pane.frames.appendChild(frame);
  return frame;
}

/**
 * 문서 속 링크(docx·pptx 하이퍼링크 등)가 탭을 바깥 웹 페이지로 바꾸지 않게 막는다. 문서 안 이동(#)과 렌더러가 직접 처리하는
 * 링크(PDF 쪽 이동 등)는 그대로 둔다. 바깥 링크를 브라우저로 여는 기능은 아직 없다.
 * SVG 안 링크(<a>)는 href가 문자열이 아니므로(SVGAnimatedString) 속성 값으로 비교한다.
 */
function blockExternalLink(e) {
  const link = e.target instanceof Element ? e.target.closest('a[href], a[*|href]') : null;
  const href = link?.getAttribute('href') ?? link?.getAttribute('xlink:href');
  if (!href || href.startsWith('#')) return;
  if (new URL(href, link.baseURI).origin !== location.origin) e.preventDefault();
}

/** 렌더러를 버리고 다시 볼 때 쓸 상태만 남긴다(잠들기·칸 옮기기). */
function dropRenderer(tab) {
  viewerOf(tab)?.closeOverlay(); // 모아 두던 읽던 위치를 바로 알리게 한다(검색 막대도 닫힌다).
  // 되살린 확대를 아직 적용하기 전(그리는 중)이면 그 값을 그대로 둔다.
  if (tab.frame.src && tab.savedZoom === 1) tab.savedZoom = tab.zoom;
  Object.assign(tab, { zoom: 1, loading: false, done: false, hasOutline: false, hasNotes: false, hasSlideshow: false, notesShown: false, outlineShown: false, openOutlineWhenReady: false });
  const old = tab.frame;
  tab.frame = createFrame(tab);
  old.remove();
}

/** 탭을 재운다(보이는 탭·인쇄 중인 탭은 두고). */
function sleepTab(tab) {
  if (tab.pane.active === tab || !tab.frame.src || tab.printing) return;
  dropRenderer(tab);
  tab.button.classList.add('asleep');
  saveSession();
}

/** 최근에 본 MAX_AWAKE개 밖의 깨어 있는 탭과 오래 안 본 탭을 재운다. */
function sleepIdleTabs() {
  const awake = tabs.filter((tab) => tab.frame.src).sort((a, b) => b.lastUsed - a.lastUsed);
  const now = Date.now();
  awake.forEach((tab, index) => (index >= MAX_AWAKE || now - tab.lastUsed > IDLE_SLEEP_MS) && sleepTab(tab));
}
setInterval(sleepIdleTabs, 60 * 1000);

/** 탭 문서를 불러온다(처음 볼 때·잠에서 깰 때). 보이는 상태에서 불러야 렌더러가 화면 폭을 잰다. */
function loadTab(tab) {
  tab.button.classList.remove('asleep');
  if (tab.frame.src) return;
  tab.loading = true; // 첫 쪽이 그려질 때까지 로딩 화면(firstPage·error 알림에서 끈다)
  const { fmt, src, name, mode, fit, page, scroll } = tab;
  const params = new URLSearchParams({ fmt, src, name, mode, fit, page, scroll });
  tab.frame.src = `viewer/viewer.html?${params}`;
}

/** 탭을 그 칸에서 보이게 하고 그 칸을 초점 칸으로 한다. */
function activate(tab) {
  const pane = tab.pane;
  pane.shownPending = null;
  showInPane(tab);
  focused = null; // 같은 칸이어도 상단바를 다시 맞춘다
  focusPane(pane);
  sleepIdleTabs();
  saveSession();
}

/** 탭을 그 칸에서 보이게 한다(초점은 옮기지 않는다). 칸이 여는 중인 탭을 보이고 있으면 그 뒤에 둔다. */
function showInPane(tab) {
  const pane = tab.pane;
  pane.active = tab;
  const behind = !!pane.shownPending;
  for (const other of pendingTabs) if (other.pane === pane) other.button.classList.toggle('active', other === pane.shownPending);
  for (const other of tabsOf(pane)) {
    other.frame.hidden = other !== tab;
    other.button.classList.toggle('active', other === tab && !behind);
    other.button.setAttribute('aria-selected', String(other === tab && !behind));
  }
  tab.lastUsed = Date.now();
  loadTab(tab);
  showPaneLoading(pane);
  if (!behind) tab.button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** 칸에서 탭 하나가 빠진 뒤: 그 칸에 남은 탭을 보이거나, 빈 칸이면 없앤다. */
function afterLeave(pane, index) {
  if (pane.active && tabs.includes(pane.active) && pane.active.pane === pane) return;
  const rest = tabsOf(pane);
  pane.active = null;
  // 여는 중인 탭을 보고 있었으면 그대로 두고, 남은 탭은 그 뒤에 둔다.
  if (pane.shownPending) {
    if (rest.length) showInPane(rest[Math.min(index, rest.length - 1)]);
    return;
  }
  if (rest.length) return activate(rest[Math.min(index, rest.length - 1)]);
  const pending = pendingTabs.find((other) => other.pane === pane);
  if (pending) return showPendingTab(pending);
  if (panes.length > 1) removePane(pane);
  else {
    pane.loading.hidden = true;
    syncActive();
  }
}

function closeTab(tab) {
  const pane = tab.pane;
  const index = tabsOf(pane).indexOf(tab);
  if (index < 0) return;
  // 끌던 탭을 닫으면(Ctrl+W) 탭 단추가 사라져 pointerup이 오지 않으므로 끌기를 여기서 끝낸다.
  if (drag?.tab === tab) {
    drag = null;
    document.body.classList.remove('dragging-tab', 'copying-tab');
    dropMark.hidden = true;
  }
  rememberClosed(tab, index);
  tabs.splice(tabs.indexOf(tab), 1);
  tab.frame.remove();
  tab.button.remove();
  invoke('close_document', { id: tab.id });
  afterLeave(pane, index);
  saveSession();
}

// ---- 닫은 탭 다시 열기(Ctrl+Shift+T): 브라우저처럼 가장 최근에 닫은 탭부터, 닫을 때의 칸·탭 줄 자리·보던 상태로 연다.
// 그 칸이 마지막 탭과 함께 사라졌으면 몫을 받았던 옆자리를 같은 방향으로 다시 나눈다(최대 4칸, 못 나누면 초점 칸).
// 파일은 Rust가 닫은 탭 번호로 기억한다(CLOSED_KEEP과 같은 개수). 같은 파일이 다른 탭에 열려 있어도 닫았던 탭을 따로 되살린다.

const CLOSED_KEEP = 20;
const closedTabs = [];

function rememberClosed(tab, index) {
  viewerOf(tab)?.flushPosition?.(); // 모아 두던 읽던 위치를 바로 받는다
  closedTabs.push({ id: tab.id, pane: tab.pane, index, view: viewState(tab) });
  if (closedTabs.length > CLOSED_KEEP) closedTabs.shift();
}

/** 닫힌 칸이 다시 만들어졌으면 그 칸으로 이어 간다(같은 칸에서 닫은 탭 여럿을 한 칸에 되살리게). */
function livePane(pane) {
  while (pane.reborn) pane = pane.reborn;
  return pane;
}

async function reopenClosedTab() {
  const entry = closedTabs.pop();
  if (!entry) return;
  let opened;
  try {
    opened = await invoke('reopen_document', { id: entry.id });
  } catch {
    toast(t.reopenFailed);
    return;
  }
  let pane = livePane(entry.pane);
  if (!panes.includes(pane)) {
    const gone = pane.gone;
    if (gone && panes.length < MAX_PANES && reviveAnchor(gone.anchor)) {
      pane.reborn = splitNode(gone.anchor, gone.side);
      pane = pane.reborn;
    } else pane = focused;
  }
  const tab = openTab(opened, entry.view, true, pane);
  if (tab && tab.pane === pane) moveTab(tab, pane, entry.index);
}

/**
 * 탭을 다른 칸(또는 같은 칸의 다른 자리)으로 옮긴다. index는 대상 칸 탭 줄에서의 자리(없으면 끝).
 * 다른 칸으로 옮기면 iframe을 새로 만들어 보던 상태로 다시 불러온다(iframe은 옮기면 처음부터 다시 읽힌다).
 */
function moveTab(tab, target, index = Infinity) {
  const from = tab.pane;
  const fromIndex = tabsOf(from).indexOf(tab);
  const siblings = tabsOf(target).filter((other) => other !== tab);
  const before = siblings[index] ?? null;
  // tabs 배열 순서도 탭 줄 순서와 같게 둔다(Ctrl+Tab·저장 순서).
  tabs.splice(tabs.indexOf(tab), 1);
  tabs.splice(before ? tabs.indexOf(before) : tabs.length, 0, tab);
  target.bar.insertBefore(tab.button, before?.button ?? null);
  if (from !== target) {
    tab.pane = target;
    dropRenderer(tab); // 렌더러를 버리고 대상 칸에 새 자리를 만든다
    if (from.active === tab) from.active = null;
    afterLeave(from, fromIndex);
  }
  activate(tab);
}

/**
 * tab을 pane의 가장자리로 보내 새 칸을 만들 수 있는지. 칸 수가 MAX_PANES를 넘지 않아야 하고(혼자 있던 칸에서 다른 칸으로 가면
 * 그 칸이 없어져 수가 그대로다), 제 칸을 나누려면 남길 탭이 있어야 한다.
 */
function canSplit(tab, pane) {
  const stays = tabsOf(tab.pane).length > 1 || pendingTabs.some((other) => other.pane === tab.pane); // 옮겨도 그 칸이 남는다
  if (pane === tab.pane) return stays && panes.length < MAX_PANES;
  return panes.length < MAX_PANES || !stays;
}

/** 탭을 pane의 side 쪽 새 칸으로 보낸다(Ctrl+\는 제 칸 오른쪽). */
function splitTab(tab, side = 'right', pane = tab.pane) {
  if (!canSplit(tab, pane)) return;
  moveTab(tab, splitPane(pane, side));
}

function tabActions(tab, favorite = null) {
  const split = canSplit(tab, tab.pane);
  return [
    ...(favorite !== null
      ? [
          {
            label: favorite ? t.favoriteRemove : t.favoriteAdd,
            icon: 'star',
            run: () => invoke('set_favorite', { id: tab.id, favorite: !favorite }).then(refreshRecent, () => toast(t.actionFailed)),
          },
          'separator',
        ]
      : []),
    ...(split
      ? [
          { label: t.splitRight, hint: 'Ctrl+\\', run: () => splitTab(tab, 'right') },
          { label: t.splitDown, run: () => splitTab(tab, 'bottom') },
          'separator',
        ]
      : []),
    { label: t.duplicateTab, run: () => duplicateTab(tab, { pane: tab.pane, index: tabsOf(tab.pane).indexOf(tab) + 1 }) },
    'separator',
    { label: t.closeTab.replace(/ \(.*\)$/, ''), hint: 'Ctrl+W', run: () => closeTab(tab) },
    { label: t.closeOthers, run: () => tabsOf(tab.pane).filter((other) => other !== tab).forEach(closeTab) },
    ...(closedTabs.length ? [{ label: t.reopenClosed, hint: 'Ctrl+Shift+T', run: reopenClosedTab }] : []),
  ];
}

// ---- 탭 끌기: 포인터 이벤트로 직접 한다. Windows에서 Tauri가 파일 끌어다 놓기를 받으면 웹 안의 HTML 끌어다 놓기가 막힌다.
// 탭 줄에 놓으면 그 자리로(다른 칸이면 그 칸으로), 문서 자리의 가장자리(위·아래·왼쪽·오른쪽)에 놓으면 그쪽에 새 칸을 만들고,
// 다른 칸 문서 자리의 가운데에 놓으면 그 칸으로 옮긴다.

const DRAG_START_PX = 6;
/** 탭 줄 높이(shell.css .tab). 탭이 없는 칸도 이만큼 위쪽을 탭 줄로 본다 */
const TAB_BAR_PX = 34;
/** 문서 자리에서 이 비율 안쪽의 가장자리에 놓으면 나눈다 */
const SPLIT_EDGE = 0.25;
let drag = null;
/** 끌기가 끝난 직후의 click(탭 고르기)을 한 번 무시한다 */
let dragJustEnded = false;
const dropMark = Object.assign(document.createElement('div'), { className: 'drop-mark', hidden: true });
document.body.appendChild(dropMark);

function startTabDrag(tab, e) {
  if (e.button !== 0 || e.target.closest('.tab-close')) return;
  drag = { tab, x: e.clientX, y: e.clientY, started: false, target: null, copy: false };
  tab.button.setPointerCapture(e.pointerId);
  tab.button.addEventListener('pointermove', moveTabDrag);
  tab.button.addEventListener('pointerup', endTabDrag, { once: true });
  tab.button.addEventListener('pointercancel', endTabDrag, { once: true });
}

function moveTabDrag(e) {
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_START_PX) return;
    drag.started = true;
    document.body.classList.add('dragging-tab'); // 문서 iframe이 포인터를 가로채지 않게
    drag.tab.button.classList.add('dragging');
  }
  // Ctrl(macOS는 Option)을 누른 채 놓으면 옮기지 않고 복제한다: 새로 여는 문서처럼 제 칸 가운데·가장자리에도 놓을 수 있다.
  drag.copy = e.ctrlKey || e.altKey;
  document.body.classList.toggle('copying-tab', drag.copy);
  drag.target = dropTarget(e.clientX, e.clientY, drag.copy ? null : drag.tab);
  showDropMark(drag.target);
}

/**
 * 포인터 아래의 놓을 곳: { pane, index }(탭 줄·다른 칸 가운데) 또는 { pane, side }(가장자리에 새 칸).
 * tab은 끄는 탭이고, 새로 여는 파일(사이드바·Windows 탐색기에서 끌어옴)이나 복제(Ctrl+끌기)면 null이다:
 * 그때는 어느 칸 가운데든(제 칸 포함) 그 칸에 연다.
 */
function dropTarget(x, y, tab = drag?.tab ?? null) {
  for (const pane of panes) {
    const bar = pane.bar.getBoundingClientRect();
    const rect = pane.el.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
    // 탭 줄(비어 있으면 높이가 0이라 위쪽 TAB_BAR_PX를 탭 줄로 본다)
    if (y <= rect.top + Math.max(bar.height, TAB_BAR_PX)) {
      const others = tabsOf(pane).filter((other) => other !== tab);
      const index = others.filter((other) => {
        const r = other.button.getBoundingClientRect();
        return x > r.left + r.width / 2;
      }).length;
      return { pane, index };
    }
    const area = pane.frames.getBoundingClientRect();
    const rx = (x - area.left) / area.width;
    const ry = (y - area.top) / area.height;
    const [side, distance] = [
      ['left', rx],
      ['right', 1 - rx],
      ['top', ry],
      ['bottom', 1 - ry],
    ].reduce((nearest, candidate) => (candidate[1] < nearest[1] ? candidate : nearest));
    if (distance < SPLIT_EDGE && (tab ? canSplit(tab, pane) : panes.length < MAX_PANES)) return { pane, side };
    return !tab || pane !== tab.pane ? { pane, index: Infinity } : null;
  }
  return null;
}

function showDropMark(target) {
  dropMark.hidden = !target;
  if (!target) return;
  let rect;
  if (target.side || target.index === Infinity) {
    // 새 칸이 들어갈 반쪽, 또는 옮겨 갈 칸 전체
    const r = target.pane.frames.getBoundingClientRect();
    const half = { left: { width: r.width / 2 }, right: { left: r.left + r.width / 2, width: r.width / 2 }, top: { height: r.height / 2 }, bottom: { top: r.top + r.height / 2, height: r.height / 2 } };
    rect = { left: r.left, top: r.top, width: r.width, height: r.height, ...half[target.side] };
    dropMark.className = 'drop-mark area';
  } else {
    // 탭 줄의 끼울 자리에 세로 막대
    const others = tabsOf(target.pane).filter((tab) => drag?.copy || tab !== drag?.tab); // 복제면 끄는 탭도 자리를 차지한다
    const bar = target.pane.bar.getBoundingClientRect();
    const ref = others[target.index]?.button.getBoundingClientRect();
    const last = others.at(-1)?.button.getBoundingClientRect();
    const x = ref ? ref.left : last ? last.right : target.pane.el.getBoundingClientRect().left;
    rect = { left: x - 1, top: target.pane.el.getBoundingClientRect().top, width: 2, height: Math.max(bar.height, TAB_BAR_PX) };
    dropMark.className = 'drop-mark line';
  }
  Object.assign(dropMark.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
}

function endTabDrag(e) {
  const current = drag;
  if (!current) return;
  drag = null;
  current.tab.button.removeEventListener('pointermove', moveTabDrag);
  if (current.tab.button.hasPointerCapture(e.pointerId)) current.tab.button.releasePointerCapture(e.pointerId);
  document.body.classList.remove('dragging-tab');
  current.tab.button.classList.remove('dragging');
  dropMark.hidden = true;
  if (!current.started) return;
  dragJustEnded = true;
  setTimeout(() => (dragJustEnded = false), 0);
  document.body.classList.remove('copying-tab');
  // 끄는 사이 놓을 칸이 사라졌으면(Ctrl+W) 아무것도 하지 않는다.
  const target = e.type === 'pointerup' && panes.includes(current.target?.pane) ? current.target : null;
  // 미리 보인 놓을 곳과 같은 판단(끄는 동안의 Ctrl)으로 복제할지 정한다.
  if (target && current.copy) duplicateTab(current.tab, target);
  else if (target?.side) splitTab(current.tab, target.side, target.pane);
  else if (target) moveTab(current.tab, target.pane, target.index);
}

/**
 * 새로 연 문서들을 놓을 곳에 둔다. 가장자리면 그쪽에 새 칸을 하나 만들어 모두 그 칸에 열고, 칸이면 그 칸(탭 줄이면 그 자리)에 연다.
 * 이미 연 문서면 그 탭을 옮긴다. 놓을 곳이 없으면 초점 칸에 연다.
 */
function placeOpened(list, target) {
  if (target && !panes.includes(target.pane)) target = null;
  const made = target?.side && panes.length < MAX_PANES ? splitPane(target.pane, target.side) : null;
  const pane = made ?? target?.pane ?? focused;
  let index = target?.index ?? Infinity;
  for (const opened of list) {
    const existing = tabs.find((tab) => tab.id === opened.id);
    // 이미 연 문서: 다른 칸이나 탭 줄의 자리로 옮긴다(같은 칸 가운데면 그 탭을 보이기만 한다).
    if (existing) existing.pane === pane && index === Infinity ? activate(existing) : moveTab(existing, pane, index);
    else {
      const tab = openTab(opened, null, true, pane);
      if (tab && index !== Infinity) moveTab(tab, pane, index);
    }
    if (index !== Infinity) index++;
  }
  // 열 수 있는 문서가 없어 새 칸이 비었으면 거둔다.
  if (made && !tabsOf(made).length) removePane(made);
}

/**
 * 탭을 복제한다: 같은 파일을 새 탭(새 문서 번호)으로, 보던 쪽·확대·보기 방식 그대로 연다. 복제본은 따로 넘기고 확대한다.
 * target은 놓을 곳({ pane, index } 또는 { pane, side }: 가장자리면 그쪽에 새 칸, 4칸이면 그 칸).
 */
async function duplicateTab(tab, target) {
  let opened;
  try {
    opened = await invoke('duplicate_document', { id: tab.id });
  } catch {
    toast(t.duplicateFailed);
    return;
  }
  viewerOf(tab)?.flushPosition?.(); // 원본이 모아 두던 읽던 위치까지 넘긴다
  if (!panes.includes(target.pane)) target = { pane: focused, index: Infinity };
  const pane = target.side && panes.length < MAX_PANES ? splitPane(target.pane, target.side) : target.pane;
  const copy = openTab(opened, viewState(tab), true, pane);
  if (copy && target.index !== undefined && target.index !== Infinity) moveTab(copy, pane, target.index);
}

// 사이드바의 파일을 문서 자리로 끌어 놓기: 탭 끌기와 같은 놓을 곳(가장자리면 나누기)을 쓴다. 누르기만 하면 지금처럼 초점 칸에 연다.
let fileDrag = null;

function startFileDrag(entry, row, e) {
  if (e.button !== 0) return;
  fileDrag = { entry, row, x: e.clientX, y: e.clientY, started: false, target: null };
  row.setPointerCapture(e.pointerId);
}

function moveFileDrag(e) {
  if (!fileDrag) return;
  if (!fileDrag.started) {
    if (Math.hypot(e.clientX - fileDrag.x, e.clientY - fileDrag.y) < DRAG_START_PX) return;
    fileDrag.started = true;
    document.body.classList.add('dragging-tab');
    fileDrag.row.classList.add('dragging');
  }
  fileDrag.target = dropTarget(e.clientX, e.clientY, null);
  showDropMark(fileDrag.target);
}

async function endFileDrag(e) {
  const current = fileDrag;
  if (!current) return;
  fileDrag = null;
  if (current.row.hasPointerCapture(e.pointerId)) current.row.releasePointerCapture(e.pointerId);
  document.body.classList.remove('dragging-tab');
  current.row.classList.remove('dragging');
  dropMark.hidden = true;
  if (!current.started) return;
  dragJustEnded = true;
  setTimeout(() => (dragJustEnded = false), 0);
  const target = e.type === 'pointerup' ? current.target : null;
  if (!target) return;
  if (!panes.includes(target.pane)) return;
  // 가장자리에 놓았으면 칸을 먼저 나눠 그 칸에 여는 중인 탭을 만든다.
  const pane = target.side && panes.length < MAX_PANES ? splitPane(target.pane, target.side) : target.pane;
  await openWithPendingTab(pane, current.entry, () => invoke('open_file', { path: current.entry.path }), target.side ? Infinity : (target.index ?? Infinity));
  refreshRecentUnhovered();
}

// Windows 탐색기에서 끌어오는 파일: Rust가 끄는 자리(drop-over)와 놓은 자리(documents의 값)를 알려 준다.
appWindow.listen('drop-over', ({ payload }) => showDropMark(dropTarget(payload.x, payload.y, null)));
appWindow.listen('drop-leave', () => (dropMark.hidden = true));

// ---- 지난번 상태: 열린 탭과 탭마다 보던 상태를 Rust가 앱 설정 폴더에 적어 둔다(경로는 Rust만 안다).
// 칸 번호(pane)와 그 칸에서 보이던 탭(shown)도 함께 적고, 칸 배치(나눔 나무)는 설정(layout)에 둔다.

/** 탭을 다시 열 때 쓸 보던 상태. 되살린 확대를 아직 적용하지 않은 탭(불러오지 않았거나 그리는 중)은 그 값을 그대로 둔다. */
function viewState(tab) {
  const { mode, fit, zoom, savedZoom, page, scroll } = tab;
  return { mode, fit, zoom: savedZoom !== 1 ? savedZoom : zoom, page, scroll };
}

let sessionTimer = null;
/** 탭 상태를 적는다. 자주 바뀌므로 묶어서 적고, now면 바로 적는다(창을 닫을 때). */
function saveSession(now = false) {
  clearTimeout(sessionTimer);
  const write = () => {
    const state = tabs.map((tab) => ({
      id: tab.id,
      view: { ...viewState(tab), pane: panes.indexOf(tab.pane), shown: tab.pane.active === tab },
    }));
    return invoke('save_session', { tabs: state, active: active?.id ?? null });
  };
  if (now) return write();
  sessionTimer = setTimeout(write, 300);
}

async function restoreSession() {
  const { tabs: saved, active: activeId } = await invoke('restore_session');
  // 되살리는 동안 사용자가 사이드바에서 연 문서가 있으면, 끝난 뒤에도 그 문서를 보이게 둔다.
  const picked = active;
  // 나눈 배치: 저장해 둔 나무를 따르고, 없으면(좌우 두 칸만 되던 때) 칸 번호로 좌우로 놓는다.
  const used = new Set(saved.map(({ view }) => view?.pane ?? 0));
  let tree = restoreLayout(loadPref('layout'));
  if (!tree && used.has(1) && used.has(0)) {
    const ratio = loadPref('splitRatio') ?? 0.5;
    tree = restoreLayout({ dir: 'row', children: [{ pane: 0 }, { pane: 1 }], sizes: [ratio, 1 - ratio] });
  }
  const byIndex = new Map();
  if (tree) {
    // 처음 만든 칸(0번)을 나무의 첫 잎으로 쓰고 나머지 잎마다 칸을 만든다.
    const toPanes = (node) => {
      if (node.saved !== undefined) {
        const pane = byIndex.size === 0 ? panes[0] : createPane();
        byIndex.set(node.saved, pane);
        return { pane };
      }
      return { dir: node.dir, sizes: node.sizes, children: node.children.map(toPanes) };
    };
    layout = toPanes(tree);
    applyLayout();
  }
  for (const { opened, view } of saved) openTab(opened, view, false, byIndex.get(view?.pane ?? 0) ?? panes[0]);
  // 탭이 하나도 없는 칸은 없앤다.
  for (const pane of [...panes]) if (!tabsOf(pane).length && !pendingTabs.some((other) => other.pane === pane)) removePane(pane);
  // 칸마다 보이던 탭을 보이고, 마지막에 초점 칸의 탭을 고른다.
  for (const pane of panes) {
    const own = tabsOf(pane);
    const shown = own.find((tab) => saved.find((entry) => entry.opened.id === tab.id)?.view?.shown) ?? own[0];
    if (shown) activate(shown);
  }
  const tab = tabs.find((candidate) => candidate.id === activeId);
  if (tab) activate(tab);
  if (picked && tabs.includes(picked)) activate(picked);
  // 칸 번호를 나무 순서로 새로 매겼으므로(배치는 이미 적었다) 탭의 칸 번호도 바로 적어 둘이 어긋나지 않게 한다.
  if (tree) await saveSession(true);
}

function cycleTab(step) {
  const own = tabsOf(focused);
  if (own.length < 2) return;
  activate(own[(own.indexOf(active) + step + own.length) % own.length]);
}

/** 상단바를 초점 칸의 탭에 맞춘다. 창 제목은 늘 앱 이름이다(작업 표시줄에 파일 이름을 붙이지 않는다). */
function showToolbar() {
  const tab = active;
  document.body.classList.toggle('has-doc', !!tab);
  document.body.classList.toggle('paged', !!tab && isPaged(tab.fmt));
  $('empty').hidden = tabs.length > 0 || pendingTabs.length > 0;
  if (!tab) return;
  viewButton.replaceChildren(
    lineIcon(VIEW_ICONS[tab.mode]),
    Object.assign(document.createElement('span'), { textContent: `${MODE_LABELS[tab.mode]} · ${FIT_LABELS[tab.fit]}` }),
    lineIcon('chevronDown'),
  );
  outlineButton.hidden = !tab.hasOutline;
  outlineButton.setAttribute('aria-pressed', String(!!tab.outlineShown));
  notesButton.hidden = !tab.hasNotes;
  slideshowButton.hidden = !tab.hasSlideshow;
  notesButton.setAttribute('aria-pressed', String(tab.notesShown));
  zoomLabel.textContent = `${Math.round(tab.zoom * 100)}%`;
}

/** 실행 인자·끌어다 놓기·두 번째 실행으로 들어온 문서를 탭으로 연다. 창에 끌어다 놓았으면 놓은 자리(at)에 맞춰 칸을 고르거나 나눈다. */
async function takeDocuments(event) {
  const at = event?.payload;
  dropMark.hidden = true;
  const list = await invoke('take_documents');
  if (at) placeOpened(list, dropTarget(at.x, at.y, null));
  else for (const opened of list) openTab(opened);
  if (list.length) refreshRecent();
}

// ---- 렌더러 알림(web/src/main.js의 report). 같은 출처 iframe이 parent.viewerHost.report(json, 그 창)을 부른다.

window.viewerHost = {
  report(json, source) {
    const tab = tabs.find((candidate) => candidate.frame.contentWindow === source);
    if (!tab) return;
    const { event, ...data } = JSON.parse(json);
    switch (event) {
      case 'outline':
        tab.hasOutline = true;
        // 목차 칸을 열어 두고 쓰던 사람에게는 목차가 있는 문서마다 칸을 연다(다 그린 뒤). 나눠서 좁아진 칸에서는 문서 자리가 모자라 열지 않는다.
        if (loadPref('outlineDocked') && !tab.outlineShown && tab.pane.el.clientWidth >= OUTLINE_MIN_PANE_PX) {
          if (tab.loading) tab.openOutlineWhenReady = true;
          else viewerOf(tab)?.openOutline();
        }
        break;
      case 'outlinePanel':
        tab.outlineShown = data.open;
        // 사용자가 직접 열고 닫은 것만 기억한다(문서를 닫거나 잠재울 때는 알림이 오지 않는다).
        savePref('outlineDocked', data.open);
        break;
      case 'notes':
        tab.hasNotes = true;
        break;
      case 'slideshow':
        tab.hasSlideshow = true;
        break;
      case 'slideshowEnd':
        endPresenting(tab, data.page);
        return;
      case 'shrink':
        tab.zoom = data.value;
        saveSession();
        break;
      case 'position':
        if (data.page !== undefined) tab.page = data.page;
        if (data.scroll !== undefined) tab.scroll = data.scroll;
        saveSession();
        return;
      case 'firstPage':
      case 'error':
        tab.loading = false;
        showPaneLoading(tab.pane);
        break;
      case 'done':
        tab.loading = false;
        showPaneLoading(tab.pane);
        if (tab === active) showToolbar();
        if (tab.openOutlineWhenReady && !tab.outlineShown) viewerOf(tab)?.openOutline();
        tab.openOutlineWhenReady = false;
        // 지난번 확대 비율로 되돌린다(렌더러는 처음 크기로 연다).
        if (tab.savedZoom !== 1) viewerOf(tab)?.setZoom(tab.savedZoom);
        tab.savedZoom = 1;
        tab.done = true;
        findInTab(tab);
        return;
      case 'printProgress':
        if (tab.printing !== 'preparing') return;
        tab.print.progress = data;
        if (tab.print.cardShown) showPrintProgress(tab.pane);
        return;
      case 'printReady':
        if (tab.printing === 'preparing') startPrint(tab, data);
        return;
      case 'printOriginal':
        // PDF 원본을 내장 PDF 뷰어로 인쇄한다: 인쇄 창과 뒷정리는 렌더러가 맡는다.
        stopPreparing(tab, false);
        return;
      case 'printFailed':
        stopPreparing(tab, false);
        toast(t.printFailed);
        return;
      case 'printBlocked':
        stopPreparing(tab, false);
        toast(t.printBlocked);
        return;
      case 'printCancelled':
        stopPreparing(tab, false);
        return;
      default:
        return;
    }
    if (tab === active) showToolbar();
  },
};

// ---- 인쇄: 모든 쪽을 인쇄용 층에 그린 뒤(preparePrint → printReady) iframe을 인쇄하고, 끝나면 층을 걷는다.
// 쪽 수 상한은 없다. 그리는 동안 칸에 진행 카드(쪽 수·막대·취소)를 띄운다. 금방 끝나는 짧은 문서에서 깜빡이지 않게
// PRINT_CARD_DELAY_MS 뒤에 보인다.

const PRINT_CARD_DELAY_MS = 300;
// PDF는 쪽을 다시 그리지 않고 원본을 WebView2 내장 PDF 뷰어로 인쇄한다(쪽 수와 상관없이 인쇄 창이 바로 뜬다).
// Windows에서만: macOS WKWebView는 iframe 인쇄가 앱 창 인쇄로 바뀐다. 내장 뷰어가 없으면 렌더러가 지금 방식으로 넘어간다.
const PRINT_ORIGINAL_PDF = navigator.userAgent.includes('Windows');

function createPrintProgress() {
  const el = document.createElement('div');
  el.className = 'print-progress';
  el.hidden = true;
  const card = document.createElement('div');
  card.className = 'print-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', t.printPreparing);
  const title = Object.assign(document.createElement('h2'), { textContent: t.printPreparing });
  const count = Object.assign(document.createElement('div'), { className: 'print-count' });
  count.setAttribute('aria-live', 'polite');
  const bar = document.createElement('div');
  bar.className = 'print-bar';
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', t.printPreparing);
  bar.setAttribute('aria-valuemin', '0');
  const fill = document.createElement('i');
  bar.appendChild(fill);
  const cancel = Object.assign(document.createElement('button'), { type: 'button', className: 'text-button', textContent: t.printCancel });
  const row = Object.assign(document.createElement('div'), { className: 'print-actions' });
  row.appendChild(cancel);
  card.append(title, count, bar, row);
  el.appendChild(card);
  return { el, count, bar, fill, cancel };
}

/** 칸에 보이는 탭이 인쇄 준비 중이면 진행 카드를 보인다. */
function showPrintProgress(pane) {
  const tab = pane.shownPending ? null : pane.active;
  const print = tab?.printing === 'preparing' ? tab.print : null;
  const view = pane.print;
  const wasHidden = view.el.hidden;
  view.el.hidden = !print?.cardShown;
  if (view.el.hidden) {
    // 카드 안(취소 단추)에 있던 초점은 카드를 띄우기 전 자리로 돌려준다(닫히면 초점이 body로 사라진다).
    const lost = document.activeElement === document.body || view.el.contains(document.activeElement);
    if (!wasHidden && lost) (view.returnFocus?.isConnected ? view.returnFocus : $('print')).focus();
    return;
  }
  if (wasHidden) view.returnFocus = document.activeElement;
  const { done = 0, total = 0 } = print.progress ?? {};
  view.count.textContent = total ? t.printPages(done, total) : '';
  view.fill.style.width = total ? `${(100 * done) / total}%` : '0%';
  view.bar.setAttribute('aria-valuemax', String(total || 1));
  view.bar.setAttribute('aria-valuenow', String(done));
  view.cancel.onclick = () => cancelPrint(tab);
  if (wasHidden) view.cancel.focus();
}

function requestPrint() {
  const tab = active;
  if (!tab || !viewerOf(tab) || tab.printing === 'preparing') return;
  // 지난 인쇄의 afterprint가 오지 않았으면(인쇄 창이 뜨지 않음) 그 인쇄를 정리하고 다시 시작한다.
  if (tab.printing === 'printing') endPrint(tab);
  tab.printing = 'preparing';
  tab.print = { progress: null, cardShown: false };
  tab.print.timer = setTimeout(() => {
    if (tab.printing !== 'preparing') return;
    tab.print.cardShown = true;
    showPrintProgress(tab.pane);
  }, PRINT_CARD_DELAY_MS);
  viewerOf(tab).preparePrint({ original: PRINT_ORIGINAL_PDF });
}

function cancelPrint(tab) {
  if (tab?.printing === 'preparing') viewerOf(tab)?.cancelPrint();
}

/** 인쇄 준비가 끝났다(인쇄 창으로 넘어가거나, 실패·취소). 진행 카드를 걷는다. */
function stopPreparing(tab, printing) {
  clearTimeout(tab.print?.timer);
  tab.print = null;
  tab.printing = printing;
  showPrintProgress(tab.pane);
}

function startPrint(tab, size) {
  stopPreparing(tab, 'printing');
  const win = tab.frame.contentWindow;
  // 첫 쪽이 가로로 길면 용지도 가로로(Android는 인쇄 속성으로 정한다).
  const orientation = win.document.createElement('style');
  if (size.width > size.height) orientation.textContent = '@page { size: landscape; }';
  win.document.head.appendChild(orientation);
  const done = () => endPrint(tab);
  tab.endPrint = () => {
    win.removeEventListener('afterprint', done);
    orientation.remove();
    win.viewer?.finishPrint();
  };
  win.addEventListener('afterprint', done, { once: true });
  win.print();
}

/** 인쇄 창이 닫혔다(또는 끝내 뜨지 않은 지난 인쇄를 정리한다). 인쇄용 층을 걷는다. */
function endPrint(tab) {
  tab.endPrint?.();
  tab.endPrint = null;
  tab.printing = false;
}

// ---- 확대·축소: WebView 전체 확대(상단바까지 커짐) 대신 렌더러가 문서만 키운다(window.viewer.setZoom).

/** 단추·단축키 한 번에 바꾸는 배수 */
const ZOOM_STEP = 1.25;
/** 마우스 Ctrl+휠 1px당 확대 정도(한 칸 100px에 약 16%) */
const WHEEL_ZOOM_RATE = 0.0015;
/** 터치패드 오므리기 1px당 확대 정도. 오므리기는 작은 소수 delta로 오므로 크게 잡아 손가락 벌린 만큼 바로 따라오게 한다. */
const PINCH_ZOOM_RATE = 0.01;
/** 이보다 작은 Ctrl+휠 delta는 터치패드 오므리기로 본다. 마우스 휠은 한 칸에 100px(화면 배율 200%에서도 50px)이고 오므리기는 한 번에 몇 px다. */
const PINCH_DELTA_MAX = 30;

function setZoom(value, focusX, focusY) {
  // 첫 쪽을 그리기 전에는 렌더러가 쪽 있는 문서인지 아직 모른다(쪽 없는 문서처럼 CSS 확대가 걸려 풀리지 않는다).
  if (!active || active.loading) return;
  const applied = viewer()?.setZoom(value, focusX, focusY);
  if (!applied) return;
  active.zoom = applied;
  showToolbar();
}

/** Ctrl+휠: 문서 안에서는 마우스 아래 자리, 셸(상단바·탐색기) 위에서는 문서 가운데를 기준으로 키운다. 터치패드 오므리기도 Ctrl+휠로 온다. */
function onWheel(e) {
  if (!e.ctrlKey) return;
  e.preventDefault(); // 문서가 없어도 WebView 전체 확대는 막는다.
  // 문서 위에서 굴렸으면 그 칸을 다룬다(나눈 화면에서 초점이 없는 칸 위).
  const tab = tabOfWindow(e.view);
  if (tab) focusPane(tab.pane);
  if (!active) return;
  const dy = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * WHEEL_LINE_PX : e.deltaY;
  const pinch = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL && Math.abs(dy) < PINCH_DELTA_MAX;
  const rate = pinch ? PINCH_ZOOM_RATE : WHEEL_ZOOM_RATE;
  // 문서 안에서 온 휠이면 마우스 자리를 기준으로, 셸(상단바·탐색기)에서 온 휠이면 문서 가운데를 기준으로 키운다.
  const inDoc = e.view !== window;
  setZoom(active.zoom * Math.exp(-dy * rate), inDoc ? e.clientX : undefined, inDoc ? e.clientY : undefined);
}

$('zoom-in').addEventListener('click', () => active && setZoom(active.zoom * ZOOM_STEP));
$('zoom-out').addEventListener('click', () => active && setZoom(active.zoom / ZOOM_STEP));
zoomLabel.addEventListener('click', () => setZoom(1));
addEventListener('wheel', onWheel, { passive: false });

// ---- 상단바·단축키

$('search').addEventListener('click', () => viewer()?.openSearch());
outlineButton.addEventListener('click', () => viewer()?.openOutline());
$('print').addEventListener('click', requestPrint);
slideshowButton.addEventListener('click', () => startPresenting(false));

// ---- 슬라이드 쇼: 셸은 창을 전체 화면으로 하고 다른 칸·상단바·탐색기를 감춘 채 그 탭의 문서 자리를 창 가득 펼친다.
// 넘기기·끝내기는 렌더러(web/src/slideshow.js)가 맡고, 끝나면 'slideshowEnd'를 알린다.

/** 슬라이드 쇼 중인 탭 */
let presenting = null;

async function startPresenting(fromCurrent) {
  const tab = active;
  if (presenting || !tab?.hasSlideshow || tab.loading) return;
  presenting = tab;
  hideMenu();
  tab.pane.el.classList.add('presenting-pane');
  document.body.classList.add('presenting');
  await appWindow.setFullscreen(true).catch(() => {});
  tab.frame.focus();
  await viewerOf(tab)?.startSlideshow(fromCurrent);
}

function endPresenting(tab, page) {
  if (presenting !== tab) return;
  presenting = null;
  tab.pane.el.classList.remove('presenting-pane');
  document.body.classList.remove('presenting');
  appWindow.setFullscreen(false).catch(() => {});
  if (page !== undefined) tab.page = page;
  saveSession();
}

notesButton.addEventListener('click', () => {
  active.notesShown = !active.notesShown;
  viewer()?.setNotes(active.notesShown);
  showToolbar();
});
// 보기 방식·맞춤: 단추 하나를 누르면 메뉴로 고른다(기본 select는 Windows 목록 상자로 떠서 셸과 어울리지 않는다).
function setView(change) {
  Object.assign(active, change);
  if (change.mode) viewer()?.setMode(active.mode);
  if (change.fit) viewer()?.applyFit(active.fit);
  savePref(`view:${settingsGroup(active.fmt)}`, { mode: active.mode, fit: active.fit });
  saveSession();
  showToolbar();
}

viewButton.addEventListener('click', () => {
  const rect = viewButton.getBoundingClientRect();
  showMenu(rect.left, rect.bottom + 4, [
    { heading: t.viewMode },
    ...Object.entries(MODE_LABELS).map(([mode, label]) => ({
      label,
      icon: VIEW_ICONS[mode],
      checked: active.mode === mode,
      run: () => setView({ mode }),
    })),
    'separator',
    { heading: t.fit },
    ...Object.entries(FIT_LABELS).map(([fit, label]) => ({
      label,
      icon: FIT_ICONS[fit],
      checked: active.fit === fit,
      run: () => setView({ fit }),
    })),
  ]);
});

/** 셸과 iframe 어디에 초점이 있어도 같은 단축키를 쓴다. 브라우저 기본 동작(셸 인쇄·페이지 찾기)은 막는다. */
function onKey(e) {
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  // 슬라이드 쇼 중에는 넘기기·끝내기를 렌더러(slideshow.js)가 받는다. 셸 단축키(탭 닫기 등)는 쓰지 않는다.
  // 셸에 초점이 남아 있으면(문서 밖을 눌렀을 때) 끝내기만 여기서 받고 초점을 문서로 돌려준다.
  if (presenting) {
    if (e.view === window) {
      if (e.key === 'Escape') viewerOf(presenting)?.stopSlideshow();
      presenting?.frame.focus();
    }
    if (ctrl && ['w', 'o', 'p', 'f', 'tab', '\\', '=', '+', '-', '0'].includes(key)) e.preventDefault();
    return;
  }
  if (key === 'f5' && !ctrl && active?.hasSlideshow) startPresenting(e.shiftKey);
  else if (ctrl && e.shiftKey && key === 'o') openFiles();
  else if (ctrl && key === 'o') pickFolder();
  else if (ctrl && key === 'tab') cycleTab(e.shiftKey ? -1 : 1);
  else if (ctrl && e.shiftKey && key === 't') reopenClosedTab();
  else if (ctrl && key === 'w' && focused?.shownPending) closePendingTab(focused.shownPending);
  else if (ctrl && key === 'w' && active) closeTab(active);
  else if (ctrl && key === '\\' && active) splitTab(active);
  else if (ctrl && e.shiftKey && key === 'f') openFolderSearch();
  else if (ctrl && key === 'f' && active) viewer()?.openSearch();
  else if (ctrl && key === 'p' && active) requestPrint();
  else if (e.key === 'Escape' && active?.printing === 'preparing') cancelPrint(active);
  else if (e.key === 'Escape' && active) viewer()?.closeOverlay();
  // 확대 키는 문서가 없어도 막는다(WebView2 확대 조작을 켜 두어 막지 않으면 셸 전체가 커진다. main.rs 참고).
  else if (ctrl && (key === '=' || key === '+')) active && setZoom(active.zoom * ZOOM_STEP);
  else if (ctrl && key === '-') active && setZoom(active.zoom / ZOOM_STEP);
  else if (ctrl && key === '0') setZoom(1);
  else return;
  e.preventDefault();
}
addEventListener('keydown', onKey);

let toastTimer = null;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('shown'), 4000);
}

function hideToast() {
  clearTimeout(toastTimer);
  $('toast').classList.remove('shown');
}

// ---- 앱 업데이트(src-tauri/src/update.rs). 처음 뜰 때 한 번 확인해, 새 버전이 있으면 상단바 아래 띠로 알린다.
// 더보기 메뉴의 '업데이트 확인'으로 언제든 다시 확인하고, 그때는 새 버전이 없거나 확인하지 못한 것도 알린다.

const updateBar = $('update-bar');
const updateText = $('update-text');
let updateChecking = false;

async function checkUpdate(manual = false) {
  // 확인하는 중이거나 받는 중(update-now가 막힘)에는 다시 확인하지 않는다. 받는 중에 확인하면 받을 업데이트가 바뀐다.
  if (updateChecking || $('update-now').disabled) return;
  updateChecking = true;
  if (manual) toast(t.updateChecking);
  let result;
  try {
    result = await invoke('check_update');
  } catch {
    if (manual) toast(t.updateCheckFailed);
    return;
  } finally {
    updateChecking = false;
  }
  if (result.status === 'available') {
    updateText.textContent = t.updateAvailable(result.version);
    updateBar.hidden = false;
    if (manual) hideToast();
  } else if (manual) toast(result.status === 'upToDate' ? t.upToDate : t.updateDevBuild);
}

// 파일·폴더 열기는 상단바 한 곳에 둔다(탐색기를 숨겨도 쓸 수 있다). 빈 화면과 폴더 없는 탐색기에도 같은 단추가 있다.
const openButton = $('open-menu');
openButton.append(lineIcon('chevronDown'));
openButton.addEventListener('click', () => {
  const rect = openButton.getBoundingClientRect();
  showMenu(rect.left, rect.bottom + 4, [
    { label: t.openFile, icon: 'file', hint: 'Ctrl+Shift+O', run: openFiles },
    { label: t.openFolder, icon: 'openFolder', hint: 'Ctrl+O', run: pickFolder },
  ]);
});

const moreButton = $('more-menu');
moreButton.addEventListener('click', async () => {
  const version = await window.__TAURI__.app.getVersion().catch(() => null);
  const rect = moreButton.getBoundingClientRect();
  // 오른쪽 끝 단추라 메뉴 오른쪽을 단추 오른쪽에 맞춘다(showMenu가 화면 안으로 당긴다).
  showMenu(rect.right, rect.bottom + 4, [
    ...(version ? [{ heading: t.appVersion(version) }] : []),
    { label: t.checkUpdate, icon: 'refresh', run: () => checkUpdate(true) },
  ]);
});

$('update-later').addEventListener('click', () => (updateBar.hidden = true));
/** 받는 동안 단추를 막는다. */
function setUpdateBusy(busy) {
  $('update-now').disabled = busy;
  $('update-later').disabled = busy;
}

$('update-now').addEventListener('click', async () => {
  setUpdateBusy(true);
  updateText.textContent = t.updateDownloading(null);
  const stop = await appWindow.listen('update-progress', ({ payload }) => {
    const { downloaded, total } = payload;
    updateText.textContent = total && downloaded >= total ? t.updateInstalling : t.updateDownloading(total ? Math.floor((downloaded / total) * 100) : null);
  });
  // Windows는 설치 프로그램이 앱을 바로 닫으므로, 보던 탭을 먼저 적어 둔다.
  for (const tab of tabs) viewerOf(tab)?.flushPosition?.();
  await saveSession(true).catch(() => {});
  try {
    await invoke('install_update'); // 성공하면 앱이 다시 시작한다
  } catch {
    stop();
    updateBar.hidden = true;
    setUpdateBusy(false);
    toast(t.updateFailed);
  }
});

// ---- 폴더 탐색기: 고른 폴더 아래를 펼칠 때마다 읽는다(Rust가 그 폴더 밖은 막는다).

const explorer = $('explorer');
const tree = $('tree');
/** 펼쳐 둔 폴더(다음에 열 때도 펼친다) */
const expanded = new Set(loadPref('expanded') ?? []);

function showExplorer(visible) {
  explorer.classList.toggle('collapsed', !visible);
  $('explorer-resizer').hidden = !visible;
  $('toggle-explorer').setAttribute('aria-pressed', String(visible));
  savePref('explorer', visible);
}

/** 탐색기 탭: 'folder'(고른 폴더) 또는 'recent'(즐겨찾기·최근 문서). 마지막으로 고른 탭을 기억한다. */
const explorerTabs = { folder: { tab: $('tab-folder'), panel: $('folder-panel') }, recent: { tab: $('tab-recent'), panel: $('recent') } };

function showExplorerTab(name) {
  for (const [key, { tab, panel }] of Object.entries(explorerTabs)) {
    tab.setAttribute('aria-selected', String(key === name));
    tab.tabIndex = key === name ? 0 : -1; // Tab 키는 고른 탭에만 서고, 탭 사이는 화살표로 옮긴다
    panel.hidden = key !== name;
  }
  savePref('explorerTab', name);
}

for (const [name, { tab }] of Object.entries(explorerTabs)) {
  tab.addEventListener('click', () => showExplorerTab(name));
  tab.addEventListener('keydown', (e) => {
    const next = { ArrowLeft: 'folder', Home: 'folder', ArrowRight: 'recent', End: 'recent' }[e.key];
    if (!next || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    showExplorerTab(next);
    explorerTabs[next].tab.focus();
  });
}
showExplorerTab(loadPref('explorerTab') === 'recent' ? 'recent' : 'folder');

/** 폴더 하나를 읽어 list 아래에 항목을 단다. */
async function fill(list, path) {
  list.dataset.path = path;
  let entries;
  try {
    entries = await invoke('list_folder', { path, extensions: EXTENSIONS });
  } catch {
    toast(t.folderFailed);
    return;
  }
  list.replaceChildren(...entries.map(entryItem));
}

/** 항목이 든 목록을 다시 읽는다(이름 바꾸기·지우기 뒤). 펼쳐 둔 폴더는 다시 펼친다. */
function refreshList(list) {
  return fill(list, list.dataset.path);
}

function entryItem(entry) {
  const item = document.createElement('li');
  item.setAttribute('role', 'treeitem');
  item.entry = entry;
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'tree-row';
  row.title = entry.name;
  const name = document.createElement('span');
  name.className = 'tree-name';
  name.textContent = entry.name;
  const twisty = entry.dir ? lineIcon('chevron') : document.createElement('span');
  twisty.classList.add('twisty');
  row.append(twisty, entry.dir ? folderIcon() : fileIcon(formatOf(entry.name)), name);
  item.appendChild(row);
  if (entry.dir) {
    item.setAttribute('aria-expanded', 'false');
    let children = null;
    const toggle = async (open) => {
      item.setAttribute('aria-expanded', String(open));
      if (open) expanded.add(entry.path);
      else expanded.delete(entry.path);
      savePref('expanded', [...expanded]);
      if (open && !children) {
        children = document.createElement('ul');
        children.setAttribute('role', 'group');
        item.appendChild(children);
        await fill(children, entry.path);
      }
      if (children) children.hidden = !open;
    };
    row.addEventListener('click', () => toggle(item.getAttribute('aria-expanded') !== 'true'));
    if (expanded.has(entry.path)) toggle(true);
  } else {
    row.addEventListener('click', () => !dragJustEnded && openEntry(entry));
    row.addEventListener('pointerdown', (e) => startFileDrag(entry, row, e));
    row.addEventListener('pointermove', moveFileDrag);
    row.addEventListener('pointerup', endFileDrag);
    row.addEventListener('pointercancel', endFileDrag);
  }
  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    row.focus();
    showMenu(e.clientX, e.clientY, entryActions(item));
  });
  row.addEventListener('keydown', (e) => {
    if (e.key === 'F2') startRename(item);
    else if (e.key === 'Delete') trashEntry(item);
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      const rect = row.getBoundingClientRect();
      showMenu(rect.left + 24, rect.bottom, entryActions(item));
    } else return;
    e.preventDefault();
  });
  return item;
}

async function openEntry(entry) {
  const tab = await openWithPendingTab(focused, entry, () => invoke('open_file', { path: entry.path }));
  refreshRecentUnhovered();
  return tab;
}

// ---- 폴더에서 찾기(folder-search.js): 결과를 누르면 그 문서를 열고, 다 그려지면 같은 글을 문서 안에서 찾는다.

const folderSearch = createFolderSearch({
  head: $('explorer-head'),
  tree,
  invoke,
  openFound: async (file, find) => {
    const tab = await openEntry(file);
    if (!tab) return;
    tab.find = find;
    if (tab.done) findInTab(tab);
  },
});

/** 폴더에서 찾기로 연 탭이면 그 글을 문서 안에서 찾는다. */
function findInTab(tab) {
  if (!tab.find) return;
  viewerOf(tab)?.openSearch(tab.find);
  tab.find = null;
}

async function openFolderSearch() {
  if (!tree.dataset.path) return pickFolder();
  showExplorer(true);
  showExplorerTab('folder');
  folderSearch.open();
}

// ---- 파일 관리: 우클릭 메뉴(F2 이름 바꾸기, Del 휴지통). Rust가 고른 폴더 밖은 막는다.

function entryActions(item) {
  const { entry } = item;
  return [
    !entry.dir && { label: t.open, run: () => openEntry(entry) },
    { label: t.rename, hint: 'F2', run: () => startRename(item) },
    { label: t.reveal, run: () => invoke('reveal_entry', { path: entry.path }).catch(() => toast(t.actionFailed)) },
    { label: t.copyPath, run: () => navigator.clipboard.writeText(entry.path).then(() => toast(t.pathCopied), () => toast(t.actionFailed)) },
    'separator',
    { label: t.trash, hint: 'Del', danger: true, run: () => trashEntry(item) },
  ].filter(Boolean);
}

/** 이름을 바꾼 항목(폴더면 그 아래까지)의 '펼쳐 둔 폴더' 기억을 새 경로로 옮긴다. */
function moveExpanded(from, to) {
  for (const path of [...expanded]) {
    if (path === from || path.startsWith(`${from}\\`) || path.startsWith(`${from}/`)) {
      expanded.delete(path);
      expanded.add(to + path.slice(from.length));
    }
  }
  savePref('expanded', [...expanded]);
}

/** 이름 칸을 입력칸으로 바꾼다. Enter·초점 잃음이면 바꾸고 Esc면 그만둔다. 파일은 확장자 앞까지만 고른다. */
function startRename(item) {
  const { entry } = item;
  const row = item.querySelector(':scope > .tree-row');
  const name = row.querySelector('.tree-name');
  const input = document.createElement('input');
  input.className = 'tree-rename';
  input.value = entry.name;
  input.setAttribute('aria-label', t.rename);
  name.replaceWith(input);
  input.focus();
  const dot = entry.dir ? -1 : entry.name.lastIndexOf('.');
  input.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
  let done = false;
  const finish = async (apply) => {
    if (done) return;
    done = true;
    const next = input.value.trim();
    input.replaceWith(name);
    row.focus();
    if (!apply || !next || next === entry.name) return;
    try {
      const changed = await invoke('rename_entry', { path: entry.path, name: next });
      moveExpanded(entry.path, changed.path);
      if (!entry.dir) {
        for (const tab of tabs.filter((candidate) => changed.ids.includes(candidate.id))) {
          tab.name = next;
          tab.label.textContent = next;
          tab.button.title = next;
          tab.frame.title = next;
        }
      }
      await refreshList(item.parentElement);
      refreshRecent();
    } catch (error) {
      toast(error === 'exists' ? t.renameExists : error === 'invalid' ? t.renameInvalid : t.actionFailed);
    }
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 이름 칸의 F2·Del·Enter가 행 단축키로 가지 않게
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    // 막지 않으면 Enter가 초점이 돌아간 행 단추를 눌러 옛 경로로 파일을 연다.
    e.preventDefault();
    finish(e.key === 'Enter');
  });
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('blur', () => finish(true));
}

async function trashEntry(item) {
  const { entry } = item;
  try {
    const changed = await invoke('trash_entry', { path: entry.path, title: t.trash, message: t.trashMessage(entry.name) });
    if (!changed) return;
    for (const tab of tabs.filter((candidate) => changed.ids.includes(candidate.id))) closeTab(tab);
    await refreshList(item.parentElement);
    refreshRecent();
  } catch {
    toast(t.actionFailed);
  }
}

// ---- 우클릭 메뉴

const menu = document.createElement('div');
menu.className = 'menu';
menu.setAttribute('role', 'menu');
menu.hidden = true;
document.body.appendChild(menu);

function hideMenu() {
  menu.hidden = true;
}

/** items: { label, icon?, checked?, hint?, danger?, run }, { heading } 또는 'separator' */
function showMenu(x, y, items) {
  const checkable = items.some((item) => item.checked !== undefined);
  menu.replaceChildren(
    ...items.map((item) => {
      if (item === 'separator') {
        const line = document.createElement('div');
        line.className = 'menu-separator';
        return line;
      }
      if (item.heading) {
        const heading = document.createElement('div');
        heading.className = 'menu-heading';
        heading.textContent = item.heading;
        return heading;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', checkable ? 'menuitemradio' : 'menuitem');
      button.classList.toggle('danger', !!item.danger);
      if (checkable) {
        button.setAttribute('aria-checked', String(!!item.checked));
        const check = item.checked ? lineIcon('check') : document.createElement('span');
        check.classList.add('menu-check');
        button.append(check);
      }
      if (item.icon) button.append(lineIcon(item.icon));
      const label = document.createElement('span');
      label.className = 'menu-label';
      label.textContent = item.label;
      button.append(label);
      if (item.hint) {
        const hint = document.createElement('kbd');
        hint.textContent = item.hint;
        button.append(hint);
      }
      button.addEventListener('click', () => {
        hideMenu();
        item.run();
      });
      return button;
    }),
  );
  menu.hidden = false;
  // 화면 밖으로 나가지 않게 놓는다.
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, innerWidth - width - 4)}px`;
  menu.style.top = `${Math.min(y, innerHeight - height - 4)}px`;
  (menu.querySelector('[aria-checked="true"]') ?? menu.querySelector('button'))?.focus();
}

menu.addEventListener('keydown', (e) => {
  const buttons = [...menu.querySelectorAll('button')];
  const index = buttons.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') buttons[(index + 1) % buttons.length].focus();
  else if (e.key === 'ArrowUp') buttons[(index - 1 + buttons.length) % buttons.length].focus();
  else if (e.key === 'Escape') hideMenu();
  else return;
  e.preventDefault();
});
addEventListener('pointerdown', (e) => !menu.contains(e.target) && hideMenu(), true);
addEventListener('blur', hideMenu);

async function showFolder(folder) {
  $('folder-name').querySelector('span').textContent = folder?.name ?? '';
  $('folder-name').title = folder ? `${folder.path}\n${t.changeFolder}` : '';
  $('explorer-head').hidden = !folder;
  $('no-folder').hidden = !!folder;
  folderSearch.reset();
  tree.replaceChildren();
  if (folder) await fill(tree, folder.path);
}

// ---- 나눈 화면 함께 스크롤: 켜 두면 한 칸에서 스크롤하거나 쪽을 넘길 때 다른 칸의 보이는 탭도 같은 자리로 간다.
// 쪽 있는 문서끼리는 같은 쪽과 쪽 안 위치로, 표끼리는 같은 행·열 자리로, 그 밖에는 문서 전체에서 내려온 비율로 맞춘다
// (web/src/main.js getSyncPosition). 쪽 있는 문서는 켤 때 서로 어긋나 있던 쪽 차이를 그대로 두고 함께 움직인다: 쪽이 늘어난
// 새 판본은 같은 내용이 보이게 맞춰 놓고 켜면 된다.
// 마지막으로 사람이 만진 탭(syncLeader)만 다른 탭을 이끈다. 따라 움직인 탭의 스크롤·쪽 바뀜은 늦게 와도 되받지 않는다.

let syncScroll = loadPref('syncScroll') ?? false;
let syncLeader = null;
let syncFrame = 0;

const syncPage = (tab) => {
  const position = viewerOf(tab)?.getSyncPosition?.();
  return position?.page === undefined ? null : position.page + position.within;
};

function setSyncScroll(on) {
  syncScroll = on;
  savePref('syncScroll', on);
  $('sync-scroll').setAttribute('aria-pressed', String(on));
  for (const tab of tabs) tab.syncShift = 0;
  if (!on || !active) return;
  syncLeader = active;
  const base = syncPage(active);
  for (const { active: tab } of panes) {
    const page = tab && base !== null ? syncPage(tab) : null;
    if (page !== null) tab.syncShift = Math.round(page - base);
  }
  followScroll(active);
}

function followScroll(source) {
  if (!syncScroll || panes.length < 2 || syncFrame || source !== (syncLeader ?? active) || source.pane.active !== source) return;
  syncFrame = requestAnimationFrame(() => {
    syncFrame = 0;
    const position = viewerOf(source)?.getSyncPosition?.();
    if (!position) return;
    for (const { active: target } of panes) {
      if (!target || target === source || target.loading) continue;
      const shift = (target.syncShift ?? 0) - (source.syncShift ?? 0);
      viewerOf(target)?.setSyncPosition?.(position.page === undefined ? position : { ...position, page: position.page + shift });
    }
  });
}

$('sync-scroll').setAttribute('aria-pressed', String(syncScroll));
$('sync-scroll').addEventListener('click', () => setSyncScroll(!syncScroll));

// ---- 파일 열기·즐겨찾기·최근 문서. 목록은 Rust(src-tauri/src/recent.rs)가 들고 있고, 셸은 그 목록에 있는 문서만 다시 연다.

/** 최근 문서(즐겨찾기 아닌 것) 중 보이는 수 */
const RECENT_SHOWN = 10;
/** 빈 화면에 목록마다 보이는 수(탐색기 목록의 앞부분. 옮기거나 지운 문서는 뺀다) */
const START_SHOWN = 5;

async function refreshRecent() {
  const items = await invoke('recent_documents').catch(() => []);
  const favorites = items.filter((item) => item.favorite);
  const recent = items.filter((item) => !item.favorite).slice(0, RECENT_SHOWN); // 별을 붙인 문서는 즐겨찾기에만 보인다
  fillRecent('favorite-list', favorites);
  fillRecent('recent-list', recent);
  const existing = (list) => list.filter((item) => item.exists).slice(0, START_SHOWN);
  fillRecent('start-favorite-list', existing(favorites), true);
  fillRecent('start-recent-list', existing(recent), true);
}

/** 목록 하나를 채운다. 비었으면 탐색기에서는 안내(.recent-hint)를 보이고, 안내가 없는 빈 화면에서는 구역을 감춘다. */
function fillRecent(id, items, withFolder = false) {
  const list = $(id);
  list.replaceChildren(...items.map((item) => recentItem(item, withFolder)));
  const hint = list.parentElement.querySelector('.recent-hint');
  if (hint) hint.hidden = items.length > 0;
  else list.parentElement.hidden = !items.length;
}

/** 문서를 연 뒤 목록을 새로 고친다. 마우스가 탐색기 위에 있으면 벗어난 뒤에 한다: 줄이 밀리거나 순서가 바뀌면 두 번 누를 때 다른 문서가 눌린다. */
function refreshRecentUnhovered() {
  const explorer = $('explorer');
  if (!explorer.matches(':hover')) refreshRecent();
  else explorer.onpointerleave = () => ((explorer.onpointerleave = null), refreshRecent());
}

/** 목록의 한 줄. withFolder면 이름 옆에 폴더 경로도 보인다(빈 화면). */
function recentItem(item, withFolder = false) {
  const li = document.createElement('li');
  li.className = 'recent-item';
  li.classList.toggle('missing', !item.exists);
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'tree-row';
  row.title = item.path;
  const name = Object.assign(document.createElement('span'), { className: 'tree-name', textContent: item.name });
  row.append(fileIcon(formatOf(item.name) ?? 'txt'), name);
  if (withFolder) row.append(Object.assign(document.createElement('span'), { className: 'find-folder', textContent: item.folder }));
  row.addEventListener('click', () => openRecent(item));
  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'icon-button small recent-star';
  star.setAttribute('aria-pressed', String(item.favorite));
  star.title = item.favorite ? t.favoriteRemove : t.favoriteAdd;
  star.setAttribute('aria-label', star.title);
  star.append(lineIcon('star'));
  star.addEventListener('click', () => setFavorite(item, !item.favorite));
  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showMenu(
      e.clientX,
      e.clientY,
      [
        item.exists && { label: t.open, run: () => openRecent(item) },
        { label: item.favorite ? t.favoriteRemove : t.favoriteAdd, icon: 'star', run: () => setFavorite(item, !item.favorite) },
        { label: t.copyPath, run: () => navigator.clipboard.writeText(item.path).then(() => toast(t.pathCopied), () => toast(t.actionFailed)) },
        'separator',
        { label: t.recentForget, run: () => invoke('forget_recent', { path: item.path }).then(refreshRecent) },
      ].filter(Boolean),
    );
  });
  li.append(row, star);
  return li;
}

function setFavorite(item, favorite) {
  invoke('set_favorite', { path: item.path, favorite }).then(refreshRecent, () => toast(t.actionFailed));
}

async function openRecent(item) {
  if (!item.exists) {
    toast(t.recentMissing);
    return;
  }
  await openWithPendingTab(focused, item, () => invoke('open_recent', { path: item.path }));
  refreshRecentUnhovered();
}

/** 파일 열기 대화상자(여러 개). 고른 문서를 초점 칸에 탭으로 연다. */
async function openFiles() {
  const list = await invoke('pick_files', { extensions: EXTENSIONS }).catch(() => []);
  for (const opened of list) openTab(opened);
  if (list.length) refreshRecent();
}
$('start-files').addEventListener('click', openFiles);

async function pickFolder() {
  const folder = await invoke('pick_folder');
  if (folder) {
    expanded.clear();
    savePref('expanded', []);
    showExplorer(true);
    showExplorerTab('folder');
    showFolder(folder);
  }
}
$('start-folder').addEventListener('click', pickFolder);
$('folder-name').addEventListener('click', pickFolder);
$('refresh-folder').addEventListener('click', () => {
  refreshList(tree);
  folderSearch.refresh();
});
$('pick-folder-empty').addEventListener('click', pickFolder);
$('toggle-explorer').addEventListener('click', () => showExplorer(explorer.classList.contains('collapsed')));

// 사이드바 폭: 경계선 어디든 끌어서 바꾼다. 끄는 동안 문서 iframe이 마우스를 가로채지 않게 막는다.
const MIN_EXPLORER = 180;
function setExplorerWidth(width) {
  explorer.style.setProperty('--explorer-width', `${Math.round(Math.min(Math.max(width, MIN_EXPLORER), innerWidth * 0.6))}px`);
}
setExplorerWidth(loadPref('explorerWidth') ?? 260);
const resizer = $('explorer-resizer');
resizer.addEventListener('pointerdown', (e) => {
  resizer.setPointerCapture(e.pointerId);
  resizer.classList.add('held');
  document.body.classList.add('resizing');
});
resizer.addEventListener('pointermove', (e) => {
  if (resizer.hasPointerCapture(e.pointerId)) setExplorerWidth(e.clientX - explorer.getBoundingClientRect().left);
});
const endResize = (e) => {
  if (!resizer.hasPointerCapture(e.pointerId)) return;
  resizer.releasePointerCapture(e.pointerId);
  resizer.classList.remove('held');
  document.body.classList.remove('resizing');
  savePref('explorerWidth', explorer.offsetWidth);
};
resizer.addEventListener('pointerup', endResize);
resizer.addEventListener('pointercancel', endResize);
resizer.addEventListener('dblclick', () => {
  setExplorerWidth(260);
  savePref('explorerWidth', 260);
});

// ---- 시작

layout = { pane: createPane() };
applyLayout(false);
focusPane(panes[0]);
showExplorer(loadPref('explorer') ?? true);
showToolbar();
appWindow.listen('documents', takeDocuments);
// 창을 닫을 때: 탭마다 묶어 두던 읽던 위치를 바로 받고, 탭 상태를 미루지 않고 적는다. 이 처리가 끝나면 Tauri가 창을
// 없앤다(destroy, 그래서 core:window:allow-destroy 권한을 둔다). 적다가 실패해도 창은 닫히게 오류를 삼킨다.
appWindow.onCloseRequested(async () => {
  try {
    for (const tab of tabs) viewerOf(tab)?.flushPosition?.();
    await saveSession(true);
  } catch (error) {
    console.warn('닫기 전에 상태를 적지 못함', error);
  }
});
showFolder(await invoke('current_folder'));
refreshRecent();
await restoreSession();
await takeDocuments();
checkUpdate();
