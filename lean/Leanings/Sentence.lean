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
  elabCommand (← `(def $idStx : Prop := Leanings.Stmt (Leanings.parseText $textStx)))
  let range := stx.getRange?.getD ⟨0, 0⟩
  modifyEnv fun env => sentenceExt.addEntry env {
    id := id.getId, parent, text, claimed := isClaimed, froms, supports, exemplifies
    startPos := range.start.byteIdx, stopPos := range.stop.byteIdx }

end Leanings
