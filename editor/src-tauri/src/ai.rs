//! AI に頼む処理（ADR 0023）。手元にある AI の CLI を探し、ユーザーが決めた順で使う。
//!
//! どの AI でも同じ形で動くよう、文書の中身はプロンプトに入れて渡す（AI にファイルを読ませない）。
//! AI には読み取り専用で動いてもらう（ファイルを書き換えさせない）。

use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// 知っている AI の CLI
struct Known {
    id: &'static str,
    name: &'static str,
    bin: &'static str,
}

const KNOWN: &[Known] = &[
    Known {
        id: "claude",
        name: "Claude Code",
        bin: "claude",
    },
    Known {
        id: "codex",
        name: "Codex CLI",
        bin: "codex",
    },
    Known {
        id: "gemini",
        name: "Gemini CLI",
        bin: "gemini",
    },
];

/// 見つけた AI
#[derive(Serialize)]
pub struct Found {
    id: String,
    name: String,
    /// 見つからなければ None
    path: Option<String>,
    version: Option<String>,
}

/// 使う AI。知っている CLI（id）か、ユーザーが書いたコマンド（command。プロンプトは標準入力に渡す）
#[derive(Deserialize)]
pub struct Provider {
    id: String,
    command: Option<String>,
}

fn home() -> String {
    std::env::var("HOME").unwrap_or_default()
}

