//! Mathlib をワークスペースごとに使う（ADR 0069）。
//!
//! - 使うワークスペースは `lakefile.toml` で Mathlib を require する（版は `lean-toolchain` の Lean に合うタグ）。
//! - import するのは書き手が選んだモジュールだけ（全体は重い。ADR 0070）。文書のファイルはすべて同じモジュールを import する。
//!   選んだモジュールは文書の先頭の `import Mathlib…` が正本（ほかに設定は持たない）。
//! - 取ってくるのは `lake update mathlib`（Mathlib の後処理でビルド済みのファイルも取ってくる。初回は数 GB・数分）。
//! - 使わなくするときは require と `import Mathlib…` を外すだけ。取ってきたもの（`.lake/packages`）は残す（また使うときに速い）。

use crate::env::lake_path;
use crate::i18n::tr;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const REPO: &str = "https://github.com/leanprover-community/mathlib4";

/// lakefile.toml の `[[require]]` のうち name が mathlib の節の範囲（行の番号。節の終わりは次の `[` の前）
fn mathlib_block(lines: &[&str]) -> Option<(usize, usize)> {
    let start = lines.iter().enumerate().position(|(i, l)| l.trim() == "[[require]]" && lines.get(i + 1).is_some_and(|n| n.trim() == "name = \"mathlib\""))?;
    let end = (start + 1..lines.len()).find(|&j| lines[j].trim().starts_with('[')).unwrap_or(lines.len());
    Some((start, end))
}

pub(crate) fn uses_mathlib(lakefile: &str) -> bool {
    mathlib_block(&lakefile.lines().collect::<Vec<_>>()).is_some()
}

/// lean-toolchain（`leanprover/lean4:v4.36.0`）に合う Mathlib のタグ（`v4.36.0`）
pub(crate) fn mathlib_rev(toolchain: &str) -> Option<String> {
    let v = toolchain.trim().rsplit(':').next()?;
    v.starts_with('v').then(|| v.to_string())
}

/// Mathlib を require した lakefile（すでにあれば rev だけ合わせる）
pub(crate) fn with_mathlib(text: &str, rev: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let rev_line = format!("rev = \"{rev}\"");
    if let Some((s, e)) = mathlib_block(&lines) {
        let mut out: Vec<String> = lines.iter().map(|l| l.to_string()).collect();
        match (s..e).find(|&j| lines[j].trim().starts_with("rev")) {
            Some(j) => out[j] = rev_line,
            None => out.insert(e, rev_line),
        }
        return out.join("\n") + "\n";
    }
    format!("{}\n\n# Mathlib（ADR 0069）\n[[require]]\nname = \"mathlib\"\ngit = \"{REPO}\"\n{rev_line}\n", text.trim_end())
}

/// Mathlib の require を外した lakefile
pub(crate) fn without_mathlib(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let Some((mut s, e)) = mathlib_block(&lines) else { return text.to_string() };
    if s > 0 && lines[s - 1].trim() == "# Mathlib（ADR 0069）" {
        s -= 1;
    }
    let mut out: Vec<&str> = lines[..s].to_vec();
    while out.last().is_some_and(|l| l.trim().is_empty()) {
        out.pop();
    }
    out.extend(&lines[e..]);
    out.join("\n") + "\n"
}

fn is_mathlib_import(line: &str) -> Option<&str> {
    let m = line.trim().strip_prefix("import ")?.trim();
    (m == "Mathlib" || m.starts_with("Mathlib.")).then_some(m)
}

/// 文書が import している Mathlib のモジュール
pub(crate) fn imported_modules(source: &str) -> Vec<String> {
    source.lines().filter_map(is_mathlib_import).map(String::from).collect()
}

