// 文書（Outline）を変える操作。どれも新しい Outline を返す（元は変えない）。
// エディタの構造の操作（Enter・Tab・貼り付けなど）は、すべてここの関係の変更になる（ADR 0010）。
import { coversGroup, groupsRemove, proofKey, type ItemKind, type Outline, type Sentence } from './model.ts'
import { equivClasses, type Rel } from './layout.ts'

function cloneSentence(s: Sentence): Sentence {
  return {
    ...s,
    froms: s.froms.map((g) => [...g]),
    items: s.items.map((i) => ({ ...i })),
    proofs: { ...s.proofs },
    ...(s.relProofs ? { relProofs: { ...s.relProofs } } : {}),
  }
}

export function clone(o: Outline): Outline {
  return {
    ...o,
    header: o.header,
    rawAfter: { ...o.rawAfter },
    sentences: o.sentences.map(cloneSentence),
  }
}

/** sentences 配列ごとの ID 索引キャッシュ（ADR 0126）。要素数が変われば張り直す */
const sentenceIndexCache = new WeakMap<readonly Sentence[], { len: number; map: Map<string, Sentence> }>()

function indexOf(sentences: readonly Sentence[]): Map<string, Sentence> {
  const hit = sentenceIndexCache.get(sentences)
  if (hit && hit.len === sentences.length) return hit.map
  const map = new Map<string, Sentence>()
  for (const s of sentences) map.set(s.id, s)
  sentenceIndexCache.set(sentences, { len: sentences.length, map })
  return map
}

export function get(o: Outline, id: string): Sentence | undefined {
  return indexOf(o.sentences).get(id)
}

/** 文を足す。anchor の後ろ（before なら前）に置く。anchor がなければ末尾 */
export function addSentence(o: Outline, s: Sentence, anchor?: string | null, before = false): Outline {
  const sentences = o.sentences.slice()
  const i = anchor ? sentences.findIndex((x) => x.id === anchor) : -1
  if (i < 0) sentences.push(s)
  else sentences.splice(before ? i : i + 1, 0, s)
  return { ...o, sentences }
}

/** 文を消し、他の文の関係からも外す */
export function deleteSentence(o: Outline, id: string): Outline {
  const sentences: Sentence[] = []
  for (const s of o.sentences) {
    if (s.id === id) continue
    const hasFrom = s.froms.some((g) => g.includes(id))
    const hasItem = s.items.some((i) => i.id === id)
    if (!hasFrom && !hasItem) {
      sentences.push(s)
      continue
    }
    const copy = cloneSentence(s)
    if (hasFrom) copy.froms = groupsRemove(copy.froms, id)
    if (hasItem) copy.items = copy.items.filter((i) => i.id !== id)
    sentences.push(copy)
  }
  return { ...o, sentences }
}

export function update(o: Outline, id: string, f: (s: Sentence) => void): Outline {
  const idx = o.sentences.findIndex((x) => x.id === id)
  if (idx < 0) return o
  const copy = cloneSentence(o.sentences[idx])
  f(copy)
  const sentences = o.sentences.slice()
  sentences[idx] = copy
  return { ...o, sentences }
}

/** 文の順を変える：id を anchor の後ろへ */
export function moveAfter(o: Outline, id: string, anchor: string): Outline {
  if (id === anchor) return o
  const idx = o.sentences.findIndex((x) => x.id === id)
  if (idx < 0) return o
  const s = o.sentences[idx]
  const sentences = o.sentences.filter((x) => x.id !== id)
  const i = sentences.findIndex((x) => x.id === anchor)
  sentences.splice(i < 0 ? sentences.length : i + 1, 0, s)
  return { ...o, sentences }
}

/** 文の順を変える：id を anchor の前へ */
export function moveBefore(o: Outline, id: string, anchor: string): Outline {
  if (id === anchor) return o
  const idx = o.sentences.findIndex((x) => x.id === id)
  if (idx < 0) return o
  const s = o.sentences[idx]
  const sentences = o.sentences.filter((x) => x.id !== id)
  const i = sentences.findIndex((x) => x.id === anchor)
  sentences.splice(i < 0 ? 0 : i, 0, s)
  return { ...o, sentences }
}

