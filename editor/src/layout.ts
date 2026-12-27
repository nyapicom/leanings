// 配置：文と関係から、表示する木を作る（ADR 0010）。
// - 骨格は → だけで作る（前提 P は結論 X の下）。→ の強連結成分（同値類）を1つにまとめた DAG の
//   極大を根にする。ただし ∋・+・• でどこかの子になっている文は根にしない。
// - ∋（集合 → 元）・+（一般法則 → 裏付け）・•（親 → 子）は親の下に描く。
// - 同じ文が何度出てきても、展開するのは最初の1度だけ（深さ優先・根はファイルの順）。
//   2回目以降の出現も、open に鍵があればその場で1段展開する（中の文はさらに開くまで畳む）。
// - 支え（前提 ∵ と裏付け +）は、shown を渡せば最初は畳む。shown に鍵のある出現だけ支えを出す（ADR 0035）。
//   畳んだ支えの文は「出た」ことに数えないので、ほかの場所で最初に出たところで展開する。
// - どの根からもたどれない文（関係が循環している）は根に出し、警告する。
// - ∋・+ の親が子から（→ で）導かれるなら、論理的におかしいので警告する（同値類の中を含む）。
// - focus を渡せば、その文だけを根にして、その下だけを作る（ズーム。ADR 0038）。
// - 同値類（前提が1つだけの組でたどって互いに導ける文。ADR 0051）は、類の文の出現の下に ⇔ でほかの文をまとめる。
//   類の中の1つだけの前提の組は、⇔ に含まれるので描かない。⇔ の行の下には ⇔ を出さない。
import { T } from './i18n/index.ts'
import { isRelationKind, proofKey, type ItemKind, type Outline, type Sentence } from './model.ts'

/** def：形式化・証明が直接使った定義（ADR 0104）。Lean の結果から求める表示だけの子で、支えと同じく畳む */
export type Rel = { kind: 'root' } | { kind: 'premise'; group: number } | { kind: ItemKind } | { kind: '⇔' } | { kind: 'def' }

export interface Occ {
  /** 出現を区別する鍵（根からの道） */
  key: string
  id: string
  parent: string | null
  rel: Rel
  /** 子を展開しているか（最初の出現と、開いた2回目以降の出現） */
  expanded: boolean
  /** 2回目以降の出現を開いている（open に鍵がある） */
  opened?: boolean
  /** 開いた出現の中の出現（最初の出現にある関係の写し） */
  mirror?: boolean
  /** 子を持つか（展開していなくても） */
  hasChildren: boolean
  /** 支え（∵・+）を畳んでいるときの数（ADR 0035） */
  folded?: { premise: number; plus: number; def: number }
  /** 支えを畳めるのに、出している（ADR 0035） */
  supportsShown?: boolean
  /** 一般の子（支え以外）を書き手が畳んでいる（ADR 0120） */
  userCollapsed?: boolean
  /** 書き手が畳んだ一般の子の数（直下の子） */
  foldedChildren?: number
  /** 一般の子を展開していて、畳める（ADR 0120） */
  canCollapse?: boolean
  children: Occ[]
  /** 前提の組の最初・最後 */
  gstart?: boolean
  gend?: boolean
  /** 前提の組の鍵（`<結論>|<proofKey>`。証明済みの表示に使う） */
  gkey?: string
  /** 順行展開された論証の鎖の中での役割（ADR 0142）：top=先頭・mid=並列前提・step=前段から導かれた文 */
  chain?: 'top' | 'mid' | 'step'
  /** 順行の鎖の最後の行 */
  chainEnd?: boolean
  /** chain === 'step' のとき、この文を導いた直前ステップの前提組の鍵（↓ の矢頭の色分けに使う） */
  stepGkey?: string
}

export interface Layout {
  roots: Occ[]
  warnings: string[]
  /** 文ごとの出現の鍵（表示の順。開いた出現の中の写しは数えない） */
  occurrences: Map<string, string[]>
  /** 同値類（ADR 0051）。文の ID → 類の文 */
  equiv: Map<string, string[]>
}

