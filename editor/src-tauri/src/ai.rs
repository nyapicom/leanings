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

/// 選べるモデル（ADR 0100）
#[derive(Serialize)]
pub struct Model {
    /// CLI に渡す名前
    id: String,
    /// 見せる名前
    name: String,
    /// 選べる推論の強さ（空なら選べない）
    efforts: Vec<String>,
}

/// 見つけた AI
#[derive(Serialize)]
pub struct Found {
    id: String,
    name: String,
    /// 見つからなければ None
    path: Option<String>,
    version: Option<String>,
    /// 選べるモデルの候補（分からなければ空。名前を手で書ける）
    models: Vec<Model>,
    /// モデルを選ばない（CLI の既定の）ときに選べる推論の強さ。空なら CLI が受けない
    efforts: Vec<String>,
}

/// 使う AI。知っている CLI（id）か、ユーザーが書いたコマンド（command。プロンプトは標準入力に渡す）。
/// model・effort は知っている CLI のときだけ使う。None なら CLI の既定（ADR 0100）
#[derive(Deserialize)]
pub struct Provider {
    id: String,
    command: Option<String>,
    model: Option<String>,
    effort: Option<String>,
}

fn strs(xs: &[&str]) -> Vec<String> {
    xs.iter().map(|x| x.to_string()).collect()
}

/// Claude Code の推論の強さ（`claude --help` の --effort）
const CLAUDE_EFFORTS: &[&str] = &["low", "medium", "high", "xhigh", "max"];

/// AI ごとのモデルの候補と推論の強さ。Claude Code は別名（最新のモデルを指す）、
/// Codex は `codex debug models` の一覧のうち見せるもの、Gemini は一覧を出せないので空
fn models_of(id: &str, bin: &Path, env_path: &str) -> (Vec<Model>, Vec<String>) {
    match id {
        "claude" => (
            ["fable", "opus", "sonnet", "haiku"]
                .iter()
                .map(|m| Model {
                    id: m.to_string(),
                    name: format!("{}{}", m[..1].to_uppercase(), &m[1..]),
                    efforts: strs(CLAUDE_EFFORTS),
                })
                .collect(),
            strs(CLAUDE_EFFORTS),
        ),
        "codex" => {
            let models = Command::new(bin)
                .args(["debug", "models"])
                .env("PATH", env_path)
                .stdin(Stdio::null())
                .output()
                .ok()
                .and_then(|o| codex_models(&String::from_utf8_lossy(&o.stdout)))
                .unwrap_or_default();
            // 既定のモデルの強さは分からないので、候補のどれかが受けるものを並べる
            let mut efforts: Vec<String> = vec![];
            for m in &models {
                for e in &m.efforts {
                    if !efforts.contains(e) {
                        efforts.push(e.clone());
                    }
                }
            }
            (models, efforts)
        }
        _ => (vec![], vec![]),
    }
}

/// `codex debug models` の JSON から、一覧に見せるモデルを取り出す
fn codex_models(json: &str) -> Option<Vec<Model>> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let ms = v.get("models")?.as_array()?;
    Some(
        ms.iter()
            .filter(|m| m.get("visibility").and_then(|x| x.as_str()) != Some("hide"))
            .filter_map(|m| {
                let id = m.get("slug")?.as_str()?.to_string();
                let name = m.get("display_name").and_then(|x| x.as_str()).unwrap_or(&id).to_string();
                let efforts = m
                    .get("supported_reasoning_levels")
                    .and_then(|x| x.as_array())
                    .map(|a| a.iter().filter_map(|e| Some(e.get("effort")?.as_str()?.to_string())).collect())
                    .unwrap_or_default();
                Some(Model { id, name, efforts })
            })
            .collect(),
    )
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
                let (models, efforts) = p.as_ref().map(|p| models_of(k.id, p, &path)).unwrap_or_default();
                Found {
                    id: k.id.into(),
                    name: k.name.into(),
                    path: p.map(|p| p.to_string_lossy().into_owned()),
                    version,
                    models,
                    efforts,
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
    let model = provider.model.as_deref().filter(|m| !m.trim().is_empty());
    let effort = provider.effort.as_deref().filter(|e| !e.trim().is_empty());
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
            if let Some(m) = model {
                c.args(["--model", m]);
            }
            if let Some(e) = effort {
                c.args(["--effort", e]);
            }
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
            .arg(&tmp);
            if let Some(m) = model {
                c.args(["--model", m]);
            }
            if let Some(e) = effort {
                // 推論の強さには専用の引数がないので設定を上書きする
                c.arg("-c").arg(format!("model_reasoning_effort=\"{e}\""));
            }
            c.arg(&prompt);
            c
        }
        ("gemini", None) => {
            let mut c = Command::new(bin("gemini")?);
            c.args(["-p", &prompt, "--approval-mode", "plan", "-o", "text"]);
            if let Some(m) = model {
                c.args(["--model", m]);
            }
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

    #[test]
    fn codex_models_hides_hidden() {
        let j = r#"{"models":[{"slug":"a","display_name":"A","visibility":"list","supported_reasoning_levels":[{"effort":"low"},{"effort":"high"}]},{"slug":"b","visibility":"hide"}]}"#;
        let ms = codex_models(j).unwrap();
        assert_eq!(ms.len(), 1);
        assert_eq!(ms[0].name, "A");
        assert_eq!(ms[0].efforts, vec!["low", "high"]);
    }

    /// 実際に AI を呼ぶ（時間と料金がかかるので普段は飛ばす）。
    /// LEANINGS_AI=codex LEANINGS_DOC=/path/to/doc.lean cargo test ai_run_real -- --ignored --nocapture
    #[test]
    #[ignore]
    fn ai_run_real() {
        let id = std::env::var("LEANINGS_AI").unwrap_or("claude".into());
        let command = std::env::var("LEANINGS_AI_COMMAND").ok();
        let model = std::env::var("LEANINGS_AI_MODEL").ok();
        let effort = std::env::var("LEANINGS_AI_EFFORT").ok();
        let doc = std::env::var("LEANINGS_DOC").expect("LEANINGS_DOC");
        let text = std::fs::read_to_string(&doc).unwrap();
        let prompt = format!("次の Leanings の文書の、形式化の誤訳を確かめて短く報告して。\n\n{text}");
        let r = run_blocking(Provider { id, command, model, effort }, prompt, doc);
        println!("{r:?}");
        assert!(r.is_ok());
    }
}
