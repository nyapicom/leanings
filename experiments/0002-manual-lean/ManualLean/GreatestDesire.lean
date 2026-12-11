import ManualLean.Basic

/-!
# 最大の欲求：世界の全貌を認識したい

元: `samples/最大の欲求：世界の全貌を認識したい.md`

骨子：
- 冒頭の文は「この文書は以前の2つの考えから考えを改めたもの」という関係を述べている（`Rel.revises`）。
- 欲求は `.wants`（誰の望みかを性質で指定）、「そのために〜」は `.means`（手段）として記録し、
  `Wanted` が手段をたどって広げる。記録は文書から取り出す（`doc.records`）ので、別に書かない。
  「〜するには〜が必要」は、必要条件（`→`）ではなく手段として読む（副作用まで望むことにしないため）。
- 「辿ればどこかで接地している」は、`Wanted` の定義そのものから出る定理（`Wanted.grounded`）。
- 「何故そうなったか」は、手段だった望みが記録された望みになる「自己目的化」（`SelfPurposed`）。
-/

namespace GreatestDesire
open Leanings

def me : Thing := ⟨"筆者"⟩

/-! ## 望みと手段の中身（未形式化の文） -/

/-- 望みと手段の中身は「人の性質」にする（誰の望みかを区別するため） -/
def WorldAll (x : Thing) : Prop := Stmt s!"{x.name}は世界の全貌を認識している"
def WorldModel (x : Thing) : Prop := Stmt s!"{x.name}の世界モデルが完全である"
def InfoField (x : Thing) : Prop := Stmt s!"{x.name}は情報量の多そうなフィールド・場面にいる"
def EnvAbility (x : Thing) : Prop := Stmt s!"{x.name}は情報量の多そうな場面に行くための環境や能力がある"
def KnowEng (x : Thing) : Prop := Stmt s!"{x.name}はエンジニアの文化や考え方を知っている"
def EngAbility (x : Thing) : Prop := Stmt s!"{x.name}はエンジニアになるための素養や能力がある"
def LeaderView (x : Thing) : Prop := Stmt s!"{x.name}はリーダーになってから見える光景を見ている"
def LeaderAbility (x : Thing) : Prop := Stmt s!"{x.name}はリーダーになる能力がある"
def DeepTalk (x : Thing) : Prop := Stmt s!"{x.name}は深い話を理解している"
def Prereq (x : Thing) : Prop := Stmt s!"{x.name}は前提となる知識を有している"
def FastAnalysis (x : Thing) : Prop := Stmt s!"{x.name}は構造分析を時短できる"
def KnowMath (x : Thing) : Prop := Stmt s!"{x.name}は数学を知っている"
def FreeHome (x : Thing) : Prop := Stmt s!"{x.name}は自宅の場所を自由にできる"
def RemoteWork (x : Thing) : Prop := Stmt s!"{x.name}はリモートワークできる環境と能力がある"
def JumpUnknown (x : Thing) : Prop := Stmt s!"{x.name}は知らないところに飛び込める"
def ActionSoil (x : Thing) : Prop := Stmt s!"{x.name}は知識だけでなく度胸やそのための環境など、行動の土壌がある"
def UpdateModel (x : Thing) : Prop := Stmt s!"{x.name}は世界モデルを更新する（追加情報を得る）"
def CutJudgment (x : Thing) : Prop := Stmt s!"{x.name}は判断を打ち切って行動する"
def AskPeople (x : Thing) : Prop := Stmt s!"{x.name}は人に聞く"
def AskAI (x : Thing) : Prop := Stmt s!"{x.name}はAIに意見を聞く"
def GoodThings (x : Thing) : Prop := Stmt s!"{x.name}は楽しい趣味や美しい物や快適な場所や美味い飯や面白い話に出会う"
def FEP (x : Thing) : Prop := Stmt s!"{x.name}は自由エネルギー原理に従って予測誤差を最小化する"
def NothingSpecial (x : Thing) : Prop := Stmt s!"{x.name}は成長の過程で特に何も無かった"

