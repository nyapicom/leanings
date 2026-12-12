import Leanings

sentence s_pf0000 ≝ ∀ n : Int, 3 ∣ n + (n + 1) + (n + 2)
sentence s_pf0100 ≝ ∀ n : Int, n + (n + 1) + (n + 2) = 3 * (n + 1)
sentence s_pf0200 ≝ ∀ m : Int, 3 ∣ 3 * m
sentence s_pf0310 ≝ (1 + 2 + 3 : Int) = 6 ∧ (3 : Int) ∣ 6
sentence s_pf0320 ≝ (2 + 3 + 4 : Int) = 9 ∧ (3 : Int) ∣ 9
sentence s_pf0400 ≝ ∀ n : Int, n + 0 = n

sentence s_pf0000 "連続する3つの整数の和は3の倍数" ⊢ ∋ s_pf0310 ∋ s_pf0320
sentence s_pf0100 "最小のものを n とおくと、和は n + (n+1) + (n+2) = 3(n+1)" ⊢
sentence s_pf0200 "3 に整数を掛けたものは3の倍数" ⊢
sentence s_pf0310 "1+2+3=6 は3の倍数"
sentence s_pf0320 "2+3+4=9 は3の倍数"
sentence s_pf0400 "0 を足しても変わらない（この証明には使わない）"

sentence s_pf0000 := by
  intro n
  rw [h_s_pf0100 n]
  exact h_s_pf0200 (n + 1)
sentence s_pf0100 := by
  intro n
  omega
sentence s_pf0200 := fun m => ⟨m, rfl⟩
