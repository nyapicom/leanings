import ManualLean.ReplyCost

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
