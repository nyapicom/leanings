import ManualLean.Basic

/-!
# 返答コストの非対称性

元: `samples/返答コストの非対称性.md`

骨子：
- R0「誘導尋問が存在する」と、R1 の「全体構造が誘導になっている場合がある」は存在の主張（∃）。
  「例えば」の具体例は帰納の材料ではなく、存在を示す証拠（witness）になる。
- R1 の「なぜなら、返答コストの差から…インセンティブが生じている」は、典型的な法則の個別の例への当てはめ。
  System P では、典型的な法則を個別の例に当てはめることはできない（その例が例外でないという判断が要る）。
- 「返答コストの非対称性」は1つの現象：質問者が回答者の選択肢のコストを上げる。
  一部の選択肢を上げると選択肢間の非対称に見え（R1：否定を封じる誘導）、
  全選択肢を上げると当事者間の非対称に見える（R2：意見全体を封じる誘導）。
-/

namespace ReplyCost
open Leanings

/-! ## 単位（穴あき文）。穴は「状況（議論・アンケート）」と「その中の個々の質問」 -/

def OnlyNegativeAsked (s : Thing) : Prop := Stmt s!"{s.name}では、否定的な返答をしたときだけ理由を求められる"
def AlwaysAsked       (s : Thing) : Prop := Stmt s!"{s.name}では、何を言っても理由を聞かれる"
/-- 選択肢間の非対称：同じ人にとって、ある返答の方が別の返答よりコストが高い -/
def OptionCostAsym    (s : Thing) : Prop := Stmt s!"{s.name}では、返答によってコストが違う"
/-- 当事者間の非対称：理由を聞くコストと回答するコストに大きな差がある -/
def PartyCostAsym     (s : Thing) : Prop := Stmt s!"{s.name}では、理由を聞くコストより回答するコストの方がずっと大きい"
/-- 「返答コストの非対称性」そのもの：質問者が回答者の選択肢のコストを上げている -/
def CostRaised        (s : Thing) : Prop := Stmt s!"{s.name}では、質問者が回答者の選択肢のコストを上げている"
def Biased            (s : Thing) : Prop := Stmt s!"{s.name}では、返答が低コスト側に偏る"
def Leading           (s : Thing) : Prop := Stmt s!"{s.name}は全体として誘導になっている"
def PartOf (q s : Thing) : Prop := Stmt s!"{q.name}は{s.name}の中の質問"
def Neutral (q : Thing) : Prop := Stmt s!"{q.name}は中立"
def AntiPattern (s : Thing) : Prop := Stmt s!"{s.name}はアンチパターン"

/-! ## 存在の主張 -/

/-- パターン「返答コストの非対称性を利用した誘導」。ほかの文書から参照して当てはめる単位 -/
def CostLeading (s : Thing) : Prop := CostRaised s ∧ Leading s

/-- R0「返答コストの非対称性を利用した誘導尋問が存在する」 -/
def R0 : Prop := ∃ s, CostLeading s

/-- R1 後半「個々の質問が中立だったとしても、全体構造が誘導になっている場合がある」 -/
def R1gen : Prop := ∃ s, (∀ q, PartOf q s → Neutral q) ∧ Leading s

/-! ## 具体例1（R1） -/

def s1 : Thing := ⟨"否定的な返答のときだけ理由を求める議論"⟩

/-- 典型性の記録：「返答コストの差から、低コスト側の返答をするインセンティブが生じる」 -/
def records : Doc := [
  .typically OptionCostAsym Biased
]

/-- 例1が R0 の証拠になる。前提はすべて型に現れる -/
theorem r0
    (h1 : OnlyNegativeAsked s1)
    (asymOf : ∀ s, OnlyNegativeAsked s → OptionCostAsym s)   -- 理由を述べるのはコストがかかる（例外なし）
    (someRaised : ∀ s, OptionCostAsym s → CostRaised s)      -- 一部の選択肢のコストを上げている
    (biased : Biased s1)                                       -- 「返答は肯定側に偏る」（下の注を参照）
    (leadingOf : ∀ s, Biased s → Leading s)                    -- 返答が偏るなら誘導になっている（本文では暗黙）
    : R0 :=
  ⟨s1, someRaised s1 (asymOf s1 h1), leadingOf s1 biased⟩

