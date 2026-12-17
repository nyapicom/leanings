//! 表示の言語（ADR 0060）。画面が起動時に `set_lang` で知らせる。画面に出るエラーの文言をこれで選ぶ。

use std::sync::atomic::{AtomicBool, Ordering};

static EN: AtomicBool = AtomicBool::new(false);

/// 英語で表示しているか
pub fn is_en() -> bool {
    EN.load(Ordering::Relaxed)
}

/// Lean 側へ環境変数 `LEANINGS_LANG` で渡す言語コード（ADR 0060）
pub fn lang_code() -> &'static str {
    if is_en() { "en" } else { "ja" }
}

/// 今の言語の文言
pub fn tr(ja: &str, en: &str) -> String {
    if EN.load(Ordering::Relaxed) { en } else { ja }.to_string()
}

/// 言語を変え、アプリのメニューの「設定…」の文言も変える
#[tauri::command]
pub fn set_lang(app: tauri::AppHandle, lang: String) {
    EN.store(lang == "en", Ordering::Relaxed);
    if let Some(menu) = app.menu() {
        if let Ok(items) = menu.items() {
            for it in items {
                if let tauri::menu::MenuItemKind::Submenu(sub) = it {
                    if let Some(tauri::menu::MenuItemKind::MenuItem(m)) = sub.get("settings") {
                        let _ = m.set_text(settings_label());
                    }
                }
            }
        }
    }
}

pub fn settings_label() -> String {
    tr("設定…", "Settings…")
}
