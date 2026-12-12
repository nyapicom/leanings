---
name: check-formal
description: Leanings の文書で、文の形式化（`sentence ID ≝ 項`）と組の証明が、自然言語の本文の意味と合っているか（誤訳がないか）を確かめる。ユーザーが /check-formal と打ったとき、または形式化の誤訳の確認を頼んだときに使う。
---

# 形式化の誤訳を確かめる

引数があればそのファイル、なければ `lean/Docs/` の文書（今は `lean/Docs/Example.lean`）を読む。

手順と報告の形は、エディタの組み込みのコマンドと同じものを使う：`editor/src/commands/check-formal.md` を読み、その本文（`---` の後）に従う。必要なら `cd lean && lake env lean <ファイル>` で Lean が通るかも確かめる。ファイルは書き換えない。
