//! ワークスペース（ADR 0018）：文書の一覧と読み書き、ワークスペースの AI のコマンド（ADR 0026）。

use crate::i18n::{is_en, tr};
use std::path::Path;
#[cfg(not(windows))]
use std::process::Command;
use tauri::Manager;

/// 開発中の既定の文書（リポジトリの lean/Docs/concept-v2.lean。そのフォルダをワークスペースとして開く）。
/// 配布した .app にはない（ADR 0066）
#[tauri::command]
pub fn default_doc_path() -> Option<String> {
    if !cfg!(debug_assertions) {
        return None;
    }
    let p = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lean/Docs/concept-v2.lean");
    let p = crate::env::strip_unc(p.canonicalize().unwrap_or(p));
    Some(p.to_string_lossy().into_owned())
}

/// ファイル先頭の import 節だけを読んで `import Leanings` の有無を判定する（巨大ファイルの全文読込を避ける）
fn has_leanings_import(p: &Path) -> bool {
    use std::io::{BufRead, BufReader};
    let Ok(f) = std::fs::File::open(p) else {
        return false;
    };
    let reader = BufReader::new(f);
    let mut block_depth: usize = 0;
    for line in reader.lines().map_while(Result::ok) {
        let t = line.trim();
        if block_depth > 0 {
            if t.contains("/-") {
                block_depth += t.matches("/-").count();
            }
            if t.contains("-/") {
                block_depth = block_depth.saturating_sub(t.matches("-/").count());
            }
            continue;
        }
        if t.is_empty() || t.starts_with("--") {
            continue;
        }
        if t.starts_with("/-") {
            block_depth += t.matches("/-").count();
            block_depth = block_depth.saturating_sub(t.matches("-/").count());
            continue;
        }
        if t == "import Leanings" {
            return true;
        }
        if t.starts_with("import ") || t.starts_with("prelude") || t.starts_with("module") || t.starts_with("public import ") || t.starts_with("meta import ") {
            continue;
        }
        // Lean では import 節より後に import は書けないのでここで打ち切る
        return false;
    }
    false
}

/// ワークスペース（フォルダ）の中の Leanings の文書（`import Leanings` を含む .lean ファイル）。
/// 隠しフォルダと `.lake` などは見ない
#[tauri::command]
pub fn list_docs(dir: String) -> Result<Vec<String>, String> {
    fn walk(dir: &Path, out: &mut Vec<String>, depth: usize) {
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
            } else if name.ends_with(".lean") && has_leanings_import(&p) {
                out.push(p.to_string_lossy().into_owned());
            }
        }
    }
    let d = Path::new(&dir);
    if !d.is_dir() {
        return Err(tr(&format!("フォルダがない：{dir}"), &format!("No such folder: {dir}")));
    }
    let mut out = Vec::new();
    walk(d, &mut out, 0);
    out.sort();
    Ok(out)
}

/// 新しいワークスペースに入れる説明（ADR 0065）
const WELCOME_JA: &str = include_str!("../samples/Welcome.ja.lean");
const WELCOME_EN: &str = include_str!("../samples/Welcome.en.lean");

/// 文書を置くフォルダ（Lake のライブラリ）。Leanings のリポジトリの `Docs` と名前が重なると import できないので別の名前
const NOTES: &str = "Notes";

/// 新しいワークスペース（ADR 0065）：Leanings を使う空の Lake プロジェクトを作る（説明の文書は独立ガイドで開く）。
/// フォルダがあれば空のときだけ使う
#[tauri::command]
pub fn create_workspace(app: tauri::AppHandle, dir: String) -> Result<(), String> {
    create_workspace_with(&crate::library::library_dir(&app)?, &dir)
}

/// ワークスペースの基本ファイル（lakefile.toml・lean-toolchain・.gitignore・format-version）を書く
fn init_workspace_files(lib: &Path, d: &Path) -> Result<(), String> {
    let toolchain = std::fs::read_to_string(lib.join("lean-toolchain")).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(d.join(NOTES)).map_err(|e| e.to_string())?;
    let lakefile = format!(
        "name = \"workspace\"\ndefaultTargets = [\"{NOTES}\"]\n\n[[require]]\nname = \"leanings\"\npath = {}\n\n# 文書（エディタが読み書きする Lean ファイル）\n[[lean_lib]]\nname = \"{NOTES}\"\nglobs = [\"{NOTES}.+\"]\n# 消した文の名前を使うと、変数にせず「ない」と報告させる\nleanOptions = {{ autoImplicit = false }}\n",
        crate::library::toml_str(&lib.to_string_lossy())
    );
    let write = |p: std::path::PathBuf, s: &str| std::fs::write(p, s).map_err(|e| e.to_string());
    write(d.join("lean-toolchain"), &toolchain)?;
    write(d.join("lakefile.toml"), &lakefile)?;
    write(d.join(".gitignore"), ".lake/\n")?;
    crate::library::write_format_version(d, crate::library::FORMAT_VERSION)?;
    Ok(())
}

