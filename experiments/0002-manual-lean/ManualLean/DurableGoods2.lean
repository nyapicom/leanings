import ManualLean.Basic

/-!
# 耐久財は最上のもの以外捨てるべき（v2）

v1（`DurableGoods.lean`）からの方針変更：
- 形式化するのは骨子だけ。「食器は耐久財」「耐久財は1位以外捨てるべき」よって「食器は1位以外捨てるべき」。服も同様。
- 原文はすべて `doc` の中に文字列として持つ（コメントではなく値）。
- ユーザー操作と Lean の生成を機械的に対応させる。下の各節の見出しが「操作」。
- 書いた順序：食器の主張 → 自然言語の根拠 → 一般化 → 服に適用。
-/

namespace DurableGoods2
open Leanings

/-! ## 操作1：主張を書く（最初は自然言語のまま）
ユーザー操作：「食器は1位以外捨てるべき」と書いて、主張としてマークする。
生成：`def dishesClaim : Prop := Stmt "…"`
一般化の後は、下の `dishesClaim` が `KeepBest dishes` に置き換わる。置き換え前の形はこう：

    def dishesClaim : Prop := Stmt "食器は1位以外捨てるべき"
-/

/-! ## 操作2：語を概念として切り出し、一般化する
ユーザー操作：主張の中の「食器」を選んで「一般化」。続けて「耐久財」という条件を付ける。
生成：概念 `dishes`、述語 `KeepBest`、条件 `IsDurable`、法則 `Law`。 -/

def dishes  : Concept := ⟨"食器"⟩
def clothes : Concept := ⟨"服"⟩

def KeepBest  (g : Concept) : Prop := Stmt s!"{g.name}は1位以外捨てるべき"
def IsDurable (g : Concept) : Prop := Stmt s!"{g.name}は耐久財"

/-- 一般化後の元の主張 -/
def dishesClaim : Prop := KeepBest dishes

/-- 一般化しても元の主張の文と変わっていないことの検査（エディタが機械的に生成する） -/
example : dishesClaim = Stmt "食器は1位以外捨てるべき" := rfl

/-- 法則「耐久財は1位以外捨てるべき」 -/
def Law : Prop := ∀ g, IsDurable g → KeepBest g

/-! ## 操作3：法則を適用する
ユーザー操作：「食器は耐久財」を前提に、法則を適用する。
生成：定理。前提（法則・食器は耐久財）は引数として型に現れる。 -/

theorem dishes_keep (law : Law) (h : IsDurable dishes) : KeepBest dishes := law dishes h
theorem clothes_keep (law : Law) (h : IsDurable clothes) : KeepBest clothes := law clothes h

/-! ## 文書
原文の全文を、書いた順序で並べる。形式化した部分は `.claim` / `.proof`、そのほかは `.text` / `.reason`。 -/

def doc : Doc := [
  .text "80点未満の耐久財は全て捨てる。",
  .claim Law,
  .reason Law "まず、耐久財は以下の条件を満たす場合、効用が最上の物以外捨てるのが最適になる。",
  .reason Law "連続使用で効用が逓減しない",
  .reason Law "使用時の損耗が誤差",
  .reason Law "一機会に一つしか使えない",
  .reason Law "保有コストが持続的にかかる",
  .text "1つ目の条件が満たされない（使用ごとに効果が逓減する）としても、同率一位くらいのものを複数ローテーションすれば解決する。",
  .text "食器なら、シチュエーションごとの同率一位くらいの食器だけで毎日ローテーションする。",
  .proof (Law → IsDurable dishes → KeepBest dishes) dishes_keep,
  .reason (KeepBest dishes) "勿体ない気がするのは幻想で、仮に毎日使ったところで、食器の損耗など微々たるもの。",
  .reason (KeepBest dishes) "その誤差レベルの損耗を恐れて大昔に百均か何かで買った全然気に入ってない食器を使い続けても、１日のクオリティーが下がるだけで、得られるものと全く釣り合っていない。",
  .text "服なら、シチュエーションごとの同率一位くらいの服だけでローテーションする。服も耐久財なので、同様の理屈で、上位互換があるものを残して着続けるメリットがない。",
  .proof (Law → IsDurable clothes → KeepBest clothes) clothes_keep,
  .reason (KeepBest clothes) "ただし食器よりは損耗が目に見えるが、その頃には流行・シーズン・好みのどれかが変わっていたりするので、そもそも買い替え時ではある。",
  .text "包丁や工具やdotファイルなどにも同様のことが言える。"
]

end DurableGoods2
