//! Lean の言語サーバー（`lake serve`）を起動し、画面との間で LSP のメッセージを中継する（ADR 0005）。

use crate::i18n::tr;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

#[derive(Default)]
struct Lsp {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
}

#[derive(Default)]
pub struct AppState {
    lsp: Mutex<Lsp>,
}

/// 文書のある Lake プロジェクトで `lake serve` を起動する。返り値はプロジェクトの根
#[tauri::command]
pub fn lsp_start(app: AppHandle, state: State<AppState>, doc_path: String) -> Result<String, String> {
    let root = crate::lean::lake_root(Path::new(&doc_path)).ok_or_else(|| tr("Lake プロジェクトが見つからない", "Lake project not found"))?;
    let mut lsp = state.lsp.lock().unwrap();
    if let Some(mut c) = lsp.child.take() {
        let _ = c.kill();
    }
    let mut child = Command::new(crate::env::lake_path())
        .arg("serve")
        .current_dir(&root)
        .env("LEANINGS_LANG", crate::i18n::lang_code())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| tr(&format!("lake serve を起動できない：{e}"), &format!("Cannot start lake serve: {e}")))?;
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
pub fn lsp_send(state: State<AppState>, message: String) -> Result<(), String> {
    let mut lsp = state.lsp.lock().unwrap();
    if cfg!(debug_assertions) {
        eprintln!("[lsp ←] {}", message.chars().take(160).collect::<String>());
    }
    let stdin = lsp.stdin.as_mut().ok_or_else(|| tr("言語サーバーが起動していない", "The language server is not running"))?;
    write!(
        stdin,
        "Content-Length: {}\r\n\r\n{}",
        message.len(),
        message
    )
    .map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}
