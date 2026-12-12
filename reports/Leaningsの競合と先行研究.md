# Leanings の競合と先行研究

2026-12-12 時点。前回の[先行研究調査](形式化と自然言語の共存%20先行研究.md)を、ADR 0031 までの試作に合わせて補う。競合の機能は公式の製品説明、README、論文・抄録で確認した。各製品の実機比較はしていない。

## どんなときに他のツールを選びそうか

| 書き手の目的 | 比較相手と重なる機能 | 選ぶときの分かれ目 |
|---|---|---|
| 普段のメモから主張と根拠を整理する | [Discourse Graphs for Obsidian](https://discoursegraphs.com/docs/obsidian/core-features/creating-discourse-nodes) では選択した文章をノードにでき、[関係の種類も定義できる](https://discoursegraphs.com/docs/obsidian/configuration/relationship-types)。 | 既存の Obsidian ノートを生かしたいか、一文をそのまま参照・証明の単位にしたいか。 |
| 賛否や前提を整理し、人に説明する | [Argdown](https://argdown.org/) は Markdown 内にも書ける記法で、支持・攻撃、前提から結論までの推論を図にする。 | 反論も含めて図を公表したいか、推論の一部を証明し、実際に使った前提を本文で見たいか。 |
| 数学の文章を書きながら特定の段階を検査する | [Theoremis](https://theoremis.com/) は公開ベータのデスクトップアプリ。選んだ行に対する AI の修正案を比較でき、個々の段階を手元の Lean 4 と Mathlib で検査できる。 | 数学の組版や論文の取り込みを重視するなら有力。AI に一部を形式化させて検査する体験はかなり重なる。 |
| 研究上の主張がどの根拠に依存するか調べる | [Lara](https://github.com/ARA-Labs/Lara) は証拠・仮定・異論を明記すると、支持が成立するか、退けられるか、係争中か、根拠が欠けるかを判定する。[論文](https://arxiv.org/abs/2609.25421)には仮定を撤回する例もある。 | Lara は反論を含む支持関係を専用の規則で評価し、その規則の性質を Lean で検証する。Leanings では書き手の個々の推論を Lean で証明できる。経験的な裏付け `+` は文の確立には数えない。 |

## 研究としてどこまで先例があるか

- **必要な箇所だけ厳密にする**という発想は、Kohlhase の [The Flexiformalist Manifesto](https://kwarc.info/people/mkohlhase/papers/synasc13.pdf) に先例がある。数学文書に少しずつ意味を与え、解釈の幅を狭める考え方が近い。
- **数学以外の論証を部分的に検査する**先例もある。[MMINT-A の拡張研究](https://conf.researchr.org/details/models-2021/models-2021-technical-papers/1/A-Lean-Approach-to-Building-Valid-Model-Based-Safety-Arguments)は安全性についての主張を Lean の性質に変換し、子の主張への分解の正しさを証明する。[Isabelle/SACM](https://link.springer.com/article/10.1007/s00165-021-00537-4) は、形式的証明と人手で判断する証拠を同じ論証の中で追跡できる。
- **証明から依存関係を抽出する**機能は [LeanArchitect](https://drops.dagstuhl.de/storage/00lipics/lipics-vol382-itp2026/html/LIPIcs.ITP.2026.25/LIPIcs.ITP.2026.25.html) と [Verso Blueprint](https://github.com/leanprover/verso-blueprint) にある。前回未確認だった後者では、`autoDeps := true` で主張と証明それぞれの依存先を推定できる。Lean の証明完了と、散文と形式化の対応の評価も区別している。
- **自由に書いた文を検査する**例として、[LeanSide](https://arxiv.org/abs/2610.00760) は学生の自然言語の証明を Lean に変換し、結果を文章で返す。数学以外では [Rigorous Reasoning の Argument Editor](https://rigorousreasoning.com/units/deductive-01/lessons/deductive-01-lesson-01) が英文を記号化し、真理値表と推論規則で検査する。日本語を Lean で扱う構想には [lightblue と Lean を組み合わせる提案](https://zenn.dev/labbase/articles/e40153e58e4563) もある。

## Leanings で違いが見える例

[プロトコルのメモ](../lean/Docs/Samples/Protocol.lean)には、選択を統一すると食い違いがなくなり、社会全体のコストが最小になるという議論がある。ここで「食い違いによる損失」と「社会全体のコスト」を分け、前者についてだけ推論を検査する。以下は比較用に書き直した例で、Lean 4.36.0 で確認した。

```lean
import Leanings

sentence s_agree "全員の選択が一致している"
sentence s_cost "選択の食い違いによる損失が発生した"
sentence s_rule ≝ s_agree → ¬ s_cost
sentence s_result ≝ ¬ s_cost
sentence s_rule "全員の選択が一致していれば、食い違いによる損失は発生しない"
sentence s_result "食い違いによる損失は発生しなかった"
sentence s_result := h_s_rule h_s_agree
#check s_result.«⇐ s_agree s_rule»
```

「一致」「損失」の意味は自然言語のままでも、最後の証明から `s_agree` と `s_rule` が前提として取り出される。この二文には証明がないので、結論は条件付きにとどまる。さらに、ルールを決める費用や守る費用を考えれば、食い違いによる損失がゼロでも総費用が最小とは限らない。元の主張までに何が足りないかを切り分けられる。これを自動で指摘する機能までは、この例では示していない。

今回の範囲で同じ形のものを見つけられなかったのは、普段のメモの一文を未形式化のまま仮定に使い、必要な推論だけを証明し、その証明が使った文に合わせて執筆中のアウトラインが組み替わる一連の操作。手で書いた前提や裏付けも同居する。[ADR 0019](../docs/adr/0019-証明から前提の組を決める.md) と [ADR 0020](../docs/adr/0020-条件付きの証明と確立.md) に仕組みがある。これが書き手の助けになるかは、同じメモを使って、未確認の仮定や言いすぎに気づけるかを比較すると確かめやすい。
