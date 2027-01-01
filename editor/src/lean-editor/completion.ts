// Lean エディタの補完ソース（Unicode `\...`、文・仮定 `@...` / `s_` / `h_`、LSP 補完）。
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { T } from '../i18n/index.ts'
import type { LspCompletionItem } from '../lsp.ts'
import { hypNameFor, lspCompletionKindToType, matchUnicodePrefix } from '../leanDisplay.ts'
import { fuzzyScore } from '../fuzzy.ts'
import { appendChipFormattedText } from './chips.ts'

export function makeCompletionSource(
  labelMapRef: { current: ReadonlyMap<string, string> },
  chipLabelMapRef: { current: ReadonlyMap<string, string> | undefined },
  formalMapRef: { current: ReadonlyMap<string, string> | undefined },
  readableRef: { current: boolean },
  premisesRef: { current: readonly string[] },
  formalPropIdsRef: { current: readonly string[] },
  isProofRef: { current: boolean },
) {
  const buildInfo = (lbl: string, rawId: string, formal?: string) => () => {
    const dom = document.createElement('div')
    dom.className = 'lean-completion-info'
    const textEl = document.createElement('div')
    textEl.className = 'lean-completion-text'
    textEl.textContent = lbl
    dom.appendChild(textEl)
    if (formal) {
      const fEl = document.createElement('pre')
      fEl.className = 'lean-completion-formal'
      appendChipFormattedText(
        fEl,
        formal,
        labelMapRef.current,
        readableRef.current,
        undefined,
        formalMapRef.current,
        chipLabelMapRef.current,
      )
      dom.appendChild(fEl)
    }
    const idEl = document.createElement('div')
    idEl.className = 'lean-completion-id'
    idEl.textContent = rawId
    dom.appendChild(idEl)
    return dom
  }

  return (ctx: CompletionContext): CompletionResult | null => {
    // 1. Unicode 記法（`\forall` 等）
    const uni = ctx.matchBefore(/\\[A-Za-z0-9_<>:=|.-]*/)
    if (uni && (uni.text.length >= 2 || ctx.explicit)) {
      const cands = matchUnicodePrefix(uni.text)
      if (!cands.length) return null
      return {
        from: uni.from,
        options: cands.map((c) => ({
          label: `${c.symbol}  ${c.abbr}`,
          detail: c.abbr,
          apply: c.symbol,
          boost: c.abbr === uni.text ? 99 : 0,
        })),
        filter: false,
      }
    }

    // 2. `@` または `s_` / `h_` からの文・仮定補完
    const refMatch = ctx.matchBefore(/(?:@[^\s()[\]{},:;]*|(?:h_|s_)[A-Za-z0-9_]*)/)
    if (!refMatch) return null
    const raw = refMatch.text
    const isAt = raw.startsWith('@')
    const query = isAt ? raw.slice(1) : raw
    const map = labelMapRef.current
    const fMap = formalMapRef.current
    const premises = premisesRef.current
    const premSet = new Set(premises)
    const options: Completion[] = []

    const bestScore = (q: string, ...targets: string[]): number | null => {
      let best: number | null = null
      for (const t of targets) {
        const s = fuzzyScore(q, t)
        if (s !== null && (best === null || s > best)) best = s
      }
      return best
    }

    // 組の前提は仮定 `h_...` として最上位に提示
    for (const pid of premises) {
      const lbl = map.get(pid) ?? pid
      const hName = hypNameFor(pid)
      const score = query ? bestScore(query, lbl, hName, pid) : 1
      if (query && score === null && !raw.startsWith('h_')) continue
      options.push({
        label: `h:[${lbl}]`,
        detail: hName,
        info: buildInfo(lbl, hName, fMap?.get(pid)),
        type: 'variable',
        apply: hName,
        boost: 60 + Math.max(0, score ?? 0),
      })
    }

    // 証明欄では、他の形式化済み命題も `h_...`（選ぶと自動で前提に追加）として提示（ADR 0123）
    if (isProofRef.current && !raw.startsWith('s_')) {
      for (const pid of formalPropIdsRef.current) {
        if (premSet.has(pid)) continue
        const lbl = map.get(pid) ?? pid
        const hName = hypNameFor(pid)
        const score = query ? bestScore(query, lbl, hName, pid) : 0
        if (query && score === null) continue
        options.push({
          label: `h:[${lbl}]`,
          detail: `${hName} (${T.leanEditor.autoAddPremise})`,
          info: buildInfo(lbl, hName, fMap?.get(pid)),
          type: 'variable',
          apply: hName,
          boost: 35 + Math.max(0, score ?? 0),
        })
      }
    }

    // 全文から `s_...` を検索
    if (!raw.startsWith('h_')) {
      for (const [id, lbl] of map.entries()) {
        const score = query ? bestScore(query, lbl, id) : 0
        if (query && score === null) continue
        options.push({
          label: `[${lbl}]`,
          detail: id,
          info: buildInfo(lbl, id, fMap?.get(id)),
          type: 'constant',
          apply: id,
          boost: (premSet.has(id) ? 20 : 0) + Math.max(0, score ?? 0),
        })
      }
    }

    if (!options.length) return null
    options.sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0))
    return {
      from: refMatch.from,
      options: options.slice(0, 30),
      filter: false,
    }
  }
}

export function makeLspCompletionSource(
  queryCompletionRef: { current: ((localLine: number, localChar: number) => Promise<LspCompletionItem[]>) | undefined },
  labelMapRef: { current: ReadonlyMap<string, string> },
) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const query = queryCompletionRef.current
    if (!query) return null
    // Unicode（`\`）や文テキスト検索（`@`）の入力中はローカル補完に任せる
    if (ctx.matchBefore(/\\[A-Za-z0-9_<>:=|.-]*$/) || ctx.matchBefore(/@[^\s()[\]{},:;]*$/)) return null

    const dotMatch = ctx.matchBefore(/\.[A-Za-z0-9_']*$/)
    const wordMatch = ctx.matchBefore(/[A-Za-z_][A-Za-z0-9_']*$/)
    if (!ctx.explicit) {
      if (!dotMatch && (!wordMatch || wordMatch.text.length < 2)) return null
      // `s_` / `h_` はローカルの文補完が高速に出るので、タイプ中は LSP を待たない（Ctrl+Space なら呼ぶ）
      if (!dotMatch && wordMatch && /^(?:s_|h_)/.test(wordMatch.text)) return null
      // 連続入力中の無駄な LSP リクエストを抑える
      await new Promise<void>((r) => window.setTimeout(r, 180))
      if (ctx.aborted) return null
    }

    const ln = ctx.state.doc.lineAt(ctx.pos)
    const items = await query(ln.number - 1, ctx.pos - ln.from)
    if (ctx.aborted || !items.length) return null

    const from = dotMatch ? dotMatch.from + 1 : wordMatch ? wordMatch.from : ctx.pos
    const map = labelMapRef.current
    const options: Completion[] = items.slice(0, 50).map((it) => {
      const sentLabel = map.get(it.label)
      const detailParts: string[] = []
      if (sentLabel) detailParts.push(`[${sentLabel}]`)
      if (it.detail) {
        const clean = it.detail.replace(/\s+/g, ' ').trim()
        detailParts.push(clean.length > 56 ? clean.slice(0, 56) + '…' : clean)
      }
      const applyText = it.textEdit?.newText ?? it.insertText ?? it.label
      return {
        label: it.label,
        detail: detailParts.join(' ') || undefined,
        info: it.documentation?.trim() || undefined,
        type: lspCompletionKindToType(it.kind),
        apply: applyText,
      }
    })
    return { from, options }
  }
}
