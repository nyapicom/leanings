import Leanings

sentence s_9df49d ≝ let prime := fun p : Nat => 2 ≤ p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p
  let largest := fun n p : Nat =>
    0 < n ∧ prime p ∧ p ∣ n ∧ ∀ r : Nat, prime r → r ∣ n → r ≤ p
  ∀ p q : Nat, prime p → prime q →
    ∃ n : Nat, largest n p ∧ largest (n + 1) q
sentence s_05d185 ≝ let prime := fun p : Nat => 2 ≤ p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p
  let largest := fun n p : Nat =>
    0 < n ∧ prime p ∧ p ∣ n ∧ ∀ r : Nat, prime r → r ∣ n → r ≤ p
  ¬ ∃ n : Nat, largest n 2 ∧ largest (n + 1) 7
sentence s_1842f7 ≝ let prime := fun p : Nat => 2 ≤ p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p
  ∀ n : Nat,
    (0 < n ∧ prime 2 ∧ 2 ∣ n ∧ ∀ r : Nat, prime r → r ∣ n → r ≤ 2) →
    ∃ k : Nat, n = 2 ^ k
sentence s_09ee0e ≝ let prime := fun p : Nat => 2 ≤ p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p
  ∀ n : Nat,
    (0 < n + 1 ∧ prime 7 ∧ 7 ∣ n + 1 ∧ ∀ r : Nat, prime r → r ∣ n + 1 → r ≤ 7) →
    n % 7 = 6
sentence s_ae13f8 ≝ ∀ k : Nat, 2 ^ k % 7 = 1 ∨ 2 ^ k % 7 = 2 ∨ 2 ^ k % 7 = 4
sentence s_9acfe6 ≝ 2 ^ (0 : Nat) % 7 = 1 ∧ ∀ k : Nat,
  (2 ^ k % 7 = 1 → 2 ^ (k + 1) % 7 = 2) ∧
  (2 ^ k % 7 = 2 → 2 ^ (k + 1) % 7 = 4) ∧
  (2 ^ k % 7 = 4 → 2 ^ (k + 1) % 7 = 1)