/** 支え（前提と裏付け）と、使った定義（ADR 0104）か：畳むもの（ADR 0035） */
export function isSupport(r: Rel): boolean {
  return r.kind === 'premise' || r.kind === '+' || r.kind === 'def'
}

export function relKey(r: Rel): string {
  return r.kind === 'premise' ? `∵${r.group}` : r.kind
}

/** 定義で使った文のマップ（文の ID → 使った文の ID）。Lean の結果（表示の層） */
export type Refs = ReadonlyMap<string, string[]>

type Child = { id: string; rel: Rel; gstart?: boolean; gend?: boolean; gkey?: string }

/** 子の一覧（前提の組の順 → 前提以外の子を書いた順） */
export function childrenOf(s: Sentence, exists: (id: string) => boolean): Child[] {
  const out: Child[] = []
  const group = (g: string[], gi: number) => {
    const members = g.filter(exists)
    members.forEach((p, i) =>
      out.push({
        id: p,
        rel: { kind: 'premise', group: gi },
        gstart: i === 0,
        gend: i === members.length - 1,
        gkey: `${s.id}|${proofKey(g)}`,
      }),
    )
  }
  s.froms.forEach((g, gi) => group(g, gi))
  for (const it of s.items) if (exists(it.id)) out.push({ id: it.id, rel: { kind: it.kind } })
  return out
}

/**
 * 同値類（ADR 0051）：前提が1つだけの組の → の強連結成分のうち、2つ以上の文を持つもの。
 * 文の ID → 類の文（ファイルの順）
 */
export function equivClasses(o: Outline): Map<string, string[]> {
  const ids = new Set(o.sentences.map((s) => s.id))
  const up = new Map<string, Set<string>>() // P → X（X ⇐ P）
  const add = (p: string, x: string) => {
    if (ids.has(p) && p !== x) up.set(p, (up.get(p) ?? new Set()).add(x))
  }
  for (const s of o.sentences) for (const g of s.froms) if (g.length === 1) add(g[0], s.id)
  // 強連結成分（Tarjan）
  let index = 0
  const idx = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const on = new Set<string>()
  const comps: string[][] = []
  const visit = (v: string) => {
    idx.set(v, index)
    low.set(v, index)
    index++
    stack.push(v)
    on.add(v)
    for (const w of up.get(v) ?? []) {
      if (!idx.has(w)) {
        visit(w)
        low.set(v, Math.min(low.get(v)!, low.get(w)!))
      } else if (on.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!))
    }
    if (low.get(v) === idx.get(v)) {
      const c: string[] = []
      let w: string
      do {
        w = stack.pop()!
        on.delete(w)
        c.push(w)
      } while (w !== v)
      if (c.length > 1) comps.push(c)
    }
  }
  for (const s of o.sentences) if (!idx.has(s.id)) visit(s.id)
  const order = new Map(o.sentences.map((s, i) => [s.id, i]))
  const out = new Map<string, string[]>()
  for (const c of comps) {
    c.sort((a, b) => order.get(a)! - order.get(b)!)
    for (const id of c) out.set(id, c)
  }
  return out
}

/**
 * 同値が証明済みの文（ADR 0053）：類の中の前提1つの組のうち証明済みのもの（done の鍵 `<結論>|<前提>`）だけで、
 * 類がつながっている（互いにたどれる）。正しい（確立。ADR 0020）かとは別
 */
export function provedEquiv(classes: ReadonlyMap<string, string[]>, done: ReadonlySet<string>): Set<string> {
  const out = new Set<string>()
  for (const cls of new Set(classes.values())) {
    const reach = (fwd: boolean) => {
      const seen = new Set([cls[0]])
      const st = [cls[0]]
      while (st.length) {
        const v = st.pop()!
        for (const w of cls)
          if (!seen.has(w) && done.has(fwd ? `${w}|${proofKey([v])}` : `${v}|${proofKey([w])}`)) {
            seen.add(w)
            st.push(w)
          }
      }
      return seen.size === cls.length
    }
    if (reach(true) && reach(false)) cls.forEach((id) => out.add(id))
  }
  return out
}

