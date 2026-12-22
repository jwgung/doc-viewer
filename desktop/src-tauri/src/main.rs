// 윈도우 셸: 창 하나에 문서를 탭으로 연다. 사용자가 연 파일만 번호를 붙여 doc 스킴으로 웹 렌더러에 내주고,
// 폴더 탐색기는 사용자가 고른 폴더 아래만 읽는다.
// 주소 규칙은 Android ViewerWebClient와 같다: <주소>?length → 길이, ?start=&end= → 구간(end 미포함), 그 밖에는 파일 전체.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod assoc;
mod detect;
mod recent;
mod update;

use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};

use serde::{Deserialize, Serialize};
use tauri::{
    http::{header, Request, Response, StatusCode},
    AppHandle, DragDropEvent, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_window_state::StateFlags;

// WebView2는 사용자 스킴을 http://<스킴>.localhost로 부른다. 웹 렌더러 CSP도 이 출처를 허용한다(scripts/build-front.js).
#[cfg(windows)]
const DOC_ORIGIN: &str = "http://doc.localhost";
#[cfg(not(windows))]
const DOC_ORIGIN: &str = "doc://localhost";
#[cfg(windows)]
const APP_ORIGIN: &str = "http://tauri.localhost";
#[cfg(not(windows))]
const APP_ORIGIN: &str = "tauri://localhost";

pub(crate) const MAIN_WINDOW: &str = "main";
/// 셸과 모든 문서 iframe에서 다른 스크립트보다 먼저 돈다. WebView 자체 확대(Ctrl+휠·핀치·Ctrl+=/-/0, 터치 핀치)를
/// 문서를 읽는 동안에도 막는다. 기본 동작만 막고 전파는 두므로 셸의 확대(shell.js onWheel·onKey)와 웹의 줄이기는 그대로 받는다.
const ZOOM_GUARD_SCRIPT: &str = r#"
addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false, capture: true });
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && ['=', '+', '-', '0'].includes(e.key)) e.preventDefault();
}, true);
addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false, capture: true });
"#;
/// 마지막으로 연 폴더를 적어 두는 파일(앱 설정 폴더 안)
const FOLDER_FILE: &str = "folder.txt";
/// 닫을 때 열려 있던 탭(파일 경로와 탭마다 보던 상태)을 적어 두는 파일(앱 설정 폴더 안)
const SESSION_FILE: &str = "session.json";

#[derive(Default)]
struct Documents {
    next_id: AtomicU64,
    /// 탭에 열린 문서(번호 → 파일). doc 스킴은 이것만 내주고, 탭을 닫으면 지운다.
    open: Mutex<HashMap<u64, PathBuf>>,
    /// 셸이 아직 받아 가지 않은 문서(실행 인자·두 번째 실행·끌어다 놓기). 셸은 'documents' 알림을 받거나 처음 뜰 때 가져간다.
    pending: Mutex<Vec<Opened>>,
    /// 사용자가 고른 폴더. 탐색기는 이 아래만 읽고 연다.
    folder: Mutex<Option<PathBuf>>,
    /// 폴더에서 찾기가 읽는 문서(번호 → 파일). 고른 폴더 아래의 파일만 담고, 다시 훑으면 새 목록으로 바꾼다. 탭 번호와 겹치지 않는다.
    scanned: Mutex<HashMap<u64, PathBuf>>,
    /// 최근에 닫은 탭(번호 → 파일, 오래된 것부터). Ctrl+Shift+T로 다시 열 때 셸은 번호만 알므로 파일을 여기 남겨 둔다.
    closed: Mutex<VecDeque<(u64, PathBuf)>>,
}

/// 다시 열 수 있게 남겨 두는 닫은 탭 수(셸의 닫은 탭 목록과 같다)
const CLOSED_KEEP: usize = 20;

/// 닫은 탭을 남겨 둔다. CLOSED_KEEP개를 넘으면 가장 오래된 것을 버린다.
fn remember_closed(closed: &mut VecDeque<(u64, PathBuf)>, id: u64, path: PathBuf) {
    closed.push_back((id, path));
    while closed.len() > CLOSED_KEEP {
        closed.pop_front();
    }
}

/// 셸(src/shell.js)에 넘기는 문서: 탭 번호, 렌더러가 읽을 주소, 파일 이름과 내용으로 가린 형식.
/// 셸은 contentFmt → 확장자 → textFmt 순으로 형식을 정한다(Android DocFormat.detect와 같은 순서).
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Opened {
    id: u64,
    src: String,
    name: String,
    content_fmt: Option<&'static str>,
    text_fmt: Option<&'static str>,
}

/// 탐색기 항목
#[derive(Serialize)]
struct Entry {
    name: String,
    path: String,
    dir: bool,
}

fn file_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string_lossy().into_owned())
}

/// 문서에 번호를 붙인다. 이미 연 파일이면 그 번호를 돌려줘 셸이 그 탭으로 간다.
fn register(app: &AppHandle, path: PathBuf) -> Opened {
    register_as(app, path, true)
}

