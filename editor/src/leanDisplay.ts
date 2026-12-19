// Lean の式・証明・エラー・ゴールを自然言語の文で読みやすく表示し、Unicode 入力・位置対応を支える純粋ロジック（ADR 0122）。
import { dedent, parsePieces, proofKey, type ExtraJson, type Outline, type Sentence } from './model.ts'
import type { LspRange } from './lsp.ts'

export interface ResolvedRef {
  raw: string
  id: string
  isHyp: boolean
  full: string
  short: string
}

export type LeanSegment =
  | { kind: 'text'; text: string; from: number; to: number }
  | ({ kind: 'ref'; from: number; to: number } & ResolvedRef)

/** 長い文をチップ用に短く切る */
export function shortChipLabel(text: string, max = 16): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? clean.slice(0, max) + '…' : clean
}

/**
 * 同じ先頭文字列で省略形が衝突する文を自動で長めに取り、見分けられる短縮ラベル辞書を作る（ADR 0134）。
 * 衝突がなければ従来どおり `baseMax` 文字で切る。
 */
export function buildChipLabelMap(
  labelMap: ReadonlyMap<string, string>,
  baseMax = 16,
  hardMax = 30,
): Map<string, string> {
  const clean = new Map<string, string>()
  const groups = new Map<string, string[]>()
  for (const [id, text] of labelMap.entries()) {
    const c = text.replace(/\s+/g, ' ').trim()
    clean.set(id, c)
    const s = shortChipLabel(c, baseMax)
    const list = groups.get(s)
    if (list) list.push(id)
    else groups.set(s, [id])
  }
  const out = new Map<string, string>()
  for (const [baseShort, ids] of groups.entries()) {
    if (ids.length <= 1) {
      out.set(ids[0], baseShort)
      continue
    }
    const texts = ids.map((id) => clean.get(id) ?? '')
    const distinct = new Set(texts)
    if (distinct.size <= 1) {
      for (const id of ids) out.set(id, baseShort)
      continue
    }
    // 共通接頭辞が尽きる位置から少し余裕を持って伸ばす（最大 hardMax）
    let diffAt = baseMax
    const minLen = Math.min(...texts.map((t) => t.length))
    for (let i = 0; i < minLen; i++) {
      if (texts.some((t) => t[i] !== texts[0][i])) {
        diffAt = i
        break
      }
      diffAt = minLen
    }
    const targetLen = Math.min(hardMax, Math.max(baseMax, diffAt + 6))
    for (let k = 0; k < ids.length; k++) {
      const t = texts[k]
      if (t.length <= targetLen) {
        out.set(ids[k], t)
      } else if (diffAt >= hardMax - 2) {
        // 先頭が長すぎる場合は先頭と差異部分を `…` で繋ぐ
        const headLen = Math.max(6, Math.floor(hardMax * 0.4))
        const tailBudget = Math.max(6, hardMax - headLen - 1)
        const start = Math.max(headLen, diffAt - 2)
        const tail = t.slice(start, start + tailBudget)
        const suffix = start + tailBudget < t.length ? '…' : ''
        out.set(ids[k], `${t.slice(0, headLen)}…${tail}${suffix}`)
      } else {
        out.set(ids[k], shortChipLabel(t, targetLen))
      }
    }
  }
  return out
}

/** Outline から「文 ID → 形式化テキスト（前後空白除去・未形式化除く）」の辞書を作る */
export function buildFormalMap(o: Outline): Map<string, string> {
  const out = new Map<string, string>()
  for (const s of o.sentences) {
    const f = s.formal?.trim()
    if (f) out.set(s.id, f)
  }
  return out
}

/**
 * チップ範囲に対して選択範囲が展開を要求するかを判定する（ADR 0134）。
 * カーソルがチップの左右の端に触れただけでは展開せず、内部に入ったか選択範囲が重なったときだけ展開する。
 */
export function shouldExpandChipAtRanges(
  seg: { from: number; to: number },
  ranges: readonly { from: number; to: number; empty: boolean }[],
): boolean {
  return ranges.some((r) => (r.empty ? r.from > seg.from && r.from < seg.to : r.from < seg.to && r.to > seg.from))
}

/**
 * 正本 `.lean` ソース内で指定した文 ID に属する行番号（0 始まり）の集合を返す（Lean ソース表示の強調・スクロール用）。
 */
