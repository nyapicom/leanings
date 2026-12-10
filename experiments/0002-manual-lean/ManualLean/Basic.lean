/-!
# 記述層の語彙（叩き台）

人間の推論を「データ」として記録するための定義。
ここで作った値は、どれも論理層の証明にはならない。
（axiom を使わない方針：ADR 0002）
-/

namespace Leanings

/-- 筆者は `p` を主張している。根拠は書かれていないか、経験則に基づく。証明ではない。 -/
structure Asserts (p : Prop) : Type where
  note : String := ""

/-- 筆者は `premise` から `conclusion` が言えると考えている。証明ではない。 -/
structure Believes (premise conclusion : Prop) : Type where
  note : String := ""

/-- 筆者は `p` を行動方針として採用している（「〜する」「〜したい」）。 -/
structure Adopts (p : Prop) : Type where
  note : String := ""

/-- 名前で識別される概念。中身は未形式化。
`opaque X : Type` だと要素を作れない（Nonempty が示せない）ので、名前の入れ物にしている。 -/
structure Concept where
  name : String
  deriving Inhabited

/-- 穴を埋めるもの（議論領域の個体）。名詞は「Xは食器」のような述語で表す（ADR 0002 経過メモ） -/
abbrev Thing := Concept

/-! ## v2 で追加：本文をデータとして持つ -/

/-- 本文の断片：文字列か、文中のリンク（Obsidian の `[[…]]`）。
リンク先は値ではなく名前（実際には自動採番の ID）で持つ。値で持つと、ノートどうしの
相互リンク（A→B→A）が作れない（定義の循環・import の循環になる）。
名前なので Lean はリンク先の存在を確かめない。存在確認は `LinkCheck.lean` で行う。
`alias` は `[[X|表示名]]` の表示名。なければリンク先のタイトルを表示する。 -/
inductive Inline where
  | str (s : String)
  | link (target : Lean.Name) (alias : Option String := none)
  deriving DecidableEq, Inhabited

/-- 本文。文字列とリンクの列 -/
abbrev Text := List Inline

instance : Coe String Text := ⟨fun s => [.str s]⟩

/-- 未形式化の文。テキストそのものが命題を決める（同じテキストなら同じ命題）。
テキストにはリンクを含められる（「xは[[寛容の原理]]で読んでいる」）。
一般化した述語（`fun g => Stmt s!"{g.name}は…"`）を具体化すると、元の文に `rfl` で戻る。 -/
opaque Stmt : Text → Prop

/-- 文書の1ブロック。文書の順序（＝書いた順序）は `Doc` のリストの順で持つ。
Lean の定義順（依存順）とは別に管理できる。 -/
inductive Block : Type 1 where
  /-- 形式化しない地の文 -/
  | text (s : Text)
  /-- 主張。`p` は論理層の命題で、本文中ではその文として表示される -/
  | claim (p : Prop)
  /-- 主張 `target` への根拠。形式化せず、自然言語のまま結びつける -/
  | reason (target : Prop) (s : Text)
  /-- 主張 `p` は（型に現れる仮定のもとで）厳密に導かれる -/
  | proof (p : Prop) (pf : p)
  /-- 筆者は `p` と `q` を同じ意味だと考えている（記録） -/
  | same (p q : Prop)
  /-- 筆者は「P なら典型的には Q」と考えている（記録） -/
  | typically {α : Type} (p q : α → Prop)
  /-- 筆者は `p` を推測として述べている（「〜かもしれない」）。引き受けた主張ではない -/
  | conjecture (p : Prop)
  /-- `source` が `p` を述べている・問うている（言及）。筆者は `p` を引き受けていない -/
  | mentions (source : Text) (p : Prop)
  /-- 原文の一部（1文でも複数文でも、文の一部でもよい）と、それに対応づけた形式的な記述。
  対応は「近くに置く」のではなく、この入れ子で明示する -/
  | unit (text : Text) (formal : List Block)

abbrev Doc := List Block

/-- ノート（Obsidian の1ファイルに当たる）。リンク先になる単位の1つ。
本文のないノート（`doc := []`）は、まだ書かれていないリンク先（スタブ） -/
structure Note : Type 1 where
  title : String
  doc : Doc := []

/-! ## 「筆者が同じだと考えている」関係

文書に記録された `.same p q` から生成される同値閉包。
A と B を同じと考えるなら B と A も同じと考えているはずなので、
反射律・対称律・推移律を定義そのものに入れている。 -/

inductive ThinksSame (doc : Doc) : Prop → Prop → Prop where
  | recorded {p q : Prop} : Block.same p q ∈ doc → ThinksSame doc p q
  | refl (p : Prop) : ThinksSame doc p p
  | symm {p q : Prop} : ThinksSame doc p q → ThinksSame doc q p
  | trans {p q r : Prop} : ThinksSame doc p q → ThinksSame doc q r → ThinksSame doc p r

