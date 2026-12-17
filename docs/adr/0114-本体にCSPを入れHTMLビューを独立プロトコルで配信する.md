# 0114. 本体に CSP を入れ、行の HTML ビューを独立プロトコルで配信する

- 日付: 2026-12-17
- 状態: 採用（暫定）
- 関連: ADR 0092（行に付ける HTML）、ADR 0109（付けものの置き場）

## 背景

`tauri.conf.json` の `app.security.csp` が `null` のままだった。しかし本体に厳格な `script-src 'self'` を入れると、WebKit（WKWebView）の仕様上 `srcdoc` の iframe は親の CSP を継承するため、行に付ける HTML（ADR 0092）の中のインラインスクリプトが動かなくなる。また Tauri v2 は `style-src` にもハッシュ／nonce を自動注入するため、React や TipTap が使うインラインスタイルが止まりうる。

## 決定

- **本体に厳格な CSP を設定する**（`editor/src-tauri/tauri.conf.json`）：
  - `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src ipc: http://ipc.localhost; frame-src leanings-view: 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`
  - 外部ネットワーク通信・外部リソース・インラインスクリプト・`eval` を全面禁止する。インラインスタイルだけは `dangerousDisableAssetCspModification: ["style-src"]` で維持する。
- **行の HTML ビューを独立プロトコル `leanings-view://` で配信する**（`editor/src-tauri/src/views.rs`・`editor/src/views.ts`）：
  - Tauri 環境では `register_view_frame` コマンドで HTML を一時登録し、`leanings-view://localhost/<key>` へ `Content-Security-Policy` ヘッダ（`VIEW_CSP`）付きで返す。`sandbox="allow-scripts"`（`allow-same-origin` なし）も維持する。
  - 親とは別スキームのため本体の `script-src 'self'` を継承せず、かつ本体のオリジン・Tauri IPC から完全に隔離される。Tauri の外（ブラウザ単体）では従来通り `srcdoc` にフォールバックする。

## 結果

- 本体はインラインスクリプト禁止＋外部通信禁止の厳格な CSP で動きつつ、行に付ける HTML デモ（インラインスクリプト・高さ自動調整）と貼り付け画像（`data:`）が引き続き動作する。
