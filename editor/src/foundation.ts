// この文は何に乗っているか（ADR 0045）と、何がこの文に乗っているか（ADR 0048）。ADR 0045 は前提の組（書いた組と、証明が使った組）をたどり、
// 確立していない土台を分けて示す。表示の層だけ（正本に書かない）。
import { isTypical, normalityOf, type Outline } from './model.ts'
import type { Derived } from './layout.ts'

/** 文ごとの、済んだ証明（ADR 0019）が使った前提（前提なしの証明は空の並び）。証明のない文は持たない */
export type Used = ReadonlyMap<string, string[]>

/**
 * たどる前提の組：書いた組と、証明が使った組。済んだ証明が書いた組の一部しか使わないなら、その組は使った前提だけにする
 * （残りはその証明に要らない。ADR 0056・0057）。前提なしの証明なら、その組はなくなる
 */
export function traceGroups(froms: string[][], derived: string[] | undefined, used: string[] | undefined): string[][] {
  const gs = froms.map((g) => (used && used.every((x) => g.includes(x)) ? used : g))
  const extra = used ?? derived
  if (extra && extra.length && !gs.some((g) => same(g, extra))) gs.push(extra)
  return gs.filter((g, i) => gs.findIndex((h) => same(h, g)) === i)
}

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
  /** たどった前提のうち、限定（∖）を持つ文（典型的にしか言えない。例外に当たると上も言えない。ADR 0049） */
  typical: string[]
  /** 根拠のない前提のうち、典型性の仮定（「t は X の例外でない」。証明できず、書き手が引き受ける。ADR 0076） */
  normal: string[]
  /** たどった文のどこかに組が複数ある（どれか1つの組が成り立てばよいので、すべてが要るとは限らない） */
  alternatives: boolean
  /**
   * 形式化・証明が定義で使った文（ADR 0081）：この文と、たどった前提が仮定を通さずに使った文（名前・定義）と、その先の定義。
   * 前提としてたどった文は除く。近い順
   */
  defs: string[]
  /** 結論の前に出すもの（ADR 0080・0081）：定義で使う文、根拠のない前提（normal・assumed・unformal）の順 */
  basis: string[]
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
  used: Used = new Map(),
  refs: Derived = new Map(),
): Foundation {
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const out: Foundation = { established: established.has(id), assumed: [], unformal: [], unproven: [], settled: [], typical: [], normal: [], alternatives: false, defs: [], basis: [] }
  if (out.established) return withDefs(out, id, [id], refs, byIdHas(o))
  const seen = new Set([id])
  const queue = [id]
  while (queue.length) {
    const cur = queue.shift()!
    const s = byId.get(cur)
    if (!s) continue
    if (cur !== id && isTypical(s)) out.typical.push(cur)
    if (cur !== id && established.has(cur)) {
      out.settled.push(cur)
      continue
    }
    const groups = traceGroups(s.froms, derived.get(cur), used.get(cur)).map((g) => g.filter((x) => byId.has(x)))
    const real = groups.filter((g) => g.length)
    if (!real.length) {
      // 前提のない文：根拠のない前提（調べる文そのものは除く）
      if (cur !== id) {
        ;(normalityOf(s).length ? out.normal : s.formal?.trim() ? out.assumed : out.unformal).push(cur)
        out.basis.push(cur)
      }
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
  return withDefs(out, id, [id, ...seen], refs, byIdHas(o))
}

const byIdHas = (o: Outline) => {
  const ids = new Set(o.sentences.map((s) => s.id))
  return (x: string) => ids.has(x)
}

/** 定義で使った文をたどって defs に入れ、basis の頭に置く（ADR 0081）。from はたどった文（前提の文は defs にしない） */
function withDefs(out: Foundation, id: string, from: string[], refs: Derived, has: (x: string) => boolean): Foundation {
  const seen = new Set(from)
  const queue = [...from]
  while (queue.length)
    for (const r of refs.get(queue.shift()!) ?? [])
      if (!seen.has(r) && r !== id && has(r)) {
        seen.add(r)
        out.defs.push(r)
        queue.push(r)
      }
  out.basis = [...out.defs, ...out.basis]
  return out
}

function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x))
}

export interface Dependents {
  /** この文が崩れると、どの組も成り立たなくなる文（崩れが伝わる順。⊢ の主張を含む） */
  fallen: string[]
  /** 崩れた文を前提に含む組はあるが、別の組で残る文 */
  shaken: string[]
  /** 崩れた文を裏付け（+）に持つ文（裏付けは導かないので、崩れはそこで止まる） */
  lessSupport: string[]
}

/**
 * この文が崩れたら何が倒れるか（ADR 0048。ADR 0045 の逆向き）。前提の組（書いた組と、証明が使った組）を
 * 逆にたどり、すべての組に崩れた文を含む文を「倒れる」とする。表示の層だけ
 */
export function dependents(o: Outline, id: string, derived: Derived, used: Used = new Map()): Dependents {
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const groupsOf = new Map<string, string[][]>()
  for (const s of o.sentences) {
    const gs = traceGroups(s.froms, derived.get(s.id), used.get(s.id))
      .map((g) => g.filter((x) => byId.has(x) && x !== s.id))
      .filter((g) => g.length)
    if (gs.length) groupsOf.set(s.id, gs)
  }
  const down = new Set([id])
  const fallen: string[] = []
  // 1回りで新しく倒れた文を足す。前の回りで倒れた文から近い順になる
  for (let changed = true; changed; ) {
    changed = false
    const round: string[] = []
    for (const [x, gs] of groupsOf)
      if (!down.has(x) && gs.every((g) => g.some((p) => down.has(p)))) round.push(x)
    for (const x of round) {
      down.add(x)
      fallen.push(x)
      changed = true
    }
  }
  const shaken = [...groupsOf].filter(([x, gs]) => !down.has(x) && gs.some((g) => g.some((p) => down.has(p)))).map(([x]) => x)
  const lessSupport = o.sentences.filter((s) => !down.has(s.id) && s.items.some((i) => i.kind === '+' && down.has(i.id))).map((s) => s.id)
  return { fallen, shaken, lessSupport }
}

/**
 * 論証の途中の文（ADR 0080）：自分の前提の組を持ち、ほかの文の前提としてだけ使われている文（その他・例などの子でも根でもない）。
 * 結論から論証の木を開いたときに読むもので、文を探す対象から外す
 */
export function argumentSteps(o: Outline): Set<string> {
  const asPremise = new Set<string>()
  const elsewhere = new Set<string>()
  for (const s of o.sentences) {
    for (const g of s.froms) for (const p of g) asPremise.add(p)
    for (const i of s.items) elsewhere.add(i.id)
  }
  return new Set(o.sentences.filter((s) => s.froms.some((g) => g.length) && asPremise.has(s.id) && !elsewhere.has(s.id)).map((s) => s.id))
}

/** この文を定義で使っている文（ADR 0081）：形式化・証明がこの文を仮定を通さずに使う文と、さらにそれを使う文。近い順 */
export function definedUsers(o: Outline, id: string, refs: Derived): string[] {
  const ids = new Set(o.sentences.map((s) => s.id))
  const out: string[] = []
  const seen = new Set([id])
  const queue = [id]
  while (queue.length) {
    const cur = queue.shift()!
    for (const [x, rs] of refs)
      if (!seen.has(x) && ids.has(x) && rs.includes(cur)) {
        seen.add(x)
        out.push(x)
        queue.push(x)
      }
  }
  return out
}