export function findSentenceSourceLines(source: string, sentenceId: string): Set<number> {
  const result = new Set<number>()
  if (!source || !sentenceId) return result
  const lines = source.split('\n')
  const escaped = sentenceId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const headRe = new RegExp(`^sentence\\s+${escaped}(?:\\s|$)`)
  for (let i = 0; i < lines.length; i++) {
    if (!headRe.test(lines[i])) continue
    result.add(i)
    const isBlock = lines[i].includes('⦃') && !lines[i].includes('⦄')
    let j = i + 1
    while (j < lines.length) {
      const l = lines[j]
      if (isBlock) {
        result.add(j)
        if (l.trimEnd().endsWith('⦄')) {
          j++
          break
        }
        j++
      } else if (/^[ \t]+\S/.test(l)) {
        result.add(j)
        j++
      } else {
        break
      }
    }
    i = j - 1
  }
  return result
}

/** Outline から「文 ID → 表示用本文（リンク展開済み・空文除く）」の辞書を作る */
export function buildLabelMap(o: Outline): Map<string, string> {
  const raw = new Map(o.sentences.map((s) => [s.id, s.text]))
  const plain = (t: string): string =>
    parsePieces(t)
      .map((p) => (p.kind === 'str' ? p.text : p.alias || raw.get(p.target) || '…'))
      .join('')
      .trim()
  const out = new Map<string, string>()
  for (const s of o.sentences) {
    const label = plain(s.text)
    if (label) out.set(s.id, label)
  }
  return out
}

/** 仮定（premise）用の短い識別子を作る（`s_123456` → `h_123456`） */
export function hypNameFor(id: string): string {
  return id.startsWith('s_') ? 'h_' + id.slice(2) : 'h_' + id
}

/**
 * Lean の識別子を対応する文に解決する。
 * - `s_123456`（文 ID そのもの）→ isHyp: false
 * - `h_123456`（`s_123456` の仮定）または `h_<ID>` → isHyp: true
 */
export function resolveLeanIdent(
  token: string,
  labelMap: ReadonlyMap<string, string>,
  maxLen = 16,
  chipLabelMap?: ReadonlyMap<string, string>,
): ResolvedRef | null {
  const shortOf = (id: string, full: string) => chipLabelMap?.get(id) ?? shortChipLabel(full, maxLen)
  const direct = labelMap.get(token)
  if (direct) return { raw: token, id: token, isHyp: false, full: direct, short: shortOf(token, direct) }
  if (token.startsWith('h_') && token.length > 2) {
    const rest = token.slice(2)
    const exact = labelMap.get(rest)
    if (exact) return { raw: token, id: rest, isHyp: true, full: exact, short: shortOf(rest, exact) }
    const prefixed = 's_' + rest
    const sLabel = labelMap.get(prefixed)
    if (sLabel) return { raw: token, id: prefixed, isHyp: true, full: sLabel, short: shortOf(prefixed, sLabel) }
  }
  return null
}

/** チップの表示テキスト（仮定は `h:[本文]`、命題・定義は `[本文]`） */
export function chipDisplayText(ref: Pick<ResolvedRef, 'isHyp' | 'short'>): string {
  return ref.isHyp ? `h:[${ref.short}]` : `[${ref.short}]`
}

/**
 * Lean のコード・エラー・ゴール文字列から、文 ID / 仮定 ID の出現位置を切り出す。
 * 文字列リテラルの中や `.` 直後のフィールド名は置換しない
 */
export function tokenizeLeanRefs(
  text: string,
  labelMap: ReadonlyMap<string, string>,
  maxLen = 16,
  chipLabelMap?: ReadonlyMap<string, string>,
): LeanSegment[] {
  if (!text || !labelMap.size) return text ? [{ kind: 'text', text, from: 0, to: text.length }] : []
  const resolvedShort = chipLabelMap ?? buildChipLabelMap(labelMap, maxLen)
  const out: LeanSegment[] = []
  let last = 0
  let i = 0
  let inString = false
  while (i < text.length) {
    const ch = text[i]
    if (inString) {
      if (ch === '\\') i += 2
      else {
        if (ch === '"') inString = false
        i++
      }
      continue
    }
    if (ch === '"') {
      inString = true
      i++
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i
      i++
      while (i < text.length && /[A-Za-z0-9_']/.test(text[i])) i++
      const before = start > 0 ? text[start - 1] : ''
      if (before !== '.') {
        const raw = text.slice(start, i)
        const ref = resolveLeanIdent(raw, labelMap, maxLen, resolvedShort)
        if (ref) {
          if (start > last) out.push({ kind: 'text', text: text.slice(last, start), from: last, to: start })
          out.push({ kind: 'ref', from: start, to: i, ...ref })
          last = i
        }
      }
      continue
    }
    i++
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last), from: last, to: text.length })
  return out
}

