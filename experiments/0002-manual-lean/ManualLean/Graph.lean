import ManualLean.LanguageAndMistakes
import ManualLean.CharityPrinciple
import ManualLean.DiaryExample

/-!
# 全文書をまとめたグラフ

リンクは ID で持つので、各ファイルではリンク先の存在を確かめない（相互リンクのため）。
ここで全文書を集め、リンク先の存在確認と、文書をまたぐ関係の閉包を行う。
このファイルはエディタが機械的に生成する。
-/

namespace Graph
open Leanings

def all : Doc := LanguageAndMistakes.doc ++ CharityPrinciple.doc ++ DiaryExample2.doc

/-- すべての参照先（文中リンク・埋め込み・関係の両端）が実在する文の ID -/
theorem targets_exist : ∀ t ∈ Block.targetsList all, t ∈ Block.idsList all := by decide

def rels := Block.relationsList all

/-- 文書をまたぐ関係：日記の文の根拠は、別の文書の主張文 -/
example : Related rels Rel.reason `LanguageAndMistakes.u_thesis `DiaryExample2.s_notSmart :=
  .recorded (by decide)

/-- タグ（根どうしの関係） -/
example : Related rels Rel.abstracts `LanguageAndMistakes.root `DiaryExample2.root :=
  .recorded (by decide)

/-- 種類付きの文中リンクも関係として取り出される（この文 → リンク先） -/
example : Related rels Rel.source `DiaryExample2.s_notSmart `LanguageAndMistakes.root :=
  .recorded (by decide)

/-- 律を含む種類なら性質が機械的に得られる（「似ている」は対称） -/
example : Std.Symm (Related rels Rel.similar) := Related.isSymm rfl

end Graph
