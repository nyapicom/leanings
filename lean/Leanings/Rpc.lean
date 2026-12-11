import Lean
import Leanings.Sentence

/-!
# エディタ向けの RPC（ADR 0005）

エディタは Lean の構文を自前で解析しない。言語サーバーに `Leanings.getDoc` を呼び、
ファイルを最後まで確かめた時点の環境から、文の木・矢印・問題点を JSON で受け取る。
-/

namespace Leanings
open Lean Server Lsp RequestM

structure SentenceJson where
  id       : String
  parent   : Option String
  text     : String
  claimed  : Bool
  froms    : Array (Array String)
  supports : Bool
  exemplifies : Bool
  range    : Lsp.Range
  deriving ToJson, FromJson

/-- 文の間の矢印。`kind` は `follows`（文に書いた「⇐」）・`proof`（ユーザーが書いた定理）・
`supports`（裏付け `+`。導かない） -/
structure ArrowJson where
  src  : String
  dst  : String
  kind : String
  via  : Option String := none
  /-- `follows` の矢印が属する前提の組（0 から） -/
  group : Option Nat := none
  deriving ToJson, FromJson

structure DocJson where
  sentences : Array SentenceJson
  arrows    : Array ArrowJson
  problems  : Array String
  deriving ToJson, FromJson

structure GetDocParams where
  /-- 予約（今は使わない） -/
  version : Option Nat := none
  deriving ToJson, FromJson

/-- 型 `P₁ → … → Pₙ → Q` を前提の列と結論に分ける（依存しない矢印だけ） -/
partial def splitArrows : Expr → Array Expr × Expr
  | .forallE _ a b _ =>
    if b.hasLooseBVars then (#[], .forallE `x a b .default)
    else let (ps, q) := splitArrows b; (#[a] ++ ps, q)
  | e => (#[], e)

/-- 環境から文書を組み立てる -/
def buildDoc (env : Environment) (text : FileMap) : DocJson := Id.run do
  let entries := sentenceExt.getState env
  let ids : Std.HashSet Name := entries.foldl (fun s e => s.insert e.id) {}
  let mut problems := #[]
  let mut seen : Std.HashSet Name := {}
  for e in entries do
    if seen.contains e.id then problems := problems.push s!"ID が重複している: {e.id}"
    seen := seen.insert e.id
    if let some p := e.parent then
      unless ids.contains p do problems := problems.push s!"{e.id} の親 {p} がない"
  let mut arrows := #[]
  -- 文に書いた「⇐」
  for e in entries do
    for h : i in [0:e.froms.size] do
      for f in e.froms[i] do
        if ids.contains f then
          arrows := arrows.push { src := f.toString, dst := e.id.toString, kind := "follows", group := some i }
        else
          problems := problems.push s!"{e.id} の前提 {f} がない"
  -- 裏付け（`+`）：子から親へ
  for e in entries do
    if e.supports then
      if let some p := e.parent then
        arrows := arrows.push { src := e.id.toString, dst := p.toString, kind := "supports" }
  -- ユーザーが書いた定理：前提と結論が文の定数なら矢印にする
  for (n, ci) in env.constants.map₂.toList do
    if let .thmInfo _ := ci then
      let (ps, q) := splitArrows ci.type
      if let .const qn _ := q then
        if ids.contains qn then
          for p in ps do
            if let .const pn _ := p then
              if ids.contains pn then
                arrows := arrows.push
                  { src := pn.toString, dst := qn.toString, kind := "proof", via := some n.toString }
  let sentences := entries.map fun e =>
    let r : Lsp.Range := ⟨text.utf8PosToLspPos ⟨e.startPos⟩, text.utf8PosToLspPos ⟨e.stopPos⟩⟩
    { id := e.id.toString, parent := e.parent.map (·.toString), text := e.text
      claimed := e.claimed, froms := e.froms.map (·.map (·.toString))
      supports := e.supports, exemplifies := e.exemplifies, range := r : SentenceJson }
  return { sentences, arrows, problems }

@[server_rpc_method]
def getDoc (_ : GetDocParams) : RequestM (RequestTask DocJson) := do
  let doc ← readDoc
  withWaitFindSnap doc (·.isAtEnd)
    (notFoundX := throw ⟨.invalidParams, "文書の終わりまで確かめられなかった"⟩)
    fun snap => return buildDoc snap.env doc.meta.text

end Leanings
