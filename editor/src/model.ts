// 文書のモデルと、正本（Lean ファイル）との相互変換（ADR 0005）。
// Lean の構文は解析しない。読み込みは Lean の RPC（Leanings.getDoc）の結果から組み立てる。

/** Lean の RPC が返す文 */
export interface SentenceJson {
  id: string
  parent: string | null
  text: string
  claimed: boolean
  froms: string[][]
  supports: boolean
  exemplifies: boolean
  formal: string | null
  proofs: { premises: string[]; text: string; done: boolean }[]
  range: { start: { line: number; character: number }; end: { line: number; character: number } }
}

export interface ArrowJson {
  src: string
  dst: string
  kind: 'follows' | 'proof' | 'supports'
  via?: string | null
  group?: number | null
}

export interface ExtraJson {
  id: string
  kind: 'formal' | 'proof'
  premises?: string[]
  range: SentenceJson['range']
}

export interface DocJson {
  sentences: SentenceJson[]
  arrows: ArrowJson[]
  problems: string[]
  /** 形式化と証明のコマンド（エディタが作り直す） */
  extra: ExtraJson[]
}

/** エディタが持つ文 */
export interface Sentence {
  id: string
  text: string // `[[ID]]`・`[[ID|表示名]]` を含む本文
  claimed: boolean
  /** 前提の組（ADR 0009）。組ごとに「組の前提がすべて成り立てばこの文」 */
  froms: Groups
  /** 親を裏付ける（`+`。ADR 0006） */
  supports: boolean
  /** 親の例示（`∋`。ADR 0007） */
  exemplifies: boolean
  /** 形式化の Lean の項（ADR 0011）。未形式化なら null */
  formal: string | null
  /** 前提の組の証明。キーは組の前提の ID を空白でつないだもの（proofKey） */
  proofs: Record<string, string>
  children: Sentence[]
}

/**
 * 文書全体。文以外の Lean のコード（import やユーザーが書いた定義）は、
 * 直前の文の ID に結びつけてそのまま残す。
 */
export interface Outline {
  header: string
  roots: Sentence[]
  rawAfter: Record<string, string>
}

/** 前提の組の並び（ADR 0009） */
export type Groups = string[][]

/** id が入っている最初の組。なければ -1 */
export function groupOf(groups: Groups, id: string): number {
  return groups.findIndex((g) => g.includes(id))
}

/** id をすべての組から外す。空になった組は消す */
export function groupsRemove(groups: Groups, id: string): Groups {
  return groups.map((g) => g.filter((x) => x !== id)).filter((g) => g.length)
}

/** id を組 at に足す（at が組の数以上なら新しい組）。at を省くと最後の組（なければ新しい組） */
export function groupsAdd(groups: Groups, id: string, at?: number): Groups {
  const i = at ?? Math.max(groups.length - 1, 0)
  if (i >= groups.length) return [...groups, [id]]
  return groups.map((g, j) => (j === i && !g.includes(id) ? [...g, id] : g))
}

/** 組の証明のキー */
export function proofKey(group: string[]): string {
  return group.join(' ')
}

/** 2行目からの共通の字下げを外す（Lean に書くときは2文字下げる。往復で変わらないように） */
export function dedent(text: string): string {
  const lines = text.split('\n')
  const rest = lines.slice(1).filter((l) => l.trim())
  const n = rest.length ? Math.min(...rest.map((l) => l.length - l.trimStart().length)) : 0
  return [lines[0], ...lines.slice(1).map((l) => l.slice(Math.min(n, l.length - l.trimStart().length)))].join('\n')
}

function indent(text: string): string {
  return text
    .split('\n')
    .map((l, i) => (i && l.trim() ? '  ' + l : l))
    .join('\n')
}

export function newId(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, '0')).join('')
  return `s_${hex}`
}

/** LSP の位置（行・UTF-16 の文字位置）を文字列の位置にする。JS の文字列も UTF-16 なのでそのまま使える */
function offsetOf(lineStarts: number[], pos: { line: number; character: number }): number {
  return (lineStarts[pos.line] ?? 0) + pos.character
}

