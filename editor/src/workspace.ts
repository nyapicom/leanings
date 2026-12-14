// ワークスペースのファイルを1つの文書として持つ（ADR 0063）。どれも純粋な関数。
// 文の置き場（どのファイルに書くか）は表示しない。関係とリンクはファイルをまたいでよい。
import { outlineFromLean, type DocJson, type FileInfo, type Outline } from './model.ts'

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
  return { header: '', sentences: parts.flatMap((p) => p.outline.sentences), rawAfter, files, home }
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
  return {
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
