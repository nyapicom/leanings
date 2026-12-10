import Lean
import ManualLean.Basic

/-!
# 表示の層：命題の層から文の間の矢印を拾う

ユーザーは論理の関係を命題の層（`.claim`・`.proof`）にだけ書く。文の間の矢印は書かない。
このコマンドは文書の値（Lean の式）をたどり、次の規則で矢印を作る。エディタはこれを図として描く。

- 文 S の証明の前提が、文 T の主張と一致する → T ⟶ S
- 文 S の主張が `A → B` の形で、`A` が文 T の主張と一致する → T ⟶ S
- 文 S が「m は g の手段」を記録し、文 T が g を望み・手段の対象・言い換えとして述べている → S ⟶ T

一致は命題の式の比較（reducible な定義だけ展開）で判定する。`Stmt` は opaque なので、
未形式化の文は同じテキストのときだけ一致する。
-/

namespace Leanings.Arrows
open Lean Meta Elab Command

inductive Kind where
  | claim   -- `e` は主張の命題
  | proof   -- `e` は証明の型
  | goal    -- `e` は文が目的として述べている命題（望み・手段の対象・言い換え）
  | means   -- `e` は手段、`e2` はその目的
  deriving BEq

structure Item where
  sid  : Name
  kind : Kind
  e    : Expr
  e2   : Expr := .bvar 0

partial def listElems (e : Expr) : MetaM (List Expr) := do
  let e ← whnfD e
  match_expr e with
  | List.cons _ x xs => return x :: (← listElems xs)
  | List.nil _ => return []
  | _ => throwError "リストとして読めない式: {e}"

partial def collect (cur : Option Name) (b : Expr) : MetaM (Array Item) := do
  let b ← whnfD b
  match_expr b with
  | Block.sent id _ formal children =>
      let n ← reduceEval (α := Name) id
      let mut acc := #[]
      for f in ← listElems formal do acc := acc ++ (← collect (some n) f)
      for c in ← listElems children do acc := acc ++ (← collect (some n) c)
      return acc
  | Block.unit _ formal =>
      let mut acc := #[]
      for f in ← listElems formal do acc := acc ++ (← collect cur f)
      return acc
  | _ =>
  let some n := cur | return #[]
  match_expr b with
  | Block.claim p => return #[{ sid := n, kind := .claim, e := p }]
  | Block.proof p _ => return #[{ sid := n, kind := .proof, e := p }]
  | Block.wants _ g => return #[{ sid := n, kind := .goal, e := g }]
  | Block.samePred p q => return #[{ sid := n, kind := .goal, e := p }, { sid := n, kind := .goal, e := q }]
  | Block.guess inner => collect cur inner
  | Block.means m g => return #[{ sid := n, kind := .means, e := m, e2 := g }]
  | _ => return #[]

/-- 前提 `h` に一致する主張を持つ文（`self` 以外） -/
def sources (claims : Array Item) (self : Name) (h : Expr) : MetaM (Array Name) := do
  let mut out := #[]
  for c in claims do
    if c.sid != self && !out.contains c.sid then
      if ← withReducible (isDefEq c.e h) then out := out.push c.sid
  return out

def arrows (items : Array Item) : MetaM (Array (Name × Name × MessageData)) := do
  let claims := items.filter (·.kind == .claim)
  -- 目的として述べられているもの：望み・言い換え・他の手段の「手段側」
  let goals := items.filter (·.kind == .goal) ++
    (items.filter (·.kind == .means)).map fun it => { it with kind := .goal }
  let mut out := #[]
  for it in items do
    if it.kind == .means then
      -- 目的は、最初に述べた文（文書順で最初）にだけ矢印を引く。言い換えで再登場した文には引かない
      if let some t := (← sources goals it.sid it.e2)[0]? then
        out := out.push (it.sid, t, m!"手段 {it.e} ⇒ 目的 {it.e2}")
    else if it.kind == .proof then
      out ← forallTelescope it.e fun hs _ => do
        let mut out := out
        for h in hs do
          let ty ← inferType h
          for t in ← sources claims it.sid ty do
            out := out.push (t, it.sid, m!"証明の前提 {ty}")
        return out
    else if it.kind == .claim then
      match it.e with
      | .forallE _ a b _ =>
          if !b.hasLooseBVars then
            for t in ← sources claims it.sid a do
              out := out.push (t, it.sid, m!"{a} → {b}")
      | _ => pure ()
    else pure ()
  return out

/-- `#arrows d [a]`：文書 `d`（と、文の ID で結びつけた層 `a`）の文の間の矢印を一覧する -/
elab "#arrows " d:ident a:(ident)? : command => liftTermElabM do
  let c ← realizeGlobalConstNoOverloadWithInfo d
  let mut items := #[]
  for b in ← listElems (mkConst c) do items := items ++ (← collect none b)
  if let some a := a then
    let ca ← realizeGlobalConstNoOverloadWithInfo a
    for pr in ← listElems (mkConst ca) do
      let pr ← whnfD pr
      let_expr Prod.mk _ _ id b := pr | throwError "(ID, ブロック) の組として読めない: {pr}"
      items := items ++ (← collect (some (← reduceEval (α := Name) id)) b)
  let as ← arrows items
  -- 同じ2文の間の矢印は1本にまとめる
  let mut seen : Array (Name × Name) := #[]
  let mut lines := #[]
  for (t, s, why) in as do
    if !seen.contains (t, s) then
      seen := seen.push (t, s)
      lines := lines.push m!"{t} ⟶ {s}    （{why}）"
  logInfo (MessageData.joinSep lines.toList "\n")

end Leanings.Arrows