/** Lean のソースと RPC の結果から、文書を組み立てる */
export function outlineFromLean(source: string, doc: DocJson): Outline {
  const lineStarts = [0]
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1)
  const at = (p: { line: number; character: number }) => offsetOf(lineStarts, p)
  // 文・形式化・証明のコマンドを並べ、その間にあるユーザーの Lean のコードを、直前の文に結びつける
  const cmds = [
    ...doc.sentences.map((s) => ({ id: s.id, sentence: true, range: s.range })),
    ...(doc.extra ?? []).map((e) => ({ id: e.id, sentence: false, range: e.range })),
  ].sort((a, b) => at(a.range.start) - at(b.range.start))
  const sorted = cmds.filter((c) => c.sentence).map((c) => doc.sentences.find((s) => s.id === c.id)!)
  let header = cmds.length ? source.slice(0, at(cmds[0].range.start)) : source
  const rawAfter: Record<string, string> = {}
  let last: string | null = null
  cmds.forEach((c, i) => {
    if (c.sentence) last = c.id
    const next = i + 1 < cmds.length ? at(cmds[i + 1].range.start) : source.length
    const raw = source.slice(at(c.range.end), next).trim()
    if (!raw) return
    if (last) rawAfter[last] = rawAfter[last] ? rawAfter[last] + '\n\n' + raw : raw
    else header = header.trimEnd() + '\n\n' + raw + '\n'
  })
  const byId = new Map<string, Sentence>()
  for (const s of sorted)
    byId.set(s.id, {
      id: s.id,
      text: s.text,
      claimed: s.claimed,
      froms: s.froms,
      supports: s.supports,
      exemplifies: s.exemplifies,
      formal: s.formal == null ? null : dedent(s.formal),
      proofs: Object.fromEntries((s.proofs ?? []).map((p) => [proofKey(p.premises), dedent(p.text)])),
      children: [],
    })
  const roots: Sentence[] = []
  for (const s of sorted) {
    const node = byId.get(s.id)!
    const parent = s.parent ? byId.get(s.parent) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return { header, roots, rawAfter }
}

export function leanString(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"'
}

export function sentenceCommand(s: Sentence, parent: string | null): string {
  let line = `sentence ${s.id}`
  if (parent) line += ` in ${parent}`
  line += ` ${leanString(s.text)}`
  if (s.supports && parent) line += ' +'
  else if (s.exemplifies && parent) line += ' ∋'
  if (s.claimed) line += ' ⊢'
  for (const g of s.froms) if (g.length) line += ' ⇐ ' + g.join(' ')
  return line
}

/** 文書を正本の Lean ソースにする。同じ文書からは常に同じソースになる */
export function outlineToLean(o: Outline): string {
  const out: string[] = []
  const header = o.header.trim() || 'import Leanings'
  out.push(header, '')
  // 形式化は文より前に（文の定数になる）。証明は文より後に（前提と結論の定数が要る）
  const all: Sentence[] = []
  const flat = (s: Sentence) => {
    all.push(s)
    s.children.forEach(flat)
  }
  o.roots.forEach(flat)
  const formals = all.filter((s) => s.formal?.trim()).map((s) => `sentence ${s.id} ≝ ${indent(s.formal!.trim())}`)
  if (formals.length) out.push(...formals, '')
  const used = new Set<string>()
  const walk = (s: Sentence, parent: string | null) => {
    used.add(s.id)
    out.push(sentenceCommand(s, parent))
    const raw = o.rawAfter[s.id]
    if (raw) out.push('', raw, '')
    for (const c of s.children) walk(c, s.id)
  }
  for (const r of o.roots) walk(r, null)
  // 文が消えても、その後ろにあった Lean のコードは残す
  for (const [id, raw] of Object.entries(o.rawAfter)) if (!used.has(id)) out.push('', raw, '')
  const proofs = all.flatMap((s) =>
    s.froms
      .filter((g) => s.proofs[proofKey(g)]?.trim())
      .map((g) => `sentence ${s.id} ⇐ ${g.join(' ')} := ${indent(s.proofs[proofKey(g)].trim())}`),
  )
  if (proofs.length) out.push('', ...proofs)
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}

/** 本文を文字列とリンクに分ける */
export type Piece = { kind: 'str'; text: string } | { kind: 'link'; target: string; alias: string | null }

export function parsePieces(text: string): Piece[] {
  const pieces: Piece[] = []
  const re = /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) pieces.push({ kind: 'str', text: text.slice(last, m.index) })
    pieces.push({ kind: 'link', target: m[1], alias: m[2] ?? null })
    last = m.index! + m[0].length
  }
  if (last < text.length) pieces.push({ kind: 'str', text: text.slice(last) })
  return pieces
}

export function piecesToText(pieces: Piece[]): string {
  return pieces
    .map((p) => (p.kind === 'str' ? p.text : p.alias ? `[[${p.target}|${p.alias}]]` : `[[${p.target}]]`))
    .join('')
}

/** 表示用の本文（リンクを表示名か、リンク先の本文に置き換える） */
export function displayText(text: string, labelOf: (id: string) => string | undefined): string {
  return parsePieces(text)
    .map((p) => (p.kind === 'str' ? p.text : p.alias ?? labelOf(p.target) ?? p.target))
    .join('')
}
