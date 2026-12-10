import ManualLean.Basic

/-!
# リンク先のノート「寛容の原理」

`[[寛容の原理]]` と書いた時点でまだノートがなければ、エディタはタイトルだけのノート（スタブ）を作る。
Obsidian の「未作成のノートへのリンク」に当たるが、こちらはリンク先が必ず存在する。

このノートから「言語能力とミスへの敏感さ」へ戻るリンク（相互リンク）を置いている。
このファイルは `LanguageAndMistakes` を import していない（import すると循環する）。
リンクは名前で持つので、import なしで書ける。
-/

namespace CharityPrinciple
open Leanings

def note : Note := {
  title := "寛容の原理"
  doc := [
    .text [.str "使っている例：", .link `LanguageAndMistakes.note]
  ]
}

end CharityPrinciple
