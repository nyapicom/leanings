//! ワークスペースの外部ファイル変更監視（ADR 0125）。
//!
//! 外部エディタ（VS Code 等）で `.lean` ファイルが追加・変更・削除されたときに検知して画面へ通知する。
//! 追加のクレートに依存せず、標準ライブラリの metadata スナップショット比較で軽量に監視する。

use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

/// ファイルの更新判定キー（バイト長と更新時刻のナノ秒）
type FileStamp = (u64, u128);

/// 画面へ送る変更イベント
#[derive(Clone, Serialize)]
pub struct WorkspaceChanged {
    pub dir: String,
    pub paths: Vec<String>,
}

/// 監視スレッドの世代管理（世代が変わると古い監視スレッドは自動で止まる）
#[derive(Default)]
pub struct WatcherState {
    gen: Arc<AtomicU64>,
}

impl WatcherState {
    pub fn shutdown(&self) {
        self.gen.fetch_add(1, Ordering::SeqCst);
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
        return;
    };
    let gen = Arc::clone(&state.gen);
    std::thread::spawn(move || {
        let root = std::path::PathBuf::from(&dir);
        let mut prev = snapshot_lean_files(&root);
        // 1.5 秒ごとに確認（250ms 刻みで世代を確認し、切替・終了時にすぐ止める）
        while gen.load(Ordering::SeqCst) == next_gen {
            for _ in 0..6 {
                std::thread::sleep(Duration::from_millis(250));
                if gen.load(Ordering::SeqCst) != next_gen {
                    return;
                }
            }
            let curr = snapshot_lean_files(&root);
            let paths = diff_snapshots(&prev, &curr);
            if !paths.is_empty() {
                prev = curr;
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

        let _ = fs::remove_dir_all(&d);
    }
}
