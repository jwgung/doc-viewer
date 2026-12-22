//! 최근 문서와 즐겨찾기. 사용자가 연 문서(탐색기·파일 열기·끌어다 놓기·실행 인자)를 앞에서부터 기억하고,
//! 별을 붙인 문서(즐겨찾기)는 목록 상한과 상관없이 남긴다. 앱 설정 폴더의 recent.json에 적는다.
//! 셸은 이 목록에 있는 문서만 다시 열 수 있다(open_recent): 셸이 아무 경로나 열게 하지 않는다.

use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::{config_file, file_name, moved, off_main, register, write_config, Opened};

/// 최근 문서를 적어 두는 파일(앱 설정 폴더 안)
const RECENT_FILE: &str = "recent.json";
/// 즐겨찾기가 아닌 최근 문서를 남기는 수
const RECENT_KEEP: usize = 30;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct RecentEntry {
    path: PathBuf,
    #[serde(default)]
    favorite: bool,
}

#[derive(Default)]
pub(crate) struct RecentDocs(Mutex<Vec<RecentEntry>>);

/// 셸에 보이는 항목
#[derive(Serialize)]
pub(crate) struct RecentView {
    path: String,
    name: String,
    /// 문서가 든 폴더(전체 경로)
    folder: String,
    favorite: bool,
    /// 지금도 파일이 있는지(옮기거나 지웠으면 흐리게 보인다)
    exists: bool,
}

/// 맨 앞으로 옮긴다(없으면 더한다). 즐겨찾기가 아닌 항목은 RECENT_KEEP개만 남긴다.
fn touch(list: &mut Vec<RecentEntry>, path: &Path) {
    let favorite = list.iter().position(|e| e.path == path).map(|i| list.remove(i).favorite).unwrap_or(false);
    list.insert(0, RecentEntry { path: path.to_path_buf(), favorite });
    let mut plain = 0;
    list.retain(|e| {
        if e.favorite {
            return true;
        }
        plain += 1;
        plain <= RECENT_KEEP
    });
}

