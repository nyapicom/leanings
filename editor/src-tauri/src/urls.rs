//! 文に付けた外部 URL のメタデータ取得（`<title>`・OGP）と既定ブラウザで開くコマンド（ADR 0137）。

use crate::env::no_window;
use crate::i18n::tr;
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::process::{Command, Stdio};

/// HTML の先頭から読む最大バイト数（YouTube 等の大きな `<head>` やストリーミング SSR をカバーしつつ上限を設ける）
const MAX_READ_BYTES: usize = 2 * 1024 * 1024;
/// oEmbed JSON の読み込み上限
const MAX_OEMBED_BYTES: u64 = 65_536;
const USER_AGENT: &str = "Mozilla/5.0 (compatible; Leanings/1.0)";

/// URL から取得したページ概要（表示の層と既定タイトルに使う）
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UrlMeta {
    pub url: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub site_name: Option<String>,
}

/// `http://` / `https://` のみ許可する（制御文字や空白を含む入力は拒否）
pub(crate) fn validate_http_url(raw: &str) -> Result<&str, String> {
    let u = raw.trim();
    let lower = u.to_ascii_lowercase();
    let rest = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))
        .ok_or_else(|| tr("http:// または https:// の URL だけ使える", "Only http:// or https:// URLs are supported"))?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() || u.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(tr("URL の形が正しくない", "Invalid URL"));
    }
    Ok(u)
}

/// 外部 URL を既定のブラウザで開く（http / https のみ許可）
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    let u = validate_http_url(&url)?.to_string();
    crate::workspace::open_path(u)
}

/// 外部 URL の HTML からタイトル・OGP（description / site_name）を取得する
#[tauri::command]
pub async fn fetch_url_meta(url: String) -> Result<UrlMeta, String> {
    let u = validate_http_url(&url)?.to_string();
    tauri::async_runtime::spawn_blocking(move || fetch_url_meta_sync(&u))
        .await
        .map_err(|e| e.to_string())?
}

fn is_binary_prefix(buf: &[u8]) -> bool {
    buf.starts_with(b"%PDF-") || buf.iter().take(512).any(|&b| b == 0)
}

/// ストリームから最大 `MAX_READ_BYTES` まで読む（先頭でバイナリと分かったら即打ち切る）
fn read_html_prefix(mut reader: impl Read) -> Vec<u8> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 16_384];
    let mut checked_binary = false;
    while buf.len() < MAX_READ_BYTES {
        let remain = MAX_READ_BYTES - buf.len();
        let to_read = remain.min(chunk.len());
        match reader.read(&mut chunk[..to_read]) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if !checked_binary && buf.len() >= 512 {
                    checked_binary = true;
                    if is_binary_prefix(&buf) {
                        return Vec::new();
                    }
                }
            }
            Err(_) => break,
        }
    }
    if is_binary_prefix(&buf) {
        return Vec::new();
    }
    buf
}

