import ManualLean.Basic

/-!
# 出来ることと教えること（v2）

元: `samples/出来ることと教えること.md`

v1 からの変更（ユーザーの回答を反映）：
- 「教えられる」「言語化できる」を、それぞれ「行為ができる」（外から確認できる）と「正しくできる」に分けた。
  以下は「教えられる」の例：「教える行為ができる」（外から確認できる）と「正しく教えられる」に分けた。
  間違ったことを気づかず教えている人がいるので、前者から後者は典型的にしか言えない。P3 の「かもしれない」はここから来る。
- P1・P2 の共通の型を「できるには弱い条件で十分、正しく教えるには強い条件が必要」にした（十分条件の方が意図に近い）。
- 原文と形式的な記述の対応を `.unit` で明示した。
-/

namespace TeachingAndDoing
open Leanings

/-- 穴：(人, 対象)。教える相手は関係ない（自問自答でも成り立つ） -/
abbrev Subj := Thing × Thing

/-! ## 単位（穴あき文） -/

def CanDo             (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}ができる"
def TeachesAct        (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を教える行為ができる"
def TeachesCorrectly  (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を正しく教えられる"
def KnowsOneWay       (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}の上手くいくやり方を1通り知っている"
def KnowsManyWays     (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}の上手くいくやり方を複数通りと、失敗するやり方を知っている"
def CanShowOptimal    (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}で選んだ方法が最適であることを示せる"
def FragmentaryMemory (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を再現するのに必要な断片的な記憶を持っている"
def VerbalizesAct       (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を一定程度言語化でき、具体例を参照できる"
def VerbalizesCorrectly (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を正しく言語化できる"
def Understands       (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}を理解している"
def HasExpertise      (a : Subj) : Prop := Stmt s!"{a.1.name}は{a.2.name}について十分な知見がある"

/-! ## P1・P2 の型 -/

/-- できるには `weak` で十分、正しく教えるには `strong` が必要 -/
def TeachOnly (weak strong : Subj → Prop) : Prop :=
  (∀ a, weak a → CanDo a) ∧ (∀ a, TeachesCorrectly a → strong a)

/-- P1。P1a に本文で暗黙の前提を1つ補うと証明になる -/
theorem p1
    (oneWay : ∀ a, KnowsOneWay a → CanDo a)                      -- P1 前半
    (p1a : ∀ a, TeachesCorrectly a → CanShowOptimal a)           -- P1a
    (optimal : ∀ a, CanShowOptimal a → KnowsManyWays a)          -- 本文では暗黙
    : TeachOnly KnowsOneWay KnowsManyWays :=
  ⟨oneWay, fun a h => optimal a (p1a a h)⟩

/-- P2「言語化についても同じで」：同じ型に別の条件を当てはめる -/
def P2 : Prop := TeachOnly FragmentaryMemory VerbalizesCorrectly

/-! ## P3a・P3 -/

def P3a_1 : Prop := Narrower VerbalizesCorrectly Understands
def P3a_2 : Prop := Narrower TeachesCorrectly HasExpertise

/-- 典型性の記録。`doc` とは別のリストに置く。
`doc` に置くと、`doc` がこの記録を使った証明（`p3_teach`）を含み、その証明が `doc` を参照して循環する。 -/
def records : Doc := [
  .typically TeachesAct TeachesCorrectly,       -- 間違ったことを気づかず教えている人もいる
  .typically VerbalizesAct VerbalizesCorrectly  -- 間違った理解に対応した間違った言語化はできる
]

/-! P3 の「同様に」：前半も後半も、同じ補題 `Narrower.proxyCheck`（代理指標によるチェック）の適用になる。
観測できるのは「言語化する行為」「教える行為」だけで、そこから正しい版へは典型的にしか言えない。 -/

/-- P3 前半：言語化できれば、典型的には理解している -/
theorem p3_verbalize (h : P3a_1) : Typically records VerbalizesAct Understands :=
  Narrower.proxyCheck (.recorded (by simp [records])) h

/-- P3 後半：教える行為ができれば、典型的には十分な知見がある -/
theorem p3_teach (h : P3a_2) : Typically records TeachesAct HasExpertise :=
  Narrower.proxyCheck (.recorded (by simp [records])) h

/-- 筆者が書いていない結論：正しく教えられるなら理解している -/
theorem teach_understands (p2 : P2) (h : P3a_1) : ∀ a, TeachesCorrectly a → Understands a :=
  fun a ht => h.1 a (p2.2 a ht)

/-! ## 文書：原文と形式的な記述の対応を `.unit` で明示する -/

def doc : Doc := [
  .text "[[概念獲得]]",
  .unit "できるためには１通りの上手くいくやり方だけ知っていればいいが、教えるためには、理由の説明のために、複数通りの上手くいくやり方と失敗するやり方を知っていなければいけない。"
    [.claim (TeachOnly KnowsOneWay KnowsManyWays), .proof _ @p1],
  .unit "教えると勉強になる理由の１つ。" [],
  .unit "単にできるというだけなら、選んだ方法が最適でなくても満たせるが、教えるためには選んだ方法がその中で最適であることを示す必要が出てくる。"
    [.claim (∀ a, TeachesCorrectly a → CanShowOptimal a)],
  .unit "言語化についても同じで、できるためには言語化は必須ではないし、自分が再現するのに必要な断片的な記憶で十分だが、教えるためには一定程度の言語化ができ、具体例を参照できるようにしておく必要がある。"
    [.claim P2],
  .unit "自分の理解をチェックするために言語化できるかを確認するのがある程度有効であるのと同様に、自分がその分野について十分な知見があるかをチェックするために人やAIなどに教えられるか確認するのが有効かもしれない。"
    [.proof _ @p3_verbalize, .proof _ @p3_teach],
  .unit "理解と言語化可能であることは同一ではないが、理解していないと言語化はできない。"
    [.claim P3a_1],
  .unit "同様に、十分な知見があることと教えられることは同一ではないが、　（教えられる程度の）十分な知見がないと教えられない。"
    [.claim P3a_2]
]

end TeachingAndDoing
