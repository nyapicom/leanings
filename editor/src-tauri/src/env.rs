//! 外のプログラム（lake・AI の CLI）を探す。GUI から起動すると PATH が短いので、よくある場所も見る。

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// `lake` の実行ファイル。GUI から起動すると PATH に elan が入っていないことがあるので、まず ~/.elan/bin を見る。
pub(crate) fn lake_path() -> PathBuf {
    let p = Path::new(&home()).join(".elan/bin/lake");
    if p.exists() {
        p
    } else {
        PathBuf::from("lake")
    }
}

fn home() -> String {
    std::env::var("HOME").unwrap_or_default()
}

/// GUI から起動すると PATH が短いので、ログインシェルの PATH とよくある場所を足す
pub(crate) fn full_path() -> String {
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

pub(crate) fn which(bin: &str, path: &str) -> Option<PathBuf> {
    path.split(':')
        .filter(|d| !d.is_empty())
        .map(|d| Path::new(d).join(bin))
        .find(|p| p.is_file())
}
