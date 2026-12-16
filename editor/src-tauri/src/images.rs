//! 行に付けた画像（ADR 0098）：`<dir>/images/<文の ID>-<時刻>.<拡張子>`（ADR 0109。前は `.leanings/images`）。
//! 正本（Lean）には書かない。行に付けた HTML（ADR 0092）と同じく文の ID で付く付けもの。名前は画面が決め、
//! 取り消しで外した画像を書き直すときも同じ名前で書く。

use std::path::{Path, PathBuf};

const EXTS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "svg"];

fn mime(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "image/svg+xml",
    }
}

fn images_dir(dir: &str) -> PathBuf {
    crate::workspace::attach_dir(dir, "images")
}

/// ファイル名（`<ID>-<時刻>.<拡張子>`）を確かめて、文の ID を返す。パスを外へ出さない
fn id_of(name: &str) -> Option<&str> {
    let (stem, ext) = name.rsplit_once('.')?;
    let (id, stamp) = stem.rsplit_once('-')?;
    let ok = !id.is_empty()
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        && !stamp.is_empty()
        && stamp.chars().all(|c| c.is_ascii_digit())
        && EXTS.contains(&ext);
    ok.then_some(id)
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn b64_encode(data: &[u8]) -> String {
    let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                s.push(B64[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                s.push('=');
            }
        }
    }
    s
}

fn b64_decode(s: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(s.len() / 4 * 3);
    let (mut acc, mut bits) = (0u32, 0);
    for b in s.bytes().filter(|b| !b.is_ascii_whitespace() && *b != b'=') {
        let v = B64.iter().position(|&x| x == b).ok_or("bad base64")? as u32;
        acc = acc << 6 | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    Ok(out)
}

/// 付けた画像の一覧：（文の ID, ファイル名, data: の URL）。ファイル名の順（同じ文では付けた順）
#[tauri::command]
pub fn list_images(dir: String) -> Vec<(String, String, String)> {
    let mut out: Vec<(String, String, String)> = std::fs::read_dir(images_dir(&dir))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let id = id_of(&name)?.to_string();
            let ext = name.rsplit_once('.')?.1.to_string();
            let data = std::fs::read(e.path()).ok()?;
            Some((id, name, format!("data:{};base64,{}", mime(&ext), b64_encode(&data))))
        })
        .collect();
    out.sort_by(|a, b| a.1.cmp(&b.1));
    out
}

/// 行に画像を付ける（data は base64。name は `<文の ID>-<時刻>.<拡張子>`。あれば上書き）
#[tauri::command]
pub fn write_image(dir: String, name: String, data: String) -> Result<(), String> {
    if id_of(&name).is_none() {
        return Err(format!("bad image: {name}"));
    }
    let bytes = b64_decode(&data)?;
    std::fs::create_dir_all(images_dir(&dir)).map_err(|e| e.to_string())?;
    std::fs::write(images_dir(&dir).join(&name), bytes).map_err(|e| e.to_string())
}

/// 付けた画像を外す
#[tauri::command]
pub fn remove_image(dir: String, name: String) -> Result<(), String> {
    if id_of(&name).is_none() {
        return Err(format!("bad image: {name}"));
    }
    match std::fs::remove_file(images_dir(&dir).join(&name)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_round_trip() {
        for s in [&b""[..], b"a", b"ab", b"abc", b"abcd", &[0, 255, 128, 7, 9]] {
            assert_eq!(b64_decode(&b64_encode(s)).unwrap(), s);
        }
        assert_eq!(b64_encode(b"ab"), "YWI=");
    }

    #[test]
    fn names() {
        assert_eq!(id_of("s_ab1-123.png"), Some("s_ab1"));
        assert_eq!(id_of("../x-1.png"), None);
        assert_eq!(id_of("s-1.html"), None);
        let d = std::env::temp_dir().join(format!("leanings-img-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let dir = d.to_string_lossy().into_owned();
        // 前の置き場（.leanings/images）にあれば移して読む
        std::fs::create_dir_all(d.join(".leanings/images")).unwrap();
        std::fs::write(d.join(".leanings/images/s_a-1.png"), b"x").unwrap();
        write_image(dir.clone(), "s_a-2.png".into(), b64_encode(b"y")).unwrap();
        let xs = list_images(dir.clone());
        assert_eq!(xs.iter().map(|x| x.1.as_str()).collect::<Vec<_>>(), vec!["s_a-1.png", "s_a-2.png"]);
        assert_eq!(xs[0].2, "data:image/png;base64,eA==");
        assert!(d.join("images/s_a-1.png").is_file() && !d.join(".leanings/images").exists());
        assert!(write_image(dir.clone(), "../x-1.png".into(), String::new()).is_err());
        remove_image(dir.clone(), "s_a-1.png".into()).unwrap();
        assert_eq!(list_images(dir).len(), 1);
        let _ = std::fs::remove_dir_all(&d);
    }
}
