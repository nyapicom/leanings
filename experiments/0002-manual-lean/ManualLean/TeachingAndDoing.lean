import ManualLean.Basic

/-!
# 出来ることと教えること

元: `samples/出来ることと教えること.md`

骨子：
- P1・P2 は同じ型の主張「できるためには不要だが、教えるためには必要」（`TeachOnly`）。本文の「言語化についても同じで」は、この型に別の条件を当てはめたもの。
- P1a は P1 の根拠ではなく証明になる。
- P3a は同じ型の主張「同一ではないが、X でないと Y はできない」（`Narrower`）が2回。
- P3 の「同様に」は、`Narrower` から一般に言えること（狭い側を確認すれば広い側のチェックになる）の適用。
-/

namespace TeachingAndDoing
open Leanings

/-- 穴：(人, 対象)。「自分がその分野について」の「自分」と「その分野」 -/
abbrev Subj := Thing × Thing

/-! ## 単位（穴あき文） -/

def CanDo          (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}ができる"
def CanTeach       (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を教えられる"
def KnowsOneWay    (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}の上手くいくやり方を1通り知っている"
def KnowsManyWays  (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}の上手くいくやり方を複数通りと、失敗するやり方を知っている"
def CanShowOptimal (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}で選んだ方法が最適であることを示せる"
def CanVerbalize   (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を一定程度言語化でき、具体例を参照できる"
def Understands    (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を理解している"
def HasExpertise   (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}について十分な知見がある"

/-! ## P1・P2：「できるためには不要だが、教えるためには必要」という型 -/

/-- 型：条件 q は、教えるためには必要だが、できるためには必要ない -/
def TeachOnly (q : Subj → Prop) : Prop :=
  (∀ a, CanTeach a → q a) ∧ ¬ (∀ a, CanDo a → q a)

/-! ### P1a が P1 の証明になる
P1a「教えるためには選んだ方法が最適であることを示す必要が出てくる」に、
「最適だと示すには、ほかの上手くいくやり方と失敗するやり方を知っている必要がある」（本文では暗黙）をつなぐと、
P1 の「教えるためには複数通りを知っている必要がある」が導ける。 -/

theorem p1_teach
    (p1a : ∀ a, CanTeach a → CanShowOptimal a)              -- P1a（例外なし）
    (optimal : ∀ a, CanShowOptimal a → KnowsManyWays a)     -- 本文では暗黙
    : ∀ a, CanTeach a → KnowsManyWays a :=
  fun a h => optimal a (p1a a h)

/-- P1 全体。「できるためには1通りで十分」の部分（複数通りは不要）は、筆者が引き受けた主張として受け取る -/
theorem p1
    (p1a : ∀ a, CanTeach a → CanShowOptimal a)
    (optimal : ∀ a, CanShowOptimal a → KnowsManyWays a)
    (doWithout : ¬ (∀ a, CanDo a → KnowsManyWays a))        -- P1 前半・P1a 前半
    : TeachOnly KnowsManyWays :=
  ⟨p1_teach p1a optimal, doWithout⟩

/-- P2「言語化についても同じで」：同じ型に別の条件を当てはめる。今回は証明なしで引き受けた主張 -/
def P2 : Prop := TeachOnly CanVerbalize

/-! ## P3a：「同一ではないが、X でないと Y はできない」が2回 -/

def P3a_1 : Prop := Narrower CanVerbalize Understands      -- 理解と言語化
def P3a_2 : Prop := Narrower CanTeach HasExpertise         -- 十分な知見と教えられること

/-! ## P3：「同様に」＝ Narrower から一般に言えることの適用 -/

/-- 前半「言語化できるかを確認するのは、理解のチェックとして有効」 -/
theorem p3_verbalize (h : P3a_1) (a : Subj) : CanVerbalize a → Understands a :=
  Narrower.check h

/-- 後半「教えられるかを確認するのは、十分な知見のチェックとして有効」。
本文は「かもしれない」なので、文書では推測（`.conjecture`）として記録する。
ただし P3a_2 を引き受けるなら、この部分は例外なく言える。 -/
theorem p3_teach (h : P3a_2) (a : Subj) : CanTeach a → HasExpertise a :=
  Narrower.check h

/-! ## 筆者が書いていない結論 -/

/-- P2 と P3a_1 から「教えられるなら理解している」が出る。本文には書かれていない -/
theorem teach_understands (p2 : P2) (h : P3a_1) (a : Subj) : CanTeach a → Understands a :=
  fun ht => h.1 a (p2.1 a ht)

/-! ## 文書 -/

def doc : Doc := [
  .text "[[概念獲得]]",
  .claim (TeachOnly KnowsManyWays),
  .text "できるためには１通りの上手くいくやり方だけ知っていればいいが、教えるためには、理由の説明のために、複数通りの上手くいくやり方と失敗するやり方を知っていなければいけない。",
  .text "教えると勉強になる理由の１つ。",
  .reason (TeachOnly KnowsManyWays) "単にできるというだけなら、選んだ方法が最適でなくても満たせるが、教えるためには選んだ方法がその中で最適であることを示す必要が出てくる。",
  .proof _ @p1,   -- 命題は証明から推論させる（エディタが手で書く必要はない）
  .claim P2,
  .text "言語化についても同じで、できるためには言語化は必須ではないし、自分が再現するのに必要な断片的な記憶で十分だが、教えるためには一定程度の言語化ができ、具体例を参照できるようにしておく必要がある。",
  .conjecture (∀ a, CanTeach a → HasExpertise a),
  .text "自分の理解をチェックするために言語化できるかを確認するのがある程度有効であるのと同様に、自分がその分野について十分な知見があるかをチェックするために人やAIなどに教えられるか確認するのが有効かもしれない。",
  .claim P3a_1,
  .claim P3a_2,
  .proof _ @p3_verbalize,
  .proof _ @p3_teach,
  .text "理解と言語化可能であることは同一ではないが、理解していないと言語化はできない。同様に、十分な知見があることと教えられることは同一ではないが、　（教えられる程度の）十分な知見がないと教えられない。"
]

end TeachingAndDoing
