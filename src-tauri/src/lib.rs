mod git;
mod updates;
mod watch;

use std::sync::{Arc, Mutex};
use tauri::{Emitter, State};

type Session = Mutex<Option<Arc<git::Workspace>>>;

#[tauri::command]
async fn scan_folder(
    root: String,
    session: State<'_, Session>,
) -> Result<Arc<git::Workspace>, String> {
    let data = tauri::async_runtime::spawn_blocking(move || git::scan(&root))
        .await
        .map_err(|e| e.to_string())??;
    let current = Arc::new(data);
    *session.lock().unwrap() = Some(current.clone());
    Ok(current)
}

#[tauri::command]
async fn watch_folder(
    app: tauri::AppHandle,
    session: State<'_, Session>,
    watcher: State<'_, Mutex<Option<watch::FolderWatch>>>,
) -> Result<(), String> {
    let root = session
        .lock()
        .unwrap()
        .as_ref()
        .ok_or("No open folder")?
        .root
        .clone();
    let requested = root.clone();
    let next = tauri::async_runtime::spawn_blocking(move || {
        let path = std::path::PathBuf::from(&root);
        watch::start(&path, move || {
            let _ = app.emit("workspace-changed", &root);
        })
    })
    .await
    .map_err(|e| e.to_string())?;
    let current = session.lock().unwrap();
    if current.as_ref().is_some_and(|data| data.root == requested) {
        *watcher.lock().unwrap() = Some(next);
    }
    Ok(())
}

#[tauri::command]
async fn read_diff(
    repo: String,
    path: String,
    stage: String,
    session: State<'_, Session>,
) -> Result<String, String> {
    let file = session
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|data| data.repos.iter().find(|item| item.path == repo))
        .and_then(|item| {
            item.files
                .iter()
                .find(|f| f.path == path && f.stage == stage)
        })
        .cloned()
        .ok_or("Refresh to reload this change.")?;
    tauri::async_runtime::spawn_blocking(move || git::diff(&repo, &file))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_file(
    repo: String,
    path: String,
    stage: String,
    side: String,
    asset: Option<String>,
    session: State<'_, Session>,
) -> Result<tauri::ipc::Response, String> {
    let file = session
        .lock()
        .unwrap()
        .as_ref()
        .and_then(|data| data.repos.iter().find(|item| item.path == repo))
        .and_then(|item| {
            item.files
                .iter()
                .find(|f| f.path == path && f.stage == stage)
        })
        .cloned()
        .ok_or("Refresh to reload this change.")?;
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        git::read(&repo, &file, &side, asset.as_deref())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn initial_folder() -> Option<String> {
    std::env::args()
        .nth(1)
        .filter(|arg| std::path::Path::new(arg).is_dir())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| Ok(updates::setup(app)?))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(Session::default())
        .manage(Mutex::new(None::<watch::FolderWatch>))
        .invoke_handler(tauri::generate_handler![
            scan_folder,
            watch_folder,
            read_diff,
            read_file,
            initial_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running Read Your Code");
}
