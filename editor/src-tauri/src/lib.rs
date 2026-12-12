//! Leanings エディタの Rust 側（ADR 0005）。
//!
//! - `lake serve`（Lean の言語サーバー）を起動し、画面との間で LSP のメッセージを中継する。
//! - 正本の Lean ファイルを読み書きする。

use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

mod ai;

#[derive(Default)]
struct Lsp {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
}

#[derive(Default)]
struct AppState {
    lsp: Mutex<Lsp>,
}

/// `lake` の実行ファイル。GUI から起動すると PATH に elan が入っていないことがあるので、まず ~/.elan/bin を見る。
fn lake_path() -> PathBuf {
    if let Ok(home) = std::env::var("HOME") {
        let p = Path::new(&home).join(".elan/bin/lake");
        if p.exists() {
            return p;
        }
    }
    PathBuf::from("lake")
}

/// ファイルから上にたどって、Lake プロジェクトの根（lakefile.toml / lakefile.lean のある場所）を探す
pub(crate) fn lake_root(file: &Path) -> Option<PathBuf> {
    let mut dir = file.parent()?;
    loop {
        if dir.join("lakefile.toml").exists() || dir.join("lakefile.lean").exists() {
            return Some(dir.to_path_buf());
        }
        dir = dir.parent()?;
    }
}

/// 試作用の既定の文書（リポジトリの lean/Docs/Example.lean）
#[tauri::command]
fn default_doc_path() -> String {
    let p = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lean/Docs/Example.lean");
    p.canonicalize().unwrap_or(p).to_string_lossy().into_owned()
}

/// 文書のある Lake プロジェクトの根（言語サーバーを起動し直すかどうかの判断に使う）
#[tauri::command]
fn doc_root(path: String) -> Option<String> {
    lake_root(Path::new(&path)).map(|p| p.to_string_lossy().into_owned())
}

/// ワークスペース（フォルダ）の中の Leanings の文書（`import Leanings` を含む .lean ファイル）。
/// 隠しフォルダと `.lake` などは見ない
#[tauri::command]
fn list_docs(dir: String) -> Result<Vec<String>, String> {
    fn walk(dir: &Path, out: &mut Vec<String>, depth: usize) {
        if depth > 8 {
            return;
        }
        let Ok(rd) = std::fs::read_dir(dir) else {
            return;
        };
        for e in rd.flatten() {
            let p = e.path();
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || name == "node_modules" || name == "build" {
                continue;
            }
            if p.is_dir() {
                walk(&p, out, depth + 1);
            } else if name.ends_with(".lean") {
                if let Ok(text) = std::fs::read_to_string(&p) {
                    if text.lines().any(|l| l.trim() == "import Leanings") {
                        out.push(p.to_string_lossy().into_owned());
                    }
                }
            }
        }
    }
    let d = Path::new(&dir);
    if !d.is_dir() {
        return Err(format!("フォルダがない: {dir}"));
    }
    let mut out = Vec::new();
    walk(d, &mut out, 0);
    out.sort();
    Ok(out)
}

/// 新しい文書を作る（すでにあれば作らない）
#[tauri::command]
fn create_doc(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if p.exists() {
        return Err(format!("もうある: {path}"));
    }
    std::fs::write(p, "import Leanings\n").map_err(|e| e.to_string())
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

/// 文書のある Lake プロジェクトで `lake serve` を起動する。返り値はプロジェクトの根
#[tauri::command]
fn lsp_start(app: AppHandle, state: State<AppState>, doc_path: String) -> Result<String, String> {
    let root = lake_root(Path::new(&doc_path)).ok_or("Lake プロジェクトが見つからない")?;
    let mut lsp = state.lsp.lock().unwrap();
    if let Some(mut c) = lsp.child.take() {
        let _ = c.kill();
    }
    let mut child = Command::new(lake_path())
        .arg("serve")
        .current_dir(&root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("lake serve を起動できない: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    lsp.stdin = child.stdin.take();
    lsp.child = Some(child);
    // 言語サーバーからのメッセージを読み、1件ずつ画面へ送る
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        loop {
            let mut len: Option<usize> = None;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    return;
                }
                let line = line.trim_end();
                if line.is_empty() {
                    break;
                }
                if let Some(v) = line.strip_prefix("Content-Length:") {
                    len = v.trim().parse().ok();
                }
            }
            let Some(len) = len else { continue };
            let mut buf = vec![0u8; len];
            if reader.read_exact(&mut buf).is_err() {
                return;
            }
            let msg = String::from_utf8_lossy(&buf).into_owned();
            if cfg!(debug_assertions) {
                eprintln!("[lsp →] {}", msg.chars().take(160).collect::<String>());
            }
            let _ = app.emit("lsp-message", msg);
        }
    });
    Ok(root.to_string_lossy().into_owned())
}

/// 画面からのメッセージ（JSON 文字列）を言語サーバーへ送る
#[tauri::command]
fn lsp_send(state: State<AppState>, message: String) -> Result<(), String> {
    let mut lsp = state.lsp.lock().unwrap();
    if cfg!(debug_assertions) {
        eprintln!("[lsp ←] {}", message.chars().take(160).collect::<String>());
    }
    let stdin = lsp.stdin.as_mut().ok_or("言語サーバーが起動していない")?;
    write!(
        stdin,
        "Content-Length: {}\r\n\r\n{}",
        message.len(),
        message
    )
    .map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .setup(|app| {
            // アプリのメニューに「設定…」（⌘,）を足す（ADR 0025）。押されたら画面に知らせる
            let handle = app.handle();
            let menu = tauri::menu::Menu::default(handle)?;
            #[cfg(target_os = "macos")]
            if let Some(tauri::menu::MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() {
                let settings = tauri::menu::MenuItem::with_id(handle, "settings", "設定…", true, Some("CmdOrCtrl+,"))?;
                app_menu.insert(&settings, 2)?;
                app_menu.insert(&tauri::menu::PredefinedMenuItem::separator(handle)?, 3)?;
            }
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == "settings" {
                let _ = app.emit("open-settings", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            default_doc_path,
            doc_root,
            list_docs,
            create_doc,
            read_file,
            write_file,
            lsp_start,
            lsp_send,
            ai::ai_detect,
            ai::ai_run,
            ai::lean_check,
            ai::list_commands,
            ai::create_command,
            ai::open_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