fn fetch_url_meta_sync(url: &str) -> Result<UrlMeta, String> {
    let mut cmd = Command::new("curl");
    no_window(&mut cmd);
    cmd.args([
        "-sSL",
        "--max-time",
        "8",
        "--connect-timeout",
        "4",
        "--max-redirs",
        "5",
        "--compressed",
        "-A",
        USER_AGENT,
        "-H",
        "Accept: text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "-H",
        "Accept-Language: ja,en;q=0.8",
        "--",
        url,
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::null());

    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let buf = match child.stdout.take() {
        Some(out) => read_html_prefix(out),
        None => Vec::new(),
    };
    let _ = child.kill();
    let _ = child.wait();

    let mut meta = if buf.is_empty() {
        UrlMeta {
            url: url.to_string(),
            ..Default::default()
        }
    } else {
        let html = String::from_utf8_lossy(&buf);
        parse_html_meta(url, &html)
    };

    // YouTube は /embed や同意画面・巨大 HTML で HTML メタが取れないことがあるため oEmbed へフォールバックする
    if is_youtube_host(url) && needs_youtube_oembed(&meta) {
        if let Some(oe) = fetch_youtube_oembed(url) {
            if let Some(title) = oe.title.as_deref().and_then(|s| clean_text(s, 200)) {
                meta.title = Some(title);
            }
            if meta.site_name.is_none() {
                meta.site_name = oe.provider_name.as_deref().and_then(|s| clean_text(s, 100));
            }
            if meta.description.is_none() {
                meta.description = oe.author_name.as_deref().and_then(|s| clean_text(s, 400));
            }
        }
    }

    Ok(meta)
}

#[derive(Debug, Deserialize)]
struct YoutubeOEmbed {
    title: Option<String>,
    author_name: Option<String>,
    provider_name: Option<String>,
}

fn url_host_lower(url: &str) -> Option<String> {
    let lower = url.trim().to_ascii_lowercase();
    let rest = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = authority.split(':').next()?;
    if host.is_empty() {
        None
    } else {
        Some(host.to_string())
    }
}

pub(crate) fn is_youtube_host(url: &str) -> bool {
    let Some(host) = url_host_lower(url) else {
        return false;
    };
    host == "youtu.be" || host == "youtube.com" || host.ends_with(".youtube.com")
}

fn needs_youtube_oembed(meta: &UrlMeta) -> bool {
    match meta.title.as_deref() {
        None => true,
        Some(t) => {
            let lower = t.trim().to_ascii_lowercase();
            lower.is_empty()
                || lower == "youtube"
                || lower.starts_with("before you continue to youtube")
        }
    }
}

/// YouTube の `/embed/<id>` は oEmbed が 404 を返すため `watch?v=<id>` に正規化する
pub(crate) fn youtube_oembed_target(url: &str) -> String {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    let after_scheme = if lower.starts_with("https://") {
        &trimmed[8..]
    } else if lower.starts_with("http://") {
        &trimmed[7..]
    } else {
        return trimmed.to_string();
    };
    if let Some(slash) = after_scheme.find('/') {
        let path = &after_scheme[slash..];
        let path_lower = path.to_ascii_lowercase();
        if path_lower.starts_with("/embed/") {
            let id = path[7..].split(['/', '?', '#']).next().unwrap_or("");
            if !id.is_empty() {
                return format!("https://www.youtube.com/watch?v={id}");
            }
        }
    }
    trimmed.to_string()
}

fn parse_youtube_oembed(bytes: &[u8]) -> Option<YoutubeOEmbed> {
    serde_json::from_slice::<YoutubeOEmbed>(bytes).ok()
}

fn fetch_youtube_oembed(url: &str) -> Option<YoutubeOEmbed> {
    let target = youtube_oembed_target(url);
    let url_param = format!("url={target}");
    let mut cmd = Command::new("curl");
    no_window(&mut cmd);
    cmd.args([
        "-fsSL",
        "--max-time",
        "6",
        "--connect-timeout",
        "4",
        "--get",
        "--data-urlencode",
        &url_param,
        "--data-urlencode",
        "format=json",
        "-A",
        USER_AGENT,
        "--",
        "https://www.youtube.com/oembed",
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::null());

    let mut child = cmd.spawn().ok()?;
    let mut buf = Vec::new();
    if let Some(out) = child.stdout.take() {
        let _ = out.take(MAX_OEMBED_BYTES).read_to_end(&mut buf);
    }
    let _ = child.kill();
    let _ = child.wait();
    if buf.is_empty() {
        return None;
    }
    parse_youtube_oembed(&buf)
}

/// 空白・改行を単一スペースに整え、長すぎる文字列を切る
fn clean_text(raw: &str, max_chars: usize) -> Option<String> {
    let decoded = decode_entities(raw);
    let mut out = String::new();
    let mut prev_ws = true;
    for ch in decoded.chars() {
        if ch.is_whitespace() || ch.is_control() {
            if !prev_ws {
                out.push(' ');
                prev_ws = true;
            }
        } else {
            out.push(ch);
            prev_ws = false;
        }
    }
    let trimmed = out.trim();
    if trimmed.is_empty() {
        return None;
    }
    let count = trimmed.chars().count();
    if count > max_chars {
        let mut s: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
        s.push('…');
        Some(s)
    } else {
        Some(trimmed.to_string())
    }
}

/// 代表的な HTML 文字実体参照・数値文字参照を復号する
fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        rest = &rest[amp + 1..];
        let Some(semi) = rest.find(';').filter(|&i| i > 0 && i <= 12) else {
            out.push('&');
            continue;
        };
        let ent = &rest[..semi];
        let decoded = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            _ if ent.starts_with("#x") || ent.starts_with("#X") => {
                u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32)
            }
            _ if ent.starts_with('#') => ent[1..].parse::<u32>().ok().and_then(char::from_u32),
            _ => None,
        };
        if let Some(ch) = decoded {
            out.push(ch);
            rest = &rest[semi + 1..];
        } else {
            out.push('&');
        }
    }
    out.push_str(rest);
    out
}

