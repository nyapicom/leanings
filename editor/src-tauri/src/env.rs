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

/// `elan` のホームディレクトリ（`ELAN_HOME` があればそれ、なければ `~/.elan`）
pub(crate) fn elan_home() -> Option<PathBuf> {
    if let Ok(v) = std::env::var("ELAN_HOME") {
        if !v.trim().is_empty() {
            return Some(PathBuf::from(v));
        }
    }
    #[cfg(not(windows))]
    if let Some((_, v)) = login_extra_env().iter().find(|(k, _)| k == "ELAN_HOME") {
        if !v.trim().is_empty() {
            return Some(PathBuf::from(v));
        }
    }
    let h = home();
    (!h.is_empty()).then(|| Path::new(&h).join(".elan"))
}

/// `lake` の実行ファイル。GUI から起動すると PATH に elan が入っていないことがあるので、まず elan の bin を見る。
pub(crate) fn lake_path() -> PathBuf {
    let bin = if cfg!(windows) { "lake.exe" } else { "lake" };
    if let Some(eh) = elan_home() {
        let p = eh.join("bin").join(bin);
        if p.is_file() {
            return p;
        }
    }
    PathBuf::from(bin)
}

/// ダウンロード中のアイドルスリープを防ぐコマンドを作る。macOS は `caffeinate -i` で包む
pub(crate) fn command_no_sleep(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[cfg(target_os = "macos")]
    {
        let caf = Path::new("/usr/bin/caffeinate");
        if caf.is_file() {
            let mut cmd = Command::new(caf);
            cmd.args(["-i", "--"]).arg(program);
            return cmd;
        }
    }
    Command::new(program)
}

/// Windows でダウンロード中のシステムアイドルスリープを防ぐ RAII ガード（他 OS では何もしない）
pub(crate) struct SleepGuard {
    #[cfg(windows)]
    active: bool,
}

impl SleepGuard {
    pub(crate) fn prevent_idle_sleep() -> Self {
        #[cfg(windows)]
        {
            const ES_CONTINUOUS: u32 = 0x8000_0000;
            const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
            #[link(name = "kernel32")]
            extern "system" {
                fn SetThreadExecutionState(es_flags: u32) -> u32;
            }
            let prev = unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) };
            Self { active: prev != 0 }
        }
        #[cfg(not(windows))]
        {
            Self {}
        }
    }
}

impl Drop for SleepGuard {
    fn drop(&mut self) {
        #[cfg(windows)]
        if self.active {
            const ES_CONTINUOUS: u32 = 0x8000_0000;
            #[link(name = "kernel32")]
            extern "system" {
                fn SetThreadExecutionState(es_flags: u32) -> u32;
            }
            unsafe {
                SetThreadExecutionState(ES_CONTINUOUS);
            }
        }
    }
}

/// ネットワークを使う子プロセスに `PATH` と（GUI 起動で欠けがちな）プロキシ・`ELAN_HOME` 環境変数を渡す
pub(crate) fn apply_network_env(cmd: &mut Command) {
    cmd.env("PATH", full_path());
    #[cfg(not(windows))]
    for (k, v) in login_extra_env() {
        if std::env::var_os(k).is_none() {
            cmd.env(k, v);
        }
    }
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

#[cfg(not(windows))]
const LOGIN_EXTRA_KEYS: &[&str] = &[
    "ELAN_HOME",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
];

#[cfg(not(windows))]
fn login_shell_snapshot() -> &'static (String, Vec<(String, String)>) {
    use std::process::Stdio;
    use std::sync::OnceLock;
    static SNAP: OnceLock<(String, Vec<(String, String)>)> = OnceLock::new();
    SNAP.get_or_init(|| {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        // PATH とプロキシ・ELAN_HOME を 1 回のログインシェル呼び出しで取る（ヌル区切りで安全に分割）
        let script = "printf '%s\\0' \"$PATH\" \"$ELAN_HOME\" \"$HTTP_PROXY\" \"$HTTPS_PROXY\" \"$ALL_PROXY\" \"$NO_PROXY\" \"$http_proxy\" \"$https_proxy\" \"$all_proxy\" \"$no_proxy\"";
        let raw = Command::new(&shell)
            .args(["-lc", script])
            .stdin(Stdio::null())
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| o.stdout)
            .unwrap_or_default();
        let mut parts = raw.split(|&b| b == 0).map(|s| String::from_utf8_lossy(s).into_owned());
        let path = parts.next().unwrap_or_default();
        let mut extra = Vec::new();
        for (&key, val) in LOGIN_EXTRA_KEYS.iter().zip(parts) {
            if !val.is_empty() {
                extra.push((key.to_string(), val));
            }
        }
        (path, extra)
    })
}

#[cfg(not(windows))]
fn login_extra_env() -> &'static [(String, String)] {
    &login_shell_snapshot().1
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
                if let Some(eh) = elan_home() {
                    dirs.push(eh.join("bin"));
                }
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
                let h = home();
                let login = &login_shell_snapshot().0;
                let base = std::env::var("PATH").unwrap_or_default();
                let mut extra_bin = String::new();
                if let Some(eh) = elan_home() {
                    extra_bin = format!("{}:", eh.join("bin").display());
                }
                format!("{login}:{extra_bin}{h}/.local/bin:{h}/.claude/local:{h}/.elan/bin:/opt/homebrew/bin:/usr/local/bin:{base}")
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
