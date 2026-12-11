import Lean
import Leanings.Basic

/-!
# 1文 = 1コマンド（ADR 0005）

```
sentence s_7f3a9c "最大の欲求：世界の全貌を認識したい"
sentence s_1b2c3d in s_7f3a9c "食器は[[s_aa11bb|耐久財]]" ⊢ ⇐ s_x s_y
sentence s_4e5f6a in s_7f3a9c "うちの食器は1位以外捨てても困らなかった" +
sentence s_5a6b7c in s_7f3a9c "たとえば2番目に好きな茶碗" ∋
```

- `sentence <ID>` で文を1つ宣言する。ID はエディタが自動採番する。
- `in <ID>` は親の文。なければ根（ノートの題に当たる）。
- 本文は文字列。`[[ID]]`・`[[ID|表示名]]` がリンク。
- `+` はこの文が親を裏付けること（帰納・類推。ADR 0006）。導きはしないので `→` にはしない。
  記録として残すだけで、閉包にも矛盾の検出にも入れない。親がなければエラー。
- `∋` はこの文が親（概念）の例であること（所属の命題。形式化までは記録のみ。ADR 0007・0008）。親がなければエラー。
  何も付けない子は「その他」（補足・説明など）。
- `⊢` は筆者がこの文を主張していること。
- `⇐ A B …` は「A かつ B … ならばこの文」を筆者が引き受けていること（Lean の `→`）。
  `⇐ A B ⇐ C D` のように何度も書くと、前提の組（別々の導き方）になる。「A かつ B」でも
  「C かつ D」でもこの文が導ける（ADR 0009）。
  前提の文は後ろに書かれていてもよい（結論を先に書くため）。前提の存在確認は RPC で行う。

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
名前に使えなくなるので、既存のキーワード `in` と記号だけを使う。

各文は同名の定数 `<ID> : Prop`（未形式化の文 `Stmt`）になる。ユーザーが書いた Lean の定理から
この定数を使えば、その定理も矢印になる。
-/

namespace Leanings
open Lean Elab Command

/-- 1文の記録。位置は UTF-8 のバイト位置 -/
structure SentenceEntry where
  id       : Name
  parent   : Option Name
  text     : String
  claimed  : Bool
  /-- 前提の組。組ごとに「組の前提がすべて成り立てばこの文」 -/
  froms    : Array (Array Name)
  /-- 親を裏付ける（`+`） -/
  supports : Bool := false
  /-- 親の例示（`∋`） -/
  exemplifies : Bool := false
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

syntax (name := sentenceCmd)
  "sentence " ident (" in " ident)? str (" +" <|> " ∋")? (" ⊢")? (" ⇐" (ppSpace ident)+)* : command

@[command_elab sentenceCmd] def elabSentence : CommandElab := fun stx => do
  let id := stx[1]
  -- 省略可能な並び（`(" in " ident)?`）は、あれば2要素・なければ0要素の node になる
  let parent := if stx[2].getNumArgs == 2 then some stx[2][1].getId else none
  let some text := stx[3].isStrLit? | throwErrorAt stx[3] "本文は文字列で書く"
  let mark := firstAtom stx[4]
  if mark.isSome && parent.isNone then throwErrorAt stx[4] "裏付け（+）・例示（∋）は親のある文にだけ書ける"
  let supports := mark == some "+"
  let exemplifies := mark == some "∋"
  let isClaimed := stx[5].getOptional?.isSome
  -- `(" ⇐" (ppSpace ident)+)*` は、組ごとに [⇐, 名前の並び] の node が並ぶ
  let froms := stx[6].getArgs.map fun g => g[1].getArgs.map (·.getId)
  let idStx : Ident := ⟨id⟩
  let textStx : StrLit := ⟨stx[3]⟩
  -- 形式化（`sentence <ID> ≝ …`）が前にあれば、定数はもうある
  unless (← getEnv).contains idStx.getId do
    elabCommand (← `(def $idStx : Prop := Leanings.Stmt (Leanings.parseText $textStx)))
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => sentenceExt.addEntry env {
    id := id.getId, parent, text, claimed := isClaimed, froms, supports, exemplifies
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

end Leanings
