// この文は何に乗っているか（ADR 0045）と、何がこの文に乗っているか（ADR 0048）。ADR 0045 は前提の組をたどり、
// 確立していない土台を分けて示す。表示の層だけ（正本に書かない）。
import { isTypical, normalityOf, proofKey, type Outline, type Sentence } from './model.ts'
import type { Refs } from './layout.ts'

/** sentences 配列ごとの ID→Sentence 索引キャッシュ（呼び出しごとの O(N) Map 生成を避ける） */
const byIdCache = new WeakMap<readonly Sentence[], { len: number; map: Map<string, Sentence> }>()
function sentenceMapOf(o: Outline): Map<string, Sentence> {
  const hit = byIdCache.get(o.sentences)
  if (hit && hit.len === o.sentences.length) return hit.map
  const map = new Map<string, Sentence>()
  for (const s of o.sentences) map.set(s.id, s)
  byIdCache.set(o.sentences, { len: o.sentences.length, map })
  return map
}

/** 済んだ証明が使った前提の絞り込み（キーは `"<ID>|"` または `"<ID>|<proofKey>"`）。不要な前提のない組は持たない */
export type Used = ReadonlyMap<string, string[]>

/**
 * たどる前提の組：済んだ証明が書いた組の一部しか使わないなら、その組は使った前提だけにする
 * （残りはその証明に要らない。ADR 0056・0057）。前提なしの証明なら、その組はなくなる
 */
export function traceGroups(froms: string[][], id: string, used?: Used): string[][] {
  const gs = froms.map((g) => {
    const u = used?.get(`${id}|`) ?? used?.get(`${id}|${proofKey(g)}`)
    return u && u.every((x) => g.includes(x)) ? u : g
  })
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
  /** 前提の組はあるが、循環だけで土台（根拠のない前提・定理）に到達しない */
  cyclic: boolean
  /**
   * 結論の前に出す前提の組の並び（定義は除く）。
   * 証明済みの経路があればその経路だけでたどった極小な組、なければすべての組をたどった組
   */
  basisGroups: string[][]
  /** 欄の前提（basisGroups のいずれかの組）から結論まで、途中もすべて Lean で証明済みの経路がある */
  proved: boolean
  /**
   * 形式化・証明が定義で使った文（ADR 0081）：この文の形式化・証明が仮定を通さずに直接使った文（名前・定義）だけ。
   * 定義の先の定義と、前提が使った定義はたどらない（ADR 0102）。前提としてたどった文は除く
   */
  defs: string[]
  /** 結論の前に出すもの（ADR 0080・0081）：定義で使う文、根拠のない前提（normal・assumed・unformal）の順 */
  basis: string[]
}

const MAX_BASIS_GROUPS = 8

/** 組の並びから重複を除き、minimize が true なら他の組を真に含む冗長な組（極小でない組）を除く */
function normalizeGroups(groups: string[][], minimize: boolean): string[][] {
  const uniq: string[][] = []
  for (const g of groups) {
    if (!uniq.some((h) => same(h, g))) uniq.push(g)
  }
  if (!minimize) return uniq.slice(0, MAX_BASIS_GROUPS)
  return uniq
    .filter((g) => !uniq.some((h) => h.length < g.length && h.every((x) => g.includes(x))))
    .slice(0, MAX_BASIS_GROUPS)
}

/**
 * 前提の組をたどって、未確立の葉（根拠のない前提）の組の並び（OR の中の AND）を作る。
 * groupsOf に証明済みの組だけを渡せば「すべて Lean で導き終えた経路」だけになる。循環した経路は捨てる。
 */
