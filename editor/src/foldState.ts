// 折りたたみ・展開状態の永続化（ADR 0136）。
// 表示の層の状態（collapsed・shown・open）だけをワークスペースごとに localStorage へ記録し、
// 正本（.lean）や取り消し履歴には入れない。
import type { Outline } from './model.ts'
import { normalizePath } from './util.ts'

/** 全体表示（focus === null）の折りたたみ・展開状態 */
export interface FoldState {
  /** 一般の子を折りたたんでいる出現の鍵（ADR 0120） */
  collapsed: ReadonlySet<string>
  /** 支え（∵・+・def）を出している出現の鍵（ADR 0035） */
  shown: ReadonlySet<string>
  /** 2回目以降の出現をその場で開いている鍵（ADR 0016） */
  open: ReadonlySet<string>
}

export function emptyFoldState(): FoldState {
  return { collapsed: new Set(), shown: new Set(), open: new Set() }
}

export function cloneFoldState(s: FoldState): FoldState {
  return { collapsed: new Set(s.collapsed), shown: new Set(s.shown), open: new Set(s.open) }
}

/** ワークスペースごとの保存鍵（パス区切りと末尾スラッシュの揺らぎを吸収） */
export function foldStorageKey(dir: string): string {
  const norm = normalizePath(dir).replace(/\/+$/, '')
  return `fold:${norm || '/'}`
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

/** 2 つの FoldState が内容として等しいか */
export function sameFoldState(a: FoldState, b: FoldState): boolean {
  return sameSet(a.collapsed, b.collapsed) && sameSet(a.shown, b.shown) && sameSet(a.open, b.open)
}

/** localStorage へ保存する JSON 文字列を作る */
export function serializeFoldState(s: FoldState): string {
  return JSON.stringify({
    collapsed: [...s.collapsed],
    shown: [...s.shown],
    open: [...s.open],
  })
}

function stringSet(v: unknown): Set<string> {
  if (!Array.isArray(v)) return new Set()
  return new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))
}

/** localStorage の JSON 文字列から安全に読む */
export function parseFoldState(raw: string | null): FoldState {
  if (!raw) return emptyFoldState()
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return emptyFoldState()
    const rec = parsed as Record<string, unknown>
    return {
      collapsed: stringSet(rec.collapsed),
      shown: stringSet(rec.shown),
      open: stringSet(rec.open),
    }
  } catch {
    return emptyFoldState()
  }
}

/** 出現の鍵（`/root:id/...`）に含まれるすべての文 ID が文書に存在するか */
function keyMatchesOutline(key: string, ids: ReadonlySet<string>): boolean {
  if (!key.startsWith('/')) return false
  const parts = key.split('/').slice(1)
  if (!parts.length) return false
  for (const part of parts) {
    const colon = part.lastIndexOf(':')
    if (colon < 0) return false
    const id = part.slice(colon + 1)
    if (!ids.has(id)) return false
  }
  return true
}

/**
 * 現在の文書に存在しない文を含む鍵を取り除く。
 * 親が折りたたまれていて現在の配置には出ていない子の鍵も、文が存在する限り残す。
 */
export function pruneFoldState(s: FoldState, o: Outline): FoldState {
  if (!s.collapsed.size && !s.shown.size && !s.open.size) return s
  const ids = new Set(o.sentences.map((x) => x.id))
  const filter = (set: ReadonlySet<string>): ReadonlySet<string> => {
    let dropped = false
    const out = new Set<string>()
    for (const k of set) {
      if (keyMatchesOutline(k, ids)) out.add(k)
      else dropped = true
    }
    return dropped ? out : set
  }
  const collapsed = filter(s.collapsed)
  const shown = filter(s.shown)
  const open = filter(s.open)
  if (collapsed === s.collapsed && shown === s.shown && open === s.open) return s
  return { collapsed, shown, open }
}
