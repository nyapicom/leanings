import Leanings

sentence s_fd164f ≝ ∀ n : Int, 6 ∣ n * (n + 1) * (n + 2)
sentence s_8f5e43 ≝ ∀ n : Int,
  (2 ∣ n) ∨ (2 ∣ n + 1) ∨ (2 ∣ n + 2)
sentence s_eb2485 ≝ ∀ n : Int,
  ((3 ∣ n) ∧ ¬ (3 ∣ n + 1) ∧ ¬ (3 ∣ n + 2)) ∨
  (¬ (3 ∣ n) ∧ (3 ∣ n + 1) ∧ ¬ (3 ∣ n + 2)) ∨
  (¬ (3 ∣ n) ∧ ¬ (3 ∣ n + 1) ∧ (3 ∣ n + 2))
sentence s_44f88c ≝ ∀ n : Int, (2 ∣ n) → (3 ∣ n) → (6 ∣ n)
sentence s_578412 ≝ ∀ n : Int,
  ((2 ∣ n) ∧ ¬ (2 ∣ n + 1)) ∨ (¬ (2 ∣ n) ∧ (2 ∣ n + 1))
sentence s_4bb91c ≝ ∀ n : Int,
  (n % 3 = 0 ∧ (n + 1) % 3 = 1 ∧ (n + 2) % 3 = 2) ∨
  (n % 3 = 1 ∧ (n + 1) % 3 = 2 ∧ (n + 2) % 3 = 0) ∨
  (n % 3 = 2 ∧ (n + 1) % 3 = 0 ∧ (n + 2) % 3 = 1)

sentence s_bb5149 "適当な数学の問題" • s_fd164f
sentence s_fd164f "連続する3つの整数の積が6の倍数であることを示せ。" ⇐ s_8f5e43 s_eb2485 s_44f88c
sentence s_dd1ebf "問題を考える分野の候補は、代数学、幾何学、整数論、解析学、組合せ論、確率論など。"
sentence s_8f5e43 "連続する3つの整数には偶数が少なくとも1つある。" ⇐ s_578412
sentence s_eb2485 "連続する3つの整数には3の倍数が1つある。" ⇐ s_4bb91c
sentence s_44f88c "2と3の両方で割り切れる整数は6で割り切れる。"
sentence s_578412 "連続する2つの整数の一方は偶数である。"
sentence s_4bb91c "連続する3つの整数を3で割った余りは、0、1、2が一度ずつ現れる。"

sentence s_fd164f := by
  intro n
  have dvd_product (d : Int)
      (h : (d ∣ n) ∨ (d ∣ n + 1) ∨ (d ∣ n + 2)) :
      d ∣ n * (n + 1) * (n + 2) := by
    rcases h with h | h | h
    · exact Int.dvd_mul_of_dvd_left (Int.dvd_mul_of_dvd_left h)
    · exact Int.dvd_mul_of_dvd_left (Int.dvd_mul_of_dvd_right h)
    · exact Int.dvd_mul_of_dvd_right h
  apply h_s_44f88c (n * (n + 1) * (n + 2))
  · exact dvd_product 2 (h_s_8f5e43 n)
  · apply dvd_product 3
    rcases h_s_eb2485 n with ⟨h, _, _⟩ | ⟨_, h, _⟩ | ⟨_, _, h⟩
    · exact Or.inl h
    · exact Or.inr (Or.inl h)
    · exact Or.inr (Or.inr h)
sentence s_8f5e43 := by
  intro n
  rcases h_s_578412 n with ⟨h, _⟩ | ⟨_, h⟩
  · exact Or.inl h
  · exact Or.inr (Or.inl h)
sentence s_eb2485 := by
  intro n
  rcases h_s_4bb91c n with ⟨ha, hb, hc⟩ | ⟨ha, hb, hc⟩ | ⟨ha, hb, hc⟩
  all_goals simp [Int.dvd_iff_emod_eq_zero, ha, hb, hc]
