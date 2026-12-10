import ManualLean.Basic

/-!
# 言語能力とミスへの敏感さ

元: `samples/言語能力とミスへの敏感さ.md`

骨子：
- Quora の問いは「言及」（`.mentions`）。筆者は引き受けず、別の説明（言語能力）を立てる。
- 4つの段階は列の順序（`Before`）。各段階の敏感さは、筆者が段階ごとに主張しているのではなく、
  2つの要因（正解像の明確さ、スキミングの有無）から導ける。
- 要因はどちらも上達とともに増えるだけ（単調）なのに、組み合わせると敏感さが「数回逆転」する。
- 段階4の規則は「読む価値を近似判断する動機がある」ときに限る。寛容の原理で読む文章は価値が確定済みなので当てはまらない。
-/

namespace LanguageAndMistakes
open Leanings

/-! ## 単位（穴あき文）。穴は「読み手（の段階）」 -/

def Sensitive  (x : Thing) : Prop := Stmt s!"{x.name}は文章のミスが気になる"
def NoModel    (x : Thing) : Prop := Stmt s!"{x.name}は正解像を持っていない"
def RoughModel (x : Thing) : Prop := Stmt s!"{x.name}は大雑把な正解像を持っている"
def ClearModel (x : Thing) : Prop := Stmt s!"{x.name}は明確な正解像を持っている"
def Skims      (x : Thing) : Prop := Stmt s!"{x.name}はスキミングができる"
/-- 述語の文にもリンクを含められる -/
def Charitable (x : Thing) : Prop :=
  Stmt [.str s!"{x.name}は", .link `CharityPrinciple.root, .str "で最も妥当な解釈を探しながら読んでいる"]

/-! ## 言及：Quora の問い -/

def QuoraP : Prop := Stmt "知能が低い人ほど文章の誤字脱字が気になる"

/-! ## 段階（列の順序） -/

def beginner     : Thing := ⟨"初学者"⟩
def elementary   : Thing := ⟨"初級者"⟩
def intermediate : Thing := ⟨"中〜上級者"⟩
def advanced     : Thing := ⟨"それより上達した人"⟩

def stages : List Thing := [beginner, elementary, intermediate, advanced]

/-! ## 要因から敏感さを決める規則（筆者が引き受けている） -/

/-- 段階4の状況（回答1）。②「大量の文章を習慣的・選択的に読む」がこれに当たる -/
def Screening (x : Thing) : Prop :=
  Stmt s!"{x.name}は、読む価値が不明な大量の文章から価値ある文章に絞って読まないといけず、読む価値をさっと近似的に判断する動機がある"

structure Rules : Prop where
  /-- 正解像を持っていないと、ミスに気付けない -/
  r1 : ∀ x, NoModel x → ¬ Sensitive x
  /-- 大雑把な正解像があってスキミングできないと、ミスで解釈に手間取り、印象に残る -/
  r2 : ∀ x, RoughModel x → ¬ Skims x → Sensitive x
  /-- 明確な正解像がないままスキミングすると、細かいところを飛ばすのでミスに気付かない -/
  r3 : ∀ x, ¬ ClearModel x → Skims x → ¬ Sensitive x
  /-- 明確な正解像があり（①：労力なしに分かる）、読む価値を近似判断する動機がある（②）と、
  ミスに敏感になる。寛容の原理で読む文章は価値が確定済みで動機がないので、この規則は当てはまらない -/
  r4 : ∀ x, ClearModel x → Screening x → Sensitive x

/-- 各段階の要因（筆者が引き受けている） -/
structure StageFacts : Prop where
  b  : NoModel beginner
  e1 : RoughModel elementary
  e2 : ¬ Skims elementary
  i1 : ¬ ClearModel intermediate
  i2 : Skims intermediate
  a1 : ClearModel advanced
  a2 : Screening advanced

/-! ## 「ミスへの敏感さは段階によって数回逆転する」 -/

/-- 列の中で、敏感さが「鈍感→敏感→鈍感」と「敏感→鈍感→敏感」の両方を含む -/
def ReversesTwice (l : List Thing) (s : Thing → Prop) : Prop :=
  (∃ a b c, Before l a b ∧ Before l b c ∧ ¬ s a ∧ s b ∧ ¬ s c) ∧
  (∃ a b c, Before l a b ∧ Before l b c ∧ s a ∧ ¬ s b ∧ s c)

/-- この文書の中心の主張。他の文書からはこの名前（実際には自動採番の ID）で参照する -/
def Thesis : Prop := ReversesTwice stages Sensitive

/-- 段階ごとの敏感さは主張しなくても、規則と要因から導ける。そこから「数回逆転」が出る。
前提に知能は出てこない（言語能力の要因と読む状況だけ）＝「知能というより言語能力に依存」（回答2） -/
theorem reverses (r : Rules) (f : StageFacts) : Thesis :=
  have sb : ¬ Sensitive beginner     := r.r1 _ f.b
  have se : Sensitive elementary     := r.r2 _ f.e1 f.e2
  have si : ¬ Sensitive intermediate := r.r3 _ f.i1 f.i2
  have sa : Sensitive advanced       := r.r4 _ f.a1 f.a2
  ⟨⟨beginner, elementary, intermediate, ⟨0, 1, rfl, rfl, by decide⟩, ⟨1, 2, rfl, rfl, by decide⟩, sb, se, si⟩,
   ⟨elementary, intermediate, advanced, ⟨1, 2, rfl, rfl, by decide⟩, ⟨2, 3, rfl, rfl, by decide⟩, se, si, sa⟩⟩

/-! ## ③と寛容の原理 -/

def HasVisibleMistakes (t : Thing) : Prop := Stmt s!"{t.name}には一読して気付けるレベルのミスが残っている"
def LowValue           (t : Thing) : Prop := Stmt s!"{t.name}は読む価値が低い"

def records : Doc := [
  -- ③「ミスを残してるような筆者は推敲の習慣がなく、その文章は読む価値が低いだろう」（「だろう」なので典型的）
  -- ミスは「読む価値」の代理指標。r4 の「動機があると敏感になる」の理由（目的と手段）
  .typically HasVisibleMistakes LowValue,
  -- 寛容の原理で読んでいると、明確な正解像があってもミスは印象に残りにくい（「とは思う」なので典型的）
  .typically (fun x => ClearModel x ∧ Charitable x) (fun x => ¬ Sensitive x)
]

/-! ## 文書

各文（`.sent`）は ID を持ち、どの文でもリンク・埋め込み・関係の対象にできる。
位置（`doc[1]`）ではなく ID で参照するので、挿入・並べ替えで参照先はずれない。
ID はエディタが自動採番する（ここでは読みやすさのため定義名と同じにしている）。 -/

def u_quora : Block :=
  .sent `LanguageAndMistakes.u_quora "Quoraに「知能が低い人ほど文章の誤字脱字が気になるって本当ですか？何故ですか？」という質問があったので、考えてみた。"
    [.mentions "Quora" QuoraP] []

def u_thesis : Block :=
  .sent `LanguageAndMistakes.u_thesis "自分の考えでは、文章の誤字や文法ミスなどがどのくらい気になるかは、知能というより言語能力に依存し、ミスへの敏感さは段階によって数回逆転する。"
    [.claim Thesis, .proof _ @reverses] []

def u_beginner : Block :=
  .sent `LanguageAndMistakes.u_beginner "まず、その言語の初学者はミスに気付けない。辞書や教科書を片手に英語の文章を読む英語初学者は、そもそも正解像を持ってないため、原文にミスがあっても自分の言語理解の間違いと区別ができない。"
    [.claim (∀ x, NoModel x → ¬ Sensitive x), .claim (NoModel beginner)] []

def u_elementary : Block :=
  .sent `LanguageAndMistakes.u_elementary "次に、その言語の初級者はミスに敏感にならざるを得ない。大雑把な正解像は持っているが、まだスキミングは出来ず、１単語ずつゆっくりと読むしかできないため、原文にミスがあると解釈に手間取り、印象に残る。"
    [.claim (∀ x, RoughModel x → ¬ Skims x → Sensitive x), .claim (RoughModel elementary ∧ ¬ Skims elementary)] []

def u_intermediate : Block :=
  .sent `LanguageAndMistakes.u_intermediate "中〜上級者はミスに鈍感になる。ある程度スキミングが出来るようになり、細かいニュアンスを飛ばして読むようになるので、そもそもあまりミスに気付かない。"
    [.claim (∀ x, ¬ ClearModel x → Skims x → ¬ Sensitive x), .claim (¬ ClearModel intermediate ∧ Skims intermediate)] []

def u_advanced1 : Block :=
  .sent `LanguageAndMistakes.u_advanced1 "それより上達すると逆にミスに敏感になる。①この段階の読者は明確な正解像を持っており、スキミングだろうが追加の労力なしにミスが分かるようになっているのと、"
    [.claim (∀ x, ClearModel x → Screening x → Sensitive x), .claim (ClearModel advanced)] []

def u_advanced2 : Block :=
  .sent `LanguageAndMistakes.u_advanced2 "②既に大量の文章を習慣的・選択的に読むようになっていることと、③一読して気付けるレベルのミスを残してるような筆者は推敲の習慣がなく、その文章は読む価値が低いだろうことから、読み進めるべきかの判断のために逆にミスに敏感になる。"
    [.claim (Screening advanced), .typically HasVisibleMistakes LowValue,
     .reason (∀ x, ClearModel x → Screening x → Sensitive x) "③ミスは読む価値の代理指標なので、価値を判断したいならミスに敏感になる"] []

def u_charity : Block :=
  .sent `LanguageAndMistakes.u_charity [.str "それとは別に、読む価値があると何らかの（外部の）手段で確定した文章については、",
         .link `CharityPrinciple.root,  -- エディタでは [[寛容の原理]] と表示・入力する
         .str "で最も妥当な解釈を探しながら読むのが有益だと思う。ネイティブならミスは探そうとしなくてもそこにあるという感覚だが、それよりも重要で精緻な文意の復元タスクを行っているため、結果的にミスなどは印象に残りにくいとは思う。"]
    [.typically (fun x => ClearModel x ∧ Charitable x) (fun x => ¬ Sensitive x)] []

/-- ノートという単位はない。題は子を持つ文（根）にすぎず、他の文と同じく参照できる -/
def doc : Doc := [
  .sent `LanguageAndMistakes.root "言語能力とミスへの敏感さ" []
    [u_quora, u_thesis, u_beginner, u_elementary, u_intermediate, u_advanced1, u_advanced2, u_charity]
]


end LanguageAndMistakes
