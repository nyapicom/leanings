// Mathlib を取ってくる進み具合の表示（ADR 0071）。
import { T } from './i18n/index.ts'

/** Mathlib を取ってくる進み具合（Rust の mathlib::Progress。ADR 0071） */
export interface MathlibProgress {
  phase: 'start' | 'clone' | 'build' | 'download' | 'decompress'
  done: number
  total: number
  detail: string
}

/** 進み具合の文言（分かれば割合も） */
export function mathlibProgressText(p: MathlibProgress): string {
  const label = T.app.mathlibPhase[p.phase](p.detail)
  return p.total ? T.app.mathlibRatio(label, p.done, p.total, Math.floor((100 * p.done) / p.total)) : label
}

/**
 * 存在しない Mathlib のモジュール名に対して、取ってきた一覧から近い候補を上位 limit 件返す（ADR 0113）。
 * リファクタリングで分割された子モジュール（例：`Mathlib.Data.Nat.Prime` → `…Prime.Basic`）や親・同じ語のモジュールを優先する
 */
export function suggestMathlibModules(name: string, available: readonly string[], limit = 6): string[] {
  const want = name.split('.').slice(1).map((s) => s.toLowerCase())
  if (!want.length) return []
  const last = want[want.length - 1]
  const scored: { mod: string; score: number }[] = []
  for (const mod of available) {
    if (mod === 'Mathlib') continue
    let score = 0
    const segs = mod.split('.').slice(1).map((s) => s.toLowerCase())
    if (mod.startsWith(name + '.')) {
      const extra = segs.length - want.length
      score += 1000 - extra * 10
      const tail = segs[segs.length - 1]
      if (tail === 'basic') score += 25
      else if (tail === 'defs') score += 20
    } else if (name.startsWith(mod + '.')) {
      score += 800 - (want.length - segs.length) * 10
    }
    let common = 0
    while (common < want.length && common < segs.length && want[common] === segs[common]) common++
    score += common * 60
    for (const w of want) {
      const isLast = w === last
      if (segs.includes(w)) score += isLast ? 200 : 80
      else if (w.length >= 3 && segs.some((s) => s.includes(w) || (s.length >= 3 && w.includes(s)))) score += isLast ? 70 : 30
    }
    if (score > 0) scored.push({ mod, score })
  }
  scored.sort((a, b) => b.score - a.score || a.mod.length - b.mod.length || (a.mod < b.mod ? -1 : 1))
  return scored.slice(0, limit).map((x) => x.mod)
}
