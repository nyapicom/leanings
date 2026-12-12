// コマンドパレット（ADR 0022）の絞り込み

/** 部分列で合うか（大文字小文字は区別しない）。合えば点数（小さいほど良い）、合わなければ null */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase().replace(/\s+/g, '')
  const t = text.toLowerCase()
  if (!q) return 0
  const at = t.indexOf(q)
  if (at >= 0) return at // 続けて含むものを先に
  let i = 0
  let gaps = 0
  let last = -1
  for (let j = 0; j < t.length && i < q.length; j++) {
    if (t[j] === q[i]) {
      if (last >= 0) gaps += j - last - 1
      last = j
      i++
    }
  }
  return i === q.length ? 1000 + gaps : null
}
