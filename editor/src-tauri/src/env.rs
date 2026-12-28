//! 外のプログラム（lake・AI の CLI）を探す。GUI から起動すると PATH が短いので、よくある場所も見る。

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{LazyLock, RwLock};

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
        if std::env::var_os(&k).is_none() {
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
    "NVM_DIR",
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
static LOGIN_SNAP: LazyLock<RwLock<Option<(String, Vec<(String, String)>)>>> = LazyLock::new(|| RwLock::new(None));

#[cfg(not(windows))]
fn fetch_login_shell_snapshot() -> (String, Vec<(String, String)>) {
    use std::process::Stdio;
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    // PATH とプロキシ・ELAN_HOME・NVM_DIR を 1 回のログインシェル呼び出しで取る（ヌル区切りで安全に分割）
    let script = "printf '%s\\0' \"$PATH\" \"$ELAN_HOME\" \"$NVM_DIR\" \"$HTTP_PROXY\" \"$HTTPS_PROXY\" \"$ALL_PROXY\" \"$NO_PROXY\" \"$http_proxy\" \"$https_proxy\" \"$all_proxy\" \"$no_proxy\"";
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
}

#[cfg(not(windows))]
fn login_shell_snapshot() -> (String, Vec<(String, String)>) {
    if let Ok(guard) = LOGIN_SNAP.read() {
        if let Some(snap) = guard.as_ref() {
            return snap.clone();
        }
    }
    let snap = fetch_login_shell_snapshot();
    if let Ok(mut guard) = LOGIN_SNAP.write() {
        *guard = Some(snap.clone());
    }
    snap
}

#[cfg(not(windows))]
fn login_extra_env() -> Vec<(String, String)> {
    login_shell_snapshot().1
}

/// バージョン名（例：`v22.14.0`）を降順比較しやすいタプルへ変換する
#[cfg(not(windows))]
fn semver_key(name: &str) -> (u64, u64, u64) {
    let mut it = name.trim_start_matches('v').split('.');
    let major = it.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor = it.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch = it
        .next()
        .and_then(|s| s.split(|c: char| !c.is_ascii_digit()).next())
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    (major, minor, patch)
}

/// nvm の `alias/<name>`（例：`default` → `lts/*` → `v22.14.0`）を最大 5 段たどって解決する
#[cfg(not(windows))]
fn resolve_nvm_alias(nvm_dir: &Path, start: &str) -> Option<String> {
    let mut cur = start.trim().to_string();
    for _ in 0..5 {
        if cur.is_empty() {
            return None;
        }
        let alias_path = nvm_dir.join("alias").join(&cur);
        if alias_path.is_file() {
            let next = std::fs::read_to_string(&alias_path).ok()?;
            let trimmed = next.trim();
            if trimmed.is_empty() || trimmed == cur {
                break;
            }
            cur = trimmed.to_string();
        } else {
            break;
        }
    }
    (!cur.is_empty()).then_some(cur)
}

/// nvm の `versions/node/*/bin` を収集する。`alias/default` に一致する最新版を先頭にし、残りはバージョン降順（ADR 0144）
#[cfg(not(windows))]
fn nvm_bin_dirs(nvm_dir: &Path) -> Vec<PathBuf> {
    let nodes_dir = nvm_dir.join("versions").join("node");
    let Ok(entries) = std::fs::read_dir(&nodes_dir) else {
        return Vec::new();
    };
    let mut found: Vec<(String, PathBuf)> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let bin = e.path().join("bin");
            bin.is_dir().then_some((name, bin))
        })
        .collect();
    found.sort_by(|a, b| semver_key(&b.0).cmp(&semver_key(&a.0)).then_with(|| b.0.cmp(&a.0)));

    let mut out = Vec::with_capacity(found.len());
    if let Some(def) = resolve_nvm_alias(nvm_dir, "default") {
        let bare = def.trim_start_matches('v');
        let prefix = format!("v{bare}.");
        let exact = format!("v{bare}");
        if let Some(pos) = found.iter().position(|(name, _)| name == &def || name == &exact || name.starts_with(&prefix)) {
            out.push(found.remove(pos).1);
        }
    }
    out.extend(found.into_iter().map(|(_, bin)| bin));
    out
}

/// パス列から空を除き、順序を保って重複を落とす
fn dedup_dirs(dirs: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(dirs.len());
    for d in dirs {
        if d.as_os_str().is_empty() {
            continue;
        }
        if seen.insert(d.clone()) {
            out.push(d);
        }
    }
    out
}

/// `.zshrc` 等で設定されがちなバージョン管理・ツール置き場のうち、実在する bin ディレクトリを返す（ADR 0144）
#[cfg(not(windows))]
fn extra_tool_dirs(home: &str, login_extra: &[(String, String)]) -> Vec<PathBuf> {
    if home.is_empty() {
        return Vec::new();
    }
    let hp = Path::new(home);
    let mut dirs = Vec::new();
    let nvm_dir = std::env::var("NVM_DIR")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .or_else(|| login_extra.iter().find(|(k, _)| k == "NVM_DIR").map(|(_, v)| v.clone()))
        .map(PathBuf::from)
        .unwrap_or_else(|| hp.join(".nvm"));
    dirs.extend(nvm_bin_dirs(&nvm_dir));
    for rel in [
        ".volta/bin",
        ".local/share/fnm/aliases/default/bin",
        "Library/Application Support/fnm/aliases/default/bin",
        ".local/share/mise/shims",
        ".asdf/shims",
        ".nodenv/shims",
        "Library/pnpm",
        ".local/share/pnpm",
        ".bun/bin",
        ".npm-global/bin",
        ".yarn/bin",
        ".cargo/bin",
    ] {
        let p = hp.join(rel);
        if p.is_dir() {
            dirs.push(p);
        }
    }
    dirs
}

