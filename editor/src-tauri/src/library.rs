//! Leanings のライブラリと Lean の用意（ADR 0066）。.app とワークスペースだけで動かす。
//!
//! - ライブラリ：開発中はリポジトリの `lean/`。配布した .app では、同梱した Leanings のソース
//!   （`Resources/leanings/`）をアプリのデータのフォルダに写し、そこを使う（.app の中は書けないので、Lake がそこでビルドする）。
//! - ワークスペースの `lakefile.toml` の `require leanings` の path は、開くたびに今のライブラリの場所に書き直す
//!   （別の Mac や、アプリを動かした後でも開けるように）。`lean-toolchain` もライブラリに合わせる。
//! - Lean 本体は elan で入れる。elan はワークスペースの `lean-toolchain` の版を、初めて使うときに自分で取ってくる。

use crate::env::lake_path;
use crate::i18n::tr;
use serde::Serialize;
use std::collections::HashSet;
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

/// ワークスペースの書式バージョン。構文やライブラリに互換性のない変更を入れるときに上げ、`migrate_workspace` に手順を足す
pub const FORMAT_VERSION: u32 = 1;
const FORMAT_VERSION_FILE: &str = ".leanings/format-version";

/// ワークスペースに記録された書式バージョン（記録がなければ None）
pub(crate) fn read_format_version(root: &Path) -> Option<u32> {
    std::fs::read_to_string(root.join(FORMAT_VERSION_FILE)).ok()?.trim().parse().ok()
}

/// ワークスペースに書式バージョンを記録する
pub(crate) fn write_format_version(root: &Path, version: u32) -> Result<(), String> {
    let p = root.join(FORMAT_VERSION_FILE);
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    write_if_changed(&p, format!("{version}\n").as_bytes())
}

/// ワークスペース更新（fix_workspace）の結果。画面で移行・版更新・古いアプリ警告を出すのに使う
#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct FixResult {
    pub migrated: bool,
    pub from_version: u32,
    pub to_version: u32,
    pub toolchain_changed: bool,
    pub newer_app_needed: bool,
    pub app_version: u32,
    /// ワークスペースの `lean-toolchain`（例：`leanprover/lean4:v4.36.0`）。復旧案内の手動コマンド生成に使う
    pub toolchain: String,
}

/// 旧書式から新書式への段階的マイグレーション。版を上げるときはここへ変換関数を足す
fn migrate_workspace(_root: &Path, from: u32, to: u32) -> Result<(), String> {
    let mut v = from;
    while v < to {
        match v {
            // 0 → 1：書式バージョン導入前の既存ワークスペース。構文互換あり（記録の付与のみ）
            0 => v = 1,
            _ => v += 1,
        }
    }
    Ok(())
}

/// ライブラリのソース（Leanings.lean・Leanings/*.lean・lean-toolchain）を src から dst に写し、ライブラリだけの
/// lakefile を書く。中身が同じファイルは書かない（Lake に作り直させない）
pub(crate) fn install_library(src: &Path, dst: &Path) -> Result<(), String> {
    fn copy_tree(src: &Path, dst: &Path) -> Result<(), String> {
        std::fs::create_dir_all(dst).map_err(|e| e.to_string())?;
        for e in std::fs::read_dir(src).map_err(|e| e.to_string())?.flatten() {
            let (s, d) = (e.path(), dst.join(e.file_name()));
            if s.is_dir() {
                copy_tree(&s, &d)?;
            } else {
                write_if_changed(&d, &std::fs::read(&s).map_err(|e| e.to_string())?)?;
            }
        }
        Ok(())
    }
    copy_tree(src, dst)?;
    let lakefile = "name = \"leanings\"\ndefaultTargets = [\"Leanings\"]\n\n[[lean_lib]]\nname = \"Leanings\"\n";
    write_if_changed(&dst.join("lakefile.toml"), lakefile.as_bytes())
}

fn write_if_changed(p: &Path, bytes: &[u8]) -> Result<(), String> {
    if std::fs::read(p).ok().as_deref() == Some(bytes) {
        return Ok(());
    }
    std::fs::write(p, bytes).map_err(|e| e.to_string())
}

