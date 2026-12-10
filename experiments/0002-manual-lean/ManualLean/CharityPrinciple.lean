import ManualLean.Basic

/-!
# リンク先の文「寛容の原理」

`[[寛容の原理]]` と書いた時点でリンク先がなければ、エディタはその語句だけの文を作る（スタブ）。
Obsidian の「未作成のノートへのリンク」に当たるが、こちらはリンク先が必ず存在する。

この文の子から「言語能力とミスへの敏感さ」の特定の文へ戻るリンク（相互リンク）を置いている。
このファイルは `LanguageAndMistakes` を import していない（import すると循環する）。
リンクは ID で持つので、import なしで書ける。
-/

namespace CharityPrinciple
open Leanings

def doc : Doc := [
  .sent `CharityPrinciple.root "寛容の原理" [] [
    .sent `CharityPrinciple.s1 [.str "使っている例：", .link `LanguageAndMistakes.u_charity] [] []
  ]
]

end CharityPrinciple
