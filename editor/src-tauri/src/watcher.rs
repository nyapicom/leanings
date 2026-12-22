//! ワークスペースの外部ファイル変更監視（ADR 0125）。
//!
//! 外部エディタ（VS Code 等）で `.lean` ファイルが追加・変更・削除されたときに検知して画面へ通知する。
//! 追加のクレートに依存せず、標準ライブラリの metadata スナップショット比較で軽量に監視する。

use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

/// ファイルの更新判定キー（バイト長と更新時刻のナノ秒）
type FileStamp = (u64, u128);

fn file_stamp(p: &Path) -> Option<FileStamp> {
    let meta = std::fs::metadata(p).ok()?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    Some((meta.len(), mtime))
}

/// 画面へ送る変更イベント
#[derive(Clone, Serialize)]
pub struct WorkspaceChanged {
    pub dir: String,
    pub paths: Vec<String>,
}

/// 監視スレッドの世代管理とスナップショット共有（自己保存の誤検知を抑止し、focus 復帰時の軽量差分判定にも使う）
#[derive(Default)]
pub struct WatcherState {
    gen: Arc<AtomicU64>,
    watched_dir: Arc<Mutex<Option<String>>>,
    snapshot: Arc<Mutex<BTreeMap<String, FileStamp>>>,
    own_writes: Arc<Mutex<BTreeMap<String, FileStamp>>>,
}

impl WatcherState {
    pub fn shutdown(&self) {
        self.gen.fetch_add(1, Ordering::SeqCst);
    }

    /// エディタ自身が書き込んだファイルのスタンプを記録し、直後の監視ループでの誤発火を防ぐ
    pub fn record_own_write(&self, p: &Path) {
        let Some(stamp) = file_stamp(p) else { return };
        let key = p.to_string_lossy().into_owned();
        if let Ok(mut own) = self.own_writes.lock() {
            own.insert(key.clone(), stamp);
        }
        if let Ok(mut snap) = self.snapshot.lock() {
            snap.insert(key, stamp);
        }
    }
}

/// ワークスペース配下の `.lean` ファイルのメタデータ一覧を取る（中身は読まない）
pub(crate) fn snapshot_lean_files(dir: &Path) -> BTreeMap<String, FileStamp> {
    fn walk(dir: &Path, out: &mut BTreeMap<String, FileStamp>, depth: usize) {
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
                if let Ok(meta) = e.metadata() {
                    let mtime = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_nanos())
                        .unwrap_or(0);
                    out.insert(p.to_string_lossy().into_owned(), (meta.len(), mtime));
                }
            }
        }
    }
    let mut out = BTreeMap::new();
    if dir.is_dir() {
        walk(dir, &mut out, 0);
    }
    out
}

/// 前回のスナップショットと今回のスナップショットの差分パス一覧（追加・更新・削除）
pub(crate) fn diff_snapshots(
    prev: &BTreeMap<String, FileStamp>,
    curr: &BTreeMap<String, FileStamp>,
) -> Vec<String> {
    let mut changed = Vec::new();
    for (p, stamp) in curr {
        if prev.get(p) != Some(stamp) {
            changed.push(p.clone());
        }
    }
    for p in prev.keys() {
        if !curr.contains_key(p) {
            changed.push(p.clone());
        }
    }
    changed.sort();
    changed
}

/// ワークスペースの監視を開始・切り替える（dir が None または空なら停止）
#[tauri::command]
pub fn watch_workspace(app: AppHandle, state: State<WatcherState>, dir: Option<String>) {
    let next_gen = state.gen.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(dir) = dir.filter(|d| !d.is_empty()) else {
        if let Ok(mut d) = state.watched_dir.lock() {
            *d = None;
        }
        return;
    };
    let root = std::path::PathBuf::from(&dir);
    let initial = snapshot_lean_files(&root);
    if let Ok(mut d) = state.watched_dir.lock() {
        *d = Some(dir.clone());
    }
    if let Ok(mut snap) = state.snapshot.lock() {
        *snap = initial;
    }
    if let Ok(mut own) = state.own_writes.lock() {
        own.clear();
    }
    let gen = Arc::clone(&state.gen);
    let snapshot = Arc::clone(&state.snapshot);
    let own_writes = Arc::clone(&state.own_writes);
    std::thread::spawn(move || {
        // 1.5 秒ごとに確認（250ms 刻みで世代を確認し、切替・終了時にすぐ止める）
        while gen.load(Ordering::SeqCst) == next_gen {
            for _ in 0..6 {
                std::thread::sleep(Duration::from_millis(250));
                if gen.load(Ordering::SeqCst) != next_gen {
                    return;
                }
            }
            let curr = snapshot_lean_files(&root);
            let paths = diff_and_update(&snapshot, &own_writes, curr);
            if !paths.is_empty() {
                let _ = app.emit(
                    "workspace-files-changed",
                    WorkspaceChanged {
                        dir: dir.clone(),
                        paths,
                    },
                );
            }
        }
    });
}