/-! ## 考える量（中庸） -/

def underthink : Thing := ⟨"考えなさ過ぎ"⟩
def moderate   : Thing := ⟨"ほどほどに考えて行動する"⟩
def overthink  : Thing := ⟨"考えすぎ"⟩
def thinkingLevels : List Thing := [underthink, moderate, overthink]
def Expands (x : Thing) : Prop := Stmt s!"{x.name}だと世界は広がる"

/-- 両端が悪く、間が良い。間が良いことは本文に明示されていないが、
「判断を打ち切って行動することもある」から筆者が引き受けていると読んだ（筆者に確認済み） -/
theorem golden (h1 : ¬ Expands underthink) (h2 : Expands moderate) (h3 : ¬ Expands overthink) :
    GoldenMean thinkingLevels Expands :=
  ⟨underthink, moderate, overthink, ⟨0, 1, rfl, rfl, by decide⟩, ⟨1, 2, rfl, rfl, by decide⟩, h1, h2, h3⟩

/-! ## 子どもの話（厳密な主張として） -/

def IsChild     (x : Thing) : Prop := Stmt s!"{x.name}は子どもである"
def LowModel    (x : Thing) : Prop := Stmt s!"{x.name}のモデルの精度は低すぎる"
def Unaware     (x : Thing) : Prop := Stmt s!"{x.name}は自分のモデルの精度が低いことに無自覚である"
def ObeyReason  (x : Thing) : Prop := Stmt s!"{x.name}が大人の言いなりになることには理がある"
def CompulsoryEdu : Prop := Stmt "義務教育が義務であることには理がある"

theorem child_obey
    (h1 : ∀ x, IsChild x → LowModel x)
    (h2 : ∀ x, LowModel x → Unaware x)
    (h3 : ∀ x, LowModel x → Unaware x → ObeyReason x) :
    ∀ x, IsChild x → ObeyReason x :=
  fun x hc => h3 x (h1 x hc) (h2 x (h1 x hc))

/-! ## リンク先（スタブ） -/

