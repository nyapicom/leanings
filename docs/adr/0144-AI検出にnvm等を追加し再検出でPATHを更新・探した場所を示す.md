# 0144. AI CLI 検出に nvm 等のツール置き場を追加し、再検出で PATH を更新・探した場所を示す

- 日付: 2026-12-28
- 状態: 採用
- 関係: 0023（AI の CLI を使う）・0139（ログインシェルの環境引き継ぎ）

## 背景

GUI 起動時の AI CLI 検出（`env.rs`）はログインシェル（`zsh -lc`）の `PATH` と固定候補（`~/.local/bin`・`/opt/homebrew/bin` 等）のみを見ており、`.zshrc` で読み込まれる nvm 経由の Claude Code 等が「見つからない」状態になっていた。また `full_path()` が `OnceLock` で固定キャッシュされていたため、`~/.zprofile` 修正後に「もう一度探す」を押しても再起動まで反映されず、設定画面にも探索先や解決ヒントが出ていなかった。

## 決定

- **ツール管理ツールの bin を自動探索に追加（`env.rs`）**：ログインシェル `PATH` と既存候補に加え、実在する nvm（`$NVM_DIR` / `~/.nvm` の `alias/default` 優先→セマンティックバージョン降順）・fnm・volta・mise・asdf・nodenv・pnpm・bun・`~/.npm-global/bin`・`~/.yarn/bin`・`~/.cargo/bin`（Windows は `.volta/bin`・`.bun/bin`・`pnpm`・`NVM_SYMLINK`）を重複除去して `PATH` に含める。
- **再検出時のキャッシュ更新**：`full_path()`・ログインシェル取得を `RwLock` 化し、「もう一度探す」（`ai_detect(refresh: true)`）で `refresh_path()` を呼んで最新の `PATH` を取り直す。
- **ヒントと探した場所の表示（`Settings.tsx`）**：`ai_detect` が探索ディレクトリ一覧 `searched` も返し、未検出の既知 AI があるときは `~/.zprofile` やフルパス登録のヒントを出し、折りたたみで探した場所一覧を確認できるようにする。

## 結果

- nvm 等の `.zshrc` 管理環境でも設定なしで Claude Code 等が検出・実行でき、独自パスでも設定画面のヒントと「探した場所」から迷わず解決できる。
