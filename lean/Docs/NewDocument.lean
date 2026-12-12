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
sentence s_5abde5 ≝ ∀ B : Nat,
  ∃ p : Nat, (1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p) ∧ B ≤ p
sentence s_be033c ≝ (∃ B : Nat, ∀ p : Nat, (1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p) → p < B) →
  ∃ ps : List Nat, ∀ p : Nat, p ∈ ps ↔
    (1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p)
sentence s_a285d1 ≝ ∀ ps : List Nat,
  (∀ p ∈ ps, 1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p) →
  ∀ p ∈ ps, ¬ p ∣ ps.prod + 1
sentence s_f93bff ≝ ∀ ps : List Nat,
  (∀ p ∈ ps, 1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p) →
  ∃ p : Nat, (1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p) ∧
    p ∣ ps.prod + 1 ∧ p ∉ ps
sentence s_483085 ≝ ∀ ps : List Nat,
  (∀ p ∈ ps, 1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p) →
  1 < ps.prod + 1
sentence s_c5dc4f ≝ ∀ n : Nat, 1 < n → ∀ p : Nat,
  1 < p → p ∣ n →
  (∀ d : Nat, 1 < d → d ∣ n → p ≤ d) →
  (1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p)

sentence s_bb5149 "適当な数学の問題" • s_fd164f
sentence s_fd164f "連続する3つの整数の積が6の倍数であることを示せ。" ⊢ ⇐ s_8f5e43 s_eb2485 s_44f88c
sentence s_dd1ebf "ステップ数の多い問題とその証明の例" • s_5abde5
sentence s_8f5e43 "連続する3つの整数には偶数が少なくとも1つある。" ⇐ s_578412
sentence s_eb2485 "連続する3つの整数には3の倍数が1つある。" ⇐ s_4bb91c
sentence s_44f88c "2と3の両方で割り切れる整数は6で割り切れる。"
sentence s_578412 "連続する2つの整数の一方は偶数である。"
sentence s_4bb91c "連続する3つの整数を3で割った余りは、0、1、2が一度ずつ現れる。"
sentence s_5abde5 "素数が無限に存在することを示せ。" ⇐ s_be033c s_a285d1 s_f93bff
sentence s_be033c "素数が有限個なら、すべての素数を並べた有限の一覧が作れる。"
sentence s_a285d1 "有限の一覧に並べた素数の積に1を足した整数は、一覧のどの素数でも割り切れない。"
sentence s_f93bff "その整数は一覧にない素数で割り切れる。" ⇐ s_483085 s_c5dc4f s_a285d1
sentence s_483085 "素数の有限の一覧が空でも、空の積を1とすれば、積に1を足した整数は1より大きい。"
sentence s_c5dc4f "1より大きい整数の、1より大きい最小の約数は素数である。"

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
sentence s_44f88c := by
  intro n h₂ h₃
  obtain ⟨a, ha⟩ := h₂
  obtain ⟨b, hb⟩ := h₃
  exact ⟨a - b, by omega⟩
sentence s_578412 := by
  intro n
  simp only [Int.dvd_iff_emod_eq_zero]
  omega
sentence s_4bb91c := by
  intro n
  omega
sentence s_5abde5 := by
  classical
  intro B
  apply Classical.byContradiction
  intro h
  have hbound : ∀ p : Nat,
      (1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p) → p < B := by
    intro p hp
    exact Nat.lt_of_not_ge (fun hle => h ⟨p, hp, hle⟩)
  obtain ⟨ps, hps⟩ := h_s_be033c ⟨B, hbound⟩
  have hall := fun p hp => (hps p).mp hp
  obtain ⟨p, hp, hdiv, _⟩ := h_s_f93bff ps hall
  exact h_s_a285d1 ps hall p ((hps p).mpr hp) hdiv
sentence s_be033c := by
  classical
  intro ⟨B, hB⟩
  refine ⟨(List.range B).filter (fun p => decide
    (1 < p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p)), ?_⟩
  intro p
  simp only [List.mem_filter, List.mem_range, decide_eq_true_eq]
  exact ⟨And.right, fun hp => ⟨hB p hp, hp⟩⟩
sentence s_a285d1 := by
  have dvdProd (ps : List Nat) (p : Nat) (hp : p ∈ ps) : p ∣ ps.prod := by
    induction ps with
    | nil => simp at hp
    | cons a ps ih =>
      rw [List.mem_cons] at hp
      rw [List.prod_cons]
      rcases hp with rfl | hp
      · exact Nat.dvd_mul_right p ps.prod
      · exact Nat.dvd_trans (ih hp) (Nat.dvd_mul_left ps.prod a)
  intro ps hps p hp hdiv
  have hone := (Nat.dvd_add_iff_right (dvdProd ps p hp)).mpr hdiv
  have heq := Nat.eq_one_of_dvd_one hone
  have hgt := (hps p hp).1
  omega
sentence s_f93bff := by
  classical
  intro ps hps
  let n := ps.prod + 1
  have hn : 1 < n := h_s_483085 ps hps
  have least (k : Nat) : 1 < k → k ∣ n →
      ∃ p : Nat, 1 < p ∧ p ∣ n ∧
        (∀ d : Nat, 1 < d → d ∣ n → p ≤ d) := by
    induction k using Nat.strongRecOn with
    | ind k ih =>
      intro hk hkn
      by_cases h : ∃ d : Nat, d < k ∧ 1 < d ∧ d ∣ n
      · obtain ⟨d, hdk, hd, hdn⟩ := h
        exact ih d hdk hd hdn
      · refine ⟨k, hk, hkn, ?_⟩
        intro d hd hdn
        exact Nat.le_of_not_gt (fun hdk => h ⟨d, hdk, hd, hdn⟩)
  obtain ⟨p, hp, hpn, hmin⟩ := least n hn (Nat.dvd_refl n)
  exact ⟨p, h_s_c5dc4f n hn p hp hpn hmin, hpn,
    fun hmem => h_s_a285d1 ps hps p hmem hpn⟩
sentence s_483085 := by
  intro ps hps
  suffices 0 < ps.prod by omega
  induction ps with
  | nil => decide
  | cons p ps ih =>
    rw [List.prod_cons]
    apply Nat.mul_pos
    · have hp := (hps p (by simp)).1
      omega
    · exact ih (fun q hq => hps q (List.mem_cons.mpr (Or.inr hq)))
sentence s_c5dc4f := by
  intro n _ p hp hpn hmin
  refine ⟨hp, ?_⟩
  intro d hdp
  by_cases hd : d = 1
  · exact Or.inl hd
  · have hle := Nat.le_of_dvd (by omega : 0 < p) hdp
    have hdpos : 0 < d := Nat.pos_of_ne_zero (by
      intro hzero
      subst d
      simp at hdp
      omega)
    exact Or.inr (Nat.le_antisymm hle (hmin d (by omega) (Nat.dvd_trans hdp hpn)))