/// lib の Leanings を使う新しいワークスペースを dir に作る（空の文書フォルダを用意する）
pub(crate) fn create_workspace_with(lib: &Path, dir: &str) -> Result<(), String> {
    let d = Path::new(&dir);
    if d.exists() {
        let busy = std::fs::read_dir(d)
            .map_err(|e| e.to_string())?
            .flatten()
            .any(|e| !e.file_name().to_string_lossy().starts_with('.'));
        if busy {
            return Err(tr(&format!("フォルダが空でない：{dir}"), &format!("The folder is not empty: {dir}")));
        }
    }
    init_workspace_files(lib, d)
}

/// 独立したガイド（説明の文書）用ワークスペースを用意してパスを返す（ADR 0117・0127）。
/// 書き手のワークスペースには混ぜず、開くたびにアプリ同梱の最新の説明へ初期化する（編集は保存しない）
#[tauri::command]
pub fn guide_workspace(app: tauri::AppHandle, reset: Option<bool>) -> Result<String, String> {
    let lib = crate::library::library_dir(&app)?;
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("guide")
        .join(if is_en() { "en" } else { "ja" });
    guide_workspace_with(&lib, &base, reset.unwrap_or(true))
}

pub(crate) fn guide_workspace_with(lib: &Path, dir: &Path, _reset: bool) -> Result<String, String> {
    if !dir.join("lakefile.toml").is_file() || !dir.join("lean-toolchain").is_file() {
        init_workspace_files(lib, dir)?;
    }
    let notes = dir.join(NOTES);
    std::fs::create_dir_all(&notes).map_err(|e| e.to_string())?;
    let first = notes.join("f_i.lean");
    // 開くたびに余計なファイル・添付を掃除し、アプリ同梱の最新の説明へ戻す（ADR 0127）
    if let Ok(entries) = std::fs::read_dir(&notes) {
        for e in entries.flatten() {
            let p = e.path();
            if p != first {
                let _ = if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
            }
        }
    }
    for sub in ["images", "html"] {
        let p = dir.join(sub);
        if p.is_dir() {
            let _ = std::fs::remove_dir_all(&p);
        }
    }
    let welcome = if is_en() { WELCOME_EN } else { WELCOME_JA };
    if std::fs::read_to_string(&first).ok().as_deref() != Some(welcome) {
        std::fs::write(&first, welcome).map_err(|e| e.to_string())?;
    }
    Ok(dir.to_string_lossy().into_owned())
}

/// エディタが作る文書のファイルの名前（`f_<鍵>.lean`。ADR 0064・0095・0096）。dir の中で、まだないか空のもの
fn fresh_doc(dir: &Path) -> std::path::PathBuf {
    let free = |p: &Path| std::fs::metadata(p).map(|m| m.len() == 0).unwrap_or(true);
    (b'i'..=b'z')
        .map(|c| dir.join(format!("f_{}.lean", c as char)))
        .find(|p| free(p))
        .unwrap_or_else(|| {
            let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
            dir.join(format!("f_z{:x}.lean", t))
        })
}

/// 説明の文書をワークスペースに入れる（既存のワークスペースでも。ADR 0089・0096）。書いたファイルのパスを返す。
/// - 書き手が末尾に書き足すときと同じく、文書の末尾（パスの順で最後のファイルの末尾）に足す。文書がなければ最初の文書を作る。
/// - 文の ID（`s_w…`）が文書のどれかと重なれば、接頭辞を `s_w2…`・`s_w3…` とずらす（前に入れた説明が残っていても入れられる）。
/// - 関係の宣言（`sentence ⟨名前⟩ …`）は、同じ名前がもう宣言してあれば入れない（書き手の宣言を上書きしない）。
///   足した宣言は、エディタが次に書くときに最初のファイルの頭へ移す（ADR 0077）。
/// - 文書を作るときは、Mathlib を使うワークスペースならほかの文書と同じモジュールを import する（ADR 0070）
#[tauri::command]
pub fn restore_welcome(dir: String) -> Result<String, String> {
    let dir_for_backup = dir.clone();
    let paths = list_docs(dir.clone())?;
    let docs: Vec<String> = paths.iter().filter_map(|p| std::fs::read_to_string(p).ok()).collect();
    let src = welcome_for(if is_en() { WELCOME_EN } else { WELCOME_JA }, &docs);
    let (p, text) = match (paths.last(), docs.last()) {
        (Some(p), Some(last)) => {
            // import の行（先頭）を除いた本文を足す
            let body: Vec<&str> = src.lines().skip_while(|l| l.trim().is_empty() || l.starts_with("import ")).collect();
            (std::path::PathBuf::from(p), format!("{}\n\n{}\n", last.trim_end(), body.join("\n").trim_end()))
        }
        _ => {
            let src = match crate::mathlib::workspace_mathlib(dir.clone()) {
                Some(mods) if !mods.is_empty() => crate::mathlib::source_with_modules(&src, &mods),
                _ => src,
            };
            (std::path::PathBuf::from(new_doc_path(dir)), src)
        }
    };
    crate::backup::before_write(Path::new(&dir_for_backup), &p);
    std::fs::write(&p, text).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().into_owned())
}

