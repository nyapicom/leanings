// Lean の式・証明・エラー・ゴールを自然言語の文で読みやすく表示し、Unicode 入力・位置対応を支える純粋ロジック（ADR 0122）。
import { parsePieces, proofKey, type ExtraJson, type Outline, type Sentence } from './model.ts'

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
): ResolvedRef | null {
  const direct = labelMap.get(token)
  if (direct) return { raw: token, id: token, isHyp: false, full: direct, short: shortChipLabel(direct, maxLen) }
  if (token.startsWith('h_') && token.length > 2) {
    const rest = token.slice(2)
    const exact = labelMap.get(rest)
    if (exact) return { raw: token, id: rest, isHyp: true, full: exact, short: shortChipLabel(exact, maxLen) }
    const prefixed = 's_' + rest
    const sLabel = labelMap.get(prefixed)
    if (sLabel) return { raw: token, id: prefixed, isHyp: true, full: sLabel, short: shortChipLabel(sLabel, maxLen) }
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
): LeanSegment[] {
  if (!text || !labelMap.size) return text ? [{ kind: 'text', text, from: 0, to: text.length }] : []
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
        const ref = resolveLeanIdent(raw, labelMap, maxLen)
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

/**
 * 右パネルの入力欄のローカル位置（0 始まりの line / character）を、
 * 正本 `.lean` ファイル内の LSP Position に変換する（`$/lean/plainGoal`・`hover` 用）。
 */
export function mapLocalToFilePos(
  fileSource: string,
  extra: ExtraJson,
  localLine: number,
  localChar: number,
): { line: number; character: number } | null {
  const lines = fileSource.split('\n')
  const startLine = extra.range.start.line
  const targetLine = startLine + localLine
  if (targetLine < 0 || targetLine >= lines.length) return null

  if (localLine === 0) {
    const first = lines[startLine]
    const from = extra.range.start.character
    if (extra.kind === 'proof') {
      const idx = first.indexOf(':= ', from)
      if (idx < 0) return null
      return { line: startLine, character: Math.min(first.length, idx + 3 + localChar) }
    }
    // formal: `sentence <ID> ∷ <type>` は UI 側が `∷ <type>` で始まる。`≝` は `≝ ` の直後から
    const colIdx = first.indexOf(' ∷ ', from)
    if (colIdx >= 0) {
      return { line: startLine, character: Math.min(first.length, colIdx + 1 + localChar) }
    }
    const defIdx = first.indexOf(' ≝ ', from)
    if (defIdx < 0) return null
    return { line: startLine, character: Math.min(first.length, defIdx + 3 + localChar) }
  }

  const lineText = lines[targetLine]
  const addedIndent = lineText.startsWith('  ') ? 2 : 0
  return { line: targetLine, character: Math.min(lineText.length, addedIndent + localChar) }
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
