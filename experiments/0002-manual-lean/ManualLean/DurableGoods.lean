import ManualLean.Basic

/-!
# 耐久財は最上のもの以外捨てるべき

元: `samples/耐久財は最上のもの以外捨てるべき.md`

各定義の docstring に元の文を書いている。`S1`〜`S10` は元の文の番号（notes/01-耐久財.md の対応表を参照）。
Lean は定義を使う前に書く必要があるので、結論を先に書いた S1 だけは末尾に置いている。
-/

namespace DurableGoods
open Leanings

/-! ## 概念 -/

/-- 耐久財（の種類） -/
abbrev Good := Concept

def dishes   : Good := ⟨"食器"⟩
def clothes  : Good := ⟨"服"⟩
def knife    : Good := ⟨"包丁"⟩
def tools    : Good := ⟨"工具"⟩
def dotfiles : Good := ⟨"dotファイル"⟩

/-! ## S2 の4条件 -/

/-- 連続使用で効用が逓減しない -/
opaque NoDiminishing : Good → Prop
/-- 使用時の損耗が誤差 -/
opaque NegligibleWear : Good → Prop
/-- 一機会に一つしか使えない -/
opaque OneAtATime : Good → Prop
/-- 保有コストが持続的にかかる -/
opaque HoldingCost : Good → Prop

/-- 効用が最上の物以外捨てるのが最適 -/
opaque KeepOnlyBest : Good → Prop
/-- 同率一位くらいのものを複数ローテーションするのが最適 -/
opaque RotateTopTier : Good → Prop

/-! ## S2, S3：主張（論理層では Prop として定義するだけ。真かどうかは示さない） -/

/-- S2「耐久財は以下の条件を満たす場合、効用が最上の物以外捨てるのが最適になる。」 -/
def MainClaim : Prop :=
  ∀ g, NoDiminishing g → NegligibleWear g → OneAtATime g → HoldingCost g → KeepOnlyBest g

/-- S3「1つ目の条件が満たされない（使用ごとに効果が逓減する）としても、
同率一位くらいのものを複数ローテーションすれば解決する。」 -/
def RotationClaim : Prop :=
  ∀ g, ¬ NoDiminishing g → NegligibleWear g → OneAtATime g → HoldingCost g → RotateTopTier g

-- 記述層：筆者はこれらを主張している（証明はない）
def s2 : Asserts MainClaim := { note := "効用の議論は省略されている" }
def s3 : Asserts RotationClaim := {}

/-! ## S4〜S6：食器 -/

/-- S4「食器なら、シチュエーションごとの同率一位くらいの食器だけで毎日ローテーションする。」
「同様の理屈」＝ RotationClaim の適用。仮定がすべて型に現れる。 -/
theorem dishes_rotate
    (rot : RotationClaim)                  -- S3 に依存
    (h1 : ¬ NoDiminishing dishes)          -- 本文には書かれていない（暗黙の前提）
    (h2 : NegligibleWear dishes)           -- S5b
    (h3 : OneAtATime dishes)               -- 本文には書かれていない
    (h4 : HoldingCost dishes)              -- 本文には書かれていない
    : RotateTopTier dishes :=
  rot dishes h1 h2 h3 h4

/-- 「最上以外を捨てるのは勿体ない」 -/
opaque Wasteful : Good → Prop

/-- S5a「勿体ない気がするのは幻想」 -/
def s5a : Asserts (¬ Wasteful dishes) := {}
/-- S5b「仮に毎日使ったところで、食器の損耗など微々たるもの」 -/
def s5b : Asserts (NegligibleWear dishes) := {}
/-- S5 の「で」：S5b を根拠に S5a -/
def s5 : Believes (NegligibleWear dishes) (¬ Wasteful dishes) := {}

/-- S6「その誤差レベルの損耗を恐れて大昔に百均か何かで買った全然気に入ってない食器を使い続けても、
１日のクオリティーが下がるだけで、得られるものと全く釣り合っていない。」（未形式化） -/
opaque S6 : Prop
def s6 : Believes S6 (¬ Wasteful dishes) := {}

/-! ## S7〜S9：服 -/

/-- S7「服なら、シチュエーションごとの同率一位くらいの服だけでローテーションする。」
S8「服も耐久財なので、同様の理屈で、上位互換があるものを残して着続けるメリットがない。」
S8 は S7 の言い換え。「服も耐久財」は `clothes : Good` という型で表されている。 -/
theorem clothes_rotate
    (rot : RotationClaim)
    (h1 : ¬ NoDiminishing clothes)
    (h2 : NegligibleWear clothes)          -- S9 で疑わしいと認めている
    (h3 : OneAtATime clothes)
    (h4 : HoldingCost clothes)
    : RotateTopTier clothes :=
  rot clothes h1 h2 h3 h4

/-- 損耗が目に見える頃には、流行・シーズン・好みのどれかが変わっていて、そもそも買い替え時である -/
opaque ReplacedBeforeWearMatters : Good → Prop

/-- S9「ただし食器よりは損耗が目に見えるが、その頃には流行・シーズン・好みのどれかが
変わっていたりするので、そもそも買い替え時ではある。」
条件2そのものではなく「損耗が判断に影響しない」で条件2の代わりにしている。 -/
def s9 : Believes (ReplacedBeforeWearMatters clothes) (NegligibleWear clothes) :=
  { note := "厳密には条件2の弱化。条件2を一般化するリファクタリングの候補" }

/-! ## S10：ほかの耐久財 -/

/-- S10「包丁や工具やdotファイルなどにも同様のことが言える。」
「同様のこと」が S2 と S3 のどちらを指すかは曖昧なので、両方を許している。 -/
def S10 : Prop := ∀ g ∈ [knife, tools, dotfiles], KeepOnlyBest g ∨ RotateTopTier g
def s10 : Believes (MainClaim ∧ RotationClaim) S10 :=
  { note := "各条件を満たすかは確かめていない。dotファイルは物理的な耐久財ではない" }

/-! ## S1：冒頭の結論（行動方針） -/

/-- 個々の持ち物 -/
structure Item where
  kind : Good
  name : String

/-- 持ち物の点数（100点満点） -/
opaque score : Item → Nat
/-- 捨てる -/
opaque Discard : Item → Prop

/-- S1「80点未満の耐久財は全て捨てる。」 -/
def Policy80 : Prop := ∀ i : Item, score i < 80 → Discard i

def s1 : Adopts Policy80 := {}
/-- 「最上」を「80点以上」で近似した運用ルール。S2 から厳密には出ない。 -/
def s1_from_s2 : Believes MainClaim Policy80 := { note := "最上 ≈ 80点以上 という近似" }

end DurableGoods
