//! ワークスペースのバックアップ（ADR 0097）。方式はワークスペースごとに `.leanings/backup.json` に書く。
//! - `files`：文書のファイルを書き換える前の版を `.leanings/history/<秒>/<相対パス>` に残す（1時間ごとに新しい版、7日分）
//! - `git-auto`：書くのが止まって数分たったとき・ワークスペースを替えるとき・窓を閉じるときに、ワークスペースの中をコミットする
//! - `git-manual`：何もしない（書き手が自分で git を使う）

use crate::i18n::tr;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const CONF: &str = ".leanings/backup.json";
const HISTORY: &str = ".leanings/history";
/// 新しい版を作る間隔（秒）
const EVERY: u64 = 3600;
/// 版を残す期間（秒）
const KEEP: u64 = 7 * 24 * 3600;

/// 開いているワークスペース（窓を閉じるときにコミットするため）
static CURRENT: Mutex<Option<String>> = Mutex::new(None);

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// dir か、その上のフォルダが git のリポジトリか
fn in_repo(dir: &Path) -> bool {
    dir.ancestors().any(|d| d.join(".git").exists())
}

/// ワークスペースのバックアップの方式。書いていなければ、git のリポジトリの中なら `git-manual`、外なら `files`
pub(crate) fn mode_of(dir: &Path) -> String {
    std::fs::read_to_string(dir.join(CONF))
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("mode").and_then(|m| m.as_str()).map(str::to_string))
        .filter(|m| ["files", "git-auto", "git-manual"].contains(&m.as_str()))
        .unwrap_or_else(|| if in_repo(dir) { "git-manual".into() } else { "files".into() })
}

/// ワークスペースを開いた（前のワークスペースが自動コミットなら、コミットしてから替える）。方式を返す
#[tauri::command]
pub fn backup_open(dir: String) -> String {
    let prev = CURRENT.lock().unwrap().replace(dir.clone());
    if let Some(p) = prev.filter(|p| *p != dir) {
        let _ = commit_if_auto(Path::new(&p));
    }
    mode_of(Path::new(&dir))
}

/// git を使えるか。mac の /usr/bin/git は、開発ツールが入っていなければ入れる窓を出すだけなので、xcode-select で確かめる
#[tauri::command]
pub fn git_ready() -> bool {
    match crate::env::which("git", &crate::env::full_path()) {
        #[cfg(target_os = "macos")]
        Some(p) if p == Path::new("/usr/bin/git") => Command::new("xcode-select")
            .arg("-p")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|s| s.success()),
        Some(_) => true,
        None => false,
    }
}

fn git(dir: &Path) -> Command {
    let bin = crate::env::which("git", &crate::env::full_path()).unwrap_or_else(|| PathBuf::from("git"));
    let mut c = Command::new(bin);
    c.current_dir(dir).stdin(Stdio::null());
    crate::env::no_window(&mut c);
    c
}

fn run(mut c: Command) -> Result<String, String> {
    let o = c.output().map_err(|e| e.to_string())?;
    if o.status.success() {
        Ok(String::from_utf8_lossy(&o.stdout).into_owned())
    } else {
        Err(String::from_utf8_lossy(&o.stderr).trim().to_string())
    }
}

/// 方式を変える。`git-auto` で、リポジトリの外なら `git init` し、`.gitignore` に作り直せるもの（`.lake/`）と版の置き場を足す
#[tauri::command]
pub fn set_backup_mode(dir: String, mode: String) -> Result<(), String> {
    let d = Path::new(&dir);
    if !["files", "git-auto", "git-manual"].contains(&mode.as_str()) {
        return Err(format!("unknown mode: {mode}"));
    }
    if mode == "git-auto" {
        if !git_ready() {
            return Err(tr("git が見つからない", "git was not found"));
        }
        if !in_repo(d) {
            run({
                let mut c = git(d);
                c.args(["init", "-q"]);
                c
            })?;
            let gi = d.join(".gitignore");
            let mut text = std::fs::read_to_string(&gi).unwrap_or_default();
            for line in [".lake/", ".leanings/history/"] {
                if !text.lines().any(|l| l.trim() == line) {
                    if !text.is_empty() && !text.ends_with('\n') {
                        text.push('\n');
                    }
                    text.push_str(line);
                    text.push('\n');
                }
            }
            std::fs::write(&gi, text).map_err(|e| e.to_string())?;
        }
    }
    std::fs::create_dir_all(d.join(".leanings")).map_err(|e| e.to_string())?;
    std::fs::write(d.join(CONF), format!("{{ \"mode\": \"{mode}\" }}\n")).map_err(|e| e.to_string())
}

