//! AI に頼む処理（ADR 0023）。手元にある AI の CLI を探し、ユーザーが決めた順で使う。
//!
//! どの AI でも同じ形で動くよう、文書の中身はプロンプトに入れて渡す（AI にファイルを読ませない）。
//! AI には読み取り専用で動いてもらう（ファイルを書き換えさせない）。

use crate::i18n::tr;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::env::{full_path, refresh_path, search_dirs, which};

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
        id: "agy",
        name: "Antigravity CLI",
        bin: "agy",
    },
];

/// 旧来の CLI。手元にある場合だけ一覧に出す（なければノイズにしない）
const LEGACY: &[Known] = &[Known {
    id: "gemini",
    name: "Gemini CLI",
    bin: "gemini",
}];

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
/// Antigravity CLI の推論の強さ（`agy --help` の --effort）
const AGY_EFFORTS: &[&str] = &["low", "medium", "high", "xhigh", "max"];

/// AI ごとのモデルの候補と推論の強さ。Claude Code は別名（最新のモデルを指す）、
/// Codex は `codex debug models`、Antigravity CLI は `agy models` から取る。Gemini は一覧を出せないので空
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
            let mut cmd = Command::new(bin);
            cmd.args(["debug", "models"]).env("PATH", env_path).stdin(Stdio::null());
            crate::env::no_window(&mut cmd);
            let models = cmd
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
        "agy" => {
            let mut cmd = Command::new(bin);
            cmd.arg("models").env("PATH", env_path).stdin(Stdio::null());
            crate::env::no_window(&mut cmd);
            let models = cmd
                .output()
                .ok()
                .filter(|o| o.status.success())
                .map(|o| agy_models(&String::from_utf8_lossy(&o.stdout)))
                .unwrap_or_default();
            (models, strs(AGY_EFFORTS))
        }
        _ => (vec![], vec![]),
    }
}

/// `agy models` の出力（`<id>  <表示名>` の行）からモデルの一覧を取り出す。
/// モデル ID 自体に推論の強さ（High / Low など）が含まれるため、モデル別の efforts は空にする
fn agy_models(out: &str) -> Vec<Model> {
    out.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let mut parts = trimmed.splitn(2, char::is_whitespace);
            let id = parts.next()?.trim();
            if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) {
                return None;
            }
            let name = parts.next().map(str::trim).filter(|s| !s.is_empty()).unwrap_or(id);
            Some(Model {
                id: id.to_string(),
                name: name.to_string(),
                efforts: vec![],
            })
        })
        .collect()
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

fn detect_one(k: &Known, path: &str) -> Found {
    let p = which(k.bin, path);
    let version = p.as_ref().and_then(|p| {
        let mut cmd = Command::new(p);
        cmd.arg("--version").env("PATH", path).stdin(Stdio::null());
        crate::env::no_window(&mut cmd);
        let o = cmd.output().ok()?;
        let v = String::from_utf8_lossy(&o.stdout)
            .lines()
            .find(|l| !l.trim().is_empty())?
            .trim()
            .to_string();
        Some(v)
    });
    let (models, efforts) = p.as_ref().map(|p| models_of(k.id, p, path)).unwrap_or_default();
    Found {
        id: k.id.into(),
        name: k.name.into(),
        path: p.map(|p| p.to_string_lossy().into_owned()),
        version,
        models,
        efforts,
    }
}

/// `ai_detect` の結果：見つけた CLI 一覧と、探索した PATH のディレクトリ一覧（ADR 0144）
#[derive(Serialize)]
pub struct DetectResult {
    pub found: Vec<Found>,
    pub searched: Vec<String>,
}

/// 手元にある AI の CLI を探す。refresh が true ならログインシェルの PATH 等も取り直す
#[tauri::command]
pub async fn ai_detect(refresh: Option<bool>) -> DetectResult {
    tauri::async_runtime::spawn_blocking(move || {
        let path = if refresh.unwrap_or(false) { refresh_path() } else { full_path() };
        let mut found: Vec<Found> = KNOWN.iter().map(|k| detect_one(k, &path)).collect();
        for k in LEGACY {
            let f = detect_one(k, &path);
            if f.path.is_some() {
                found.push(f);
            }
        }
        DetectResult {
            found,
            searched: search_dirs(&path),
        }
    })
    .await
    .unwrap_or(DetectResult {
        found: vec![],
        searched: vec![],
    })
}

/// AI 実行の既定タイムアウト（長考する推論も許しつつ、ハングしたプロセスを放置しない）
const AI_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const POLL_INTERVAL: Duration = Duration::from_millis(100);

/// 実行中の AI ジョブ（job_id → キャンセル用フラグ）。画面から `ai_cancel` で止める
static RUNNING: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = LazyLock::new(Default::default);

