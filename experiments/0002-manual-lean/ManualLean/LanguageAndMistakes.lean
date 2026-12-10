import ManualLean.Basic

/-!
# 言語能力とミスへの敏感さ

元: `samples/言語能力とミスへの敏感さ.md`

骨子：
- Quora の問いは「言及」（`.mentions`）。筆者は引き受けず、別の説明（言語能力）を立てる。
- 4つの段階は列の順序（`Before`）。各段階の敏感さは、筆者が段階ごとに主張しているのではなく、
  2つの要因（正解像の明確さ、スキミングの有無）から導ける。
- 要因はどちらも上達とともに増えるだけ（単調）なのに、組み合わせると敏感さが「数回逆転」する。
- 「それとは別に」の段落（寛容の原理）は、段階4の規則への例外になっている。
-/

namespace LanguageAndMistakes
open Leanings

/-! ## 単位（穴あき文）。穴は「読み手（の段階）」 -/

def Sensitive  (x : Thing) : Prop := Stmt s!"{x.name}は文章のミスが気になる"
def NoModel    (x : Thing) : Prop := Stmt s!"{x.name}は正解像を持っていない"
def RoughModel (x : Thing) : Prop := Stmt s!"{x.name}は大雑把な正解像を持っている"
def ClearModel (x : Thing) : Prop := Stmt s!"{x.name}は明確な正解像を持っている"
def Skims      (x : Thing) : Prop := Stmt s!"{x.name}はスキミングができる"
def Charitable (x : Thing) : Prop := Stmt s!"{x.name}は寛容の原理で最も妥当な解釈を探しながら読んでいる"

/-! ## 言及：Quora の問い -/

def QuoraP : Prop := Stmt "知能が低い人ほど文章の誤字脱字が気になる"

/-! ## 段階（列の順序） -/

def beginner     : Thing := ⟨"初学者"⟩
def elementary   : Thing := ⟨"初級者"⟩
def intermediate : Thing := ⟨"中〜上級者"⟩
def advanced     : Thing := ⟨"それより上達した人"⟩

def stages : List Thing := [beginner, elementary, intermediate, advanced]

/-! ## 要因から敏感さを決める規則（筆者が引き受けている） -/

structure Rules : Prop where
  /-- 正解像を持っていないと、ミスに気付けない -/
  r1 : ∀ x, NoModel x → ¬ Sensitive x
  /-- 大雑把な正解像があってスキミングできないと、ミスで解釈に手間取り、印象に残る -/
  r2 : ∀ x, RoughModel x → ¬ Skims x → Sensitive x
  /-- 明確な正解像がないままスキミングすると、細かいところを飛ばすのでミスに気付かない -/
  r3 : ∀ x, ¬ ClearModel x → Skims x → ¬ Sensitive x
  /-- 明確な正解像があれば、追加の労力なしにミスが分かる。
  ただし寛容の原理で読んでいるときは除く（「それとは別に」の段落が例外を作っている） -/
  r4 : ∀ x, ClearModel x → ¬ Charitable x → Sensitive x

/-- 各段階の要因（筆者が引き受けている） -/
structure StageFacts : Prop where
  b  : NoModel beginner
  e1 : RoughModel elementary
  e2 : ¬ Skims elementary
  i1 : ¬ ClearModel intermediate
  i2 : Skims intermediate
  a1 : ClearModel advanced
  a2 : ¬ Charitable advanced        -- 普段の読み方

/-! ## 「ミスへの敏感さは段階によって数回逆転する」 -/

/-- 列の中で、敏感さが「鈍感→敏感→鈍感」と「敏感→鈍感→敏感」の両方を含む -/
def ReversesTwice (l : List Thing) (s : Thing → Prop) : Prop :=
  (∃ a b c, Before l a b ∧ Before l b c ∧ ¬ s a ∧ s b ∧ ¬ s c) ∧
  (∃ a b c, Before l a b ∧ Before l b c ∧ s a ∧ ¬ s b ∧ s c)

