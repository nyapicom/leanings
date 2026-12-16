// Lean の結果（Leanings.getDoc の DocJson と診断）を、画面に出す形にする。どれも純粋な関数。
import { proofKey, sameGroup, type DocJson, type SentenceJson } from './model.ts'

/** 診断のうち、ここで使うもの（LSP の Diagnostic の一部） */
export interface DiagnosticLike {
  severity?: number
  message: string
  range: { start: { line: number } }
}

export interface DocErrors {
  /** 文の ID → エラー（文の行か、その形式化の行のエラー） */
  sentences: Record<string, string>
  /** 形式化（`formal:<ID>`）・証明（`prove:<ID>`）・組の証明（`proof:<ID>|<proofKey>`）→ エラー */
  extra: Record<string, string>
}

/** エラー（severity 1）を、その行を含む文と、形式化・証明のコマンドに結びつける */
export function errorsOf(doc: DocJson, diags: DiagnosticLike[]): DocErrors {
  const sentences: Record<string, string> = {}
  const extra: Record<string, string> = {}
  const add = (m: Record<string, string>, k: string, msg: string) => (m[k] = m[k] ? m[k] + '\n' + msg : msg)
  const within = (r: SentenceJson['range'], line: number) => r.start.line <= line && line <= r.end.line
  for (const d of diags) {
    if (d.severity !== 1) continue
    const line = d.range.start.line
    const s = doc.sentences.find((s) => within(s.range, line))
    if (s) add(sentences, s.id, d.message)
    const e = (doc.extra ?? []).find((e) => within(e.range, line))
    if (!e) continue
    // 形式化のエラーは文にも出す。証明のエラーは右の欄にだけ出す
    if (e.kind === 'formal') add(sentences, e.id, d.message)
    add(extra, e.kind === 'formal' ? `formal:${e.id}` : e.derived ? `prove:${e.id}` : `proof:${e.id}|${proofKey(e.premises ?? [])}`, d.message)
  }
  return { sentences, extra }
}

/**
 * 証明済みの組の鍵（`<結論>|<proofKey>`）。証明が使った前提（ADR 0019）が書いた組と同じなら、その組も証明済み（ADR 0056 で 0055 の弱化をやめた）
 */
export function provedGroups(doc: DocJson): string[] {
  return doc.sentences.flatMap((s) =>
    (s.proofs ?? [])
      .filter((p) => p.done)
      .flatMap((p) => [
        `${s.id}|${proofKey(p.premises)}`,
        ...(p.derived ? s.froms.filter((g) => sameGroup(g, p.premises)).map((g) => `${s.id}|${proofKey(g)}`) : []),
      ]),
  )
}

/** 定義で使った文（ADR 0081）：文の ID → 形式化・証明が仮定を通さずに使った文 */
export function refsOf(doc: DocJson | null): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const s of doc?.sentences ?? []) if (s.refs?.length) m.set(s.id, s.refs)
  return m
}

/** 定義の文（ADR 0105）：形式化の型が Prop でない文。真偽を持たない */
export function definitionsOf(doc: DocJson | null): Set<string> {
  return new Set((doc?.sentences ?? []).filter((s) => s.definition).map((s) => s.id))
}

/** 済んだ証明（ADR 0019）が使った前提：結論の ID → 前提の ID（前提なしなら空の並び）。たどる組を絞るのに使う（ADR 0057） */
export function usedOf(doc: DocJson | null): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const s of doc?.sentences ?? []) {
    const p = (s.proofs ?? []).find((p) => p.derived && p.done)
    if (p) m.set(s.id, p.premises)
  }
  return m
}

/** 証明が使った前提（ADR 0019）：結論の ID → 前提の ID */
export function derivedOf(doc: DocJson): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const s of doc.sentences) {
    const p = (s.proofs ?? []).find((p) => p.derived)
    if (p?.premises.length) m.set(s.id, p.premises)
  }
  return m
}
