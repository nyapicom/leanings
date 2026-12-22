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

/-- 関係の証明（反証 `-`・意味付きカスタム関係 `⟨rel⟩`。ADR 0131） -/
structure RelProofJson where
  kind  : String
  child : String
  text  : String
  done  : Bool
  deriving ToJson, FromJson

/-- 形式化（`formal`）・証明（`proof`）・関係証明（`rel_proof`）のコマンドの範囲 -/
structure ExtraJson where
  id    : String
  kind  : String
  /-- 証明なら組の前提（前提 0 個は空） -/
  premises : Array String := #[]
  /-- 宣言ブロック（`sentence s_x ⦃ ... ⦄`。ADR 0130）か -/
  block : Bool := false
  /-- 関係証明なら関係の種類（`-` または `⟨name⟩`。ADR 0131） -/
  relKind : Option String := none
  /-- 関係証明なら子の文 ID（ADR 0131） -/
  child : Option String := none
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
  /-- 文に結びつけた外部 URL（ADR 0137） -/
  url      : Option String := none
  claimed  : Bool
  froms    : Array (Array String)
  items    : Array ItemJson
  /-- 形式化の項のソース（`sentence <ID> ≝ …`）。未形式化なら none -/
  formal   : Option String
  proofs   : Array ProofJson
  /-- 形式化と証明が、前提の仮定（`h_<ID>`）を通さずに使った文（定義・名前・定理。ADR 0081）。文書の順 -/
  refs     : Array String := #[]
  /-- 形式化の型が `Prop` でない（述語・名前・宣言ブロックなど、真偽を持たない文。ADR 0105・0130） -/
  definition : Bool := false
  /-- 宣言ブロック（`sentence s_x ⦃ ... ⦄`）が導入したトップレベル定数名（ADR 0130） -/
  decls    : Array String := #[]
  /-- 関係の証明（反証 `-`・意味付きカスタム関係 `⟨rel⟩`。ADR 0131） -/
  relProofs : Array RelProofJson := #[]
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

