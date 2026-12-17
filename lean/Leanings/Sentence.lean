import Lean
import Leanings.Basic

/-!
# 1文 = 1コマンド（ADR 0005）

```
sentence s_7f3a9c "耐久財は最上のもの以外捨てるべき" ⊢ ⇐ s_x s_y + s_4e5f6a - s_3c4d5e ∖ s_2b3c4d • s_9a8b7c
sentence s_1b2c3d "食器" ∋ s_5a6b7c
sentence s_5a6b7c "2番目に好きな茶碗"
```

- `sentence <ID>` で文を1つ宣言する。ID はエディタが自動採番する。
- 本文は文字列。`[[ID]]`・`[[ID|表示名]]` がリンク。
- 文は単体で存在し、親子（配置）は文の間の関係から決まる（ADR 0010）。関係はすべて親の側に書く。
- `⊢` は筆者がこの文を主張していること。
- `⇐ A B …` は「A かつ B … ならばこの文」を筆者が引き受けていること（Lean の `→`）。
  `⇐ A B ⇐ C D` のように何度も書くと、前提の組（別々の導き方）になる。「A かつ B」でも
  「C かつ D」でもこの文が導ける（ADR 0009）。
  前提の文は後ろに書かれていても、別のファイルにあってもよい。前提があるかはエディタが確かめる（ADR 0063）。
- `∋ X` は X がこの文（概念）の例であること（所属の命題。形式化までは記録のみ。ADR 0007・0008）。
- `+ X` は X がこの文を裏付けること（帰納・類推。ADR 0006）。導きはしないので `→` にはしない。
- `- X` は X がこの文に反すること（反証：反例・反対の根拠。ADR 0046）。導きはせず、記録のみ
  （`X → ¬ この文` にはしない。形式化までは記録だけ）。
- `∖ X` は X がこの文の限定・例外であること（ADR 0049）。限定を持つ文は「例外なく」ではなく
  「典型的に」言える文として読む。形式化するときは、列挙した例外を条件から除く（`∀ x, Bird x → ¬ Penguin x → Flies x`）。
  列挙できなければ例外の述語を除く（`∀ x, Bird x → ¬ 例外 s_a x → Flies x`。`Leanings.Abnormal`。ADR 0076）。
  ASCII の `\ X` でもよい（エディタは `∖` で書く）。
- `• X` は X がこの文の「その他」の子（補足・説明など）であること。
- `∋`・`+`・`-`・`∖`・`•` は書いた順に子として並ぶ（前提の組の後ろ）。同じ文をいくつの文の子にしてもよい。

## 形式化と証明（ADR 0011）

```
sentence s_1b2c3d ≝ ∀ x, 食器 x → 耐久財 x
sentence s_7f3a9c ⇐ s_x s_y := by
  intro hx hy
  exact …
```

- `sentence <ID> ≝ <項>` は文の形式化。文の定数 `<ID>` は `Stmt "…"` ではなくこの項になる
  （型は項から決まる。名詞なら述語でよい）。本文の `sentence` より前に書く
  （エディタはファイルの頭にまとめる）。後で本文の `sentence` が来たら、定数は作り直さない。
- `sentence <ID> ⇐ A B := <項>` は前提の組の証明。定理 `<ID>.«⇐ A B» : A → B → <ID>` になる。
  前提と結論の定数が要るので、文の後ろに書く（エディタはファイルの末尾にまとめる）。
- エディタは形式化を ✓ で示し、組の文がすべて形式化されていれば証明を書けるようにする。

英単語のキーワード（`claimed` など）にすると、この構文を import した文書でその単語を
名前に使えなくなるので、記号だけを使う。

各文は同名の定数 `<ID> : Prop`（未形式化の文 `Stmt`）になる。ユーザーが書いた Lean の定理から
この定数を使えば、その定理も矢印になる。
-/

namespace Leanings
open Lean Elab Command

/-- 表示の言語が英語か（環境変数 `LEANINGS_LANG=en`。ADR 0060） -/
def isEn : IO Bool := do
  return (← IO.getEnv "LEANINGS_LANG") == some "en"

/-- 環境変数 `LEANINGS_LANG` に応じた文言 -/
def trMsg (ja en : String) : IO String := do
  return if ← isEn then en else ja