/// 문서에 탭 번호를 붙인다. reuse면 이미 연 파일은 그 번호를 돌려주고(셸은 그 탭으로 간다), 아니면 복사본으로 새 번호를 붙인다
/// (탭 복제: 같은 파일을 탭 여럿이 따로 보고, 하나를 닫아도 다른 탭은 계속 읽힌다).
fn register_as(app: &AppHandle, path: PathBuf, reuse: bool) -> Opened {
    let path = dunce::canonicalize(&path).unwrap_or(path);
    let docs = app.state::<Documents>();
    let id = assign_id(&mut docs.open.lock().unwrap(), &docs.next_id, &path, reuse);
    let detected = detect::detect(&path);
    Opened { id, src: format!("{DOC_ORIGIN}/{id}"), name: file_name(&path), content_fmt: detected.content, text_fmt: detected.text }
}

/// register_as의 번호 붙이기. reuse면 그 파일의 가장 먼저 연 탭(가장 작은 번호: 원본)을 돌려준다 —
/// 복사본이 여럿이어도 사이드바·탐색기로 열면 늘 같은 탭으로 간다.
fn assign_id(open: &mut HashMap<u64, PathBuf>, next_id: &AtomicU64, path: &Path, reuse: bool) -> u64 {
    if reuse {
        if let Some(id) = open.iter().filter(|(_, p)| p.as_path() == path).map(|(id, _)| *id).min() {
            return id;
        }
    }
    let id = next_id.fetch_add(1, Ordering::Relaxed) + 1;
    open.insert(id, path.to_path_buf());
    id
}

/// 끌어다 놓은 자리(창 안 CSS 픽셀). 셸은 이 자리로 놓을 칸·나눌 방향을 정한다.
#[derive(Serialize, Clone, Copy)]
struct DropAt {
    x: f64,
    y: f64,
}

impl DropAt {
    fn from(window: &tauri::Window, position: &tauri::PhysicalPosition<f64>) -> Self {
        let scale = window.scale_factor().unwrap_or(1.0);
        Self { x: position.x / scale, y: position.y / scale }
    }
}

/// deliver를 주 스레드 밖에서 한다(끌어다 놓기·두 번째 실행). 파일을 열어 형식을 가리는 동안 창이 멈추지 않게.
fn deliver_later(app: &AppHandle, paths: Vec<PathBuf>, at: Option<DropAt>) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || deliver(&app, paths, at));
}

/// 셸 밖에서 들어온 문서를 셸에 넘긴다: 쌓아 두고 알린다(셸이 아직 뜨는 중이면 뜬 뒤 take_documents로 가져간다).
/// at은 창에 끌어다 놓은 자리(실행 인자·두 번째 실행이면 None: 초점 칸에 연다).
fn deliver(app: &AppHandle, paths: impl IntoIterator<Item = PathBuf>, at: Option<DropAt>) {
    let opened: Vec<Opened> = paths
        .into_iter()
        .filter(|p| p.is_file())
        .map(|p| {
            recent::remember(app, &p);
            register(app, p)
        })
        .collect();
    if opened.is_empty() {
        return;
    }
    app.state::<Documents>().pending.lock().unwrap().extend(opened);
    let _ = app.emit_to(MAIN_WINDOW, "documents", at);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// 실행 인자 가운데 파일들(탐색기 '연결 프로그램'·더블클릭은 경로를 넘긴다). 상대 경로는 실행한 폴더 기준이다.
fn path_args(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<PathBuf> {
    args.into_iter().skip(1).filter(|a| !a.starts_with('-')).map(|a| cwd.join(a)).filter(|p| p.is_file()).collect()
}

/// path가 root 아래(또는 root)인가. 둘 다 실제 경로로 바꿔 '..'·바로가기로 벗어나지 못하게 한다.
fn is_within(root: &Path, path: &Path) -> Option<PathBuf> {
    let path = dunce::canonicalize(path).ok()?;
    path.starts_with(dunce::canonicalize(root).ok()?).then_some(path)
}

/// 폴더 안의 하위 폴더와 확장자가 맞는 파일. 숨김 항목은 빼고, 폴더 먼저 이름순으로 둔다.
fn list_entries(dir: &Path, extensions: &[String]) -> std::io::Result<Vec<Entry>> {
    let mut entries: Vec<Entry> = std::fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || name.starts_with("~$") {
                return None; // 숨김 파일, 오피스 임시 파일
            }
            let path = entry.path();
            let dir = path.is_dir();
            let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase());
            (dir || ext.is_some_and(|e| extensions.contains(&e))).then(|| Entry { name, path: path.to_string_lossy().into_owned(), dir })
        })
        .collect();
    entries.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

/// 폴더에서 찾기로 훑는 문서 수의 상한
const SCAN_LIMIT: usize = 10_000;