/-- 定義から、どの文書についても同値関係になる -/
theorem ThinksSame.equivalence (doc : Doc) : Equivalence (ThinksSame doc) :=
  ⟨ThinksSame.refl, ThinksSame.symm, ThinksSame.trans⟩

instance (doc : Doc) : Std.Refl (ThinksSame doc) := ⟨ThinksSame.refl⟩
instance (doc : Doc) : Std.Symm (ThinksSame doc) := ⟨fun _ _ => ThinksSame.symm⟩

/-! ## 「典型的には言えると考えている」関係

文書に記録された `.typically P Q` から、System P（Kraus, Lehmann, Magidor 1990）の規則で生成する。
推移律は持たない。
- 「例外なく」は新しい関係にせず、Lean の `→`（仮定として受け取る）で表す。
- 例外なく言える側の合成（`rw`：典型的に P⇝Q、例外なく Q→R ⇒ 典型的に P⇝R）は成り立つ。
- 逆（例外なく P→Q、典型的に Q⇝R ⇒ 典型的に P⇝R）は成り立たない（ペンギンの例）。 -/

inductive Typically (doc : Doc) {α : Type} : (α → Prop) → (α → Prop) → Prop where
  | recorded {p q} : Block.typically p q ∈ doc → Typically doc p q
  /-- 反射律 -/
  | refl (p) : Typically doc p p
  /-- 左の論理的同値 -/
  | lle {p p' q} : (∀ x, p x ↔ p' x) → Typically doc p q → Typically doc p' q
  /-- 右弱化 -/
  | rw {p q r} : Typically doc p q → (∀ x, q x → r x) → Typically doc p r
  /-- Cut -/
  | cut {p q r} : Typically doc p q → Typically doc (fun x => p x ∧ q x) r → Typically doc p r
  /-- 慎重単調性 -/
  | cm {p q r} : Typically doc p q → Typically doc p r → Typically doc (fun x => p x ∧ q x) r
  /-- Or -/
  | or {p q r} : Typically doc p r → Typically doc q r → Typically doc (fun x => p x ∨ q x) r
  /-- And（System P では導出可能だが、使いやすさのために入れている） -/
  | and {p q r} : Typically doc p q → Typically doc p r → Typically doc p (fun x => q x ∧ r x)

/-- 例外なく言えることは、典型的にも言える -/
theorem Typically.of_strict {doc : Doc} {α : Type} {p q : α → Prop} (h : ∀ x, p x → q x) :
    Typically doc p q :=
  .rw (.refl p) h

instance (doc : Doc) {α : Type} : Std.Refl (@Typically doc α) := ⟨Typically.refl⟩

/-! ## 「Y は X より狭い」（必要条件だが同一ではない）

「X と Y は同一ではないが、X でないと Y はできない」。述語を集合とみたときの真部分集合。
記録から閉包を作る関係と違い、中身が定義されているので、律は定理として証明できる。 -/

def Narrower {α : Type} (y x : α → Prop) : Prop :=
  (∀ a, y a → x a) ∧ ¬ (∀ a, x a → y a)

/-- 非反射律 -/
theorem Narrower.irrefl {α : Type} (x : α → Prop) : ¬ Narrower x x :=
  fun ⟨_, h⟩ => h (fun _ hx => hx)

/-- 推移律 -/
theorem Narrower.trans {α : Type} {z y x : α → Prop}
    (hzy : Narrower z y) (hyx : Narrower y x) : Narrower z x :=
  ⟨fun a hz => hyx.1 a (hzy.1 a hz),
   fun hxz => hyx.2 (fun a hx => hzy.1 a (hxz a hx))⟩

instance {α : Type} : Std.Irrefl (@Narrower α) := ⟨Narrower.irrefl⟩
instance {α : Type} : Trans (@Narrower α) (@Narrower α) (@Narrower α) := ⟨Narrower.trans⟩

/-- 狭い側が確認できれば、広い側のチェックになる（逆は言えない） -/
theorem Narrower.check {α : Type} {y x : α → Prop} (h : Narrower y x) {a : α} (hy : y a) : x a :=
  h.1 a hy

/-- 代理指標によるチェック：観測できる `obs` が、典型的には正しい版 `cor` を意味し、
`cor` が `x` より狭いなら、`obs` を確認すれば典型的には `x` が言える -/
theorem Narrower.proxyCheck {doc : Doc} {α : Type} {obs cor x : α → Prop}
    (hobs : Typically doc obs cor) (h : Narrower cor x) : Typically doc obs x :=
  .rw hobs h.1

/-! ## 列の順序（段階・時系列）

リスト `l` の中で `x` が `y` より前にある。段階や時系列のように、並びそのものが意味を持つときに使う。
UI ではタイムラインとして描ける。 -/

def Before {α : Type} (l : List α) (x y : α) : Prop :=
  ∃ i j : Nat, l[i]? = some x ∧ l[j]? = some y ∧ i < j

end Leanings