/// スコープを抜けたら登録を外すガード
struct JobGuard(Option<String>);
impl Drop for JobGuard {
    fn drop(&mut self) {
        if let Some(id) = self.0.take() {
            if let Ok(mut map) = RUNNING.lock() {
                map.remove(&id);
            }
        }
    }
}

/// 一時ファイルを成功・失敗・キャンセルのどの経路でも消すガード
struct TempFile(PathBuf);
impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// 実行中の AI ジョブを止める（画面のキャンセルボタンから呼ぶ）
#[tauri::command]
pub fn ai_cancel(job_id: String) -> bool {
    let Ok(map) = RUNNING.lock() else { return false };
    if let Some(flag) = map.get(&job_id) {
        flag.store(true, Ordering::SeqCst);
        true
    } else {
        false
    }
}

/// アプリ終了時に走っている AI プロセスをすべて止める
pub fn shutdown() {
    if let Ok(map) = RUNNING.lock() {
        for flag in map.values() {
            flag.store(true, Ordering::SeqCst);
        }
    }
}

/// AI に頼む（ADR 0026）。プロンプトはエディタが作る（コマンドの手順＋文書の中身＋返し方）。答えを返す。
/// path は文書のパス（AI を動かすフォルダを決めるため）、job_id はキャンセルに使う識別子
#[tauri::command]
pub async fn ai_run(provider: Provider, prompt: String, path: String, job_id: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run_blocking(provider, prompt, path, job_id, AI_TIMEOUT))
        .await
        .map_err(|e| e.to_string())?
}

/// 子プロセスを確実に止める（Windows では cmd.exe や .cmd ラッパー配下の孫プロセスごと終了させる）
fn kill_tree(child: &mut Child) {
    #[cfg(windows)]
    {
        let mut tk = Command::new("taskkill");
        tk.args(["/PID", &child.id().to_string(), "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        crate::env::no_window(&mut tk);
        let _ = tk.status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// 子プロセスの stdout/stderr を別スレッドで読みつつ、キャンセルとタイムアウトを見張りながら完了を待つ
fn wait_child(mut child: Child, cancel: &AtomicBool, timeout: Duration) -> Result<(std::process::ExitStatus, String, String), String> {
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let out_t = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut s) = stdout {
            let _ = s.read_to_end(&mut buf);
        }
        buf
    });
    let err_t = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut s) = stderr {
            let _ = s.read_to_end(&mut buf);
        }
        buf
    });
    let started = Instant::now();
    let status = loop {
        if cancel.load(Ordering::SeqCst) {
            kill_tree(&mut child);
            let _ = out_t.join();
            let _ = err_t.join();
            return Err(tr("中断した", "Cancelled"));
        }
        if started.elapsed() >= timeout {
            kill_tree(&mut child);
            let _ = out_t.join();
            let _ = err_t.join();
            return Err(tr("時間切れで中断した", "Timed out"));
        }
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => std::thread::sleep(POLL_INTERVAL),
            Err(e) => {
                kill_tree(&mut child);
                return Err(e.to_string());
            }
        }
    };
    let stdout = String::from_utf8_lossy(&out_t.join().unwrap_or_default()).into_owned();
    let stderr = String::from_utf8_lossy(&err_t.join().unwrap_or_default()).into_owned();
    Ok((status, stdout, stderr))
}

