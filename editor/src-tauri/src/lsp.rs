//! Lean の言語サーバー（`lake serve`）を起動し、画面との間で LSP のメッセージを中継する（ADR 0005）。

use crate::i18n::tr;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

#[derive(Default)]
struct Lsp {
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    generation: u64,
}

impl Lsp {
    fn stop(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        self.stdin = None;
        if let Some(mut c) = self.child.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}

impl Drop for Lsp {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Default)]
pub struct AppState {
    lsp: Arc<Mutex<Lsp>>,
}

impl AppState {
    /// 動いている言語サーバーを確実に止める（終了時など）
    pub fn shutdown(&self) {
        if let Ok(mut lsp) = self.lsp.lock() {
            lsp.stop();
        }
    }
}

/// 文書のある Lake プロジェクトで `lake serve` を起動する。返り値はプロジェクトの根
#[tauri::command]
pub fn lsp_start(app: AppHandle, state: State<AppState>, doc_path: String) -> Result<String, String> {
    let root = crate::lean::lake_root(Path::new(&doc_path)).ok_or_else(|| tr("Lake プロジェクトが見つからない", "Lake project not found"))?;
    let shared = Arc::clone(&state.lsp);
    let mut lsp = shared.lock().unwrap();
    lsp.stop();
    let gen = lsp.generation;
    let mut cmd = Command::new(crate::env::lake_path());
    cmd.arg("serve")
        .current_dir(&root)
        .env("PATH", crate::env::full_path())
        .env("LEANINGS_LANG", crate::i18n::lang_code())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    crate::env::no_window(&mut cmd);
    let mut child = cmd
        .spawn()
        .map_err(|e| tr(&format!("lake serve を起動できない：{e}"), &format!("Cannot start lake serve: {e}")))?;
    let stdout = child.stdout.take().unwrap();
    lsp.stdin = child.stdin.take();
    lsp.child = Some(child);
    drop(lsp);
    // 言語サーバーからのメッセージを読み、1件ずつ画面へ送る
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        loop {
            let mut len: Option<usize> = None;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    notify_exit(&app, &shared, gen);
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
                notify_exit(&app, &shared, gen);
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

/// 意図しない終了（EOF）だったときだけ子プロセスを回収し、画面へ知らせる
fn notify_exit(app: &AppHandle, shared: &Arc<Mutex<Lsp>>, gen: u64) {
    let mut lsp = match shared.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if lsp.generation != gen {
        return;
    }
    lsp.stdin = None;
    let code = lsp.child.take().and_then(|mut c| c.wait().ok()).and_then(|s| s.code());
    drop(lsp);
    let _ = app.emit("lsp-exit", code);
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
