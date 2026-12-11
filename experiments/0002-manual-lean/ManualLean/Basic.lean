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

/-- 関係が定義に含める律。閉包を作るときに使う -/
structure Laws where
  refl  : Bool := false
  symm  : Bool := false
  trans : Bool := false
  deriving DecidableEq, Inhabited, Repr

/-- 文どうしの関係の種類。プリセット（`Rel.*`）とユーザーの独自定義を同じ形で持つ -/
structure RelKind where
  name : String
  laws : Laws := {}
  deriving DecidableEq, Inhabited, Repr

/-- 本文の断片：文字列か、文中のリンク（Obsidian の `[[…]]`）。
`kind` がなければただの参照。あれば「この文 →（kind）→ リンク先」という関係も表す。
`rev` なら向きを逆にする（「リンク先 →（kind）→ この文」）。逆向きの関係名は作らず、表示の矢印の向きだけを変える。
リンク先は値ではなく名前（実際には自動採番の ID）で持つ。値で持つと、ノートどうしの
相互リンク（A→B→A）が作れない（定義の循環・import の循環になる）。
名前なので Lean はリンク先の存在を確かめない。存在確認は全文書を集めた `Graph.lean` で行う。
`alias` は `[[X|表示名]]` の表示名。なければリンク先のタイトルを表示する。 -/
inductive Inline where
  | str (s : String)
  | link (target : Lean.Name) (kind : Option RelKind := none) (rev : Bool := false)
      (alias : Option String := none)
  deriving DecidableEq, Inhabited

/-- 本文。文字列とリンクの列 -/
abbrev Text := List Inline

instance : Coe String Text := ⟨fun s => [.str s]⟩

/-- 命題としての同一性に関係するのは、文字列とリンク先だけ。
表示名（`[[X|これ]]` の「これ」）と、関係の種類・向きは表示のための情報なので落とす。 -/
def Text.erase (t : Text) : Text :=
  t.map fun
    | .link n _ _ _ => .link n
    | i => i

/-- 命題の中身（`Stmt` から使う）。直接は使わない -/
opaque StmtCore : Text → Prop

/-- 未形式化の文。テキストそのものが命題を決める（同じテキストなら同じ命題）。
テキストにはリンクを含められる（「xは[[寛容の原理]]で読んでいる」）。
指示語はリンクにすると、指す先の ID が命題に入る（`[[s12|これ]]は重要だ` と `[[s40|これ]]は重要だ` は別の命題）。
表示名は命題に入らない（`[[s12|これ]]` と `[[s12|それ]]` は同じ命題）。
一般化した述語（`fun g => Stmt s!"{g.name}は…"`）を具体化すると、元の文に `rfl` で戻る。 -/
def Stmt (t : Text) : Prop := StmtCore t.erase

/-- 指示語をリンクにすると、指す先が違えば別の命題、表示名だけ違えば同じ命題 -/
example : Stmt [.link `s12 (alias := some "これ"), .str "は重要だ"]
        = Stmt [.link `s12 (alias := some "それ"), .str "は重要だ"] := rfl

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
  /-- 筆者は `p` と `q` を同じ意味だと考えている（記録）。穴の数によらず1つの形：
  性質（穴1個）は `α := Thing`、主張（穴0個）は `α := Unit`（`Block.sameP` を使う） -/
  | same {α : Type} (p q : α → Prop)
  /-- 筆者は「P なら典型的には Q」と考えている（記録） -/
  | typically {α : Type} (p q : α → Prop)
  /-- 筆者は `p` を推測として述べている（「〜かもしれない」）。引き受けた主張ではない -/
  | conjecture (p : Prop)
  /-- `who` を満たす人は、自分について `g` を望んでいる（記録）。誰の望みかは `who` で区別する
  （筆者なら `(· = me)`）。望みは含意で閉じない（`g → h` でも `h` を望むとは限らない） -/
  | wants (who g : Thing → Prop)
  /-- 筆者は「`m` は `g` の手段」と考えている（記録）。必要条件（`g → m`）とは別物：
  必要条件には副作用も含まれるが、手段は筆者が選んだものだけ -/
  | means (m g : Thing → Prop)
  /-- 記録 `b` を推測として述べている（「〜のでは？」）。閉包には入れない -/
  | guess (b : Block)
  /-- `source` が `p` を述べている・問うている（言及）。筆者は `p` を引き受けていない -/
  | mentions (source : Text) (p : Prop)
  /-- 原文の一部（1文でも複数文でも、文の一部でもよい）と、それに対応づけた形式的な記述。
  対応は「近くに置く」のではなく、この入れ子で明示する -/
  | unit (text : Text) (formal : List Block)
  /-- 文（参照できる単位）。`id` はエディタが自動採番する。ノートという単位はなく、
  ノートの題は子を持つ文（根）にすぎない。`children` は箇条書きの入れ子（表示上の構造） -/
  | sent (id : Lean.Name) (text : Text) (formal : List Block) (children : List Block)
  /-- 文 `a` と文 `b` の間に関係 `r` があると筆者は考えている（記録） -/
  | relate (r : RelKind) (a b : Lean.Name)
  /-- 文 `id` をここに埋め込んで表示する（引用）。値ではなく名前で持つ -/
  | embed (id : Lean.Name)

