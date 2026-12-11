import Lean
import Leanings.Basic

/-!
# 1文 = 1コマンド（ADR 0005）

```
sentence s_7f3a9c "耐久財は最上のもの以外捨てるべき" ⊢ ⇐ s_x s_y + s_4e5f6a • s_9a8b7c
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
  前提の文は後ろに書かれていてもよい（結論を先に書くため）。前提の存在確認は RPC で行う。
- `∋ X` は X がこの文（概念）の例であること（所属の命題。形式化までは記録のみ。ADR 0007・0008）。
- `+ X` は X がこの文を裏付けること（帰納・類推。ADR 0006）。導きはしないので `→` にはしない。
- `• X` は X がこの文の「その他」の子（補足・説明など）であること。
- `∋`・`+`・`•` は書いた順に子として並ぶ（前提の組の後ろ）。同じ文をいくつの文の子にしてもよい。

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

/-- 1文の記録。位置は UTF-8 のバイト位置 -/
structure SentenceEntry where
  id       : Name
  text     : String
  claimed  : Bool
  /-- 前提の組。組ごとに「組の前提がすべて成り立てばこの文」 -/
  froms    : Array (Array Name)
  /-- 前提以外の子（`∋`・`+`・`•`）。書いた順 -/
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

syntax sentenceItem := (" ∋ " <|> " + " <|> " • ") ident

syntax (name := sentenceCmd)
  "sentence " ident str (" ⊢")? (" ⇐" (ppSpace ident)+)* (ppSpace sentenceItem)* : command

@[command_elab sentenceCmd] def elabSentence : CommandElab := fun stx => do
  let id := stx[1]
  let some text := stx[2].isStrLit? | throwErrorAt stx[2] "本文は文字列で書く"
  let isClaimed := stx[3].getOptional?.isSome
  -- `(" ⇐" (ppSpace ident)+)*` は、組ごとに [⇐, 名前の並び] の node が並ぶ
  let froms := stx[4].getArgs.map fun g => g[1].getArgs.map (·.getId)
  -- 子は [記号, 名前] の node
  let items := stx[5].getArgs.map fun it => ((firstAtom it[0]).getD "", it[1].getId)
  let idStx : Ident := ⟨id⟩
  let textStx : StrLit := ⟨stx[2]⟩
  -- 形式化（`sentence <ID> ≝ …`）が前にあれば、定数はもうある
  unless (← getEnv).contains idStx.getId do
    elabCommand (← `(def $idStx : Prop := Leanings.Stmt (Leanings.parseText $textStx)))
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => sentenceExt.addEntry env {
    id := id.getId, text, claimed := isClaimed, froms, items
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

end Leanings