/// 今のライブラリの場所（Lake プロジェクトの根）
pub(crate) fn library_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        return Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../lean")
            .canonicalize()
            .map(crate::env::strip_unc)
            .map_err(|e| e.to_string());
    }
    let src = crate::env::strip_unc(app.path().resource_dir().map_err(|e| e.to_string())?).join("leanings");
    let dst = crate::env::strip_unc(app.path().app_data_dir().map_err(|e| e.to_string())?).join("leanings");
    install_library(&src, &dst)?;
    Ok(dst)
}

/// TOML の文字列
pub(crate) fn toml_str(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

/// lakefile.toml の `require leanings` の path を lib に書き直したもの。path で require していなければ None
pub(crate) fn repoint_lakefile(text: &str, lib: &Path) -> Option<String> {
    let mut out = Vec::new();
    let mut in_leanings = false;
    let mut changed = false;
    let mut found = false;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') {
            in_leanings = false;
        }
        if t == "name = \"leanings\"" && out.last().is_some_and(|l: &String| l.trim() == "[[require]]") {
            in_leanings = true;
        }
        if in_leanings && t.starts_with("path") && t.contains('=') {
            found = true;
            let new = format!("path = {}", toml_str(&lib.to_string_lossy()));
            changed |= t != new;
            out.push(new);
            continue;
        }
        out.push(line.to_string());
    }
    if !found {
        return None;
    }
    Some(if changed { out.join("\n") + "\n" } else { text.to_string() })
}

/// lake-manifest.json の leanings（path で require したもの）の dir を lib に書き直したもの。変わらなければ None。
/// Lake は lakefile の path を変えても manifest の dir を使い続けるので、両方を書き直す（ADR 0081 で見つけた）
pub(crate) fn repoint_manifest(text: &str, lib: &Path) -> Option<String> {
    let mut v: serde_json::Value = serde_json::from_str(text).ok()?;
    let new = lib.to_string_lossy().to_string();
    let mut changed = false;
    for p in v.get_mut("packages")?.as_array_mut()? {
        if p.get("name").and_then(|n| n.as_str()) == Some("leanings") && p.get("type").and_then(|t| t.as_str()) == Some("path") {
            if p.get("dir").and_then(|d| d.as_str()) != Some(new.as_str()) {
                p["dir"] = serde_json::Value::String(new.clone());
                changed = true;
            }
        }
    }
    changed.then(|| serde_json::to_string_pretty(&v).unwrap_or_default() + "\n")
}

/// ワークスペースを今のライブラリに向け、必要なら更新前バックアップと移行を行う（ADR 0066）。
/// Leanings を path で require しているワークスペースだけを書き直す
#[tauri::command]
pub fn fix_workspace(app: AppHandle, dir: String) -> Result<FixResult, String> {
    let lib = library_dir(&app)?;
    fix_workspace_with(Path::new(&dir), &lib)
}

