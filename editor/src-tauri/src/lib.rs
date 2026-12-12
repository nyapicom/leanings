//! Leanings エディタの Rust 側（ADR 0005）。
//!
//! - `lake serve`（Lean の言語サーバー）を起動し、画面との間で LSP のメッセージを中継する。
//! - 正本の Lean ファイルを読み書きする。

use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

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
fn lake_root(file: &Path) -> Option<PathBuf> {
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
        let Ok(rd) = std::fs::read_dir(dir) else { return };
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
    write!(stdin, "Content-Length: {}\r\n\r\n{}", message.len(), message).map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}

/// 誤訳の確認の手順（ADR 0017）。スキル `/check-formal` と同じものを Claude Code に渡す
const CHECK_FORMAL: &str = include_str!("../../../.claude/skills/check-formal/SKILL.md");

/// `claude`（Claude Code）の実行ファイル。GUI から起動すると PATH が短いので、よくある場所を先に見る
fn claude_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    for p in [format!("{home}/.local/bin/claude"), format!("{home}/.claude/local/claude"), "/opt/homebrew/bin/claude".into(), "/usr/local/bin/claude".into()] {
        if Path::new(&p).exists() {
            return PathBuf::from(p);
        }
    }
    PathBuf::from("claude")
}

/// 文書の形式化の誤訳を Claude Code に確かめさせ、報告（Markdown）を返す（ADR 0017・0022）。
/// ファイルは書き換えさせない（読む道具と `lake env lean` だけを許す）
#[tauri::command]
async fn check_formal(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = Path::new(&path);
        let cwd = lake_root(file).or_else(|| file.parent().map(Path::to_path_buf)).ok_or("文書のフォルダが分からない")?;
        let home = std::env::var("HOME").unwrap_or_default();
        let path_env = format!("{home}/.elan/bin:{home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:{}", std::env::var("PATH").unwrap_or_default());
        let prompt = format!(
            "次の手順で、Leanings の文書 {path} の形式化の誤訳を確かめて、報告だけを返して。ファイルは書き換えない。\n\n{CHECK_FORMAL}"
        );
        let out = Command::new(claude_path())
            .current_dir(&cwd)
            .env("PATH", path_env)
            .args(["-p", &prompt, "--output-format", "text", "--allowedTools", "Read,Grep,Glob,Bash(lake env lean:*)"])
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("claude を起動できない：{e}"))?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).into_owned())
        } else {
            Err(format!("claude が失敗した：{}{}", String::from_utf8_lossy(&out.stderr), String::from_utf8_lossy(&out.stdout)))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![default_doc_path, doc_root, list_docs, create_doc, read_file, write_file, lsp_start, lsp_send, check_formal])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
