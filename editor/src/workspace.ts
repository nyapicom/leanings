// ワークスペースのファイルを1つの文書として持つ（ADR 0063）。どれも純粋な関数。
// 文の置き場（どのファイルに書くか）は表示しない。関係とリンクはファイルをまたいでよい。
import { isRelationKind, nameOwnersOf, outlineFromLean, outlineToLean, relProofKey, termOwnerRefs, type DocJson, type FileInfo, type Outline, type Relation } from './model.ts'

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
  const parent = firstParents(o)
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

/** 文の親（文書の並びで最初にその文を指している文） */
function firstParents(o: Outline): Map<string, string> {
  const parent = new Map<string, string>()
  for (const s of o.sentences)
    for (const c of [...s.froms.flat(), ...s.items.map((i) => i.id)]) if (!parent.has(c) && c !== s.id) parent.set(c, s.id)
  return parent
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
  const np = path.replace(/\\/g, '/')
  const nr = root.replace(/\\/g, '/').replace(/\/+$/, '')
  const rel =
    np.startsWith(nr + '/') ||
    (/^[A-Za-z]:\//.test(nr) && /^[A-Za-z]:\//.test(np) && nr[0].toLowerCase() === np[0].toLowerCase() && np.slice(1).startsWith(nr.slice(1) + '/'))
      ? np.slice(nr.length + 1)
      : np
  // 識別子にならない名前（`concept-v2` など）は «» で囲む
  return rel
    .replace(/\.lean$/, '')
    .split('/')
    .map((c) => (/^[A-Za-z_][A-Za-z0-9_']*$/.test(c) ? c : `«${c}»`))
    .join('.')
}

/** ファイルの import の要る理由：このファイルの文 `by` が、別のファイルの文 `uses` を Lean の項・宣言で参照する */
export interface ScopeNeed {
  from: string
  to: string
  by: string
  uses: string
}

/** 形式化・証明が参照する、別のファイルの文（文 ID および宣言ブロックが導入するトップレベル名。ADR 0130・0131） */
export function scopeNeeds(o: Outline): ScopeNeed[] {
  const home = homesOf(o)
  const owners = nameOwnersOf(o.sentences)
  const firstPath = o.files?.[0]?.path
  const out: ScopeNeed[] = []
  const seen = new Set<string>()
  const addFile = (from: string | undefined, to: string | undefined, by: string, uses: string) => {
    if (!from || !to || from === to) return
    const key = `${from}\u0000${to}\u0000${by}\u0000${uses}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ from, to, by, uses })
  }
  const add = (by: string, uses: string) => addFile(home[by], home[uses], by, uses)
  for (const s of o.sentences) {
    const terms = [s.formal ?? '', s.proof ?? '', ...Object.values(s.proofs), ...Object.values(s.relProofs ?? {})]
    for (const t of terms) for (const r of termOwnerRefs(t, owners, true)) if (r !== s.id) add(s.id, r)
    // 組の証明は、前提の定数を定理の型に書く
    for (const g of s.froms) if (s.proofs[g.join(' ')]?.trim()) for (const p of g) add(s.id, p)
    // 関係の証明は、子の定数を定理の型に書く。意味付きカスタム関係は宣言元の最初のファイルも要る（ADR 0131）
    if (s.relProofs) {
      for (const it of s.items) {
        if (!s.relProofs[relProofKey(it.kind, it.id)]?.trim()) continue
        if (it.id !== s.id) add(s.id, it.id)
        if (isRelationKind(it.kind) && firstPath) addFile(home[s.id], firstPath, s.id, it.kind)
      }
    }
  }
  return out
}

/** ファイルの import の木：ファイル → import するワークスペースのファイル。循環になる参照は入れず、cycles に返す */
export function scopeGraph(o: Outline): { imports: Map<string, string[]>; cycles: ScopeNeed[] } {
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
  for (const n of scopeNeeds(o)) {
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
  mathlib: readonly string[] = [],
): { files: Map<string, Outline>; imports: Map<string, string[]>; cycles: ScopeNeed[] } {
  const { imports, cycles } = scopeGraph(o)
  const fileList = o.files ?? []
  const home = homesOf(o)
  const sentencesByFile = new Map<string, Outline['sentences']>(fileList.map((f) => [f.path, []]))
  const rawAfterByFile = new Map<string, Record<string, string>>(fileList.map((f) => [f.path, {}]))
  for (const s of o.sentences) {
    const bucket = sentencesByFile.get(home[s.id])
    if (bucket) bucket.push(s)
  }
  for (const [id, raw] of Object.entries(o.rawAfter)) {
    const p = home[id] ?? o.home?.[id]
    if (!p) continue
    const bucket = rawAfterByFile.get(p)
    if (bucket) bucket[id] = raw
  }
  const modules = new Set(fileList.map((f) => moduleOf(f.path, root)))
  const firstPath = fileList[0]?.path
  const files = new Map<string, Outline>()
  for (const f of fileList) {
    const mods = (imports.get(f.path) ?? []).map((p) => moduleOf(p, root))
    files.set(f.path, {
      ...(f.path === firstPath && o.relations?.length ? { relations: o.relations } : {}),
      header: headerWithMathlib(headerWithImports(f.header, mods, modules), mathlib),
      sentences: sentencesByFile.get(f.path) ?? [],
      rawAfter: rawAfterByFile.get(f.path) ?? {},
    })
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

/** 文が Lean の項・宣言ブロックで参照する文（形式化・証明・組の証明の前提・関係証明の子） */
function refsOf(o: Outline, id: string, owners: ReadonlyMap<string, string>): string[] {
  const s = o.sentences.find((x) => x.id === id)
  if (!s) return []
  const out = new Set<string>()
  for (const t of [s.formal ?? '', s.proof ?? '', ...Object.values(s.proofs), ...Object.values(s.relProofs ?? {})])
    for (const r of termOwnerRefs(t, owners, true)) out.add(r)
  for (const g of s.froms) if (s.proofs[g.join(' ')]?.trim()) for (const p of g) out.add(p)
  if (s.relProofs) {
    for (const it of s.items) if (s.relProofs[relProofKey(it.kind, it.id)]?.trim()) out.add(it.id)
  }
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
export function cycleFix(
  o: Outline,
  need: ScopeNeed,
  newPath: string,
  preserveOrder = false,
): CycleFix | null {
  const home = homesOf(o)
  const before = new Set(scopeGraph(o).cycles.map(needKey))
  before.delete(needKey(need))
  const order = preserveOrder ? rootOrder(o, false) : null
  const owners = nameOwnersOf(o.sentences)
  // need.uses と、それが need.to の中で参照する文（間接も）
  const closure: string[] = []
  const st = [need.uses]
  while (st.length) {
    const id = st.pop()!
    if (closure.includes(id)) continue
    closure.push(id)
    for (const r of refsOf(o, id, owners)) if (home[r] === need.to) st.push(r)
  }
  const tries: { moved: string[]; to: string; created?: string }[] = [
    { moved: [need.uses], to: need.from },
    { moved: [need.by], to: need.to },
    { moved: closure, to: newPath, created: newPath },
  ]
  for (const t of tries) {
    if (t.moved.some((id) => id in o.rawAfter)) continue
    const files =
      t.created && !o.files?.some((f) => f.path === t.created)
        ? [...(o.files ?? []), { path: t.created, header: 'import Leanings' }].sort((a, b) => (a.path < b.path ? -1 : 1))
        : o.files
    if (preserveOrder && o.files?.length && files?.length && files[0].path !== o.files[0].path) continue
    const next: Outline = { ...o, files, home: { ...home, ...Object.fromEntries(t.moved.map((id) => [id, t.to])) } }
    const after = scopeGraph(next).cycles.map(needKey)
    if (!after.every((k) => before.has(k))) continue
    if (order) {
      const afterOrder = rootOrder(next, true)
      if (order.some((id, i) => afterOrder[i] !== id)) continue
    }
    return { outline: next, ...t }
  }
  return null
}

/** 循環の自動解消（ADR 0075・0110）で新しいファイルを置くパス（パスの順で base の直後） */
function nextSplitPath(o: Outline, base: string): string | null {
  const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/'
  const dir = base.replace(/\.lean$/, '')
  const ndir = dir.replace(/\\/g, '/')
  const entries = (o.files ?? [])
    .map((f) => f.path.replace(/\\/g, '/'))
    .filter((p) => p.startsWith(ndir + '/'))
    .map((p) => p.slice(ndir.length + 1).split('/')[0])
  const keys: string[] = []
  for (const e of entries) {
    const m = /^f_([0-9a-z]+)(\.lean)?$/.exec(e)
    if (!m) return null
    keys.push(m[1])
  }
  const hi = keys.length ? keys.reduce((a, b) => (a < b ? a : b)) : null
  return `${dir}${sep}f_${keyBetween('', hi)}.lean`
}

const resolvedTried = new WeakSet<Outline>()

/**
 * ファイルの循環参照（ADR 0075）のうち、根の並びを変えずに文の置き場を移して直せるものを自動で直す。
 * 変わらなければ同じ文書。直せない循環（rawAfter 付きや文どうしの循環など）はそのまま残す
 */
export function resolveCycles(o: Outline): Outline {
  if (!o.files?.length || resolvedTried.has(o)) return o
  let out = o
  for (let step = 0; step < 16; step++) {
    const { cycles } = scopeGraph(out)
    if (!cycles.length) break
    let fixed = false
    for (const c of cycles) {
      const newPath = nextSplitPath(out, c.to)
      if (!newPath) continue
      const fix = cycleFix(out, c, newPath, true)
      if (fix) {
        out = fix.outline
        fixed = true
        break
      }
    }
    if (!fixed) break
  }
  if (out === o) resolvedTried.add(o)
  return out
}

/**
 * 複数ファイル（paths）にまたがる対象・書き換え案を1つの Lean ソースにまとめる（AI のプロンプトと lean_check 用）。
 * 1ファイルだけならそのファイルの正本そのまま。複数ファイルなら、間の依存を中継するファイルも含めて
 * トポロジカル順に結合し、内側の import を省いたソースを作る（中間の .olean なしで検証できる）
 */
export function combinedSource(
  o: Outline,
  root: string,
  paths: readonly string[],
  mathlib: readonly string[] = [],
): { source: string; paths: string[] } {
  const { files, imports } = fileOutlines(o, root, mathlib)
  const seeds = [...new Set(paths)].filter((p) => files.has(p))
  if (!seeds.length) return { source: '', paths: [] }
  if (seeds.length === 1) return { source: outlineToLean(files.get(seeds[0])!), paths: seeds }

  // seeds から下向き（import 先）と上向き（import 元）の両方で到達できるファイル（中継ファイルを含む）
  const down = new Set<string>()
  const walkDown = (p: string) => {
    if (down.has(p)) return
    down.add(p)
    for (const q of imports.get(p) ?? []) walkDown(q)
  }
  seeds.forEach(walkDown)

  const rev = new Map<string, string[]>()
  for (const [f, list] of imports) {
    for (const q of list) rev.set(q, [...(rev.get(q) ?? []), f])
  }
  const up = new Set<string>()
  const walkUp = (p: string) => {
    if (up.has(p)) return
    up.add(p)
    for (const q of rev.get(p) ?? []) walkUp(q)
  }
  seeds.forEach(walkUp)

  const bridge = new Set<string>([...down].filter((p) => up.has(p)))
  // トポロジカル順（import 先が先）
  const ordered: string[] = []
  const visited = new Set<string>()
  const topo = (p: string) => {
    if (visited.has(p) || !bridge.has(p)) return
    visited.add(p)
    for (const q of imports.get(p) ?? []) topo(q)
    ordered.push(p)
  }
  for (const f of o.files ?? []) topo(f.path)
  for (const p of bridge) topo(p)

  const includedMods = new Set(ordered.map((p) => moduleOf(p, root)))
  const importLines: string[] = []
  const otherHeaderLines: string[] = []
  for (const p of ordered) {
    const part = files.get(p)!
    for (const line of part.header.split('\n')) {
      const m = /^import\s+(\S+)\s*$/.exec(line.trim())
      if (m) {
        if (!includedMods.has(m[1]) && !importLines.includes(line.trim())) importLines.push(line.trim())
      } else if (line.trim() && !otherHeaderLines.includes(line)) {
        otherHeaderLines.push(line)
      }
    }
  }
  const header = [...importLines, ...otherHeaderLines].join('\n') || 'import Leanings'
  const sentences = ordered.flatMap((p) => files.get(p)!.sentences)
  const rawAfter: Record<string, string> = {}
  for (const p of ordered) Object.assign(rawAfter, files.get(p)!.rawAfter)
  const merged: Outline = {
    header,
    sentences,
    rawAfter,
    ...(o.relations?.length ? { relations: o.relations } : {}),
  }
  return { source: outlineToLean(merged), paths: ordered }
}

// ---- 大きなファイルの自動の分割（ADR 0095）----
// 証明の仮定はファイルと import 先の文なので（ADR 0064）、ファイルを分けると仮定が絞られる。
// 根の並びはファイルのパスの順で決まる（ADR 0063）ので、分けたファイルは元のファイルと同じ名前のフォルダに置き、
// パスの順で元のファイルの直後に来る管理用の名前にする。

/** この数より多くの文を持つファイルを分ける */
export const SPLIT_AT = 100
/** 分けた1つのファイルの文の数の目安 */
export const CHUNK = 50

const KEY_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz'

/** a < k < b（文字列の順）の鍵。a が '' なら下限なし、b が null なら上限なし。末尾を '0' にしないので、どの鍵の前にも鍵を作れる */
export function keyBetween(a: string, b: string | null): string {
  let prefix = ''
  for (let i = 0; ; i++) {
    const ca = i < a.length ? KEY_CHARS.indexOf(a[i]) : 0
    const cb = b !== null && i < b.length ? KEY_CHARS.indexOf(b[i]) : KEY_CHARS.length
    if (ca === cb) {
      prefix += KEY_CHARS[ca]
      continue
    }
    const mid = Math.floor((ca + cb) / 2)
    if (mid > ca) return prefix + KEY_CHARS[mid]
    return prefix + KEY_CHARS[ca] + keyBetween(a.slice(i + 1), null)
  }
}

/** エディタが作ったファイル（`…/f_<鍵>.lean`。ADR 0075・0095）か。空にしてよいのはこれだけ */
export const isSplitFile = (path: string) => /\/f_[0-9a-z]+\.lean$/.test(path)

/** 根（どの文からも指されない文）の並び。files の順（パスの順）に読み直したときの並びも求められる */
function rootOrder(o: Outline, reload: boolean): string[] {
  const parent = firstParents(o)
  const home = homesOf(o)
  const fileIndex = new Map([...(o.files ?? [])].sort((a, b) => (a.path < b.path ? -1 : 1)).map((f, i) => [f.path, i]))
  const roots = o.sentences.map((s, i) => ({ id: s.id, i })).filter((r) => !parent.has(r.id))
  if (reload) roots.sort((a, b) => (fileIndex.get(home[a.id]) ?? 0) - (fileIndex.get(home[b.id]) ?? 0) || a.i - b.i)
  return roots.map((r) => r.id)
}

/**
 * 1つのファイルを分ける案。文書の木（最初の親でたどる）を部分木の切れ目で CHUNK ほどの塊に分け、新しいファイルへ移す。
 * 部分木が CHUNK より大きければ、その頭の文だけにして子の部分木で切る。元のファイルに残すのは、頭の文だけ（案1）か、
 * 先行順で最初の塊（案2）。
 * 書き手の Lean を持つファイル、移すと循環が増える・根の並びが変わる案は分けない（null）
 */
export function splitFile(o: Outline, path: string, chunk = CHUNK): Outline | null {
  const home = homesOf(o)
  if (Object.keys(o.rawAfter).some((id) => (home[id] ?? o.home?.[id]) === path)) return null
  const mine = o.sentences.filter((s) => home[s.id] === path)
  const inFile = new Set(mine.map((s) => s.id))
  const parent = firstParents(o)
  const kids = new Map<string, string[]>()
  for (const s of mine) {
    const list: string[] = []
    for (const c of [...s.froms.flat(), ...s.items.map((i) => i.id)])
      if (inFile.has(c) && parent.get(c) === s.id && !list.includes(c)) list.push(c)
    kids.set(s.id, list)
  }
  const sizes = new Map<string, number>()
  const size = (id: string): number => {
    if (!sizes.has(id)) {
      sizes.set(id, 1)
      sizes.set(id, 1 + (kids.get(id) ?? []).reduce((n, k) => n + size(k), 0))
    }
    return sizes.get(id)!
  }
  const seen = new Set<string>()
  const preorder = (id: string, out: string[] = []): string[] => {
    if (seen.has(id)) return out
    seen.add(id)
    out.push(id)
    for (const k of kids.get(id) ?? []) preorder(k, out)
    return out
  }
  // 塊の単位：収まる部分木はまるごと、収まらなければ頭の文だけにして子へ下りる（head）
  const units: { ids: string[]; head: boolean }[] = []
  const expand = (id: string) => {
    if (seen.has(id)) return
    if (size(id) <= chunk) return void units.push({ ids: preorder(id), head: false })
    seen.add(id)
    units.push({ ids: [id], head: true })
    for (const k of kids.get(id) ?? []) expand(k)
  }
  const heads = mine.filter((s) => !inFile.has(parent.get(s.id) ?? '')).map((s) => s.id)
  heads.forEach(expand)
  // 親をたどると輪になる文（根につながらない）は最後に
  for (const s of mine) expand(s.id)
  const pack = (us: string[][]): string[][] => {
    const chunks: string[][] = []
    for (const u of us) {
      const last = chunks[chunks.length - 1]
      if (last && last.length + u.length <= chunk) last.push(...u)
      else chunks.push([...u])
    }
    return chunks
  }
  // 案1：頭の文だけを元のファイルに残し、部分木を新しいファイルへ（頭の証明は子孫を使い、子孫は頭を使わないことが多い）
  // 案2：先行順に並べたまま切る（最初の塊が元のファイル）
  const tries: string[][][] = []
  const tops = units.filter((u) => u.head).flatMap((u) => u.ids)
  if (tops.length) tries.push([tops, ...pack(units.filter((u) => !u.head).map((u) => u.ids))])
  tries.push(pack(units.map((u) => u.ids)))
  // 新しいファイルは元のファイルと同じ名前のフォルダの、今ある中身より前（パスの順で元のファイルの直後）
  const sep = path.includes('\\') && !path.includes('/') ? '\\' : '/'
  const dir = path.replace(/\.lean$/, '')
  const ndir = dir.replace(/\\/g, '/')
  const entries = (o.files ?? [])
    .map((f) => f.path.replace(/\\/g, '/'))
    .filter((p) => p.startsWith(ndir + '/'))
    .map((p) => p.slice(ndir.length + 1).split('/')[0])
  const keys: string[] = []
  for (const e of entries) {
    const m = /^f_([0-9a-z]+)(\.lean)?$/.exec(e)
    if (!m) return null
    keys.push(m[1])
  }
  const hi = keys.length ? keys.reduce((a, b) => (a < b ? a : b)) : null
  const before = new Set(scopeGraph(o).cycles.map(needKey))
  const order = rootOrder(o, false)
  for (const chunks of tries) {
    if (chunks.length < 2) continue
    const moved: Record<string, string> = {}
    const created: FileInfo[] = []
    let key = ''
    for (const c of chunks.slice(1)) {
      key = keyBetween(key, hi)
      const p = `${dir}${sep}f_${key}.lean`
      created.push({ path: p, header: 'import Leanings' })
      for (const id of c) moved[id] = p
    }
    const files = [...(o.files ?? []), ...created].sort((a, b) => (a.path < b.path ? -1 : 1))
    // 最初のファイルは関係の宣言を書く場所なので、並べ替えで変えない
    if (o.files?.length && files[0].path !== o.files[0].path) return null
    const next: Outline = { ...o, files, home: { ...home, ...moved } }
    if (!scopeGraph(next).cycles.every((n) => before.has(needKey(n)))) continue
    const after = rootOrder(next, true)
    if (order.some((id, i) => after[i] !== id)) continue
    return next
  }
  return null
}

const tried = new WeakSet<Outline>()

/**
 * 文が SPLIT_AT より多いファイルを分け（splitFile）、エディタが分けて作ったファイルで空になったものを文書から外す。
 * 変わらなければ同じもの。分けられなかった文書は覚えて、同じ文書では試し直さない
 */
export function splitLarge(o: Outline, limit = SPLIT_AT, chunk = CHUNK): Outline {
  if (!o.files?.length || tried.has(o)) return o
  const home = homesOf(o)
  const count = new Map<string, number>()
  for (const s of o.sentences) count.set(home[s.id], (count.get(home[s.id]) ?? 0) + 1)
  for (const id of Object.keys(o.rawAfter)) count.set(home[id] ?? o.home?.[id] ?? '', (count.get(home[id] ?? o.home?.[id] ?? '') ?? 0) + 1)
  let out = o
  // 最初のファイルは外さない（関係の宣言の置き場。外すと文書のファイルがなくなることもある）
  const empty = o.files.filter((f, i) => i > 0 && isSplitFile(f.path) && !count.get(f.path))
  if (empty.length) out = { ...out, files: o.files.filter((f) => !empty.includes(f)) }
  for (const f of o.files) if ((count.get(f.path) ?? 0) > limit) out = splitFile(out, f.path, chunk) ?? out
  if (out === o) tried.add(o)
  return out
}

// ---- スコープの最適化（ADR 0063 の 3 の残り：下ろす・共通の先祖へ上げる）----

export interface ScopeMove {
  id: string
  from: string
  to: string
  kind: 'down' | 'up'
}

/**
 * 形式化を持つ文の置き場を整える（ADR 0063 の 3）：
 * 1. 下ろす（down）：同じファイル内では使われず、ちょうど 1 つの他ファイルからだけ参照される形式化をそのファイルへ移す。
 * 2. 上げる（up）：複数ファイルから参照される形式化を、より少ない依存で共有できる共通の先祖ファイル（または新しい小さな共通ファイル）へ移す。
 * 書き手の Lean（rawAfter）を持つ文は動かさず、循環が増える・根の並びや最初のファイルが変わる案は採用しない
 */
export function optimizeScopes(o: Outline): { outline: Outline; moved: ScopeMove[] } {
  if (!o.files || o.files.length < 2) return { outline: o, moved: [] }
  const owners = nameOwnersOf(o.sentences)
  const order = rootOrder(o, false)
  const firstPath = o.files[0].path
  let cur = o
  const moved: ScopeMove[] = []
  const movedIds = new Set<string>()

  const canApply = (base: Outline, next: Outline, beforeCycles: Set<string>): boolean => {
    if (!next.files?.length || next.files[0].path !== firstPath) return false
    const afterCycles = scopeGraph(next).cycles.map(needKey)
    if (!afterCycles.every((k) => beforeCycles.has(k))) return false
    const afterOrder = rootOrder(next, true)
    if (order.some((id, i) => afterOrder[i] !== id)) return false
    return base !== next
  }

  const edgeCount = (g: Map<string, string[]>) => [...g.values()].reduce((n, xs) => n + xs.length, 0)

  // 1. 下ろす：ファイル内では参照されず、ちょうど 1 つの他ファイルだけから使われている形式化をそのファイルへ
  for (let pass = 0; pass < 8; pass++) {
    let progressed = false
    const home = homesOf(cur)
    const beforeCycles = new Set(scopeGraph(cur).cycles.map(needKey))
    const usersOf = new Map<string, Set<string>>()
    for (const s of cur.sentences) {
      for (const r of refsOf(cur, s.id, owners)) {
        const set = usersOf.get(r) ?? new Set<string>()
        set.add(s.id)
        usersOf.set(r, set)
      }
    }
    for (const s of cur.sentences) {
      if (!s.formal?.trim() || s.id in cur.rawAfter || movedIds.has(s.id)) continue
      const from = home[s.id]
      const users = [...(usersOf.get(s.id) ?? [])]
      if (!users.length || users.some((u) => home[u] === from)) continue
      const userFiles = [...new Set(users.map((u) => home[u]).filter(Boolean))]
      if (userFiles.length !== 1) continue
      const to = userFiles[0]
      if (!to || to === from) continue
      const next: Outline = { ...cur, home: { ...home, [s.id]: to } }
      if (!canApply(cur, next, beforeCycles)) continue
      cur = next
      moved.push({ id: s.id, from, to, kind: 'down' })
      movedIds.add(s.id)
      progressed = true
      break
    }
    if (!progressed) break
  }

  // 2. 上げる：複数ファイルから参照される形式化を、既存の共通先祖または小さな新しい共通ファイルへ移す
  for (let pass = 0; pass < 8; pass++) {
    let progressed = false
    const home = homesOf(cur)
    const graph = scopeGraph(cur)
    const beforeCycles = new Set(graph.cycles.map(needKey))
    const beforeEdges = edgeCount(graph.imports)
    const usersOf = new Map<string, Set<string>>()
    for (const s of cur.sentences) {
      for (const r of refsOf(cur, s.id, owners)) {
        const set = usersOf.get(r) ?? new Set<string>()
        set.add(s.id)
        usersOf.set(r, set)
      }
    }
    const countIn = new Map<string, number>()
    for (const s of cur.sentences) countIn.set(home[s.id], (countIn.get(home[s.id]) ?? 0) + 1)

    for (const s of cur.sentences) {
      if (!s.formal?.trim() || s.id in cur.rawAfter || movedIds.has(s.id)) continue
      const from = home[s.id]
      const users = [...(usersOf.get(s.id) ?? [])]
      const externalFiles = [...new Set(users.map((u) => home[u]).filter((f) => f && f !== from))]
      const allUserFiles = [...new Set(users.map((u) => home[u]).filter(Boolean))]
      if (allUserFiles.length < 2) continue

      // 案 A：allUserFiles 以外の既存ファイルのうち、すべての参照元がすでに import（直接・間接）している共通の先祖へ上げる
      const reaches = (src: string, dst: string): boolean => {
        const seen = new Set<string>()
        const st = [src]
        while (st.length) {
          const v = st.pop()!
          if (v === dst) return true
          if (seen.has(v)) continue
          seen.add(v)
          st.push(...(graph.imports.get(v) ?? []))
        }
        return false
      }
      let picked: { next: Outline; ids: string[]; to: string } | null = null
      for (const f of cur.files ?? []) {
        if (f.path === from || allUserFiles.includes(f.path)) continue
        if (!allUserFiles.every((u) => reaches(u, f.path))) continue
        const next: Outline = { ...cur, home: { ...home, [s.id]: f.path } }
        if (!canApply(cur, next, beforeCycles)) continue
        if (edgeCount(scopeGraph(next).imports) < beforeEdges) {
          picked = { next, ids: [s.id], to: f.path }
          break
        }
      }

      // 案 B：from に無関係な文が同居し、他ファイル 2 つ以上から参照されているなら、s と同ファイル内依存閉包を新しい共通ファイルへ切り出す
      // （切り出すことで externalFiles の少なくとも 1 つが from を import しなくて済むようになる場合のみ採用）
      if (!picked && externalFiles.length >= 2) {
        const closure: string[] = []
        const st = [s.id]
        while (st.length) {
          const x = st.pop()!
          if (closure.includes(x)) continue
          closure.push(x)
          for (const r of refsOf(cur, x, owners)) if (home[r] === from) st.push(r)
        }
        const newPath = nextSplitPath(cur, from)
        if (
          newPath &&
          closure.length < (countIn.get(from) ?? 0) &&
          !closure.some((x) => x in cur.rawAfter)
        ) {
          const files = [...(cur.files ?? []), { path: newPath, header: 'import Leanings' }].sort((a, b) => (a.path < b.path ? -1 : 1))
          const next: Outline = { ...cur, files, home: { ...home, ...Object.fromEntries(closure.map((x) => [x, newPath])) } }
          if (canApply(cur, next, beforeCycles)) {
            const nextImports = scopeGraph(next).imports
            const detaches = externalFiles.some((u) => !(nextImports.get(u) ?? []).includes(from))
            if (detaches) picked = { next, ids: closure, to: newPath }
          }
        }
      }

      if (!picked) continue
      cur = picked.next
      for (const x of picked.ids) {
        moved.push({ id: x, from, to: picked.to, kind: 'up' })
        movedIds.add(x)
      }
      progressed = true
      break
    }
    if (!progressed) break
  }

  return { outline: cur, moved }
}
