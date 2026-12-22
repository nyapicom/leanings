// 文書のモデルと、正本（Lean ファイル）との相互変換（ADR 0005・0010）。
// Lean の構文は解析しない。読み込みは Lean の RPC（Leanings.getDoc）の結果から組み立てる。
// 文は単体で存在し、関係（前提の組・∋・+・•）はすべて親の側に持つ。配置は layout.ts が関係から作る。

/** 前提以外の子の種類：∋ 例示、+ 裏付け、- 反証、∖ 限定（ADR 0049）、• その他 */
import { T } from './i18n/index.ts'
export type BuiltinKind = '∋' | '+' | '-' | '∖' | '•'
/** 子の種類。`⟨名前⟩` は書き手が宣言した関係（ADR 0077） */
export type ItemKind = BuiltinKind | `⟨${string}⟩`
export const itemKinds: BuiltinKind[] = ['∋', '+', '-', '∖', '•']
/** 子の種類の呼び方（ADR 0006・0007） */
export const itemKindNames: Record<BuiltinKind, string> = T.rel

/** 書き手が宣言した関係の描き方：ふつうの子・書いた順の列（タイムライン）・親に添える小さな子（ADR 0077） */
export type RelationStyle = 'tree' | 'order' | 'aside'
export const relationStyles: RelationStyle[] = ['tree', 'order', 'aside']

/** 書き手が宣言した関係に付けられる構造的な律（ADR 0131） */
export type RelationLaw = 'acyclic' | 'irreflexive' | 'unique_parent'
export const relationLaws: RelationLaw[] = ['acyclic', 'irreflexive', 'unique_parent']

/** 書き手が宣言した関係（`sentence ⟨name⟩ "label" "symbol" style [laws] := meaning`。ADR 0077・0131） */
export interface Relation {
  name: string
  label: string
  symbol: string
  style: RelationStyle
  laws?: RelationLaw[]
  meaning?: string
}

export const relationKind = (name: string): ItemKind => `⟨${name}⟩`
export const isRelationKind = (k: string): k is `⟨${string}⟩` => /^⟨.+⟩$/.test(k)

/** 宣言しなくても使える関係（正本には書かない。同じ名前を宣言すればそちら。ADR 0099） */
export const presetRelations: Relation[] = [{ name: 'order', label: T.presetRel.order, symbol: '↓', style: 'order' }]

/** 使える関係：組み込みの関係と、書き手が宣言した関係 */
export function allRelations(o: { relations?: Relation[] }): Relation[] {
  const own = o.relations ?? []
  return [...presetRelations.filter((p) => !own.some((r) => r.name === p.name)), ...own]
}

/** 子の種類の宣言（`⟨名前⟩` の関係でなければ undefined） */
export function relationOf(o: { relations?: Relation[] }, kind: string): Relation | undefined {
  return isRelationKind(kind) ? allRelations(o).find((r) => relationKind(r.name) === kind) : undefined
}

/** 子の種類の記号と呼び方 */
export function kindLabel(o: { relations?: Relation[] }, kind: ItemKind): { symbol: string; name: string } {
  const r = relationOf(o, kind)
  if (r) return { symbol: r.symbol, name: r.label }
  if (isRelationKind(kind)) return { symbol: kind, name: kind.slice(1, -1) }
  return { symbol: kind, name: itemKindNames[kind] }
}

export function relationCommand(r: Relation): string {
  let line = `sentence ⟨${r.name}⟩ ${leanString(r.label)} ${leanString(r.symbol)} ${r.style}`
  if (r.laws?.length) line += ` [${r.laws.join(', ')}]`
  if (r.meaning?.trim()) line += ` := ${r.meaning.trim()}`
  return line
}

/** 関係の証明のキー（`kind|child`。ADR 0131） */
export function relProofKey(kind: string, child: string): string {
  return `${kind}|${child}`
}

export interface RelProofJson {
  kind: string
  child: string
  text: string
  done: boolean
}