sentence s_15ad42 "普段Obsidianでやってるような日記をLeanの自作エディタ（Leanings）で取るテスト"
sentence s_a54d97 "Leanings概要" • s_d299bc • s_963c5b
sentence s_9e0bf4 "Leanings考え書き出し" • s_838839 • s_d53328 • s_5538e7 • s_7b84cd
sentence s_3245e8 "真偽を自動で高速・低コストで判定できる分野は、AIによって加速する" ⇐ s_c0a522 s_2299df s_1ebe5f + s_8ed4cd + s_42551c + s_383acf • s_fef08b • s_bb8072
sentence s_0d2e98 "AIにエディタ上で依頼するテスト" • s_d0dfd3 • s_e04f74
sentence s_e04f74 "Mathlib無しで証明できるErdos問題とその証明例" • s_9df49d
sentence s_fef08b "あるいは、まだなくてもそういう仕組を作りやすいなら加速しやすい"
sentence s_bb8072 "同値かまでは分からない"
sentence s_8ed4cd "数学：Leanなど、証明の真偽を自動判定する仕組みがあり、成功した"
sentence s_42551c "プログラミング：型検査や自動テストの仕組みがあり、成功した"
sentence s_383acf "ゲーム：合法手や勝敗を自動判定でき、成功した"
sentence s_963c5b "→の同値類をまとめてDAGにしたときの極大を根として文章を表示する方式"
sentence s_d299bc "Leaningsでは論理と表示を分けている"
sentence s_0028dd "今は文章の表示方法は固定（[[s_963c5b]]）だが、[[s_d299bc]]ので、読者ごとに表示方法をカスタムするなり複数プリセットの中から気に入ったものを選ぶなりして、読み手ごとに読みやすい様式に読み替えられるようにするのはどうだろうか？"
sentence s_d0dfd3 "AIにエディタ上でアイデアを出してもらうテスト" • s_5f885c • s_23ee01 • s_8edb67
sentence s_838839 "とにかく書くことに集中できる仕組みがほしい" • s_6de5fd
sentence s_62493f "裏側で複数のLeanファイルで構成されていても、表示の上では巨大な１つのファイルかのようにスムーズに引用・参照・検索をしたい"
sentence s_6de5fd "ファイルを意識したくない。どのファイルに書くかを考えずに書き始めたい" • s_62493f
sentence s_dc5298 "[[s_d299bc]]ので、インデントとスペースが混在してガタつくみたいなことが無いのが良い"
sentence s_0a58d0 "言いたいことが自然言語だとスッと言いにくい時に、形式的に書くことで意図を明示できる場合がある" + s_acb68b
sentence s_acb68b "\"∀ x, ∃ y, loves x y”という状況は「すべての人が誰かを愛している」と表せるが、これは\"∃ y, ∀ x, loves x y”とも解釈されうる。こう解釈されないように言い換えを工夫しないといけないし、場合によってはかなりの遠回りを強いられる" ⇐ s_bed2e2 s_acbc63 • s_7cd01f
sentence s_92d531 "逆に、形式化を意識することで、本当に言いたかったのはこっちだったと気付くこともある"
sentence s_bed2e2 "愛する相手が人ごとに見つかることと、全員に愛される人がいることでは、成り立つ状況が違う" ⇐ s_5dad5a
sentence s_acbc63 "二通りに読める文を単独で出すなら、どちらの意味かが伝わるように言い換える必要がある" • s_87fa0f
sentence s_5dad5a "例えば、AはBを、BはAを愛していて、それ以外に愛する相手がいないなら、二人とも誰かを愛しているが、二人に愛されている人はいない"
sentence s_87fa0f "「どの人についても、その人が愛している相手が少なくとも一人いる」と書けば、誰について相手を探すのかが文面に出る" • s_43454b
sentence s_43454b "「人によって愛する相手が違う」とまで書くと、同じ人を複数人が愛しているケースが含まれなくなる"
sentence s_7cd01f "前後の文で一人ずつ愛する相手を考えていることが分かれば、元の言い方でも意図は伝わりそう" • s_70ddf4
sentence s_70ddf4 "文だけで読んでもらいたいときは、量化記号の順で、誰を先に決めるかを示せる"
sentence s_7b84cd "小さなメリット" • s_dc5298
sentence s_d53328 "形式的に書くと、言いたいことをはっきりさせられる" • s_0a58d0 • s_92d531
sentence s_5538e7 "論理と表示を分けると、読み手に合わせて見せ方を変えられる" • s_0028dd
sentence s_c0a522 "AIは、判定にかけられる候補を人手より速く出せる"
sentence s_2299df "真偽を速く安く判定できれば、通らなかった候補を捨ててすぐ次を試せる" • s_23814d
sentence s_1ebe5f "試行を増やすことで、役に立つ成果にたどり着くまでの時間が短くなる" • s_295a44
sentence s_23814d "判定を通った候補が、そもそも解きたかった問題に答えているとは限らない" • s_c66618
sentence s_295a44 "加速したかは、同じ課題で同じ水準の成果を得るまでの時間をAIの有無で比べたい（要確認：比較できる事例）"
sentence s_c66618 "例えば証明が通っても、形式化した命題が元の問いと合っているかは別に確かめる必要がある"
sentence s_9df49d "Erdős 問題 #649：任意の素数 p, q に対して、n と n+1 の最大素因数がそれぞれ p と q になる自然数 n はあるか？" • s_05d185 • s_1242a3
sentence s_05d185 "最大素因数の組が (2, 7) になる連続した自然数 n, n+1 はない" ⊢ ⇐ s_1842f7 s_09ee0e s_ae13f8
sentence s_1842f7 "n の最大素因数が 2 なら、n は 2 のべきになる"
sentence s_09ee0e "n+1 の最大素因数が 7 なら、n を 7 で割った余りは 6 になる"
sentence s_ae13f8 "2 のべきを 7 で割った余りは 1, 2, 4 のどれかになる" ⇐ s_9acfe6
sentence s_9acfe6 "1 から始めて倍にするたびに、7 で割った余りは 1 → 2 → 4 → 1 と巡る"
sentence s_1242a3 "Lean では、最大素因数が 2 の場合は 2 で割りながら帰納し、余りの周期は指数について帰納する（要確認：Mathlib 無しで使える補題）"
sentence s_5f885c "書きかけの考えを1つ選んで、その下に続きの案を出してもらう" • s_660a3f
sentence s_660a3f "例えば、読み手ごとに見せ方を変える話（[[s_0028dd]]）の下に、どんな読み手にどんな見せ方が合いそうかを挙げてもらう"
sentence s_23ee01 "案を読んで、自分だけでは思いつかなかった書き進め方が見つかるかを見る" • s_f76185
sentence s_f76185 "自分の考えに合いそうな案を1つ拾って、自分の言葉で続きを書いてみる"
sentence s_8edb67 "案をきっかけに書き進められたか、案を読むところで手が止まったかをメモする（[[s_b257aa]]）"

