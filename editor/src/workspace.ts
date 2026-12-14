// ワークスペースのファイルを1つの文書として持つ（ADR 0063）。どれも純粋な関数。
// 文の置き場（どのファイルに書くか）は表示しない。関係とリンクはファイルをまたいでよい。
import { outlineFromLean, type DocJson, type FileInfo, type Outline, type Relation } from './model.ts'

/** ファイルごとの文書を1つにまとめる。文はファイルの順、ファイルの中は文の順 */
export function mergeOutlines(parts: { path: string; outline: Outline }[]): Outline {
  const files: FileInfo[] = parts.map((p) => ({ path: p.path, header: p.outline.header }))
  const home: Record<string, string> = {}
  const rawAfter: Record<string, string> = {}
  for (const p of parts) {
    for (const s of p.outline.sentences) home[s.id] ??= p.path
    for (const [id, raw] of Object.entries(p.outline.rawAfter)) {
      rawAfter[id] = raw
      home[id] ??= p.path
    }
  }
  // 宣言した関係はワークスペースで1つ（同じ名前は後のファイルのものを使う。ADR 0077）
  const relations = new Map<string, Relation>()
  for (const p of parts) for (const r of p.outline.relations ?? []) relations.set(r.name, r)
  const out: Outline = { header: '', sentences: parts.flatMap((p) => p.outline.sentences), rawAfter, files, home }
  return relations.size ? { ...out, relations: [...relations.values()] } : out
}

/** ファイルの Lean のソースと RPC の結果から、まとめた文書を作る */
export function outlineFromFiles(files: { path: string; source: string; doc: DocJson }[]): Outline {
  return mergeOutlines(files.map((f) => ({ path: f.path, outline: outlineFromLean(f.source, f.doc) })))
}

/**
 * 文の置き場。決まっていなければ、親の置き場（親は文書の並びで最初に指している文）、
 * 親がなければ文書の並びで前の文の置き場、それもなければ最初のファイル
 */
export function homesOf(o: Outline): Record<string, string> {
  const first = o.files?.[0]?.path ?? ''
  const home: Record<string, string> = { ...o.home }
  const parent = new Map<string, string>()
  for (const s of o.sentences)
    for (const c of [...s.froms.flat(), ...s.items.map((i) => i.id)]) if (!parent.has(c)) parent.set(c, s.id)
  const index = new Map(o.sentences.map((s, i) => [s.id, i]))
  const resolving = new Set<string>()
  const resolve = (id: string): string => {
    if (home[id]) return home[id]
    if (resolving.has(id)) return ''
    resolving.add(id)
    const p = parent.get(id)
    let h = p ? resolve(p) : ''
    if (!h) {
      const i = index.get(id) ?? 0
      for (let j = i - 1; j >= 0 && !h; j--) h = resolve(o.sentences[j].id)
    }
    resolving.delete(id)
    return h
  }
  for (const s of o.sentences) if (!home[s.id]) home[s.id] = resolve(s.id) || first
  return home
}

/** 置き場の決まっていない文に置き場を決めた文書（変わらなければ同じもの） */
export function withHomes(o: Outline): Outline {
  if (!o.files?.length) return o
  const home = homesOf(o)
  const before = o.home ?? {}
  const changed = Object.keys(home).some((id) => before[id] !== home[id])
  return changed ? { ...o, home } : o
}

/** 文の置き場のファイル */
export function homeOf(o: Outline, id: string): string | undefined {
  return o.home?.[id] ?? (o.files?.length ? homesOf(o)[id] : undefined)
}

/** 1つのファイルの文書（outlineToLean でそのファイルの正本にする） */
export function fileOutline(o: Outline, path: string): Outline {
  const home = homesOf(o)
  const file = o.files?.find((f) => f.path === path)
  // 宣言した関係は最初のファイルの頭に書く（ADR 0077）
  const first = o.files?.[0]?.path === path
  return {
    ...(first && o.relations?.length ? { relations: o.relations } : {}),
    header: file?.header ?? o.header,
    sentences: o.sentences.filter((s) => home[s.id] === path),
    rawAfter: Object.fromEntries(Object.entries(o.rawAfter).filter(([id]) => (home[id] ?? o.home?.[id]) === path)),
  }
}

/** ファイルごとの RPC の結果を1つにまとめる */
export function mergeDocs(docs: DocJson[]): DocJson {
  return {
    sentences: docs.flatMap((d) => d.sentences),
    arrows: docs.flatMap((d) => d.arrows),
    problems: docs.flatMap((d) => d.problems),
    extra: docs.flatMap((d) => d.extra ?? []),
  }
}

// ---- スコープの木（ADR 0064）----
// ファイルの import はエディタが決める。形式化・証明が別のファイルの文を参照すれば、そのファイルを import する。
// 書き手はファイルも import も見ない。

