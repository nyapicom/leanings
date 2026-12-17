import Lean
import Leanings.Sentence

/-!
# エディタ向けの RPC（ADR 0005）

エディタは Lean の構文を自前で解析しない。言語サーバーに `Leanings.getDoc` を呼び、
ファイルを最後まで確かめた時点の環境から、文の木・矢印・問題点を JSON で受け取る。
-/

namespace Leanings
open Lean Server Lsp RequestM

/-- 前提の組の証明。`done` は定理があり `sorry`（エラーを含む）に頼らないこと。`used` は実際に使った前提 -/
structure ProofJson where
  premises : Array String
  text     : String
  done     : Bool
  used     : Array String := #[]
  deriving ToJson, FromJson

/-- 形式化（`formal`）と証明（`proof`）のコマンドの範囲 -/
structure ExtraJson where
  id    : String
  kind  : String
  /-- 証明なら組の前提（前提 0 個は空） -/
  premises : Array String := #[]
  range : Lsp.Range
  deriving ToJson, FromJson

/-- 前提以外の子（`∋`・`+`・`-`・`∖`・`•`） -/
structure ItemJson where
  kind : String
  id   : String
  deriving ToJson, FromJson

structure SentenceJson where
  id       : String
  text     : String
  claimed  : Bool
  froms    : Array (Array String)
  items    : Array ItemJson
  /-- 形式化の項のソース（`sentence <ID> ≝ …`）。未形式化なら none -/
  formal   : Option String
  proofs   : Array ProofJson
  /-- 形式化と証明が、前提の仮定（`h_<ID>`）を通さずに使った文（定義・名前・定理。ADR 0081）。文書の順 -/
  refs     : Array String := #[]
  /-- 形式化の型が `Prop` でない（述語・名前など、真偽を持たない文。ADR 0105） -/
  definition : Bool := false
  range    : Lsp.Range
  deriving ToJson, FromJson

/-- 文の間の矢印。`kind` は `follows`（文に書いた「⇐」）・`proof`（ユーザーが書いた定理）・
`supports`（裏付け `+`。導かない）・`refutes`（反証 `-`。導かない）・`qualifies`（限定 `∖`。ADR 0049） -/
structure ArrowJson where
  src  : String
  dst  : String
  kind : String
  via  : Option String := none
  /-- `follows` の矢印が属する前提の組（0 から） -/
  group : Option Nat := none
  deriving ToJson, FromJson

/-- 書き手が宣言した関係（ADR 0077） -/
structure RelationJson where
  name   : String
  label  : String
  symbol : String
  style  : String
  range  : Lsp.Range
  deriving ToJson, FromJson

structure DocJson where
  sentences : Array SentenceJson
  arrows    : Array ArrowJson
  problems  : Array String
  /-- 形式化と証明のコマンドの範囲（エディタが作り直すので、ユーザーの Lean のコードと区別する） -/
  extra     : Array ExtraJson
  /-- 書き手が宣言した関係（ADR 0077） -/
  relations : Array RelationJson := #[]
  deriving ToJson, FromJson

structure GetDocParams where
  /-- 予約（今は使わない） -/
  version : Option Nat := none
  /-- 表示の言語（`"ja"` または `"en"`。省けば環境変数 `LEANINGS_LANG` を参照。ADR 0060） -/
  lang : Option String := none
  deriving ToJson, FromJson

