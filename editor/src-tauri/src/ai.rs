//! AI に頼む処理（ADR 0023）。手元にある AI の CLI を探し、ユーザーが決めた順で使う。
//!
//! どの AI でも同じ形で動くよう、文書の中身はプロンプトに入れて渡す（AI にファイルを読ませない）。
//! AI には読み取り専用で動いてもらう（ファイルを書き換えさせない）。

use crate::i18n::tr;
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

use crate::env::{full_path, which};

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
    let cwd = crate::lean::lake_root(file)
        .or_else(|| file.parent().map(Path::to_path_buf))
        .ok_or_else(|| tr("文書のフォルダが分からない", "Cannot tell the document's folder"))?;
    let env_path = full_path();
    let bin = |b: &str| which(b, &env_path).ok_or(tr(&format!("{b} が見つからない"), &format!("{b} not found")));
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
        (id, None) => return Err(tr(&format!("知らない AI：{id}"), &format!("Unknown AI: {id}"))),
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
    let mut child = cmd.spawn().map_err(|e| tr(&format!("起動できない：{e}"), &format!("Cannot start: {e}")))?;
    if stdin_prompt {
        if let Some(mut s) = child.stdin.take() {
            s.write_all(prompt.as_bytes()).map_err(|e| e.to_string())?;
        }
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    if !out.status.success() {
        return Err(tr(&format!("失敗した（{}）\n{stderr}{stdout}", out.status), &format!("Failed ({})\n{stderr}{stdout}", out.status)));
    }
    if provider.id == "codex" && provider.command.is_none() {
        let r = std::fs::read_to_string(&tmp).map_err(|e| tr(&format!("答えを読めない：{e}\n{stderr}"), &format!("Cannot read the answer: {e}\n{stderr}")));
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
