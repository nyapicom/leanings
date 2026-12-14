/-!
# 本文と未形式化の文

文書の正本は `sentence` のコマンド（`Leanings.Sentence`）。ここには、その本文を命題にするための
最小限の定義だけを置く（ADR 0061）。
-/

universe u

namespace Leanings

/-- 本文の断片：文字列か、文中のリンク（`[[ID]]`・`[[ID|表示名]]`）。
リンク先は値ではなく名前（文の ID）で持つ。値で持つと、文どうしの相互リンク（A→B→A）が作れない。
`alias` は表示名。なければリンク先の本文を表示する。 -/
inductive Inline where
  | str (s : String)
  | link (target : Lean.Name) (alias : Option String := none)
  deriving DecidableEq, Inhabited

/-- 本文。文字列とリンクの列 -/
abbrev Text := List Inline

instance : Coe String Text := ⟨fun s => [.str s]⟩

/-- 命題としての同一性に関係するのは、文字列とリンク先だけ。表示名は落とす。 -/
def Text.erase (t : Text) : Text :=
  t.map fun
    | .link n _ => .link n
    | i => i

/-- 命題の中身（`Stmt` から使う）。直接は使わない -/
opaque StmtCore : Text → Prop

/-- 未形式化の文。テキストそのものが命題を決める（同じテキストなら同じ命題）。
テキストにはリンクを含められる（「xは[[寛容の原理]]で読んでいる」）。
指示語はリンクにすると、指す先の ID が命題に入る（`[[s12|これ]]は重要だ` と `[[s40|これ]]は重要だ` は別の命題）。
表示名は命題に入らない（`[[s12|これ]]` と `[[s12|それ]]` は同じ命題）。 -/
def Stmt (t : Text) : Prop := StmtCore t.erase

/-- 指示語をリンクにすると、指す先が違えば別の命題、表示名だけ違えば同じ命題 -/
example : Stmt [.link `s12 (alias := some "これ"), .str "は重要だ"]
        = Stmt [.link `s12 (alias := some "それ"), .str "は重要だ"] := rfl

/-- 「x は文 s の例外」（ADR 0076）。中身は決めない（`opaque`。axiom ではない）ので、
例外であることも、例外でないことも証明できない。典型的に言える文は
`∀ x, 鳥 x → ¬ 例外 s_a x → 飛ぶ x` と形式化し、個体に当てはめるときは
「t は s_a の例外でない」（`¬ 例外 s_a t`）を前提の文として書き手が引き受ける。
文は名前で指す（文の定数を使うと、自分の形式化の中で自分を指せない）。 -/
opaque Abnormal {α : Sort u} (s : Lean.Name) (x : α) : Prop

end Leanings

/-- `例外 s_a x`：x は文 s_a の例外（ADR 0076）。`例外` は識別子にならない文字なので、記号にしても名前を奪わない -/
syntax:max "例外 " ident term:max : term
/-- `abnormal% s_a x`：`例外 s_a x` と同じ（ASCII） -/
syntax:max "abnormal% " ident term:max : term
macro_rules
  | `(例外 $i $x) => `(Leanings.Abnormal $(Lean.quote i.getId) $x)
  | `(abnormal% $i $x) => `(Leanings.Abnormal $(Lean.quote i.getId) $x)