fn canonical(path: &Path) -> PathBuf {
    dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn save(app: &AppHandle, list: &[RecentEntry]) {
    if let Ok(json) = serde_json::to_vec(list) {
        write_config(app, RECENT_FILE, &json);
    }
}

/// 시작할 때 적어 둔 목록을 읽는다.
pub(crate) fn load(app: &AppHandle) {
    let list: Vec<RecentEntry> =
        config_file(app, RECENT_FILE).and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    *app.state::<RecentDocs>().0.lock().unwrap() = list;
}

/// 사용자가 연 문서를 기억한다.
pub(crate) fn remember(app: &AppHandle, path: &Path) {
    let state = app.state::<RecentDocs>();
    let mut list = state.0.lock().unwrap();
    touch(&mut list, &canonical(path));
    save(app, &list);
}

/// 이름을 바꾼 문서(또는 그 폴더 안 문서)가 새 경로를 따라가게 한다(별도 그대로).
fn rename(list: &mut [RecentEntry], from: &Path, to: &Path) -> bool {
    let mut changed = false;
    for entry in list.iter_mut() {
        if let Some(path) = moved(&entry.path, from, to) {
            entry.path = path;
            changed = true;
        }
    }
    changed
}

/// 탐색기에서 이름을 바꾼 뒤 부른다.
pub(crate) fn renamed(app: &AppHandle, from: &Path, to: &Path) {
    let state = app.state::<RecentDocs>();
    let mut list = state.0.lock().unwrap();
    if rename(&mut list, from, to) {
        save(app, &list);
    }
}

fn view(entry: &RecentEntry) -> RecentView {
    RecentView {
        path: entry.path.to_string_lossy().into_owned(),
        name: file_name(&entry.path),
        folder: entry.path.parent().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
        favorite: entry.favorite,
        exists: entry.path.is_file(),
    }
}

/// 즐겨찾기 먼저(연 순서대로), 그다음 최근 문서.
#[tauri::command]
pub(crate) async fn recent_documents(app: AppHandle) -> Vec<RecentView> {
    let list = app.state::<RecentDocs>().0.lock().unwrap().clone();
    off_main(move || Ok(list.iter().filter(|e| e.favorite).chain(list.iter().filter(|e| !e.favorite)).map(view).collect())).await.unwrap_or_default()
}

/// 목록에 있는 문서를 연다(목록 밖 경로는 거부).
#[tauri::command]
pub(crate) async fn open_recent(app: AppHandle, path: String) -> Result<Opened, String> {
    off_main(move || {
        let path = PathBuf::from(path);
        let known = app.state::<RecentDocs>().0.lock().unwrap().iter().any(|e| e.path == path);
        if !known {
            return Err("not in recent documents".into());
        }
        if !path.is_file() {
            return Err("missing".into());
        }
        remember(&app, &path);
        Ok(register(&app, path))
    })
    .await
}

/// 별을 붙이거나 뗀다. path는 목록에 있는 경로거나, 탭에 열린 문서 번호(id)로 준다(탭 메뉴).
#[tauri::command]
pub(crate) fn set_favorite(
    app: AppHandle,
    path: Option<String>,
    id: Option<u64>,
    favorite: bool,
    docs: State<crate::Documents>,
) -> Result<(), String> {
    let path = match (path, id) {
        (Some(path), _) => PathBuf::from(path),
        (None, Some(id)) => docs.open.lock().unwrap().get(&id).cloned().ok_or("no such document")?,
        _ => return Err("no document".into()),
    };
    let state = app.state::<RecentDocs>();
    let mut list = state.0.lock().unwrap();
    match list.iter_mut().find(|e| e.path == path) {
        Some(entry) => entry.favorite = favorite,
        // 탭에 열린 문서는 목록에 없을 수도 있다(지난번 탭을 되살린 경우).
        None if id.is_some() && favorite => {
            touch(&mut list, &path);
            list[0].favorite = true;
        }
        None => return Err("not in recent documents".into()),
    }
    save(&app, &list);
    Ok(())
}

/// 탭에 열린 문서가 즐겨찾기인지(탭 메뉴 글귀)
#[tauri::command]
pub(crate) fn is_favorite(app: AppHandle, id: u64, docs: State<crate::Documents>) -> bool {
    let Some(path) = docs.open.lock().unwrap().get(&id).cloned() else { return false };
    app.state::<RecentDocs>().0.lock().unwrap().iter().any(|e| e.path == path && e.favorite)
}

/// 목록에서 뺀다(파일은 그대로).
#[tauri::command]
pub(crate) fn forget_recent(app: AppHandle, path: String) {
    let state = app.state::<RecentDocs>();
    let mut list = state.0.lock().unwrap();
    list.retain(|e| e.path != Path::new(&path));
    save(&app, &list);
}

/// 파일 열기 대화상자(여러 개 고를 수 있다). 고른 문서는 최근 문서에도 남는다.
#[tauri::command]
pub(crate) async fn pick_files(window: WebviewWindow, extensions: Vec<String>) -> Vec<Opened> {
    let exts: Vec<&str> = extensions.iter().map(String::as_str).collect();
    let Some(files) = window.dialog().file().set_parent(&window).add_filter("Documents", &exts).blocking_pick_files() else { return Vec::new() };
    let app = window.app_handle().clone();
    off_main(move || {
        Ok(files
            .into_iter()
            .filter_map(|f| f.into_path().ok())
            .filter(|p| p.is_file())
            .map(|p| {
                remember(&app, &p);
                register(&app, p)
            })
            .collect())
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(list: &[RecentEntry]) -> Vec<String> {
        list.iter().map(|e| format!("{}{}", e.path.display(), if e.favorite { "*" } else { "" })).collect()
    }

    #[test]
    fn newest_first_without_duplicates() {
        let mut list = Vec::new();
        for p in ["a", "b", "a", "c"] {
            touch(&mut list, Path::new(p));
        }
        assert_eq!(paths(&list), ["c", "a", "b"]);
    }

    #[test]
    fn favorites_survive_the_limit_and_keep_their_star() {
        let mut list = Vec::new();
        touch(&mut list, Path::new("fav"));
        list[0].favorite = true;
        for i in 0..RECENT_KEEP + 5 {
            touch(&mut list, Path::new(&format!("f{i}")));
        }
        assert_eq!(list.len(), RECENT_KEEP + 1);
        assert!(list.iter().any(|e| e.path == Path::new("fav") && e.favorite));
        touch(&mut list, Path::new("fav"));
        assert_eq!(paths(&list[..1]), ["fav*"]);
        assert!(!list.iter().any(|e| e.path == Path::new("f0")), "the oldest plain entries drop out");
    }

    #[test]
    fn renamed_files_and_folders_keep_their_place_and_star() {
        let mut list = Vec::new();
        for p in ["/docs/a.pdf", "/docs/sub/b.pdf", "/docs/a.pdf.txt"] {
            touch(&mut list, Path::new(p));
        }
        list[2].favorite = true;
        assert!(rename(&mut list, Path::new("/docs/a.pdf"), Path::new("/docs/c.pdf")));
        assert!(rename(&mut list, Path::new("/docs/sub"), Path::new("/docs/new")));
        assert!(!rename(&mut list, Path::new("/other"), Path::new("/x")));
        assert_eq!(list.iter().map(|e| e.path.to_str().unwrap()).collect::<Vec<_>>(), ["/docs/a.pdf.txt", "/docs/new/b.pdf", "/docs/c.pdf"]);
        assert!(list[2].favorite);
    }
}
