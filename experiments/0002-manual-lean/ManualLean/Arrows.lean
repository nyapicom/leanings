import Lean
import ManualLean.Basic

/-!
# 表示の層：命題の層から文の間の矢印を拾う

ユーザーは論理の関係を命題の層（`.claim`・`.proof`）にだけ書く。文の間の矢印は書かない。
このコマンドは文書の値（Lean の式）をたどり、次の規則で矢印を作る。エディタはこれを図として描く。

- 文 S の証明の前提が、文 T の主張と一致する → T ⟶ S
- 文 S の主張が `A → B` の形で、`A` が文 T の主張と一致する → T ⟶ S

一致は命題の式の比較（reducible な定義だけ展開）で判定する。`Stmt` は opaque なので、
未形式化の文は同じテキストのときだけ一致する。
-/

namespace Leanings.Arrows
open Lean Meta Elab Command

structure Item where
  sid   : Name
  proof : Bool   -- true なら証明（`e` はその型）、false なら主張（`e` は命題）
  e     : Expr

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
  | Block.claim p => return match cur with
      | some n => #[{ sid := n, proof := false, e := p }]
      | none => #[]
  | Block.proof p _ => return match cur with
      | some n => #[{ sid := n, proof := true, e := p }]
      | none => #[]
  | _ => return #[]

/-- 前提 `h` に一致する主張を持つ文（`self` 以外） -/
def sources (claims : Array Item) (self : Name) (h : Expr) : MetaM (Array Name) := do
  let mut out := #[]
  for c in claims do
    if c.sid != self && !out.contains c.sid then
      if ← withReducible (isDefEq c.e h) then out := out.push c.sid
  return out

def arrows (items : Array Item) : MetaM (Array (Name × Name × MessageData)) := do
  let claims := items.filter (!·.proof)
  let mut out := #[]
  for it in items do
    if it.proof then
      out ← forallTelescope it.e fun hs _ => do
        let mut out := out
        for h in hs do
          let ty ← inferType h
          for t in ← sources claims it.sid ty do
            out := out.push (t, it.sid, m!"証明の前提 {ty}")
        return out
    else
      match it.e with
      | .forallE _ a b _ =>
          if !b.hasLooseBVars then
            for t in ← sources claims it.sid a do
              out := out.push (t, it.sid, m!"{a} → {b}")
      | _ => pure ()
  return out

/-- `#arrows d`：文書 `d` の文の間の矢印を一覧する -/
elab "#arrows " d:ident : command => liftTermElabM do
  let c ← realizeGlobalConstNoOverloadWithInfo d
  let mut items := #[]
  for b in ← listElems (mkConst c) do items := items ++ (← collect none b)
  let as ← arrows items
  let lines := as.toList.map fun (t, s, why) => m!"{t} ⟶ {s}    （{why}）"
  logInfo (MessageData.joinSep lines "\n")

end Leanings.Arrows
