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
- `↗ "URL"` は文に結びつけた外部 URL（出典・参考文献など。ADR 0137）。省略可。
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

## 形式化と証明（ADR 0011・0115）

```
sentence s_1b2c3d ≝ ∀ x, 食器 x → 耐久財 x
sentence s_7f3a9c ⇐ s_x s_y := by
  intro hx hy
  exact …
sentence s_1b2c3d := by
  decide
```

- `sentence <ID> ≝ <項>` は文の形式化。文の定数 `<ID>` は `Stmt "…"` ではなくこの項になる
  （型は項から決まる。名詞なら述語でよい）。本文の `sentence` より前に書く
  （エディタはファイルの頭にまとめる）。後で本文の `sentence` が来たら、定数は作り直さない。
- `sentence <ID> ⇐ A B := <項>` は前提の組の証明。定理 `<ID>.«⇐ A B» : A → B → <ID>` になる。
- `sentence <ID> := <項>` は前提 0 個の証明（定理）。定理 `<ID>.«⇐ » : <ID>` になる。
  前提と結論の定数が要るので、どちらも文の後ろに書く（エディタはファイルの末尾にまとめる）。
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
  /-- 文に結びつけた外部 URL（出典・参考文献など。ADR 0137） -/
  url      : Option String := none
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
  /-- 項のソース（宣言ブロックでは `⦃ ... ⦄` の中身） -/
  text     : String
  /-- 宣言ブロック（`sentence s_x ⦃ ... ⦄`。ADR 0130）か -/
  isBlock  : Bool := false
  /-- 宣言ブロックが環境に新規追加したトップレベル定数名（内部名除く） -/
  decls    : Array Name := #[]
  startPos : Nat
  stopPos  : Nat
  deriving Inhabited, Repr

/-- 前提の組の証明の記録（前提 0 個は `premises = #[]`） -/
structure ProofEntry where
  id       : Name
  premises : Array Name
  thm      : Name
  text     : String
  startPos : Nat
  stopPos  : Nat
  deriving Inhabited, Repr