/-- 段階ごとの敏感さは主張しなくても、規則と要因から導ける。そこから「数回逆転」が出る -/
theorem reverses (r : Rules) (f : StageFacts) : ReversesTwice stages Sensitive :=
  have sb : ¬ Sensitive beginner     := r.r1 _ f.b
  have se : Sensitive elementary     := r.r2 _ f.e1 f.e2
  have si : ¬ Sensitive intermediate := r.r3 _ f.i1 f.i2
  have sa : Sensitive advanced       := r.r4 _ f.a1 f.a2
  ⟨⟨beginner, elementary, intermediate, ⟨0, 1, rfl, rfl, by decide⟩, ⟨1, 2, rfl, rfl, by decide⟩, sb, se, si⟩,
   ⟨elementary, intermediate, advanced, ⟨1, 2, rfl, rfl, by decide⟩, ⟨2, 3, rfl, rfl, by decide⟩, se, si, sa⟩⟩

/-! ## 段階4の残りの理由（②③）と、寛容の原理 -/

def HasVisibleMistakes (t : Thing) : Prop := Stmt s!"{t.name}には一読して気付けるレベルのミスが残っている"
def LowValue           (t : Thing) : Prop := Stmt s!"{t.name}は読む価値が低い"

def records : Doc := [
  -- ③「ミスを残してるような筆者は推敲の習慣がなく、その文章は読む価値が低いだろう」（「だろう」なので典型的）
  .typically HasVisibleMistakes LowValue
]

/-! ## 文書 -/

def doc : Doc := [
  .unit "Quoraに「知能が低い人ほど文章の誤字脱字が気になるって本当ですか？何故ですか？」という質問があったので、考えてみた。"
    [.mentions "Quora" QuoraP],
  .unit "自分の考えでは、文章の誤字や文法ミスなどがどのくらい気になるかは、知能というより言語能力に依存し、ミスへの敏感さは段階によって数回逆転する。"
    [.claim (ReversesTwice stages Sensitive), .proof _ @reverses],
  .unit "まず、その言語の初学者はミスに気付けない。辞書や教科書を片手に英語の文章を読む英語初学者は、そもそも正解像を持ってないため、原文にミスがあっても自分の言語理解の間違いと区別ができない。"
    [.claim (∀ x, NoModel x → ¬ Sensitive x), .claim (NoModel beginner)],
  .unit "次に、その言語の初級者はミスに敏感にならざるを得ない。大雑把な正解像は持っているが、まだスキミングは出来ず、１単語ずつゆっくりと読むしかできないため、原文にミスがあると解釈に手間取り、印象に残る。"
    [.claim (∀ x, RoughModel x → ¬ Skims x → Sensitive x), .claim (RoughModel elementary ∧ ¬ Skims elementary)],
  .unit "中〜上級者はミスに鈍感になる。ある程度スキミングが出来るようになり、細かいニュアンスを飛ばして読むようになるので、そもそもあまりミスに気付かない。"
    [.claim (∀ x, ¬ ClearModel x → Skims x → ¬ Sensitive x), .claim (¬ ClearModel intermediate ∧ Skims intermediate)],
  .unit "それより上達すると逆にミスに敏感になる。①この段階の読者は明確な正解像を持っており、スキミングだろうが追加の労力なしにミスが分かるようになっているのと、"
    [.claim (∀ x, ClearModel x → ¬ Charitable x → Sensitive x), .claim (ClearModel advanced)],
  .unit "②既に大量の文章を習慣的・選択的に読むようになっていることと、③一読して気付けるレベルのミスを残してるような筆者は推敲の習慣がなく、その文章は読む価値が低いだろうことから、読み進めるべきかの判断のために逆にミスに敏感になる。"
    (records),
  .unit "それとは別に、読む価値があると何らかの（外部の）手段で確定した文章については、[[寛容の原理]]で最も妥当な解釈を探しながら読むのが有益だと思う。ネイティブならミスは探そうとしなくてもそこにあるという感覚だが、それよりも重要で精緻な文意の復元タスクを行っているため、結果的にミスなどは印象に残りにくいとは思う。"
    [.reason (∀ x, ClearModel x → ¬ Charitable x → Sensitive x) "規則 r4 の例外条件（寛容の原理で読んでいるとき）の出どころ"]
]

end LanguageAndMistakes
