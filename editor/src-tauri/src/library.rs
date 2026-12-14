//! Leanings のライブラリと Lean の用意（ADR 0066）。.app とワークスペースだけで動かす。
//!
//! - ライブラリ：開発中はリポジトリの `lean/`。配布した .app では、同梱した Leanings のソース
//!   （`Resources/leanings/`）をアプリのデータのフォルダに写し、そこを使う（.app の中は書けないので、Lake がそこでビルドする）。
//! - ワークスペースの `lakefile.toml` の `require leanings` の path は、開くたびに今のライブラリの場所に書き直す
//!   （別の Mac や、アプリを動かした後でも開けるように）。`lean-toolchain` もライブラリに合わせる。
//! - Lean 本体は elan で入れる。elan はワークスペースの `lean-toolchain` の版を、初めて使うときに自分で取ってくる。

use crate::env::lake_path;
use crate::i18n::tr;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::{AppHandle, Manager};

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
        return Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lean").canonicalize().map_err(|e| e.to_string());
    }
    let src = app.path().resource_dir().map_err(|e| e.to_string())?.join("leanings");
    let dst = app.path().app_data_dir().map_err(|e| e.to_string())?.join("leanings");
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

/// ワークスペースを今のライブラリに向ける（ADR 0066）。Leanings を path で require しているワークスペースだけを書き直す
#[tauri::command]
pub fn fix_workspace(app: AppHandle, dir: String) -> Result<(), String> {
    let Some(root) = crate::lean::lake_root(&Path::new(&dir).join("_")) else { return Ok(()) };
    let lakefile = root.join("lakefile.toml");
    let Ok(text) = std::fs::read_to_string(&lakefile) else { return Ok(()) };
    let lib = library_dir(&app)?;
    if root == lib {
        return Ok(());
    }
    let Some(new) = repoint_lakefile(&text, &lib) else { return Ok(()) };
    write_if_changed(&lakefile, new.as_bytes())?;
    let manifest = root.join("lake-manifest.json");
    if let Some(m) = std::fs::read_to_string(&manifest).ok().and_then(|t| repoint_manifest(&t, &lib)) {
        write_if_changed(&manifest, m.as_bytes())?;
    }
    if let Ok(tc) = std::fs::read(lib.join("lean-toolchain")) {
        write_if_changed(&root.join("lean-toolchain"), &tc)?;
    }
    Ok(())
}

/// Lean を用意する：elan があるか確かめ、ワークスペースの版の Lean がなければ取ってこさせる（初回は数分）。
/// elan がなければ `NO_ELAN` を返す
#[tauri::command]
pub async fn prepare_lean(dir: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let lake = lake_path();
        if !lake.is_absolute() && crate::env::which("lake", &crate::env::full_path()).is_none() {
            return Err("NO_ELAN".to_string());
        }
        let root = crate::lean::lake_root(&Path::new(&dir).join("_")).unwrap_or_else(|| PathBuf::from(&dir));
        let out = Command::new(&lake)
            .arg("--version")
            .current_dir(&root)
            .env("PATH", crate::env::full_path())
            .stdin(Stdio::null())
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            // Lean の版が変わっていたら Mathlib も合わせる（ADR 0069）
            crate::mathlib::follow_toolchain(&root)
        } else {
            Err(tr(
                &format!("Lean を用意できない：{}", String::from_utf8_lossy(&out.stderr).trim()),
                &format!("Cannot set up Lean: {}", String::from_utf8_lossy(&out.stderr).trim()),
            ))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// elan（Lean の版を管理する道具）を入れる。公式の elan-init.sh を取ってきて動かす（~/.elan に入る）
#[tauri::command]
pub async fn install_elan() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let out = Command::new("/bin/sh")
            .args([
                "-c",
                "curl -sSfL https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh | sh -s -- -y --default-toolchain none",
            ])
            .env("PATH", crate::env::full_path())
            .stdin(Stdio::null())
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err(tr(
                &format!("elan を入れられない：{}", String::from_utf8_lossy(&out.stderr).trim()),
                &format!("Cannot install elan: {}", String::from_utf8_lossy(&out.stderr).trim()),
            ))
        }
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
}
