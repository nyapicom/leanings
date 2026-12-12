# 作業の引き継ぎ

会話はこまめに `/clear` する。新しい会話はまずこのファイルを読む。区切りごとに更新してコミットする。
終わったことは git の履歴と ADR に任せ、ここには「いま」と「次」だけを書く。

## いまの状態（2026-12-12）

- エディタの試作が動く（`editor/README.md`）。ADR 0006〜0011 まで実装した。
- ADR 0010 で作りを大きく変えた：文は単体、関係は親の側（`⇐`・`∋`・`+`・`•`）、配置は `layout.ts` が関係から作る。ProseMirror は表示だけで、構造の操作は `ops.ts` の関係の変更 → `store.ts` が描き直す。取り消しも `store.ts`。
- `sentence` の構文から `in` と子の側の印を外した。`lean/Docs/Example.lean` は新しい書き方に移した（ユーザーの文書なのでコミットしていない。移す前のものは会話のスクラッチに控えた）。
- ✓（形式化済み）・薄い ○（未形式化）を本文の前の決まった幅の欄に出す（段落の左の余白に絶対位置で。inline-block だと WKWebView で空の文に上下キーで移れなかった）。
- WebKit での確認：作業用フォルダに Playwright の WebKit を入れれば、ヘッドレスで WKWebView に近い動きを確かめられる（空の文の上下キーはこれで再現した）。
- 上はヘッドレス Chrome とテストで確かめた（配置、本文の同時更新、Enter・Tab・Shift+Tab・Backspace・⌘X/⌘C/⌘V・⌘Z、書き出した正本が Lean で通る）。アプリ（WKWebView）では未確認。日本語の変換中の同時更新も未確認。
- 開発時は `window.editor`・`window.store` で触れる。ヘッドレス Chrome（CDP）で `npx vite --port 1421 --bypass-lock` を開けば、Tauri なしでエディタの操作を確かめられる（Lean とは繋がらない。`store.load(outline)` で文書を入れる）。
- mac の音声入力：.app に入っていない実行ファイルだと、始まらなかったり数秒固まったりする（Safari と `tauri build` の .app では問題なし）。`tauri dev` は `src-tauri/dev-runner.sh`（build.runner）で `target/debug/Leanings-dev.app` に包んで起動するようにした。アプリで直ったことをユーザーが確かめた。
- 日本語の二重入力：WKWebView は文節に分けて変換した後の確定（deleteCompositionText → insertFromComposition）で、変換中の範囲を最初の文節だけと取り違え、残りを二重に入れる（記録で確かめた）。変換の始めの場所と compositionend の data から、入るはずの文字と比べて直す（`fixComposed`）。アプリで直ったことをユーザーが確かめた。ところが音声入力の確定で全部消えることがあった（data が空や途中だと、それに合わせて消していたらしい）。直すのは「確定した文字＋後ろの繰り返し」の形だけに絞った。音声入力でも同じ WebKit の取り違えで全文が二重になる（deleteCompositionText で何も消えず、compositionend の data は空、その後に全文が入る）。data が空なら最後の compositionupdate の data と比べ、50ms と 300ms の2回確かめる。アプリで日本語入力・音声入力とも直ったことをユーザーが確かめた。入力の記録は外した（要るときは e89af49 の `src/imelog.ts`）。
- ⌘X はその場で文を外す（親がなくなれば ⌘V まで隠す。`layout(o, hidden)`）。切り取り中の文は取り消しの履歴にも入る。
- Leanings を変えたら、アプリを起動し直す（言語サーバーと、エディタの拡張の両方が新しくなる）。

## 次にやること・未決

- ADR 0010 の作りをアプリで確かめる（⌘V のクリップボードなど。日本語入力・音声入力・⌘X・上下キーは確認済み）。
- ADR 0010 の未決：複数行の選択での削除・移動、文の写し（新しい ID で複製）、2回目以降の出現を展開して見る操作。
- ADR 0011 の未決：形式化の依存の順、形式化と命題の同一性、誤訳の確認。
- ADR 0009 の未決：複数行を選んで組にする操作。
- 裏付け・例示を `samples/` の未使用のメモ（目標分解、芸術、プロトコル）で試す（ADR 0006 の結果）。
- `lean/Docs/Example.lean` の未コミットの変更はユーザーが書いた文書。勝手にコミットしない。