/// 폴더에서 찾을 문서 하나. folder는 고른 폴더에서 본 그 파일의 폴더(맨 위면 빈 글), src는 doc 스킴 주소다.
#[derive(Serialize)]
struct Scanned {
    name: String,
    path: String,
    folder: String,
    src: String,
    size: u64,
    /// 고친 때(1970년부터 밀리초). 셸이 뽑아 둔 본문을 다시 써도 되는지 이 값과 크기로 가린다.
    modified: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Scan {
    files: Vec<Scanned>,
    /// SCAN_LIMIT개를 넘어 나머지를 뺐다
    truncated: bool,
    /// 이 컴퓨터에 내려받지 않아 뺀 클라우드 파일(OneDrive 등) 수
    online_only: usize,
}

/// 읽으면 내려받기가 시작되는 클라우드 파일인가(Windows의 OneDrive '온라인 전용' 등). 폴더를 훑다가 통째로 내려받지 않게 한다.
#[cfg(windows)]
fn is_online_only(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    // FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS
    meta.file_attributes() & (0x1000 | 0x4_0000 | 0x40_0000) != 0
}
#[cfg(not(windows))]
fn is_online_only(_: &std::fs::Metadata) -> bool {
    false
}

/// root 아래 모든 폴더에서 확장자가 맞는 파일을 탐색기와 같은 순서(폴더 먼저, 이름순)로 모은다. 링크는 따라가지 않는다
/// (폴더가 끝없이 돌거나 고른 폴더 밖으로 나가지 않게). 읽지 못하는 폴더는 건너뛴다.
/// 돌려주는 값: (파일과 그 정보, 상한을 넘었는지, 내려받지 않은 클라우드 파일 수)
fn walk_documents(root: &Path, extensions: &[String], limit: usize) -> (Vec<(PathBuf, std::fs::Metadata)>, bool, usize) {
    let mut files = Vec::new();
    let mut online_only = 0;
    let mut stack = vec![root.to_path_buf()];
    while let Some(path) = stack.pop() {
        let Ok(meta) = path.symlink_metadata() else { continue };
        if meta.is_dir() {
            // 뒤에서부터 쌓아 앞 항목부터 꺼낸다.
            stack.extend(list_entries(&path, extensions).unwrap_or_default().into_iter().rev().map(|entry| PathBuf::from(entry.path)));
        } else if meta.is_file() {
            if is_online_only(&meta) {
                online_only += 1;
            } else if files.len() == limit {
                return (files, true, online_only);
            } else {
                files.push((path, meta));
            }
        }
    }
    (files, false, online_only)
}

#[derive(Serialize)]
struct Folder {
    path: String,
    name: String,
}

fn folder_info(path: &Path) -> Folder {
    Folder { path: path.to_string_lossy().into_owned(), name: file_name(path) }
}

fn config_file(app: &AppHandle, name: &str) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(name))
}

fn write_config(app: &AppHandle, name: &str, contents: &[u8]) {
    if let Some(file) = config_file(app, name) {
        let _ = std::fs::create_dir_all(file.parent().unwrap()).and_then(|_| std::fs::write(&file, contents));
    }
}

/// 셸이 알려 주는 탭 상태. view(보기 방식·맞춤·확대·읽던 자리)는 셸이 정하는 모양이라 그대로 적고 돌려준다.
#[derive(Deserialize)]
struct TabState {
    id: u64,
    view: serde_json::Value,
}

#[derive(Serialize, Deserialize)]
struct SavedTab {
    path: PathBuf,
    view: serde_json::Value,
}

#[derive(Serialize, Deserialize, Default)]
struct Session {
    tabs: Vec<SavedTab>,
    active: Option<usize>,
}

#[derive(Serialize)]
struct RestoredTab {
    opened: Opened,
    view: serde_json::Value,
}

#[derive(Serialize)]
struct Restored {
    tabs: Vec<RestoredTab>,
    active: Option<u64>,
}

// ---- 셸이 부르는 명령

/// 셸 밖에서 들어온(실행 인자·끌어다 놓기·두 번째 실행) 아직 탭으로 열지 않은 문서
#[tauri::command]
fn take_documents(docs: State<Documents>) -> Vec<Opened> {
    std::mem::take(&mut *docs.pending.lock().unwrap())
}

/// 탭을 닫았다. 그 문서 주소는 더 이상 읽히지 않고, 다시 열 수 있게 파일만 남겨 둔다
/// (remember가 false면 남기지 않는다: 형식을 몰라 열지 못한 문서).
#[tauri::command]
fn close_document(id: u64, remember: Option<bool>, docs: State<Documents>) {
    if let Some(path) = docs.open.lock().unwrap().remove(&id) {
        if remember != Some(false) {
            remember_closed(&mut docs.closed.lock().unwrap(), id, path);
        }
    }
}

/// 탭을 복제한다: 같은 파일을 새 번호로 연다(보던 상태는 셸이 넘긴다).
#[tauri::command]
async fn duplicate_document(app: AppHandle, id: u64) -> Result<Opened, String> {
    off_main(move || {
        let path = app.state::<Documents>().open.lock().unwrap().get(&id).cloned().ok_or("not open")?;
        Ok(register_as(&app, path, false))
    })
    .await
}

/// 닫은 탭을 다시 연다(Ctrl+Shift+T). 새 번호로 등록한다. 그 사이 파일이 없어졌으면 오류.
#[tauri::command]
async fn reopen_document(app: AppHandle, id: u64) -> Result<Opened, String> {
    off_main(move || {
        let docs = app.state::<Documents>();
        let path = {
            let mut closed = docs.closed.lock().unwrap();
            let index = closed.iter().position(|(closed_id, _)| *closed_id == id).ok_or("not closed")?;
            closed.remove(index).expect("찾은 자리").1
        };
        if !path.is_file() {
            return Err("missing".into());
        }
        // 같은 파일이 다른 탭에 열려 있어도(탭 복제) 닫았던 탭을 따로 되살린다.
        Ok(register_as(&app, path, false))
    })
    .await
}