pub(crate) fn fix_workspace_with(dir: &Path, lib: &Path) -> Result<FixResult, String> {
    let root_opt = crate::lean::lake_root(&dir.join("_"));
    let initial_tc = root_opt
        .as_deref()
        .map(read_toolchain_file)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| read_toolchain_file(dir));
    let base = FixResult {
        app_version: FORMAT_VERSION,
        to_version: FORMAT_VERSION,
        toolchain: initial_tc,
        ..Default::default()
    };
    let Some(root) = root_opt else { return Ok(base) };
    let lakefile = root.join("lakefile.toml");
    let Ok(text) = std::fs::read_to_string(&lakefile) else { return Ok(base) };
    if root == lib {
        return Ok(base);
    }
    let Some(new) = repoint_lakefile(&text, lib) else { return Ok(base) };

    let recorded = read_format_version(&root);
    if let Some(ws_ver) = recorded {
        if ws_ver > FORMAT_VERSION {
            // アプリより新しい書式のワークスペースは上書きしない
            return Ok(FixResult {
                from_version: ws_ver,
                to_version: ws_ver,
                newer_app_needed: true,
                app_version: FORMAT_VERSION,
                toolchain: read_toolchain_file(&root),
                ..Default::default()
            });
        }
    }

    let from_version = recorded.unwrap_or(0);
    // すでに最新版なら起動時の無駄な list_docs 全文走査を省く
    let need_migrate = from_version < FORMAT_VERSION
        && crate::workspace::list_docs(root.to_string_lossy().into_owned())
            .map(|v| !v.is_empty())
            .unwrap_or(false);
    let tc_path = root.join("lean-toolchain");
    let next_tc = std::fs::read(lib.join("lean-toolchain")).ok();
    let toolchain_changed = next_tc.as_deref().is_some_and(|tc| std::fs::read(&tc_path).ok().as_deref() != Some(tc));

    // 版の移行や toolchain の更新が入るときは、書き換える前に今の状態をバックアップしておく
    if need_migrate || toolchain_changed {
        let mut targets = vec![lakefile.clone(), tc_path.clone(), root.join("lake-manifest.json")];
        if let Ok(docs) = crate::workspace::list_docs(root.to_string_lossy().into_owned()) {
            targets.extend(docs.into_iter().map(PathBuf::from));
        }
        crate::backup::snapshot_before_upgrade(&root, &targets);
    }
    if need_migrate {
        migrate_workspace(&root, from_version, FORMAT_VERSION)?;
    }

    write_if_changed(&lakefile, new.as_bytes())?;
    let manifest = root.join("lake-manifest.json");
    if let Some(m) = std::fs::read_to_string(&manifest).ok().and_then(|t| repoint_manifest(&t, lib)) {
        write_if_changed(&manifest, m.as_bytes())?;
    }
    if let Some(tc) = next_tc {
        write_if_changed(&tc_path, &tc)?;
    }
    write_format_version(&root, FORMAT_VERSION)?;

    Ok(FixResult {
        migrated: need_migrate,
        from_version,
        to_version: FORMAT_VERSION,
        toolchain_changed,
        newer_app_needed: false,
        app_version: FORMAT_VERSION,
        toolchain: read_toolchain_file(&root),
    })
}

/// Lean / elan の準備中の進み具合（`lean-setup-progress` イベントで画面へ送る）
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LeanSetupProgress {
    /// `elan_install` | `check` | `download` | `unpack` | `retry` | `mathlib`
    pub phase: &'static str,
    pub toolchain: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub attempt: u32,
    pub max_attempts: u32,
    pub detail: String,
}

fn read_toolchain_file(root: &Path) -> String {
    std::fs::read_to_string(root.join("lean-toolchain"))
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

/// elan の出力行から段階（`download` / `unpack`）を読む
pub(crate) fn parse_elan_progress(line: &str) -> Option<&'static str> {
    let lower = line.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if lower.contains("downloading ") || lower.contains("syncing channel") {
        return Some("download");
    }
    if lower.contains("installing ")
        || lower.contains("unpacking ")
        || lower.contains("extracting ")
        || lower.contains("decompressing ")
    {
        return Some("unpack");
    }
    None
}

/// 一時的な通信・ダウンロードの失敗か（自動再試行の対象）
pub(crate) fn is_retryable_download_error(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    const PATTERNS: &[&str] = &[
        "could not download",
        "error during download",
        "timeout was reached",
        "timed out",
        "recv failure",
        "can't assign requested address",
        "cannot assign requested address",
        "connection reset",
        "connection refused",
        "connection closed",
        "failed to connect",
        "could not resolve host",
        "broken pipe",
        "unexpected eof",
        "partial file",
        "transfer closed",
        "network is unreachable",
        "temporary failure",
        "curl: (",
        "invoke-webrequest",
        "unable to connect",
        "underlying connection was closed",
        "ssl",
        "tls",
    ];
    PATTERNS.iter().any(|p| lower.contains(p))
}

fn snapshot_dir_entries(dir: &Path) -> HashSet<OsString> {
    std::fs::read_dir(dir)
        .ok()
        .map(|rd| rd.flatten().map(|e| e.file_name()).collect())
        .unwrap_or_default()
}

fn new_files_total_bytes(dir: &Path, before: &HashSet<OsString>) -> u64 {
    let Ok(rd) = std::fs::read_dir(dir) else { return 0 };
    rd.flatten()
        .filter(|e| !before.contains(&e.file_name()))
        .filter_map(|e| e.metadata().ok())
        .filter(|m| m.is_file())
        .map(|m| m.len())
        .sum()
}