/// 説明の文書を、ワークスペースの文書（中身）と重ならないようにしたもの
fn welcome_for(sample: &str, docs: &[String]) -> String {
    let declared = |name: &str| docs.iter().any(|d| d.contains(&format!("sentence ⟨{name}⟩ ")));
    let ids: Vec<&str> = sample
        .match_indices("s_w")
        .map(|(i, _)| {
            let rest = &sample[i + 3..];
            &sample[i..i + 3 + rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len())]
        })
        .collect();
    let prefix = (1..)
        .map(|i| if i == 1 { "s_w".to_string() } else { format!("s_w{i}_") })
        .find(|p| !ids.iter().any(|id| docs.iter().any(|d| d.contains(&id.replacen("s_w", p, 1)))))
        .unwrap();
    sample
        .lines()
        .filter(|l| {
            let name = l.strip_prefix("sentence ⟨").and_then(|r| r.split_once('⟩')).map(|(n, _)| n);
            !name.is_some_and(declared)
        })
        .map(|l| l.replace("s_w", &prefix))
        .collect::<Vec<_>>()
        .join("\n")
        + "\n"
}

/// 文書のないワークスペースに最初の文書を作るときのパス。`create_workspace` で作ったものなら文書のフォルダの中
#[tauri::command]
pub fn new_doc_path(dir: String) -> String {
    let d = Path::new(&dir);
    let base = if d.join(NOTES).is_dir() { d.join(NOTES) } else { d.to_path_buf() };
    fresh_doc(&base).to_string_lossy().into_owned()
}

/// 新しい文書を作る（すでにあれば作らない）
#[tauri::command]
pub fn create_doc(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if p.exists() {
        // 画面はこの印で見分ける（あれば開く）
        return Err(format!("EEXIST: {path}"));
    }
    std::fs::write(p, "import Leanings\n").map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// 同じフォルダに一時ファイルを書いてから rename する原子的書き込み。途中切れによる破損を防ぐ
fn atomic_write(p: &Path, content: &str) -> Result<(), String> {
    use std::io::Write;
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let dir = p.parent().unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let n = SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = dir.join(format!(".leanings-tmp-{}-{n}", std::process::id()));
    let write_res = (|| -> std::io::Result<()> {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(content.as_bytes())?;
        f.sync_all()?;
        Ok(())
    })();
    if let Err(e) = write_res {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    if let Err(e) = std::fs::rename(&tmp, p) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.to_string());
    }
    Ok(())
}

fn write_file_core(path: &str, content: &str, workspace: Option<&str>) -> Result<(), String> {
    let p = Path::new(path);
    // 書き手のファイルを空にしない（空にしてよいのは、エディタが作った `f_…` のファイルだけ。ADR 0075・0097）
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if content.is_empty() && !name.starts_with("f_") && std::fs::metadata(p).is_ok_and(|m| m.len() > 0) {
        return Err(tr(&format!("書き手のファイルを空にしようとしたので止めた：{path}"), &format!("Refused to empty a file you wrote: {path}")));
    }
    if let Some(ws) = workspace {
        crate::backup::before_write(Path::new(ws), p);
    }
    // 大きなファイルを分けると、元のファイルと同じ名前のフォルダに書く（ADR 0095）
    atomic_write(p, content)
}

#[tauri::command]
pub fn write_file(
    watcher: tauri::State<crate::watcher::WatcherState>,
    path: String,
    content: String,
    workspace: Option<String>,
) -> Result<(), String> {
    write_file_core(&path, &content, workspace.as_deref())?;
    watcher.record_own_write(Path::new(&path));
    Ok(())
}