abbrev Doc := List Block

/-! ## 文の ID・リンク・関係を文書から取り出す -/

mutual
/-- 文書の記録（文の形式的な記述）を、入れ子をほどいて1列にする。推測（`guess`）は除く。
記録を本文とは別に書かなくて済む（閉包はこれを受け取る） -/
def Block.flat : Block → List Block
  | .sent _ _ f c => Block.flatList f ++ Block.flatList c
  | .unit _ f     => Block.flatList f
  | .guess _      => []
  | b             => [b]
def Block.flatList : List Block → List Block
  | []      => []
  | b :: bs => b.flat ++ Block.flatList bs
end

/-- 文書の記録 -/
abbrev Doc.records (d : Doc) : List Block := Block.flatList d

/-- 文書についての主張・証明を置く層。文書の中に置くと循環するので、文の ID で結びつけて外に置く -/
abbrev Attached := List (Lean.Name × Block)

mutual
/-- 文書中のすべての文の ID -/
def Block.ids : Block → List Lean.Name
  | .sent id _ f c => id :: (Block.idsList f ++ Block.idsList c)
  | .unit _ f      => Block.idsList f
  | _              => []
def Block.idsList : List Block → List Lean.Name
  | []      => []
  | b :: bs => b.ids ++ Block.idsList bs
end

/-- 文中のリンク（リンク先と種類） -/
def Text.links (t : Text) : List (Lean.Name × Option RelKind) :=
  t.filterMap fun | .link n k _ _ => some (n, k) | _ => none

/-- 文中の種類付きリンクを、向きを考慮して関係にする（`src` はリンクを含む文） -/
def Text.relations (src : Lean.Name) (t : Text) : List (RelKind × Lean.Name × Lean.Name) :=
  t.filterMap fun
    | .link n (some k) rev _ => some (if rev then (k, n, src) else (k, src, n))
    | _ => none

mutual
/-- 参照先（文中のリンク先と埋め込み先） -/
def Block.targets : Block → List Lean.Name
  | .sent _ t f c => (t.links.map (·.1)) ++ Block.targetsList f ++ Block.targetsList c
  | .unit t f     => (t.links.map (·.1)) ++ Block.targetsList f
  | .embed id     => [id]
  | .relate _ a b => [a, b]
  | _             => []
def Block.targetsList : List Block → List Lean.Name
  | []      => []
  | b :: bs => b.targets ++ Block.targetsList bs
end

mutual
/-- 記録された関係。`.relate` と、種類付きの文中リンク（その文 → リンク先） -/
def Block.relations : Block → List (RelKind × Lean.Name × Lean.Name)
  | .sent id t f c =>
      t.relations id
      ++ Block.relationsList f ++ Block.relationsList c
  | .unit _ f     => Block.relationsList f
  | .relate r a b => [(r, a, b)]
  | _             => []
def Block.relationsList : List Block → List (RelKind × Lean.Name × Lean.Name)
  | []      => []
  | b :: bs => b.relations ++ Block.relationsList bs
end