/** どこかの文の子（前提・∋・+・•）になっているか */
export function isReferenced(o: Outline, id: string): boolean {
  return o.sentences.some((s) => s.froms.some((g) => g.includes(id)) || s.items.some((i) => i.id === id))
}

/** 親 parent から、関係 rel の子 child を外す（根なら何もしない） */
export function removeRel(o: Outline, parent: string | null, rel: Rel, child: string): Outline {
  if (!parent || rel.kind === 'root') return o
  // ⇔（同値類）：子を類から外す（類の文との1つだけの前提の組を両向きとも外す。ADR 0052）
  if (rel.kind === '⇔') return detachEquiv(o, child, equivClasses(o).get(child) ?? [])
  // 使った定義（ADR 0104）は Lean の結果なので、外せない（形式化・証明を変えると変わる）
  if (rel.kind === 'def') return o
  return update(o, parent, (p) => {
    if (rel.kind === 'premise') {
      const g = p.froms[rel.group]
      if (!g) return
      const ng = g.filter((x) => x !== child)
      p.froms = ng.length ? p.froms.map((h, i) => (i === rel.group ? ng : h)) : p.froms.filter((_, i) => i !== rel.group)
    } else {
      const i = p.items.findIndex((it) => it.kind === rel.kind && it.id === child)
      if (i >= 0) p.items.splice(i, 1)
    }
  })
}

/** 文 id を同値類（ADR 0051）から外す：id と類の文 members の間の、1つだけの前提の組を両向きとも外す */
export function detachEquiv(o: Outline, id: string, members: string[]): Outline {
  const drop = (x: string, ps: string[]) => (o: Outline) =>
    update(o, x, (s) => void (s.froms = s.froms.filter((g) => !(g.length === 1 && ps.includes(g[0])))))
  for (const m of members) if (m !== id) o = drop(m, [id])(o)
  return drop(id, members)(o)
}

/**
 * 親 parent に関係 rel の子 child を足す。anchor（同じ親の子）の前後に置く。
 * 前提の組の番号が組の数以上なら新しい組。同じ関係がすでにあれば何もしない。自分自身は子にしない
 */
export function addRel(
  o: Outline,
  parent: string | null,
  rel: Rel,
  child: string,
  anchor?: { id: string; after: boolean },
): Outline {
  if (!parent || rel.kind === 'root' || parent === child) return o
  // 使った定義の行（ADR 0104）の隣に書いた文は、その他の子にする
  if (rel.kind === 'def') rel = { kind: '•' }
  if (rel.kind === '⇔') {
    // 同値（ADR 0051）：互いに前提1つの組を足す
    const one = (x: string, p: string) => (o: Outline) =>
      update(o, x, (s) => void (s.froms.some((g) => g.length === 1 && g[0] === p) || s.froms.push([p])))
    return one(child, parent)(one(parent, child)(o))
  }
  return update(o, parent, (p) => {
    if (rel.kind === 'premise') {
      if (rel.group >= p.froms.length) {
        p.froms.push([child])
        return
      }
      const g = p.froms[rel.group].filter((x) => x !== child)
      const a = anchor ? g.indexOf(anchor.id) : -1
      if (a < 0) g.push(child)
      else g.splice(anchor!.after ? a + 1 : a, 0, child)
      p.froms[rel.group] = g
    } else {
      if (p.items.some((it) => it.kind === rel.kind && it.id === child)) return
      const item = { kind: rel.kind as ItemKind, id: child }
      const a = anchor ? p.items.findIndex((it) => it.id === anchor.id) : -1
      if (a >= 0) p.items.splice(anchor!.after ? a + 1 : a, 0, item)
      else if (anchor && !anchor.after) p.items.unshift(item)
      else if (anchor && p.froms.some((g) => g.includes(anchor.id))) p.items.unshift(item) // 前提の後ろ＝子の先頭
      else p.items.push(item)
    }
  })
}

/**
 * 親との関係をまとめて kind に変える（ADR 0032）。edges は上から順。根の行と、すでにその関係の行は変えない。
 * その他の子どうし（+・∋・•）は並びの場所のまま関係だけ変える。前提にするものは、親ごとに最後の組へ上から順に足す
 * （単体の切り替えと同じ）。前提から外すものは、その他の子の末尾へ上から順に足す
 */