/// ASCII 小文字で部分一致を探す
fn find_ascii_ci(haystack: &str, needle: &str) -> Option<usize> {
    let h = haystack.as_bytes();
    let n = needle.as_bytes();
    if n.is_empty() || n.len() > h.len() {
        return None;
    }
    h.windows(n.len()).position(|w| w.eq_ignore_ascii_case(n))
}

/// HTML タグの属性一覧（属性名は小文字）を取り出す
fn parse_attrs(tag_body: &str) -> Vec<(String, String)> {
    let bytes = tag_body.as_bytes();
    let mut i = 0;
    let mut attrs = Vec::new();
    while i < bytes.len() {
        while i < bytes.len() && (bytes[i].is_ascii_whitespace() || bytes[i] == b'/') {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let name_start = i;
        while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'=' && bytes[i] != b'/' && bytes[i] != b'>' {
            i += 1;
        }
        let name = tag_body[name_start..i].to_ascii_lowercase();
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            if !name.is_empty() {
                attrs.push((name, String::new()));
            }
            continue;
        }
        i += 1; // '='
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let val = if bytes[i] == b'"' || bytes[i] == b'\'' {
            let q = bytes[i];
            i += 1;
            let start = i;
            while i < bytes.len() && bytes[i] != q {
                i += 1;
            }
            let v = tag_body[start..i].to_string();
            if i < bytes.len() {
                i += 1;
            }
            v
        } else {
            let start = i;
            while i < bytes.len() && !bytes[i].is_ascii_whitespace() && bytes[i] != b'>' {
                i += 1;
            }
            tag_body[start..i].to_string()
        };
        if !name.is_empty() {
            attrs.push((name, val));
        }
    }
    attrs
}