/// ワークスペースのコマンド（ADR 0026）：`<dir>/.leanings/commands/*.md`。（ファイル名, 中身）
#[tauri::command]
pub fn list_commands(dir: String) -> Vec<(String, String)> {
    let d = Path::new(&dir).join(".leanings").join("commands");
    let mut out: Vec<(String, String)> = std::fs::read_dir(&d)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "md"))
        .filter_map(|p| Some((p.to_string_lossy().into_owned(), std::fs::read_to_string(&p).ok()?)))
        .collect();
    out.sort();
    out
}

/// コマンドのファイル名を検証してパスを返す（パス区切りや `..` で外へ出さない）
fn command_path(dir: &str, name: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.starts_with('.')
        || trimmed.contains("..")
        || trimmed.chars().any(|c| matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
    {
        return Err(tr(&format!("コマンド名に使えない文字がある：{name}"), &format!("Invalid command name: {name}")));
    }
    Ok(Path::new(dir).join(".leanings").join("commands").join(format!("{trimmed}.md")))
}

/// コマンドの雛形を作る。作ったファイルのパスを返す（あれば作らない）
#[tauri::command]
pub fn create_command(dir: String, name: String, text: String) -> Result<String, String> {
    let p = command_path(&dir, &name)?;
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    if !p.exists() {
        std::fs::write(&p, text).map_err(|e| e.to_string())?;
    }
    Ok(p.to_string_lossy().into_owned())
}

/// 行の付けものの置き場（ADR 0109）：ワークスペースの `<name>/`（`html`・`images`）。書き手が付けたものなので
/// アプリの設定の `.leanings/` には置かない。前の置き場（`.leanings/views`・`.leanings/images`）にあれば移す
pub fn attach_dir(dir: &str, name: &str) -> std::path::PathBuf {
    let d = Path::new(dir).join(name);
    let old = Path::new(dir).join(".leanings").join(if name == "html" { "views" } else { name });
    if old.is_dir() && !d.exists() {
        let _ = std::fs::rename(&old, &d);
    }
    d
}

/// 行に付けた HTML（ADR 0092）：`<dir>/html/<文の ID>.html`。（文の ID, 中身）
#[tauri::command]
pub fn list_views(dir: String) -> Vec<(String, String)> {
    let d = attach_dir(&dir, "html");
    let mut out: Vec<(String, String)> = std::fs::read_dir(&d)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "html"))
        .filter_map(|p| Some((p.file_stem()?.to_string_lossy().into_owned(), std::fs::read_to_string(&p).ok()?)))
        .collect();
    out.sort();
    out
}

/// 文の ID はファイル名になるので、英数字と `_` だけを許す（パスを外へ出さない）
fn view_path(dir: &str, id: &str) -> Result<std::path::PathBuf, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(format!("bad id: {id}"));
    }
    Ok(attach_dir(dir, "html").join(format!("{id}.html")))
}

/// 行に HTML を付ける（あれば置き換える）。html が空なら外す
#[tauri::command]
pub fn write_view(dir: String, id: String, html: String) -> Result<(), String> {
    let p = view_path(&dir, &id)?;
    if html.is_empty() {
        return match std::fs::remove_file(&p) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        };
    }
    std::fs::create_dir_all(p.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&p, html).map_err(|e| e.to_string())
}

/// Windows では `cmd /C start` を通さず Win32 の ShellExecuteW で直接開く（`&` 等のメタ文字誤解釈を防ぐ）
#[cfg(windows)]
fn open_path_windows(path: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut std::ffi::c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    let to_wide = |s: &str| -> Vec<u16> { OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect() };
    let op = to_wide("open");
    let file = to_wide(path);
    // SW_SHOWNORMAL = 1。戻り値が 32 より大きければ成功
    let code = unsafe { ShellExecuteW(std::ptr::null_mut(), op.as_ptr(), file.as_ptr(), std::ptr::null(), std::ptr::null(), 1) };
    if code > 32 {
        Ok(())
    } else {
        Err(tr(&format!("開けない：{path}"), &format!("Cannot open: {path}")))
    }
}

/// ファイルを既定のアプリで開く
#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        open_path_windows(&path)
    }
    #[cfg(not(windows))]
    {
        #[cfg(target_os = "macos")]
        let mut cmd = {
            let mut c = Command::new("open");
            c.arg(&path);
            c
        };
        #[cfg(all(unix, not(target_os = "macos")))]
        let mut cmd = {
            let mut c = Command::new("xdg-open");
            c.arg(&path);
            c
        };
        cmd.status()
            .map_err(|e| e.to_string())
            .and_then(|s| if s.success() { Ok(()) } else { Err(tr(&format!("開けない：{path}"), &format!("Cannot open: {path}"))) })
    }
}