initialize formalExt : SimplePersistentEnvExtension FormalEntry (Array FormalEntry) ←
  registerSimplePersistentEnvExtension { addEntryFn := Array.push, addImportedFn := fun _ => #[] }

/-- 形式化済みの文 ID の集合（import 先も含む）。証明コマンドごとの全件走査を避ける（O(1) 参照） -/
initialize formalIdExt : SimplePersistentEnvExtension Name (Std.HashSet Name) ←
  registerSimplePersistentEnvExtension {
    addEntryFn := fun s n => s.insert n
    addImportedFn := fun arrs => arrs.foldl (fun s a => a.foldl (fun s n => s.insert n) s) {}
  }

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
  modifyEnv fun env =>
    let env := formalIdExt.addEntry env idStx.getId
    formalExt.addEntry env {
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
  modifyEnv fun env =>
    let env := formalIdExt.addEntry env idStx.getId
    formalExt.addEntry env {
      id := idStx.getId, text := "∷ " ++ sourceOf stx[3]
      startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

/--
宣言ブロックの形式化（ADR 0130）：`sentence s_x ⦃ ... ⦄` は、文 `s_x` に結びつく任意の Lean 4 コマンド
（`structure`・`inductive`・`class`・`instance`・`abbrev`・`def`・`notation` 等）を 1 つ以上実行する。
ブロック内で文 `s_x` 自体を定義すればそれが文の定数になり、別名定義や `instance`・`notation` 等も
文に結びついた宣言として依存追跡・ファイル分割の対象になる。
-/
syntax (name := sentenceBlockCmd) "sentence " ident " ⦃" command* "⦄" : command

/-- ブロック実行前後の環境差分から、新しく追加されたトップレベル定数名（内部名・同ブロック内定数の配下を除く）を取り出す -/
private def newTopDecls (before after : PHashMap Name ConstantInfo) : Array Name := Id.run do
  let mut added : Std.HashSet Name := {}
  for (n, _) in after.toList do
    if !before.contains n && !n.isInternal then
      added := added.insert n
  let hasAddedAncestor (n : Name) : Bool := Id.run do
    let mut cur := n.getPrefix
    while !cur.isAnonymous do
      if added.contains cur then return true
      cur := cur.getPrefix
    return false
  let mut top : Array Name := #[]
  for n in added.toList do
    if !hasAddedAncestor n then
      top := top.push n
  return top.qsort (·.toString < ·.toString)

@[command_elab sentenceBlockCmd] def elabSentenceBlock : CommandElab := fun stx => do
  let idStx : Ident := ⟨stx[1]⟩
  let before := (← getEnv).constants.map₂
  for cmd in stx[3].getArgs do
    try
      elabCommand cmd
    catch e =>
      logErrorAt cmd e.toMessageData
  let after := (← getEnv).constants.map₂
  let decls := newTopDecls before after
  let range := stx.getRange?.getD ⟨0, 0⟩
  -- `⦃` の直後から `⦄` の直前までを元のソースから取り出す（ブロック内のコメントや字下げをそのまま保つ）
  let body ← match stx[2].getTailPos?, stx[4].getPos? with
    | some a, some b =>
      let src := (← getFileMap).source
      pure (String.Pos.Raw.extract src a b)
    | _, _ => pure (sourceOf stx[3])
  -- ブロック外側の先頭・末尾の空行だけ外す（先頭行の2文字字下げも含め、行単位で dedent できるよう整える）
  let body := (body.dropWhile (· == '\n') |>.dropEndWhile (fun c => c == ' ' || c == '\t' || c == '\n' || c == '\r')).toString
  modifyEnv fun env =>
    let env := formalIdExt.addEntry env idStx.getId
    formalExt.addEntry env {
      id := idStx.getId, text := body, isBlock := true, decls
      startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

/-- import した文書（先祖のスコープ。ADR 0063）の記録 -/
def importedEntries {α : Type} [Inhabited α] (ext : SimplePersistentEnvExtension α (Array α)) (env : Environment) : Array α :=
  (List.range env.header.moduleNames.size).foldl (fun acc i => acc ++ ext.getModuleEntries env i) #[]

/-- 前提の組の証明（前提 0 個なら `sentence <ID> := <項>`。ADR 0115）。
形式化した前提と結論は中身を1段開いて確かめる（`decide`・`omega`・`simp` などが定義を開かなくても使えるように）。
定理の型は文の定数のまま（`p₁ → … → pₙ → id`）にする -/
private def elabSentenceProofWith (idStx : Ident) (ps : Array Ident) (t : Term) (range : Syntax.Range) : CommandElabM Unit := do
  let id := idStx.getId
  let pIds := ps.map (·.getId)
  let thm := proofName id pIds
  let env ← getEnv
  let record (thmName : Name) : CommandElabM Unit := modifyEnv fun env => proofExt.addEntry env {
    id, premises := pIds, thm := thmName, text := sourceOf t
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }
  let en ← isEn
  unless env.contains id do
    record .anonymous
    throwErrorAt idStx "{if en then s!"Sentence {id} does not exist" else s!"文 {id} がない"}"
  for p in ps do
    unless env.contains p.getId do
      record .anonymous
      throwErrorAt p "{if en then s!"Sentence {p.getId} does not exist" else s!"文 {p.getId} がない"}"
  let formal : Std.HashSet Name := formalIdExt.getState env
  let err ← runTermElabM fun _ => do
    let shown (c : Name) (e : Expr) : MetaM Expr := do
      if formal.contains c then return (← Meta.unfoldDefinition? e).getD e else return e
    let targetC ← mkConstWithLevelParams id
    let targetShown ← shown id targetC
    let mut pPairs : Array (Expr × Expr) := #[]
    for pId in pIds do
      let pe ← mkConstWithLevelParams pId
      pPairs := pPairs.push (pe, ← shown pId pe)
    let constTy := pPairs.foldr (fun (pe, _) acc => .forallE `h pe acc .default) targetC
    let shownTy := pPairs.foldr (fun (_, se) acc => .forallE `h se acc .default) targetShown
    try
      let v ← Term.elabTermEnsuringType t shownTy
      Term.synthesizeSyntheticMVarsNoPostponing
      let v ← instantiateMVars v
      if v.hasMVar then return some (if en then m!"Proof is incomplete" else m!"証明が終わっていない")
      addDecl (.thmDecl { name := thm, levelParams := [], type := constTy, value := v })
      return none
    catch e =>
      return some e.toMessageData
  record (if err.isNone then thm else .anonymous)
  if let some m := err then logErrorAt t m

syntax (name := sentenceProofCmd) "sentence " ident " ⇐" (ppSpace ident)+ " := " term : command

@[command_elab sentenceProofCmd] def elabSentenceProof : CommandElab := fun stx =>
  elabSentenceProofWith ⟨stx[1]⟩ (stx[3].getArgs.map (⟨·⟩)) ⟨stx[5]⟩ (stx.getRange?.getD ⟨0, 0⟩)

/-- 前提 0 個の証明（無条件の定理。ADR 0115） -/
syntax (name := sentenceProveCmd) "sentence " ident " := " term : command

@[command_elab sentenceProveCmd] def elabSentenceProve : CommandElab := fun stx =>
  elabSentenceProofWith ⟨stx[1]⟩ #[] ⟨stx[3]⟩ (stx.getRange?.getD ⟨0, 0⟩)

syntax sentenceItem := (" ∋ " <|> " + " <|> " - " <|> " ∖ " <|> " \\ " <|> " • ") ident
/-- 書き手が宣言した関係の子：`⟨stage⟩ s_1`（ADR 0077） -/
syntax relationItem := " ⟨" ident "⟩ " ident

syntax sentenceUrl := " ↗ " str

syntax (name := sentenceCmd)
  "sentence " ident str (sentenceUrl)? (" ⊢")? (" ⇐" (ppSpace ident)+)* (ppSpace (sentenceItem <|> relationItem))* : command

@[command_elab sentenceCmd] def elabSentence : CommandElab := fun stx => do
  let id := stx[1]
  let some text := stx[2].isStrLit? | throwErrorAt stx[2] "{← trMsg "本文は文字列で書く" "Sentence text must be a string literal"}"
  let url ← match stx[3].getOptional? with
    | none => pure none
    | some u =>
      let some s := u[1].isStrLit? | throwErrorAt u[1] "{← trMsg "URL は文字列で書く" "URL must be a string literal"}"
      pure (some s)
  let isClaimed := stx[4].getOptional?.isSome
  -- `(" ⇐" (ppSpace ident)+)*` は、組ごとに [⇐, 名前の並び] の node が並ぶ
  let froms := stx[5].getArgs.map fun g => g[1].getArgs.map (·.getId)
  -- 子は [記号, 名前] の node
  let items := stx[6].getArgs.map fun it =>
    -- `(sentenceItem <|> relationItem)` は選んだほうの node に包まれる
    let it := if it.getKind == `Leanings.relationItem || it.getKind == `Leanings.sentenceItem then it else it[0]
    if it.getKind == `Leanings.relationItem then ("⟨" ++ it[1].getId.toString ++ "⟩", it[3].getId)
    else
      let k := (firstAtom it[0]).getD ""
      (if k == "\\" then "∖" else k, it[1].getId)
  let idStx : Ident := ⟨id⟩
  -- 形式化（`sentence <ID> ≝ …`）が前にあれば、定数はもうある。
  -- 未形式化文はマクロ展開・TermElab を通さず直接 def を追加し、多数文での elaboration コストを抑える
  unless (← getEnv).contains idStx.getId do
    let declName := idStx.getId
    let val := mkApp (mkConst ``Leanings.Stmt) (mkApp (mkConst ``Leanings.parseText) (.lit (.strVal text)))
    liftCoreM do
      let env ← getEnv
      addDecl (.defnDecl {
        name := declName
        levelParams := []
        type := .sort .zero
        value := val
        hints := .regular (getMaxHeight env val + 1)
        safety := .safe
      })
      addDeclarationRangesFromSyntax declName stx idStx
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => sentenceExt.addEntry env {
    id := id.getId, text, url, claimed := isClaimed, froms, items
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

/-- 書き手が宣言した関係（ADR 0077・0131） -/
structure RelationEntry where
  name     : Name
  label    : String
  symbol   : String
  style    : String
  /-- 構造的な律（`acyclic`・`irreflexive`・`unique_parent`） -/
  laws     : Array String := #[]
  /-- 関係の Lean 意味述語（例：`fun p c => ∀ x, c x → p x`）。あれば親子ペアを証明できる -/
  meaning  : Option String := none
  startPos : Nat
  stopPos  : Nat
  deriving Inhabited, Repr

initialize relationExt : SimplePersistentEnvExtension RelationEntry (Array RelationEntry) ←
  registerSimplePersistentEnvExtension { addEntryFn := Array.push, addImportedFn := fun _ => #[] }

syntax relationLaws := "[" ident,* "]"
syntax relationMeaning := " := " term
syntax (name := relationCmd)
  "sentence " "⟨" ident "⟩ " str ppSpace str ppSpace ident (ppSpace relationLaws)? (relationMeaning)? : command

@[command_elab relationCmd] def elabRelation : CommandElab := fun stx => do
  let some label := stx[4].isStrLit? | throwErrorAt stx[4] "{← trMsg "呼び方は文字列で書く" "Relation label must be a string literal"}"
  let some symbol := stx[5].isStrLit? | throwErrorAt stx[5] "{← trMsg "記号は文字列で書く" "Relation symbol must be a string literal"}"
  let style := stx[6].getId.toString
  unless ["tree", "order", "aside"].contains style do
    throwErrorAt stx[6] "{← trMsg "描き方は tree・order・aside のどれか" "Relation style must be one of: tree, order, aside"}"
  let mut laws : Array String := #[]
  if let some lawsStx := stx[7].getOptional? then
    for l in lawsStx[1].getSepArgs do
      let ls := l.getId.toString
      unless ["acyclic", "irreflexive", "unique_parent"].contains ls do
        throwErrorAt l "{← trMsg "律は acyclic・irreflexive・unique_parent のどれか" "Relation law must be one of: acyclic, irreflexive, unique_parent"}"
      unless laws.contains ls do laws := laws.push ls
  let meaning : Option String := stx[8].getOptional?.map fun mStx => sourceOf mStx[1]
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => relationExt.addEntry env
    { name := stx[2].getId, label, symbol, style, laws, meaning
      startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

/-! ## 関係の証明（反証 `-` と、意味付きカスタム関係 `⟨rel⟩`。ADR 0131） -/

/-- 関係の証明の記録（`sentence p - c := ...` や `sentence p ⟨rel⟩ c := ...`） -/
structure RelProofEntry where
  id       : Name
  relKind  : String
  child    : Name
  thm      : Name
  text     : String
  startPos : Nat
  stopPos  : Nat
  deriving Inhabited, Repr

initialize relProofExt : SimplePersistentEnvExtension RelProofEntry (Array RelProofEntry) ←
  registerSimplePersistentEnvExtension { addEntryFn := Array.push, addImportedFn := fun _ => #[] }

/-- 関係の証明の定理名：`<parent>.«- <child>»` / `<parent>.«⟨rel⟩ <child>»` -/
def relProofName (id : Name) (relKind : String) (child : Name) : Name :=
  id ++ Name.mkSimple (relKind ++ " " ++ child.toString)

/-- 式中の指定した形式化済み文の定数を 1 段展開し、beta 簡約して見通しのよいゴール型を作る -/
private def unfoldTargetsForProof (formal : Std.HashSet Name) (targets : Array Name) (e : Expr) : MetaM Expr := do
  let e' ← Meta.transform e (pre := fun sub => do
    match sub with
    | .const n _ =>
      if targets.contains n && formal.contains n then
        if let some u ← Meta.unfoldDefinition? sub then
          return .done u
      return .continue
    | _ => return .continue)
  Core.betaReduce e'

private def elabRelProofWith (parentStx : Ident) (relKind : String) (relName? : Option Ident) (childStx : Ident) (t : Term) (range : Syntax.Range) : CommandElabM Unit := do
  let parentId := parentStx.getId
  let childId := childStx.getId
  let thm := relProofName parentId relKind childId
  let env ← getEnv
  let record (thmName : Name) : CommandElabM Unit := modifyEnv fun env => relProofExt.addEntry env {
    id := parentId, relKind, child := childId, thm := thmName, text := sourceOf t
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }
  let en ← isEn
  unless env.contains parentId do
    record .anonymous
    throwErrorAt parentStx "{if en then s!"Sentence {parentId} does not exist" else s!"文 {parentId} がない"}"
  unless env.contains childId do
    record .anonymous
    throwErrorAt childStx "{if en then s!"Sentence {childId} does not exist" else s!"文 {childId} がない"}"
  let formal : Std.HashSet Name := formalIdExt.getState env
  let meaningTerm? : Option Term ← match relName? with
    | none => pure none
    | some rStx =>
      let allRels := importedEntries relationExt env ++ relationExt.getState env
      let found := allRels.foldl (fun acc r => if r.name == rStx.getId then some r else acc) none
      match found.bind (·.meaning) with
      | none =>
        record .anonymous
        throwErrorAt rStx "{if en then s!"Relation ⟨{rStx.getId}⟩ has no Lean meaning predicate" else s!"関係 ⟨{rStx.getId}⟩ には Lean の意味述語が定義されていない"}"
      | some mStr =>
        match Parser.runParserCategory env `term mStr "<relation-meaning>" with
        | .ok stx => pure (some ⟨stx⟩)
        | .error e =>
          record .anonymous
          throwErrorAt rStx "{if en then s!"Failed to parse meaning of ⟨{rStx.getId}⟩: {e}" else s!"関係 ⟨{rStx.getId}⟩ の意味述語を解釈できない: {e}"}"
  let err ← runTermElabM fun _ => do
    try
      let constTy ← match meaningTerm? with
        | none =>
          -- 反証 `-`：`child → ¬ parent`
          let pE ← mkConstWithLevelParams parentId
          let cE ← mkConstWithLevelParams childId
          let notP := mkApp (mkConst ``Not) pE
          pure (.forallE `h cE notP .default)
        | some mTerm =>
          let tyStx ← `(($mTerm) $parentStx $childStx)
          let ty ← Term.elabType tyStx
          Term.synthesizeSyntheticMVarsNoPostponing
          instantiateMVars ty
      let shownTy ← unfoldTargetsForProof formal #[parentId, childId] constTy
      let v ← Term.elabTermEnsuringType t shownTy
      Term.synthesizeSyntheticMVarsNoPostponing
      let v ← instantiateMVars v
      if v.hasMVar then return some (if en then m!"Proof is incomplete" else m!"証明が終わっていない")
      let declTy := if (← Meta.isDefEq shownTy constTy) then constTy else shownTy
      addDecl (.thmDecl { name := thm, levelParams := [], type := declTy, value := v })
      return none
    catch e =>
      return some e.toMessageData
  record (if err.isNone then thm else .anonymous)
  if let some m := err then logErrorAt t m

/-- 反証（`-`）の証明：`sentence parent - child := <proof>`（`child → ¬ parent`。ADR 0131） -/
syntax (name := sentenceRefuteProofCmd) "sentence " ident " - " ident " := " term : command

@[command_elab sentenceRefuteProofCmd] def elabSentenceRefuteProof : CommandElab := fun stx =>
  elabRelProofWith ⟨stx[1]⟩ "-" none ⟨stx[3]⟩ ⟨stx[5]⟩ (stx.getRange?.getD ⟨0, 0⟩)

/-- 意味付きカスタム関係の証明：`sentence parent ⟨rel⟩ child := <proof>`（ADR 0131） -/
syntax (name := sentenceRelProofCmd) "sentence " ident " ⟨" ident "⟩ " ident " := " term : command

@[command_elab sentenceRelProofCmd] def elabSentenceRelProof : CommandElab := fun stx =>
  let relId : Ident := ⟨stx[3]⟩
  elabRelProofWith ⟨stx[1]⟩ ("⟨" ++ relId.getId.toString ++ "⟩") (some relId) ⟨stx[5]⟩ ⟨stx[7]⟩ (stx.getRange?.getD ⟨0, 0⟩)

end Leanings