/// 파일을 여는 명령(형식 판별: 문서 열기·복제·다시 열기·지난 탭 되살리기)을 주 스레드 밖에서 한다. 동기 명령은 주 스레드에서 돌아, Windows에서 파일을 처음 열 때
/// 백신 검사 등으로 늦어지면 그동안 앱의 다른 일(다른 명령·창 메시지)까지 함께 기다렸다.
async fn off_main<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// 폴더 고르기(대화상자가 끝날 때까지 기다리므로 async, 주 스레드 밖). 고른 폴더는 다음 실행 때도 연다.
#[tauri::command]
async fn pick_folder(window: WebviewWindow) -> Option<Folder> {
    let path = window.dialog().file().set_parent(&window).blocking_pick_folder()?.into_path().ok()?;
    let path = dunce::canonicalize(&path).unwrap_or(path);
    let app = window.app_handle();
    write_config(app, FOLDER_FILE, path.to_string_lossy().as_bytes());
    let info = folder_info(&path);
    let docs = app.state::<Documents>();
    *docs.folder.lock().unwrap() = Some(path);
    docs.scanned.lock().unwrap().clear();
    Some(info)
}

/// 지난번에 고른 폴더(아직 있으면)
#[tauri::command]
fn current_folder(docs: State<Documents>) -> Option<Folder> {
    docs.folder.lock().unwrap().as_deref().map(folder_info)
}

/// 열린 탭을 적어 둔다(탭을 열고 닫거나 보던 자리가 바뀔 때마다 셸이 부른다). 경로는 탭 번호로 Rust가 찾는다.
#[tauri::command]
fn save_session(app: AppHandle, tabs: Vec<TabState>, active: Option<u64>, docs: State<Documents>) {
    let open = docs.open.lock().unwrap();
    let saved: Vec<(u64, SavedTab)> =
        tabs.into_iter().filter_map(|tab| open.get(&tab.id).map(|path| (tab.id, SavedTab { path: path.clone(), view: tab.view }))).collect();
    let active = saved.iter().position(|(id, _)| Some(*id) == active);
    let session = Session { tabs: saved.into_iter().map(|(_, tab)| tab).collect(), active };
    if let Ok(json) = serde_json::to_vec(&session) {
        write_config(&app, SESSION_FILE, &json);
    }
}

/// 지난번에 열려 있던 탭(아직 있는 파일만)을 다시 연다. 셸이 시작할 때 한 번 부른다. 탭마다 파일을 열어 형식을 가리므로
/// 주 스레드 밖에서 한다(그동안 사용자가 고른 문서를 여는 명령이 뒤에서 기다리지 않게).
#[tauri::command]
async fn restore_session(app: AppHandle) -> Result<Restored, String> {
    off_main(move || Ok(restore(&app))).await
}

fn restore(app: &AppHandle) -> Restored {
    let session: Session =
        config_file(app, SESSION_FILE).and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let mut active = None;
    // 같은 파일을 탭 여럿에 띄워 두었으면(탭 복제) 탭마다 따로 번호를 붙여 모두 되살린다.
    let mut seen = HashSet::new();
    let tabs = session
        .tabs
        .into_iter()
        .enumerate()
        .filter(|(_, tab)| tab.path.is_file())
        .map(|(index, tab)| {
            let opened = register_as(app, tab.path.clone(), seen.insert(tab.path.clone()));
            if session.active == Some(index) {
                active = Some(opened.id);
            }
            RestoredTab { opened, view: tab.view }
        })
        .collect();
    Restored { tabs, active }
}

/// 고른 폴더 아래의 한 폴더 내용
#[tauri::command]
fn list_folder(path: String, extensions: Vec<String>, docs: State<Documents>) -> Result<Vec<Entry>, String> {
    let root = docs.folder.lock().unwrap().clone().ok_or("no folder")?;
    let dir = is_within(&root, Path::new(&path)).ok_or("outside folder")?;
    list_entries(&dir, &extensions).map_err(|e| e.to_string())
}

/// 고른 폴더 아래 모든 문서의 목록(폴더에서 찾기). 목록에 있는 파일은 doc 스킴으로 읽을 수 있고, 다시 부르면 새 목록만 남는다.
#[tauri::command]
async fn scan_folder(app: AppHandle, extensions: Vec<String>) -> Result<Scan, String> {
    off_main(move || {
        let docs = app.state::<Documents>();
        let root = docs.folder.lock().unwrap().clone().ok_or("no folder")?;
        let (found, truncated, online_only) = walk_documents(&root, &extensions, SCAN_LIMIT);
        let mut scanned = HashMap::new();
        let files = found
            .into_iter()
            .map(|(path, meta)| {
                let id = docs.next_id.fetch_add(1, Ordering::Relaxed) + 1;
                let modified = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
                let folder = path.parent().and_then(|p| p.strip_prefix(&root).ok()).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
                let file = Scanned {
                    name: file_name(&path),
                    path: path.to_string_lossy().into_owned(),
                    folder,
                    src: format!("{DOC_ORIGIN}/{id}"),
                    size: meta.len(),
                    modified,
                };
                scanned.insert(id, path);
                file
            })
            .collect();
        *docs.scanned.lock().unwrap() = scanned;
        Ok(Scan { files, truncated, online_only })
    })
    .await
}