export function setRels(
  o: Outline,
  edges: { parent: string | null; rel: Rel; child: string }[],
  kind: 'premise' | ItemKind,
): Outline {
  const todo = edges.filter((e) => e.parent && e.rel.kind !== 'root' && e.rel.kind !== kind)
  // 外す・その場で変える：前提の組の番号がずれないよう、下から
  for (const e of [...todo].reverse()) {
    // ⇔ の行は類から外してから、親との関係を足す（ADR 0052）
    if (kind !== 'premise' && e.rel.kind !== 'premise' && e.rel.kind !== '⇔' && e.rel.kind !== 'def') {
      o = update(o, e.parent!, (p) => {
        const i = p.items.findIndex((it) => it.kind === e.rel.kind && it.id === e.child)
        if (i < 0) return
        if (p.items.some((it) => it.kind === kind && it.id === e.child)) p.items.splice(i, 1)
        else p.items[i] = { kind, id: e.child }
      })
    } else o = removeRel(o, e.parent, e.rel, e.child)
  }
  // 足す：上から
  for (const e of todo) {
    if (kind === 'premise') {
      const p = get(o, e.parent!)
      if (!p) continue
      o = addRel(o, e.parent, { kind: 'premise', group: Math.max(p.froms.length - 1, 0) }, e.child)
    } else if (e.rel.kind === 'premise' || e.rel.kind === '⇔' || e.rel.kind === 'def') o = addRel(o, e.parent, { kind }, e.child)
  }
  return o
}

/**
 * 証明に不要な前提を組から外す（ADR 0059）。used は文 id の済んだ証明が使った前提。
 * groupKey を渡せばその組だけ、省けば used を含む書いた組すべてから使っていない前提を外し、
 * その他（•）の子にする（木から消さない。同じ親の子にすでにあれば足さない）。
 * 組が空になれば組を消す。組の証明は残った組へ移す
 */
export function dropUnusedPremises(
  o: Outline,
  id: string,
  used: string[] | ReadonlyMap<string, string[]>,
  groupKey?: string,
): Outline {
  return update(o, id, (s) => {
    const extras: string[] = []
    const froms: string[][] = []
    for (const g of s.froms) {
      const k = proofKey(g)
      const u = Array.isArray(used)
        ? groupKey == null || k === groupKey
          ? used
          : undefined
        : groupKey == null || k === groupKey
          ? used.get(`${id}|`) ?? used.get(`${id}|${k}`)
          : undefined
      const drop = u && coversGroup(u, g) ? g.filter((x) => !u.includes(x)) : []
      const ng = g.filter((x) => !drop.includes(x))
      if (drop.length && ng.length && s.proofs[k] != null && s.proofs[proofKey(ng)] == null) {
        s.proofs[proofKey(ng)] = s.proofs[k]
        delete s.proofs[k]
      } else if (drop.length && !ng.length) {
        delete s.proofs[k]
      }
      extras.push(...drop)
      if (ng.length) froms.push(ng)
    }
    s.froms = froms
    for (const x of extras)
      if (!froms.some((g) => g.includes(x)) && !s.items.some((it) => it.id === x)) s.items.push({ kind: '•', id: x })
  })
}

/** 文 s の書いた組のうち、済んだ証明に要らない前提（ADR 0058） */
export function unusedPremises(s: Sentence, used: ReadonlyMap<string, string[]> | string[] | undefined): string[] {
  if (!used) return []
  if (Array.isArray(used))
    return [...new Set(s.froms.flatMap((g) => (coversGroup(used, g) ? g.filter((x) => !used.includes(x)) : [])))]
  return [
    ...new Set(
      s.froms.flatMap((g) => {
        const u = used.get(`${s.id}|`) ?? used.get(`${s.id}|${proofKey(g)}`)
        return u && coversGroup(u, g) ? g.filter((x) => !u.includes(x)) : []
      }),
    ),
  ]
}

/** 文の出現（親とその関係）。親が null なら根 */
export type Placement = { id: string; parent: string | null; rel: Rel }