// ---- ファイルの版 ----

fn stamps(dir: &Path) -> Vec<u64> {
    let mut out: Vec<u64> = std::fs::read_dir(dir.join(HISTORY))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_string_lossy().parse().ok())
        .collect();
    out.sort();
    out
}

fn rel(dir: &Path, path: &Path) -> Option<PathBuf> {
    path.strip_prefix(dir).ok().map(Path::to_path_buf)
}

/// path（ワークスペースのファイル）を書き換える前に呼ぶ。`files` の方式なら、今の版に今の中身を残す
/// （その版でまだ残していなければ。なかったファイルは空で残す）
pub(crate) fn before_write(dir: &Path, path: &Path) {
    if mode_of(dir) != "files" {
        return;
    }
    let Some(r) = rel(dir, path) else { return };
    let t = now();
    let all = stamps(dir);
    let stamp = match all.last() {
        Some(&s) if t < s + EVERY => s,
        _ => t,
    };
    let dst = dir.join(HISTORY).join(stamp.to_string()).join(&r);
    if !dst.exists() {
        if let Some(p) = dst.parent() {
            let _ = std::fs::create_dir_all(p);
        }
        let _ = std::fs::write(&dst, std::fs::read(path).unwrap_or_default());
    }
    // 古い版を消す
    for s in all.into_iter().filter(|&s| s + KEEP < t) {
        let _ = std::fs::remove_dir_all(dir.join(HISTORY).join(s.to_string()));
    }
}

fn files_in(root: &Path) -> Vec<PathBuf> {
    fn walk(d: &Path, out: &mut Vec<PathBuf>) {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() {
                walk(&p, out)
            } else {
                out.push(p)
            }
        }
    }
    let mut out = Vec::new();
    walk(root, &mut out);
    out
}

/// 戻せる時点（版を作った時刻、秒）と、その時点から書き換えたファイルの数。新しい順
#[tauri::command]
pub fn list_backups(dir: String) -> Vec<(u64, usize)> {
    let d = Path::new(&dir);
    let all = stamps(d);
    let mut out: Vec<(u64, usize)> = all
        .iter()
        .map(|&s| {
            let mut seen = std::collections::HashSet::new();
            for &t in all.iter().filter(|&&t| t >= s) {
                let root = d.join(HISTORY).join(t.to_string());
                for f in files_in(&root) {
                    seen.insert(f.strip_prefix(&root).map(Path::to_path_buf).unwrap_or(f));
                }
            }
            (s, seen.len())
        })
        .collect();
    out.reverse();
    out
}

/// 時点 stamp の中身に戻す。ファイルごとに、その時点より後で最初に残した版を書く（その時点の中身）。
/// 戻す前の中身は新しい版に残すので、それを選べば戻したことを取り消せる。書き戻したファイルの数を返す
#[tauri::command]
pub fn restore_backup(dir: String, stamp: u64) -> Result<usize, String> {
    let d = Path::new(&dir);
    let all = stamps(d);
    let mut chosen: std::collections::BTreeMap<PathBuf, PathBuf> = Default::default();
    for &t in all.iter().filter(|&&t| t >= stamp) {
        let root = d.join(HISTORY).join(t.to_string());
        for f in files_in(&root) {
            let r = f.strip_prefix(&root).map(Path::to_path_buf).unwrap_or_else(|_| f.clone());
            chosen.entry(r).or_insert(f);
        }
    }
    // 今の中身を新しい版に残す
    let keep = now().max(all.last().map_or(0, |s| s + 1));
    for r in chosen.keys() {
        let dst = d.join(HISTORY).join(keep.to_string()).join(r);
        if let Some(p) = dst.parent() {
            std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
        }
        std::fs::write(&dst, std::fs::read(d.join(r)).unwrap_or_default()).map_err(|e| e.to_string())?;
    }
    for (r, src) in &chosen {
        let p = d.join(r);
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::copy(src, &p).map_err(|e| e.to_string())?;
    }
    Ok(chosen.len())
}

// ---- git の自動コミット ----