/// 폴더에서 찾기를 닫았다. 훑은 파일은 더 이상 읽히지 않는다.
#[tauri::command]
fn end_scan(docs: State<Documents>) {
    docs.scanned.lock().unwrap().clear();
}

/// 이름 바꾸기·지우기·탐색기에서 보기의 대상. 부모 폴더가 고른 폴더 아래여야 한다(폴더 자신과 밖은 거부).
/// 부모 폴더만 실제 경로로 풀고 이름은 그대로 붙인다: 바로가기(심볼릭 링크·정션)를 고르면 링크가 가리키는 파일이 아니라
/// 링크 자체를 바꾸거나 지운다.
fn entry_path(docs: &Documents, path: &str) -> Result<PathBuf, String> {
    let root = docs.folder.lock().unwrap().clone().ok_or("no folder")?;
    let root = dunce::canonicalize(&root).map_err(|e| e.to_string())?;
    let path = Path::new(path);
    let name = path.file_name().ok_or("invalid")?;
    let parent = is_within(&root, path.parent().ok_or("invalid")?).ok_or("outside folder")?;
    let entry = parent.join(name);
    if entry.symlink_metadata().is_err() {
        return Err("not found".into());
    }
    Ok(entry)
}

/// 이름 바꾸기·지우기로 바뀐 항목과 그 안의 파일을 연 탭 번호들
#[derive(Serialize)]
struct Changed {
    path: String,
    ids: Vec<u64>,
}

/// 파일 이름으로 쓸 수 없는 이름(Windows 금지 글자, 빈 이름, '.'·'..')
fn invalid_name(name: &str) -> bool {
    name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
}

/// from을 to로 옮겼을 때 path의 새 경로. path가 from이거나 그 안에 있을 때만 준다.
/// from 자신이면 남는 부분이 비는데, join("")은 끝에 구분자를 붙여 파일을 열 수 없는 경로가 되므로 따로 다룬다.
fn moved(path: &Path, from: &Path, to: &Path) -> Option<PathBuf> {
    let rest = path.strip_prefix(from).ok()?;
    Some(if rest.as_os_str().is_empty() { to.to_path_buf() } else { to.join(rest) })
}

/// 탐색기 항목 이름 바꾸기(같은 폴더 안). 그 파일(폴더면 그 안)을 연 탭은 새 경로를 따라간다.
/// 바로가기는 링크 자체의 이름만 바뀌고, 링크로 연 탭(가리키는 파일 경로로 열린다)은 그대로 둔다.
#[tauri::command]
fn rename_entry(app: AppHandle, path: String, name: String, docs: State<Documents>) -> Result<Changed, String> {
    let from = entry_path(&docs, &path)?;
    let name = name.trim();
    if invalid_name(name) {
        return Err("invalid".into());
    }
    let to = from.parent().ok_or("invalid")?.join(name);
    if to.symlink_metadata().is_ok() && !only_case_changes(&from, &to) {
        return Err("exists".into());
    }
    std::fs::rename(&from, &to).map_err(|e| e.to_string())?;
    let mut open = docs.open.lock().unwrap();
    let mut ids = Vec::new();
    for (id, p) in open.iter_mut() {
        if let Some(path) = moved(p, &from, &to) {
            *p = path;
            ids.push(*id);
        }
    }
    // 닫아 둔 탭도 새 경로를 따라가게 한다(다시 열기가 옛 경로를 찾지 않게).
    for (_, p) in docs.closed.lock().unwrap().iter_mut() {
        if let Some(path) = moved(p, &from, &to) {
            *p = path;
        }
    }
    recent::renamed(&app, &from, &to);
    Ok(Changed { path: to.to_string_lossy().into_owned(), ids })
}

/// to가 이미 있어도 from의 대소문자만 바꾸는 것인지(Windows는 같은 파일로 본다. É→é처럼 영문 밖 글자 포함).
/// 어느 쪽이든 링크면 예외로 두지 않는다: 대소문자를 구분하는 폴더에서 링크 이름을 그 링크가 가리키는 파일 이름으로 바꾸면
/// 실제 파일을 링크로 덮어쓰게 된다.
fn only_case_changes(from: &Path, to: &Path) -> bool {
    let is_link = |p: &Path| p.symlink_metadata().map(|m| m.file_type().is_symlink()).unwrap_or(false);
    let lower = |p: &Path| p.file_name().map(|n| n.to_string_lossy().to_lowercase());
    !is_link(from) && !is_link(to) && lower(from) == lower(to) && dunce::canonicalize(from).ok() == dunce::canonicalize(to).ok()
}