/**
 * hidden：切り取り中（⌘X）の文。親のなくなったものは根に出さず、その子孫も（ほかで出なければ）出さない
 * open：その場で展開する2回目以降の出現の鍵
 * shown：支え（∵・+）を出す出現の鍵。渡さなければ支えをすべて出す。渡せば、ほかの出現の支えは畳む（ADR 0035）。
 *   その場で開いた2回目以降の出現は、その段の支えを出す
 * focus：ズームしている文（ADR 0038）。その文だけを根にする（ほかの文は出さない）
 */
export function layout(
  o: Outline,
  hidden?: ReadonlySet<string>,
  open?: ReadonlySet<string>,
  shown?: ReadonlySet<string>,
  focus?: string | null,
  refs?: Refs,
  collapsed?: ReadonlySet<string>,
): Layout {
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const order = new Map(o.sentences.map((s, i) => [s.id, i]))
  const exists = (id: string) => byId.has(id)
  const name = (id: string) => {
    const t = byId.get(id)?.text ?? id
    return t.length > 20 ? t.slice(0, 20) + '…' : t
  }
  // → の辺：前提 P → 結論 X
  const up = new Map<string, string[]>() // P → [X]
  const addUp = (p: string, x: string) => {
    if (exists(p) && !up.get(p)?.includes(x)) up.set(p, [...(up.get(p) ?? []), x])
  }
  for (const s of o.sentences) for (const g of s.froms) for (const p of g) addUp(p, s.id)
  const itemChild = new Set<string>()
  for (const s of o.sentences) for (const it of s.items) if (exists(it.id)) itemChild.add(it.id)

  // 強連結成分（Tarjan）
  const comp = new Map<string, number>()
  {
    let index = 0
    let c = 0
    const idx = new Map<string, number>()
    const low = new Map<string, number>()
    const stack: string[] = []
    const on = new Set<string>()
    const visit = (v: string) => {
      idx.set(v, index)
      low.set(v, index)
      index++
      stack.push(v)
      on.add(v)
      for (const w of up.get(v) ?? []) {
        if (!idx.has(w)) {
          visit(w)
          low.set(v, Math.min(low.get(v)!, low.get(w)!))
        } else if (on.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!))
      }
      if (low.get(v) === idx.get(v)) {
        let w: string
        do {
          w = stack.pop()!
          on.delete(w)
          comp.set(w, c)
        } while (w !== v)
        c++
      }
    }
    for (const s of o.sentences) if (!idx.has(s.id)) visit(s.id)
  }
  // 同値類から外へ出る辺がなければ極大
  const notMaximal = new Set<number>()
  for (const [p, xs] of up) for (const x of xs) if (comp.get(x) !== comp.get(p)) notMaximal.add(comp.get(p)!)
  const maximal = (id: string) => !notMaximal.has(comp.get(id)!)

  // 根：→ の極大で、∋・+・• の子でない文。同値類からは1つ（ファイルで最初の文）
  const zoom = !!focus && exists(focus)
  const rootIds: string[] = zoom ? [focus!] : []
  const usedComp = new Set<number>()
  // 類のどれかが ∋・+・• の子なら、類はそこに出る（ほかの文を根にしない）
  const itemComp = new Set([...itemChild].map((id) => comp.get(id)!))
  for (const s of zoom ? [] : o.sentences) {
    if (!maximal(s.id) || itemComp.has(comp.get(s.id)!)) continue
    const c = comp.get(s.id)!
    if (usedComp.has(c)) continue
    usedComp.add(c)
    rootIds.push(s.id)
  }

  // 子の一覧に同値類（ADR 0051）を当てる：類の中の1つだけの前提の組を除き、⇔ の行でない出現には類のほかの文を ⇔ で先頭に
  const eq = equivClasses(o)
  /** 同値類内の1要素前提組を除いた、実効的な前提組の一覧 */
  const effFroms = (id: string): { group: number; members: string[] }[] => {
    const s = byId.get(id)
    if (!s) return []
    const cls = eq.get(id)
    const out: { group: number; members: string[] }[] = []
    s.froms.forEach((g, gi) => {
      const members = g.filter(exists)
      if (!members.length) return
      if (cls && members.length === 1 && cls.includes(members[0])) return
      out.push({ group: gi, members })
    })
    return out
  }
  const kidsOf = (id: string, rel: Rel): Child[] => {
    const written = childrenOf(byId.get(id)!, exists)
    // 使った定義（ADR 0104）：直接の子（書いた関係）でないものを先頭に
    const have = new Set(written.map((k) => k.id))
    const defs = [...new Set(refs?.get(id) ?? [])].filter((x) => x !== id && exists(x) && !have.has(x))
    const base = [...defs.map((x): Child => ({ id: x, rel: { kind: 'def' } })), ...written]
    const cls = eq.get(id)
    if (!cls) return base
    const rest = base.filter((k) => !(k.rel.kind === 'premise' && k.gstart && k.gend && cls.includes(k.id)))
    if (rel.kind === '⇔') return rest
    return [...cls.filter((m) => m !== id).map((m): Child => ({ id: m, rel: { kind: '⇔' } })), ...rest]
  }

  type ChainStep = { conclusion: string; group: number; members: string[]; gkey: string; depth: number }
  /**
   * 枝分かれがない範囲を限界までさかのぼり、順行（上流 → 下流）のステップ列を作る（ADR 0142）。
   * 組の先頭要素だけが実効的な前提組を 1 つ持ち、2 番目以降に前提を持つ要素がない（かつ未訪問・非循環）なら鎖を伸ばす。
   */
  const collectChain = (
    parentId: string,
    groupIdx: number,
    members: string[],
    ancestors: ReadonlySet<string>,
  ): { steps: ChainStep[]; expandedGroup: Map<string, number> } => {
    const steps: ChainStep[] = []
    const expandedGroup = new Map<string, number>()
    const localSeen = new Set<string>([...ancestors, parentId])
    let curConclusion = parentId
    let curGroup = groupIdx
    let curMembers = members
    let depth = 0
    while (true) {
      steps.push({
        conclusion: curConclusion,
        group: curGroup,
        members: curMembers,
        gkey: `${curConclusion}|${proofKey(curMembers)}`,
        depth,
      })
      const head = curMembers[0]
      if (!head || visited.has(head) || localSeen.has(head)) break
      if (curMembers.slice(1).some((m) => effFroms(m).length > 0)) break
      const hf = effFroms(head)
      if (hf.length !== 1) break
      const next = hf[0]
      if (next.members.some((m) => m === head || localSeen.has(m))) break
      localSeen.add(head)
      expandedGroup.set(head, next.group)
      curConclusion = head
      curGroup = next.group
      curMembers = next.members
      depth++
    }
    steps.reverse()
    return { steps, expandedGroup }
  }

  const visited = new Set<string>()
  const occurrences = new Map<string, string[]>()
  const build = (
    id: string,
    parent: string | null,
    rel: Rel,
    prefix: string,
    extra: {
      gstart?: boolean
      gend?: boolean
      gkey?: string
      chain?: 'top' | 'mid' | 'step'
      chainEnd?: boolean
      stepGkey?: string
      keyOverride?: string
    } = {},
    mirror = false,
    skipPremiseGroup?: number,
    ancestors: ReadonlySet<string> = new Set(),
  ): Occ => {
    const { keyOverride, ...occExtra } = extra
    const key = keyOverride ?? `${prefix}/${relKey(rel)}:${id}`
    if (!mirror) occurrences.set(id, [...(occurrences.get(id) ?? []), key])
    const first = !visited.has(id)
    const rawKids = kidsOf(id, rel)
    const kids =
      first && skipPremiseGroup !== undefined
        ? rawKids.filter((k) => !(k.rel.kind === 'premise' && k.rel.group === skipPremiseGroup))
        : rawKids
    visited.add(id)
    const opened = !first && kids.length > 0 && !!open?.has(key)
    const expanded = first || opened
    const sup = kids.filter((k) => isSupport(k.rel))
    const nonSup = kids.filter((k) => !isSupport(k.rel))
    // ズームの根自体は畳まない（全体が空になるのを防ぐ。ADR 0120）
    const canUserCollapse = first && !opened && !(zoom && parent === null) && nonSup.length > 0
    const userCollapsed = canUserCollapse && !!collapsed?.has(key)
    const foldable = !!shown && expanded && !opened && sup.length > 0
    const fold = foldable && (userCollapsed || !shown.has(key))
    const visible = userCollapsed ? [] : fold ? nonSup : kids
    const count = (f: (k: Child) => boolean) => new Set(sup.filter(f).map((k) => k.id)).size
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(id)
    const builtChildren: Occ[] = []
    if (expanded && !userCollapsed) {
      let i = 0
      while (i < visible.length) {
        const k = visible[i]
        if (!opened && !mirror && k.rel.kind === 'premise') {
          const g = k.rel.group
          const groupKids: Child[] = []
          while (i < visible.length) {
            const vr = visible[i].rel
            if (vr.kind !== 'premise' || vr.group !== g) break
            groupKids.push(visible[i++])
          }
          const { steps, expandedGroup } = collectChain(
            id,
            g,
            groupKids.map((x) => x.id),
            nextAncestors,
          )
          if (steps.length > 1) {
            steps.forEach((st, si) => {
              st.members.forEach((m, mi) => {
                const isTop = si === 0 && mi === 0
                const isStep = si > 0 && mi === 0
                const isEnd = si === steps.length - 1 && mi === st.members.length - 1
                const chain: 'top' | 'mid' | 'step' = isTop ? 'top' : isStep ? 'step' : 'mid'
                const stepGkey = isStep ? steps[si - 1].gkey : undefined
                const stepKey = st.depth === 0 ? `${key}/∵${g}:${m}` : `${key}/∵${g}.${st.depth}:${m}`
                builtChildren.push(
                  build(
                    m,
                    st.conclusion,
                    { kind: 'premise', group: st.group },
                    key,
                    {
                      gstart: isTop,
                      gend: isEnd,
                      gkey: st.gkey,
                      chain,
                      ...(isEnd ? { chainEnd: true } : {}),
                      ...(stepGkey ? { stepGkey } : {}),
                      keyOverride: stepKey,
                    },
                    false,
                    expandedGroup.get(m),
                    nextAncestors,
                  ),
                )
              })
            })
          } else {
            for (const gk of groupKids) builtChildren.push(build(gk.id, id, gk.rel, key, gk, false, undefined, nextAncestors))
          }
        } else {
          builtChildren.push(build(k.id, id, k.rel, key, k, mirror || opened, undefined, nextAncestors))
          i++
        }
      }
    }
    return {
      key,
      id,
      parent,
      rel,
      expanded,
      ...(opened ? { opened } : {}),
      ...(mirror ? { mirror } : {}),
      hasChildren: kids.length > 0,
      ...(fold
        ? { folded: { premise: count((k) => k.rel.kind === 'premise'), plus: count((k) => k.rel.kind === '+'), def: count((k) => k.rel.kind === 'def') } }
        : {}),
      ...(foldable && !fold ? { supportsShown: true } : {}),
      ...(userCollapsed ? { userCollapsed: true, foldedChildren: nonSup.length } : {}),
      ...(canUserCollapse && !userCollapsed ? { canCollapse: true } : {}),
      children: builtChildren,
      ...occExtra,
    }
  }
  const roots: Occ[] = []
  for (const id of rootIds) if (!hidden?.has(id)) roots.push(build(id, null, { kind: 'root' }, ''))
  // 隠す文はほかの根の後にたどり、子孫を訪れたことにする（どこからもたどれない文として根に出さない）
  for (const id of rootIds) if (hidden?.has(id) && !visited.has(id)) build(id, null, { kind: 'root' }, '')
  const warnings: string[] = []
  // どの根からもたどれない文（畳んだ支えの中の文も、たどれることに数える）
  const reach = new Set<string>()
  const walk = (id: string) => {
    if (reach.has(id)) return
    reach.add(id)
    for (const k of childrenOf(byId.get(id)!, exists)) walk(k.id)
  }
  rootIds.forEach(walk)
  for (const s of zoom ? [] : o.sentences) {
    if (reach.has(s.id) || visited.has(s.id)) continue
    warnings.push(T.layout.cycle(name(s.id)))
    roots.push(build(s.id, null, { kind: 'root' }, ''))
    walk(s.id)
  }
  roots.sort((a, b) => order.get(a.id)! - order.get(b.id)!)

  // 指す文がない関係（関係はファイルをまたいでよいので、Lean ではなくここで確かめる。ADR 0063）
  for (const s of o.sentences) {
    for (const g of s.froms) for (const f of g) if (!exists(f)) warnings.push(T.layout.missing(name(s.id), '⇐', f))
    for (const it of s.items) if (!exists(it.id)) warnings.push(T.layout.missing(name(s.id), it.kind, it.id))
  }

  // ∋・+ の親が子から導かれる（子 →* 親）なら警告
  const reaches = (from: string, to: string) => {
    const seen = new Set<string>()
    const st = [from]
    while (st.length) {
      const v = st.pop()!
      if (v === to) return true
      if (seen.has(v)) continue
      seen.add(v)
      st.push(...(up.get(v) ?? []))
    }
    return false
  }
  for (const s of o.sentences)
    for (const it of s.items) {
      // 反証は親から導かれても警告しない（親が自分に反する文を導くなら、それ自体が知らせたいこと）。限定も同じ
      // 書き手が宣言した関係は記録だけで、論理の向きを持たない（ADR 0077）
      if (it.kind === '•' || it.kind === '-' || it.kind === '∖' || isRelationKind(it.kind) || !exists(it.id)) continue
      if (comp.get(s.id) === comp.get(it.id) || reaches(s.id, it.id))
        warnings.push(T.layout.oddItem(name(s.id), it.kind, name(it.id), it.kind === '∋'))
    }
  return { roots, warnings, occurrences, equiv: eq }
}

