import Leanings

sentence s_root01 "耐久財は最上のもの以外捨てるべき" ⊢ ⇐ s_law001 s_dish01
sentence s_law001 "耐久財は、最上のものを使い続けるのが合理的なので、最上のもの以外捨てるべき" ⊢
sentence s_dish01 "食器は[[s_dg0001]]" ⊢
sentence s_cf0a69 "自然言語と形式言語を柔軟に橋渡ししたい" ⊢ ⇐ s_f3baf0 s_4bab60
sentence s_f3baf0 "自然言語だけで厳密な議論が難しいことがあり、形式的に書いて意図をより明確にしたいことがある" ⊢
sentence s_4bab60 "自然言語だと冗長になったり書きにくいような議論がある" ⊢ ⇐ s_6f858b
sentence s_6f858b "日本語では「だから」を繋げられない"
sentence s_b2ab36 "関係の検討" • s_49c9fa
sentence s_49c9fa "例示と前提は時系列的には逆向きに思えるが、同じ子要素で良いのだろうか？" + s_1af391
sentence s_1af391 "ある概念の例示は、概念ができた後に定義されるが、ある概念の前提は、概念の前に定義される"
sentence s_2b2955 "機能を試す場所" • s_60ad30 • s_6cb7f4
sentence s_60ad30 "連続する3つの整数の和は3の倍数" ⊢ ⇐ s_a5f0b8 ∋ s_78a883 ∋ s_a280f9 ∋ s_036614
sentence s_a5f0b8 "連続する3整数の最小のものをnとおくと、和はn+(n+1)+(n+2)=3n+3=3(n+1)より、3の倍数"
sentence s_78a883 "1+2+3=6は3の倍数"
sentence s_a280f9 "2+3+4=9は3の倍数"
sentence s_036614 "3+4+5=12は3の倍数"
sentence s_6cb7f4 "入れ子" • s_9c2b68
sentence s_dg0001 "耐久財"

/-- Lean を直接書く例：文の定数を使った定理も矢印になる -/
theorem keep_of (h : s_law001 → s_dish01 → s_root01) (a : s_law001) (b : s_dish01) : s_root01 := h a b

sentence s_9c2b68 "子要素" • s_dd60fb • s_7c7021 • s_eb3bfd • s_b33e34 • s_1ee794 • s_49fbc3 • s_e5ba9b
sentence s_5a4961 "音声入力をしている"
sentence s_dd60fb "1"
sentence s_7c7021 "2" • s_60ad30
sentence s_eb3bfd "3" • s_8d749b • s_393b1c
sentence s_5b4c2c "テスト[[s_b2ab36]][[s_cf0a69]][[s_4bab60]]"
sentence s_8d749b "ループを試す A" • s_393b1c
sentence s_393b1c "ループを試す B" • s_8d749b
sentence s_b33e34 "4"
sentence s_1ee794 "5"
sentence s_49fbc3 "6"
sentence s_e5ba9b "7"