def stubs : Doc := [
  .sent `GreatestDesire.coverage "人としてのカバレッジを上げる" [] [],
  .sent `GreatestDesire.purpose "自分の存在目的" [] [],
  .sent `GreatestDesire.studyBook "千葉雅也『勉強の哲学』" [] [],
  .sent `GreatestDesire.kariKotei
    [.str "ドゥルーズの「仮固定」（", .link `GreatestDesire.studyBook (some Rel.source), .str "）"] [] [],
  .sent `GreatestDesire.buridan "ビュリダンのロバ" [] []
]

/-! ## 文書 -/

def doc : Doc := [
  .sent `GreatestDesire.root "最大の欲求：世界の全貌を認識したい" [] [
    -- 文書そのものについての文。関係（考えを改めた）を述べるためだけにある
    .sent `GreatestDesire.s_revise
      [.link `GreatestDesire.coverage (some Rel.revises), .str "や",
       .link `GreatestDesire.purpose (some Rel.revises), .str "について再考して思い直したこと。"] [] [],
    .sent `GreatestDesire.s_desire "自身の最大の欲求：世界の全貌を認識したい。言い換えると、自己の世界モデルを完全にしたい。"
      [.wants (· = me) WorldAll, .same WorldAll WorldModel] [
      .sent `GreatestDesire.s_means "そのために情報量の多そうなフィールドに行くし、情報量の多そうな場面に行くための環境や能力を得る必要もある。"
        [.means InfoField WorldModel, .means EnvAbility InfoField] [
        .sent `GreatestDesire.s_eng "エンジニアの文化や考え方を知るには、エンジニアになるための素養や能力が必要になる。リーダーになってから見える光景を見るには、リーダーになる能力が要求される。"
          [.means EngAbility KnowEng, .means LeaderAbility LeaderView,
           .means KnowEng InfoField, .means LeaderView InfoField] [],  -- 後ろ2つ（例示の目的は情報量の多い場面）は暗黙の前提
        .sent `GreatestDesire.s_deep "深い話を理解するには、前提となる知識を有していないといけない。"
          [.means Prereq DeepTalk, .means DeepTalk InfoField] [],
        .sent `GreatestDesire.s_math "数学を知っていると構造分析の時短になる。"
          [.means KnowMath FastAnalysis, .means FastAnalysis WorldModel] [],
        .sent `GreatestDesire.s_remote "リモートワークできる環境と能力を得ることで、自宅の場所を自由にできる。"
          [.means RemoteWork FreeHome, .means FreeHome InfoField] [],
        .sent `GreatestDesire.s_soil "知らないところに飛び込むには、知識だけでなく度胸やそのための環境など、行動の土壌が必要になると思う。"
          [.means ActionSoil JumpUnknown, .means JumpUnknown InfoField] []
      ],
      .sent `GreatestDesire.s_judge "情報量の多さの判断は現在持っている世界モデルで行う。"
        [.claim (Stmt "情報量の多さの判断は現在持っている世界モデルで行う")] [
        .sent `GreatestDesire.s_kari
          [.link `GreatestDesire.studyBook, .str "で語られてるドゥルーズの「仮固定」に似てる。何も足場のない状況で判断はできないので、今持ってるモデルから判断する。"]
          [.relate Rel.similar `GreatestDesire.s_judge `GreatestDesire.kariKotei] [
          .sent `GreatestDesire.s_child "子どもはモデルの精度が低すぎるし、低いがゆえにそのことに無自覚なので、大人の言いなりになることにも理がある。義務教育が義務である所以。"
            [.claim (∀ x, IsChild x → LowModel x), .claim (∀ x, LowModel x → Unaware x),
             .claim (∀ x, LowModel x → Unaware x → ObeyReason x), .proof _ @child_obey,
             .claim ((∀ x, IsChild x → ObeyReason x) → CompulsoryEdu)] []
        ],
        .sent `GreatestDesire.s_cut "今のモデルは不完全な仮のものに過ぎないと自覚しているので、モデル自体を更新するために（追加情報を得るために）判断を打ち切って行動することもある。"
          [.means UpdateModel WorldModel, .means CutJudgment UpdateModel] [
          .sent `GreatestDesire.s_buridan
            [.str "人間もしばしば", .link `GreatestDesire.buridan, .str "に陥る。ただしこれは解像度が上がれば避けられるんじゃね？と思ってる。"]
            [.claim (Stmt "人間もしばしばビュリダンのロバに陥る"),
             .conjecture (Stmt "ビュリダンのロバは解像度が上がれば避けられる")] [],
          .sent `GreatestDesire.s_balance "考えすぎても行動できなくて世界は広がらないし、考えなさ過ぎても世界は広がらない。"
            [.claim (¬ Expands overthink), .claim (¬ Expands underthink),
             .claim (Expands moderate),  -- 本文には明示されていない（筆者に確認済み）
             .claim (GoldenMean thinkingLevels Expands), .proof _ @golden] []
        ],
        .sent `GreatestDesire.s_ask "人に聞くこともある。「その人に聞いたら視界がひらけるかもしれない」という自分のモデルを信じて聞くことになる。AIに意見を聞くこともある。"
          [.means AskPeople UpdateModel, .means AskAI UpdateModel] []
      ],
      .sent `GreatestDesire.s_why "何故そうなったかは、世界を広げることで良いことがあったからだと思う。"
        [] [
        .sent `GreatestDesire.s_kid "子どものうちは、世界を広げることで想像もしてなかった楽しい趣味や美しい物や快適な場所や美味い飯や面白い話に出会えた経験や、想定外の精巧なロジックを見て驚いた経験から、世界を広げると良いことがあると学習したのだろう。"
          [.conjecture (Stmt "子どもの頃、世界を広げると良いことがあると学習した")] [],
        .sent `GreatestDesire.s_adult "大人になってからは、世界を効率的に広げられた経験そのもの。"
          [] [
          .sent `GreatestDesire.s_clicker "投資やクッキークリッカーではそのうち数字の持っている意味を意識することが無くなるように、最終的に自己目的化する。"
            [] [
            .sent `GreatestDesire.s_ground "何か重要な指標があったとき、重要な指標を増やすものも重要だし、「重要な指標を増やすもの」を増やすものも重要となる。結果として、辿ればどこかで接地しているが、指標そのものからは徐々に離れていく。"
              [.proof _ @Wanted.grounded] []  -- 一般的な定理なので文書の中に置ける
          ]
        ]
      ],
      .sent `GreatestDesire.s_instinct "割と本能のままでは？と思っている。"
        [.conjecture (Stmt "この欲求は割と本能のままである")] [
        .sent `GreatestDesire.s_fep "脳モデルの有力な仮説の一つである自由エネルギー原理そのものなので。"
          [.same WorldModel FEP] [],
        .sent `GreatestDesire.s_others "なので、成長の過程で特に何か無ければ他の人もデフォルトでこうなるのでは？と心のなかでは思っている。"
          [.guess (.wants NothingSpecial WorldAll)] []  -- 他の人の望みも同じ書き方。推測なので guess
      ]
    ]
  ]
]

/-! ## 文書についての主張・証明（文の ID で結びつける層）

記録は文書から取り出す（`doc.records`）ので、記録を別に書かない。
文書についての主張・証明は文書の中に置くと循環するので、ここに置いて文の ID で結びつける。 -/

/-- 「最大の欲求」：この文書の筆者の望みは、どれもたどれば WorldAll に接地している -/
theorem greatest {p} (h : Wanted doc.records me p) :
    ∃ who g, Block.wants who g ∈ doc.records ∧ who me ∧ g = WorldAll :=
  let ⟨who, g, hm, hw⟩ := h.grounded
  ⟨who, g, hm, hw, by
    simp [doc, Block.flat, Block.flatList] at hm
    exact hm.2⟩

/-- 例：エンジニアの素養を得ることも（手段として）望んでいる -/
example : Wanted doc.records me EngAbility :=
  have h0 : Wanted doc.records me WorldAll   := .recorded (who := (· = me)) (by simp [doc, Block.flat, Block.flatList]) rfl
  have h1 : Wanted doc.records me WorldModel := .same h0 (.recorded (by simp [doc, Block.flat, Block.flatList]))
  have h2 : Wanted doc.records me InfoField  := .means h1 (by simp [doc, Block.flat, Block.flatList])
  have h3 : Wanted doc.records me KnowEng    := .means h2 (by simp [doc, Block.flat, Block.flatList])
  .means h3 (by simp [doc, Block.flat, Block.flatList])

/-- 「何故そうなったか」の推測：子どもの頃は「良いこと」の手段として世界を広げていた -/
def past : List Block := [
  .wants (· = me) GoodThings,
  .means WorldAll GoodThings
]

theorem selfPurposed : SelfPurposed past doc.records me WorldAll :=
  ⟨.means (g := GoodThings) (.recorded (who := (· = me)) (by simp [past]) rfl) (by simp [past]),
   ⟨GoodThings, by simp [past]⟩,
   ⟨(· = me), by simp [doc, Block.flat, Block.flatList], rfl⟩⟩

def attached : Attached := [
  (`GreatestDesire.s_desire, .proof _ @greatest),
  (`GreatestDesire.s_why, .conjecture (SelfPurposed past doc.records me WorldAll)),
  (`GreatestDesire.s_why, .proof _ @selfPurposed)
]

end GreatestDesire