fn cleanup_new_files(dir: &Path, before: &HashSet<OsString>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        if !before.contains(&e.file_name()) {
            let p = e.path();
            if p.is_file() {
                let _ = std::fs::remove_file(p);
            }
        }
    }
}

/// 子プロセスの stdout / stderr をリアルタイムに読みながら実行し、段階・エラーを集める
fn run_streaming_command(
    cmd: &mut Command,
    mut on_line: impl FnMut(&str) + Send,
) -> Result<(bool, String), String> {
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    crate::env::no_window(cmd);
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let (tx, rx) = std::sync::mpsc::channel::<(bool, String)>();
    let mut readers = Vec::new();
    let streams: Vec<(bool, Box<dyn Read + Send>)> = vec![
        (false, Box::new(child.stdout.take().unwrap())),
        (true, Box::new(child.stderr.take().unwrap())),
    ];
    for (is_err, mut r) in streams {
        let tx = tx.clone();
        readers.push(std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            let mut line = Vec::new();
            while let Ok(n) = r.read(&mut buf) {
                if n == 0 {
                    break;
                }
                for &b in &buf[..n] {
                    if b == b'\n' || b == b'\r' {
                        if !line.is_empty() {
                            let _ = tx.send((is_err, crate::env::decode_output(&line)));
                            line.clear();
                        }
                    } else {
                        line.push(b);
                    }
                }
            }
            if !line.is_empty() {
                let _ = tx.send((is_err, crate::env::decode_output(&line)));
            }
        }));
    }
    drop(tx);
    let mut stderr_lines: Vec<String> = Vec::new();
    let mut stdout_lines: Vec<String> = Vec::new();
    for (is_err, line) in rx {
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            on_line(trimmed);
            let target = if is_err { &mut stderr_lines } else { &mut stdout_lines };
            target.push(trimmed.to_string());
            if target.len() > 24 {
                target.remove(0);
            }
        }
    }
    for r in readers {
        let _ = r.join();
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let detail = if !stderr_lines.is_empty() {
        stderr_lines.join("\n")
    } else {
        stdout_lines.join("\n")
    };
    Ok((status.success(), detail))
}

