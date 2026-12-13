import Leanings

sentence s_ad685a ≝ Classical.choice (show Nonempty Int from ⟨0⟩) = 0
sentence s_75cab4 ≝ Classical.choice (show Nonempty Int from ⟨0⟩) + 1 = 1

sentence s_c48c0e "定理1" ⇐ s_39f203 • s_98ca16
sentence s_98ca16 "1の説明"
sentence s_39f203 "定理2" ⇐ s_8ab748 • s_42e350
sentence s_42e350 "2の説明"
sentence s_8ab748 "定理3" ⇐ s_c48c0e • s_bf9715
sentence s_bf9715 "3の説明"
sentence s_83e29e "定理1を引き合いに出す議論1" • s_c48c0e
sentence s_17b55a "定理1を引き合いに出す議論2" • s_c48c0e
sentence s_1a3b38 "6" ∖ s_ad0bcc ∋ s_8691ad
sentence s_ad0bcc "6の例外"
sentence s_8691ad "6の例"
sentence s_212450 "8"
sentence s_ce8c6a "同値性の表示デモ" • s_a4c27f • s_2e5065
sentence s_2e5065 "それ自体が正しいかは不明だが同値性は証明できる同値類の例" ∋ s_ad685a
sentence s_a4c27f "⇔ は緑になるが、定理を示す ⊢ と ✓ は緑にならない"
sentence s_ad685a "n = 0" ⇐ s_75cab4
sentence s_75cab4 "n + 1 = 1" ⇐ s_ad685a

sentence s_ad685a := by
  revert h_s_75cab4
  omega
sentence s_75cab4 := by
  revert h_s_ad685a
  omega