/- 注：`biased` は筆者が「例1でも言えると思っている」として入れた前提。
`records` の「選択肢間でコストが違えば、典型的には偏る」から、規則だけで `Biased s1` は導けない。
後で間違った結論が導けたら、この前提が誤りの候補として特定できる（ユーザーの方針）。 -/

/-- 例1が R1gen の証拠にもなる -/
theorem r1gen
    (neutral : ∀ q, PartOf q s1 → Neutral q)                  -- 個々の質問は中立（本文では「だったとしても」）
    (biased : Biased s1)
    (leadingOf : ∀ s, Biased s → Leading s)
    : R1gen :=
  ⟨s1, neutral, leadingOf s1 biased⟩

/-- R1a「こうなっているアンケートをよく見るが、アンチパターンだと思う」の後半 -/
def R1a : Prop := ∀ s, OnlyNegativeAsked s → AntiPattern s

/-! ## 具体例2（R2）：当事者間の非対称が加わる -/

def s2 : Thing := ⟨"何を言っても理由を聞いてくる相手との議論"⟩

/-- R2 の主張：当事者間のコスト差（例外なし）と、それが積み重なると意見を言う気力が先に尽きる -/
def OpinionsSuppressed (s : Thing) : Prop := Stmt s!"{s.name}では、徐々にこちらから意見をするのが難しくなる"

theorem r2
    (h : AlwaysAsked s2)
    (partyOf : ∀ s, AlwaysAsked s → PartyCostAsym s)
    (exhaust : ∀ s, PartyCostAsym s → OpinionsSuppressed s)   -- 疲労度の差が増して、気力が先に尽きる
    : OpinionsSuppressed s2 :=
  exhaust s2 (partyOf s2 h)

/-- 例2も R0 の証拠になる（意見全体を封じる誘導） -/
theorem r0_by_s2
    (h : AlwaysAsked s2)
    (partyOf : ∀ s, AlwaysAsked s → PartyCostAsym s)
    (allRaised : ∀ s, PartyCostAsym s → CostRaised s)        -- 全選択肢のコストを上げている
    (exhaust : ∀ s, PartyCostAsym s → OpinionsSuppressed s)
    (leadingOf : ∀ s, OpinionsSuppressed s → Leading s)      -- 意見を封じるのも誘導
    : R0 :=
  ⟨s2, allRaised s2 (partyOf s2 h), leadingOf s2 (r2 h partyOf exhaust)⟩

/-! ## 文書 -/

def doc : Doc := [
  .unit "返答コストの非対称性を利用した誘導尋問が存在する。" [.claim R0],
  .unit "例えば、議論で相手が否定的な返答をしたときだけ理由を求めたとしたら、返答は肯定側に偏る。" [.proof _ @r0],
  .unit "なぜなら、返答コストの差から肯定的な回答をするインセンティブが生じているため。"
    [.reason (Biased s1) "典型的な法則（records）の、例1への当てはめ"],
  .unit "このように、個々の質問が中立だったとしても、全体構造が誘導になっている場合がある。"
    [.claim R1gen, .proof _ @r1gen],
  .unit "こうなっているアンケートをよく見るが、アンチパターンだと思う。" [.claim R1a],
  .unit "例えば、何を言っても理由を聞いてくる相手がいたら、徐々にこちらから意見をするのが難しくなる。理由を聞く行為自体は有意義で中立的に思えるが、理由を聞くコストと回答するコストには大きな差があり、意見を述べるたびに相手との疲労度の差が増すため、こちらの意見を言う気力が尽きる方が早い。"
    [.proof _ @r2, .proof _ @r0_by_s2]
]

end ReplyCost