/// スナップショット差分を計算しつつ、自己保存と一致したパスを除外してスナップショットを更新する
fn diff_and_update(
    snapshot: &Mutex<BTreeMap<String, FileStamp>>,
    own_writes: &Mutex<BTreeMap<String, FileStamp>>,
    curr: BTreeMap<String, FileStamp>,
) -> Vec<String> {
    let mut snap = match snapshot.lock() {
        Ok(g) => g,
        Err(_) => return Vec::new(),
    };
    let raw = diff_snapshots(&snap, &curr);
    if raw.is_empty() {
        return raw;
    }
    let mut own = own_writes.lock().ok();
    let mut external = Vec::new();
    for p in raw {
        let is_own = own
            .as_deref()
            .and_then(|m| m.get(&p))
            .is_some_and(|st| curr.get(&p) == Some(st));
        if is_own {
            if let Some(m) = own.as_deref_mut() {
                m.remove(&p);
            }
        } else {
            external.push(p);
        }
    }
    *snap = curr;
    external
}

/// ウィンドウ復帰時などにメタデータだけで外部変更を即座に確認する（中身は読まない）
#[tauri::command]
pub fn check_workspace_changes(state: State<WatcherState>, dir: String) -> Vec<String> {
    let same_dir = state
        .watched_dir
        .lock()
        .ok()
        .and_then(|d| d.clone())
        .is_some_and(|w| w == dir);
    if !same_dir {
        return Vec::new();
    }
    let curr = snapshot_lean_files(Path::new(&dir));
    diff_and_update(&state.snapshot, &state.own_writes, curr)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let d = std::env::temp_dir().join(format!("leanings-watch-{label}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn detects_add_modify_delete_and_ignores_hidden() {
        let d = temp_dir("diff");
        let notes = d.join("Notes");
        let hidden = d.join(".lake");
        fs::create_dir_all(&notes).unwrap();
        fs::create_dir_all(&hidden).unwrap();

        let a = notes.join("f_i.lean");
        let b = notes.join("f_j.lean");
        let ignored = hidden.join("x.lean");
        fs::write(&a, "import Leanings\n").unwrap();
        fs::write(&ignored, "import Leanings\n").unwrap();

        let s0 = snapshot_lean_files(&d);
        assert_eq!(s0.len(), 1);
        assert!(s0.contains_key(&a.to_string_lossy().into_owned()));

        // 追加と更新
        fs::write(&b, "import Leanings\nsentence s_1 \"hi\"\n").unwrap();
        fs::write(&a, "import Leanings\n-- edited\n").unwrap();
        let s1 = snapshot_lean_files(&d);
        let d1 = diff_snapshots(&s0, &s1);
        assert_eq!(d1.len(), 2);
        assert!(d1.contains(&a.to_string_lossy().into_owned()));
        assert!(d1.contains(&b.to_string_lossy().into_owned()));

        // 削除
        fs::remove_file(&b).unwrap();
        let s2 = snapshot_lean_files(&d);
        let d2 = diff_snapshots(&s1, &s2);
        assert_eq!(d2, vec![b.to_string_lossy().into_owned()]);

        // 自己書き込みは外部変更として通知しない
        let state = WatcherState::default();
        *state.snapshot.lock().unwrap() = snapshot_lean_files(&d);
        fs::write(&a, "import Leanings\n-- self write\n").unwrap();
        state.record_own_write(&a);
        let after_self = diff_and_update(&state.snapshot, &state.own_writes, snapshot_lean_files(&d));
        assert!(after_self.is_empty());

        let _ = fs::remove_dir_all(&d);
    }
}