/**
 * 文の祖先（根から親まで）：ズームしない配置で最初に出るところまでの道（ADR 0038）。
 * 出なければ null。根なら空
 */
export function ancestry(roots: Occ[], id: string): string[] | null {
  const hit = flatten(roots).find((x) => x.id === id && !x.mirror)
  if (!hit) return null
  return hit.key
    .split('/')
    .slice(1, -1)
    .map((p) => p.slice(p.indexOf(':') + 1))
}

/**
 * すべての文の祖先（根から親まで）を 1 パス O(N) で求める（⌘P などの一覧生成用）。
 * 各文 ID の最初の非 mirror 出現の祖先配列を返す
 */
export function ancestryMap(roots: Occ[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const walk = (occ: Occ, path: string[]) => {
    if (!occ.mirror && !out.has(occ.id)) out.set(occ.id, path)
    if (!occ.children.length) return
    const next = [...path, occ.id]
    for (const c of occ.children) walk(c, next)
  }
  for (const r of roots) walk(r, [])
  return out
}

/** 表示の順に並べた出現 */
export function flatten(roots: Occ[]): Occ[] {
  const out: Occ[] = []
  const walk = (o: Occ) => {
    out.push(o)
    o.children.forEach(walk)
  }
  roots.forEach(walk)
  return out
}