/-- 書き手が宣言した関係（ADR 0077・0131） -/
structure RelationJson where
  name    : String
  label   : String
  symbol  : String
  style   : String
  laws    : Array String := #[]
  meaning : Option String := none
  range   : Lsp.Range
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
  let allFormals := importedEntries formalExt env ++ formals
  let proofs := proofExt.getState env
  let relProofs := relProofExt.getState env
  let rangeOf (a b : Nat) : Lsp.Range := ⟨text.utf8PosToLspPos ⟨a⟩, text.utf8PosToLspPos ⟨b⟩⟩
  for f in formals do
    unless ids.contains f.id do problems := problems.push (tr s!"形式化した {f.id} の文がない" s!"Formalized sentence {f.id} does not exist")
  for p in proofs do
    unless ids.contains p.id do problems := problems.push (tr s!"証明した {p.id} の文がない" s!"Proved sentence {p.id} does not exist")
  for rp in relProofs do
    unless ids.contains rp.id do problems := problems.push (tr s!"関係を証明した {rp.id} の文がない" s!"Sentence {rp.id} for relation proof does not exist")
  -- 宣言された関係のグラフ律違反を検査（ADR 0131）
  let allRelEntries := importedEntries relationExt env ++ relationExt.getState env
  let relMap : Std.HashMap Name RelationEntry := allRelEntries.foldl (fun m r => m.insert r.name r) {}
  let allEntries := importedEntries sentenceExt env ++ entries
  for (_, r) in relMap.toList.toArray.qsort (·.1.toString < ·.1.toString) do
    if r.laws.isEmpty then continue
    let k := "⟨" ++ r.name.toString ++ "⟩"
    let mut adj : Std.HashMap Name (Array Name) := {}
    let mut parentsOf : Std.HashMap Name (Array Name) := {}
    for e in allEntries do
      for (ik, c) in e.items do
        if ik == k then
          adj := adj.insert e.id ((adj.getD e.id #[]).push c)
          parentsOf := parentsOf.insert c ((parentsOf.getD c #[]).push e.id)
    if r.laws.contains "irreflexive" then
      for e in entries do
        if (adj.getD e.id #[]).contains e.id then
          problems := problems.push (tr
            s!"関係「{r.label}」は非反射（irreflexive）だが、{e.id} が自分自身を指している"
            s!"Relation “{r.label}” is irreflexive, but {e.id} points to itself")
    if r.laws.contains "unique_parent" then
      for (c, ps) in parentsOf.toList.toArray.qsort (·.1.toString < ·.1.toString) do
        let uniq := ps.foldl (fun acc x => if acc.contains x then acc else acc.push x) #[]
        if uniq.size > 1 && (ids.contains c || uniq.any ids.contains) then
          problems := problems.push (tr
            s!"関係「{r.label}」は単一の親（unique_parent）だが、{c} が複数の親に付いている"
            s!"Relation “{r.label}” requires a unique parent, but {c} has multiple parents")
    if r.laws.contains "acyclic" then
      -- Tarjan の強連結成分で閉路に含まれる頂点を O(V + E) で検出する
      let mut index := 0
      let mut idx : Std.HashMap Name Nat := {}
      let mut low : Std.HashMap Name Nat := {}
      let mut stack : Array Name := #[]
      let mut onStack : Std.HashSet Name := {}
      let mut inCycle : Std.HashSet Name := {}
      -- 非再帰 Tarjan DFS（深いグラフでもスタック溢れしない）
      for start in allEntries do
        let sId := start.id
        if idx.contains sId then continue
        let mut callStack : Array (Name × Nat) := #[(sId, 0)]
        idx := idx.insert sId index
        low := low.insert sId index
        index := index + 1
        stack := stack.push sId
        onStack := onStack.insert sId
        while !callStack.isEmpty do
          let (v, ni) := callStack.back!
          callStack := callStack.pop
          let nbrs := adj.getD v #[]
          if h : ni < nbrs.size then
            callStack := callStack.push (v, ni + 1)
            let w := nbrs[ni]
            if w == v then
              inCycle := inCycle.insert v
            if !idx.contains w then
              idx := idx.insert w index
              low := low.insert w index
              index := index + 1
              stack := stack.push w
              onStack := onStack.insert w
              callStack := callStack.push (w, 0)
            else if onStack.contains w then
              let lv := low.getD v 0
              let iw := idx.getD w 0
              if iw < lv then low := low.insert v iw
          else
            if low.getD v 0 == idx.getD v 0 then
              let mut comp : Array Name := #[]
              while !stack.isEmpty do
                let w := stack.back!
                stack := stack.pop
                onStack := onStack.erase w
                comp := comp.push w
                if w == v then break
              if comp.size > 1 then
                for w in comp do inCycle := inCycle.insert w
            if !callStack.isEmpty then
              let (p, _) := callStack.back!
              let lp := low.getD p 0
              let lv := low.getD v 0
              if lv < lp then low := low.insert p lv
      let mut reported : Std.HashSet Name := {}
      for e in entries do
        if inCycle.contains e.id && !reported.contains e.id then
          reported := reported.insert e.id
          problems := problems.push (tr
            s!"関係「{r.label}」は非巡回（acyclic）だが、{e.id} を含む循環がある"
            s!"Relation “{r.label}” is acyclic, but {e.id} is part of a cycle")
  -- 宣言ブロックが導入した定数名 → 文の ID（import 先も含む。ADR 0130）
  let declOwner : Std.HashMap Name Name :=
    allFormals.foldl (fun m f => f.decls.foldl (fun m d => m.insert d f.id) m) {}
  -- 定数名（やその射影・コンストラクタ・組の証明定理）を、所有する文の ID へ解決する
  let sentenceOf (n : Name) : Option Name := Id.run do
    let mut cur := n
    while !cur.isAnonymous do
      if allIds.contains cur then return some cur
      if let some owner := declOwner.get? cur then return some owner
      cur := cur.getPrefix
    return none
  -- 書き手が Lean で直接置いた中身のない名前（opaque・axiom）：∷ の文にするよう知らせる（ADR 0082）。
  -- 宣言ブロック内の opaque は文に紐づくので除外し、axiom は常に知らせる（ADR 0002）。
  -- 該当する問題だけ集めてからソートし、正常時の全定数ソートを避ける
  let mut declProblems : Array (String × String) := #[]
  for (n, ci) in env.constants.map₂.toList do
    if n.isInternal then continue
    match ci with
    | .opaqueInfo _ =>
      if (sentenceOf n).isNone then
        declProblems := declProblems.push (n.toString, tr
          s!"{n} は Lean で直接置いた名前（opaque）。「sentence s_x ∷ 型」の文にすると、使う文に依存が出て、ほかのファイルの名前とも衝突しない"
          s!"{n} is declared directly in Lean (opaque). Use a sentence `sentence s_x ∷ Type` so dependencies are tracked and names do not clash across files")
    | .axiomInfo _ =>
      if !ids.contains n && !ids.contains n.getPrefix then
        declProblems := declProblems.push (n.toString, tr
          s!"{n} は axiom。仮定（引数）か「sentence s_x ∷ 型」の文にする（ADR 0002）"
          s!"{n} is an axiom. Use a hypothesis (argument) or `sentence s_x ∷ Type` (ADR 0002)")
    | _ => pure ()
  for (_, msg) in declProblems.qsort (·.1 < ·.1) do
    problems := problems.push msg
  let extra : Array ExtraJson :=
    formals.map (fun f => { id := f.id.toString, kind := "formal", block := f.isBlock, range := rangeOf f.startPos f.stopPos }) ++
    proofs.map (fun p => { id := p.id.toString, kind := "proof", premises := p.premises.map (·.toString), range := rangeOf p.startPos p.stopPos }) ++
    relProofs.map (fun rp => { id := rp.id.toString, kind := "rel_proof", relKind := some rp.relKind, child := some rp.child.toString, range := rangeOf rp.startPos rp.stopPos })
  let relProofDone (rp : RelProofEntry) : Bool :=
    match env.find? rp.thm with
    | some ci => match ci.value? (allowOpaque := true) with
      | some v => !v.hasSorry
      | none => false
    | none => false
  let proofInfo (p : ProofEntry) : Bool × Array String :=
    let ps := p.premises.map (·.toString)
    match env.find? p.thm with
    | some ci => match ci.value? (allowOpaque := true) with
      | some v => if v.hasSorry then (false, ps) else (true, (usedPremises p.premises v).map (·.toString))
      | none => (false, ps)
    | none => (false, ps)
  -- 定義で使った文（ADR 0081・0130）：形式化の定数・宣言ブロックの定数と証明の定理の型・値に出てくる文の定数。
  -- 自分と、その証明の前提（仮定として使ったもの。組として出る）は除く。import した文書の文も数える
  let constsOf1 (n : Name) : Array Name := match env.find? n with
    | some ci =>
      let v := (ci.value? (allowOpaque := false)).map (·.getUsedConstants) |>.getD #[]
      let ctors := match ci with
        | .inductInfo ii => ii.ctors.foldl (fun acc c =>
            match env.find? c with
            | some cci => acc ++ cci.type.getUsedConstants
            | none => acc) #[]
        | _ => #[]
      ci.type.getUsedConstants ++ v ++ ctors
    | none => #[]
  -- 形式化・証明・関係証明を文 ID ごとに索引化（O(N²) の線形走査を O(N) に）
  let formalById : Std.HashMap Name FormalEntry :=
    formals.foldl (fun m f => if m.contains f.id then m else m.insert f.id f) {}
  let proofsById : Std.HashMap Name (Array ProofEntry) :=
    proofs.foldl (fun m p => m.insert p.id ((m.getD p.id #[]).push p)) {}
  let relProofsById : Std.HashMap Name (Array RelProofEntry) :=
    relProofs.foldl (fun m rp => m.insert rp.id ((m.getD rp.id #[]).push rp)) {}
  -- 書き手が Lean で直接書いた定義（このファイルの def）は中までたどる（その定義が使う文も依存として出す。ADR 0082）
  let isUserDef (c : Name) : Bool := (sentenceOf c).isNone && ((env.constants.map₂.find? c).map (·.isDefinition)).getD false
  -- ユーザー定義が間接に参照する定数集合をメモ化
  let userDefCache : Std.HashMap Name (Array Name) := Id.run do
    let mut cache : Std.HashMap Name (Array Name) := {}
    for (n, ci) in env.constants.map₂.toList do
      if ci.isDefinition && (sentenceOf n).isNone then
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
        cache := cache.insert n out
    return cache
  let constsOf (n : Name) : Array Name := Id.run do
    let mut out := #[]
    for d in constsOf1 n do
      out := out.push d
      if let some extraCs := userDefCache.get? d then
        out := out ++ extraCs
    return out
  let refsOf (e : SentenceEntry) : Array String := Id.run do
    let mut out : Array Name := #[]
    let mut outSet : Std.HashSet Name := {}
    let add (state : Array Name × Std.HashSet Name) (cs : Array Name) (skip : Array Name) : Array Name × Std.HashSet Name :=
      cs.foldl (fun (o, oSet) c => match sentenceOf c with
        | some x =>
          if x == e.id || skip.contains x || oSet.contains x then (o, oSet)
          else (o.push x, oSet.insert x)
        | none => (o, oSet)) state
    if let some f := formalById.get? e.id then
      (out, outSet) := add (out, outSet) (constsOf e.id) #[]
      for d in f.decls do
        if d != e.id then (out, outSet) := add (out, outSet) (constsOf d) #[]
    for p in proofsById.getD e.id #[] do
      unless p.thm.isAnonymous do (out, outSet) := add (out, outSet) (constsOf p.thm) p.premises
    for rp in relProofsById.getD e.id #[] do
      unless rp.thm.isAnonymous do (out, outSet) := add (out, outSet) (constsOf rp.thm) #[rp.child]
    return out.map (·.toString)
  let sentences := entries.map fun e =>
    let r : Lsp.Range := rangeOf e.startPos e.stopPos
    let fm := formalById.get? e.id
    let isDef := match fm with
      | none => false
      | some f =>
        if f.isBlock && !f.decls.contains e.id then true
        else ((env.find? e.id).map (!·.type.isProp)).getD false
    { id := e.id.toString, text := e.text, url := e.url
      claimed := e.claimed, froms := e.froms.map (·.map (·.toString))
      items := e.items.map fun (k, c) => { kind := k, id := c.toString }
      formal := fm.map (·.text)
      proofs := (proofsById.getD e.id #[]).map fun p =>
        let (isDone, u) := proofInfo p
        { premises := p.premises.map (·.toString), text := p.text, done := isDone, used := u }
      refs := refsOf e
      definition := isDef
      decls := fm.map (fun f => f.decls.map (·.toString)) |>.getD #[]
      relProofs := (relProofsById.getD e.id #[]).map fun rp =>
        { kind := rp.relKind, child := rp.child.toString, text := rp.text, done := relProofDone rp }
      range := r : SentenceJson }
  let relations := (relationExt.getState env).map fun r =>
    { name := r.name.toString, label := r.label, symbol := r.symbol, style := r.style, laws := r.laws, meaning := r.meaning, range := rangeOf r.startPos r.stopPos : RelationJson }
  return { sentences, arrows, problems, extra, relations }

/-! ## 正本を汚さず #eval / #check / #print axioms を実行する RPC（ADR 0131） -/

structure EvalParams where
  code : String
  lang : Option String := none
  deriving ToJson, FromJson

structure EvalMessage where
  severity : String
  text     : String
  deriving ToJson, FromJson

structure EvalResult where
  messages : Array EvalMessage
  deriving ToJson, FromJson

/-- 指定した環境の上で Lean コマンド列を一時実行し、出力メッセージだけを返す（元の環境は変更しない） -/
def evalSnippetCore (env : Environment) (opts : Options) (code : String) : IO EvalResult := do
  let ictx := Parser.mkInputContext code "<eval>"
  let mut cmdState := Elab.Command.mkState env {} opts
  let mut pstate : Parser.ModuleParserState := {}
  let cmdCtx : Elab.Command.Context := {
    fileName := "<eval>"
    fileMap := ictx.fileMap
    snap? := none
    cancelTk? := none
  }
  let mut out : Array EvalMessage := #[]
  let drain (msgs : MessageLog) (acc : Array EvalMessage) : IO (Array EvalMessage) := do
    let mut a := acc
    for msg in msgs.toList do
      let sev := match msg.severity with
        | .information => "info"
        | .warning => "warning"
        | .error => "error"
      let txt ← msg.data.toString
      a := a.push { severity := sev, text := txt.trimAscii.toString }
    return a
  for _ in [0:64] do
    let pmctx : Parser.ParserModuleContext := { env := cmdState.env, options := opts }
    let (stx, pstate', msgLog) := Parser.parseCommand ictx pmctx pstate {}
    pstate := pstate'
    out ← drain msgLog out
    if Parser.isTerminalCommand stx then break
    cmdState := { cmdState with messages := {} }
    match ← ((Elab.Command.elabCommandTopLevel stx).run cmdCtx |>.run cmdState).toBaseIO with
    | .ok (_, cmdState') =>
      out ← drain cmdState'.messages out
      cmdState := cmdState'
    | .error e =>
      let txt ← e.toMessageData.toString
      out := out.push { severity := "error", text := txt.trimAscii.toString }
      break
  return { messages := out }

@[server_rpc_method]
def evalSnippet (params : EvalParams) : RequestM (RequestTask EvalResult) := do
  let doc ← readDoc
  let en ← match params.lang with
    | some l => pure (l == "en")
    | none => isEn
  let notFound := if en then "Could not check to the end of the document" else "文書の終わりまで確かめられなかった"
  withWaitFindSnap doc (·.isAtEnd)
    (notFoundX := throw ⟨.invalidParams, notFound⟩)
    fun snap => evalSnippetCore snap.env snap.cmdState.scopes.head!.opts params.code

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