export interface Item {
  kind: ItemKind
  id: string
}

/** Lean の RPC が返す文 */
export interface SentenceJson {
  id: string
  text: string
  /** 文に結びつけた外部 URL（ADR 0137） */
  url?: string | null
  claimed: boolean
  froms: string[][]
  items: { kind: string; id: string }[]
  formal: string | null
  proofs: { premises: string[]; text: string; done: boolean; used?: string[] }[]
  /** 形式化と証明が、前提の仮定を通さずに使った文（定義・名前・定理。ADR 0081） */
  refs?: string[]
  /** 形式化の型が Prop でない：述語・名前・宣言ブロックなど、真偽を持たない文（ADR 0105・0130） */
  definition?: boolean
  /** 宣言ブロック（`sentence s_x ⦃ ... ⦄`）が導入したトップレベル定数名（ADR 0130） */
  decls?: string[]
  /** 関係の証明（反証 `-`・意味付きカスタム関係 `⟨rel⟩`。ADR 0131） */
  relProofs?: RelProofJson[]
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
  kind: 'formal' | 'proof' | 'rel_proof'
  premises?: string[]
  /** 宣言ブロック（`sentence s_x ⦃ ... ⦄`。ADR 0130）か */
  block?: boolean
  /** 関係証明（`rel_proof`）の関係種類（`-` または `⟨name⟩`。ADR 0131） */
  relKind?: string | null
  /** 関係証明（`rel_proof`）の子の文 ID（ADR 0131） */
  child?: string | null
  range: SentenceJson['range']
}

export interface DocJson {
  sentences: SentenceJson[]
  arrows: ArrowJson[]
  problems: string[]
  /** 形式化と証明のコマンド（エディタが作り直す） */
  extra: ExtraJson[]
  /** 書き手が宣言した関係（エディタが作り直す。ADR 0077） */
  relations?: (Relation & { range: SentenceJson['range'] })[]
}

/** 文 */
export interface Sentence {
  id: string
  text: string // `[[ID]]`・`[[ID|表示名]]` を含む本文
  /** 文に結びつけた外部 URL（出典・参考文献など。ADR 0137） */
  url?: string
  claimed: boolean
  /** 前提の組（ADR 0009）。組ごとに「組の前提がすべて成り立てばこの文」 */
  froms: Groups
  /** 前提以外の子（ADR 0010）。書いた順 */
  items: Item[]
  /** 形式化の Lean の項（ADR 0011）。未形式化なら null */
  formal: string | null
  /** 前提の組の証明。キーは組の前提の ID を空白でつないだもの（proofKey） */
  proofs: Record<string, string>
  /** 前提 0 個の証明（無条件の定理。ADR 0115）。なければ null */
  proof: string | null
  /** 関係の証明（反証 `-`・意味付きカスタム関係 `⟨rel⟩`。キーは `relProofKey(kind, child)`。ADR 0131） */
  relProofs?: Record<string, string>
}

/**
 * 文書全体。文はファイルの順（根の並びに使う）。文以外の Lean のコード（import や
 * ユーザーが書いた定義）は、直前の文の ID に結びつけてそのまま残す。
 */
export interface Outline {
  header: string
  sentences: Sentence[]
  rawAfter: Record<string, string>
  /**
   * ワークスペースのファイル（ADR 0063）。あれば、文はファイルをまたいで1つの文書として持ち、
   * header はファイルごとにここに持つ。文の置き場は home（文の ID → ファイルのパス）。置き場のない文は workspace.ts の homeOf で決める
   */
  files?: FileInfo[]
  home?: Record<string, string>
  /** 書き手が宣言した関係（ワークスペースで1つ。最初のファイルの頭に書く。ADR 0077） */
  relations?: Relation[]
}

/** ワークスペースの1ファイル：パスと、文より前の Lean のコード（import など） */
export interface FileInfo {
  path: string
  header: string
}