/**
 * 文たちを dest の子に置く（ADR 0078）。move なら今の場所（at の親との関係）から外して移し、ref なら今の場所に残して参照を足す。
 * 関係は今のものを引き継ぐ（前提・同値・根からは、その他にする。前提の組は移した先の論理を変えるので）。dest の子の末尾に足す
 */
export function placeUnder(o: Outline, at: Placement[], dest: string, mode: 'move' | 'ref'): Outline {
  if (mode === 'move') for (const p of [...at].reverse()) if (!(p.parent === dest)) o = removeRel(o, p.parent, p.rel, p.id)
  for (const p of at) {
    const kind: ItemKind = p.rel.kind === 'root' || p.rel.kind === 'premise' || p.rel.kind === '⇔' || p.rel.kind === 'def' ? '•' : p.rel.kind
    if (p.parent === dest && mode === 'move') continue
    o = addRel(o, dest, { kind }, p.id)
  }
  return o
}

/**
 * 順行の論証の中で、論理の流れに 1 段追加する（ADR 0142）。
 * parent の前提組 group にある afterId 以前を新しい文 newId の前提にし、parent の組ではそれらを newId に置き換える。
 * 例：E ⇐ [A, B, C] で C の後ろに X → X ⇐ [A, B, C], E ⇐ [X]（[A, B, C] ↓ X）。
 * B の後ろに X → X ⇐ [A, B], E ⇐ [X, C]（[A, B] ↓ X, C）。
 */
export function insertStepAfter(o: Outline, parent: string, group: number, afterId: string, newId: string): Outline {
  const p = get(o, parent)
  const g = p?.froms[group]
  if (!g) return o
  const i = g.indexOf(afterId)
  if (i < 0) return o
  const head = g.slice(0, i + 1)
  const tail = g.slice(i + 1)
  o = update(o, newId, (s) => {
    s.froms = [head]
  })
  return update(o, parent, (s) => {
    s.froms[group] = [newId, ...tail]
  })
}

/**
 * 順行の論証の中で、beforeId の直前に 1 段追加する（文の先頭で Enter。ADR 0142）。
 * - beforeId が順行鎖の step（上流組が直上に展開済み）なら、その上流組を newId に移して beforeId ⇐ [newId]
 * - beforeId が組の先頭で葉なら、beforeId ⇐ [newId]
 * - beforeId が組の 2 番目以降なら、beforeId より前を newId の前提にし [newId, beforeId, ...] にする
 */
export function insertStepBefore(o: Outline, parent: string, group: number, beforeId: string, newId: string, isStep: boolean): Outline {
  if (isStep) {
    const cur = get(o, beforeId)
    const up = cur?.froms[0]
    if (up?.length) {
      o = update(o, newId, (s) => {
        s.froms = [[...up]]
      })
      return update(o, beforeId, (s) => {
        s.froms[0] = [newId]
      })
    }
  }
  const p = get(o, parent)
  const g = p?.froms[group]
  if (!g) return o
  const i = g.indexOf(beforeId)
  if (i < 0) return o
  if (i === 0) {
    const cur = get(o, beforeId)
    if (cur && cur.froms.length === 0) {
      return update(o, beforeId, (s) => {
        s.froms = [[newId]]
      })
    }
    return addRel(o, parent, { kind: 'premise', group }, newId, { id: beforeId, after: false })
  }
  const head = g.slice(0, i)
  const tail = g.slice(i)
  o = update(o, newId, (s) => {
    s.froms = [head]
  })
  return update(o, parent, (s) => {
    s.froms[group] = [newId, ...tail]
  })
}

/**
 * 順行鎖の途中の step 行 id を下流 parent（組 group）から外し、id の前提組を下流へつなぎ直す（ADR 0142）。
 * 例：A ↓ B ↓ C（C ⇐ [B], B ⇐ [A]）から B を外す → C ⇐ [A], B.froms = []。
 * skipIds に含まれる文（一緒に移動・削除する文）は下流へつなぎ直さない。
 */