#[cfg(test)]
mod workspace_tests {
    use super::*;

    #[test]
    fn create_workspace_writes_project() {
        let d = std::env::temp_dir().join(format!("leanings-ws-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let dir = d.to_string_lossy().into_owned();
        let lib = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lean").canonicalize().unwrap();
        create_workspace_with(&lib, &dir).unwrap();
        assert!(d.join("lakefile.toml").is_file() && d.join("lean-toolchain").is_file());
        // 新しいワークスペースは空から始まる（説明の文書を混ぜない）
        assert!(list_docs(dir.clone()).unwrap().is_empty());
        assert_eq!(create_workspace_with(&lib, &dir).is_err(), true, "空でないフォルダには作らない");
        let first = d.join("Notes").join("f_i.lean").to_string_lossy().into_owned();
        assert_eq!(new_doc_path(dir.clone()), first);
        // ガイド用ワークスペースは独立して作られ、開くたびに最新へ初期化し余計なファイルや添付も掃除する（ADR 0127）
        let g = std::env::temp_dir().join(format!("leanings-guide-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&g);
        let gp = guide_workspace_with(&lib, &g, false).unwrap();
        assert_eq!(gp, g.to_string_lossy());
        let gdoc = g.join("Notes").join("f_i.lean");
        assert!(std::fs::read_to_string(&gdoc).unwrap().contains("sentence s_w0000 "));
        std::fs::write(&gdoc, "import Leanings\n-- edited\n").unwrap();
        let extra = g.join("Notes/f_j.lean");
        std::fs::write(&extra, "import Leanings\n").unwrap();
        std::fs::create_dir_all(g.join("images")).unwrap();
        std::fs::write(g.join("images/a.png"), b"x").unwrap();
        guide_workspace_with(&lib, &g, false).unwrap();
        assert!(std::fs::read_to_string(&gdoc).unwrap().contains("sentence s_w0000 "));
        assert!(!extra.exists());
        assert!(!g.join("images").exists());
        let _ = std::fs::remove_dir_all(&g);
        if std::env::var("LEANINGS_KEEP_WS").is_err() {
            std::fs::remove_dir_all(&d).unwrap();
        }
    }

    #[test]
    fn write_file_is_atomic_and_guards_user_files() {
        let d = std::env::temp_dir().join(format!("leanings-atomic-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let user_file = d.join("Notes/MyDoc.lean");
        let p = user_file.to_string_lossy().into_owned();
        write_file_core(&p, "import Leanings\n", None).unwrap();
        assert_eq!(std::fs::read_to_string(&user_file).unwrap(), "import Leanings\n");
        // 一時ファイルが残っていないこと
        let leftovers: Vec<_> = std::fs::read_dir(user_file.parent().unwrap())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with(".leanings-tmp-"))
            .collect();
        assert!(leftovers.is_empty());
        // 書き手のファイルを空にしようとすると拒否される
        assert!(write_file_core(&p, "", None).is_err());
        assert_eq!(std::fs::read_to_string(&user_file).unwrap(), "import Leanings\n");
        // エディタが作った f_ ファイルは空にできる
        let split = d.join("Notes/f_abc.lean");
        let sp = split.to_string_lossy().into_owned();
        write_file_core(&sp, "import Leanings\n", None).unwrap();
        write_file_core(&sp, "", None).unwrap();
        assert_eq!(std::fs::read_to_string(&split).unwrap(), "");
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn command_path_rejects_traversal_and_illegal_chars() {
        assert!(command_path("/ws", "check-logic").is_ok());
        assert!(command_path("/ws", "論証を点検").is_ok());
        for bad in ["", "   ", ".", "..", ".hidden", "../escape", "a/b", "a\\b", "foo:bar", "a|b", "a\nb"] {
            assert!(command_path("/ws", bad).is_err(), "should reject {bad:?}");
        }
    }

    #[test]
    fn has_leanings_import_checks_header_only() {
        let d = std::env::temp_dir().join(format!("leanings-imp-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let ok = d.join("ok.lean");
        std::fs::write(&ok, "/- comment -/\nimport Mathlib.Data.Nat.Basic\nimport Leanings\nsentence s_1 \"hi\"\n").unwrap();
        assert!(has_leanings_import(&ok));
        let fake = d.join("fake.lean");
        std::fs::write(&fake, "def x := 1\n-- import Leanings\nimport Leanings\n").unwrap();
        assert!(!has_leanings_import(&fake));
        let _ = std::fs::remove_dir_all(&d);
    }
}