/** パスのモジュール名（Lake プロジェクトの根からの相対パス。`Docs/A.lean` → `Docs.A`） */
export function moduleOf(path: string, root: string): string {
  const rel = path.startsWith(root + '/') ? path.slice(root.length + 1) : path
  return rel.replace(/\.lean$/, '').split('/').join('.')
}

/** 項の中で参照している文の ID（`h_<ID>` の仮定も文として数える） */
function termRefs(term: string, ids: Set<string>): string[] {
  const found: string[] = []
  for (const m of term.matchAll(/[A-Za-z_][A-Za-z0-9_']*/g)) {
    const before = m.index! > 0 ? term[m.index! - 1] : ''
    if (before === '.' || /[A-Za-z0-9_']/.test(before)) continue
    // `例外 X` は文を名前で指す（Lean の定数を使わないので import は要らない。ADR 0076）
    if (/(?:例外|abnormal%)\s+$/.test(term.slice(0, m.index))) continue
    const w = m[0]
    const id = ids.has(w) ? w : w.startsWith('h_') && ids.has(w.slice(2)) ? w.slice(2) : null
    if (id && !found.includes(id)) found.push(id)
  }
  return found
}

/** ファイルの import の要る理由：このファイルの文 `by` が、別のファイルの文 `uses` を Lean の項で参照する */
export interface ScopeNeed {
  from: string
  to: string
  by: string
  uses: string
}

/**
 * 形式化・証明が参照する、別のファイルの文。`derived` は証明が使った前提（ADR 0019。結論 → 前提）で、
 * 名前を書かずに使った仮定（`simp_all` など）も import を残す理由にする
 */
export function scopeNeeds(o: Outline, derived: ReadonlyMap<string, string[]> = new Map()): ScopeNeed[] {
  const home = homesOf(o)
  const ids = new Set(o.sentences.map((s) => s.id))
  const out: ScopeNeed[] = []
  const add = (by: string, uses: string) => {
    const from = home[by]
    const to = home[uses]
    if (from && to && from !== to && !out.some((n) => n.from === from && n.to === to && n.uses === uses && n.by === by))
      out.push({ from, to, by, uses })
  }
  for (const s of o.sentences) {
    const terms = [s.formal ?? '', s.proof ?? '', ...Object.values(s.proofs)]
    for (const t of terms) for (const r of termRefs(t, ids)) if (r !== s.id) add(s.id, r)
    // 組の証明は、前提の定数を定理の型に書く
    for (const g of s.froms) if (s.proofs[g.join(' ')]?.trim()) for (const p of g) add(s.id, p)
    for (const p of derived.get(s.id) ?? []) add(s.id, p)
  }
  return out
}

/** ファイルの import の木：ファイル → import するワークスペースのファイル。循環になる参照は入れず、cycles に返す */
export function scopeGraph(o: Outline, derived?: ReadonlyMap<string, string[]>): { imports: Map<string, string[]>; cycles: ScopeNeed[] } {
  const imports = new Map<string, string[]>((o.files ?? []).map((f) => [f.path, []]))
  const reaches = (a: string, b: string): boolean => {
    const seen = new Set<string>()
    const st = [a]
    while (st.length) {
      const v = st.pop()!
      if (v === b) return true
      if (seen.has(v)) continue
      seen.add(v)
      st.push(...(imports.get(v) ?? []))
    }
    return false
  }
  const cycles: ScopeNeed[] = []
  for (const n of scopeNeeds(o, derived)) {
    const list = imports.get(n.from)
    if (!list || list.includes(n.to)) continue
    if (reaches(n.to, n.from)) cycles.push(n)
    else list.push(n.to)
  }
  for (const list of imports.values()) list.sort()
  return { imports, cycles }
}

/** ファイルの先頭（header）の import を、木に合わせて書き換える。ワークスペースのファイルの import だけを入れ替え、ほかは残す */
export function headerWithImports(header: string, imports: string[], workspaceModules: Set<string>): string {
  const lines = header.split('\n').filter((l) => {
    const m = /^import\s+(\S+)\s*$/.exec(l.trim())
    return !(m && workspaceModules.has(m[1]))
  })
  const lastImport = lines.reduce((at, l, i) => (/^import\s/.test(l.trim()) ? i : at), -1)
  const add = imports.map((m) => `import ${m}`)
  lines.splice(lastImport + 1, 0, ...add)
  return lines.join('\n')
}

const isMathlibImport = (l: string) => /^import\s+Mathlib(\.\S+)?\s*$/.test(l.trim())

/** 先頭が import している Mathlib のモジュール */
export function mathlibImports(header: string): string[] {
  return header.split('\n').filter(isMathlibImport).map((l) => l.trim().slice('import'.length).trim())
}

/**
 * Mathlib の import を modules（並べた順）にした先頭（ADR 0069・0070）。Mathlib を使うワークスペースでは、
 * 文書のファイルはすべて書き手が選んだモジュールを import する。`import Leanings` の前に置く（Rust の source_with_modules と同じ形）
 */
export function headerWithMathlib(header: string, modules: readonly string[]): string {
  const now = mathlibImports(header)
  if (now.length === modules.length && now.every((m, i) => m === modules[i])) return header
  const lines = header.split('\n').filter((l) => !isMathlibImport(l))
  const at = lines.findIndex((l) => l.trim() === 'import Leanings')
  lines.splice(Math.max(at, 0), 0, ...modules.map((m) => `import ${m}`))
  return lines.join('\n')
}

/** ファイルごとの正本の元（import を木に合わせた1ファイルの文書）。mathlib は import する Mathlib のモジュール（ADR 0070） */
export function fileOutlines(
  o: Outline,
  root: string,
  derived?: ReadonlyMap<string, string[]>,
  mathlib: readonly string[] = [],
): { files: Map<string, Outline>; imports: Map<string, string[]>; cycles: ScopeNeed[] } {
  const { imports, cycles } = scopeGraph(o, derived)
  const modules = new Set((o.files ?? []).map((f) => moduleOf(f.path, root)))
  const files = new Map<string, Outline>()
  for (const f of o.files ?? []) {
    const part = fileOutline(o, f.path)
    const mods = (imports.get(f.path) ?? []).map((p) => moduleOf(p, root))
    files.set(f.path, { ...part, header: headerWithMathlib(headerWithImports(part.header, mods, modules), mathlib) })
  }
  return { files, imports, cycles }
}

/** changed のファイルを（間接に）import しているファイル。changed は含めない */
export function dependentsOf(imports: Map<string, string[]>, changed: Iterable<string>): Set<string> {
  const out = new Set<string>()
  const base = new Set(changed)
  let grew = true
  while (grew) {
    grew = false
    for (const [f, list] of imports)
      if (!out.has(f) && !base.has(f) && list.some((x) => base.has(x) || out.has(x))) {
        out.add(f)
        grew = true
      }
  }
  return out
}

// ---- 循環の直し方（ADR 0075）----

/** 文が Lean の項で参照する文（形式化・証明・組の証明の前提・証明が使った前提） */
function refsOf(o: Outline, id: string, ids: Set<string>, derived: ReadonlyMap<string, string[]>): string[] {
  const s = o.sentences.find((x) => x.id === id)
  if (!s) return []
  const out = new Set<string>()
  for (const t of [s.formal ?? '', s.proof ?? '', ...Object.values(s.proofs)]) for (const r of termRefs(t, ids)) out.add(r)
  for (const g of s.froms) if (s.proofs[g.join(' ')]?.trim()) for (const p of g) out.add(p)
  for (const p of derived.get(id) ?? []) out.add(p)
  out.delete(id)
  return [...out]
}

/** 循環を直す案：文 moved を置き場 to へ移す。created は新しく作るファイル */
export interface CycleFix {
  outline: Outline
  moved: string[]
  to: string
  created?: string
}

const needKey = (n: ScopeNeed) => `${n.by}\u0000${n.uses}`

/**
 * 循環になる参照 need を直す案（ADR 0075）。次の順に試し、移した後で need が使えるようになり、
 * 新しい循環を生まない最初の案を返す。ないときは null。
 * 1. 使われる文を、使う文の置き場へ移す　2. 使う文を、使われる文の置き場へ移す
 * 3. 使われる文と、それが同じ置き場で（間接に）参照する文を、新しいファイル newPath へ移す（両方が import する共通のファイル）
 * 書き手の Lean（rawAfter）を持つ文は、何を参照しているか分からないので動かさない
 */
export function cycleFix(o: Outline, need: ScopeNeed, newPath: string, derived: ReadonlyMap<string, string[]> = new Map()): CycleFix | null {
  const home = homesOf(o)
  const before = new Set(scopeGraph(o, derived).cycles.map(needKey))
  before.delete(needKey(need))
  const ids = new Set(o.sentences.map((s) => s.id))
  // need.uses と、それが need.to の中で参照する文（間接も）
  const closure: string[] = []
  const st = [need.uses]
  while (st.length) {
    const id = st.pop()!
    if (closure.includes(id)) continue
    closure.push(id)
    for (const r of refsOf(o, id, ids, derived)) if (home[r] === need.to) st.push(r)
  }
  const tries: { moved: string[]; to: string; created?: string }[] = [
    { moved: [need.uses], to: need.from },
    { moved: [need.by], to: need.to },
    { moved: closure, to: newPath, created: newPath },
  ]
  for (const t of tries) {
    if (t.moved.some((id) => id in o.rawAfter)) continue
    const files = t.created && !o.files?.some((f) => f.path === t.created) ? [...(o.files ?? []), { path: t.created, header: 'import Leanings' }] : o.files
    const next: Outline = { ...o, files, home: { ...home, ...Object.fromEntries(t.moved.map((id) => [id, t.to])) } }
    const after = scopeGraph(next, derived).cycles.map(needKey)
    if (after.every((k) => before.has(k))) return { outline: next, ...t }
  }
  return null
}
