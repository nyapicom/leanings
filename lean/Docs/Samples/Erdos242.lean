import Leanings

sentence s_es0050 ≝ fun n : Nat => ∃ x y z : Nat, 1 ≤ x ∧ x < y ∧ y < z ∧ 4 * x * y * z = n * (y * z + x * z + x * y)
sentence s_es0100 ≝ ∀ n : Nat, 2 < n → s_es0050 n
sentence s_es0110 ≝ s_es0050 5
sentence s_es0120 ≝ s_es0050 17
sentence s_es0200 ≝ ∀ n : Nat, 2 < n → n % 2 = 0 → s_es0050 n
sentence s_es0300 ≝ ∀ n : Nat, n % 4 = 3 → s_es0050 n
sentence s_es0400 ≝ ∀ n : Nat, 2 < n → n % 4 = 1 → s_es0050 n

sentence s_es0000 "Erdős 問題 #242（Erdős–Straus 予想）" • s_es0100 • s_es0010 • s_es0020
sentence s_es0010 "出典は erdosproblems.com/242。形式化は google-deepmind/formal-conjectures の ErdosProblems/242.lean"
sentence s_es0020 "formal-conjectures は有理数で 4/n = 1/x + 1/y + 1/z と書いている。ここでは分母を払い、自然数の等式 4xyz = n(yz + xz + xy) で書く"
sentence s_es0050 "4/n は異なる3つの単位分数の和 1/x + 1/y + 1/z（x < y < z）で書ける"
sentence s_es0100 "2 より大きいどんな n でも、4/n は異なる3つの単位分数の和で書ける" ∋ s_es0110 ∋ s_es0120
sentence s_es0110 "4/5 = 1/2 + 1/4 + 1/20" ⊢
sentence s_es0120 "4/17 = 1/5 + 1/30 + 1/510" ⊢
sentence s_es0200 "n が偶数なら書ける。n = 2m とすると 4/n = 2/m = 1/m + 1/(m+1) + 1/(m(m+1))" ⊢
sentence s_es0300 "n を 4 で割った余りが 3 なら書ける。n = 4k+3、N = n(k+1) とすると 4/n = 1/(k+1) + 1/N、さらに 1/N = 1/(N+1) + 1/(N(N+1))" ⊢
sentence s_es0400 "n を 4 で割った余りが 1 でも書ける（未解決。残るのはこの場合だけ）" + s_es0410 + s_es0420
sentence s_es0410 "Mordell：n を 840 で割った余りが 1, 121, 169, 289, 361, 529 のどれでもなければ書ける" ⊢
sentence s_es0420 "n ≤ 10¹⁷ までは計算機で確かめられている（Salez 2014）" ⊢

sentence s_es0100 := by
  intro n hn
  have : n % 2 = 0 ∨ n % 4 = 3 ∨ n % 4 = 1 := by omega
  rcases this with h | h | h
  · exact h_s_es0200 n hn h
  · exact h_s_es0300 n h
  · exact h_s_es0400 n hn h
sentence s_es0110 := ⟨2, 4, 20, by decide⟩
sentence s_es0120 := ⟨5, 30, 510, by decide⟩
sentence s_es0200 := by
  intro n hn he
  obtain ⟨m, rfl⟩ : ∃ m, n = 2 * m := ⟨n / 2, by omega⟩
  refine ⟨m, m + 1, m * (m + 1), by omega, by omega, ?_, by grind⟩
  have : 2 * (m + 1) ≤ m * (m + 1) := Nat.mul_le_mul_right _ (by omega)
  omega
sentence s_es0300 := by
  intro n h
  obtain ⟨k, rfl⟩ : ∃ k, n = 4 * k + 3 := ⟨n / 4, by omega⟩
  have hN : 3 * (k + 1) ≤ (4 * k + 3) * (k + 1) := Nat.mul_le_mul_right _ (by omega)
  have hNN : 2 * ((4 * k + 3) * (k + 1) + 1) ≤ (4 * k + 3) * (k + 1) * ((4 * k + 3) * (k + 1) + 1) :=
    Nat.mul_le_mul_right _ (by omega)
  refine ⟨k + 1, (4 * k + 3) * (k + 1) + 1, (4 * k + 3) * (k + 1) * ((4 * k + 3) * (k + 1) + 1),
    by omega, by omega, by omega, by grind⟩