/// HTML の `<title>` と `<meta>`（OGP / Twitter / description）からメタデータを抽出する
pub(crate) fn parse_html_meta(url: &str, html: &str) -> UrlMeta {
    let mut og_title: Option<String> = None;
    let mut tw_title: Option<String> = None;
    let mut meta_title: Option<String> = None;
    let mut html_title: Option<String> = None;
    let mut og_desc: Option<String> = None;
    let mut tw_desc: Option<String> = None;
    let mut meta_desc: Option<String> = None;
    let mut site_name: Option<String> = None;

    let bytes = html.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let Some(rel) = html[i..].find('<') else {
            break;
        };
        i += rel;
        // コメントを飛ばす
        if html[i..].starts_with("<!--") {
            match html[i + 4..].find("-->") {
                Some(end) => {
                    i += 4 + end + 3;
                    continue;
                }
                None => break,
            }
        }
        // タグ名を読む
        let mut j = i + 1;
        while j < bytes.len() && bytes[j].is_ascii_whitespace() {
            j += 1;
        }
        let name_start = j;
        while j < bytes.len() && (bytes[j].is_ascii_alphanumeric() || bytes[j] == b'-' || bytes[j] == b'!' || bytes[j] == b'/') {
            j += 1;
        }
        let tag_name = html[name_start..j].to_ascii_lowercase();

        // タグの終わり `>` を探す（クォート内の `>` を避ける）
        let mut k = j;
        let mut quote: Option<u8> = None;
        while k < bytes.len() {
            let b = bytes[k];
            if let Some(q) = quote {
                if b == q {
                    quote = None;
                }
            } else if b == b'"' || b == b'\'' {
                quote = Some(b);
            } else if b == b'>' {
                break;
            }
            k += 1;
        }
        if k >= bytes.len() {
            break;
        }
        let tag_body = &html[j..k];
        let self_closing = tag_body.trim_end().ends_with('/');
        i = k + 1;

        match tag_name.as_str() {
            "script" | "style" | "noscript" | "svg" | "template" => {
                if !self_closing {
                    let close = format!("</{tag_name}");
                    if let Some(pos) = find_ascii_ci(&html[i..], &close) {
                        i += pos + close.len();
                        if let Some(gt) = html[i..].find('>') {
                            i += gt + 1;
                        }
                    }
                }
            }
            "title" => {
                if html_title.is_none() {
                    if let Some(pos) = find_ascii_ci(&html[i..], "</title") {
                        html_title = clean_text(&html[i..i + pos], 200);
                        i += pos;
                    }
                }
            }
            "meta" => {
                let attrs = parse_attrs(tag_body);
                let get = |key: &str| attrs.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str());
                let Some(content) = get("content") else {
                    continue;
                };
                let prop = get("property").or_else(|| get("name")).unwrap_or("").to_ascii_lowercase();
                match prop.as_str() {
                    "og:title" => {
                        if og_title.is_none() {
                            og_title = clean_text(content, 200);
                        }
                    }
                    "twitter:title" => {
                        if tw_title.is_none() {
                            tw_title = clean_text(content, 200);
                        }
                    }
                    "title" => {
                        if meta_title.is_none() {
                            meta_title = clean_text(content, 200);
                        }
                    }
                    "og:description" => {
                        if og_desc.is_none() {
                            og_desc = clean_text(content, 400);
                        }
                    }
                    "twitter:description" => {
                        if tw_desc.is_none() {
                            tw_desc = clean_text(content, 400);
                        }
                    }
                    "description" => {
                        if meta_desc.is_none() {
                            meta_desc = clean_text(content, 400);
                        }
                    }
                    "og:site_name" => {
                        if site_name.is_none() {
                            site_name = clean_text(content, 100);
                        }
                    }
                    _ => {}
                }
            }
            "/head" => {
                // `<head>` 内でタイトルが見つかっていればここで打ち切る。
                // YouTube チャンネルページやストリーミング SSR のように `<body>` にメタデータが出る場合のみ続行する。
                if og_title.is_some() || tw_title.is_some() || meta_title.is_some() || html_title.is_some() {
                    break;
                }
            }
            _ => {}
        }
    }

    UrlMeta {
        url: url.to_string(),
        title: og_title.or(tw_title).or(meta_title).or(html_title),
        description: og_desc.or(tw_desc).or(meta_desc),
        site_name,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_http_urls() {
        assert_eq!(validate_http_url("https://example.com/a?b=1#c").unwrap(), "https://example.com/a?b=1#c");
        assert_eq!(validate_http_url("  http://lean-lang.org  ").unwrap(), "http://lean-lang.org");
        assert!(validate_http_url("file:///etc/passwd").is_err());
        assert!(validate_http_url("javascript:alert(1)").is_err());
        assert!(validate_http_url("https://").is_err());
        assert!(validate_http_url("https://example.com/a b").is_err());
    }

    #[test]
    fn parses_ogp_and_fallback_title() {
        let html = r#"<!doctype html>
<html><head>
  <title>Fallback &amp; Title</title>
  <meta content="OG &quot;Title&quot; &#x2014; 日本語" property="og:title">
  <meta name='description' content='Meta desc'>
  <meta property="og:description" content="Line 1
    Line 2 &lt;ok&gt;">
  <meta property="og:site_name" content="Example Site">
</head><body><title>Ignored</title></body></html>"#;
        let m = parse_html_meta("https://example.com", html);
        assert_eq!(m.title.as_deref(), Some("OG \"Title\" — 日本語"));
        assert_eq!(m.description.as_deref(), Some("Line 1 Line 2 <ok>"));
        assert_eq!(m.site_name.as_deref(), Some("Example Site"));
    }

    #[test]
    fn ignores_script_and_comments() {
        let html = r#"<html><head>
  <!-- <title>Commented</title> -->
  <script>var s = "<title>FromScript</title>";</script>
  <title>  Real   Title &#39;ok&#39; </title>
  <meta name="description" content="Plain description">
</head></html>"#;
        let m = parse_html_meta("https://example.com", html);
        assert_eq!(m.title.as_deref(), Some("Real Title 'ok'"));
        assert_eq!(m.description.as_deref(), Some("Plain description"));
    }

    #[test]
    fn parses_streaming_metadata_after_head_and_skips_svg_title() {
        let html = r#"<html><head><link rel="manifest" href="/m.json"></head><body>
  <svg viewBox="0 0 10 10"><title>Icon</title></svg>
  <svg viewBox="0 0 10 10" />
  <title>Channel - YouTube</title>
  <meta property="og:title" content="Channel">
  <meta property="og:description" content="Official channel">
  <meta property="og:site_name" content="YouTube">
</body></html>"#;
        let m = parse_html_meta("https://www.youtube.com/@Channel", html);
        assert_eq!(m.title.as_deref(), Some("Channel"));
        assert_eq!(m.description.as_deref(), Some("Official channel"));
        assert_eq!(m.site_name.as_deref(), Some("YouTube"));
    }

    #[test]
    fn detects_youtube_hosts_and_oembed_target() {
        assert!(is_youtube_host("https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
        assert!(is_youtube_host("https://youtu.be/dQw4w9WgXcQ?si=1"));
        assert!(is_youtube_host("https://m.youtube.com/watch?v=dQw4w9WgXcQ"));
        assert!(is_youtube_host("https://music.youtube.com/watch?v=dQw4w9WgXcQ"));
        assert!(!is_youtube_host("https://notyoutube.com/watch?v=1"));

        assert_eq!(
            youtube_oembed_target("https://www.youtube.com/embed/dQw4w9WgXcQ?si=abc"),
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        );
        assert_eq!(
            youtube_oembed_target("https://youtu.be/dQw4w9WgXcQ"),
            "https://youtu.be/dQw4w9WgXcQ"
        );
        let oe = parse_youtube_oembed(
            br#"{"title":"Sample Video","author_name":"Author","provider_name":"YouTube"}"#,
        )
        .unwrap();
        assert_eq!(oe.title.as_deref(), Some("Sample Video"));
        assert_eq!(oe.author_name.as_deref(), Some("Author"));
        assert_eq!(oe.provider_name.as_deref(), Some("YouTube"));
    }

    #[test]
    #[ignore]
    fn fetch_youtube_real() {
        for url in [
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtu.be/dQw4w9WgXcQ",
            "https://www.youtube.com/embed/dQw4w9WgXcQ",
            "https://www.youtube.com/@YouTube",
            "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
        ] {
            let meta = fetch_url_meta_sync(url).unwrap();
            eprintln!("{url} => {:?}", meta);
            assert!(meta.title.as_deref().is_some_and(|t| !t.is_empty()), "title missing for {url}");
        }
    }
}