export function spliceOutChainStep(
  o: Outline,
  parent: string | null,
  group: number,
  id: string,
  skipIds: ReadonlySet<string> = new Set(),
): Outline {
  if (!parent) return o
  const cur = get(o, id)
  const up = cur && cur.froms.length === 1 ? cur.froms[0] : null
  if (!up) return removeRel(o, parent, { kind: 'premise', group }, id)
  const bridge = up.filter((x) => x !== parent && x !== id && !skipIds.has(x))
  o = update(o, id, (s) => {
    s.froms = []
  })
  return update(o, parent, (p) => {
    const g = p.froms[group]
    if (!g) return
    const i = g.indexOf(id)
    if (i < 0) return
    const rest = g.filter((x) => x !== id)
    const add = bridge.filter((x) => !rest.includes(x))
    const ng = [...g.slice(0, i), ...add, ...g.slice(i + 1)]
    p.froms = ng.length ? p.froms.map((h, gi) => (gi === group ? ng : h)) : p.froms.filter((_, gi) => gi !== group)
  })
}

/**
 * 順行鎖で連続する 2 つの単一ステップ（upId → downId）の順を入れ替える（⌥↑・⌥↓。ADR 0143）。
 * downId.froms = [[upId]], downParent.froms[group] = [downId, ...rest] を
 * downId.froms = up.froms, upId.froms = [[downId]], downParent.froms[group] = [upId, ...rest] にする。
 */
export function swapChainSteps(
  o: Outline,
  downParent: string,
  group: number,
  upId: string,
  downId: string,
): Outline {
  const up = get(o, upId)
  const down = get(o, downId)
  const dp = get(o, downParent)
  if (!up || !down || !dp) return o
  if (down.froms.length !== 1 || down.froms[0].length !== 1 || down.froms[0][0] !== upId) return o
  if (up.froms.length > 1) return o
  if (up.froms.some((g) => g.includes(downId) || g.includes(downParent))) return o
  const g = dp.froms[group]
  if (!g || !g.includes(downId)) return o
  const upFroms = up.froms.map((x) => [...x])
  o = update(o, downId, (s) => {
    s.froms = upFroms
  })
  o = update(o, upId, (s) => {
    s.froms = [[downId]]
  })
  return update(o, downParent, (s) => {
    const arr = s.froms[group]
    if (!arr) return
    const i = arr.indexOf(downId)
    if (i < 0) return
    const next = arr.filter((x) => x !== upId)
    const idx = next.indexOf(downId)
    if (idx >= 0) next[idx] = upId
    s.froms[group] = next
  })
}

/**
 * 順行鎖の step 行（downId）とその直前・直後の並列前提（memberId）を境界をまたいで 1 行動かす（⌥↑・⌥↓。ADR 0143）。
 * - dir = 'down'：memberId を downId.froms[0] の末尾から外し、downParent.froms[group] の downId の直後へ移す
 * - dir = 'up'  ：memberId を downParent.froms[group] から外し、downId.froms[0] の末尾へ移す
 */
export function movePremiseAcrossStep(
  o: Outline,
  downParent: string,
  group: number,
  downId: string,
  memberId: string,
  dir: 'down' | 'up',
): Outline {
  const down = get(o, downId)
  const dp = get(o, downParent)
  if (!down || !dp || downId === memberId || downParent === memberId) return o
  const dg = dp.froms[group]
  if (!dg || !dg.includes(downId)) return o
  if (dir === 'down') {
    if (down.froms.length !== 1 || down.froms[0].length < 2 || down.froms[0][down.froms[0].length - 1] !== memberId) return o
    o = update(o, downId, (s) => {
      s.froms[0] = s.froms[0].slice(0, -1)
    })
    return update(o, downParent, (s) => {
      const arr = s.froms[group].filter((x) => x !== memberId)
      const i = arr.indexOf(downId)
      if (i >= 0) arr.splice(i + 1, 0, memberId)
      s.froms[group] = arr
    })
  }
  if (down.froms.length !== 1 || down.froms[0].length < 1) return o
  if (!dg.includes(memberId)) return o
  o = update(o, downParent, (s) => {
    s.froms[group] = s.froms[group].filter((x) => x !== memberId)
  })
  return update(o, downId, (s) => {
    if (!s.froms[0].includes(memberId)) s.froms[0] = [...s.froms[0], memberId]
  })
}