/// 文書の Mathlib の import を modules（並べた順）にしたもの。`import Leanings` の前に置く（画面の headerWithMathlib と同じ形）
pub(crate) fn source_with_modules(source: &str, modules: &[String]) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut done = false;
    for l in source.lines() {
        if is_mathlib_import(l).is_some() {
            continue;
        }
        if !done && l.trim() == "import Leanings" {
            out.extend(modules.iter().map(|m| format!("import {m}")));
            done = true;
        }
        out.push(l.to_string());
    }
    if !done {
        out.splice(0..0, modules.iter().map(|m| format!("import {m}")));
    }
    out.join("\n") + if source.ends_with('\n') { "\n" } else { "" }
}

fn root_of(dir: &str) -> PathBuf {
    crate::lean::lake_root(&Path::new(dir).join("_")).unwrap_or_else(|| PathBuf::from(dir))
}

/// このワークスペースが Mathlib を使うなら、文書が import しているモジュール（重ねず並べる）。使わなければ None
#[tauri::command]
pub fn workspace_mathlib(dir: String) -> Option<Vec<String>> {
    let text = std::fs::read_to_string(root_of(&dir).join("lakefile.toml")).ok()?;
    if !uses_mathlib(&text) {
        return None;
    }
    let mut mods: Vec<String> = crate::workspace::list_docs(dir)
        .unwrap_or_default()
        .iter()
        .filter_map(|p| std::fs::read_to_string(p).ok())
        .flat_map(|s| imported_modules(&s))
        .collect();
    mods.sort();
    mods.dedup();
    Some(mods)
}

/// 取ってきた Mathlib のモジュールの一覧（`Mathlib` 全体も含む）。選ぶ候補（ADR 0070）
#[tauri::command]
pub fn mathlib_modules(dir: String) -> Vec<String> {
    fn walk(d: &Path, prefix: &str, out: &mut Vec<String>) {
        let Ok(rd) = std::fs::read_dir(d) else { return };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let p = e.path();
            if p.is_dir() {
                walk(&p, &format!("{prefix}.{name}"), out);
            } else if let Some(stem) = name.strip_suffix(".lean") {
                out.push(format!("{prefix}.{stem}"));
            }
        }
    }
    let base = root_of(&dir).join(".lake/packages/mathlib");
    let mut out = Vec::new();
    if base.join("Mathlib.lean").is_file() {
        out.push("Mathlib".to_string());
    }
    walk(&base.join("Mathlib"), "Mathlib", &mut out);
    out.sort();
    out
}

