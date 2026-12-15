// 記号の縦位置（ADR 0086）：行頭の記号（∵ ⊢ → ✓ や宣言した関係の記号）を、フォントや言語によらず行の中心に置く。
// 記号ごとに手で補正せず、描いたインクの上下の中心と行の中心（フォントの上端・下端の中ほど）の差を canvas で測る。
// CSS の記号は `top: calc(… + var(--mark-dy, 0) * 1em)` で、この差（em 単位。正なら下げる）だけ動かす

const PX = 100
const cache = new Map<string, number>()
let ctx: CanvasRenderingContext2D | null = null

/** 文書の文字の書体（本文は body を継ぐ） */
export function bodyFont(): string {
  return getComputedStyle(document.body).fontFamily
}

/** 記号のインクの中心を行の中心に合わせるために下げる量（em） */
export function inkOffset(glyph: string, family: string = bodyFont()): number {
  const k = `${family}\0${glyph}`
  const hit = cache.get(k)
  if (hit !== undefined) return hit
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return 0
  ctx.font = `${PX}px ${family}`
  const m = ctx.measureText(glyph)
  // 行の箱は上下に同じだけ行間を足すので、行の中心は基準線から (フォントの上端 − 下端) / 2 の高さ
  const ink = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
  const line = (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2
  const dy = Math.round(((ink - line) / PX) * 1000) / 1000
  cache.set(k, dy)
  return dy
}

function* styleRules(rules: CSSRuleList): Generator<CSSStyleRule> {
  for (const r of rules) {
    if (r instanceof CSSStyleRule) yield r
    if ('cssRules' in r) yield* styleRules((r as CSSGroupingRule).cssRules)
  }
}

/** スタイルシートで記号（`content: "…"` の ::before）を描く規則に、その記号の --mark-dy を足す */
export function alignMarks(): void {
  cache.clear()
  const family = bodyFont()
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const r of styleRules(rules)) {
      if (!r.selectorText.includes('.editor') || !r.selectorText.includes('::before')) continue
      const m = /^"(.+)"$/.exec(r.style.getPropertyValue('content').trim())
      if (m) r.style.setProperty('--mark-dy', String(inkOffset(m[1], family)))
    }
  }
}
