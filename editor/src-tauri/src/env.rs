//! 外のプログラム（lake・AI の CLI）を探す。GUI から起動すると PATH が短いので、よくある場所も見る。

use std::path::{Path, PathBuf};
use std::process::Command;

/// Windows の `canonicalize()` が付ける `\\?\` 接頭辞を外す（Lake や file:// URI で問題を避ける）
pub(crate) fn strip_unc(p: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(s) = p.to_str() {
            if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
                return PathBuf::from(format!(r"\\{rest}"));
            }
            if let Some(rest) = s.strip_prefix(r"\\?\") {
                return PathBuf::from(rest);
            }
        }
    }
    p
}

/// Windows で裏のコマンド実行時に黒いコンソール窓が出ないようにする
pub(crate) fn no_window(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// 子プロセスの出力を文字列にする。UTF-8 でないとき（Windows の PowerShell 等の OEM 出力）は OEM コードページで読む
pub(crate) fn decode_output(bytes: &[u8]) -> String {
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    #[cfg(windows)]
    {
        if let Some(s) = decode_windows_oem(bytes) {
            return s;
        }
    }
    String::from_utf8_lossy(bytes).into_owned()
}

#[cfg(windows)]
fn decode_windows_oem(bytes: &[u8]) -> Option<String> {
    const CP_OEMCP: u32 = 1;
    #[link(name = "kernel32")]
    extern "system" {
        fn MultiByteToWideChar(
            code_page: u32,
            dw_flags: u32,
            lp_multi_byte_str: *const u8,
            cb_multi_byte: i32,
            lp_wide_char_str: *mut u16,
            cch_wide_char: i32,
        ) -> i32;
    }
    if bytes.is_empty() {
        return Some(String::new());
    }
    let len = i32::try_from(bytes.len()).ok()?;
    let needed = unsafe { MultiByteToWideChar(CP_OEMCP, 0, bytes.as_ptr(), len, std::ptr::null_mut(), 0) };
    if needed <= 0 {
        return None;
    }
    let mut wide = vec![0u16; needed as usize];
    let written = unsafe { MultiByteToWideChar(CP_OEMCP, 0, bytes.as_ptr(), len, wide.as_mut_ptr(), needed) };
    if written <= 0 {
        return None;
    }
    String::from_utf16(&wide[..written as usize]).ok()
}

/// `lake` の実行ファイル。GUI から起動すると PATH に elan が入っていないことがあるので、まず ~/.elan/bin を見る。
pub(crate) fn lake_path() -> PathBuf {
    let bin = if cfg!(windows) { "lake.exe" } else { "lake" };
    let h = home();
    if !h.is_empty() {
        let p = Path::new(&h).join(".elan").join("bin").join(bin);
        if p.is_file() {
            return p;
        }
    }
    PathBuf::from(bin)
}

fn home() -> String {
    #[cfg(windows)]
    {
        if let Ok(v) = std::env::var("USERPROFILE") {
            if !v.is_empty() {
                return v;
            }
        }
        if let (Ok(d), Ok(p)) = (std::env::var("HOMEDRIVE"), std::env::var("HOMEPATH")) {
            if !d.is_empty() || !p.is_empty() {
                return format!("{d}{p}");
            }
        }
        std::env::var("HOME").unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        std::env::var("HOME").unwrap_or_default()
    }
}

/// GUI から起動すると PATH が短いので、ログインシェルの PATH とよくある場所を足す（プロセス内でキャッシュ）
pub(crate) fn full_path() -> String {
    use std::sync::OnceLock;
    static CACHED: OnceLock<String> = OnceLock::new();
    CACHED
        .get_or_init(|| {
            #[cfg(windows)]
            {
                let mut dirs: Vec<PathBuf> = Vec::new();
                let h = home();
                if !h.is_empty() {
                    let hp = Path::new(&h);
                    dirs.push(hp.join(".elan").join("bin"));
                    dirs.push(hp.join(".local").join("bin"));
                    dirs.push(hp.join(".claude").join("local"));
                }
                if let Ok(appdata) = std::env::var("APPDATA") {
                    if !appdata.is_empty() {
                        dirs.push(Path::new(&appdata).join("npm"));
                    }
                }
                if let Ok(local) = std::env::var("LOCALAPPDATA") {
                    if !local.is_empty() {
                        dirs.push(Path::new(&local).join("Programs").join("Git").join("cmd"));
                    }
                }
                if let Ok(pf) = std::env::var("ProgramFiles") {
                    if !pf.is_empty() {
                        dirs.push(Path::new(&pf).join("Git").join("cmd"));
                    }
                }
                if let Some(base) = std::env::var_os("PATH") {
                    dirs.extend(std::env::split_paths(&base));
                }
                std::env::join_paths(dirs)
                    .map(|s| s.to_string_lossy().into_owned())
                    .unwrap_or_else(|_| std::env::var("PATH").unwrap_or_default())
            }
            #[cfg(not(windows))]
            {
                use std::process::Stdio;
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
        })
        .clone()
}

pub(crate) fn which(bin: &str, path: &str) -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let has_ext = Path::new(bin).extension().is_some();
        let exts: Vec<String> = if has_ext {
            vec![String::new()]
        } else {
            let mut list = vec![".exe".into(), ".cmd".into(), ".bat".into(), ".com".into()];
            if let Ok(pathext) = std::env::var("PATHEXT") {
                for e in pathext.split(';').map(|s| s.trim().to_ascii_lowercase()) {
                    if !e.is_empty() && !list.contains(&e) {
                        list.push(e);
                    }
                }
            }
            list.push(String::new());
            list
        };
        for dir in std::env::split_paths(path) {
            if dir.as_os_str().is_empty() {
                continue;
            }
            for ext in &exts {
                let cand = dir.join(format!("{bin}{ext}"));
                if cand.is_file() {
                    return Some(cand);
                }
            }
        }
        None
    }
    #[cfg(not(windows))]
    {
        std::env::split_paths(path)
            .filter(|d| !d.as_os_str().is_empty())
            .map(|d| d.join(bin))
            .find(|p| p.is_file())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn which_finds_file_in_path() {
        let dir = std::env::temp_dir().join(format!("leanings-env-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = if cfg!(windows) { dir.join("fakebin.exe") } else { dir.join("fakebin") };
        std::fs::write(&file, b"").unwrap();
        let joined = std::env::join_paths([&dir]).unwrap().to_string_lossy().into_owned();
        assert_eq!(which("fakebin", &joined), Some(file));
        assert_eq!(which("nonexistent-leanings-bin", &joined), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn decode_output_preserves_utf8_and_handles_non_utf8() {
        assert_eq!(decode_output(b""), "");
        assert_eq!(decode_output("エラー：失敗".as_bytes()), "エラー：失敗");
        // 非 UTF-8 バイト列でもパニックせず文字列を返す（Windows では OEM コードページとして読む）
        let decoded = decode_output(&[0x83, 0x70, 0x83, 0x89]);
        assert!(!decoded.is_empty());
    }
}
