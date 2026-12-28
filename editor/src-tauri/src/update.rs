//! GitHub Releases から新しい版を確認する（ADR 0145）。
//! オフラインや通信失敗時はアプリの利用を妨げず、起動時チェックは無音で無視する。

use crate::env::{apply_network_env, no_window};
use crate::i18n::tr;
use crate::urls::validate_http_url;
use serde::{Deserialize, Serialize};
use std::process::{Command, Stdio};

const RELEASES_API: &str = "https://api.github.com/repos/nyapicom/leanings/releases/latest";
const RELEASES_PAGE: &str = "https://github.com/nyapicom/leanings/releases/latest";

/// 更新確認の結果
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// 実行中のアプリの版（例: `0.4.5`）
    pub current: String,
    /// GitHub Releases の最新の版（例: `v0.4.5`）
    pub latest: String,
    /// `latest` が `current` より新しいか
    pub has_update: bool,
    /// リリースページの URL
    pub release_url: String,
    /// 今の OS に合う配布物の直接ダウンロード URL（見つからなければ None）
    pub download_url: Option<String>,
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct GhRelease {
    tag_name: String,
    html_url: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct SemVer {
    major: u64,
    minor: u64,
    patch: u64,
    pre: Option<String>,
}

fn parse_semver(raw: &str) -> Option<SemVer> {
    let s = raw.trim().strip_prefix('v').or_else(|| raw.trim().strip_prefix('V')).unwrap_or(raw.trim());
    let (core, pre) = match s.split_once('-') {
        Some((c, p)) => (c, Some(p.split('+').next().unwrap_or(p).to_string())),
        None => (s.split('+').next().unwrap_or(s), None),
    };
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some(SemVer { major, minor, patch, pre })
}

/// `latest` が `current` より新しい版なら true（プレリリース版は同じ番号の正式版より古い扱い）
pub(crate) fn is_newer(current: &str, latest: &str) -> bool {
    let (Some(c), Some(l)) = (parse_semver(current), parse_semver(latest)) else {
        return false;
    };
    let cmp = (l.major, l.minor, l.patch).cmp(&(c.major, c.minor, c.patch));
    if cmp != std::cmp::Ordering::Equal {
        return cmp == std::cmp::Ordering::Greater;
    }
    match (&c.pre, &l.pre) {
        (Some(_), None) => true,
        (None, Some(_)) => false,
        (Some(cp), Some(lp)) => lp > cp,
        (None, None) => false,
    }
}

fn pick_download_url(assets: &[GhAsset], is_windows: bool) -> Option<String> {
    let matched = if is_windows {
        assets.iter().find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
    } else {
        assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with("-macos-universal.zip"))
            .or_else(|| assets.iter().find(|a| a.name.to_ascii_lowercase().ends_with(".zip")))
    };
    matched
        .and_then(|a| validate_http_url(&a.browser_download_url).ok())
        .map(str::to_string)
}

pub(crate) fn parse_release_json(current: &str, body: &str, is_windows: bool) -> Result<UpdateInfo, String> {
    let rel: GhRelease = serde_json::from_str(body)
        .map_err(|_| tr("更新情報の読み取りに失敗した", "Failed to read release information"))?;
    let latest = rel.tag_name.trim().to_string();
    if latest.is_empty() {
        return Err(tr("最新の版が見つからない", "Latest version not found"));
    }
    let release_url = rel
        .html_url
        .as_deref()
        .and_then(|u| validate_http_url(u).ok())
        .unwrap_or(RELEASES_PAGE)
        .to_string();
    let download_url = pick_download_url(&rel.assets, is_windows);
    Ok(UpdateInfo {
        current: current.to_string(),
        has_update: is_newer(current, &latest),
        latest,
        release_url,
        download_url,
    })
}

fn check_update_sync(current: &str) -> Result<UpdateInfo, String> {
    let mut cmd = Command::new("curl");
    no_window(&mut cmd);
    apply_network_env(&mut cmd);
    cmd.args([
        "-sSfL",
        "--max-time",
        "8",
        "--connect-timeout",
        "4",
        "-H",
        "Accept: application/vnd.github+json",
        "-A",
        &format!("Leanings/{current}"),
        "--",
        RELEASES_API,
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    let out = cmd
        .output()
        .map_err(|_| tr("更新の確認に失敗した（curl を起動できない）", "Failed to check for updates (could not run curl)"))?;
    if !out.status.success() {
        return Err(tr("更新を確認できなかった（通信状態を確認してください）", "Could not check for updates (check your network connection)"));
    }
    let body = String::from_utf8_lossy(&out.stdout);
    parse_release_json(current, &body, cfg!(windows))
}

/// 実行中のアプリのバージョンを返す
#[tauri::command]
pub fn app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

/// GitHub Releases の最新版を確認して返す
#[tauri::command]
pub async fn check_update(app: tauri::AppHandle) -> Result<UpdateInfo, String> {
    let current = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || check_update_sync(&current))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_newer_compares_semver_and_prerelease() {
        assert!(is_newer("0.4.4", "v0.4.5"));
        assert!(is_newer("0.4.9", "v0.4.10"));
        assert!(is_newer("0.4.5", "v0.5.0"));
        assert!(is_newer("0.5.0-beta.1", "v0.5.0"));
        assert!(!is_newer("0.4.5", "v0.4.5"));
        assert!(!is_newer("0.5.0", "v0.4.5"));
        assert!(!is_newer("0.5.0", "v0.5.0-beta.1"));
        assert!(!is_newer("0.4.5", "nightly"));
    }

    #[test]
    fn parse_release_json_picks_platform_asset() {
        let json = r#"{
          "tag_name": "v0.4.5",
          "html_url": "https://github.com/nyapicom/leanings/releases/tag/v0.4.5",
          "assets": [
            { "name": "Leanings-v0.4.5-macOS-universal.zip", "browser_download_url": "https://github.com/nyapicom/leanings/releases/download/v0.4.5/Leanings-v0.4.5-macOS-universal.zip" },
            { "name": "Leanings_0.4.5_x64-setup.exe", "browser_download_url": "https://github.com/nyapicom/leanings/releases/download/v0.4.5/Leanings_0.4.5_x64-setup.exe" }
          ]
        }"#;
        let mac = parse_release_json("0.4.4", json, false).unwrap();
        assert!(mac.has_update);
        assert_eq!(mac.latest, "v0.4.5");
        assert!(mac.download_url.unwrap().ends_with("-macOS-universal.zip"));

        let win = parse_release_json("0.4.5", json, true).unwrap();
        assert!(!win.has_update);
        assert!(win.download_url.unwrap().ends_with(".exe"));
    }
}
