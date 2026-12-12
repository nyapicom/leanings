import Leanings

sentence s_imo0100 ≝ ∀ n : Nat, Nat.gcd (21 * n + 4) (14 * n + 3) = 1
sentence s_imo0110 ≝ (21 * (1 : Nat) + 4 = 25) ∧
  (14 * (1 : Nat) + 3 = 17) ∧
  Nat.gcd 25 17 = 1
sentence s_imo0120 ≝ (21 * (2 : Nat) + 4 = 46) ∧
    (14 * (2 : Nat) + 3 = 31) ∧
    Nat.gcd 46 31 = 1
sentence s_imo0200 ≝ ∀ n : Nat, Nat.gcd (21 * n + 4) (14 * n + 3) ∣ 3 * (14 * n + 3) ∧ Nat.gcd (21 * n + 4) (14 * n + 3) ∣ 2 * (21 * n + 4)
sentence s_imo0210 ≝ ∀ a b : Nat, Nat.gcd a b ∣ a ∧ Nat.gcd a b ∣ b
sentence s_imo0220 ≝ ∀ d a k : Nat, d ∣ a → d ∣ k * a
sentence s_imo0300 ≝ ∀ n : Nat, 3 * (14 * n + 3) = 2 * (21 * n + 4) + 1
sentence s_imo0400 ≝ ∀ d a b c : Nat, d ∣ a → d ∣ b → a = b + c → d ∣ c
sentence s_imo0500 ≝ ∀ d : Nat, d ∣ 1 → d = 1

sentence s_imo0000 "IMO 1959 第1問" • s_imo0100 • s_imo0010
sentence s_imo0010 "既約とは、分子と分母の最大公約数が 1 であること"
sentence s_imo0100 "どんな自然数 n でも、分数 (21n+4)/(14n+3) は既約" ⊢ ∋ s_imo0110 ∋ s_imo0120
sentence s_imo0110 "n = 1 なら 25/17。既約"
sentence s_imo0120 "n = 2 なら 46/31。既約"
sentence s_imo0200 "分子と分母の最大公約数を d とすると、d は 3(14n+3) と 2(21n+4) を割る" ⊢
sentence s_imo0210 "最大公約数は2つの数の両方を割る" ⊢
sentence s_imo0220 "a を割る数は、a の倍数も割る" ⊢
sentence s_imo0300 "3(14n+3) と 2(21n+4) の差は 1。42n+9 と 42n+8 だから" ⊢
sentence s_imo0400 "2数を割る数は、その差も割る" ⊢
sentence s_imo0500 "1 を割る自然数は 1 だけ" ⊢

sentence s_imo0100 := by
  intro n
  have ⟨h3, h2⟩ := h_s_imo0200 n
  exact h_s_imo0500 _ (h_s_imo0400 _ _ _ _ h3 h2 (h_s_imo0300 n))
sentence s_imo0200 := by
  intro n
  have ⟨ha, hb⟩ := h_s_imo0210 (21 * n + 4) (14 * n + 3)
  exact ⟨h_s_imo0220 _ _ 3 hb, h_s_imo0220 _ _ 2 ha⟩
sentence s_imo0210 := fun a b => ⟨Nat.gcd_dvd_left a b, Nat.gcd_dvd_right a b⟩
sentence s_imo0220 := fun _ a k h => Nat.dvd_trans h (Nat.dvd_mul_left a k)
sentence s_imo0300 := by
  intro n
  omega
sentence s_imo0400 := by
  intro d a b c ha hb he
  subst he
  exact (Nat.dvd_add_right hb).mp ha
sentence s_imo0500 := fun _ h => Nat.dvd_one.mp h