/** Lean 4 でよく使うバックスラッシュ Unicode 入力テーブル */
export const LEAN_UNICODE: readonly [string, string][] = [
  ['\\forall', '∀'],
  ['\\all', '∀'],
  ['\\exists', '∃'],
  ['\\ex', '∃'],
  ['\\to', '→'],
  ['\\r', '→'],
  ['\\->', '→'],
  ['\\l', '←'],
  ['\\<-', '←'],
  ['\\iff', '↔'],
  ['\\lr', '↔'],
  ['\\<->', '↔'],
  ['\\=>', '⇒'],
  ['\\<=', '⇐'],
  ['\\and', '∧'],
  ['\\or', '∨'],
  ['\\not', '¬'],
  ['\\lnot', '¬'],
  ['\\neg', '¬'],
  ['\\top', '⊤'],
  ['\\bot', '⊥'],
  ['\\lam', 'λ'],
  ['\\fun', 'λ'],
  ['\\mapsto', '↦'],
  ['\\|->', '↦'],
  ['\\in', '∈'],
  ['\\notin', '∉'],
  ['\\sub', '⊆'],
  ['\\subseteq', '⊆'],
  ['\\ssub', '⊂'],
  ['\\sup', '⊇'],
  ['\\cup', '∪'],
  ['\\cap', '∩'],
  ['\\empty', '∅'],
  ['\\emptyset', '∅'],
  ['\\le', '≤'],
  ['\\ge', '≥'],
  ['\\ne', '≠'],
  ['\\neq', '≠'],
  ['\\equiv', '≡'],
  ['\\approx', '≈'],
  ['\\sim', '∼'],
  ['\\cong', '≅'],
  ['\\mid', '∣'],
  ['\\|', '∣'],
  ['\\la', '⟨'],
  ['\\<', '⟨'],
  ['\\ra', '⟩'],
  ['\\>', '⟩'],
  ['\\times', '×'],
  ['\\x', '×'],
  ['\\cdot', '·'],
  ['\\.', '·'],
  ['\\circ', '∘'],
  ['\\o', '∘'],
  ['\\oplus', '⊕'],
  ['\\otimes', '⊗'],
  ['\\pm', '±'],
  ['\\infty', '∞'],
  ['\\sum', '∑'],
  ['\\prod', '∏'],
  ['\\N', 'ℕ'],
  ['\\Z', 'ℤ'],
  ['\\Q', 'ℚ'],
  ['\\R', 'ℝ'],
  ['\\C', 'ℂ'],
  ['\\alpha', 'α'],
  ['\\a', 'α'],
  ['\\beta', 'β'],
  ['\\b', 'β'],
  ['\\gamma', 'γ'],
  ['\\g', 'γ'],
  ['\\delta', 'δ'],
  ['\\d', 'δ'],
  ['\\eps', 'ε'],
  ['\\epsilon', 'ε'],
  ['\\theta', 'θ'],
  ['\\mu', 'μ'],
  ['\\pi', 'π'],
  ['\\rho', 'ρ'],
  ['\\sigma', 'σ'],
  ['\\tau', 'τ'],
  ['\\phi', 'φ'],
  ['\\psi', 'ψ'],
  ['\\omega', 'ω'],
  ['\\Gamma', 'Γ'],
  ['\\Delta', 'Δ'],
  ['\\Sigma', 'Σ'],
  ['\\Omega', 'Ω'],
  ['\\::', '∷'],
  ['\\:=', '≔'],
  ['\\vdash', '⊢'],
  ['\\|-', '⊢'],
]

const UNICODE_MAP = new Map<string, string>(LEAN_UNICODE)

/** 完全一致するバックスラッシュ記法を Unicode 記号に変換する */
export function exactUnicode(abbr: string): string | undefined {
  return UNICODE_MAP.get(abbr)
}

