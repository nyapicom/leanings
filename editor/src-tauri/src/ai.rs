//! AI に頼む処理（ADR 0023）。手元にある AI の CLI を探し、ユーザーが決めた順で使う。
//!
//! どの AI でも同じ形で動くよう、文書の中身はプロンプトに入れて渡す（AI にファイルを読ませない）。
//! AI には読み取り専用で動いてもらう（ファイルを書き換えさせない）。

use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// 誤訳の確認の手順（ADR 0017）。スキル `/check-formal` と同じもの
const CHECK_FORMAL: &str = include_str!("../../../.claude/skills/check-formal/SKILL.md");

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

/// 誤訳の確認のプロンプト
fn check_formal_prompt(path: &str, text: &str) -> String {
    format!(
        "次の手順で、Leanings の文書 {path} の形式化の誤訳を確かめて、報告だけを返して。ファイルは書き換えない。\
         文書の中身は下に全部入れてある（ファイルを読まなくてよい）。\n\n\
         <手順>\n{CHECK_FORMAL}\n</手順>\n\n<文書 path=\"{path}\">\n{text}\n</文書>\n"
    )
}

/// AI に頼む。今は誤訳の確認（task = "check_formal"）だけ。報告（Markdown）を返す
#[tauri::command]
pub async fn ai_run(provider: Provider, task: String, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run_blocking(provider, task, path))
        .await
        .map_err(|e| e.to_string())?
}

fn run_blocking(provider: Provider, task: String, path: String) -> Result<String, String> {
    if task != "check_formal" {
        return Err(format!("知らない処理：{task}"));
    }
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let prompt = check_formal_prompt(&path, &text);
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
        let r = run_blocking(Provider { id, command }, "check_formal".into(), doc);
        println!("{r:?}");
        assert!(r.is_ok());
    }
}
