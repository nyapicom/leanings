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

/-! # 参照の例2：別のメモから「言語能力とミスへの敏感さ」の主張と段落を参照する

位置（`doc[1]`）ではなく名前で参照する。参照には2種類ある。
- 主張の参照：`LanguageAndMistakes.Thesis`（命題）や `reverses`（証明）を使う。推論に参加できる
- 段落の引用：`LanguageAndMistakes.u_thesis`（原文と形式化の組）をそのまま置く。元を直せば引用先も変わる
-/

namespace DiaryExample2
open Leanings

def notSmart : Prop := Stmt "誤字を指摘してくる人が賢いとは限らない"

def doc : Doc := [
  -- 段落の引用（埋め込み）
  LanguageAndMistakes.u_thesis,
  -- 主張の参照：「だから」＝引用した主張から自分の主張が言えると筆者は思っている
  .unit "だから、誤字を指摘してくる人が賢いとは限らない。"
    [.claim notSmart, .claim (LanguageAndMistakes.Thesis → notSmart)]
]

end DiaryExample2