/** 入力途中の `\\...` に前方一致する Unicode 候補を返す */
export function matchUnicodePrefix(prefix: string): { abbr: string; symbol: string }[] {
  if (!prefix.startsWith('\\')) return []
  const seen = new Set<string>()
  const out: { abbr: string; symbol: string }[] = []
  for (const [abbr, symbol] of LEAN_UNICODE) {
    if (!abbr.startsWith(prefix)) continue
    const key = `${abbr}:${symbol}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ abbr, symbol })
  }
  return out
}

/** 宣言ブロックが複数行形（1行目が `sentence s_x ⦃` で終わり、中身が次行から始まる）か（ADR 0130） */
function isMultilineBlock(lines: string[], extra: ExtraJson): boolean {
  if (!extra.block) return false
  const first = lines[extra.range.start.line] ?? ''
  return first.trimEnd().endsWith('⦃') && extra.range.start.line < extra.range.end.line
}

/** 正本ファイルの 1 行目におけるローカル入力欄の開始列（プレフィックス長）を返す */
function firstLineOffset(first: string, extra: ExtraJson): number | null {
  const from = extra.range.start.character
  if (extra.kind === 'proof' || extra.kind === 'rel_proof') {
    const idx = first.indexOf(':= ', from)
    return idx < 0 ? null : idx + 3
  }
  if (extra.block) {
    const idx = first.indexOf('⦃', from)
    if (idx < 0) return null
    return first[idx + 1] === ' ' ? idx + 2 : idx + 1
  }
  // formal: `sentence <ID> ∷ <type>` は UI 側が `∷ <type>` で始まる。`≝` は `≝ ` の直後から
  const colIdx = first.indexOf(' ∷ ', from)
  if (colIdx >= 0) return colIdx + 1
  const defIdx = first.indexOf(' ≝ ', from)
  return defIdx < 0 ? null : defIdx + 3
}

/**
 * 右パネルの入力欄のローカル位置（0 始まりの line / character）を、
 * 正本 `.lean` ファイル内の LSP Position に変換する（`$/lean/plainGoal`・`hover`・`completion`・`definition` 用）。
 */
export function mapLocalToFilePos(
  fileSource: string,
  extra: ExtraJson,
  localLine: number,
  localChar: number,
): { line: number; character: number } | null {
  const lines = fileSource.split('\n')
  const startLine = extra.range.start.line
  if (isMultilineBlock(lines, extra)) {
    const targetLine = startLine + 1 + localLine
    if (targetLine < 0 || targetLine >= lines.length) return null
    const lineText = lines[targetLine]
    const addedIndent = lineText.startsWith('  ') ? 2 : 0
    return { line: targetLine, character: Math.min(lineText.length, addedIndent + localChar) }
  }
  const targetLine = startLine + localLine
  if (targetLine < 0 || targetLine >= lines.length) return null

  if (localLine === 0) {
    const first = lines[startLine]
    const off = firstLineOffset(first, extra)
    if (off === null) return null
    return { line: startLine, character: Math.min(first.length, off + localChar) }
  }

  const lineText = lines[targetLine]
  const addedIndent = lineText.startsWith('  ') ? 2 : 0
  return { line: targetLine, character: Math.min(lineText.length, addedIndent + localChar) }
}

/**
 * 正本 `.lean` ファイル内の LSP Position を、右パネル入力欄のローカル位置（0 始まりの line / character）に逆変換する（ADR 0129・0130）。
 */
export function mapFilePosToLocal(
  fileSource: string,
  extra: ExtraJson,
  fileLine: number,
  fileChar: number,
): { line: number; character: number } | null {
  const lines = fileSource.split('\n')
  const startLine = extra.range.start.line
  const endLine = extra.range.end.line
  if (fileLine < startLine || fileLine > endLine || fileLine >= lines.length) return null

  if (isMultilineBlock(lines, extra)) {
    if (fileLine === startLine) return { line: 0, character: 0 }
    if (fileLine === endLine && lines[fileLine].trim() === '⦄') {
      const lastContent = Math.max(startLine + 1, endLine - 1)
      const lineText = lines[lastContent] ?? ''
      const addedIndent = lineText.startsWith('  ') ? 2 : 0
      return { line: lastContent - startLine - 1, character: Math.max(0, lineText.length - addedIndent) }
    }
    const lineText = lines[fileLine]
    const addedIndent = lineText.startsWith('  ') ? 2 : 0
    return { line: fileLine - startLine - 1, character: Math.max(0, fileChar - addedIndent) }
  }

  const localLine = fileLine - startLine
  if (localLine === 0) {
    const off = firstLineOffset(lines[startLine], extra)
    if (off === null) return null
    return { line: 0, character: Math.max(0, fileChar - off) }
  }
  const lineText = lines[fileLine]
  const addedIndent = lineText.startsWith('  ') ? 2 : 0
  return { line: localLine, character: Math.max(0, fileChar - addedIndent) }
}

/** ローカルの (line, character) をテキストの文字オフセットに変換する */
export function localPosToOffset(localText: string, line: number, character: number): number {
  const lines = localText.split('\n')
  const clampedLine = Math.max(0, Math.min(line, lines.length - 1))
  let offset = 0
  for (let i = 0; i < clampedLine; i++) offset += lines[i].length + 1
  return offset + Math.max(0, Math.min(character, lines[clampedLine].length))
}

/**
 * 正本 `.lean` ファイル内の LSP Range を、右パネル入力欄のローカルオフセット範囲 `{ from, to }` に変換する（ADR 0129）。
 */
export function mapFileRangeToLocal(
  fileSource: string,
  extra: ExtraJson,
  localText: string,
  range: LspRange,
): { from: number; to: number } | null {
  const s = mapFilePosToLocal(fileSource, extra, range.start.line, range.start.character)
  if (!s) return null
  const e =
    mapFilePosToLocal(fileSource, extra, range.end.line, range.end.character) ??
    (range.end.line > extra.range.end.line
      ? { line: localText.split('\n').length - 1, character: localText.split('\n').at(-1)?.length ?? 0 }
      : s)
  const from = localPosToOffset(localText, s.line, s.character)
  const to = Math.max(from, localPosToOffset(localText, e.line, e.character))
  return { from, to }
}

export interface TryThisSuggestion {
  replacement: string
  label: string
}

export interface LocalDiagnostic {
  from: number
  to: number
  severity: 1 | 2 | 3 | 4
  message: string
  suggestions: TryThisSuggestion[]
}

/**
 * Lean 4 の Info 診断メッセージ（`exact?`, `apply?`, `simp?`, `rw?` 等）から `Try this:` 提案を抽出する（ADR 0129）。
 */
export function parseTryThis(message: string): TryThisSuggestion[] {
  if (!message.includes('Try this:')) return []
  const lines = message.replace(/\r\n/g, '\n').split('\n')
  const out: TryThisSuggestion[] = []
  const seen = new Set<string>()
  const pushSuggestion = (raw: string) => {
    const cleaned = dedent(raw.replace(/^\s*\[[^\]]+\]\s*/, '')).trim()
    if (!cleaned || seen.has(cleaned)) return
    seen.add(cleaned)
    const first = cleaned.split('\n')[0]
    const label = cleaned.includes('\n') ? `${first} …` : first
    out.push({ replacement: cleaned, label })
  }
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*Try this:(.*)$/)
    if (!m) continue
    const inline = m[1].trim()
    if (inline) {
      // 1 行形式（ただし後続にインデントされた続き行があれば結合）
      const block = [inline]
      while (i + 1 < lines.length && /^[ \t]+\S/.test(lines[i + 1]) && !/^\s*Try this:/.test(lines[i + 1])) {
        i++
        block.push(lines[i])
      }
      pushSuggestion(block.join('\n'))
      continue
    }
    // 複数行形式：`Try this:` の直後からインデントされた行を集める
    const block: string[] = []
    let baseIndent: number | null = null
    while (i + 1 < lines.length) {
      const next = lines[i + 1]
      if (/^\s*Try this:/.test(next)) break
      if (!next.trim()) {
        if (block.length) block.push('')
        i++
        continue
      }
      const indent = next.length - next.trimStart().length
      if (indent === 0) break
      if (baseIndent === null) baseIndent = indent
      block.push(next.slice(Math.min(baseIndent, indent)))
      i++
    }
    while (block.length && !block[block.length - 1].trim()) block.pop()
    if (block.length) pushSuggestion(block.join('\n'))
  }
  return out
}

/**
 * `Try this:` 提案をローカルテキストの指定範囲へ適用する。複数行の提案は対象行のインデントに揃える（ADR 0129）。
 */
export function applyTryThisSuggestion(
  localText: string,
  range: { from: number; to: number },
  replacement: string,
): string {
  const from = Math.max(0, Math.min(range.from, localText.length))
  const to = Math.max(from, Math.min(range.to, localText.length))
  const lineStart = localText.lastIndexOf('\n', from - 1) + 1
  const linePrefix = localText.slice(lineStart, from)
  const indentMatch = linePrefix.match(/^[ \t]*/)
  const indent = indentMatch ? indentMatch[0] : ''
  const indented = replacement
    .split('\n')
    .map((l, idx) => (idx === 0 || !l.trim() ? l : indent + l))
    .join('\n')
  return localText.slice(0, from) + indented + localText.slice(to)
}

/** LSP の CompletionItemKind を CodeMirror のアイコン種別文字列に変換する */
export function lspCompletionKindToType(kind?: number): string | undefined {
  switch (kind) {
    case 2:
      return 'method'
    case 3:
    case 4:
      return 'function'
    case 5:
    case 10:
      return 'property'
    case 6:
      return 'variable'
    case 7:
    case 8:
    case 22:
    case 25:
      return 'type'
    case 9:
      return 'namespace'
    case 14:
      return 'keyword'
    case 21:
      return 'constant'
    default:
      return 'text'
  }
}

/**
 * 証明テキスト内に現れる仮定 `h_...` から、形式化済みの命題文 ID（自分自身・定義を除く）を出現順に取り出す（ADR 0123）。
 * 文字列リテラル内やドット直後は無視する。
 */
export function extractHypPremises(
  proofText: string,
  o: Outline,
  selfId: string,
  definitions: ReadonlySet<string>,
): string[] {
  if (!proofText) return []
  const eligible = new Set(
    o.sentences
      .filter((s) => s.id !== selfId && !!s.formal?.trim() && !definitions.has(s.id))
      .map((s) => s.id),
  )
  if (!eligible.size) return []
  const found: string[] = []
  let i = 0
  let inString = false
  while (i < proofText.length) {
    const ch = proofText[i]
    if (inString) {
      if (ch === '\\') i += 2
      else {
        if (ch === '"') inString = false
        i++
      }
      continue
    }
    if (ch === '"') {
      inString = true
      i++
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i
      i++
      while (i < proofText.length && /[A-Za-z0-9_']/.test(proofText[i])) i++
      const before = start > 0 ? proofText[start - 1] : ''
      if (before !== '.') {
        const raw = proofText.slice(start, i)
        if (raw.startsWith('h_') && raw.length > 2) {
          const rest = raw.slice(2)
          const hit = eligible.has(rest) ? rest : eligible.has('s_' + rest) ? 's_' + rest : null
          if (hit && !found.includes(hit)) found.push(hit)
        }
      }
      continue
    }
    i++
  }
  return found
}

/**
 * 組 gi の証明テキストを更新し、新たに参照された仮定 `h_...` があればその文を同じ組の前提へ自動追加する（ADR 0123）。
 * 戻り値 `added` は自動追加された前提 ID 一覧（空なら構造変化なし）。
 */
export function applyGroupProofEdit(
  s: Sentence,
  gi: number,
  nextText: string,
  o: Outline,
  definitions: ReadonlySet<string>,
): { added: string[] } {
  const g = s.froms[gi]
  if (!g) return { added: [] }
  const oldKey = proofKey(g)
  const added = extractHypPremises(nextText, o, s.id, definitions).filter((id) => !g.includes(id))
  if (added.length > 0) {
    const nextGroup = [...g, ...added]
    s.froms[gi] = nextGroup
    delete s.proofs[oldKey]
    const nextKey = proofKey(nextGroup)
    if (nextText) s.proofs[nextKey] = nextText
    else delete s.proofs[nextKey]
  } else {
    if (nextText) s.proofs[oldKey] = nextText
    else delete s.proofs[oldKey]
  }
  return { added }
}

/**
 * 前提 0 個の証明テキスト内に仮定 `h_...` が現れたら、新しい前提の組へ昇格させる（ADR 0123）。
 * 同じ前提の組が既にあればそこへ移す。戻り値 `groupIndex` は昇格先の組番号（昇格しなければ null）。
 */
export function applyEmptyProofEdit(
  s: Sentence,
  nextText: string,
  o: Outline,
  definitions: ReadonlySet<string>,
): { groupIndex: number | null } {
  const hyps = extractHypPremises(nextText, o, s.id, definitions)
  if (!hyps.length) {
    s.proof = nextText || null
    return { groupIndex: null }
  }
  const key = proofKey(hyps)
  let gi = s.froms.findIndex((g) => proofKey(g) === key)
  if (gi < 0) {
    gi = s.froms.length
    s.froms.push(hyps)
  }
  s.proof = null
  s.proofs[key] = nextText
  return { groupIndex: gi }
}