/// 文書のファイルすべての Mathlib の import を modules にする（ADR 0070）
#[tauri::command]
pub fn set_mathlib_modules(dir: String, modules: Vec<String>) -> Result<(), String> {
    for p in crate::workspace::list_docs(dir)? {
        let src = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
        let new = source_with_modules(&src, &modules);
        if new != src {
            std::fs::write(&p, new).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Mathlib を取ってくる（`lake update mathlib`。ビルド済みのファイルも取ってくる）
pub(crate) fn fetch_mathlib(root: &Path) -> Result<(), String> {
    let out = Command::new(lake_path())
        .args(["update", "mathlib"])
        .current_dir(root)
        .env("PATH", crate::env::full_path())
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        return Ok(());
    }
    let msg = String::from_utf8_lossy(&out.stderr);
    let tail: Vec<&str> = msg.trim().lines().rev().take(5).collect();
    let tail = tail.into_iter().rev().collect::<Vec<_>>().join("\n");
    Err(tr(&format!("Mathlib を取ってこられない：{tail}"), &format!("Cannot fetch Mathlib: {tail}")))
}

/// ワークスペースで Mathlib を使う・使わない（ADR 0069）。使うときは取ってくる（初回は数 GB・数分）。
/// 使うようにしただけでは何も import しない（モジュールは書き手が選ぶ。ADR 0070）。
/// 失敗したら lakefile を元に戻す
#[tauri::command]
pub async fn set_mathlib(app: tauri::AppHandle, dir: String, on: bool) -> Result<(), String> {
    let lib = crate::library::library_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || set_mathlib_with(&lib, &dir, on)).await.map_err(|e| e.to_string())?
}

pub(crate) fn set_mathlib_with(lib: &Path, dir: &str, on: bool) -> Result<(), String> {
    let root = root_of(dir);
    if root.canonicalize().ok() == lib.canonicalize().ok() {
        return Err(tr(
            "Leanings のライブラリの中のワークスペースでは Mathlib を使えない。新しいワークスペースを作る",
            "Mathlib cannot be used in a workspace inside the Leanings library. Create a new workspace",
        ));
    }
    let lakefile = root.join("lakefile.toml");
    let text = std::fs::read_to_string(&lakefile).map_err(|e| e.to_string())?;
    if on {
        let tc = std::fs::read_to_string(root.join("lean-toolchain")).map_err(|e| e.to_string())?;
        let rev = mathlib_rev(&tc).ok_or_else(|| tr(&format!("Lean の版が分からない：{tc}"), &format!("Unknown Lean version: {tc}")))?;
        std::fs::write(&lakefile, with_mathlib(&text, &rev)).map_err(|e| e.to_string())?;
        if let Err(e) = fetch_mathlib(&root) {
            let _ = std::fs::write(&lakefile, &text);
            return Err(e);
        }
        Ok(())
    } else {
        std::fs::write(&lakefile, without_mathlib(&text)).map_err(|e| e.to_string())?;
        set_mathlib_modules(dir.to_string(), vec![])
    }
}

/// Leanings の版が変わって Lean の版が変わったら、Mathlib の版も合わせて取ってき直す（ADR 0069）
pub(crate) fn follow_toolchain(root: &Path) -> Result<(), String> {
    let lakefile = root.join("lakefile.toml");
    let Ok(text) = std::fs::read_to_string(&lakefile) else { return Ok(()) };
    if !uses_mathlib(&text) {
        return Ok(());
    }
    let Some(rev) = std::fs::read_to_string(root.join("lean-toolchain")).ok().and_then(|t| mathlib_rev(&t)) else { return Ok(()) };
    let new = with_mathlib(&text, &rev);
    if new == text {
        return Ok(());
    }
    std::fs::write(&lakefile, new).map_err(|e| e.to_string())?;
    fetch_mathlib(root)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAKEFILE: &str = "name = \"w\"\n\n[[require]]\nname = \"leanings\"\npath = \"/x\"\n\n[[lean_lib]]\nname = \"Notes\"\n";

    #[test]
    fn lakefile_mathlib_round_trip() {
        assert!(!uses_mathlib(LAKEFILE));
        let on = with_mathlib(LAKEFILE, "v4.36.0");
        assert!(uses_mathlib(&on) && on.contains("rev = \"v4.36.0\"") && on.contains("name = \"leanings\""));
        assert_eq!(with_mathlib(&on, "v4.36.0"), on);
        let up = with_mathlib(&on, "v4.37.0");
        assert!(up.contains("rev = \"v4.37.0\"") && !up.contains("v4.36.0"));
        assert_eq!(without_mathlib(&on), LAKEFILE);
        assert_eq!(mathlib_rev("leanprover/lean4:v4.36.0\n").as_deref(), Some("v4.36.0"));
    }

    #[test]
    fn source_mathlib_modules() {
        let src = "import Leanings\n\nsentence s_a \"a\"\n";
        let mods = vec!["Mathlib.Data.Real.Basic".to_string(), "Mathlib.Order.Basic".to_string()];
        let on = source_with_modules(src, &mods);
        assert_eq!(on, "import Mathlib.Data.Real.Basic\nimport Mathlib.Order.Basic\nimport Leanings\n\nsentence s_a \"a\"\n");
        assert_eq!(imported_modules(&on), mods);
        assert_eq!(source_with_modules(&on, &mods), on);
        assert_eq!(source_with_modules(&on, &[]), src);
        assert_eq!(imported_modules("import Mathlibx\nimport Mathlib\n"), vec!["Mathlib"]);
    }
}