export function emptySentence(id: string, text = ''): Sentence {
  return { id, text, claimed: false, froms: [], items: [], formal: null, proofs: {}, proof: null }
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

/** 同じ前提の組か（並びによらない） */
export function sameGroup(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x))
}

/**
 * 証明が使った前提 used が、書いた組 group に含まれる（used ⊆ group）。group の残りはその証明に要らない（ADR 0056）
 */
export function coversGroup(used: string[], group: string[]): boolean {
  return used.every((x) => group.includes(x))
}

/**
 * 余計な前提（ADR 0058）：済んだ証明が使った前提 used が書いた組 group に含まれ、p はそこにない。
 * その組から p を外しても証明は通る。証明がなければ（used が undefined）言えない
 */
export function isUnusedPremise(used: string[] | undefined, group: string[], p: string): boolean {
  return !!used && coversGroup(used, group) && !used.includes(p)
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

/** 全行の共通の字下げを外す（宣言ブロック `⦃ ... ⦄` の往復用。ADR 0130） */
export function dedentBlock(text: string): string {
  const lines = text.split('\n')
  const nonEmpty = lines.filter((l) => l.trim())
  const n = nonEmpty.length ? Math.min(...nonEmpty.map((l) => l.length - l.trimStart().length)) : 0
  return lines.map((l) => (l.trim() ? l.slice(Math.min(n, l.length - l.trimStart().length)) : '')).join('\n')
}

function indent(text: string): string {
  return text
    .split('\n')
    .map((l, i) => (i && l.trim() ? '  ' + l : l))
    .join('\n')
}

function indentBlock(text: string): string {
  return text
    .split('\n')
    .map((l) => (l.trim() ? '  ' + l : ''))
    .join('\n')
}

const DECL_MODIFIERS = new Set(['private', 'protected', 'noncomputable', 'partial', 'unsafe', 'local', 'scoped', 'nonrec', 'mutual'])
const DECL_KEYWORDS = new Set([
  'structure',
  'inductive',
  'class',
  'instance',
  'abbrev',
  'def',
  'theorem',
  'lemma',
  'opaque',
  'notation',
  'prefix',
  'infix',
  'infixl',
  'infixr',
  'postfix',
  'syntax',
  'macro',
  'macro_rules',
  'elab',
  'elab_rules',
  'attribute',
  'open',
  'namespace',
  'section',
  'universe',
  'variable',
  'set_option',
  'declare_syntax_cat',
  'deriving',
])
const NAMED_DECL_KEYWORDS = new Set(['structure', 'inductive', 'class', 'abbrev', 'def', 'theorem', 'lemma', 'opaque'])

/** 先頭の空白・コメント（`--`, `/- ... -/`）を読み飛ばした位置 */
function skipTrivia(src: string, pos: number): number {
  let i = pos
  while (i < src.length) {
    if (/\s/.test(src[i])) {
      i++
      continue
    }
    if (src[i] === '-' && src[i + 1] === '-') {
      i += 2
      while (i < src.length && src[i] !== '\n') i++
      continue
    }
    if (src[i] === '/' && src[i + 1] === '-') {
      i += 2
      let depth = 1
      while (i < src.length && depth > 0) {
        if (src[i] === '/' && src[i + 1] === '-') {
          depth++
          i += 2
        } else if (src[i] === '-' && src[i + 1] === '/') {
          depth--
          i += 2
        } else i++
      }
      continue
    }
    break
  }
  return i
}

/** 形式化テキストが Lean の宣言コマンド（`structure` / `inductive` / `class` / `def` 等）で始まるか（ADR 0130） */
export function isDeclFormal(formal: string): boolean {
  let i = skipTrivia(formal, 0)
  while (i < formal.length) {
    // `@[...]` 属性を飛ばす
    if (formal[i] === '@' && formal[i + 1] === '[') {
      i += 2
      let depth = 1
      while (i < formal.length && depth > 0) {
        if (formal[i] === '[') depth++
        else if (formal[i] === ']') depth--
        i++
      }
      i = skipTrivia(formal, i)
      continue
    }
    const m = /^[A-Za-z_][A-Za-z0-9_']*/.exec(formal.slice(i))
    if (!m) return false
    const word = m[0]
    if (DECL_MODIFIERS.has(word)) {
      i = skipTrivia(formal, i + word.length)
      continue
    }
    return DECL_KEYWORDS.has(word)
  }
  return false
}

/**
 * 宣言ブロック形式化が導入するトップレベル宣言名を軽量に抽出する（`formalOrder`・`scopeNeeds` 用。ADR 0130）。
 * コメント・文字列内は無視する
 */
export function declaredNamesOf(formal: string | null | undefined): string[] {
  if (!formal?.trim() || !isDeclFormal(formal)) return []
  const out: string[] = []
  const ns: string[] = []
  const add = (raw: string) => {
    const full = ns.length ? `${ns.join('.')}.${raw}` : raw
    if (!out.includes(full)) out.push(full)
    if (ns.length && !out.includes(raw)) out.push(raw)
  }
  let i = 0
  while (i < formal.length) {
    i = skipTrivia(formal, i)
    if (i >= formal.length) break
    if (formal[i] === '"') {
      i++
      while (i < formal.length) {
        if (formal[i] === '\\') i += 2
        else if (formal[i] === '"') {
          i++
          break
        } else i++
      }
      continue
    }
    if (/[A-Za-z_]/.test(formal[i])) {
      const start = i
      while (i < formal.length && /[A-Za-z0-9_']/.test(formal[i])) i++
      const word = formal.slice(start, i)
      // 行頭（インデント・修飾子・属性の直後）に近いトップレベル宣言だけ拾う
      const before = start > 0 ? formal[start - 1] : ''
      if (before === '.') continue
      if (word === 'namespace') {
        const j = skipTrivia(formal, i)
        const nm = /^[A-Za-z_][A-Za-z0-9_.']*/.exec(formal.slice(j))
        if (nm) {
          ns.push(nm[0])
          i = j + nm[0].length
        }
        continue
      }
      if (word === 'end') {
        const j = skipTrivia(formal, i)
        const nm = /^[A-Za-z_][A-Za-z0-9_.']*/.exec(formal.slice(j))
        if (nm && ns.length && ns[ns.length - 1] === nm[0]) {
          ns.pop()
          i = j + nm[0].length
        }
        continue
      }
      if (NAMED_DECL_KEYWORDS.has(word)) {
        const j = skipTrivia(formal, i)
        const nm = /^[A-Za-z_][A-Za-z0-9_.']*/.exec(formal.slice(j))
        if (nm && !DECL_KEYWORDS.has(nm[0]) && !DECL_MODIFIERS.has(nm[0])) {
          add(nm[0])
          i = j + nm[0].length
        }
        continue
      }
      if (word === 'instance') {
        const j = skipTrivia(formal, i)
        const nm = /^[A-Za-z_][A-Za-z0-9_.']*/.exec(formal.slice(j))
        if (nm) {
          const k = skipTrivia(formal, j + nm[0].length)
          // `instance instName : ...` や `instance instName (...) : ...` のように名前付きの場合のみ
          if (k < formal.length && /[:({[]/.test(formal[k])) {
            add(nm[0])
            i = j + nm[0].length
          }
        }
        continue
      }
      continue
    }
    i++
  }
  return out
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
    ...(doc.relations ?? []).map((r) => ({ id: '', sentence: false, range: r.range })),
  ].sort((a, b) => at(a.range.start) - at(b.range.start))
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
  const blockIds = new Set((doc.extra ?? []).filter((e) => e.kind === 'formal' && e.block).map((e) => e.id))
  const sentences = cmds
    .filter((c) => c.sentence)
    .map((c) => doc.sentences.find((s) => s.id === c.id)!)
    .map(
      (s): Sentence => {
        const relProofEntries = (s.relProofs ?? []).map((rp) => [relProofKey(rp.kind, rp.child), dedent(rp.text)] as const)
        const base: Sentence = {
          id: s.id,
          text: s.text,
          claimed: s.claimed,
          froms: s.froms,
          items: (s.items ?? [])
            .filter((i) => (itemKinds as string[]).includes(i.kind) || isRelationKind(i.kind))
            .map((i) => ({ kind: i.kind as ItemKind, id: i.id })),
          formal: s.formal == null ? null : blockIds.has(s.id) ? dedentBlock(s.formal) : dedent(s.formal),
          proofs: Object.fromEntries((s.proofs ?? []).filter((p) => p.premises.length > 0).map((p) => [proofKey(p.premises), dedent(p.text)])),
          proof: (() => {
            const p = (s.proofs ?? []).find((p) => p.premises.length === 0)
            return p ? dedent(p.text) : null
          })(),
        }
        if (s.url) base.url = s.url
        if (relProofEntries.length) base.relProofs = Object.fromEntries(relProofEntries)
        return base
      },
    )
  const relations = new Map<string, Relation>()
  for (const r of doc.relations ?? []) {
    const laws = (r.laws ?? []).filter((l): l is RelationLaw => (relationLaws as string[]).includes(l))
    const meaning = r.meaning?.trim() || undefined
    const rel: Relation = {
      name: r.name,
      label: r.label,
      symbol: r.symbol,
      style: (relationStyles as string[]).includes(r.style) ? (r.style as RelationStyle) : 'tree',
    }
    if (laws.length) rel.laws = laws
    if (meaning) rel.meaning = meaning
    relations.set(r.name, rel)
  }
  return relations.size ? { header, sentences, rawAfter, relations: [...relations.values()] } : { header, sentences, rawAfter }
}

export function leanString(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"'
}

export function sentenceCommand(s: Sentence): string {
  let line = `sentence ${s.id} ${leanString(s.text)}`
  if (s.url?.trim()) line += ` ↗ ${leanString(s.url.trim())}`
  if (s.claimed) line += ' ⊢'
  for (const g of s.froms) if (g.length) line += ' ⇐ ' + g.join(' ')
  for (const i of s.items) line += ` ${i.kind} ${i.id}`
  return line
}

/** 形式化のコマンド。`∷ 型` は名前を置く文（ADR 0081）、宣言キーワードで始まれば宣言ブロック `⦃ ... ⦄`（ADR 0130） */
export function formalCommand(id: string, formal: string): string {
  const f = formal.trim()
  if (f.startsWith('∷')) return `sentence ${id} ∷ ${indent(f.slice(1).trim())}`
  if (isDeclFormal(f)) return `sentence ${id} ⦃\n${indentBlock(f)}\n⦄`
  return `sentence ${id} ≝ ${indent(f)}`
}

/** 文書を正本の Lean ソースにする。同じ文書からは常に同じソースになる */
export function outlineToLean(o: Outline): string {
  const out: string[] = []
  const header = o.header.trim() || 'import Leanings'
  out.push(header, '')
  if (o.relations?.length) out.push(...o.relations.map(relationCommand), '')
  // 形式化は文より前に（文の定数になる）。証明は文より後に（前提と結論の定数が要る）。
  // 形式化は依存の順に並べる（書いた順や文の並びによらない。ADR 0017）
  const head = formalOrder(o.sentences)
  const hoisted = new Set(head.filter((c) => c.kind === 'sentence').map((c) => c.s.id))
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const formals = head.map((c) =>
    c.kind === 'formal' ? formalCommand(c.s.id, c.s.formal!) : sentenceCommand(byId.get(c.s.id)!),
  )
  if (formals.length) out.push(...formals, '')
  const used = new Set<string>()
  for (const s of o.sentences) {
    used.add(s.id)
    if (hoisted.has(s.id)) {
      const raw = o.rawAfter[s.id]
      if (raw) out.push('', raw, '')
      continue
    }
    out.push(sentenceCommand(s))
    const raw = o.rawAfter[s.id]
    if (raw) out.push('', raw, '')
  }
  // 文が消えても、その後ろにあった Lean のコードは残す
  for (const [id, raw] of Object.entries(o.rawAfter)) if (!used.has(id)) out.push('', raw, '')
  const proofs = o.sentences.flatMap((s) =>
    s.froms
      .filter((g) => s.proofs[proofKey(g)]?.trim())
      .map((g) => `sentence ${s.id} ⇐ ${g.join(' ')} := ${indent(s.proofs[proofKey(g)].trim())}`),
  )
  for (const s of o.sentences) if (s.proof?.trim()) proofs.push(`sentence ${s.id} := ${indent(s.proof.trim())}`)
  for (const s of o.sentences) {
    if (!s.relProofs) continue
    const emitted = new Set<string>()
    for (const it of s.items) {
      if (it.kind !== '-' && !isRelationKind(it.kind)) continue
      const k = relProofKey(it.kind, it.id)
      if (emitted.has(k)) continue
      const body = s.relProofs[k]?.trim()
      if (!body) continue
      emitted.add(k)
      proofs.push(`sentence ${s.id} ${it.kind} ${it.id} := ${indent(body)}`)
    }
  }
  if (proofs.length) out.push('', ...proofs)
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}

/** 文の ID と宣言ブロックが導入するトップレベル名 → 所有する文の ID（ADR 0130） */
export function nameOwnersOf(sentences: readonly Sentence[]): Map<string, string> {
  const owners = new Map<string, string>()
  for (const s of sentences) owners.set(s.id, s.id)
  for (const s of sentences) {
    for (const name of declaredNamesOf(s.formal)) {
      if (!owners.has(name)) owners.set(name, s.id)
    }
  }
  return owners
}

/** 項・宣言ブロックが参照する文の ID（文 ID と宣言名の両方を所有する文 ID に解決する） */
export function termOwnerRefs(term: string, owners: ReadonlyMap<string, string>, skipException = false): string[] {
  const found: string[] = []
  for (const m of term.matchAll(/[A-Za-z_][A-Za-z0-9_']*(?:\.[A-Za-z_][A-Za-z0-9_']*)*/g)) {
    const before = m.index! > 0 ? term[m.index! - 1] : ''
    if (before === '.' || /[A-Za-z0-9_']/.test(before)) continue
    if (skipException && /(?:例外|abnormal%)\s+$/.test(term.slice(0, m.index))) continue
    const token = m[0]
    const owner = owners.get(token) ?? owners.get(token.split('.')[0])
    if (owner && !found.includes(owner)) found.push(owner)
  }
  return found
}

/** 形式化の項が参照する文の ID（Lean の構文は解析せず、文の ID と同じ語を拾う） */
export function formalRefs(term: string, ids: Set<string>): string[] {
  const found: string[] = []
  for (const m of term.matchAll(/[A-Za-z_][A-Za-z0-9_']*/g)) {
    const before = m.index! > 0 ? term[m.index! - 1] : ''
    if (before === '.' || /[A-Za-z0-9_']/.test(before)) continue
    if (ids.has(m[0]) && !found.includes(m[0])) found.push(m[0])
  }
  return found
}

/**
 * ファイルの頭に書くコマンドの順（ADR 0017・0130）。形式化は、項・宣言が参照する文の定数・宣言名の後に置く。
 * 参照される未形式化の文は、本文の `sentence`（`Stmt` の定数を作る）ごと頭に移す。
 * 依存のない形式化どうしは文の並びの順。循環していれば残りは文の並びの順に出す（Lean がエラーにする）
 */
export function formalOrder(sentences: Sentence[]): { kind: 'formal' | 'sentence'; s: Sentence }[] {
  const owners = nameOwnersOf(sentences)
  const formal = new Map<string, Sentence>()
  for (const s of sentences) if (s.formal?.trim()) formal.set(s.id, s)
  const refs = new Map<string, string[]>()
  const referenced = new Set<string>()
  for (const s of formal.values()) {
    const rs = termOwnerRefs(s.formal!, owners).filter((r) => r !== s.id)
    refs.set(s.id, rs)
    for (const r of rs) referenced.add(r)
  }
  // 頭に出すもの：形式化と、形式化から参照される未形式化の文
  const nodes = sentences.filter((s) => formal.has(s.id) || referenced.has(s.id))
  const nodeIndex = new Map(nodes.map((s, i) => [s.id, i]))
  const n = nodes.length
  const inDeg = new Int32Array(n)
  const dependents: number[][] = Array.from({ length: n }, () => [])
  for (let i = 0; i < n; i++) {
    const s = nodes[i]
    if (!formal.has(s.id)) continue
    let deg = 0
    for (const d of refs.get(s.id)!) {
      const di = nodeIndex.get(d)
      if (di !== undefined) {
        deg++
        dependents[di].push(i)
      }
    }
    inDeg[i] = deg
  }
  const done = new Uint8Array(n)
  const out: { kind: 'formal' | 'sentence'; s: Sentence }[] = []
  let firstUndone = 0
  for (let step = 0; step < n; step++) {
    while (firstUndone < n && done[firstUndone]) firstUndone++
    let pick = -1
    for (let i = firstUndone; i < n; i++) {
      if (!done[i] && inDeg[i] === 0) {
        pick = i
        break
      }
    }
    if (pick < 0) pick = firstUndone
    done[pick] = 1
    const s = nodes[pick]
    out.push({ kind: formal.has(s.id) ? 'formal' : 'sentence', s })
    for (const dep of dependents[pick]) inDeg[dep]--
  }
  return out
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

/**
 * 確立した文（ADR 0020）：証明済みの組（前提 0 個の `:=` か、組の証明 `⇐ … :=`）のうち、
 * 実際に使った前提がすべて確立したものがある文。前提なしの証明はそれだけで確立。循環だけで支え合う文は確立しない（最小の不動点）。
 */
export function establishedOf(doc: { sentences: Pick<SentenceJson, 'id' | 'proofs'>[] }): Set<string> {
  const done = doc.sentences.map((s) => ({ id: s.id, groups: (s.proofs ?? []).filter((p) => p.done).map((p) => p.used ?? p.premises) }))
  const est = new Set<string>()
  for (let changed = true; changed; ) {
    changed = false
    for (const s of done)
      if (!est.has(s.id) && s.groups.some((g) => g.every((p) => est.has(p)))) {
        est.add(s.id)
        changed = true
      }
  }
  return est
}

// ---- 典型的に言える文（ADR 0049・0076）----

const EXCEPTION_RE = /(¬\s*\(?\s*)?(?:例外|abnormal%)\s+([A-Za-z_][A-Za-z0-9_'.]*)/g

/** 形式化の中の `例外 X`（x は文 X の例外）。negated は前に `¬` があるか */
export function exceptionRefs(term: string): { id: string; negated: boolean }[] {
  return [...term.matchAll(EXCEPTION_RE)].map((m) => ({ id: m[2], negated: !!m[1] }))
}

/** 典型的に言える文：限定（∖）の子を持つか、自分の例外（`例外 自分`）を使って形式化してある */
export function isTypical(s: Sentence): boolean {
  return s.items.some((i) => i.kind === '∖') || exceptionRefs(s.formal ?? '').some((r) => r.id === s.id)
}

/**
 * 典型性の仮定：形式化が「別の文 X の例外でない」（`¬ 例外 X t`）を言う文の、X の並び。
 * 典型的な法則を個体に当てはめるために書き手が引き受ける前提で、証明できない
 */
export function normalityOf(s: Sentence): string[] {
  const out: string[] = []
  for (const r of exceptionRefs(s.formal ?? '')) if (r.negated && r.id !== s.id && !out.includes(r.id)) out.push(r.id)
  return out
}
