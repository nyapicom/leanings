import Leanings

sentence s_ug0411 ≝ ∀ a b : Nat, 2 ∣ a → 2 ∣ b → 2 ∣ a + b
sentence s_ug0412 ≝ ∀ a : Nat, 2 ∣ a → ∃ k, a = 2 * k
sentence s_ug0413 ≝ ∀ k l : Nat, 2 * k + 2 * l = 2 * (k + l)
sentence s_ug0414 ≝ (2 : Nat) ∣ 2 + 4
sentence s_ug0421 ≝ ∀ a b : Nat, a % 2 = 1 → b % 2 = 1 → 2 ∣ a + b
sentence s_ug0422 ≝ ∀ a : Nat, a % 2 = 1 → ∃ k, a = 2 * k + 1
sentence s_ug0451 ≝ (2 : Nat) ∣ 8
sentence s_ug0452 ≝ (8 : Nat) = 2 * 4
sentence s_ug0453 ≝ (4 : Nat) ∣ 8

sentence s_ug0000 "Leanings の使い方" • s_ug0100 • s_ug0200 • s_ug0300 • s_ug0400 • s_ug0500 • s_ug0600
sentence s_ug0100 "Leanings とは" • s_ug0110 • s_ug0120 • s_ug0130
sentence s_ug0110 "自然言語と形式言語（Lean）を、文ごとに好きな程度で混ぜて書ける" ⊢ ⇐ s_ug0111 s_ug0112
sentence s_ug0111 "大半の文は自然言語のままでよい"
sentence s_ug0112 "誤読されたら困る箇所や、厳密に論証したい箇所だけを形式化できる"
sentence s_ug0120 "ノートという単位はなく、文と文の関係だけがある" • s_ug0121
sentence s_ug0121 "題も、子を持つ1つの文にすぎない。この文書の見出しもすべてそう"
sentence s_ug0130 "正本は Lean ファイル。1つの文が1つのコマンドになる" • s_ug0131
sentence s_ug0131 "右の欄の「Lean のソース」で、正本の中身を見られる"
sentence s_ug0200 "文と関係" • s_ug0201 • s_ug0210 • s_ug0220 • s_ug0225 • s_ug0228 • s_ug0230 • s_ug0240 • s_ug0250 • s_ug0260 • s_ug0270 • s_ug0280
sentence s_ug0201 "1行が1つの文。関係は親の側に書き、行の左の記号が親との関係を表す。配置（どの文が誰の子か）は関係から自動で決まる"
sentence s_ug0210 "∵ 前提：子から親が導かれる。括弧でくくった組は「かつ」、組が2つ以上あれば「または」" • s_ug0211 • s_ug0215
sentence s_ug0211 "例：地面が濡れている" ⇐ s_ug0212 ⇐ s_ug0213
sentence s_ug0212 "雨が降った" • s_ug0214
sentence s_ug0213 "散水車が通った"
sentence s_ug0214 "この文は下の例にも出てくる。2回目以降の出現では子を展開せず、行末の ⋯（⌘↓）でその場で開き、▴（⌘↑）で畳む"
sentence s_ug0215 "例：道が混んでいる" ⇐ s_ug0212 s_ug0216
sentence s_ug0216 "朝の通勤時間帯だ"
sentence s_ug0220 "+ 裏付け：子が親をもっともらしくするが、導きはしない（帰納）" • s_ug0221
sentence s_ug0221 "例：朝はいつも道が混む" + s_ug0222 + s_ug0223
sentence s_ug0222 "月曜の朝は混んでいた"
sentence s_ug0223 "火曜の朝も混んでいた"
sentence s_ug0225 "− 反証：子が親に反する（反例・反対の根拠）。導きはせず、記録だけ。親が定理なら、行末に「定理への反証」と出る（反証が誤りか、親の形式化の誤訳か、文書の矛盾。例は「形式化と証明」の下）" • s_ug0226
sentence s_ug0226 "例：白鳥はすべて白い" - s_ug0227
sentence s_ug0227 "オーストラリアには黒い白鳥がいる"
sentence s_ug0228 "∖ 限定：子が親の例外（適用範囲の外）。親は例外なくではなく、典型的に言える文になる（行末に「典型的に」）" • s_ug0229
sentence s_ug0229 "例：鳥は飛ぶ" ∖ s_ug022a
sentence s_ug022a "ペンギン"
sentence s_ug0230 "∋ 例示：子が親（概念）を満たす" • s_ug0231
sentence s_ug0231 "耐久財" ∋ s_ug0232 ∋ s_ug0233
sentence s_ug0232 "茶碗"
sentence s_ug0233 "自転車"
sentence s_ug0240 "記号のない子（点）は「その他」。見出しの下の項目や補足に使う。この文書の見出しの下はほとんどこれ"
sentence s_ug0250 "⊢ 主張：書き手が引き受ける文。⌘Enter か、右の欄の「主張する」で切り替える" ⊢
sentence s_ug0260 "リンク：本文で「[」を2つ続けて打つと文の候補が出て、選ぶとリンクになる。候補にない語句は「新しい文」でその語句だけの文を作る" • s_ug0261
sentence s_ug0261 "例：[[s_ug0232]]は[[s_ug0231]]の一つ"
sentence s_ug0270 "同じ文を何か所に置いてもよい。写しは作らないので、どこで直しても全部の出現に反映する。右の欄の「この文が出てくる場所」から各出現へ飛べる"
sentence s_ug0280 "⇔ 同値：前提が1つだけの組でたどって互いに導ける文は、最初に出る文の下に ⇔ でまとめる。類の中の前提は描かない。⇔ の行で Enter すると同値な文を足す。Backspace（空の行）・Tab・⌥1〜⌥6 は類から外す。類の中の証明済みの組だけで互いにたどれれば ⇔ が緑（同値の証明）。組が証明済みになるのは、証明が相手を実際に使ったときだけ。定理どうしは相手を使わずに証明でき、どれも自明に同値なので、それだけでは緑にならない。定理か（前提をたどってすべて証明済みか）は行の ⊢・✓ の緑で別に出る" • s_ug0281
sentence s_ug0281 "例：三角形の3つの辺が等しい" ⇐ s_ug0283
sentence s_ug0282 "三角形の3つの角が等しい" ⇐ s_ug0281
sentence s_ug0283 "三角形の3つの角がすべて60度" ⇐ s_ug0282
sentence s_ug0300 "書く・動かす" • s_ug0310 • s_ug0320 • s_ug0330 • s_ug0340 • s_ug0350 • s_ug0360 • s_ug0370 • s_ug0380
sentence s_ug0310 "Enter で、同じ関係の次の文を作る。子を展開している文の末尾なら、最初の子を作る"
sentence s_ug0320 "Tab（⌘]）で前の文の子にし、Shift+Tab（⌘[）で親から外す"
sentence s_ug0330 "関係を変えるには、⌥1〜⌥6 か右の欄の「親との関係」で前提・裏付け・例示・反証・限定・その他を選ぶ。前提は「前提を追加…」「別の組で前提を追加…」でも足せる"
sentence s_ug0340 "⌥↑・⌥↓ で、行を子孫ごと同じ親の兄弟と入れ替える。前提は組の中だけで動く"
sentence s_ug0350 "⌘X で文を切り取り、⌘V でカーソルのある文の次に、同じ関係で置く（文を移す）"
sentence s_ug0360 "⌘C は同じ文への参照を作る。⌘V で置くと、同じ文がもう1か所に出る"
sentence s_ug0370 "空の文で Backspace を押すと、その出現を消す。どこからも使われていなければ文ごと消える"
sentence s_ug0380 "行をまたいで選ぶと、選んだ行の一番上のものそれぞれに、1行と同じ操作（Backspace・Delete・⌘X/⌘C/⌘V・Tab・Shift+Tab）を当てはめる。⌘Z・⇧⌘Z で取り消し・やり直し"
sentence s_ug0400 "形式化と証明" • s_ug0401 • s_ug0410 • s_ug0420 • s_ug0430 • s_ug0450 • s_ug0460 • s_ug0440
sentence s_ug0401 "右の欄の「形式化」に Lean の命題を書くと、その文が形式化される。形式化した文の本文の前に ✓ が付く。形式化していない文は自然言語のまま"
sentence s_ug0410 "形式化した文には右の欄で証明を書ける。証明の中では、文書の文を仮定 h_<ID>（または ‹ID›）として使え、実際に使った文が前提の組として下に出る" • s_ug0411
sentence s_ug0411 "偶数どうしの和は偶数" ⊢ ∋ s_ug0414
sentence s_ug0412 "偶数は 2k と書ける"
sentence s_ug0413 "2k + 2l = 2(k + l)"
sentence s_ug0414 "2 + 4 は偶数（形式化しただけで証明していないので ✓ は灰色）"
sentence s_ug0420 "✓ の色：灰色は形式化だけ。証明済みの組の前提をたどってすべて証明済みなら「定理」で緑。前提に定理でない文があると、組の括弧が点線（条件付き）になる" • s_ug0421
sentence s_ug0421 "奇数どうしの和は偶数（下の前提が未証明なので条件付き）" ⊢
sentence s_ug0422 "奇数は 2k + 1 と書ける（わざと証明していない）"
sentence s_ug0430 "定理は、主張していなくても ⊢ と太字で描く。緑の ⊢ は定理、緑でない ⊢ は書き手が引き受けた主張"
sentence s_ug0450 "書いた前提の組のうち、証明が使わなかった前提は、行が薄くなり行末に「証明に不要」と出る。その組から外しても今の証明は通る。書いた前提は書き手の主張なので自動では消さない（証明とのずれは、前提が余計か、形式化の誤訳の知らせになる）" • s_ug0451
sentence s_ug0451 "例：8 は偶数" ⇐ s_ug0452 s_ug0453 - s_ug0454
sentence s_ug0452 "8 = 2 × 4"
sentence s_ug0453 "8 は 4 の倍数（証明は使っていない）"
sentence s_ug0454 "8 を 2 で割ると 1 余る（誤った反証。親が定理なので行末に印が出る）"
sentence s_ug0460 "右の欄の「この文が乗っているもの」は前提をたどり、定理でない土台（根拠のない前提・確かめていない導き）を出す。「この文を土台にしているもの」は逆にたどり、この文が崩れたら倒れる文を出す。どちらも証明が使わなかった前提はたどらない"
sentence s_ug0440 "形式化が本文の意味と合っているか（誤訳）は、AI のコマンド「誤訳を直す」で確かめられる"
sentence s_ug0500 "AI のコマンド" • s_ug0510 • s_ug0520 • s_ug0530 • s_ug0540 • s_ug0550
sentence s_ug0510 "⌘⇧P（F1）のコマンドパレットから、手元の AI の CLI（Claude Code・Codex・Gemini、または自分で足したコマンド）に頼む"
sentence s_ug0520 "対象は、カーソルの文・カーソルの文とその下（配置の木の子孫）から選ぶ。AI には文書の中身も渡すので、まわりの文脈は読める"
sentence s_ug0530 "組み込みのコマンド" • s_ug0531 • s_ug0532 • s_ug0533 • s_ug0534 • s_ug0535 • s_ug0536 • s_ug0537 • s_ug0538
sentence s_ug0531 "形式化して証明する"
sentence s_ug0532 "誤訳を直す"
sentence s_ug0533 "Lean のエラーを直す"
sentence s_ug0534 "論証を点検する（書き換えず、報告だけ出す）"
sentence s_ug0535 "行の中身を埋める（たたき台）：空・書きかけの文に、位置に合う本文を書く"
sentence s_ug0536 "子孫を作る（たたき台）：子の文を足す"
sentence s_ug0537 "配下を整理する（KJ法）：カーソルの文の下の文を、本文を変えずに、見出しの文を足してまとまりに組み直す"
sentence s_ug0538 "関係を点検する：前提の組・裏付け・例・その他が本文の意味に合っているかを見て、合わない関係の付け替えを案に出す"
sentence s_ug0540 "書き換え案はエディタが Lean で確かめ（通らなければ AI に2回までやり直させ）、差分で見せる。↑↓・Space で選び、⌘Enter で入れる"
sentence s_ug0550 "ワークスペースの .leanings/commands/ に .md を置くと、自分のコマンドを足せる。使う AI と優先順位は設定（⌘,）の AI の節で決める"
sentence s_ug0600 "そのほかの機能" • s_ug0610 • s_ug0615 • s_ug0617 • s_ug0620 • s_ug0630 • s_ug0640 • s_ug0650
sentence s_ug0610 "⌘F で文書の中を探す。文ごとに1回、最初の出現で止まる。Enter・⌘G で次、⇧ を足すと前、Esc で閉じる"
sentence s_ug0615 "⌘. でカーソルの文にズームする。その文の下だけが出て、上にたどってきた道（パンくず）が出る。⌘⇧. で1段戻る。行頭の点（記号）を押してもズームする"
sentence s_ug0617 "⌃- で前にいた場所（ズームと文）へ戻り、⌃⇧- で進む。⌘P・右の欄・ズームで別の場所へ移ると履歴に残る"
sentence s_ug0620 "⌘P でワークスペースの文を探して飛ぶ。ワークスペースはフォルダで、その中の import Leanings を含む .lean ファイルをまとめて1つの文書として見せる。どのファイルに書くかは考えなくてよい（新しい文は親と同じファイルに入る）"
sentence s_ug0630 "入力が止まって 0.4 秒たつと、Lean ファイルを書き換えて Lean に確かめさせる。右上に確かめ終わるまでの時間が出る"
sentence s_ug0640 "右の欄の「問題」に、Lean のエラーと配置の警告（関係の循環、論理的におかしい ∋・+）が出る"
sentence s_ug0650 "設定（⌘,）はキーボードだけで操作できる。↑↓ で節、Tab で中へ"

sentence s_ug0411 := by
  intro a b ha hb
  obtain ⟨k, hk⟩ := h_s_ug0412 a ha
  obtain ⟨l, hl⟩ := h_s_ug0412 b hb
  exact ⟨k + l, by rw [hk, hl, h_s_ug0413]⟩
sentence s_ug0412 := fun _ ⟨k, hk⟩ => ⟨k, hk⟩
sentence s_ug0413 := by
  intro k l
  omega
sentence s_ug0421 := by
  intro a b ha hb
  obtain ⟨k, hk⟩ := h_s_ug0422 a ha
  obtain ⟨l, hl⟩ := h_s_ug0422 b hb
  exact ⟨k + l + 1, by omega⟩
sentence s_ug0451 := ⟨4, h_s_ug0452⟩
sentence s_ug0452 := rfl
sentence s_ug0453 := ⟨2, rfl⟩