/// 탐색기 항목을 휴지통으로 보낸다(묻는 문구는 셸이 화면 언어로 준다). 취소하면 None.
#[tauri::command]
async fn trash_entry(window: WebviewWindow, path: String, title: String, message: String) -> Result<Option<Changed>, String> {
    let app = window.app_handle();
    let docs = app.state::<Documents>();
    let target = entry_path(&docs, &path)?;
    let confirmed = window
        .dialog()
        .message(message)
        .title(title)
        .kind(tauri_plugin_dialog::MessageDialogKind::Warning)
        .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel)
        .parent(&window)
        .blocking_show();
    if !confirmed {
        return Ok(None);
    }
    trash::delete(&target).map_err(|e| e.to_string())?;
    let mut open = docs.open.lock().unwrap();
    let ids: Vec<u64> = open.iter().filter(|(_, p)| p.starts_with(&target)).map(|(id, _)| *id).collect();
    for id in &ids {
        open.remove(id);
    }
    // 휴지통으로 간 파일은 다시 열기 목록에서도 뺀다(같은 경로에 새로 생긴 다른 파일을 열지 않게).
    docs.closed.lock().unwrap().retain(|(_, p)| !p.starts_with(&target));
    Ok(Some(Changed { path, ids }))
}

/// Windows 탐색기에서 그 항목을 골라 보여 준다.
#[tauri::command]
fn reveal_entry(path: String, docs: State<Documents>) -> Result<(), String> {
    let target = entry_path(&docs, &path)?;
    // explorer는 인자를 쉼표로 나눠 읽으므로 경로를 따옴표로 감싸 그대로 넘긴다(Windows 파일 이름에는 " 가 들어갈 수 없다).
    #[cfg(windows)]
    let result = {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer").raw_arg(format!("/select,\"{}\"", target.display())).spawn()
    };
    // macOS는 Finder에서 그 항목을 골라 보이고, Linux는 파일 관리자로 그 폴더를 연다(항목을 고르는 표준 방법이 없다).
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg("-R").arg(&target).spawn();
    #[cfg(not(any(windows, target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(target.parent().unwrap_or(&target)).spawn();
    result.map(|_| ()).map_err(|e| e.to_string())
}

/// 탐색기에서 고른 파일을 연다(고른 폴더 아래만).
#[tauri::command]
async fn open_file(app: AppHandle, path: String) -> Result<Opened, String> {
    off_main(move || {
        let root = app.state::<Documents>().folder.lock().unwrap().clone().ok_or("no folder")?;
        let path = is_within(&root, Path::new(&path)).filter(|p| p.is_file()).ok_or("outside folder")?;
        recent::remember(&app, &path);
        Ok(register(&app, path))
    })
    .await
}

// ---- doc 스킴

fn respond(status: StatusCode, content_type: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        // 셸 출처와 doc 스킴 출처가 달라 렌더러의 fetch가 읽을 수 있게 허용한다.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, APP_ORIGIN)
        .body(body)
        .unwrap()
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    respond(code, "text/plain", code.canonical_reason().unwrap_or_default().as_bytes().to_vec())
}

fn read_range(path: &Path, start: u64, end: u64) -> std::io::Result<Vec<u8>> {
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(start))?;
    let mut buffer = Vec::new();
    file.take(end - start).read_to_end(&mut buffer)?;
    Ok(buffer)
}

fn serve(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let id = request.uri().path().trim_start_matches('/').parse::<u64>().ok();
    let docs = app.state::<Documents>();
    let find = |files: &Mutex<HashMap<u64, PathBuf>>| id.and_then(|id| files.lock().unwrap().get(&id).cloned());
    match find(&docs.open).or_else(|| find(&docs.scanned)) {
        Some(path) => serve_file(&path, request.uri().query().unwrap_or_default()),
        None => status(StatusCode::NOT_FOUND),
    }
}

fn serve_file(path: &Path, query: &str) -> Response<Vec<u8>> {
    let params: HashMap<&str, &str> = query.split('&').map(|p| p.split_once('=').unwrap_or((p, ""))).collect();
    let octets = |bytes| respond(StatusCode::OK, "application/octet-stream", bytes);
    let result = if params.contains_key("length") {
        std::fs::metadata(path).map(|m| respond(StatusCode::OK, "text/plain", m.len().to_string().into_bytes()))
    } else if params.contains_key("start") {
        let start = params.get("start").and_then(|v| v.parse::<u64>().ok());
        let end = params.get("end").and_then(|v| v.parse::<u64>().ok());
        match (start, end) {
            (Some(start), Some(end)) if start <= end => read_range(path, start, end).map(octets),
            _ => return status(StatusCode::BAD_REQUEST),
        }
    } else {
        std::fs::read(path).map(octets)
    };
    result.unwrap_or_else(|_| status(StatusCode::INTERNAL_SERVER_ERROR))
}