/-- 記録から作る関係。律は種類ごとの `laws` に従って閉包として含める（「独自関係は律を定義に含める」） -/
inductive Related (rs : List (RelKind × Lean.Name × Lean.Name)) (r : RelKind) :
    Lean.Name → Lean.Name → Prop where
  | recorded {a b} : (r, a, b) ∈ rs → Related rs r a b
  | refl (a) : r.laws.refl = true → Related rs r a a
  | symm {a b} : r.laws.symm = true → Related rs r a b → Related rs r b a
  | trans {a b c} : r.laws.trans = true → Related rs r a b → Related rs r b c → Related rs r a c

/-- 律が入っている種類なら、Lean 標準の性質クラスが機械的に得られる -/
theorem Related.isSymm {rs} {r : RelKind} (h : r.laws.symm = true) : Std.Symm (Related rs r) :=
  ⟨fun _ _ => Related.symm h⟩
theorem Related.isTrans {rs} {r : RelKind} (h : r.laws.trans = true) :
    ∀ {a b c}, Related rs r a b → Related rs r b c → Related rs r a c :=
  Related.trans h

/-! プリセットの関係（暫定）。ユーザーの独自定義も同じ `RelKind` で作る -/
namespace Rel
def same      : RelKind := ⟨"同じと考えている", ⟨true, true, true⟩⟩
def similar   : RelKind := ⟨"似ている", ⟨true, true, false⟩⟩
/-- `a` は `b` を抽象化したもの（タグ・話題） -/
def abstracts : RelKind := ⟨"抽象化", ⟨false, false, true⟩⟩
/-- `a` は `b` の一部 -/
def partOf    : RelKind := ⟨"一部", ⟨false, false, true⟩⟩
/-- `a` は `b` の根拠 -/
def reason    : RelKind := ⟨"根拠", {}⟩
/-- `a` の出典は `b` -/
def source    : RelKind := ⟨"出典", {}⟩
/-- `a` は `b` から考えを改めたもの -/
def revises   : RelKind := ⟨"考えを改めた", ⟨false, false, true⟩⟩
end Rel

/-! ## 「筆者が同じだと考えている」関係

文書に記録された `.same p q` から生成される同値閉包。
A と B を同じと考えるなら B と A も同じと考えているはずなので、
反射律・対称律・推移律を定義そのものに入れている。 -/

inductive ThinksSame (doc : Doc) {α : Type} : (α → Prop) → (α → Prop) → Prop where
  | recorded {p q} : Block.same p q ∈ doc → ThinksSame doc p q
  | refl (p) : ThinksSame doc p p
  | symm {p q} : ThinksSame doc p q → ThinksSame doc q p
  | trans {p q r} : ThinksSame doc p q → ThinksSame doc q r → ThinksSame doc p r

/-- 定義から、どの文書についても同値関係になる -/
theorem ThinksSame.equivalence (doc : Doc) {α : Type} : Equivalence (@ThinksSame doc α) :=
  ⟨ThinksSame.refl, ThinksSame.symm, ThinksSame.trans⟩

instance (doc : Doc) {α : Type} : Std.Refl (@ThinksSame doc α) := ⟨ThinksSame.refl⟩
instance (doc : Doc) {α : Type} : Std.Symm (@ThinksSame doc α) := ⟨fun _ _ => ThinksSame.symm⟩

/-- 主張（穴0個の文）を穴0個の性質として見る -/
abbrev Claim (p : Prop) : Unit → Prop := fun _ => p

/-- 主張どうしの「同じと考えている」の記録 -/
abbrev Block.sameP (p q : Prop) : Block := .same (Claim p) (Claim q)

/-! ## 「典型的には言えると考えている」関係

文書に記録された `.typically P Q` から、System P（Kraus, Lehmann, Magidor 1990）の規則で生成する。
推移律は持たない。
- 「例外なく」は新しい関係にせず、Lean の `→`（仮定として受け取る）で表す。
- 例外なく言える側の合成（`rw`：典型的に P⇝Q、例外なく Q→R ⇒ 典型的に P⇝R）は成り立つ。
- 逆（例外なく P→Q、典型的に Q⇝R ⇒ 典型的に P⇝R）は成り立たない（ペンギンの例）。 -/

