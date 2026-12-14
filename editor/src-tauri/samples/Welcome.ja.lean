import Leanings

sentence s_w0310 ≝ (2 : Nat) ∣ 4 + 4
sentence s_w0311 ≝ ∀ a b : Nat, 2 ∣ a → 2 ∣ b → 2 ∣ a + b
sentence s_w0312 ≝ (2 : Nat) ∣ 4

sentence s_w0000 "Leanings へようこそ" • s_w0100 • s_w0200 • s_w0300 • s_w0400
sentence s_w0100 "1行が1つの文。Enter で次の文を書き、Tab で前の文の子にする" • s_w0101 • s_w0102
sentence s_w0101 "どのファイルに書くかは考えなくてよい。⌘P で文を探し、⌘. で文にズームする"
sentence s_w0102 "「[」を2つ続けて打つと、ほかの文へのリンクを書ける（例：[[s_w0100]]）"
sentence s_w0200 "行の左の記号が親との関係。⌥1〜⌥6 で変える" • s_w0201 • s_w0210 • s_w0220
sentence s_w0201 "∵ 前提・+ 裏付け・∋ 例示・− 反証・∖ 限定・点はその他。⌘Enter で主張（⊢）にする"
sentence s_w0210 "例：地面が濡れている" ⊢ ⇐ s_w0211 + s_w0212
sentence s_w0211 "雨が降った"
sentence s_w0212 "水たまりがある"
sentence s_w0220 "果物" ∋ s_w0221 ∋ s_w0222
sentence s_w0221 "りんご"
sentence s_w0222 "みかん"
sentence s_w0300 "誤読されたら困る文だけを、右の欄（⌥⌘B で出す）の「形式化」で Lean にできる。証明を書くと、使った文が前提として下に出る" • s_w0310
sentence s_w0310 "例：4 + 4 は偶数（✓ が緑なら定理）" ⊢ ⇐ s_w0311 s_w0312
sentence s_w0311 "偶数どうしの和は偶数"
sentence s_w0312 "4 は偶数"
sentence s_w0400 "⌘⇧P でコマンドの一覧を出す。AI に形式化や整理を頼むコマンドもある。この説明は消してよい"

sentence s_w0310 := h_s_w0311 4 4 h_s_w0312 h_s_w0312
sentence s_w0311 := by
  intro a b ⟨k, hk⟩ ⟨l, hl⟩
  exact ⟨k + l, by rw [hk, hl, Nat.mul_add]⟩
sentence s_w0312 := by decide
