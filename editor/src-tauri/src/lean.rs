//! Lean と Lake：文書の Lake プロジェクトを探し、書き換え案を `lake env lean` で確かめる（ADR 0026）。

use crate::i18n::tr;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::env::{full_path, which};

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

/// 文書のある Lake プロジェクトの根（言語サーバーを起動し直すかどうかの判断に使う）
#[tauri::command]
pub fn doc_root(path: String) -> Option<String> {
    lake_root(Path::new(&path)).map(|p| p.to_string_lossy().into_owned())
}

/// Lean で確かめた結果の1件
#[derive(Serialize, Debug)]
pub struct LeanMessage {
    /// 0 始まりの行
    line: usize,
    severity: String,
    message: String,
}

/// 書き換え案を確かめる（ADR 0026）。text を一時ファイルに書き、文書の Lake プロジェクトで `lake env lean` にかける
#[tauri::command]
pub async fn lean_check(path: String, text: String) -> Result<Vec<LeanMessage>, String> {
    tauri::async_runtime::spawn_blocking(move || lean_check_blocking(&path, &text))
        .await
        .map_err(|e| e.to_string())?
}

fn lean_check_blocking(path: &str, text: &str) -> Result<Vec<LeanMessage>, String> {
    let root = lake_root(Path::new(path)).ok_or_else(|| tr("Lake プロジェクトが見つからない", "Lake project not found"))?;
    let tmp = std::env::temp_dir().join(format!(
        "leanings-check-{}-{}.lean",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    let env_path = full_path();
    let lake = which("lake", &env_path).ok_or_else(|| tr("lake が見つからない", "lake not found"))?;
    let out = Command::new(lake)
        .args(["env", "lean"])
        .arg(&tmp)
        .current_dir(&root)
        .env("PATH", &env_path)
        .env("LEANINGS_LANG", crate::i18n::lang_code())
        .stdin(Stdio::null())
        .output()
        .map_err(|e| tr(&format!("lake を起動できない：{e}"), &format!("Cannot start lake: {e}")));
    let _ = std::fs::remove_file(&tmp);
    let out = out?;
    let all = String::from_utf8_lossy(&out.stdout).into_owned() + &String::from_utf8_lossy(&out.stderr);
    Ok(parse_lean_output(&all, &tmp.to_string_lossy()))
}

/// `<file>:<行>:<桁>: error: …`（続く行も同じメッセージ）を拾う
fn parse_lean_output(all: &str, file: &str) -> Vec<LeanMessage> {
    let mut out: Vec<LeanMessage> = Vec::new();
    let prefix = format!("{file}:");
    for l in all.lines() {
        if let Some(rest) = l.strip_prefix(&prefix) {
            let mut parts = rest.splitn(4, ':');
            let line = parts.next().and_then(|x| x.parse::<usize>().ok());
            let _col = parts.next();
            // `error` のほか `error(lean.synthInstanceFailed)` の形もある
            let sev = parts.next().map(|x| x.trim().split('(').next().unwrap_or("").to_string());
            let msg = parts.next().map(|x| x.trim_start().to_string());
            if let (Some(line), Some(severity), Some(message)) = (line, sev, msg) {
                out.push(LeanMessage { line: line.saturating_sub(1), severity, message });
                continue;
            }
        }
        if let Some(last) = out.last_mut() {
            last.message.push('\n');
            last.message.push_str(l);
        }
    }
    out
}

#[cfg(test)]
mod check_tests {
    use super::*;

    #[test]
    fn parses_lean_output() {
        let all = "/t/x.lean:40:33: error(lean.x): Type mismatch\n  a\nhas type\n/t/x.lean:2:0: warning: unused\n";
        let m = parse_lean_output(all, "/t/x.lean");
        assert_eq!(m.len(), 2);
        assert_eq!(m[0].line, 39);
        assert_eq!(m[0].severity, "error");
        assert_eq!(m[0].message, "Type mismatch\n  a\nhas type");
        assert_eq!(m[1].severity, "warning");
    }
}

#[cfg(test)]
mod lean_check_tests {
    use super::*;

    /// 実際に lake env lean を動かす（数秒かかる）。cargo test lean_check_real -- --ignored
    #[test]
    #[ignore]
    fn lean_check_real() {
        let doc = concat!(env!("CARGO_MANIFEST_DIR"), "/../../lean/Docs/concept-v2.lean");
        let m = lean_check_blocking(doc, "import Leanings\n\nsentence s_x ≝ 1 = \"a\"\nsentence s_x \"x\"\n").unwrap();
        assert!(m.iter().any(|m| m.severity == "error" && m.line == 2), "{:?}", m.iter().map(|m| (m.line, &m.message)).collect::<Vec<_>>());
        let ok = lean_check_blocking(doc, "import Leanings\n\nsentence s_x ≝ 1 = 1\nsentence s_x \"x\"\n").unwrap();
        assert!(ok.iter().all(|m| m.severity != "error"));
    }
}
