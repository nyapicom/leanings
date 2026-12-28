import Leanings

sentence ⟨source⟩ "Source" "※" aside

sentence s_w0410 ≝ (2 : Nat) ∣ 4 + 4
sentence s_w0411 ≝ ∀ a b : Nat, 2 ∣ a → 2 ∣ b → 2 ∣ a + b
sentence s_w0412 ≝ (2 : Nat) ∣ 4
sentence s_w0501 ∷ Type
sentence s_w0502 ∷ s_w0501 → Prop
sentence s_w0503 ∷ s_w0501 → Prop
sentence s_w0504 ∷ s_w0501 → Prop
sentence s_w0510 ≝ ∀ x, s_w0502 x → ¬ 例外 s_w0510 x → s_w0503 x
sentence s_w0520 ≝ ∀ x, s_w0504 x → s_w0503 x
sentence s_w0521 ≝ ∀ x, s_w0504 x → s_w0502 x
sentence s_w0522 ≝ ∀ x, s_w0504 x → ¬ 例外 s_w0510 x

sentence s_w0000 "Welcome to Leanings. This is a standalone guide—edit freely to try things out (changes are not saved; reopening or “Reset guide” above restores it. Use “Back to previous workspace” or “Open the guide (introduction)” in ⌘⇧P to switch anytime)" • s_w0100 • s_w0200 • s_w0300 • s_w0400 • s_w0500 • s_w0600
sentence s_w0100 "Writing: each line is one sentence. Enter writes the next sentence; Tab makes it a child of the one above. Pasting Markdown headings or lists (⌘V) expands them into a hierarchy (⇧⌘V pastes as a single line)" • s_w0101 • s_w0102 • s_w0103 • s_w0104
sentence s_w0101 "You don’t need to think about which file to write in. ⌘P finds a sentence (← / → browses parents and children); ⌘F searches and ⌥⌘F opens replace (“Lean” includes formalizations)"
sentence s_w0102 "Type “[” twice to link to another sentence (e.g. [[s_w0200]]). Click a link to jump there, and press ⌃- to go back"
sentence s_w0103 "Overview: ⌘↑ folds children (▸N at the end of the line) and ⌘↓ expands them (⌘⇧P shows up to level 1–3). ⌘. zooms in (⌘⇧. goes back), and ⌘\\ toggles the reference pane to view another section while inserting links or adding premises (⌘⇧\\ opens the current sentence there)"
sentence s_w0104 "Lean website (paste a URL onto an empty line to fetch its title as text; click the badge to open, hover to preview)" ↗ "https://lean-lang.org/"
sentence s_w0200 "Relations: the symbol at the left of a line is its relation to the parent. Change it with ⌥1–⌥7 or the side panel (⌥⌘B)" • s_w0201 • s_w0210 • s_w0215 • s_w0220 • s_w0230 • s_w0240 • s_w0250 • s_w0260 • s_w0270 • s_w0280 • s_w0290
sentence s_w0201 "∵ premise, + support, ∋ example, − counter, ∖ exception, dot for other. ∵ and + start folded; click the count at the end of the line or press ⌘↓ to show them (folded lines show their unestablished premises in a box above, which disperses to folded children when expanded)"
sentence s_w0210 "e.g. The ground is wet (two ∵ groups; either one is enough)" ⊢ ⇐ s_w0211 ⇐ s_w0212 + s_w0213 - s_w0214
sentence s_w0211 "It rained"
sentence s_w0212 "Someone watered it"
sentence s_w0213 "There are puddles"
sentence s_w0214 "It felt dry when I touched it"
sentence s_w0215 "e.g. Let’s bring an umbrella (unbranched arguments unfold forward with ▾ when opened via ⌘↓; inside premises, Enter adds a deduction step, Shift+Enter adds a parallel premise, and ⌥↑↓ reorders)" ⊢ ⇐ s_w0216
sentence s_w0216 "Going outside will get me wet" ⇐ s_w0217 s_w0218
sentence s_w0217 "It is raining right now"
sentence s_w0218 "I am about to go outside"
sentence s_w0220 "e.g. Fruit" ∋ s_w0221 ∋ s_w0222
sentence s_w0221 "Apple"
sentence s_w0222 "Orange"
sentence s_w0230 "e.g. The meeting is on Monday (a ∖ child is an exception; the parent shows “typically” at the end)" ∖ s_w0231
sentence s_w0231 "Not on holiday Mondays"
sentence s_w0240 "Sentences that each follow from the other alone line up with ⇔ (equivalent). Enter on a ⇔ line adds another rewording"
sentence s_w0250 "e.g. The three sides of the triangle are equal" ⇐ s_w0251
sentence s_w0251 "The three angles of the triangle are equal" ⇐ s_w0250
sentence s_w0260 "Order (↓) is built in: its children are drawn as a sequence (timeline) in written order (copying produces a numbered list 1. 2. 3., and pasting a numbered list creates order relations). Declare your own relations in “Relations” in Settings, drawn as normal children, a sequence or an aside (sources and the like). Examples below"
sentence s_w0270 "e.g. A day" ⟨order⟩ s_w0271 ⟨order⟩ s_w0272 ⟨order⟩ s_w0273
sentence s_w0271 "Morning"
sentence s_w0272 "Noon"
sentence s_w0273 "Night"
sentence s_w0280 "e.g. Light travels about 300,000 km per second" ⟨source⟩ s_w0281
sentence s_w0281 "Chronological Scientific Tables"
sentence s_w0290 "A sentence can appear in many places (⌘C then ⌘V with nothing selected). Later occurrences fold into ⋯; click it or press ⌘↓ to open in place. Below is the example above" • s_w0210
sentence s_w0300 "Claims: ⌘Enter makes a sentence a claim (⊢). The color of ⊢ tells its support" • s_w0301 • s_w0302
sentence s_w0301 "Blue is a claim with support (premises or support, like “The ground is wet” above), green is proved in Lean (a theorem), orange-red is a claim with no support at all"
sentence s_w0302 "e.g. A claim with no support" ⊢
sentence s_w0400 "Formalization and proof: formalize in Lean only the sentences that must not be misread, in “Formalization” on the side panel. A formalized sentence shows ✓ before its text (green for a theorem)" • s_w0401 • s_w0402 • s_w0410
sentence s_w0401 "For a formalized sentence, click “+ Add proof” under “Premises & proofs” on the side panel to write a proof per group (without premises it becomes a theorem; referencing another formalized proposition via @ or h_… adds it as a premise automatically; proved groups get green brackets)"
sentence s_w0402 "In the formalization and proof editors, sentence IDs appear as label chips (⌘-click to jump; toggle raw IDs with the “Labels” button), with declaration blocks like structure/inductive (+ Decl), “Try in Lean” (#eval/#check), Unicode input like \\forall, sentence completion via @, and goal state at the cursor"
sentence s_w0410 "e.g. 4 + 4 is even (its premises are all theorems, so this is a theorem too)" ⊢ ⇐ s_w0411 s_w0412
sentence s_w0411 "The sum of two even numbers is even"
sentence s_w0412 "4 is even"
sentence s_w0500 "Names and typicality: a name shared by several sentences is a sentence of its own, with “∷ type” in its formalization" • s_w0501 • s_w0502 • s_w0503 • s_w0504 • s_w0507 • s_w0505 • s_w0510 • s_w0506 • s_w0520
sentence s_w0501 "Living thing"
sentence s_w0502 "Is a bird"
sentence s_w0503 "Flies"
sentence s_w0504 "Is a sparrow"
sentence s_w0505 "A sentence that holds only typically is formalized with the exception predicate “例外 sentence x” excluded in its condition, and exceptions go under it as ∖ children"
sentence s_w0507 "A name or predicate sentence (its formalization is not a proposition) gets ≔ instead of ✓ (on a dotted line, ≔ replaces the dot). It has no truth value, so it cannot be claimed (⊢)"
sentence s_w0510 "Birds typically fly" ∖ s_w0511
sentence s_w0511 "Penguins don’t fly"
sentence s_w0506 "The sentence below is derived in Lean all the way from the premises in the box above, so the → at its left and the box are green (both blue while a step in between is unproved). The box appears while supports are folded and disperses to folded children when expanded (click text to edit in place, + on the header adds a premise, and × removes a direct premise). The definitions it uses (the name sentences) appear as children, grouped by a gray line, together with the premises when you click the ∵ count at the end of the line (a line without ∵ or + shows ▸). “Not an exception” is the writer’s assumption (a typicality assumption)"
sentence s_w0520 "Sparrows fly" ⇐ s_w0510 s_w0521 s_w0522
sentence s_w0521 "Sparrows are birds"
sentence s_w0522 "Sparrows are not an exception to “Birds typically fly”"
sentence s_w0600 "The side panel (⌥⌘B) puts formalization, proofs, relation proofs, and “Try in Lean” first, with foundation, dependents, relations & places, and Lean problems folded below. ⌘⇧P lists commands, including AI commands to formalize or organize" • s_w0601 • s_w0602 • s_w0603
sentence s_w0601 "“Make a figure or demo” reads this row as a title or an instruction (“a demo of the algorithm explained here”, etc.), builds an interactive figure from its parent and the sentences under it, and attaches it under this row (✕ removes it)"
sentence s_w0602 "Paste an image (⌘V) or drop one from Finder onto a row to attach it under that row (✕ removes it, ⌘Z brings it back). It stays out of the text and Lean, in the workspace’s images/ folder"
sentence s_w0603 "The source of truth is the workspace’s .lean files. Edits made in an external editor are reloaded automatically (if they conflict with unsaved edits, a banner above lets you choose)"

sentence s_w0410 ⇐ s_w0411 s_w0412 := fun h_w0411 h_w0412 => h_w0411 4 4 h_w0412 h_w0412
sentence s_w0411 := by
  intro a b ⟨k, hk⟩ ⟨l, hl⟩
  exact ⟨k + l, by rw [hk, hl, Nat.mul_add]⟩
sentence s_w0412 := by decide
sentence s_w0520 ⇐ s_w0510 s_w0521 s_w0522 := fun h_w0510 h_w0521 h_w0522 x h => h_w0510 x (h_w0521 x h) (h_w0522 x h)
