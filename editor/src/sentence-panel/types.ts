// SentencePanel 配下のセクション間で共有する型・ヘルパー。
import type { LspCompletionItem } from '../lsp.ts'
import type { ExtraDiagWithSource, LeanDefinitionResult, LeanPosRequest } from '../hooks/useWorkspace.ts'
import type { LeanInfoResult } from '../LeanCodeEditor.tsx'
import { mapFileRangeToLocal, parseTryThis, type LocalDiagnostic } from '../leanDisplay.ts'
import type { Outline, Sentence } from '../model.ts'

export interface LeanQueryHandlers {
  queryLeanInfo?: (req: LeanPosRequest) => Promise<LeanInfoResult>
  queryLeanHover?: (req: LeanPosRequest) => Promise<string | null>
  queryLeanCompletion?: (req: LeanPosRequest) => Promise<LspCompletionItem[]>
  queryLeanDefinition?: (req: LeanPosRequest) => Promise<LeanDefinitionResult | null>
}

export type SentenceChangeFn = (f: (s: Sentence) => void, opts?: { render?: boolean }) => void
export type OutlineCommitFn = (f: (o: Outline) => Outline) => void

export function localDiagsFor(
  extraDiags: Record<string, ExtraDiagWithSource[]> | undefined,
  key: string,
  localText: string,
): LocalDiagnostic[] {
  const entries = extraDiags?.[key]
  if (!entries?.length) return []
  const out: LocalDiagnostic[] = []
  for (const e of entries) {
    const r = mapFileRangeToLocal(e.fileSource, e.extra, localText, e.range)
    if (!r) continue
    out.push({
      from: r.from,
      to: r.to,
      severity: e.severity,
      message: e.message,
      suggestions: parseTryThis(e.message),
    })
  }
  return out
}

export function lspPropsFor(
  handlers: LeanQueryHandlers,
  sentenceId: string,
  kind: 'formal' | 'proof' | 'rel_proof',
  premises?: string[],
  relKind?: string,
  child?: string,
) {
  const { queryLeanInfo, queryLeanHover, queryLeanCompletion, queryLeanDefinition } = handlers
  return {
    queryInfo: queryLeanInfo
      ? (localLine: number, localChar: number) =>
          queryLeanInfo({ id: sentenceId, kind, premises, relKind, child, localLine, localChar })
      : undefined,
    queryHover: queryLeanHover
      ? (localLine: number, localChar: number) =>
          queryLeanHover({ id: sentenceId, kind, premises, relKind, child, localLine, localChar })
      : undefined,
    queryCompletion: queryLeanCompletion
      ? (localLine: number, localChar: number) =>
          queryLeanCompletion({ id: sentenceId, kind, premises, relKind, child, localLine, localChar })
      : undefined,
    queryDefinition: queryLeanDefinition
      ? (localLine: number, localChar: number) =>
          queryLeanDefinition({ id: sentenceId, kind, premises, relKind, child, localLine, localChar })
      : undefined,
  }
}
