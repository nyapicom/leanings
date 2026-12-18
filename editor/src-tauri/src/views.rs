//! 行に付けた HTML（ADR 0092）を、本体とは別のカスタムプロトコル（`leanings-view://`）で配信する（ADR 0114）。
//!
//! 本体に厳格な CSP（`script-src 'self'`）を入れると、`srcdoc` の iframe は親の CSP を継承するため
//! 行の HTML の中のインラインスクリプトが動かなくなる。独立したスキームで独自の CSP ヘッダを付けて返し、
//! かつ `sandbox="allow-scripts"`（`allow-same-origin` なし）で隔離することで、本体の強い CSP と
//! 行の HTML の動作を両立する。

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::http::{header, Response, StatusCode};

/// 行に付けた HTML の中で許すもの（views.ts の VIEW_CSP と揃える）。通信・外部の読み込みは禁止
pub(crate) const VIEW_CSP: &str =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:";

const MAX_ENTRIES: usize = 64;

#[derive(Default)]
struct Store {
    docs: HashMap<String, String>,
    order: VecDeque<String>,
}

static STORE: OnceLock<Mutex<Store>> = OnceLock::new();
static SEQ: AtomicU64 = AtomicU64::new(1);

fn store() -> &'static Mutex<Store> {
    STORE.get_or_init(|| Mutex::new(Store::default()))
}

/// HTML 文書を登録し、カスタムプロトコルの URL を返す（Windows の WebView2 は http://<scheme>.localhost/）
#[tauri::command]
pub fn register_view_frame(html: String) -> String {
    let key = format!("v{}", SEQ.fetch_add(1, Ordering::Relaxed));
    let mut s = store().lock().unwrap();
    s.docs.insert(key.clone(), html);
    s.order.push_back(key.clone());
    while s.order.len() > MAX_ENTRIES {
        if let Some(old) = s.order.pop_front() {
            s.docs.remove(&old);
        }
    }
    if cfg!(windows) {
        format!("http://leanings-view.localhost/{key}")
    } else {
        format!("leanings-view://localhost/{key}")
    }
}

/// `leanings-view://localhost/<key>` へのリクエストに応答する
pub(crate) fn handle_protocol(uri_path: &str) -> Response<Vec<u8>> {
    let key = uri_path.trim_start_matches('/');
    let html = store().lock().unwrap().docs.get(key).cloned();
    match html {
        Some(body) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .header(header::CONTENT_SECURITY_POLICY, VIEW_CSP)
            .header(header::CACHE_CONTROL, "no-store")
            .body(body.into_bytes())
            .unwrap(),
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .body(b"Not Found".to_vec())
            .unwrap(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registers_and_serves_with_csp_header() {
        let url = register_view_frame("<!doctype html><html><body>hi</body></html>".into());
        let prefix = if cfg!(windows) {
            "http://leanings-view.localhost/"
        } else {
            "leanings-view://localhost/"
        };
        let key = url.strip_prefix(prefix).unwrap();
        let res = handle_protocol(&format!("/{key}"));
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.headers().get(header::CONTENT_SECURITY_POLICY).unwrap(), VIEW_CSP);
        assert_eq!(res.headers().get(header::CONTENT_TYPE).unwrap(), "text/html; charset=utf-8");
        assert_eq!(String::from_utf8(res.into_body()).unwrap(), "<!doctype html><html><body>hi</body></html>");
        assert_eq!(handle_protocol("/missing-key").status(), StatusCode::NOT_FOUND);
    }
}