fn run_blocking(provider: Provider, prompt: String, path: String, job_id: Option<String>, timeout: Duration) -> Result<String, String> {
    let cancel = Arc::new(AtomicBool::new(false));
    let _job_guard = if let Some(id) = job_id {
        if let Ok(mut map) = RUNNING.lock() {
            map.insert(id.clone(), Arc::clone(&cancel));
        }
        JobGuard(Some(id))
    } else {
        JobGuard(None)
    };
    let file = Path::new(&path);
    let cwd = crate::lean::lake_root(file)
        .or_else(|| file.parent().map(Path::to_path_buf))
        .ok_or_else(|| tr("文書のフォルダが分からない", "Cannot tell the document's folder"))?;
    let env_path = full_path();
    let bin = |b: &str| which(b, &env_path).ok_or(tr(&format!("{b} が見つからない"), &format!("{b} not found")));
    let tmp = TempFile(std::env::temp_dir().join(format!(
        "leanings-ai-{}-{}.md",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    )));
    let model = provider.model.as_deref().filter(|m| !m.trim().is_empty());
    let effort = provider.effort.as_deref().filter(|e| !e.trim().is_empty());
    let mut stdin_prompt = false;
    let mut cmd = match (provider.id.as_str(), &provider.command) {
        (_, Some(c)) => {
            // ユーザーが書いたコマンド：シェルで動かし、プロンプトは標準入力に渡す
            #[cfg(windows)]
            let c2 = {
                let shell = std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".into());
                let mut cmd = Command::new(shell);
                cmd.args(["/C", c]);
                cmd
            };
            #[cfg(not(windows))]
            let c2 = {
                let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
                let mut cmd = Command::new(shell);
                cmd.args(["-lc", c]);
                cmd
            };
            stdin_prompt = true;
            c2
        }
        ("claude", None) => {
            let mut c = Command::new(bin("claude")?);
            c.args([
                "-p",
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
            // プロンプトは標準入力で渡す（大きな文書で引数長上限に当たらないように）
            stdin_prompt = true;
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
            .arg(&tmp.0);
            if let Some(m) = model {
                c.args(["--model", m]);
            }
            if let Some(e) = effort {
                // 推論の強さには専用の引数がないので設定を上書きする
                c.arg("-c").arg(format!("model_reasoning_effort=\"{e}\""));
            }
            // `-` で標準入力からプロンプトを読む（長文でも引数長上限に当たらない）
            c.arg("-");
            stdin_prompt = true;
            c
        }
        ("agy", None) => {
            let mut c = Command::new(bin("agy")?);
            c.args([
                "-p",
                &prompt,
                "--output-format",
                "text",
                "--disable-slash-commands",
                "--sandbox",
            ]);
            if let Some(m) = model {
                c.args(["--model", m]);
            }
            if let Some(e) = effort {
                c.args(["--effort", e]);
            }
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
    crate::env::no_window(&mut cmd);
    cmd.stdin(if stdin_prompt {
        Stdio::piped()
    } else {
        Stdio::null()
    });
    let mut child = cmd.spawn().map_err(|e| tr(&format!("起動できない：{e}"), &format!("Cannot start: {e}")))?;
    if stdin_prompt {
        if let Some(mut s) = child.stdin.take() {
            // 大きなプロンプトでパイプが詰まらないよう、別スレッドで書き込む
            let bytes = prompt.into_bytes();
            std::thread::spawn(move || {
                let _ = s.write_all(&bytes);
            });
        }
    }
    let (status, stdout, stderr) = wait_child(child, &cancel, timeout)?;
    if !status.success() {
        return Err(tr(&format!("失敗した（{status}）\n{stderr}{stdout}"), &format!("Failed ({status})\n{stderr}{stdout}")));
    }
    if provider.id == "codex" && provider.command.is_none() {
        return std::fs::read_to_string(&tmp.0)
            .map_err(|e| tr(&format!("答えを読めない：{e}\n{stderr}"), &format!("Cannot read the answer: {e}\n{stderr}")));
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

    #[test]
    fn agy_models_parses_table() {
        let out = "gemini-4-neon-high             Gemini 4 Neon (High)\ngemini-4-carbon-medium         Gemini 4 Carbon (Medium)\n\n";
        let ms = agy_models(out);
        assert_eq!(ms.len(), 2);
        assert_eq!(ms[0].id, "gemini-4-neon-high");
        assert_eq!(ms[0].name, "Gemini 4 Neon (High)");
        assert!(ms[0].efforts.is_empty());
        assert_eq!(ms[1].id, "gemini-4-carbon-medium");
        assert_eq!(ms[1].name, "Gemini 4 Carbon (Medium)");
    }

    #[test]
    fn ai_cancel_stops_running_process() {
        let dir = std::env::temp_dir();
        let doc = dir.join("dummy.lean").to_string_lossy().into_owned();
        let job_id = format!("test-cancel-{}", std::process::id());
        let jid = job_id.clone();
        let t = std::thread::spawn(move || {
            run_blocking(
                Provider {
                    id: "custom".into(),
                    command: Some("sleep 30".into()),
                    model: None,
                    effort: None,
                },
                "hello".into(),
                doc,
                Some(jid),
                Duration::from_secs(30),
            )
        });
        // 登録されるまで少し待ってからキャンセル
        for _ in 0..50 {
            if ai_cancel(job_id.clone()) {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let res = t.join().unwrap();
        assert!(res.is_err());
    }

    #[test]
    fn ai_timeout_stops_running_process() {
        let dir = std::env::temp_dir();
        let doc = dir.join("dummy.lean").to_string_lossy().into_owned();
        let res = run_blocking(
            Provider {
                id: "custom".into(),
                command: Some("sleep 30".into()),
                model: None,
                effort: None,
            },
            "hello".into(),
            doc,
            None,
            Duration::from_millis(200),
        );
        assert!(res.is_err());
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
        let r = run_blocking(Provider { id, command, model, effort }, prompt, doc, None, AI_TIMEOUT);
        println!("{r:?}");
        assert!(r.is_ok());
    }
}
