# ADR 0132: Windows 対応と GitHub Actions での Windows ビルド

状態：採用（2026-12-18）

## 背景

これまでエディタの配布と CI は macOS のみを対象としており、Tauri 設定（`dev-runner.sh`・`targets: ["app"]`）、Rust 側のコマンド探索・`elan` 導入・ファイルを開く処理・カスタムプロトコル URL、フロントエンド側のパス区切り・`file://` URI 変換が macOS / Unix 前提になっていた。

## 決定

1. **Tauri 設定を OS 別に分離する**：共通設定を `tauri.conf.json` に残し、`dev-runner.sh` と `targets: ["app"]` を `tauri.macos.conf.json` へ移す。Windows 用に `tauri.windows.conf.json`（NSIS・`installMode: "currentUser"`）を追加し、CSP の `frame-src` に `http://leanings-view.localhost` を加える。
2. **Rust 側の Windows 対応**：`env.rs` で `USERPROFILE`・`std::env::split_paths`・`.exe`/`.cmd` 解決・`CREATE_NO_WINDOW`・`\\?\` UNC 接頭辞除去を導入し、`lsp.rs`・`lean.rs`・`library.rs`（PowerShell による `elan-init.ps1` 導入）・`workspace.rs`（`cmd /C start`）・`ai.rs`（`COMSPEC /C`）・`backup.rs`（`xcode-select` の macOS 限定）・`views.rs`（`http://leanings-view.localhost/`）・`lib.rs`（設定メニュー）を OS 分岐する。
3. **フロントエンド側の Windows パス対応**：`util.ts` に `normalizePath`・`samePath`・`dirName`・`joinPath` を用意し、`lsp.ts`（`file:///C:/...` とドライブレター揺らぎ照合）・`workspace.ts`・`useWorkspace.ts`・`Settings.tsx` で `\` / `/` 両対応にする。
4. **GitHub Actions**：`ci.yml` の Rust テストを `macos-latest` と `windows-latest` のマトリクスにし、`release.yml` に Windows NSIS インストーラ（`Leanings-*-Windows-x64-setup.exe`）のビルドと `publish` 集約ジョブを追加する。

## 結果

- `v*` タグ（または手動実行）で macOS Universal `.zip` と Windows x64 NSIS インストーラの両方を GitHub Actions でビルド・リリースできる。
- 未署名のため、Windows でも初回実行時に SmartScreen の警告が出る点は macOS と同じ。