static FULL_PATH_CACHE: LazyLock<RwLock<Option<String>>> = LazyLock::new(|| RwLock::new(None));

fn compute_full_path() -> String {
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
            for rel in [".volta\\bin", ".bun\\bin"] {
                let p = hp.join(rel);
                if p.is_dir() {
                    dirs.push(p);
                }
            }
        }
        if let Ok(nvm_symlink) = std::env::var("NVM_SYMLINK") {
            let p = PathBuf::from(&nvm_symlink);
            if !nvm_symlink.is_empty() && p.is_dir() {
                dirs.push(p);
            }
        }
        if let Ok(appdata) = std::env::var("APPDATA") {
            if !appdata.is_empty() {
                dirs.push(Path::new(&appdata).join("npm"));
            }
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            if !local.is_empty() {
                let lp = Path::new(&local);
                let pnpm = lp.join("pnpm");
                if pnpm.is_dir() {
                    dirs.push(pnpm);
                }
                dirs.push(lp.join("Programs").join("Git").join("cmd"));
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
        let dirs = dedup_dirs(dirs);
        std::env::join_paths(dirs)
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|_| std::env::var("PATH").unwrap_or_default())
    }
    #[cfg(not(windows))]
    {
        let h = home();
        let (login, login_extra) = login_shell_snapshot();
        let mut dirs: Vec<PathBuf> = std::env::split_paths(&login).collect();
        if let Some(eh) = elan_home() {
            dirs.push(eh.join("bin"));
        }
        if !h.is_empty() {
            let hp = Path::new(&h);
            dirs.push(hp.join(".local/bin"));
            dirs.push(hp.join(".claude/local"));
            dirs.push(hp.join(".elan/bin"));
        }
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
        dirs.extend(extra_tool_dirs(&h, &login_extra));
        if let Some(base) = std::env::var_os("PATH") {
            dirs.extend(std::env::split_paths(&base));
        }
        let dirs = dedup_dirs(dirs);
        std::env::join_paths(dirs)
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|_| std::env::var("PATH").unwrap_or_default())
    }
}

/// GUI から起動すると PATH が短いので、ログインシェルの PATH とよくある場所・nvm 等の bin を足す（プロセス内でキャッシュ）
pub(crate) fn full_path() -> String {
    if let Ok(guard) = FULL_PATH_CACHE.read() {
        if let Some(cached) = guard.as_ref() {
            return cached.clone();
        }
    }
    let val = compute_full_path();
    if let Ok(mut guard) = FULL_PATH_CACHE.write() {
        *guard = Some(val.clone());
    }
    val
}

/// キャッシュを破棄してログインシェルの PATH・ツール置き場を取り直す（「もう一度探す」用。ADR 0144）
pub(crate) fn refresh_path() -> String {
    #[cfg(not(windows))]
    if let Ok(mut guard) = LOGIN_SNAP.write() {
        *guard = None;
    }
    if let Ok(mut guard) = FULL_PATH_CACHE.write() {
        *guard = None;
    }
    full_path()
}

/// `PATH` 文字列から探索対象のディレクトリ一覧（空・重複を除いた表示用）を取り出す
pub(crate) fn search_dirs(path: &str) -> Vec<String> {
    dedup_dirs(std::env::split_paths(path).collect())
        .into_iter()
        .map(|d| d.to_string_lossy().into_owned())
        .collect()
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

    #[cfg(not(windows))]
    #[test]
    fn nvm_bin_dirs_prioritizes_default_alias_then_semver_desc() {
        let dir = std::env::temp_dir().join(format!("leanings-nvm-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for v in ["v18.20.0", "v22.14.0", "v20.11.0"] {
            std::fs::create_dir_all(dir.join("versions/node").join(v).join("bin")).unwrap();
        }
        std::fs::create_dir_all(dir.join("alias/lts")).unwrap();
        std::fs::write(dir.join("alias/default"), "lts/*\n").unwrap();
        std::fs::write(dir.join("alias/lts/*"), "20\n").unwrap();

        let bins = nvm_bin_dirs(&dir);
        let names: Vec<String> = bins
            .iter()
            .map(|p| p.parent().unwrap().file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["v20.11.0", "v22.14.0", "v18.20.0"]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dedup_dirs_preserves_order_and_drops_empty() {
        let dirs = dedup_dirs(vec![
            PathBuf::from(""),
            PathBuf::from("/a"),
            PathBuf::from("/b"),
            PathBuf::from("/a"),
            PathBuf::from("/c"),
        ]);
        assert_eq!(dirs, vec![PathBuf::from("/a"), PathBuf::from("/b"), PathBuf::from("/c")]);
    }
}
