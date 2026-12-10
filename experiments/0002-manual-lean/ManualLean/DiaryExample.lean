import ManualLean.ReplyCost
import ManualLean.LanguageAndMistakes

/-!
# 参照の例：新しい日記から「返答コストの非対称性」を参照する

ユーザーは「返答コストの非対称性」とタイプしない。エディタで `@` を押して候補から選ぶと、
裏側では `ReplyCost.CostLeading` という定義への参照（関数適用）が生成される。
ファイルをまたぐ参照は `import` で、これもエディタが自動で管理する。
-/

namespace DiaryExample
open Leanings ReplyCost

def meeting : Thing := ⟨"反対意見にだけ書面での説明を求める今日の会議"⟩

/-- 「今日の会議は、返答コストの非対称性と同じ構造だった」
＝ 既存のパターン `CostLeading` を今日の会議に当てはめた主張。「似た構造」が型で表される -/
def todayClaim : Prop := CostLeading meeting

/-- 当てはめた結果、R0（そういう誘導が存在する）の新しい証拠にもなる -/
theorem another_witness (h : todayClaim) : R0 := ⟨meeting, h⟩

def doc : Doc := [
  .unit "今日の会議では、反対意見にだけ書面での説明が求められた。" [],
  .unit "これは〔返答コストの非対称性〕と同じ構造だと思う。" [.claim todayClaim, .proof _ @another_witness]
]

end DiaryExample

/-! # 参照の例2：別の文書から「言語能力とミスへの敏感さ」の文を参照する

位置（`doc[1]`）ではなく ID で参照する。
- 文の引用：`.embed` で ID の文をそのまま表示する。元を直せば引用先も変わる
- 文どうしの関係：論理の関係は命題の層だけに書き、表示の層（`#arrows`）が矢印として拾う。
  論理でない関係（抽象化・出典など）は `.relate` か種類付きの文中リンクで記録する
- 主張の参照：`LanguageAndMistakes.Thesis`（命題）を使う。推論に参加できる
-/

namespace DiaryExample2
open Leanings

def notSmart : Prop := Stmt "誤字を指摘してくる人が賢いとは限らない"

def doc : Doc := [
  -- タグは根どうしの関係：「言語能力とミスへの敏感さ」はこの文書を抽象化したもの
  .sent `DiaryExample2.root "誤字の指摘" [.relate Rel.abstracts `LanguageAndMistakes.root `DiaryExample2.root] [
    .embed `LanguageAndMistakes.u_thesis,
    -- 種類付きの文中リンク：「この文 →（出典）→ リンク先」
    .sent `DiaryExample2.s_notSmart
      [.str "だから、誤字を指摘してくる人が賢いとは限らない（", .link `LanguageAndMistakes.root (some Rel.source), .str "より）。"]
      [.claim notSmart, .claim (LanguageAndMistakes.Thesis → notSmart),
       .relate Rel.reason `LanguageAndMistakes.u_thesis `DiaryExample2.s_notSmart] []
  ]
]

end DiaryExample2
