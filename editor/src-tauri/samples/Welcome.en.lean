import Leanings

sentence s_w0310 ≝ (2 : Nat) ∣ 4 + 4
sentence s_w0311 ≝ ∀ a b : Nat, 2 ∣ a → 2 ∣ b → 2 ∣ a + b
sentence s_w0312 ≝ (2 : Nat) ∣ 4

sentence s_w0000 "Welcome to Leanings" • s_w0100 • s_w0200 • s_w0300 • s_w0400
sentence s_w0100 "Each line is one sentence. Enter writes the next sentence; Tab makes it a child of the one above" • s_w0101 • s_w0102
sentence s_w0101 "You don’t need to think about which file to write in. ⌘P finds a sentence; ⌘. zooms into it"
sentence s_w0102 "Type “[” twice to link to another sentence (e.g. [[s_w0100]])"
sentence s_w0200 "The symbol at the left of a line is its relation to the parent. Change it with ⌥1–⌥6" • s_w0201 • s_w0210 • s_w0220
sentence s_w0201 "∵ premise, + support, ∋ example, − counter, ∖ exception, dot for other. ⌘Enter makes a sentence a claim (⊢)"
sentence s_w0210 "e.g. The ground is wet" ⊢ ⇐ s_w0211 + s_w0212
sentence s_w0211 "It rained"
sentence s_w0212 "There are puddles"
sentence s_w0220 "Fruit" ∋ s_w0221 ∋ s_w0222
sentence s_w0221 "Apple"
sentence s_w0222 "Orange"
sentence s_w0300 "Formalize in Lean only the sentences that must not be misread, in “Formalization” on the right panel (⌥⌘B shows it). When you write a proof, the sentences it uses appear below as premises" • s_w0310
sentence s_w0310 "e.g. 4 + 4 is even (a green ✓ means a theorem)" ⊢ ⇐ s_w0311 s_w0312
sentence s_w0311 "The sum of two even numbers is even"
sentence s_w0312 "4 is even"
sentence s_w0400 "⌘⇧P lists the commands, including ones that ask an AI to formalize or organize. Feel free to delete this introduction"

sentence s_w0310 := h_s_w0311 4 4 h_s_w0312 h_s_w0312
sentence s_w0311 := by
  intro a b ⟨k, hk⟩ ⟨l, hl⟩
  exact ⟨k + l, by rw [hk, hl, Nat.mul_add]⟩
sentence s_w0312 := by decide