/// GUI から起動すると PATH が短いので、ログインシェルの PATH とよくある場所を足す
fn full_path() -> String {
    let h = home();
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let login = Command::new(&shell)
        .args(["-lc", "printf %s \"$PATH\""])
        .stdin(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    let base = std::env::var("PATH").unwrap_or_default();
    format!("{login}:{h}/.local/bin:{h}/.claude/local:{h}/.elan/bin:/opt/homebrew/bin:/usr/local/bin:{base}")
}

fn which(bin: &str, path: &str) -> Option<PathBuf> {
    path.split(':')
        .filter(|d| !d.is_empty())
        .map(|d| Path::new(d).join(bin))
        .find(|p| p.is_file())
}

/// 手元にある AI の CLI を探す
#[tauri::command]
pub async fn ai_detect() -> Vec<Found> {
    tauri::async_runtime::spawn_blocking(|| {
        let path = full_path();
        KNOWN
            .iter()
            .map(|k| {
                let p = which(k.bin, &path);
                let version = p.as_ref().and_then(|p| {
                    let o = Command::new(p)
                        .arg("--version")
                        .env("PATH", &path)
                        .stdin(Stdio::null())
                        .output()
                        .ok()?;
                    let v = String::from_utf8_lossy(&o.stdout)
                        .lines()
                        .find(|l| !l.trim().is_empty())?
                        .trim()
                        .to_string();
                    Some(v)
                });
                Found {
                    id: k.id.into(),
                    name: k.name.into(),
                    path: p.map(|p| p.to_string_lossy().into_owned()),
                    version,
                }
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// AI に頼む（ADR 0026）。プロンプトはエディタが作る（コマンドの手順＋文書の中身＋返し方）。答えを返す。
/// path は文書のパス（AI を動かすフォルダを決めるため）
#[tauri::command]
pub async fn ai_run(provider: Provider, prompt: String, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run_blocking(provider, prompt, path))
        .await
        .map_err(|e| e.to_string())?
}

fn run_blocking(provider: Provider, prompt: String, path: String) -> Result<String, String> {
    let file = Path::new(&path);
    let cwd = crate::lake_root(file)
        .or_else(|| file.parent().map(Path::to_path_buf))
        .ok_or("文書のフォルダが分からない")?;
    let env_path = full_path();
    let bin = |b: &str| which(b, &env_path).ok_or(format!("{b} が見つからない"));
    let tmp = std::env::temp_dir().join(format!(
        "leanings-ai-{}-{}.md",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    let mut stdin_prompt = false;
    let mut cmd = match (provider.id.as_str(), &provider.command) {
        (_, Some(c)) => {
            // ユーザーが書いたコマンド：ログインシェルで動かし、プロンプトは標準入力に渡す
            let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
            let mut c2 = Command::new(shell);
            c2.args(["-lc", c]);
            stdin_prompt = true;
            c2
        }
        ("claude", None) => {
            let mut c = Command::new(bin("claude")?);
            c.args([
                "-p",
                &prompt,
                "--output-format",
                "text",
                "--allowedTools",
                "Read,Grep,Glob,Bash(lake env lean:*)",
            ]);
            c
        }
        ("codex", None) => {
            // 標準出力には途中の出来事も出るので、最後の答えだけをファイルに書かせる
            let mut c = Command::new(bin("codex")?);
            c.args([
                "exec",
                "--sandbox",
                "read-only",
                "--skip-git-repo-check",
                "--ephemeral",
                "--color",
                "never",
                "-o",
            ])
            .arg(&tmp)
            .arg(&prompt);
            c
        }
        ("gemini", None) => {
            let mut c = Command::new(bin("gemini")?);
            c.args(["-p", &prompt, "--approval-mode", "plan", "-o", "text"]);
            c
        }
        (id, None) => return Err(format!("知らない AI：{id}")),
    };
    cmd.current_dir(&cwd)
        .env("PATH", &env_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cmd.stdin(if stdin_prompt {
        Stdio::piped()
    } else {
        Stdio::null()
    });
    let mut child = cmd.spawn().map_err(|e| format!("起動できない：{e}"))?;
    if stdin_prompt {
        if let Some(mut s) = child.stdin.take() {
            s.write_all(prompt.as_bytes()).map_err(|e| e.to_string())?;
        }
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    if !out.status.success() {
        return Err(format!("失敗した（{}）\n{stderr}{stdout}", out.status));
    }
    if provider.id == "codex" && provider.command.is_none() {
        let r = std::fs::read_to_string(&tmp).map_err(|e| format!("答えを読めない：{e}\n{stderr}"));
        let _ = std::fs::remove_file(&tmp);
        return r;
    }
    Ok(stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 実際に AI を呼ぶ（時間と料金がかかるので普段は飛ばす）。
    /// LEANINGS_AI=codex LEANINGS_DOC=/path/to/doc.lean cargo test ai_run_real -- --ignored --nocapture
    #[test]
    #[ignore]
    fn ai_run_real() {
        let id = std::env::var("LEANINGS_AI").unwrap_or("claude".into());
        let command = std::env::var("LEANINGS_AI_COMMAND").ok();
        let doc = std::env::var("LEANINGS_DOC").expect("LEANINGS_DOC");
        let text = std::fs::read_to_string(&doc).unwrap();
        let prompt = format!("次の Leanings の文書の、形式化の誤訳を確かめて短く報告して。\n\n{text}");
        let r = run_blocking(Provider { id, command }, prompt, doc);
        println!("{r:?}");
        assert!(r.is_ok());
    }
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
    let root = crate::lake_root(Path::new(path)).ok_or("Lake プロジェクトが見つからない")?;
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
    let lake = which("lake", &env_path).ok_or("lake が見つからない")?;
    let out = Command::new(lake)
        .args(["env", "lean"])
        .arg(&tmp)
        .current_dir(&root)
        .env("PATH", &env_path)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("lake を起動できない：{e}"));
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
        .and_then(|s| if s.success() { Ok(()) } else { Err(format!("開けない：{path}")) })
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
        let doc = concat!(env!("CARGO_MANIFEST_DIR"), "/../../lean/Docs/Samples/Proof.lean");
        let m = lean_check_blocking(doc, "import Leanings\n\nsentence s_x ≝ 1 = \"a\"\nsentence s_x \"x\"\n").unwrap();
        assert!(m.iter().any(|m| m.severity == "error" && m.line == 2), "{:?}", m.iter().map(|m| (m.line, &m.message)).collect::<Vec<_>>());
        let ok = lean_check_blocking(doc, "import Leanings\n\nsentence s_x ≝ 1 = 1\nsentence s_x \"x\"\n").unwrap();
        assert!(ok.iter().all(|m| m.severity != "error"));
    }
}