/// Lean を用意する：elan があるか確かめ、ワークスペースの版の Lean がなければ取ってこさせる（初回は数分）。
/// ダウンロード中はスリープを防ぎ、`~/.elan/tmp` のサイズから進捗を送り、一時的な通信切れは最大 3 回まで自動でやり直す。
/// elan がなければ `NO_ELAN` を返す
#[tauri::command]
pub async fn prepare_lean(app: AppHandle, dir: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let lake = lake_path();
        if !lake.is_absolute() && crate::env::which("lake", &crate::env::full_path()).is_none() {
            return Err("NO_ELAN".to_string());
        }
        let root = crate::lean::lake_root(&Path::new(&dir).join("_")).unwrap_or_else(|| PathBuf::from(&dir));
        let toolchain = read_toolchain_file(&root);
        let tmp_dir = crate::env::elan_home().map(|h| h.join("tmp"));
        const MAX_ATTEMPTS: u32 = 3;
        let _sleep_guard = crate::env::SleepGuard::prevent_idle_sleep();

        let emit = |p: LeanSetupProgress| {
            let _ = app.emit("lean-setup-progress", p);
        };

        let mut last_detail = String::new();
        for attempt in 1..=MAX_ATTEMPTS {
            let before_tmp = tmp_dir.as_deref().map(snapshot_dir_entries).unwrap_or_default();
            emit(LeanSetupProgress {
                phase: "check",
                toolchain: toolchain.clone(),
                downloaded_bytes: 0,
                total_bytes: 0,
                attempt,
                max_attempts: MAX_ATTEMPTS,
                detail: String::new(),
            });

            // ダウンロード中だけ `~/.elan/tmp` に増えた一時ファイルの大きさを見て進捗を送る
            let phase_state = Arc::new(Mutex::new("check"));
            let stop_pair = Arc::new((Mutex::new(false), Condvar::new()));
            let saw_download = Arc::new(AtomicBool::new(false));
            let monitor = tmp_dir.clone().map(|td| {
                let app_m = app.clone();
                let tc_m = toolchain.clone();
                let before_m = before_tmp.clone();
                let phase_m = Arc::clone(&phase_state);
                let stop_m = Arc::clone(&stop_pair);
                let saw_m = Arc::clone(&saw_download);
                std::thread::spawn(move || {
                    let mut peak_bytes: u64 = 0;
                    let mut last_sent: u64 = 0;
                    let mut sent_unpack = false;
                    let (lock, cv) = &*stop_m;
                    let mut guard = lock.lock().unwrap();
                    // すでに Lean が入っている通常の起動（数十 ms）では一度も読まずに終わる
                    let (g, _) = cv.wait_timeout(guard, Duration::from_millis(450)).unwrap();
                    guard = g;
                    while !*guard {
                        drop(guard);
                        let bytes = new_files_total_bytes(&td, &before_m);
                        if bytes > 0 {
                            saw_m.store(true, Ordering::Relaxed);
                            if bytes > peak_bytes {
                                peak_bytes = bytes;
                            }
                            let cur_phase = *phase_m.lock().unwrap();
                            if cur_phase != "unpack" && (bytes != last_sent || cur_phase == "check") {
                                *phase_m.lock().unwrap() = "download";
                                last_sent = bytes;
                                let _ = app_m.emit(
                                    "lean-setup-progress",
                                    LeanSetupProgress {
                                        phase: "download",
                                        toolchain: tc_m.clone(),
                                        downloaded_bytes: bytes,
                                        total_bytes: 0,
                                        attempt,
                                        max_attempts: MAX_ATTEMPTS,
                                        detail: String::new(),
                                    },
                                );
                            }
                        } else if !sent_unpack && peak_bytes >= 1_000_000 {
                            // 一時ファイルが消えた＝ダウンロード完了して展開へ移った
                            sent_unpack = true;
                            *phase_m.lock().unwrap() = "unpack";
                            let _ = app_m.emit(
                                "lean-setup-progress",
                                LeanSetupProgress {
                                    phase: "unpack",
                                    toolchain: tc_m.clone(),
                                    downloaded_bytes: peak_bytes,
                                    total_bytes: 0,
                                    attempt,
                                    max_attempts: MAX_ATTEMPTS,
                                    detail: String::new(),
                                },
                            );
                        }
                        guard = lock.lock().unwrap();
                        if *guard {
                            break;
                        }
                        let (g, _) = cv.wait_timeout(guard, Duration::from_millis(500)).unwrap();
                        guard = g;
                    }
                })
            });

            let mut cmd = crate::env::command_no_sleep(&lake);
            cmd.arg("--version").current_dir(&root);
            crate::env::apply_network_env(&mut cmd);

            let res = run_streaming_command(&mut cmd, |line| {
                if let Some(ph) = parse_elan_progress(line) {
                    let mut st = phase_state.lock().unwrap();
                    if *st != ph {
                        *st = ph;
                        drop(st);
                        emit(LeanSetupProgress {
                            phase: ph,
                            toolchain: toolchain.clone(),
                            downloaded_bytes: 0,
                            total_bytes: 0,
                            attempt,
                            max_attempts: MAX_ATTEMPTS,
                            detail: line.to_string(),
                        });
                    }
                }
            });

            {
                let (lock, cv) = &*stop_pair;
                *lock.lock().unwrap() = true;
                cv.notify_all();
            }
            if let Some(m) = monitor {
                let _ = m.join();
            }

            match res {
                Ok((true, _)) => {
                    // Lean の版が変わっていたら Mathlib も合わせる（ADR 0069）
                    if crate::mathlib::needs_toolchain_update(&root) {
                        emit(LeanSetupProgress {
                            phase: "mathlib",
                            toolchain: toolchain.clone(),
                            downloaded_bytes: 0,
                            total_bytes: 0,
                            attempt,
                            max_attempts: MAX_ATTEMPTS,
                            detail: String::new(),
                        });
                    }
                    return crate::mathlib::follow_toolchain(&root);
                }
                Ok((false, detail)) => {
                    last_detail = detail;
                    if attempt < MAX_ATTEMPTS && is_retryable_download_error(&last_detail) {
                        if let Some(td) = tmp_dir.as_deref() {
                            cleanup_new_files(td, &before_tmp);
                        }
                        emit(LeanSetupProgress {
                            phase: "retry",
                            toolchain: toolchain.clone(),
                            downloaded_bytes: 0,
                            total_bytes: 0,
                            attempt: attempt + 1,
                            max_attempts: MAX_ATTEMPTS,
                            detail: last_detail.clone(),
                        });
                        let wait_secs = if attempt == 1 { 2 } else { 5 };
                        std::thread::sleep(Duration::from_secs(wait_secs));
                        continue;
                    }
                    if saw_download.load(Ordering::Relaxed) {
                        if let Some(td) = tmp_dir.as_deref() {
                            cleanup_new_files(td, &before_tmp);
                        }
                    }
                    break;
                }
                Err(e) => return Err(e),
            }
        }

        Err(tr(
            &format!("Lean を用意できない：{last_detail}"),
            &format!("Cannot set up Lean: {last_detail}"),
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Windows で `elan-init.ps1` を動かす PowerShell コマンド。
/// `elan-init.ps1` は PowerShell パラメータ（`-NoPrompt`・`-DefaultToolchain`）を受け取り、
/// 失敗時に例外でなく `return 1` と Write-Host を返すため、戻り値と標準出力も拾う。
#[cfg(any(windows, test))]
const WINDOWS_ELAN_INSTALL_CMD: &str = concat!(
    "$ErrorActionPreference = 'Stop'; ",
    "$ProgressPreference = 'SilentlyContinue'; ",
    "$PSDefaultParameterValues['Invoke-WebRequest:UseBasicParsing'] = $true; ",
    "[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; ",
    "$p = Join-Path $env:TEMP ('elan-init-' + $PID + '.ps1'); ",
    "Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/leanprover/elan/master/elan-init.ps1' -OutFile $p; ",
    "try { $rc = & $p -NoPrompt $true -DefaultToolchain none; if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; if ($null -ne $rc -and ($rc | Select-Object -Last 1) -ne 0) { exit 1 } } ",
    "finally { Remove-Item -Force -ErrorAction SilentlyContinue $p }",
);

/// elan（Lean の版を管理する道具）を入れる。公式の elan-init スクリプトを取ってきて動かす（~/.elan に入る）。
/// 一時的な通信失敗は自動でやり直す
#[tauri::command]
pub async fn install_elan(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        const MAX_ATTEMPTS: u32 = 2;
        let _sleep_guard = crate::env::SleepGuard::prevent_idle_sleep();
        let mut last_detail = String::new();
        for attempt in 1..=MAX_ATTEMPTS {
            let _ = app.emit(
                "lean-setup-progress",
                LeanSetupProgress {
                    phase: if attempt == 1 { "elan_install" } else { "retry" },
                    toolchain: String::new(),
                    downloaded_bytes: 0,
                    total_bytes: 0,
                    attempt,
                    max_attempts: MAX_ATTEMPTS,
                    detail: String::new(),
                },
            );
            #[cfg(windows)]
            let mut cmd = {
                let mut c = Command::new("powershell.exe");
                c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", WINDOWS_ELAN_INSTALL_CMD]);
                c
            };
            #[cfg(not(windows))]
            let mut cmd = {
                let mut c = crate::env::command_no_sleep("/bin/sh");
                c.args([
                    "-c",
                    "curl -sSfL --retry 3 --retry-delay 2 --connect-timeout 20 https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh | sh -s -- -y --default-toolchain none",
                ]);
                c
            };
            crate::env::apply_network_env(&mut cmd);
            match run_streaming_command(&mut cmd, |_| {}) {
                Ok((true, _)) => return Ok(()),
                Ok((false, detail)) => {
                    last_detail = detail;
                    if attempt < MAX_ATTEMPTS && is_retryable_download_error(&last_detail) {
                        std::thread::sleep(Duration::from_secs(2));
                        continue;
                    }
                    break;
                }
                Err(e) => return Err(e),
            }
        }
        Err(tr(
            &format!("elan を入れられない：{last_detail}"),
            &format!("Cannot install elan: {last_detail}"),
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repoint_only_leanings_path() {
        let text = "name = \"w\"\n\n[[require]]\nname = \"leanings\"\npath = \"/old/lean\"\n\n[[lean_lib]]\nname = \"Notes\"\n";
        let new = repoint_lakefile(text, Path::new("/new place/lean")).unwrap();
        assert!(new.contains("path = \"/new place/lean\"") && !new.contains("/old/lean"));
        assert_eq!(repoint_lakefile(&new, Path::new("/new place/lean")).unwrap(), new);
        assert!(repoint_lakefile("name = \"leanings\"\n[[lean_lib]]\nname = \"Leanings\"\n", Path::new("/x")).is_none());
    }

    #[test]
    fn repoint_manifest_dir() {
        let text = r#"{"version": "1.1.0", "packagesDir": ".lake/packages", "packages": [{"type": "path", "scope": "", "name": "leanings", "manifestFile": "lake-manifest.json", "inherited": false, "dir": "/old/lean", "configFile": "lakefile.toml"}, {"url": "u", "type": "git", "name": "mathlib", "rev": "r"}], "name": "workspace", "lakeDir": ".lake"}"#;
        let new = repoint_manifest(text, Path::new("/new place/lean")).unwrap();
        assert!(new.contains("\"/new place/lean\"") && !new.contains("/old/lean") && new.contains("mathlib"));
        assert!(repoint_manifest(&new, Path::new("/new place/lean")).is_none());
    }

    #[test]
    fn install_library_copies_sources() {
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lean");
        let tmp = std::env::temp_dir().join(format!("leanings-lib-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        // 同梱するものだけを並べた src（tauri.conf.json の resources と同じ形）
        let res = tmp.join("res");
        std::fs::create_dir_all(res.join("Leanings")).unwrap();
        std::fs::copy(src.join("Leanings.lean"), res.join("Leanings.lean")).unwrap();
        std::fs::copy(src.join("lean-toolchain"), res.join("lean-toolchain")).unwrap();
        for e in std::fs::read_dir(src.join("Leanings")).unwrap().flatten() {
            std::fs::copy(e.path(), res.join("Leanings").join(e.file_name())).unwrap();
        }
        let dst = tmp.join("lib dir");
        install_library(&res, &dst).unwrap();
        assert!(dst.join("Leanings/Sentence.lean").is_file() && dst.join("lakefile.toml").is_file());
        let t = std::fs::metadata(dst.join("Leanings.lean")).unwrap().modified().unwrap();
        install_library(&res, &dst).unwrap();
        assert_eq!(std::fs::metadata(dst.join("Leanings.lean")).unwrap().modified().unwrap(), t, "同じ中身は書かない");
        if std::env::var("LEANINGS_KEEP_LIB").is_err() {
            std::fs::remove_dir_all(&tmp).unwrap();
        }
    }

    #[test]
    fn fix_workspace_backs_up_and_migrates_and_guards_newer_version() {
        let lib = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lean").canonicalize().unwrap();
        let ws = std::env::temp_dir().join(format!("leanings-migrate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&ws);
        std::fs::create_dir_all(ws.join("Notes")).unwrap();
        // format-version がない古いワークスペース＋古い toolchain
        std::fs::write(
            ws.join("lakefile.toml"),
            "name = \"workspace\"\n[[require]]\nname = \"leanings\"\npath = \"/old/lib\"\n",
        )
        .unwrap();
        std::fs::write(ws.join("lean-toolchain"), "leanprover/lean4:v4.0.0\n").unwrap();
        std::fs::write(ws.join("Notes/f_i.lean"), "import Leanings\nsentence s_a \"old\"\n").unwrap();

        let r1 = fix_workspace_with(&ws, &lib).unwrap();
        assert!(r1.migrated && r1.from_version == 0 && r1.to_version == FORMAT_VERSION);
        assert!(r1.toolchain_changed && !r1.newer_app_needed);
        assert_eq!(read_format_version(&ws), Some(FORMAT_VERSION));
        // 更新前のバックアップが取られていること
        let backups = crate::backup::list_backups(ws.to_string_lossy().into_owned());
        assert_eq!(backups.len(), 1);

        // 2回目は変更なし
        let r2 = fix_workspace_with(&ws, &lib).unwrap();
        assert!(!r2.migrated && !r2.toolchain_changed && !r2.newer_app_needed);
        assert!(r2.toolchain.starts_with("leanprover/lean4:"));

        // アプリより新しい書式版は上書きせず警告フラグを返す
        write_format_version(&ws, FORMAT_VERSION + 5).unwrap();
        std::fs::write(ws.join("lean-toolchain"), "leanprover/lean4:v99.0.0\n").unwrap();
        let r3 = fix_workspace_with(&ws, &lib).unwrap();
        assert!(r3.newer_app_needed && r3.from_version == FORMAT_VERSION + 5);
        assert_eq!(r3.toolchain, "leanprover/lean4:v99.0.0");
        assert_eq!(std::fs::read_to_string(ws.join("lean-toolchain")).unwrap(), "leanprover/lean4:v99.0.0\n");

        std::fs::remove_dir_all(&ws).unwrap();
    }

    #[test]
    fn parse_elan_progress_detects_download_and_unpack() {
        assert_eq!(
            parse_elan_progress("info: downloading https://releases.lean-lang.org/lean4/v4.36.0/lean-4.36.0-darwin_aarch64.tar.zst"),
            Some("download")
        );
        assert_eq!(parse_elan_progress("info: installing toolchain 'leanprover/lean4:v4.36.0'"), Some("unpack"));
        assert_eq!(parse_elan_progress("info: unpacking archive"), Some("unpack"));
        assert_eq!(parse_elan_progress("Lake version 5.0.0"), None);
    }

    #[test]
    fn retryable_download_error_matches_network_and_excludes_others() {
        let friend_err = "info: downloading https://releases.lean-lang.org/lean4/v4.36.0/lean-4.36.0-darwin_aarch64.tar.zst\n\
            error: could not download file from 'https://releases.lean-lang.org/lean4/v4.36.0/lean-4.36.0-darwin_aarch64.tar.zst' to '/Users/k_tsuji/.elan/tmp/klfhthlqb_dwmoi9_file'\n\
            info: caused by: error during download\n\
            info: caused by: [28] Timeout was reached (Recv failure: Can't assign requested address)";
        assert!(is_retryable_download_error(friend_err));
        assert!(is_retryable_download_error("curl: (6) Could not resolve host: raw.githubusercontent.com"));
        assert!(!is_retryable_download_error("error: unknown toolchain 'foo'"));
        assert!(!is_retryable_download_error("No space left on device"));
    }

    #[test]
    fn tmp_file_tracking_measures_and_cleans_only_new_files() {
        let dir = std::env::temp_dir().join(format!("leanings-tmp-track-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("existing"), vec![0u8; 100]).unwrap();
        let before = snapshot_dir_entries(&dir);
        assert_eq!(new_files_total_bytes(&dir, &before), 0);

        std::fs::write(dir.join("dl_file"), vec![0u8; 2048]).unwrap();
        assert_eq!(new_files_total_bytes(&dir, &before), 2048);

        cleanup_new_files(&dir, &before);
        assert!(dir.join("existing").is_file(), "既存ファイルは消さない");
        assert!(!dir.join("dl_file").exists(), "新規の一時ファイルだけ消す");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn windows_elan_cmd_uses_ps1_parameters() {
        assert!(WINDOWS_ELAN_INSTALL_CMD.contains("-NoPrompt $true -DefaultToolchain none"));
        assert!(!WINDOWS_ELAN_INSTALL_CMD.contains("--default-toolchain"));
    }

    #[cfg(windows)]
    #[test]
    fn windows_powershell_binds_elan_init_params_and_propagates_return_code() {
        let dir = std::env::temp_dir().join(format!("leanings-ps1-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("fake-elan-init.ps1");
        std::fs::write(
            &script,
            "param([bool] $Verbose = 0, [bool] $NoPrompt = 0, [bool] $NoModifyPath = 0, [string] $DefaultToolchain = '')\nif (-not $NoPrompt -or $DefaultToolchain -ne 'none') { Write-Host 'bad args'; return 1 }\nreturn 0\n",
        )
        .unwrap();
        let invoke = format!(
            "$rc = & '{}' -NoPrompt $true -DefaultToolchain none; if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {{ exit $LASTEXITCODE }}; if ($null -ne $rc -and ($rc | Select-Object -Last 1) -ne 0) {{ exit 1 }}",
            script.display()
        );
        let out = Command::new("powershell.exe")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &invoke])
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "stderr={} stdout={}",
            crate::env::decode_output(&out.stderr),
            String::from_utf8_lossy(&out.stdout)
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
