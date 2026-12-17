// 形式化したあとに本文や限定（∖）が変わった文を検知する（ADR 0111）。
// 正本（Lean ファイル）は汚さず、ワークスペースごとの基準（localStorage）と今の文書を比べる純粋な関数。
import type { Outline, Sentence } from './model.ts'

/** 形式化が確かめられた時点の文の状態 */
export interface FormalBaseline {
  text: string
  formal: string
  /** 限定（∖）の子の ID（ソート済み） */
  qualifiers: string[]
}

export type FormalBaselines = Record<string, FormalBaseline>

/** 形式化とズレているかもしれない文の情報 */
export interface StaleInfo {
  /** 本文が基準から変わった */
  textChanged: boolean
  /** 限定（∖）の子が基準から変わった */
  qualifiersChanged: boolean
  /** 形式化を確かめたときの本文 */
  prevText: string
}

export type StaleMap = Record<string, StaleInfo>

function qualifiersOf(s: Sentence): string[] {
  return [...new Set(s.items.filter((i) => i.kind === '∖').map((i) => i.id))].sort()
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/** 文の現在の状態から基準エントリを作る */
export function baselineOf(s: Sentence): FormalBaseline {
  return { text: s.text.trim(), formal: (s.formal ?? '').trim(), qualifiers: qualifiersOf(s) }
}

/**
 * 現在の文書に合わせて基準を更新する：
 * - まだ基準がない形式化済みの文：今の状態を初期基準にする
 * - 形式化が変わった文：新しい状態を基準にする（見直し済み）
 * - 形式化が消えた文・文書から消えた文：基準から外す
 * - 形式化は同じで本文や限定だけ変わった文：基準はそのまま残す（ズレとして検知される）
 * 変化がなければ prev の参照をそのまま返す（不要な JSON.stringify / localStorage 書き込みを避ける。ADR 0126）
 */
export function syncBaselines(o: Outline, prev: FormalBaselines): FormalBaselines {
  const next: FormalBaselines = {}
  let changed = false
  let count = 0
  for (const s of o.sentences) {
    const formal = (s.formal ?? '').trim()
    if (!formal) continue
    count++
    const old = prev[s.id]
    if (!old || old.formal !== formal) {
      next[s.id] = baselineOf(s)
      changed = true
    } else {
      next[s.id] = old
    }
  }
  if (!changed && count === Object.keys(prev).length) return prev
  return next
}

/** 2 つの StaleMap が内容として等しいか（JSON.stringify を使わずに比較。ADR 0126） */
export function sameStaleMap(a: StaleMap, b: StaleMap): boolean {
  if (a === b) return true
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  for (const k of aKeys) {
    const x = a[k]
    const y = b[k]
    if (!y || x.textChanged !== y.textChanged || x.qualifiersChanged !== y.qualifiersChanged || x.prevText !== y.prevText) {
      return false
    }
  }
  return true
}

/** 指定した文（例：「合っている」を押した文、「誤訳を直す」を通した文）を今の状態で確認済みにする */
export function markChecked(o: Outline, prev: FormalBaselines, ids: readonly string[]): FormalBaselines {
  const target = new Set(ids)
  const next: FormalBaselines = { ...prev }
  for (const s of o.sentences) {
    if (!target.has(s.id)) continue
    const formal = (s.formal ?? '').trim()
    if (formal) next[s.id] = baselineOf(s)
    else delete next[s.id]
  }
  return next
}

/** 形式化はそのままなのに本文または限定（∖）が基準と異なる文を返す */
export function staleFormals(o: Outline, baselines: FormalBaselines): StaleMap {
  const out: StaleMap = {}
  for (const s of o.sentences) {
    const formal = (s.formal ?? '').trim()
    if (!formal) continue
    const base = baselines[s.id]
    if (!base || base.formal !== formal) continue
    const textChanged = s.text.trim() !== base.text
    const qualifiersChanged = !sameList(qualifiersOf(s), base.qualifiers)
    if (textChanged || qualifiersChanged) {
      out[s.id] = { textChanged, qualifiersChanged, prevText: base.text }
    }
  }
  return out
}

/** localStorage の JSON 文字列から安全に基準を読む */
export function parseBaselines(raw: string | null): FormalBaselines {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const out: FormalBaselines = {}
    for (const [id, v] of Object.entries(parsed)) {
      if (v && typeof v === 'object' && typeof (v as FormalBaseline).text === 'string' && typeof (v as FormalBaseline).formal === 'string') {
        const qs = Array.isArray((v as FormalBaseline).qualifiers) ? (v as FormalBaseline).qualifiers.filter((x): x is string => typeof x === 'string') : []
        out[id] = { text: (v as FormalBaseline).text, formal: (v as FormalBaseline).formal, qualifiers: [...qs].sort() }
      }
    }
    return out
  } catch {
    return {}
  }
}
