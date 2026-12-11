import Leanings

sentence s_root01 "耐久財は最上のもの以外捨てるべき"
sentence s_law001 in s_root01 "耐久財は、最上のものを使い続けるのが合理的なので、最上のもの以外捨てるべき" ⊢
sentence s_dish01 in s_root01 "食器は[[s_dg0001|耐久財]]" ⊢
sentence s_keep01 in s_root01 "食器は1位以外捨てるべき" ⊢ ⇐ s_law001 s_dish01
sentence s_dg0001 "耐久財"

/-- Lean を直接書く例：文の定数を使った定理も矢印になる -/
theorem keep_of (h : s_law001 → s_dish01 → s_keep01) (a : s_law001) (b : s_dish01) : s_keep01 := h a b
