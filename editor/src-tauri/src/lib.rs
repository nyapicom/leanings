//! Leanings エディタの Rust 側（ADR 0005）。
//!
//! - `lake serve`（Lean の言語サーバー）を起動し、画面との間で LSP のメッセージを中継する。
//! - 正本の Lean ファイルを読み書きする。
//!
//! `lsp.rs`（言語サーバー）・`workspace.rs`（文書とコマンドのファイル）・`lean.rs`（Lake と `lake env lean`）・
//! `ai.rs`（AI の CLI）・`env.rs`（外のプログラムを探す）・`library.rs`（Leanings のライブラリと Lean の用意）・`mathlib.rs`（ワークスペースの Mathlib）・`backup.rs`（バックアップ）に分ける。

use tauri::{Emitter, Manager};

mod ai;
mod backup;
mod env;
mod i18n;
mod images;
mod lean;
mod library;
mod lsp;
mod mathlib;
mod views;
mod watcher;
mod workspace;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(lsp::AppState::default())
        .manage(watcher::WatcherState::default())
        .register_uri_scheme_protocol("leanings-view", |_ctx, req| views::handle_protocol(req.uri().path()))
        .setup(|app| {
            // アプリのメニューに「設定…」（⌘, / Ctrl+,）を足す（ADR 0025）。押されたら画面に知らせる
            let handle = app.handle();
            let menu = tauri::menu::Menu::default(handle)?;
            if let Some(tauri::menu::MenuItemKind::Submenu(first_menu)) = menu.items()?.into_iter().next() {
                let settings = tauri::menu::MenuItem::with_id(handle, "settings", i18n::settings_label(), true, Some("CmdOrCtrl+,"))?;
                #[cfg(target_os = "macos")]
                {
                    first_menu.insert(&settings, 2)?;
                    first_menu.insert(&tauri::menu::PredefinedMenuItem::separator(handle)?, 3)?;
                }
                #[cfg(not(target_os = "macos"))]
                {
                    first_menu.prepend(&tauri::menu::PredefinedMenuItem::separator(handle)?)?;
                    first_menu.prepend(&settings)?;
                }
            }
            app.set_menu(menu)?;
            Ok(())
        })
        // 窓を閉じるときに、自動コミットのワークスペースをコミットし、裏のプロセス（LSP・AI）を止める（ADR 0097）
        .on_window_event(|win, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                backup::on_close();
                ai::shutdown();
                win.state::<watcher::WatcherState>().shutdown();
                win.state::<lsp::AppState>().shutdown();
            }
        })
        .on_menu_event(|app, event| {
            if event.id() == "settings" {
                let _ = app.emit("open-settings", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            workspace::default_doc_path,
            lean::doc_root,
            workspace::list_docs,
            workspace::create_doc,
            workspace::create_workspace,
            workspace::guide_workspace,
            workspace::restore_welcome,
            workspace::new_doc_path,
            workspace::read_file,
            workspace::write_file,
            lsp::lsp_start,
            lsp::lsp_send,
            ai::ai_detect,
            ai::ai_run,
            ai::ai_cancel,
            lean::lean_check,
            workspace::list_commands,
            workspace::create_command,
            workspace::list_views,
            workspace::write_view,
            views::register_view_frame,
            images::list_images,
            images::write_image,
            images::remove_image,
            workspace::open_path,
            library::fix_workspace,
            library::prepare_lean,
            library::install_elan,
            mathlib::workspace_mathlib,
            mathlib::set_mathlib,
            mathlib::mathlib_modules,
            mathlib::set_mathlib_modules,
            backup::backup_open,
            backup::set_backup_mode,
            backup::git_ready,
            backup::list_backups,
            backup::restore_backup,
            backup::git_autocommit,
            watcher::watch_workspace,
            i18n::set_lang
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
