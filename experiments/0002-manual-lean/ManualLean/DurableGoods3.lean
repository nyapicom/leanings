import ManualLean.Basic

/-!
# 耐久財（v3）：「穴あき文」を単位にする

ユーザーが書いた手順をそのまま再現する。
1. 「食器は1位以外捨てるべき」を書く（1単位）
2. 条件を精緻化した文を書く（1単位）
3. 条件 A〜D と判定「X が A∧B∧C∧D なら X は1位以外捨てるべき」を切り出す
4. 「食器なら1位以外捨てるべき」を関数適用で作る

単位はすべて「穴あき文」。穴0個＝主張、穴1個＝性質・概念（「Xは食器」）、穴2個＝関係。
-/

namespace DurableGoods3
open Leanings

/-- 穴を埋めるもの（議論領域の個体）。名前だけ持つ。 -/
abbrev Thing := Concept

/-! ### 1. 最初の文（穴0個） -/
def u1 : Prop := Stmt "食器は1位以外捨てるべき"

/-! ### 2. 精緻化した文（穴0個） -/
def u2 : Prop := Stmt "連続使用で効用が逓減しない、使用時の損耗が誤差、一機会に一つしか使えない、保有コストが持続的にかかるような耐久財は1位以外捨てるべき"

/-! ### 3. 穴あき文に分解する（穴1個） -/
def A (x : Thing) : Prop := Stmt s!"{x.name}は連続使用で効用が逓減しない"
def B (x : Thing) : Prop := Stmt s!"{x.name}は使用時の損耗が誤差"
def C (x : Thing) : Prop := Stmt s!"{x.name}は一機会に一つしか使えない"
def D (x : Thing) : Prop := Stmt s!"{x.name}は保有コストが持続的にかかる"
def KeepBest (x : Thing) : Prop := Stmt s!"{x.name}は1位以外捨てるべき"
/-- 名詞も穴1個の文として扱う：「食器」＝「Xは食器」 -/
def IsDish (x : Thing) : Prop := Stmt s!"{x.name}は食器"

/-- 判定関数「X が A∧B∧C∧D なら X は1位以外捨てるべき」 -/
def Law : Prop := ∀ x, A x ∧ B x ∧ C x ∧ D x → KeepBest x

/- u2 は Stmt のまま、Law は構造を持つ。両者が同じ意味かは機械的には分からない。
「筆者はこの2つを同じだと考えている」という記録になる（init.md の「同値だと考えている」記号）。 -/
-- 記録は文書 `doc` の `.same u2 Law`（末尾）

/-! ### 4. 「食器なら1位以外捨てるべき」 -/

/-- 名詞を述語にしたので、「食器なら」は「∀X, Xが食器なら」になる -/
def DishesKeep : Prop := ∀ x, IsDish x → KeepBest x

/-- 「食器は A〜D を満たす」（これも筆者の主張。今は仮定として受け取る） -/
def DishesABCD : Prop := ∀ x, IsDish x → A x ∧ B x ∧ C x ∧ D x

/-- 関数適用（正確には合成）。前提は型に現れる -/
theorem dishes_keep (law : Law) (h : DishesABCD) : DishesKeep :=
  fun x hx => law x (h x hx)

-- u1 と DishesKeep の関係も「同じと考えている」の記録になる（`doc` の `.same u1 DishesKeep`）

/-! ### 個体を名前で直接置く書き方との比較
「食器」を個体 `⟨"食器"⟩` にすると、`KeepBest dishes` が u1 と `rfl` で一致する。
述語にすると一致しないが、「食器は耐久財」のような概念どうしの包含も同じ形で書ける。 -/
def dishes : Thing := ⟨"食器"⟩
example : KeepBest dishes = u1 := rfl

/-! ### 文書と「同じと考えている」の検査 -/

def doc : Doc := [
  .claim u1,
  .claim u2,
  .sameP u2 Law,
  .proof (Law → DishesABCD → DishesKeep) dishes_keep,
  .sameP u1 DishesKeep
]

/-- 記録は u1 → DishesKeep の向きだけだが、逆向きも導ける（対称律） -/
example : ThinksSame doc (Claim DishesKeep) (Claim u1) :=
  .symm (.recorded (by simp [doc]))

/-- 記録されていない組は導けない、ということは Lean の中では示せない（記録は開いている）。
導けた組だけが「筆者が同じと考えている」。 -/
example : Equivalence (@ThinksSame doc Unit) := ThinksSame.equivalence doc

end DurableGoods3
