import Leanings

sentence ⟨source⟩ "出典" "※" aside

sentence s_w0410 ≝ (2 : Nat) ∣ 4 + 4
sentence s_w0411 ≝ ∀ a b : Nat, 2 ∣ a → 2 ∣ b → 2 ∣ a + b
sentence s_w0412 ≝ (2 : Nat) ∣ 4
sentence s_w0501 ∷ Type
sentence s_w0502 ∷ s_w0501 → Prop
sentence s_w0503 ∷ s_w0501 → Prop
sentence s_w0504 ∷ s_w0501 → Prop
sentence s_w0510 ≝ ∀ x, s_w0502 x → ¬ 例外 s_w0510 x → s_w0503 x
sentence s_w0520 ≝ ∀ x, s_w0504 x → s_w0503 x
sentence s_w0521 ≝ ∀ x, s_w0504 x → s_w0502 x
sentence s_w0522 ≝ ∀ x, s_w0504 x → ¬ 例外 s_w0510 x

sentence s_w0000 "Leanings へようこそ。この説明は消してよい（設定のワークスペースの節か ⌘⇧P の「説明の文書を入れる」で、また入れられる）" • s_w0100 • s_w0200 • s_w0300 • s_w0400 • s_w0500 • s_w0600
sentence s_w0100 "書く：1行が1つの文。Enter で次の文を書き、Tab で前の文の子にする" • s_w0101 • s_w0102
sentence s_w0101 "どのファイルに書くかは考えなくてよい。⌘P で文を探し、⌘. で文にズームする（⌘⇧. で戻る）"
sentence s_w0102 "「[」を2つ続けて打つと、ほかの文へのリンクを書ける（例：[[s_w0200]]）"
sentence s_w0200 "関係：行の左の記号が親との関係。⌥1〜⌥7 か右の欄（⌥⌘B）で変える" • s_w0201 • s_w0210 • s_w0220 • s_w0230 • s_w0240 • s_w0250 • s_w0260 • s_w0270 • s_w0280 • s_w0290
sentence s_w0201 "∵ 前提・+ 裏付け・∋ 例示・− 反証・∖ 限定・点はその他。∵ と + は畳んであり、行末の数を押すと出る"
sentence s_w0210 "例：地面が濡れている（∵ の組が2つ。どちらの組からでも言える）" ⊢ ⇐ s_w0211 ⇐ s_w0212 + s_w0213 - s_w0214
sentence s_w0211 "雨が降った"
sentence s_w0212 "誰かが水をまいた"
sentence s_w0213 "水たまりがある"
sentence s_w0214 "触ってみたら乾いていた"
sentence s_w0220 "例：果物" ∋ s_w0221 ∋ s_w0222
sentence s_w0221 "りんご"
sentence s_w0222 "みかん"
sentence s_w0230 "例：会議は月曜にある（∖ の子が例外。親の行末に「典型的に」と出る）" ∖ s_w0231
sentence s_w0231 "祝日の月曜は休み"
sentence s_w0240 "互いに前提1つで導ける文は ⇔ で並ぶ（同値）。⇔ の行で Enter すると言い換えを書き足せる"
sentence s_w0250 "例：三角形の3つの辺が等しい" ⇐ s_w0251
sentence s_w0251 "三角形の3つの角が等しい" ⇐ s_w0250
sentence s_w0260 "順序（↓）は組み込みの関係で、子を書いた順の列（タイムライン）に描く。ほかは設定の「関係」で自分の関係を宣言できる。描き方は、ふつう・列・添える（出典など）。下はその例"
sentence s_w0270 "例：1日" ⟨order⟩ s_w0271 ⟨order⟩ s_w0272 ⟨order⟩ s_w0273
sentence s_w0271 "朝"
sentence s_w0272 "昼"
sentence s_w0273 "夜"
sentence s_w0280 "例：光は1秒に約30万 km 進む" ⟨source⟩ s_w0281
sentence s_w0281 "理科年表"
sentence s_w0290 "同じ文を何か所にも置ける（何も選ばずに ⌘C して ⌘V）。2回目以降は ⋯ で畳み、押すとその場で開く。下は上の例" • s_w0210
sentence s_w0300 "主張：⌘Enter で文を主張（⊢）にする。⊢ の色が支えを知らせる" • s_w0301 • s_w0302
sentence s_w0301 "青は支え（前提・裏付け）のある主張（上の「地面が濡れている」）、緑は Lean で証明済み（定理）、橙赤は支えが何もない主張"
sentence s_w0302 "例：支えのない主張" ⊢
sentence s_w0400 "形式化と証明：誤読されたら困る文だけを、右の欄の「形式化」で Lean にできる。形式化した文は本文の前に ✓（定理なら緑）" • s_w0401 • s_w0410
sentence s_w0401 "形式化した文では、右の欄の「前提と証明」で前提の組ごとに証明を書ける（前提がなければ「前提なし（定理）」に書く。証明済みの組は括弧が緑）"
sentence s_w0410 "例：4 + 4 は偶数（前提がどれも定理なので、これも定理）" ⊢ ⇐ s_w0411 s_w0412
sentence s_w0411 "偶数どうしの和は偶数"
sentence s_w0412 "4 は偶数"
sentence s_w0500 "名前と典型：いくつもの文で共有する名前は、形式化の欄に「∷ 型」と書いて文として置く" • s_w0501 • s_w0502 • s_w0503 • s_w0504 • s_w0507 • s_w0505 • s_w0510 • s_w0506 • s_w0520
sentence s_w0501 "生き物"
sentence s_w0502 "鳥である"
sentence s_w0503 "飛ぶ"
sentence s_w0504 "スズメである"
sentence s_w0505 "典型的にしか言えない文は、例外の述語「例外 文 x」を条件から除いて形式化し、例外は ∖ の子に書く"
sentence s_w0507 "名前・述語の文（形式化が命題でない文）は、✓ でなく ≔ が付く（点の行では点の代わりに ≔）。真偽を持たないので、主張（⊢）にはできない"
sentence s_w0510 "鳥は典型的に飛ぶ" ∖ s_w0511
sentence s_w0511 "ペンギンは飛ばない"
sentence s_w0506 "下の文は上の欄の前提から Lean で導き終えたので、左の → と欄が緑（途中に証明していない文があれば両方青）。上の欄には確立していない前提が出て、線はこの文の記号へつながる。使う定義（名前の文）は、行末の ∵ の数を押すと前提と一緒に子に出て、灰色の線でまとまる（∵・+ のない行は ▸）。「例外でない」は書き手の見込み（典型性の仮定）"
sentence s_w0520 "スズメは飛ぶ" ⇐ s_w0510 s_w0521 s_w0522
sentence s_w0521 "スズメは鳥"
sentence s_w0522 "スズメは「鳥は典型的に飛ぶ」の例外でない"
sentence s_w0600 "右の欄には、選んだ文が乗っているもの（たどった先の前提）・その文を土台にしているもの（崩れると倒れる文）・Lean の問題が出る。⌘⇧P でコマンドの一覧。AI に形式化や整理を頼むコマンドもある" • s_w0601 • s_w0602
sentence s_w0601 "「図・デモを作る」は、この行を題か指示（「ここで説明しているアルゴリズムのデモ」など）として読み、親とその下の文から操作できる図を作って、この行の下に付ける（✕ で外せる）"
sentence s_w0602 "画像を貼る（⌘V）か Finder から行へ落とすと、その行の下に付く（✕ で外し、⌘Z で戻る）。本文と Lean には入らず、ワークスペースの images/ に置く"

sentence s_w0410 ⇐ s_w0411 s_w0412 := fun h1 h2 => h1 4 4 h2 h2
sentence s_w0411 := by
  intro a b ⟨k, hk⟩ ⟨l, hl⟩
  exact ⟨k + l, by rw [hk, hl, Nat.mul_add]⟩
sentence s_w0412 := by decide
sentence s_w0520 ⇐ s_w0510 s_w0521 s_w0522 := fun h1 h2 h3 x h => h1 x (h2 x h) (h3 x h)
