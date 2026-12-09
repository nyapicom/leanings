import ManualLean.Basic

/-!
# 耐久財（v4）：服と食器は結論が同じで推論が違った

v3 からの変更：
1. 「例外なく」（Lean の `→` を仮定で受け取る）と「典型的には」（`Typically`）を区別する。
2. 「服も同様の理屈で」が筆者自身の S9 と矛盾することを、機械的に示す。
3. 条件「損耗が誤差」を、それが果たしている役割「最上を集中的に使っても損をしない」に抽象化し、
   食器と服を同じ法則に戻す（ユーザーと合意した見方B）。
-/

namespace DurableGoods4
open Leanings

/-! ## 単位（穴あき文） -/

def IsDish    (x : Thing) : Prop := Stmt s!"{x.name}は食器"
def IsClothes (x : Thing) : Prop := Stmt s!"{x.name}は服"

def A (x : Thing) : Prop := Stmt s!"{x.name}は連続使用で効用が逓減しない"
def B (x : Thing) : Prop := Stmt s!"{x.name}は使用時の損耗が誤差"
def C (x : Thing) : Prop := Stmt s!"{x.name}は一機会に一つしか使えない"
def D (x : Thing) : Prop := Stmt s!"{x.name}は保有コストが持続的にかかる"
def KeepBest (x : Thing) : Prop := Stmt s!"{x.name}は1位以外捨てるべき"

/-- 服について S9 で出てきた理由 -/
def ReplacedBeforeWear (x : Thing) : Prop :=
  Stmt s!"{x.name}は損耗が問題になる頃には、流行・シーズン・好みのどれかが変わっていて買い替え時である"

/-- 抽象化した条件：B が法則の中で果たしていた役割 -/
def E (x : Thing) : Prop := Stmt s!"{x.name}は最上のものを集中的に使っても損をしない"

/-! ## v3 の法則と、「服も同様の理屈で」の矛盾 -/

/-- v3 の法則 -/
def Law : Prop := ∀ x, A x ∧ B x ∧ C x ∧ D x → KeepBest x

/-- 「服も同様の理屈で」Law を当てはめるには「服の損耗は誤差」を引き受ける必要がある。
一方で筆者は S9 で「服は食器よりは損耗が目に見える」を引き受けている。
両方を例外なしの主張として受け取ると、服が1着でもあれば矛盾する。 -/
theorem clothes_same_reasoning_inconsistent
    (sameReasoning : ∀ x, IsClothes x → B x)     -- 「同様の理屈で」に必要な前提
    (s9 : ∀ x, IsClothes x → ¬ B x)              -- S9「損耗が目に見える」
    (x : Thing) (hx : IsClothes x) : False :=
  s9 x hx (sameReasoning x hx)

/-! ## 見方B：条件を役割で抽象化した法則 -/

def Law' : Prop := ∀ x, A x ∧ E x ∧ C x ∧ D x → KeepBest x

/-- 古い法則は新しい法則から導ける（過去の思考の再評価：Law を使っていた推論はそのまま生き残る） -/
theorem law_of_law' (law' : Law') (bE : ∀ x, B x → E x) : Law :=
  fun x ⟨a, b, c, d⟩ => law' x ⟨a, bE x b, c, d⟩

/-! ## 食器：例外なく言える推論 -/

theorem dishes_keep
    (law' : Law')
    (bE : ∀ x, B x → E x)                                   -- 損耗が誤差なら、集中的に使っても損をしない
    (dish : ∀ x, IsDish x → A x ∧ B x ∧ C x ∧ D x)         -- 食器は4条件を満たす
    : ∀ x, IsDish x → KeepBest x :=
  fun x hx => law_of_law' law' bE x (dish x hx)

/-! ## 服：典型的に言える推論 -/

def doc : Doc := [
  -- S9「その頃には流行・シーズン・好みのどれかが変わっていたりする」：「たりする」なので典型的
  .typically IsClothes ReplacedBeforeWear
]

/-- 服の結論は「典型的には」になる。推論の中に典型的な段が1つでもあれば、結論も典型的になる。
使っている合成は、典型的な段の後ろに例外なしの段をつなぐ形（`and` と `rw`）だけ。 -/
theorem clothes_keep
    (law' : Law')
    (rE : ∀ x, ReplacedBeforeWear x → E x)                 -- 買い替え時が先に来るなら、集中的に使っても損をしない
    (cl : ∀ x, IsClothes x → A x ∧ C x ∧ D x)              -- 服は A, C, D を満たす
    : Typically doc IsClothes KeepBest :=
  have hR : Typically doc IsClothes ReplacedBeforeWear := .recorded (by simp [doc])
  have hACD : Typically doc IsClothes (fun x => A x ∧ C x ∧ D x) := .of_strict cl
  .rw (.and hR hACD) (fun x ⟨r, a, c, d⟩ => law' x ⟨a, rE x r, c, d⟩)

end DurableGoods4