/-- 型 `P₁ → … → Pₙ → Q` を前提の列と結論に分ける（依存しない矢印だけ） -/
partial def splitArrows : Expr → Array Expr × Expr
  | .forallE _ a b _ =>
    if b.hasLooseBVars then (#[], .forallE `x a b .default)
    else let (ps, q) := splitArrows b; (#[a] ++ ps, q)
  | e => (#[], e)

/-- 証明の項 `v`（型 `p₁ → … → pₙ → q`）が実際に使った前提。先頭 `n` 個のラムダを剥がして
各束縛変数の出現を見る。ラムダが `n` 個未満（イータ簡約など）ならすべて使ったとみなす -/
def usedPremises (premises : Array Name) (v : Expr) : Array Name :=
  let n := premises.size
  let rec peel : Nat → Expr → Option Expr
    | 0, e => some e
    | k, .mdata _ e => peel k e
    | k + 1, .lam _ _ body _ => peel k body
    | _, _ => none
  match peel n v with
  | none => premises
  | some body => Id.run do
    let mut out := #[]
    for h : i in [0:n] do
      if body.hasLooseBVar (n - 1 - i) then out := out.push premises[i]
    return out

/-- 環境から文書を組み立てる -/
def buildDoc (env : Environment) (text : FileMap) (en : Bool := false) : DocJson := Id.run do
  let tr (ja enStr : String) : String := if en then enStr else ja
  let entries := sentenceExt.getState env
  let ids : Std.HashSet Name := entries.foldl (fun s e => s.insert e.id) {}
  let allIds : Std.HashSet Name := (importedEntries sentenceExt env).foldl (fun s e => s.insert e.id) ids
  let mut problems := #[]
  let mut seen : Std.HashSet Name := {}
  for e in entries do
    if seen.contains e.id then problems := problems.push (tr s!"ID が重複している: {e.id}" s!"Duplicate sentence ID: {e.id}")
    seen := seen.insert e.id
  let mut arrows := #[]
  -- 文に書いた「⇐」
  for e in entries do
    for h : i in [0:e.froms.size] do
      for f in e.froms[i] do
        -- 指す文がこのファイルにあるかは確かめない（関係はファイルをまたいでよい。エディタがワークスペース全体で確かめる。ADR 0063）
        if ids.contains f then
          arrows := arrows.push { src := f.toString, dst := e.id.toString, kind := "follows", group := some i }
  -- 裏付け（`+`）：子から親へ
  for e in entries do
    for (k, c) in e.items do
      if k == "+" && ids.contains c then
        arrows := arrows.push { src := c.toString, dst := e.id.toString, kind := "supports" }
      if k == "-" && ids.contains c then
        arrows := arrows.push { src := c.toString, dst := e.id.toString, kind := "refutes" }
      if k == "∖" && ids.contains c then
        arrows := arrows.push { src := c.toString, dst := e.id.toString, kind := "qualifies" }
  -- ユーザーが書いた定理：前提と結論が文の定数（import 先も含む）なら矢印にする
  for (n, ci) in env.constants.map₂.toList do
    if let .thmInfo _ := ci then
      let (ps, q) := splitArrows ci.type
      if let .const qn _ := q then
        if allIds.contains qn then
          for p in ps do
            if let .const pn _ := p then
              if allIds.contains pn then
                arrows := arrows.push
                  { src := pn.toString, dst := qn.toString, kind := "proof", via := some n.toString }
  let formals := formalExt.getState env
  let proofs := proofExt.getState env
  let rangeOf (a b : Nat) : Lsp.Range := ⟨text.utf8PosToLspPos ⟨a⟩, text.utf8PosToLspPos ⟨b⟩⟩
  for f in formals do
    unless ids.contains f.id do problems := problems.push (tr s!"形式化した {f.id} の文がない" s!"Formalized sentence {f.id} does not exist")
  for p in proofs do
    unless ids.contains p.id do problems := problems.push (tr s!"証明した {p.id} の文がない" s!"Proved sentence {p.id} does not exist")
  -- 書き手が Lean で直接置いた中身のない名前（opaque・axiom）：∷ の文にするよう知らせる（ADR 0082）
  for (n, ci) in env.constants.map₂.toList.toArray.qsort (·.1.toString < ·.1.toString) do
    if n.isInternal || ids.contains n || ids.contains n.getPrefix then continue
    match ci with
    | .opaqueInfo _ => problems := problems.push (tr
        s!"{n} は Lean で直接置いた名前（opaque）。「sentence s_x ∷ 型」の文にすると、使う文に依存が出て、ほかのファイルの名前とも衝突しない"
        s!"{n} is declared directly in Lean (opaque). Use a sentence `sentence s_x ∷ Type` so dependencies are tracked and names do not clash across files")
    | .axiomInfo _ => problems := problems.push (tr
        s!"{n} は axiom。仮定（引数）か「sentence s_x ∷ 型」の文にする（ADR 0002）"
        s!"{n} is an axiom. Use a hypothesis (argument) or `sentence s_x ∷ Type` (ADR 0002)")
    | _ => pure ()
  let extra : Array ExtraJson :=
    formals.map (fun f => { id := f.id.toString, kind := "formal", range := rangeOf f.startPos f.stopPos }) ++
    proofs.map (fun p => { id := p.id.toString, kind := "proof", premises := p.premises.map (·.toString), range := rangeOf p.startPos p.stopPos })
  let proofInfo (p : ProofEntry) : Bool × Array String :=
    let ps := p.premises.map (·.toString)
    match env.find? p.thm with
    | some ci => match ci.value? (allowOpaque := true) with
      | some v => if v.hasSorry then (false, ps) else (true, (usedPremises p.premises v).map (·.toString))
      | none => (false, ps)
    | none => (false, ps)
  -- 定義で使った文（ADR 0081）：形式化の定数の型と値、証明の定理の型と値に出てくる文の定数（`s_x.«⇐ …»` は s_x）。
  -- 自分と、その証明の前提（仮定として使ったもの。組として出る）は除く。import した文書の文も数える
  let sentenceOf (n : Name) : Option Name :=
    if allIds.contains n then some n else if allIds.contains n.getPrefix then some n.getPrefix else none
  let constsOf1 (n : Name) : Array Name := match env.find? n with
    | some ci =>
      let v := (ci.value? (allowOpaque := false)).map (·.getUsedConstants) |>.getD #[]
      ci.type.getUsedConstants ++ v
    | none => #[]
  -- 書き手が Lean で直接書いた定義（このファイルの def）は中までたどる（その定義が使う文も依存として出す。ADR 0082）
  let isUserDef (c : Name) : Bool := (sentenceOf c).isNone && ((env.constants.map₂.find? c).map (·.isDefinition)).getD false
  let constsOf (n : Name) (_ : Bool) : Array Name := Id.run do
    let mut out := #[]
    let mut todo := #[n]
    let mut seenC : Std.HashSet Name := {}
    while h : todo.size > 0 do
      let c := todo.back; todo := todo.pop
      if seenC.contains c then continue
      seenC := seenC.insert c
      for d in constsOf1 c do
        out := out.push d
        if isUserDef d && !seenC.contains d then todo := todo.push d
    return out
  let refsOf (e : SentenceEntry) : Array String := Id.run do
    let mut out : Array Name := #[]
    let add (out : Array Name) (cs : Array Name) (skip : Array Name) : Array Name :=
      cs.foldl (fun o c => match sentenceOf c with
        | some x => if x == e.id || skip.contains x || o.contains x then o else o.push x
        | none => o) out
    if formals.any (·.id == e.id) then out := add out (constsOf e.id true) #[]
    for p in proofs.filter (·.id == e.id) do
      unless p.thm.isAnonymous do out := add out (constsOf p.thm true) p.premises
    return out.map (·.toString)
  let sentences := entries.map fun e =>
    let r : Lsp.Range := rangeOf e.startPos e.stopPos
    { id := e.id.toString, text := e.text
      claimed := e.claimed, froms := e.froms.map (·.map (·.toString))
      items := e.items.map fun (k, c) => { kind := k, id := c.toString }
      formal := (formals.find? (·.id == e.id)).map (·.text)
      proofs := (proofs.filter (·.id == e.id)).map fun p =>
        let (isDone, u) := proofInfo p
        { premises := p.premises.map (·.toString), text := p.text, done := isDone, used := u }
      refs := refsOf e
      definition := formals.any (·.id == e.id) && ((env.find? e.id).map (!·.type.isProp)).getD false
      range := r : SentenceJson }
  let relations := (relationExt.getState env).map fun r =>
    { name := r.name.toString, label := r.label, symbol := r.symbol, style := r.style, range := rangeOf r.startPos r.stopPos : RelationJson }
  return { sentences, arrows, problems, extra, relations }

@[server_rpc_method]
def getDoc (params : GetDocParams) : RequestM (RequestTask DocJson) := do
  let doc ← readDoc
  let en ← match params.lang with
    | some l => pure (l == "en")
    | none => isEn
  let notFound := if en then "Could not check to the end of the document" else "文書の終わりまで確かめられなかった"
  withWaitFindSnap doc (·.isAtEnd)
    (notFoundX := throw ⟨.invalidParams, notFound⟩)
    fun snap => return buildDoc snap.env doc.meta.text en

end Leanings