fn main() {
    // 설치 프로그램이 부르는 연결 복구: 창·단일 실행 확인 없이 고치고 끝낸다.
    if let Some(exts) = assoc::repair_args(std::env::args()) {
        assoc::repair(&exts);
        return;
    }
    update::init(tauri::Builder::default())
        // 이미 떠 있으면 새 프로세스 대신 기존 창에 탭으로 연다. 문서 없이 실행하면 창을 앞으로 가져온다.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let paths = path_args(args, Path::new(&cwd));
            if paths.is_empty() {
                if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }
            deliver_later(app, paths, None);
        }))
        .plugin(tauri_plugin_dialog::init())
        // 창 크기·위치·최대화를 기억해 다음에 그대로 연다. 전체 화면은 슬라이드 쇼에서만 쓰므로 기억하지 않는다.
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::all() & !StateFlags::FULLSCREEN).build())
        .manage(Documents::default())
        .manage(recent::RecentDocs::default())
        // 큰 문서(통째로 읽는 형식)를 읽는 동안 창이 멈추지 않게 따로 스레드에서 읽는다.
        .register_asynchronous_uri_scheme_protocol("doc", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            std::thread::spawn(move || responder.respond(serve(&app, &request)));
        })
        .invoke_handler(tauri::generate_handler![
            take_documents,
            reopen_document,
            duplicate_document,
            close_document,
            save_session,
            restore_session,
            pick_folder,
            current_folder,
            list_folder,
            scan_folder,
            end_scan,
            open_file,
            rename_entry,
            trash_entry,
            reveal_entry,
            recent::recent_documents,
            recent::open_recent,
            recent::set_favorite,
            recent::is_favorite,
            recent::forget_recent,
            recent::pick_files,
            update::check_update,
            update::install_update
        ])
        // 끌어다 놓은 파일을 모두 탭으로 연다. 끄는 동안 자리를 알려 셸이 놓을 곳(칸·나눌 방향)을 미리 보여 준다.
        .on_window_event(|window, event| {
            let WindowEvent::DragDrop(drag) = event else { return };
            match drag {
                DragDropEvent::Over { position } => {
                    let _ = window.emit_to(MAIN_WINDOW, "drop-over", DropAt::from(window, position));
                }
                DragDropEvent::Drop { paths, position } => deliver_later(window.app_handle(), paths.clone(), Some(DropAt::from(window, position))),
                DragDropEvent::Leave => {
                    let _ = window.emit_to(MAIN_WINDOW, "drop-leave", ());
                }
                _ => {}
            }
        })
        .setup(|app| {
            let handle = app.handle();
            recent::load(handle);
            let saved = config_file(handle, FOLDER_FILE).and_then(|f| std::fs::read_to_string(f).ok()).map(PathBuf::from).filter(|p| p.is_dir());
            *handle.state::<Documents>().folder.lock().unwrap() = saved;
            let cwd = std::env::current_dir().unwrap_or_default();
            let paths = path_args(std::env::args_os().map(|a| a.to_string_lossy().into_owned()), &cwd);
            handle.state::<Documents>().pending.lock().unwrap().extend(paths.into_iter().map(|p| {
                recent::remember(handle, &p);
                register(handle, p)
            }));
            WebviewWindowBuilder::new(handle, MAIN_WINDOW, WebviewUrl::App("index.html".into()))
                .title("Doc Viewer")
                .inner_size(1280.0, 860.0)
                .min_inner_size(480.0, 360.0)
                // 끄면 wry가 WebView2 핀치(SetIsPinchZoomEnabled)까지 꺼서 터치패드 오므리기가 페이지에 오지 않는다.
                // 켜면 WebView 자체 확대도 켜지므로 ZOOM_GUARD_SCRIPT가 모든 프레임에서 막는다.
                .zoom_hotkeys_enabled(true)
                .initialization_script_for_all_frames(ZOOM_GUARD_SCRIPT)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Doc Viewer를 시작하지 못했습니다");
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 테스트가 동시에 돌므로 테스트마다 다른 파일을 쓴다.
    fn sample(test: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("doc-viewer-{test}-{}.bin", std::process::id()));
        std::fs::write(&path, b"0123456789").unwrap();
        path
    }

    #[test]
    fn serves_length_range_and_whole_file() {
        let path = sample("serves_length_range_and_whole_file");
        assert_eq!(serve_file(&path, "length").body(), b"10");
        assert_eq!(serve_file(&path, "start=2&end=5").body(), b"234");
        // 끝을 넘는 구간은 있는 만큼만 준다(pdf.js 마지막 구간).
        assert_eq!(serve_file(&path, "start=8&end=20").body(), b"89");
        assert_eq!(serve_file(&path, "").body(), b"0123456789");
        let response = serve_file(&path, "");
        assert_eq!(response.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], APP_ORIGIN);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn rejects_bad_ranges() {
        let path = sample("rejects_bad_ranges");
        assert_eq!(serve_file(&path, "start=5&end=2").status(), StatusCode::BAD_REQUEST);
        assert_eq!(serve_file(&path, "start=x&end=2").status(), StatusCode::BAD_REQUEST);
        assert_eq!(serve_file(&path, "start=1").status(), StatusCode::BAD_REQUEST);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn rejects_invalid_file_names() {
        for name in ["", ".", "..", "a/b", "a\\b", "a:b", "a?.pdf", "<x>"] {
            assert!(invalid_name(name), "{name}");
        }
        assert!(!invalid_name("보고서 (최종).hwp"));
    }

    #[test]
    fn explorer_stays_inside_folder_and_lists_documents() {
        let root = std::env::temp_dir().join(format!("doc-viewer-explorer-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("sub")).unwrap();
        for name in ["b.PDF", "a.docx", "note.exe", ".hidden.pdf", "~$a.docx"] {
            std::fs::write(root.join(name), b"x").unwrap();
        }
        let names: Vec<String> = list_entries(&root, &["pdf".into(), "docx".into()]).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["sub", "a.docx", "b.PDF"]);
        assert!(is_within(&root, &root.join("sub")).is_some());
        assert!(is_within(&root, &root.join("sub/../a.docx")).is_some());
        assert!(is_within(&root.join("sub"), &root.join("sub/../a.docx")).is_none());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn scan_walks_subfolders_in_explorer_order() {
        let root = std::env::temp_dir().join(format!("doc-viewer-scan-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("b/deep")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        for name in ["z.pdf", "a.docx", "note.exe", "b/2.pdf", "b/deep/1.PDF", ".git/x.pdf"] {
            std::fs::write(root.join(name), b"x").unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(&root, root.join("b/loop")).unwrap();
        let extensions = ["pdf".to_owned(), "docx".to_owned()];
        let names = |limit| {
            let (files, truncated, online_only) = walk_documents(&root, &extensions, limit);
            assert_eq!(online_only, 0);
            (files.iter().map(|(p, _)| p.strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/")).collect::<Vec<_>>(), truncated)
        };
        assert_eq!(names(10), (vec!["b/deep/1.PDF".into(), "b/2.pdf".into(), "a.docx".into(), "z.pdf".into()], false));
        assert_eq!(names(4).1, false, "딱 상한만큼이면 다 담았다");
        assert_eq!(names(2), (vec!["b/deep/1.PDF".into(), "b/2.pdf".into()], true));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn entry_path_keeps_links_and_stays_inside() {
        let root = std::env::temp_dir().join(format!("doc-viewer-entry-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("sub")).unwrap();
        std::fs::write(root.join("sub/real.pdf"), b"x").unwrap();
        std::os::unix::fs::symlink(root.join("sub/real.pdf"), root.join("link.pdf")).unwrap();
        let docs = Documents::default();
        *docs.folder.lock().unwrap() = Some(root.clone());
        let canonical = dunce::canonicalize(&root).unwrap();
        // 링크를 고르면 링크가 대상이다(가리키는 sub/real.pdf가 아니라).
        assert_eq!(entry_path(&docs, &root.join("link.pdf").to_string_lossy()).unwrap(), canonical.join("link.pdf"));
        assert_eq!(entry_path(&docs, &root.join("sub/real.pdf").to_string_lossy()).unwrap(), canonical.join("sub/real.pdf"));
        assert!(entry_path(&docs, &root.to_string_lossy()).is_err(), "고른 폴더 자체는 안 된다");
        assert!(entry_path(&docs, &root.join("sub/..").to_string_lossy()).is_err());
        assert!(entry_path(&docs, &root.join("missing.pdf").to_string_lossy()).is_err());
        // 링크 이름을 그 링크가 가리키는 파일 이름으로 바꾸는 것은 대소문자만 바꾸는 것으로 보지 않는다(실제 파일을 덮어쓴다).
        std::os::unix::fs::symlink(root.join("sub/real.pdf"), root.join("sub/REAL.pdf")).unwrap();
        assert!(!only_case_changes(&root.join("sub/REAL.pdf"), &root.join("sub/real.pdf")));
        assert!(!only_case_changes(&root.join("sub/real.pdf"), &root.join("link.pdf")));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_get_their_own_number_and_reuse_finds_the_original() {
        let mut open = HashMap::new();
        let next = AtomicU64::new(0);
        let a = Path::new("a.pdf");
        let first = assign_id(&mut open, &next, a, true);
        assert_eq!(assign_id(&mut open, &next, a, true), first, "이미 연 파일은 그 번호");
        let copy = assign_id(&mut open, &next, a, false);
        let copy2 = assign_id(&mut open, &next, a, false);
        assert!(copy != first && copy2 != copy, "복사본마다 새 번호");
        assert_eq!(assign_id(&mut open, &next, a, true), first, "복사본이 있어도 원본으로 간다");
        open.remove(&first);
        assert_eq!(assign_id(&mut open, &next, a, true), copy, "원본을 닫으면 남은 것 중 가장 먼저 연 탭");
        assert_ne!(assign_id(&mut open, &next, Path::new("b.pdf"), true), first);
    }

    #[test]
    fn closed_tabs_keep_only_the_latest() {
        let mut closed = VecDeque::new();
        for id in 0..(CLOSED_KEEP as u64 + 5) {
            remember_closed(&mut closed, id, PathBuf::from(format!("{id}.pdf")));
        }
        assert_eq!(closed.len(), CLOSED_KEEP);
        assert_eq!(closed.front().unwrap().0, 5);
        assert_eq!(closed.back().unwrap().0, CLOSED_KEEP as u64 + 4);
    }

    #[test]
    fn path_args_skip_exe_and_flags() {
        let path = sample("path_args_skip_exe_and_flags");
        let dir = path.parent().unwrap();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let args = ["app.exe".to_owned(), "--flag".to_owned(), name];
        assert_eq!(path_args(args, dir), vec![path.clone()]);
        assert!(path_args(["app.exe".to_owned()], dir).is_empty());
        std::fs::remove_file(path).unwrap();
    }
}