/// ワークスペースの中の変更をコミットする（ワークスペースの外の変更・書き手がステージしたものは含めない）。コミットしたら true
#[tauri::command]
pub fn git_autocommit(dir: String) -> Result<bool, String> {
    let d = Path::new(&dir);
    run({
        let mut c = git(d);
        c.args(["add", "-A", "--", "."]);
        c
    })?;
    let status = run({
        let mut c = git(d);
        c.args(["status", "--porcelain", "--", "."]);
        c
    })?;
    if status.trim().is_empty() {
        return Ok(false);
    }
    // 名前とメールを設定していない git でもコミットできるように
    let named = run({
        let mut c = git(d);
        c.args(["config", "user.email"]);
        c
    })
    .is_ok_and(|s| !s.trim().is_empty());
    let mut c = git(d);
    // 自動保存のコミットで GPG / SSH 署名が走って止まらないように無効化する
    c.args(["-c", "commit.gpgsign=false"]);
    if !named {
        c.args(["-c", "user.name=Leanings", "-c", "user.email=leanings@localhost"]);
    }
    c.args(["commit", "-q", "-m", &tr("Leanings：自動保存", "Leanings: autosave"), "--", "."]);
    run(c)?;
    Ok(true)
}

fn commit_if_auto(dir: &Path) -> Result<bool, String> {
    if mode_of(dir) == "git-auto" {
        git_autocommit(dir.to_string_lossy().into_owned())
    } else {
        Ok(false)
    }
}

/// 版更新・移行の前に、書き換えるファイル群（および git-auto なら現状の作業ツリー）を必ず退避する
pub(crate) fn snapshot_before_upgrade(dir: &Path, paths: &[PathBuf]) {
    match mode_of(dir).as_str() {
        "git-auto" => {
            let _ = git_autocommit(dir.to_string_lossy().into_owned());
        }
        "files" => {
            let all = stamps(dir);
            let stamp = now().max(all.last().map_or(0, |s| s + 1));
            for path in paths {
                if !path.is_file() {
                    continue;
                }
                let Some(r) = rel(dir, path) else { continue };
                let dst = dir.join(HISTORY).join(stamp.to_string()).join(&r);
                if let Some(p) = dst.parent() {
                    let _ = std::fs::create_dir_all(p);
                }
                let _ = std::fs::write(&dst, std::fs::read(path).unwrap_or_default());
            }
        }
        _ => {}
    }
}

/// 窓を閉じるとき（lib.rs から呼ぶ）
pub(crate) fn on_close() {
    if let Some(d) = CURRENT.lock().unwrap().clone() {
        let _ = commit_if_auto(Path::new(&d));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("leanings-backup-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("Notes")).unwrap();
        d
    }

    #[test]
    fn files_mode_keeps_and_restores() {
        let d = tmp("files");
        let f = d.join("Notes/f_i.lean");
        std::fs::write(&f, "v1").unwrap();
        assert_eq!(mode_of(&d), "files");
        before_write(&d, &f);
        std::fs::write(&f, "v2").unwrap();
        before_write(&d, &f);
        std::fs::write(&f, "v3").unwrap();
        // 新しいファイル（前はなかった）
        let g = d.join("Notes/f_j.lean");
        before_write(&d, &g);
        std::fs::write(&g, "new").unwrap();
        let list = list_backups(d.to_string_lossy().into_owned());
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].1, 2);
        assert_eq!(restore_backup(d.to_string_lossy().into_owned(), list[0].0).unwrap(), 2);
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "v1");
        assert_eq!(std::fs::read_to_string(&g).unwrap(), "");
        // 戻す前の中身も版に残る（それを選べば取り消せる）
        let list = list_backups(d.to_string_lossy().into_owned());
        assert_eq!(list.len(), 2);
        restore_backup(d.to_string_lossy().into_owned(), list[0].0).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "v3");
        assert_eq!(std::fs::read_to_string(&g).unwrap(), "new");
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn git_auto_commits_inside_workspace() {
        if !git_ready() {
            return;
        }
        let d = tmp("git");
        let dir = d.to_string_lossy().into_owned();
        set_backup_mode(dir.clone(), "git-auto".into()).unwrap();
        assert_eq!(mode_of(&d), "git-auto");
        assert!(std::fs::read_to_string(d.join(".gitignore")).unwrap().contains(".lake/"));
        std::fs::write(d.join("Notes/f_i.lean"), "x").unwrap();
        assert!(git_autocommit(dir.clone()).unwrap());
        assert!(!git_autocommit(dir.clone()).unwrap());
        // リポジトリの中のワークスペースは、書いていなければ手動
        let sub = d.join("Notes");
        assert_eq!(mode_of(&sub), "git-manual");
        std::fs::remove_dir_all(&d).unwrap();
    }
}
