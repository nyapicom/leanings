// この文は何に乗っているか（ADR 0045）：前提の組（書いた組と、証明が使った組）をたどり、
// 確立していない土台を分けて示す。表示の層だけ（正本に書かない）。
import type { Outline } from './model.ts'
import type { Derived } from './layout.ts'

export interface Foundation {
  /** 文そのものが確立している（条件なしで言える） */
  established: boolean
  /** 根拠のない前提のうち、形式化したもの（仮定として置いている） */
  assumed: string[]
  /** 根拠のない前提のうち、形式化していないもの */
  unformal: string[]
  /** 組はあるが、どの組も Lean で証明していない文（書き手が引き受けた導き。⇐） */
  unproven: string[]
  /** たどった先で確立していた文（ここで止まる） */
  settled: string[]
  /** たどった文のどこかに組が複数ある（どれか1つの組が成り立てばよいので、すべてが要るとは限らない） */
  alternatives: boolean
}

/**
 * id から前提をたどる。established は確立した文、doneGroups は文ごとの証明済みの組（前提の並び）。
 * 循環してもたどり終わる。文書の順ではなく、近い順に並べる
 */
export function foundation(
  o: Outline,
  id: string,
  derived: Derived,
  established: ReadonlySet<string>,
  doneGroups: (id: string) => string[][],
): Foundation {
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const out: Foundation = { established: established.has(id), assumed: [], unformal: [], unproven: [], settled: [], alternatives: false }
  if (out.established) return out
  const seen = new Set([id])
  const queue = [id]
  while (queue.length) {
    const cur = queue.shift()!
    const s = byId.get(cur)
    if (!s) continue
    if (cur !== id && established.has(cur)) {
      out.settled.push(cur)
      continue
    }
    const used = derived.get(cur)
    const groups = [...s.froms, ...(used && used.length && !s.froms.some((g) => same(g, used)) ? [used] : [])].map((g) => g.filter((x) => byId.has(x)))
    const real = groups.filter((g) => g.length)
    if (!real.length) {
      // 前提のない文：根拠のない前提（調べる文そのものは除く）
      if (cur !== id) (s.formal?.trim() ? out.assumed : out.unformal).push(cur)
      continue
    }
    if (real.length > 1) out.alternatives = true
    if (!doneGroups(cur).length) out.unproven.push(cur)
    for (const g of real)
      for (const p of g)
        if (!seen.has(p)) {
          seen.add(p)
          queue.push(p)
        }
  }
  return out
}

function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x))
}
