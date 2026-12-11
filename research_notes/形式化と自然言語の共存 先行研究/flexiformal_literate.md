# Flexiformal mathematics と literate / document-oriented proof systems（Leanings の先行研究）

調査日: 2026-12-11。検証レベルの表記:
- **[検証]** = この調査中に一次資料（論文本文・README・arXiv abstract）を取得して確認した。
- **[既知]** = 調査者の事前知識に基づく。URL は実在する公式ページだが、このセッションでは本文を再取得していない。レポート執筆時は弱めに扱うこと。
- 「推論」節は調査者の解釈であり、出典のある事実ではない。

---

## Q0. 各システムは何をしていて、Leanings と何を共有し、どこが違い、何を示唆するか

### Takeaway
先行研究は大きく3系統に分かれる。(a) Kohlhase 系 flexiformality（sTeX/MMT/OMDoc）は「自然言語文書に段階的に意味注釈を足す」思想で Leanings に最も近いが、数学（と近年は法律）向けで、LaTeX マークアップを書かせる。(b) Lean Blueprint 系（leanblueprint → LeanArchitect → verso-blueprint、KnowTeX）は「自然言語の定理・補題の依存グラフ」を主な進捗ビューにしており、LeanArchitect は 2026 年に依存辺を Lean コードから**自動抽出**するところまで来た。(c) literate 系（Verso, Alectryon, LeanInk, Isabelle document preparation, Agda literate）は「形式コードを文書として読ませる」方向で、形式言語を隠すのとは逆向き。非数学の自然言語議論を形式化する研究としては Fuenmayor & Benzmüller の computational hermeneutics が最も近く、文を型 `o` の不透明な命題定数として置き、support/attack 辺を論理的含意・不整合として**定義**している。

### Cited Findings