function expandBasisGroups(
  rootId: string,
  allGroupsOf: (id: string) => string[][],
  groupsOf: (id: string) => string[][],
  established: ReadonlySet<string>,
  minimize: boolean,
): string[][] {
  const rec = (cur: string, path: ReadonlySet<string>): string[][] => {
    if (path.has(cur)) return []
    if (cur !== rootId && established.has(cur)) return [[]]
    const all = allGroupsOf(cur)
    if (!all.length) return cur === rootId ? [] : [[cur]]
    const gs = groupsOf(cur)
    if (!gs.length) return []
    const nextPath = new Set(path)
    nextPath.add(cur)
    const out: string[][] = []
    for (const g of gs) {
      let acc: string[][] = [[]]
      for (const p of g) {
        const sub = rec(p, nextPath)
        if (!sub.length) {
          acc = []
          break
        }
        const next: string[][] = []
        for (const a of acc) {
          for (const b of sub) {
            const merged = [...a]
            for (const x of b) if (!merged.includes(x)) merged.push(x)
            if (!next.some((h) => same(h, merged))) next.push(merged)
            if (next.length >= MAX_BASIS_GROUPS) break
          }
          if (next.length >= MAX_BASIS_GROUPS) break
        }
        acc = next
      }
      out.push(...acc)
    }
    return normalizeGroups(out, minimize)
  }
  return rec(rootId, new Set()).filter((g) => g.length > 0)
}

/**
 * id から前提をたどる。established は確立した文、doneGroups は文ごとの証明済みの組（前提の並び）。
 * 循環してもたどり終わる。文書の順ではなく、近い順に並べる
 */
export function foundation(
  o: Outline,
  id: string,
  established: ReadonlySet<string>,
  doneGroups: (id: string) => string[][],
  used: Used = new Map(),
  refs: Refs = new Map(),
): Foundation {
  const byId = sentenceMapOf(o)
  const hasId = (x: string) => byId.has(x)
  const out: Foundation = {
    established: established.has(id),
    assumed: [],
    unformal: [],
    unproven: [],
    settled: [],
    typical: [],
    normal: [],
    alternatives: false,
    cyclic: false,
    basisGroups: [],
    proved: false,
    defs: [],
    basis: [],
  }
  if (out.established) return withDefs(out, id, [id], refs, hasId)
  const allGroupsOf = (cur: string): string[][] => {
    const s = byId.get(cur)
    if (!s) return []
    return traceGroups(s.froms, cur, used)
      .map((g) => g.filter((x) => byId.has(x)))
      .filter((g) => g.length)
  }
  const doneGroupsOf = (cur: string): string[][] =>
    doneGroups(cur)
      .map((g) => g.filter((x) => byId.has(x)))
      .filter((g) => g.length)

  const seen = new Set([id])
  const queue = [id]
  let rootHasGroup = false
  while (queue.length) {
    const cur = queue.shift()!
    const s = byId.get(cur)
    if (!s) continue
    if (cur !== id && isTypical(s)) out.typical.push(cur)
    if (cur !== id && established.has(cur)) {
      out.settled.push(cur)
      continue
    }
    const real = allGroupsOf(cur)
    if (cur === id && real.length) rootHasGroup = true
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
  if (rootHasGroup && !out.assumed.length && !out.unformal.length && !out.normal.length && !out.settled.length) {
    out.cyclic = true
  }
  if (rootHasGroup) {
    const provedGroups = expandBasisGroups(id, allGroupsOf, doneGroupsOf, established, true)
    if (provedGroups.length) {
      out.proved = true
      out.basisGroups = provedGroups
    } else {
      out.basisGroups = expandBasisGroups(id, allGroupsOf, allGroupsOf, established, false)
    }
  }
  return withDefs(out, id, [id, ...seen], refs, hasId)
}

/** この文が直接使った定義を defs に入れ、basis の頭に置く（ADR 0081・0102）。from はたどった文（前提の文は defs にしない） */
function withDefs(out: Foundation, id: string, from: string[], refs: Refs, has: (x: string) => boolean): Foundation {
  const seen = new Set(from)
  out.defs = [...new Set(refs.get(id) ?? [])].filter((r) => !seen.has(r) && has(r))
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
export function dependents(o: Outline, id: string, used: Used = new Map()): Dependents {
  const byId = sentenceMapOf(o)
  const groupsOf = new Map<string, string[][]>()
  for (const s of o.sentences) {
    const gs = traceGroups(s.froms, s.id, used)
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
 * 結論から論証の木を開いたときに読むもので、文を探すときは下げる（ADR 0109）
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

/** この文を定義で使っている文（ADR 0081）：形式化・証明がこの文を仮定を通さずに直接使う文だけ（その先はたどらない。ADR 0102）。文書の順 */
export function definedUsers(o: Outline, id: string, refs: Refs): string[] {
  return o.sentences.filter((s) => s.id !== id && (refs.get(s.id) ?? []).includes(id)).map((s) => s.id)
}
