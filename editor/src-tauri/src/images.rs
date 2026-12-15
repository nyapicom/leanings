//! 行に付けた画像（ADR 0098）：`<dir>/.leanings/images/<文の ID>-<時刻>.<拡張子>`。
//! 正本（Lean）には書かない。行に付けた HTML（ADR 0092）と同じく表示の層の付けもの。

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
    Path::new(dir).join(".leanings").join("images")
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

fn new_name(dir: &str, id: &str, ext: &str) -> Result<(String, PathBuf), String> {
    let ext = ext.to_ascii_lowercase();
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_millis();
    let d = images_dir(dir);
    // 同じミリ秒に続けて付けても重ならないようにずらす
    for k in 0..1000u128 {
        let name = format!("{id}-{}.{ext}", ms + k);
        if id_of(&name).is_none() {
            return Err(format!("bad image: {name}"));
        }
        let p = d.join(&name);
        if !p.exists() {
            return Ok((name, p));
        }
    }
    Err("no name".into())
}

/// 行に画像を付ける（data は base64）。付けたファイル名を返す
#[tauri::command]
pub fn add_image(dir: String, id: String, ext: String, data: String) -> Result<String, String> {
    let bytes = b64_decode(&data)?;
    let (name, p) = new_name(&dir, &id, &ext)?;
    std::fs::create_dir_all(images_dir(&dir)).map_err(|e| e.to_string())?;
    std::fs::write(&p, bytes).map_err(|e| e.to_string())?;
    Ok(name)
}

/// 行にファイル（Finder から落としたもの）の画像を写して付ける。画像でなければ Ok(None)
#[tauri::command]
pub fn add_image_file(dir: String, id: String, path: String) -> Result<Option<String>, String> {
    let src = Path::new(&path);
    let Some(ext) = src.extension().map(|x| x.to_string_lossy().to_ascii_lowercase()) else { return Ok(None) };
    if !EXTS.contains(&ext.as_str()) {
        return Ok(None);
    }
    let (name, p) = new_name(&dir, &id, &ext)?;
    std::fs::create_dir_all(images_dir(&dir)).map_err(|e| e.to_string())?;
    std::fs::copy(src, &p).map_err(|e| e.to_string())?;
    Ok(Some(name))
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
        let a = add_image(dir.clone(), "s_a".into(), "PNG".into(), b64_encode(b"x")).unwrap();
        let b = add_image(dir.clone(), "s_a".into(), "png".into(), b64_encode(b"y")).unwrap();
        assert_ne!(a, b);
        let xs = list_images(dir.clone());
        assert_eq!(xs.iter().map(|x| x.1.clone()).collect::<Vec<_>>(), vec![a.clone(), b]);
        assert_eq!(xs[0].2, "data:image/png;base64,eA==");
        assert!(add_image(dir.clone(), "../x".into(), "png".into(), String::new()).is_err());
        remove_image(dir.clone(), a).unwrap();
        assert_eq!(list_images(dir).len(), 1);
        let _ = std::fs::remove_dir_all(&d);
    }
}
