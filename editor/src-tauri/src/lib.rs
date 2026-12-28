//! Leanings エディタの Rust 側（ADR 0005）。
//!
//! - `lake serve`（Lean の言語サーバー）を起動し、画面との間で LSP のメッセージを中継する。
//! - 正本の Lean ファイルを読み書きする。
//!
//! `lsp.rs`（言語サーバー）・`workspace.rs`（文書とコマンドのファイル）・`lean.rs`（Lake と `lake env lean`）・
//! `ai.rs`（AI の CLI）・`env.rs`（外のプログラムを探す）・`library.rs`（Leanings のライブラリと Lean の用意）・`mathlib.rs`（ワークスペースの Mathlib）・`backup.rs`（バックアップ）に分ける。

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, RunEvent};

mod ai;
mod backup;
mod env;
mod i18n;
mod images;
mod lean;
mod library;
mod lsp;
mod mathlib;
mod update;
mod urls;
mod views;
mod watcher;
mod workspace;

/// 終了時の未保存フラッシュ待ちと後始末を1回だけ行うための状態
#[derive(Default)]
struct CloseState {
    requested: AtomicBool,
    finished: AtomicBool,
    exiting: AtomicBool,
}

/// 終了時の後始末（自動コミット・裏プロセスの停止）を行い、ウィンドウ／アプリを閉じる
fn complete_close(app: &AppHandle) {
    let state = app.state::<CloseState>();
    if state.finished.swap(true, Ordering::SeqCst) {
        return;
    }
    backup::on_close();
    ai::shutdown();
    app.state::<watcher::WatcherState>().shutdown();
    app.state::<lsp::AppState>().shutdown();
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.destroy();
    }
    if state.exiting.load(Ordering::SeqCst) {
        app.exit(0);
    }
}

/// 画面に未保存分の書き出しを依頼し、応答がない場合も最大 2 秒で確実に閉じる
fn request_close(app: &AppHandle, exiting: bool) {
    let state = app.state::<CloseState>();
    if exiting {
        state.exiting.store(true, Ordering::SeqCst);
    }
    if state.finished.load(Ordering::SeqCst) {
        return;
    }
    if app.get_webview_window("main").is_none() {
        complete_close(app);
        return;
    }
    if !state.requested.swap(true, Ordering::SeqCst) {
        let _ = app.emit("app-close-requested", ());
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(2));
            complete_close(&handle);
        });
    }
}

/// 画面側の未保存書き出しが終わった合図。後始末をして終了する
#[tauri::command]
fn finish_close(app: AppHandle) {
    complete_close(&app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(CloseState::default())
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
        // 窓を閉じるときに、未保存分を書き出してから自動コミットと裏プロセス停止を行う（ADR 0097）
        .on_window_event(|win, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = win.state::<CloseState>();
                if !state.finished.load(Ordering::SeqCst) {
                    api.prevent_close();
                    request_close(win.app_handle(), false);
                }
            }
        })
        .on_menu_event(|app, event| {
            if event.id() == "settings" {
                let _ = app.emit("open-settings", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            finish_close,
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
            urls::open_url,
            urls::fetch_url_meta,
            update::app_version,
            update::check_update,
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
            watcher::check_workspace_changes,
            i18n::set_lang
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { api, .. } = event {
            let state = app_handle.state::<CloseState>();
            if !state.finished.load(Ordering::SeqCst) {
                api.prevent_exit();
                request_close(app_handle, true);
            }
        }
    });
}