/-- 1文の記録。位置は UTF-8 のバイト位置 -/
structure SentenceEntry where
  id       : Name
  text     : String
  claimed  : Bool
  /-- 前提の組。組ごとに「組の前提がすべて成り立てばこの文」 -/
  froms    : Array (Array Name)
  /-- 前提以外の子（`∋`・`+`・`-`・`∖`・`•`）。書いた順。`\` は `∖` にそろえる -/
  items    : Array (String × Name) := #[]
  startPos : Nat
  stopPos  : Nat
  deriving Inhabited, Repr

/-- 現在のファイルの文の記録（import した文書の文は持たない） -/
initialize sentenceExt : SimplePersistentEnvExtension SentenceEntry (Array SentenceEntry) ←
  registerSimplePersistentEnvExtension {
    addEntryFn := Array.push
    addImportedFn := fun _ => #[]
  }

/-- 本文の文字列から `[[ID]]`・`[[ID|表示名]]` を取り出して `Text` にする -/
def parseText (s : String) : Text :=
  match s.splitOn "[[" with
  | [] => []
  | first :: rest =>
    let head : Text := if first.isEmpty then [] else [.str first]
    head ++ rest.flatMap fun part =>
      match part.splitOn "]]" with
      | inner :: after =>
        let after := "]]".intercalate after
        let link : Inline := match inner.splitOn "|" with
          | [t] => .link t.toName
          | t :: a => .link t.toName (alias := some ("|".intercalate a))
          | [] => .str ""
        let tail : Text := if after.isEmpty then [] else [.str after]
        link :: tail
      | [] => []

/-- 構文の中の最初の記号。`(" +" <|> " ∋")?` の選択肢は入れ子の node になるので、潜って探す -/
partial def firstAtom : Syntax → Option String
  | .atom _ v => some v.trimAscii.toString
  | .node _ _ args => args.findSome? firstAtom
  | _ => none

/-- 形式化の記録 -/
structure FormalEntry where
  id       : Name
  /-- 項のソース -/
  text     : String
  startPos : Nat
  stopPos  : Nat
  deriving Inhabited, Repr

/-- 前提の組の証明の記録 -/
structure ProofEntry where
  id       : Name
  premises : Array Name
  thm      : Name
  text     : String
  /-- 証明だけを書き、前提は証明が使った文から決めた（ADR 0019） -/
  derived  : Bool := false
  startPos : Nat
  stopPos  : Nat
  deriving Inhabited, Repr

initialize formalExt : SimplePersistentEnvExtension FormalEntry (Array FormalEntry) ←
  registerSimplePersistentEnvExtension { addEntryFn := Array.push, addImportedFn := fun _ => #[] }

initialize proofExt : SimplePersistentEnvExtension ProofEntry (Array ProofEntry) ←
  registerSimplePersistentEnvExtension { addEntryFn := Array.push, addImportedFn := fun _ => #[] }

/-- 組の証明の定理の名前：`<ID>.«⇐ A B»` -/
def proofName (id : Name) (premises : Array Name) : Name :=
  id ++ Name.mkSimple ("⇐ " ++ " ".intercalate (premises.map (·.toString)).toList)

/-- 項のソース（前後の空白を除く） -/
def sourceOf (stx : Syntax) : String :=
  (stx.reprint.getD "").trimAscii.toString

syntax (name := sentenceFormalCmd) "sentence " ident " ≝ " term : command

@[command_elab sentenceFormalCmd] def elabSentenceFormal : CommandElab := fun stx => do
  let idStx : Ident := ⟨stx[1]⟩
  let t : Term := ⟨stx[3]⟩
  elabCommand (← `(def $idStx := $t))
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => formalExt.addEntry env {
    id := idStx.getId, text := sourceOf stx[3]
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

/--
名前を置く文（ADR 0081）：`sentence s_x ∷ 型` は、中身の分からない定数 `s_x : 型` を置く（`opaque`。axiom ではなく、
矛盾を持ち込まない）。場面の「ある関係」「ある人」など、複数の文で共有する名前は文として置き、名前は文の ID にする
（書き手が Lean で直接置く名前は、そのファイルを import する全体で衝突しうる）。形式化の記録では `∷ 型` とする
-/
syntax (name := sentenceDeclCmd) "sentence " ident " ∷ " term : command

@[command_elab sentenceDeclCmd] def elabSentenceDecl : CommandElab := fun stx => do
  let idStx : Ident := ⟨stx[1]⟩
  let t : Term := ⟨stx[3]⟩
  elabCommand (← `(opaque $idStx : $t))
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => formalExt.addEntry env {
    id := idStx.getId, text := "∷ " ++ sourceOf stx[3]
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

syntax (name := sentenceProofCmd) "sentence " ident " ⇐" (ppSpace ident)+ " := " term : command

@[command_elab sentenceProofCmd] def elabSentenceProof : CommandElab := fun stx => do
  let idStx : Ident := ⟨stx[1]⟩
  let ps : Array Ident := stx[3].getArgs.map (⟨·⟩)
  let t : Term := ⟨stx[5]⟩
  let thm := proofName idStx.getId (ps.map (·.getId))
  let ty ← ps.foldrM (fun p acc => `($p → $acc)) (idStx : Term)
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => proofExt.addEntry env {
    id := idStx.getId, premises := ps.map (·.getId), thm, text := sourceOf stx[5]
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }
  elabCommand (← `(theorem $(mkIdentFrom stx[1] thm) : $ty := $t))

/-!
## 証明から前提を決める（ADR 0019）

```
sentence s_p := by
  exact ⟨‹s_a›, ‹s_b›⟩
```

文書のすべての文（このファイルと import した文書の文。`s_p` を除く命題）を仮定 `h_<ID>` に置いた文脈で、`s_p` の証明を確かめる。
仮定は `‹s_a›` や `h_s_a` で使うか、`assumption`・`simp_all` などに探させる。実際に使った仮定が
前提の組になり、定理 `s_p.«⇐ s_a s_b» : s_a → s_b → s_p` ができる（前提は文書の順）。

- 形式化した文は、仮定でも目標でも中身を開いて置く（`simp` などが定義を開かなくても使えるように）。
- `‹s_a›` は型が合う仮定を探すので、中身が定義上同じ別の文を選ぶことがある。特定の文を使うなら
  `h_s_a` と書く。`simp_all` などは、偽の形式化（例：`3 = 4`）からも結論を導く。どちらも論理として
  誤りではなく、使った前提は組に出る。
-/

/-- import した文書（先祖のスコープ。ADR 0063）の記録 -/
def importedEntries {α : Type} [Inhabited α] (ext : SimplePersistentEnvExtension α (Array α)) (env : Environment) : Array α :=
  (List.range env.header.moduleNames.size).foldl (fun acc i => acc ++ ext.getModuleEntries env i) #[]

syntax (name := sentenceProveCmd) "sentence " ident " := " term : command

@[command_elab sentenceProveCmd] def elabSentenceProve : CommandElab := fun stx => do
  let idStx : Ident := ⟨stx[1]⟩
  let id := idStx.getId
  let t : Term := ⟨stx[3]⟩
  let env ← getEnv
  let range := stx.getRange?.getD ⟨0, 0⟩
  let record (premises : Array Name) (thm : Name) : CommandElabM Unit := modifyEnv fun env => proofExt.addEntry env {
    id, premises, thm, text := sourceOf stx[3], derived := true
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }
  let en ← isEn
  unless env.contains id do
    record #[] .anonymous
    throwErrorAt stx[1] "{if en then s!"Sentence {id} does not exist" else s!"文 {id} がない"}"
  -- 仮定にする文：このファイルと、import した文書（先祖のスコープ）の文（ADR 0063）
  let cands := (importedEntries sentenceExt env ++ sentenceExt.getState env).map (·.id)
    |>.filter fun c => c != id && env.contains c
  -- 確かめた結果（使った前提と、エラー）。エラーでも前提の記録は残す（エディタが証明の欄を出せるように）
  let (premises, err) ← runTermElabM fun _ => do
    -- 形式化した文は中身を開いて置く（`simp` などが定義を開かなくても使えるように）。
    -- 定理の型は文の定数のまま（矢印や組の表示に使う）
    let formal : Std.HashSet Name := (importedEntries formalExt env ++ formalExt.getState env).foldl (fun s f => s.insert f.id) {}
    let shown (c : Name) (e : Expr) : MetaM Expr := do
      if formal.contains c then return (← Meta.unfoldDefinition? e).getD e else return e
    let mut hyps : Array (Name × Expr) := #[]
    for c in cands do
      let e ← mkConstWithLevelParams c
      if ← Meta.isProp e then hyps := hyps.push (c, e)
    let targetC ← mkConstWithLevelParams id
    let target ← shown id targetC
    let decls ← hyps.mapM fun (c, e) => do
      let ty ← shown c e
      return (Name.mkSimple ("h_" ++ c.toString), BinderInfo.default, fun _ => pure ty)
    Meta.withLocalDecls decls fun fvars => do
      try
        let v ← Term.elabTermEnsuringType t target
        Term.synthesizeSyntheticMVarsNoPostponing
        let v ← instantiateMVars v
        let used := (fvars.zip hyps).filter fun (f, _) => v.containsFVar f.fvarId!
        let premises := used.map (·.2.1)
        if v.hasMVar then return (premises, some (if en then m!"Proof is incomplete" else m!"証明が終わっていない"))
        let val ← Meta.mkLambdaFVars (used.map (·.1)) v
        let ty := used.foldr (fun (_, (_, e)) acc => .forallE `h e acc .default) targetC
        addDecl (.thmDecl { name := proofName id premises, levelParams := [], type := ty, value := val })
        return (premises, none)
      catch e =>
        return (#[], some e.toMessageData)
  record premises (if err.isNone then proofName id premises else .anonymous)
  if let some m := err then logErrorAt stx[3] m

syntax sentenceItem := (" ∋ " <|> " + " <|> " - " <|> " ∖ " <|> " \\ " <|> " • ") ident
/-- 書き手が宣言した関係の子：`⟨stage⟩ s_1`（ADR 0077） -/
syntax relationItem := " ⟨" ident "⟩ " ident

syntax (name := sentenceCmd)
  "sentence " ident str (" ⊢")? (" ⇐" (ppSpace ident)+)* (ppSpace (sentenceItem <|> relationItem))* : command

@[command_elab sentenceCmd] def elabSentence : CommandElab := fun stx => do
  let id := stx[1]
  let some text := stx[2].isStrLit? | throwErrorAt stx[2] "{← trMsg "本文は文字列で書く" "Sentence text must be a string literal"}"
  let isClaimed := stx[3].getOptional?.isSome
  -- `(" ⇐" (ppSpace ident)+)*` は、組ごとに [⇐, 名前の並び] の node が並ぶ
  let froms := stx[4].getArgs.map fun g => g[1].getArgs.map (·.getId)
  -- 子は [記号, 名前] の node
  let items := stx[5].getArgs.map fun it =>
    -- `(sentenceItem <|> relationItem)` は選んだほうの node に包まれる
    let it := if it.getKind == `Leanings.relationItem || it.getKind == `Leanings.sentenceItem then it else it[0]
    if it.getKind == `Leanings.relationItem then ("⟨" ++ it[1].getId.toString ++ "⟩", it[3].getId)
    else
      let k := (firstAtom it[0]).getD ""
      (if k == "\\" then "∖" else k, it[1].getId)
  let idStx : Ident := ⟨id⟩
  let textStx : StrLit := ⟨stx[2]⟩
  -- 形式化（`sentence <ID> ≝ …`）が前にあれば、定数はもうある
  unless (← getEnv).contains idStx.getId do
    elabCommand (← `(def $idStx : Prop := Leanings.Stmt (Leanings.parseText $textStx)))
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => sentenceExt.addEntry env {
    id := id.getId, text, claimed := isClaimed, froms, items
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

/-! ## 書き手が宣言する関係（ADR 0077）

```
sentence ⟨source⟩ "出典" "※" aside
sentence s_p "人生の段階" ⟨order⟩ s_1 ⟨order⟩ s_2
sentence s_q "引用元" ⟨source⟩ s_3
```

- `⟨order⟩`（順序。全順序。記号 →、描き方 order）は組み込みで、宣言しなくても使える（エディタが持つ。ADR 0099）。

- `sentence ⟨名前⟩ "呼び方" "記号" 描き方` で関係を宣言する。名前は ASCII の識別子。
- 描き方：`tree`（ふつうの子）・`order`（子を書いた順の列にする。全順序。タイムラインのように描く）・
  `aside`（親に添える小さな子。出典など）。
- 関係は記録だけで、Lean の推論にはならない。宣言はワークスペースのどのファイルにあってもよい
  （エディタがまとめて、最初のファイルの頭に書く）。同じ名前を何度宣言しても、最後のものを使う。
-/

/-- 書き手が宣言した関係 -/
structure RelationEntry where
  name   : Name
  label  : String
  symbol : String
  style  : String
  startPos : Nat
  stopPos  : Nat
  deriving Inhabited, Repr

initialize relationExt : SimplePersistentEnvExtension RelationEntry (Array RelationEntry) ←
  registerSimplePersistentEnvExtension { addEntryFn := Array.push, addImportedFn := fun _ => #[] }

syntax (name := relationCmd) "sentence " "⟨" ident "⟩ " str ppSpace str ppSpace ident : command

@[command_elab relationCmd] def elabRelation : CommandElab := fun stx => do
  let some label := stx[4].isStrLit? | throwErrorAt stx[4] "{← trMsg "呼び方は文字列で書く" "Relation label must be a string literal"}"
  let some symbol := stx[5].isStrLit? | throwErrorAt stx[5] "{← trMsg "記号は文字列で書く" "Relation symbol must be a string literal"}"
  let style := stx[6].getId.toString
  unless ["tree", "order", "aside"].contains style do
    throwErrorAt stx[6] "{← trMsg "描き方は tree・order・aside のどれか" "Relation style must be one of: tree, order, aside"}"
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => relationExt.addEntry env
    { name := stx[2].getId, label, symbol, style, startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

end Leanings
