// 셸(desktop/dist)을 Chromium에 띄우는 시험 틀. Rust 대신 이 파일의 가짜 앱이 invoke 명령에 답하고 문서를 내준다.
// 문서는 메모리 안 파일 목록({ 경로: 내용 })이고, 폴더는 경로의 앞부분(root)이다.
// 먼저 `pnpm --dir desktop build:front`로 desktop/dist를 만들어 둔다. Playwright·JSZip은 web/의 것을 쓴다.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const require = createRequire(new URL('../../../web/package.json', import.meta.url));
const { chromium } = require('playwright');

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);

/** src-tauri/src/main.rs의 명령 가운데 셸이 쓰는 것. handlers로 더하거나 바꾼다: { 명령: (args, app) => 결과 } */
class FakeApp {
  constructor({ files = {}, root = null, session = null, handlers = {} }) {
    this.files = new Map(Object.entries(files).map(([path, body]) => [path, Buffer.from(body)]));
    this.root = root;
    this.open = new Map(); // 문서 번호 → 경로
    this.closed = new Map();
    this.nextId = 0;
    this.pending = [];
    this.recent = []; // { path, favorite } 최근에 연 것부터
    this.session = session;
    this.picked = []; // 파일 열기 대화상자에서 고를 경로
    this.calls = [];
    this.handlers = handlers;
  }

  register(path, reuse = true) {
    let id = reuse ? [...this.open].find(([, p]) => p === path)?.[0] : undefined;
    if (id === undefined) {
      id = ++this.nextId;
      this.open.set(id, path);
    }
    return { id, src: `/doc/${id}`, name: nameOf(path), contentFmt: null, textFmt: null };
  }

  /** 사용자가 연 문서를 기억하고 번호를 붙인다(src-tauri/src/recent.rs remember). */
  openByUser(path) {
    const favorite = this.recent.find((e) => e.path === path)?.favorite ?? false;
    this.recent = [{ path, favorite }, ...this.recent.filter((e) => e.path !== path)];
    return this.register(path);
  }

  /** 문서 번호가 가리키는 파일 내용(doc 스킴) */
  read(id) {
    return this.files.get(this.open.get(id));
  }

  list(dir) {
    const entries = new Map();
    for (const path of this.files.keys()) {
      if (!path.startsWith(`${dir}/`)) continue;
      const [name, ...rest] = path.slice(dir.length + 1).split('/');
      entries.set(name, { name, path: `${dir}/${name}`, dir: rest.length > 0 });
    }
    return [...entries.values()].sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
  }

  invoke(command, args) {
    this.calls.push([command, args]);
    if (this.handlers[command]) return this.handlers[command](args, this);
    switch (command) {
      case 'take_documents':
        return this.pending.splice(0);
      case 'open_file':
      case 'open_recent':
        if (!this.files.has(args.path)) throw 'missing';
        return this.openByUser(args.path);
      case 'pick_files':
        return this.picked.map((path) => this.openByUser(path));
      case 'recent_documents':
        return [...this.recent.filter((e) => e.favorite), ...this.recent.filter((e) => !e.favorite)].map(({ path, favorite }) => ({
          path,
          name: nameOf(path),
          folder: path.slice(0, path.lastIndexOf('/')),
          favorite,
          exists: this.files.has(path),
        }));
      case 'is_favorite':
        return this.recent.some((e) => e.path === this.open.get(args.id) && e.favorite);
      case 'set_favorite':
        this.recent.find((e) => e.path === (args.path ?? this.open.get(args.id))).favorite = args.favorite;
        return null;
      case 'forget_recent':
        this.recent = this.recent.filter((e) => e.path !== args.path);
        return null;
      case 'duplicate_document':
        return this.register(this.open.get(args.id), false);
      case 'reopen_document':
        return this.register(this.closed.get(args.id), false);
      case 'close_document':
        this.closed.set(args.id, this.open.get(args.id));
        this.open.delete(args.id);
        return null;
      case 'save_session':
        this.session = args;
        return null;
      case 'restore_session':
        return { tabs: [], active: null };
      case 'current_folder':
      case 'pick_folder':
        return this.root && { path: this.root, name: nameOf(this.root) };
      case 'list_folder':
        return this.list(args.path);
      case 'check_update':
        return { status: 'devBuild' };
      default:
        throw `시험 틀에 없는 명령: ${command}`;
    }
  }
}

/** 셸 창에 넣는 가짜 window.__TAURI__. 명령은 Node 쪽 FakeApp으로 넘긴다. */
function installTauri() {
  if (window !== top) return;
  const listeners = new Map();
  const appWindow = {
    listen: async (event, handler) => {
      listeners.set(event, [...(listeners.get(event) ?? []), handler]);
      return () => listeners.set(event, listeners.get(event).filter((other) => other !== handler));
    },
    onCloseRequested: async () => () => {},
    setFullscreen: async (on) => void (document.body.dataset.fullscreen = String(on)),
  };
  window.__TAURI__ = {
    core: {
      invoke: async (command, args) => {
        const { value, error } = await window.__invoke(command, args ?? {});
        if (error !== undefined) throw error;
        return value;
      },
    },
    webviewWindow: { getCurrentWebviewWindow: () => appWindow },
    app: { getVersion: async () => '0.0.0' },
  };
  window.__emit = (event, payload) => (listeners.get(event) ?? []).forEach((handler) => handler({ payload }));
}

/**
 * 셸을 띄운다.
 * @returns {Promise<{ page: import('playwright').Page, app: FakeApp, errors: string[], close(): Promise<void> }>}
 */
export async function openShell({ locale = 'ko-KR', viewport = { width: 1200, height: 800 }, ...options } = {}) {
  if (!existsSync(join(dist, 'index.html'))) throw new Error('desktop/dist가 없습니다. 먼저 pnpm --dir desktop build:front를 실행하세요.');
  const app = new FakeApp(options);
  const server = createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    const id = /^\/doc\/(\d+)$/.exec(pathname)?.[1];
    if (id) {
      const body = app.read(Number(id));
      if (!body) return res.writeHead(404).end();
      if (searchParams.has('length')) return res.end(String(body.length));
      return res.end(searchParams.has('start') ? body.subarray(Number(searchParams.get('start')), Number(searchParams.get('end'))) : body);
    }
    const file = join(dist, normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname)));
    if (!file.startsWith(dist) || !existsSync(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ locale, viewport });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => message.type() === 'error' && console.error(`[console] ${message.text()}`));
  await page.exposeFunction('__invoke', async (command, args) => {
    try {
      return { value: (await app.invoke(command, args)) ?? null };
    } catch (error) {
      return { error: typeof error === 'string' ? error : String(error) };
    }
  });
  await page.addInitScript(installTauri);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => document.querySelector('.pane'));
  return {
    page,
    app,
    errors,
    close: async () => {
      await browser.close();
      server.close();
    },
  };
}

/** 초점 칸에서 보이는 문서의 iframe이 다 그려질 때까지 기다려 그 Frame을 돌려준다. */
export async function shownFrame(page, pane = '.pane.focused') {
  const handle = await page.waitForSelector(`${pane} iframe:not([hidden])`);
  await page.waitForFunction((selector) => document.querySelector(`${selector} .loading`)?.hidden, pane);
  return handle.contentFrame();
}

/** 사이드바에서 파일을 누른다. */
export const openFromTree = (page, name) => page.locator('#tree .tree-row', { hasText: name }).click();
