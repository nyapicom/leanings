# 0061. データモデルを sentence に一本化する

- 日付: 2026-12-14
- 状態: 採用
- 一部置き換え: 0004（記録の型 `Block` と、記録からの閉包）

## 背景

`lean/Leanings/Basic.lean` には、ADR 0004 で作った文書の型 `Block`（`claim`・`reason`・`same`・`typically`・`wants`・`means`・`sent`・`relate` など）と、それを使う定義（`Doc`・`Related`・`ThinksSame`・`Typically`・`Wanted`・`Narrower`・`Before` など）が残っていた。

ADR 0005 以降、正本は `sentence` のコマンド（1文1コマンド）になり、文・関係・形式化・証明はコマンドの記録（環境の拡張）で持っている。RPC・エディタ・文書は `Block` を一度も使っていなかった。2つが並ぶと、データモデルの要点（「典型的には」は `Typically`、記録からの閉包）が、実装にない約束として読まれる。

| | `Block`（ADR 0004） | `sentence`（ADR 0005・0010） |
|---|---|---|
| 文書 | `List Block` という Lean の値 | Lean のコマンドの並び |
| 関係 | `relate`・`same`・`typically` などの値 | 親の側の `⇐`・`∋`・`+`・`-`・`∖`・`•`（記録） |
| 推論 | 値から閉包を作って証明する | 形式化と証明（`≝`・`:=`）だけが Lean の推論 |
| 使われ方 | どこからも使われていない | エディタ・RPC・すべての文書 |

## 決定

- データモデルは `sentence` に一本化する。`Basic.lean` には、本文を命題にする定義（`Inline`・`Text`・`Stmt`）だけを残す。
- `Inline.link` から、関係の種類と向き（`kind`・`rev`）を外す。本文のリンクは参照だけで、関係は `sentence` の記録に書く（ADR 0010）。
- 消した定義は git の履歴に残る。限定の形式化（`Typically`）や独自の関係（ADR 0014）が要るときは、`sentence` の記録に合わせて作り直す。

## 結果

- データモデルの要点から、実装にない約束（記録からの閉包・`Typically`）を外した。
- 文の命題としての同一性（文字列とリンク先。表示名は入らない）は変わらない。
