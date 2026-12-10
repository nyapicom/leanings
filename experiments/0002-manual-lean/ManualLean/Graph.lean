import ManualLean.LanguageAndMistakes
import ManualLean.CharityPrinciple
import ManualLean.DiaryExample
import ManualLean.GreatestDesire
import ManualLean.Arrows

/-!
# 全文書をまとめたグラフ

リンクは ID で持つので、各ファイルではリンク先の存在を確かめない（相互リンクのため）。
ここで全文書を集め、リンク先の存在確認と、文書をまたぐ関係の閉包を行う。
このファイルはエディタが機械的に生成する。
-/

namespace Graph
open Leanings

def all : Doc := LanguageAndMistakes.doc ++ CharityPrinciple.doc ++ DiaryExample2.doc
  ++ GreatestDesire.doc ++ GreatestDesire.stubs

/-- すべての参照先（文中リンク・埋め込み・関係の両端）が実在する文の ID -/
theorem targets_exist : ∀ t ∈ Block.targetsList all, t ∈ Block.idsList all := by decide

def rels := Block.relationsList all

/-! 表示の層：命題の層から拾った、文の間の矢印（文書をまたぐものも含む） -/
/-- 文書の外に置いた主張・証明（文の ID で結びつける層） -/
def attached : Attached := GreatestDesire.attached

#arrows all attached

/-- タグ（根どうしの関係） -/
example : Related rels Rel.abstracts `LanguageAndMistakes.root `DiaryExample2.root :=
  .recorded (by decide)

/-- 種類付きの文中リンクも関係として取り出される（この文 → リンク先） -/
example : Related rels Rel.source `DiaryExample2.s_notSmart `LanguageAndMistakes.root :=
  .recorded (by decide)

/-- 文中リンクに付けた「考えを改めた」 -/
example : Related rels Rel.revises `GreatestDesire.s_revise `GreatestDesire.coverage :=
  .recorded (by decide)

/-- 律を含む種類なら性質が機械的に得られる（「似ている」は対称） -/
example : Std.Symm (Related rels Rel.similar) := Related.isSymm rfl

end Graph