#### (a) Flexiformality（Kohlhase ほか, FAU Erlangen-Nürnberg / KWARC）
- **[検証]** Flexiformalist Manifesto（Kohlhase, SYNASC 2013）: "In [KK11] we have introduced the concept of flexiforms for representations of mathematical knowledge of flexible formality, and the concept of flexiformalization for any act of disambiguation by explicit markup." — [The Flexiformalist Manifesto (PDF)](https://kwarc.info/people/mkohlhase/papers/synasc13.pdf)
- **[検証]** 同 Manifesto は段階的形式化を「文書 D から始まり、各形式化ステップがある形式的側面を固定し、可能な形式化の集合をどんどん絞っていく stepwise flexiformalization process」と説明（Fig. 2 "Stepwise Flexiformalization of Documents"）。また spectrum の反対側として、完全形式表現（Mizar Mathematical Library 等）から意味付き文書を生成する presentation workflow を挙げる。目標は "flexiformal digital library of mathematics (FDLM)"。 — [Manifesto](https://kwarc.info/people/mkohlhase/papers/synasc13.pdf)
- **[検証]** sTeX は非形式な数学テキストに形式的意味を注釈する LaTeX パッケージで、OMDoc に変換して機械処理でき、pdflatex で通常の見た目の PDF を出す。メンテナは Kohlhase と Dennis Müller。 — [CTAN: stex](https://ctan.org/tex-archive/macros/latex/contrib/stex?lang=en); [sTeX README](https://tug.ctan.org/macros/latex2e/contrib/stex/README.md)
- **[検証]** sTeX は ALeA（Adaptive Learning Assistant）の主たるコンテンツ表現形式。CICM 2025 論文（Kelber, Kohlhase, Schaefer, Schütz）は flexiformal recontextualization（学習教材を理論間で翻訳）を扱い、実用性は「flexiformalization のコスト」によって制限されると述べる。 — [cicm25-ling.pdf](https://kwarc.info/kohlhase/submit/cicm25-ling.pdf)（検索スニペット経由の確認）
- **[検証]** Mihnea Iancu の博士論文 *Towards Flexiformal Mathematics*（Kohlhase 指導）は flexiformal 現象と、MMT ベースの flexiformal 知識の形式言語を扱う。 — [iancu_phd.pdf](https://kwarc.info/people/frabe/students/iancu_phd.pdf)
- **[既知]** MMT（Florian Rabe）は論理・型理論に依存しない meta-meta 表現言語/システム。OMDoc は数学文書の意味マークアップ形式。MathHub.info は sTeX/OMDoc/MMT 文書のアーカイブ、SMGloM は多言語の数学用語集（glossary）。 — [MMT](https://uniformal.github.io/); [MathHub](https://mathhub.info/); [KWARC](https://kwarc.info/)
- **[検証]** 数学外への適用: Basaran & Kohlhase "Towards a Flexiformal Legal Domain Model (FlexiLDM)"（プレプリント, 2026）は flexiformal アプローチで法的ドメインモデルを作り、記号的・neuro-symbolic な法的推論の前提とする。sTeX などを中間表現とし、数学で開発された flexiformalization エコシステムを法曹へ持ち込むのが狙い。例は税申告評価の部分自動化。 — [RVI26-paper.pdf](https://www.direga.fau.de/files/2026/08/RVI26-paper.pdf)（本文はボット対策で取得不可。検索結果の要約のみで確認）
- **[検証]** 先行する法律系: Rapp, Adrian, Kohlhase "Context Graphs for Legal Reasoning and Argumentation"（理論を inheritance / interpretation / argumentation 関係で結ぶ論理ベースの枠組み）; Adrian, Kohlhase, Rapp（Jusletter IT 2021, 法的三段論法の再解釈）。 — [CEUR Vol-2672 paper 6](https://ceurspt.wikidata.dbis.rwth-aachen.de/Vol-2672/paper_6.cermine); [Jusletter IT 2021](https://author.weblaw.ch/magnoliaAuthor/jusletter-it/en/issues/2021/27-Mai-2021/05_rechtstheorie_01._863f4db39a.html)

#### (b) Blueprint 系（Lean）
- **[既知]** leanblueprint（Patrick Massot）: plasTeX ベースの LaTeX で定義・補題を書き、`\lean{...}`, `\uses{...}`, `\leanok` を手書きし、HTML の依存グラフ（ノードの色＝形式化状況）を生成。`checkdecls` は Lean 宣言の存在確認のみ。 — [github.com/PatrickMassot/leanblueprint](https://github.com/PatrickMassot/leanblueprint)
- **[検証]** LeanArchitect（Hanwen Zhu ほか, arXiv:2601.22554, 2026-01-30; ITP 2026, LIPIcs vol. 382, paper 25）: Lean 宣言に `@[blueprint]` 属性を付け、LaTeX ラベル・自然言語の statement / proof・管理用注釈を記録。論文は Lean を "the authoritative source of information for any formalized blueprint node" と位置付ける。 — [arXiv html](https://arxiv.org/html/2601.22554v1); [LIPIcs ITP 2026](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ITP.2026.25); [Reservoir](https://reservoir.lean-lang.org/@hanwenzhu/LeanArchitect)
- **[検証]** LeanArchitect の依存推論: 宣言の type と value に現れる定数を走査。statement の依存は type（定義なら value も）、proof の依存は value から。手動の `uses` / `excludes` で追加・上書き可。`sorryAx` が推論依存に現れなければ `\leanok`。sorry な補題だけに依存する証明は「完了」と表示されうる（前段の未形式化結果待ちを意味する）。Init/Std/Batteries/Mathlib 由来は `\mathlibok`。タクティク前の docstring が証明テキストになる。`sorry_using` タクティクでプレースホルダ証明の依存を宣言できる。 — [arXiv html](https://arxiv.org/html/2601.22554v1)
- **[検証]** LeanArchitect は leanblueprint を置き換えず補完（leanblueprint の `checkdecls` は依存・状態を同期しない）。LaTeX 層にしか存在しないノードは「対応する Lean 宣言が導入されるまで手動管理が必要」。 — [arXiv html](https://arxiv.org/html/2601.22554v1)
- **[検証]** AI 事例: GPT-5 Pro が sorry 付き blueprint を起草し Aristotle が埋める実験で、依存グラフが進捗可視化と系統的失敗（`deriv` vs `derivWithin`）の発見に役立った。PrimeNumberTheoremAnd では、AI 生成の証明が周囲の補題を使っていないことが依存グラフで見え、補題の命題自体が意味的に誤っていたと判明。 — [arXiv html](https://arxiv.org/html/2601.22554v1)
- **[検証]** Goedel-Architect（arXiv:2606.06468）は blueprint 生成器が作る依存グラフの記録・検証に LeanArchitect を使う。 — [arXiv:2606.06468](https://arxiv.org/pdf/2606.06468)
- **[検証]** verso-blueprint（leanprover/verso-blueprint）: Verso で Blueprint 文書を書く Lean パッケージ。Verso と leanblueprint を土台にする。参照 blueprint として Carleson, noperthedron, sphere-packing, FLT などのレンダリング済みサイトがある。移行用 leanblueprint-to-verso（ejgallego）もある。 — [awesome.ecosyste.ms: verso-blueprint](https://awesome.ecosyste.ms/projects/github.com%2Fleanprover%2Fverso-blueprint); [Carleson Blueprint (verso)](https://leanprover.github.io/verso-blueprint/reference-blueprints/v4.30.0/verso-carleson/); [leanblueprint-to-verso](https://github.gg22.workers.dev/ejgallego/leanblueprint-to-verso)
- **[検証]** KnowTeX（Uskuplu, Moss, de Paiva, arXiv:2601.15294）: LaTeX の `\label` と `\uses{...}`（と任意の `\proves`）から依存グラフを作る独立 Python ツール。statement 中の `\uses` は破線の「概念的」辺、proof 中は実線の「論理的」辺。推移的に冗長な辺を省略。DOT と TikZ を出力。prover も AI も不要で "author-controlled" を標榜。比較対象は Lean Blueprint, plasTeXdepgraph, Trouver（ML で依存を推定、便利だが辺を見落とす/捏造しうる）。 — [arXiv:2601.15294v1](https://arxiv.org/html/2601.15294v1)
- **[検証]** KnowTeX の後の版は rule-based な推定辺、推定辺をレビューする GUI、複数ファイル、循環検出、推移簡約を追加（検索スニペット由来）。非数学（物理・化学・生物）への適用は「可能性」として述べるのみで未検証。 — [arXiv:2601.15294](https://www.arxiv.org/abs/2601.15294); [arXiv html v1](https://arxiv.org/html/2601.15294v1)
- **[検証]** arXiv:2610.36776 "Dependency Graphs of Mathematical Arguments: Representation, Structural Measurement, and Proof Review" は KnowTeX を近縁手法として扱う（スニペットのみ確認）。 — [arXiv:2610.36776](https://arxiv.org/pdf/2610.36776)

#### (c) Literate / document 系
- **[検証]** Verso: Lean で文書を表現するライブラリ群＋Markdown 風の具象構文。Scribble と Sphinx に影響を受ける。Lean のパーサは拡張可能なので正確なハイライトのため Lean 自身を使う。タクティク証明は証明状態付きで表示。実験的な Lean→HTML レンダラはホバー、go-to-definition、検索、中間証明状態を提供（`lake build MyLib:literate` → `lake exe verso-html`）。ジャンル: マニュアル（Lean 言語リファレンス）、ブログ/ウェブサイト等。ユーザ定義ジャンル可。 — [github.com/leanprover/verso](https://github.com/leanprover/verso); [Verso docs](https://verso.lean-lang.org/doc/4.28.0/Manuals-and-Books/)
- **[既知]** Alectryon（Clément Pit-Claudel, SLE 2020）: Coq スクリプトを記録し、各文の後の証明状態をインタラクティブな HTML に埋め込む。reST と Coq の相互変換による literate programming 対応。 — [github.com/cpitclaudel/alectryon](https://github.com/cpitclaudel/alectryon)
- **[既知]** LeanInk: Lean 4 ファイルを解析して Alectryon 形式の注釈データを出す（Alectryon をフロントエンドとして使う）。 — [github.com/leanprover/LeanInk](https://github.com/leanprover/LeanInk)
- **[既知]** Isabelle document preparation: 理論ファイル内の `text \<open>...\<close>` / `section` 等のマークアップと形式テキストから LaTeX/PDF を生成。antiquotation（`@{term ...}`, `@{thm ...}`）で文書中の形式参照が検査される。 — [Isabelle documentation (isar-ref / system manual)](https://isabelle.in.tum.de/documentation.html)
- **[検証]** Isabelle/PIDE 上の形式数学文書とのインタラクション（Wenzel）。 — [arXiv:1905.01735](https://arxiv.org/pdf/1905.01735)
- **[既知]** Agda literate: `.lagda`（LaTeX）、`.lagda.md`（Markdown）、`.lagda.rst`, `.lagda.org` などでコードブロックのみ型検査。 — [Agda docs: Literate Programming](https://agda.readthedocs.io/en/latest/tools/literate-programming.html)
- **[検証]** Naproche: 制御自然言語 ForTheL を論理的に検査する natural proof assistant。Isabelle/PIDE に同梱され、編集中に検査。証明ステップは自動証明器 E で放電。2025 年の Koepke の講演で LLM による言語処理が今後の方向として挙げられている。 — [Isabelle/Naproche (CADE-28, 2021)](https://link.springer.com/chapter/10.1007/978-3-030-79876-5_36); [Koepke NaFoMa 2025 slides](https://naproche.github.io/school/NaFoMa%202025-06-03%20(1)%20-%20Peter%20Koepke%20-%20Naproche%20-%20Talking%20to%20ATPs.pdf)
- **[検証]** William M. Farmer "An Alternative Approach to Formal Mathematics that Focuses on Communication and Accessibility"（arXiv:2603.20893, 2026）: "free approach to formal mathematics" を提案し、すべての細部の形式証明・機械検査を必須にしない。Alonzo（Church の単純型理論の実践志向版）による実装。 — [arXiv:2603.20893](https://arxiv.org/abs/2603.20893)

#### (d) 非数学の自然言語論証の形式化（スコープ外だが最も近い）
- **[検証]** Fuenmayor & Benzmüller, computational hermeneutics: 高階自動推論で自然言語の論証的言説を形式化。文の形式化の妥当性を「論証（ネットワーク）の文脈で」評価し、解釈は循環的なので再帰的・反復的に進める。Isabelle/HOL 上で shallow semantical embedding により非古典論理を扱う。 — [arXiv:1906.06582](https://arxiv.org/abs/1906.06582v2)
- **[検証]** Fuenmayor & Benzmüller "Higher-order Logic as Lingua Franca — Integrating Argumentative Discourse and Deep Logical Analysis"（arXiv:2007.01019, 2020）: 気候工学（climate engineering）の倫理に関する Betz & Cacean (2012) の論証マップを題材に、抽象論証グラフ＋各論証の非形式な記述を入力として、前提・結論の論理式を探す「再構成」を行う。Def.16: A が B を attack ⇔ Conclusion(A) ∪ Premises(B) が不整合。Def.17: A が B を support ⇔ Conclusion(A) ⊢ X（X ∈ Premises(B)）。複数論証による joint attack/support に拡張。暗黙の前提を補う必要が頻繁にあり、形式化で得た知見により入力の抽象グラフ自体を修正しうる。例: `A22-P1 ≡ CEisWrong (type o)` のように文を命題型 `o` の定数として置く。抽象論証レベルの分析は "useful, but of limited explanatory power" と述べる。 — [arXiv:2007.01019](https://arxiv.org/abs/2007.01019)（PDF 本文から確認）

### Inferences
- Leanings の「段階的形式化（骨組みだけ形式化）」は Kohlhase の stepwise flexiformalization（各ステップで可能な解釈を絞る）と思想的にほぼ同型。違いは、(1) Kohlhase 系の基盤は MMT（論理非依存）で Leanings は Lean 一本、(2) Kohlhase 系は注釈者に sTeX マークアップを書かせる、(3) 対象が数学教材・用語集（最近は法律）であって日常文ではない点。Manifesto 自身が「flexiformalization のコスト」を最大の障害と認めており（CICM 2025 でも同様）、Leanings が「UI 操作 → 機械的に Lean 生成」でこのコストを下げるのは差別化点になりうる。
- LeanArchitect の「type/value の定数走査で辺を出す」は Leanings の「証明の仮定が他文の主張と一致 → 矢印」と同じ発想。Leanings に転用できる具体的な区別: statement 依存（命題を述べるのに使う＝概念的辺）と proof 依存（証明に使う＝論理的辺）。KnowTeX も破線/実線で同じ区別をしている。Leanings の矢印にも「この文を述べるのに使った語・定義」対「この文を支える根拠」の2種を持たせる価値がある。
- LeanArchitect の sorry 伝播の扱い（「自分の証明は完了、ただし依存先が未完」）は、Leanings で「この推論は形式的に通るが、前提の文が未検証/信念にすぎない」状態の表示に使える。
- LeanArchitect の PrimeNumberTheoremAnd 事例（証明が周囲の補題を使っていない → 命題が誤り）は、「自動抽出したグラフを人間が見ると意味的誤りが見つかる」ことの実例で、Leanings の「グラフを主ビューにする」設計の根拠として引用できる。
- Fuenmayor & Benzmüller の support/attack の論理的定義は、Leanings の矢印抽出規則（仮定一致・含意前件）を一般化・正当化する理論的裏付けになる。特に attack（不整合）は Leanings にまだない辺種で、「反論の矢印」を手書きでなく形式層から出す方向を示唆する。ただし彼らは抽象グラフを先に手で（Betz の論証マップから）与えて後から論理で再構成する順序で、Leanings（グラフは形式層からのみ出る）とは逆。
- Verso / Alectryon / LeanInk / Isabelle / Agda literate はいずれも「形式コードが主で、文章はその注釈か周囲」。Leanings は「文章が主で、形式はその裏側」なので、UI 思想はむしろ逆。ただし Verso は「文書を Lean の値として表現し、ジャンルを拡張できる」ため、Leanings の文書モデル（文 ID・リンク・Stmt）を Verso のカスタムジャンルとして実装する、あるいは出力を Verso に寄せる選択肢がある。

### Gaps
- FlexiLDM 論文本文はボット対策で取得できず、表現の詳細（不透明な文が推論に参加するか、UI の有無）は未確認。
- ALeA の具体的な段階的形式化ワークフロー、SMGloM/MathHub の現状（2026 時点の稼働状況）は未確認。
- verso-blueprint が LeanArchitect のように依存を自動抽出するか、手書き `uses` に依存するかは未確認。
- Rocq（Coq）の新しい literate ツール（例: jsCoq/coq-lsp 系の文書機能）は今回調べていない。

---

## Q1. 非数学の文章（日常の論証・メモ）を対象にしているものはあるか

### Takeaway
調べた literate / blueprint 系ツールはすべて数学（またはソフトウェア文書）向けだった。flexiformality を数学の外へ広げた例は Kohlhase グループの法律領域（FlexiLDM、Context Graphs）だけ見つかった。日常的な論証を証明支援系で形式化した最も近い先例は、Fuenmayor & Benzmüller（気候工学の倫理論争、存在論的論証）。個人のメモやエッセイを対象にしたものは見つからなかった。

### Cited Findings
- FlexiLDM: 数学で開発された flexiformalization エコシステムを法曹へ持ち込む。 — [RVI26-paper.pdf](https://www.direga.fau.de/files/2026/08/RVI26-paper.pdf)
- Context Graphs for Legal Reasoning and Argumentation。 — [CEUR Vol-2672](https://ceurspt.wikidata.dbis.rwth-aachen.de/Vol-2672/paper_6.cermine)
- 気候工学論争の論証マップを HOL で再構成。 — [arXiv:2007.01019](https://arxiv.org/abs/2007.01019)
- Lowe 版の存在論的論証を Isabelle/HOL で分析（IfCoLog 2018, AFP エントリ Lowe_Ontological_Argument）。 — [arXiv:1906.06582](https://arxiv.org/abs/1906.06582v2)
- KnowTeX は物理・化学・生物への適用可能性に触れるが未検証。 — [arXiv:2601.15294v1](https://arxiv.org/html/2601.15294v1)
- Verso のジャンルはブログ・ウェブサイトも含むが、Lean コードを含む技術文書が前提。 — [github.com/leanprover/verso](https://github.com/leanprover/verso)

### Inferences
- 日常の文章・個人メモ・PKM（Obsidian 的）× 証明支援系、という組み合わせは今回の調査範囲では空白に見える。Leanings の新規性の主張はここに置くのが安全。ただし「論証マップ × 形式論理」は哲学・AI & Law に既存研究があるので、「日常の論証を形式化する」こと自体は新しくない。新しいのは個人の執筆ツールで、形式を隠し、グラフを自動抽出する点。

### Gaps
- Argdown / Kialo / Carneades などの論証マッピングツールの形式層は、このファイルの対象外（別ノート向け）。
- 日本語圏の先行研究は調べていない。

---

## Q2. 形式化していない文を不透明な命題として形式推論に参加させるものはあるか

### Takeaway
これを明示的にやっているのは Fuenmayor & Benzmüller だけだった。文を型 `o` の命題定数（例 `CEisWrong`）として置き、support/attack を論理関係として検査する。これは Leanings の `Stmt "…"` とほぼ同じ発想。Blueprint 系では、自然言語だけのノードは推論に参加しない（手動管理）。sorry は「証明だけがない」状態であって、命題が不透明なわけではない。

### Cited Findings
- `A45-C ≡ ♦CEisCatastrophic`, `A22-P1 ≡ CEisWrong (type o)`: 論証の前提・結論を命題定数で置き、暗黙の前提を足して support を演繹として再構成する。 — [arXiv:2007.01019](https://arxiv.org/abs/2007.01019)
- LeanArchitect: LaTeX 層にしかないノードは「対応する Lean 宣言が導入されるまで手動管理」。`sorry_using` で、証明がない（sorry の）宣言にも依存を宣言できる。 — [arXiv:2601.22554](https://arxiv.org/html/2601.22554v1)
- Flexiformal の定義そのもの（"representations of mathematical knowledge of flexible formality"、形式化 = "any act of disambiguation by explicit markup"）は、部分的に形式化された文書を正当なオブジェクトとして認める。 — [Manifesto](https://kwarc.info/people/mkohlhase/papers/synasc13.pdf)
- Farmer の "free approach" は、すべての細部を形式証明しなくてよいことを認める。 — [arXiv:2603.20893](https://arxiv.org/abs/2603.20893)

### Inferences
- Lean Blueprint の実務では、「命題だけ Lean で書き、証明は sorry」というノードがよく使われている。これは「命題は透明、証明が不透明」な状態。Leanings の `Stmt "…"` はその逆で、命題そのものが不透明。両者を一つの状態遷移（不透明な文 → 命題は形式化・証明は未 → 証明済み）にまとめると、LeanArchitect の色分け（未形式化 / 命題のみ / 証明済み / Mathlib 由来）を Leanings の UI にそのまま流用できる。
- Fuenmayor & Benzmüller が言う「暗黙の前提を補う」作業は、Leanings で経験則を仮定（引数）として表す方針（ADR 0002）と同じ作業に当たる。補った前提を文書の一文として見せるかどうかは、UI 上の設計論点になる。

### Gaps
- MMT/OMDoc に、非形式テキスト断片を形式理論中の不透明な定数として扱う仕組み（Iancu 論文の flexiformal 言語など）があるかは、本文を読めておらず未確認。可能性は高いので、レポート執筆時に要確認とする。

---

## Q3. 論証・依存グラフを形式層から自動で導出し、主ビューとして描画するものはあるか

### Takeaway
ある。LeanArchitect（2026, ITP）は依存辺と完了状態を Lean の項から自動導出し、leanblueprint の依存グラフとして描画する。Blueprint のグラフは大規模 Lean プロジェクトで事実上の主ビュー（進捗管理画面）になっている。ただし対象は数学の補題グラフで、ノードは Lean 宣言単位。文単位でもなく、論証（support/attack）でもない。KnowTeX と従来の leanblueprint は手書きの `\uses` を使う。Trouver は ML で推定する。

### Cited Findings
- LeanArchitect: type/value の定数走査で辺を推論し、sorryAx の有無で状態を推論する。手動 `uses`/`excludes` で上書きもできる。 — [arXiv:2601.22554](https://arxiv.org/html/2601.22554v1)
- leanblueprint の `checkdecls` は依存・状態を同期しない。 — [arXiv:2601.22554](https://arxiv.org/html/2601.22554v1)
- KnowTeX: 手書き `\uses` から辺を作る。後の版では rule-based の推定辺と、それをレビューする GUI を追加。Trouver（ML 推定）は辺を見落としたり捏造したりしうる。 — [arXiv:2601.15294](https://arxiv.org/html/2601.15294v1)
- Fuenmayor & Benzmüller: support/attack を論理的に定義する（含意・不整合）。ただし入力は手で与えた抽象グラフで、形式化により検証・修正する。 — [arXiv:2007.01019](https://arxiv.org/abs/2007.01019)
- PrimeNumberTheoremAnd の保守者は自動色付けと `\leanok` 管理を評価。グラフから誤った補題が見つかった。 — [arXiv:2601.22554](https://arxiv.org/html/2601.22554v1)

### Inferences
- 「手書きの辺 → ML 推定 → 形式層から機械的に抽出」という流れの中で、Leanings は最後の段階に属する。LeanArchitect が同じ段階を数学で実装済みなので、Leanings は「これを文単位・日常文・論証関係（support だけでなく attack、手段–目的）に一般化したもの」と位置付けられる。
- LeanArchitect が手動 `uses`/`excludes` の上書きを残しているのは示唆的。完全自動では過剰な辺（自明な補助定義への依存など）や不足した辺が出るためと思われる。Leanings でも、自動抽出された矢印を非表示にする・まとめる操作（ADR 0002 の経過メモにある表示の折りたたみ方針）が必要になると予想される。
- 推移簡約（KnowTeX）は、自動抽出グラフを読めるようにする標準的な手段で、Leanings にも適用できる。

### Gaps
- verso-blueprint のグラフ生成方式（LeanArchitect 統合の有無）は未確認。
- 論証関係（support/attack）を Lean の項から自動抽出して可視化する実装は見つからなかった。Fuenmayor & Benzmüller は Isabelle での検査であって、グラフを自動抽出するわけではない。

---

## Q4. 形式言語をユーザから完全に隠すものはあるか

### Takeaway
今回調べた範囲では、ない。sTeX は LaTeX マークアップを書かせる。Blueprint/LeanArchitect は Lean と LaTeX の両方を書かせる。literate 系は形式コードを積極的に見せる。Naproche は形式言語を自然言語に近づけるアプローチ（制御自然言語 ForTheL）で、隠すのではなく、自然言語に見える形式言語を書かせる。flexiformal 系はコストの問題を自認している。

### Cited Findings
- sTeX は LaTeX パッケージで、注釈はマークアップとして書く。 — [CTAN: stex](https://ctan.org/tex-archive/macros/latex/contrib/stex?lang=en)
- ALeA でも flexiformalization のコストが実用上の制約。 — [cicm25-ling.pdf](https://kwarc.info/kohlhase/submit/cicm25-ling.pdf)
- LeanArchitect は Lean コード上の `@[blueprint]` 属性で管理し、Lean が "authoritative source"。 — [arXiv:2601.22554](https://arxiv.org/html/2601.22554v1)
- Naproche は制御自然言語 ForTheL を入力とし、E で検証する。 — [Isabelle/Naproche](https://link.springer.com/chapter/10.1007/978-3-030-79876-5_36)
- Verso は Lean コードをハイライト・ホバー・証明状態付きで見せることが主目的。 — [github.com/leanprover/verso](https://github.com/leanprover/verso)

### Inferences
- 「UI 操作 → 機械的な Lean 生成、AI は補助」という Leanings の方針は、調べた先行研究のどれとも違う。近いのは、構造化エディタ（projectional editing）と論証マッピング UI の組み合わせ。だがこのノートの範囲では、Lean をバックエンドにした例は見つからなかった。
- 示唆: Naproche の ForTheL は「生成された Lean を、ユーザに読める自然言語で逆表示する」ときのテンプレート設計の参考になる。Leanings が裏の Lean を見せないとしても、形式化された部分の「読み戻し」表示は必要になるため。

### Gaps
- 構造化エディタ系（例: Lean の widget、ProofWidgets によるクリック操作でのコード生成）は今回調べていない。
- 教育用の Lean 自然言語フロントエンド（Lean Verbose、Waterproof など）は対象外とした。