/-- 記録から作る「望んでいる」。手段をたどって広がり、言い換えで移る。
含意では広げない（副作用まで望むことになるため）。`doc` は記録の列（`Doc.records` で文書から取り出す） -/
inductive Wanted (doc : List Block) : Thing → (Thing → Prop) → Prop where
  | recorded {x who g} : Block.wants who g ∈ doc → who x → Wanted doc x g
  | means {x m g} : Wanted doc x g → Block.means m g ∈ doc → Wanted doc x m
  | same {x p q} : Wanted doc x p → ThinksSame doc p q → Wanted doc x q

/-- どの望みも、たどれば記録された望み（手段でない望み）に接地している -/
theorem Wanted.grounded {doc x p} (h : Wanted doc x p) :
    ∃ who g, Block.wants who g ∈ doc ∧ who x := by
  induction h with
  | recorded hm hw => exact ⟨_, _, hm, hw⟩
  | means _ _ ih => exact ih
  | same _ _ ih => exact ih

/-- 自己目的化：以前（`past`）は何かの手段として望んでいたものを、今（`now`）は記録された望みとして持つ。
「以前は手段としてだけ」（記録された望みではなかった）とは書けない。`Stmt` は opaque なので、
文が違っても別の命題だと Lean では示せないため -/
def SelfPurposed (past now : List Block) (x : Thing) (g : Thing → Prop) : Prop :=
  Wanted past x g ∧ (∃ h, Block.means g h ∈ past) ∧ ∃ who, Block.wants who g ∈ now ∧ who x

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

/-- 重複のない列では、同じ要素の位置は1つに決まる -/
theorem nodup_index_unique {α : Type} [DecidableEq α] {l : List α} (hn : l.Nodup)
    {i j : Nat} {x : α} (hi : l[i]? = some x) (hj : l[j]? = some x) : i = j := by
  obtain ⟨hi', ei⟩ := List.getElem?_eq_some_iff.mp hi
  obtain ⟨hj', ej⟩ := List.getElem?_eq_some_iff.mp hj
  have a := hn.idxOf_getElem i hi'
  have b := hn.idxOf_getElem j hj'
  rw [ei] at a; rw [ej] at b
  exact a.symm.trans b

/-! `Before` の律。列に重複があると成り立たない（例：`[a, b, a]` では a は b の前にも後にもあり、
a は a 自身の前にもある）。重複がなければ、非反射・推移・非対称（狭義の順序）になる。
エディタでは列の要素は文の ID（重複しない）なので、この前提は自動的に満たされる。 -/

theorem Before.irrefl {α : Type} [DecidableEq α] {l : List α} (hn : l.Nodup) (x : α) :
    ¬ Before l x x := by
  rintro ⟨i, j, hi, hj, hlt⟩
  have := nodup_index_unique hn hi hj
  omega

theorem Before.trans {α : Type} [DecidableEq α] {l : List α} (hn : l.Nodup) {x y z : α} :
    Before l x y → Before l y z → Before l x z := by
  rintro ⟨i, j, hi, hj, h1⟩ ⟨j', k, hj', hk, h2⟩
  have := nodup_index_unique hn hj hj'
  exact ⟨i, k, hi, hk, by omega⟩

theorem Before.asymm {α : Type} [DecidableEq α] {l : List α} (hn : l.Nodup) {x y : α} :
    Before l x y → ¬ Before l y x := by
  rintro ⟨i, j, hi, hj, h1⟩ ⟨j', i', hj', hi', h2⟩
  have := nodup_index_unique hn hi hi'
  have := nodup_index_unique hn hj hj'
  omega

/-- 中庸（最適解が間にある）：列の中に「悪い・良い・悪い」の並びがある。
両端（考えなさ過ぎ・考えすぎ）が悪く、その間に良いものがある。
サンプル04の「数回逆転する」の片方と同じ形 -/
def GoldenMean {α : Type} (l : List α) (good : α → Prop) : Prop :=
  ∃ a b c, Before l a b ∧ Before l b c ∧ ¬ good a ∧ good b ∧ ¬ good c

end Leanings