sentence s_05d185 := by
  dsimp only
  rintro ⟨n, hTwo, hSeven⟩
  obtain ⟨k, hk⟩ := h_s_1842f7 n hTwo
  have hSix := h_s_09ee0e n hSeven
  have hResidues := h_s_ae13f8 k
  rw [hk] at hSix
  omega
sentence s_1842f7 := by
  classical
  dsimp only
  let prime := fun p : Nat => 2 ≤ p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p
  have primeFactor (m : Nat) : 2 ≤ m → ∃ p : Nat, prime p ∧ p ∣ m := by
    induction m using Nat.strongRecOn with
    | ind m ih =>
      intro hm
      by_cases hp : ∀ d : Nat, d ∣ m → d = 1 ∨ d = m
      · exact ⟨m, ⟨hm, hp⟩, Nat.dvd_refl m⟩
      · obtain ⟨d, hd⟩ := Classical.not_forall.mp hp
        have hdm : d ∣ m :=
          Classical.byContradiction (fun h => hd (fun hdvd => False.elim (h hdvd)))
        have hd₁ : d ≠ 1 := fun h => hd (fun _ => Or.inl h)
        have hdₘ : d ≠ m := fun h => hd (fun _ => Or.inr h)
        have hmPos : 0 < m := by omega
        have hdPos := Nat.pos_of_dvd_of_pos hdm hmPos
        have hdLe := Nat.le_of_dvd hmPos hdm
        obtain ⟨p, hp, hpd⟩ := ih d (by omega) (by omega)
        exact ⟨p, hp, Nat.dvd_trans hpd hdm⟩
  have power (m : Nat) :
      0 < m → (∀ p : Nat, prime p → p ∣ m → p ≤ 2) → ∃ k : Nat, m = 2 ^ k := by
    induction m using Nat.strongRecOn with
    | ind m ih =>
      intro hm hmax
      by_cases hOne : m = 1
      · exact ⟨0, hOne⟩
      · obtain ⟨p, hp, hpm⟩ := primeFactor m (by omega)
        have hpLe := hmax p hp hpm
        have hpTwo : p = 2 := Nat.le_antisymm hpLe hp.1
        have hTwo : 2 ∣ m := hpTwo ▸ hpm
        have hMul := Nat.mul_div_cancel' hTwo
        have hQuotient : m / 2 ∣ m :=
          ⟨2, by simpa [Nat.mul_comm] using hMul.symm⟩
        obtain ⟨k, hk⟩ := ih (m / 2) (Nat.div_lt_self hm (by decide))
          (by omega) (fun r hr hrd => hmax r hr (Nat.dvd_trans hrd hQuotient))
        exact ⟨k + 1, by rw [Nat.pow_succ', ← hk, hMul]⟩
  intro n hn
  exact power n hn.1 hn.2.2.2
sentence s_09ee0e := by
  dsimp only
  intro n hn
  have _h : (n + 1) % 7 = 0 := Nat.mod_eq_zero_of_dvd hn.2.2.1
  omega
sentence s_ae13f8 := by
  have cycle := h_s_9acfe6
  intro k
  induction k with
  | zero => exact Or.inl cycle.1
  | succ k ih =>
    obtain ⟨step₁, step₂, step₄⟩ := cycle.2 k
    rcases ih with h | h | h
    · exact Or.inr (Or.inl (step₁ h))
    · exact Or.inr (Or.inr (step₂ h))
    · exact Or.inl (step₄ h)
sentence s_9acfe6 := by
  refine ⟨by decide, ?_⟩
  intro k
  rw [Nat.pow_succ, Nat.mul_mod (2 ^ k) 2 7]
  exact ⟨fun h => by rw [h], fun h => by rw [h], fun h => by rw [h]⟩
