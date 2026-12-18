// Lean の結果（Leanings.getDoc の DocJson と診断）を、画面に出す形にする。どれも純粋な関数。
import { proofKey, sameGroup, type DocJson, type ExtraJson, type SentenceJson } from './model.ts'
import type { LspRange } from './lsp.ts'

/** 診断のうち、ここで使うもの（LSP の Diagnostic の一部） */
export interface DiagnosticLike {
  severity?: number
  message: string
  range: { start: { line: number; character?: number }; end?: { line: number; character?: number } }
}

/** 形式化・証明コマンドに紐づく診断（エラー・警告・情報。ADR 0129） */
export interface ExtraDiagEntry {
  extra: ExtraJson
  severity: 1 | 2 | 3 | 4
  message: string
  range: LspRange
}

export interface DocErrors {
  /** 文の ID → エラー（文の行か、その形式化の行のエラー） */
  sentences: Record<string, string>
  /** 形式化（`formal:<ID>`）・証明（`proof:<ID>|<proofKey>`。前提 0 個は `proof:<ID>|`）→ エラー */
  extra: Record<string, string>
}

function extraKeyOf(e: ExtraJson): string {
  if (e.kind === 'formal') return `formal:${e.id}`
  if (e.kind === 'rel_proof') return `rel:${e.id}|${e.relKind ?? ''}|${e.child ?? ''}`
  return `proof:${e.id}|${proofKey(e.premises ?? [])}`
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
    // 形式化のエラーは文にも出す。証明・関係証明のエラーは右の欄にだけ出す
    if (e.kind === 'formal') add(sentences, e.id, d.message)
    add(extra, extraKeyOf(e), d.message)
  }
  return { sentences, extra }
}

/**
 * 形式化・証明・関係証明のコマンドに含まれる全診断（エラー・警告・情報）をキーごとに集める（ADR 0129・0131）。
 * `formal:<ID>` / `proof:<ID>|<proofKey>` / `rel:<ID>|<relKind>|<child>` をキーにする
 */
export function extraDiagnosticsOf(doc: DocJson, diags: DiagnosticLike[]): Record<string, ExtraDiagEntry[]> {
  const out: Record<string, ExtraDiagEntry[]> = {}
  const within = (r: SentenceJson['range'], line: number) => r.start.line <= line && line <= r.end.line
  for (const d of diags) {
    const sev = d.severity
    if (sev !== 1 && sev !== 2 && sev !== 3 && sev !== 4) continue
    const line = d.range.start.line
    const e = (doc.extra ?? []).find((x) => within(x.range, line))
    if (!e) continue
    const key = extraKeyOf(e)
    const startChar = d.range.start.character ?? 0
    const endLine = d.range.end?.line ?? line
    const endChar = d.range.end?.character ?? startChar
    const entry: ExtraDiagEntry = {
      extra: e,
      severity: sev,
      message: d.message,
      range: { start: { line, character: startChar }, end: { line: endLine, character: endChar } },
    }
    ;(out[key] ??= []).push(entry)
  }
  return out
}

/**
 * 証明済みの組の鍵（`<結論>|<proofKey>`。前提 0 個は `<結論>|`）。
 * 書いた前提をすべて使って Lean で確かめた組だけ証明済みにする（ADR 0056・0115）
 */
export function provedGroups(doc: DocJson): string[] {
  return doc.sentences.flatMap((s) =>
    (s.proofs ?? [])
      .filter((p) => p.done && sameGroup(p.used ?? p.premises, p.premises))
      .map((p) => `${s.id}|${proofKey(p.premises)}`),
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

/**
 * 済んだ証明が使った前提の絞り込み（ADR 0057・0058・0115）。
 * - 前提 0 個の済んだ証明がある文：`"<ID>|" → []`（書いた組の前提はすべて不要）
 * - 組の済んだ証明が一部の前提しか使っていない組：`"<ID>|<proofKey>" → used`
 */
export function usedOf(doc: DocJson | null): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const s of doc?.sentences ?? []) {
    for (const p of s.proofs ?? []) {
      if (!p.done) continue
      const u = p.used ?? p.premises
      if (p.premises.length === 0) m.set(`${s.id}|`, [])
      else if (u.length < p.premises.length) m.set(`${s.id}|${proofKey(p.premises)}`, u)
    }
  }
  return m
}

/** 文 id の組 group に対する「実際に使った前提」。余計な前提がなければ undefined */
export function usedForGroup(used: ReadonlyMap<string, string[]> | undefined, id: string, group: string[]): string[] | undefined {
  if (!used) return undefined
  return used.get(`${id}|`) ?? used.get(`${id}|${proofKey(group)}`)
}
