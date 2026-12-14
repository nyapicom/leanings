//! ワークスペース（ADR 0018）：文書の一覧と読み書き、ワークスペースの AI のコマンド（ADR 0026）。

use crate::i18n::tr;
use std::path::Path;
use std::process::Command;

/// 試作用の既定の文書（リポジトリの lean/Docs/Guide.lean。そのフォルダをワークスペースとして開く）
#[tauri::command]
pub fn default_doc_path() -> String {
    let p = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lean/Docs/Guide.lean");
    p.canonicalize().unwrap_or(p).to_string_lossy().into_owned()
}

/// ワークスペース（フォルダ）の中の Leanings の文書（`import Leanings` を含む .lean ファイル）。
/// 隠しフォルダと `.lake` などは見ない
#[tauri::command]
pub fn list_docs(dir: String) -> Result<Vec<String>, String> {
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
        return Err(tr(&format!("フォルダがない：{dir}"), &format!("No such folder: {dir}")));
    }
    let mut out = Vec::new();
    walk(d, &mut out, 0);
    out.sort();
    Ok(out)
}

/// 新しい文書を作る（すでにあれば作らない）
#[tauri::command]
pub fn create_doc(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if p.exists() {
        // 画面はこの印で見分ける（あれば開く）
        return Err(format!("EEXIST: {path}"));
    }
    std::fs::write(p, "import Leanings\n").map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

/// ワークスペースのコマンド（ADR 0026）：`<dir>/.leanings/commands/*.md`。（ファイル名, 中身）
#[tauri::command]
pub fn list_commands(dir: String) -> Vec<(String, String)> {
    let d = Path::new(&dir).join(".leanings").join("commands");
    let mut out: Vec<(String, String)> = std::fs::read_dir(&d)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "md"))
        .filter_map(|p| Some((p.to_string_lossy().into_owned(), std::fs::read_to_string(&p).ok()?)))
        .collect();
    out.sort();
    out
}

/// コマンドの雛形を作る。作ったファイルのパスを返す（あれば作らない）
#[tauri::command]
pub fn create_command(dir: String, name: String, text: String) -> Result<String, String> {
    let d = Path::new(&dir).join(".leanings").join("commands");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let p = d.join(format!("{name}.md"));
    if !p.exists() {
        std::fs::write(&p, text).map_err(|e| e.to_string())?;
    }
    Ok(p.to_string_lossy().into_owned())
}

/// ファイルを既定のアプリで開く（macOS の open）
#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    Command::new("open")
        .arg(&path)
        .status()
        .map_err(|e| e.to_string())
        .and_then(|s| if s.success() { Ok(()) } else { Err(tr(&format!("開けない：{path}"), &format!("Cannot open: {path}"))) })
}
