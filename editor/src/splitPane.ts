// 2 ペイン分割（参照ペイン）の表示状態（ADR 0124）。
// メインペインと単一の Outline を共有しつつ、独立したズーム先・展開・折りたたみ状態を持つ。
import { ancestry, layout } from './layout.ts'
import type { Outline } from './model.ts'

export interface RefPaneState {
  focus: string | null
  trail: string[]
  open: ReadonlySet<string>
  shown: ReadonlySet<string>
  collapsed: ReadonlySet<string>
}

export const emptyRefPane = (): RefPaneState => ({
  focus: null,
  trail: [],
  open: new Set(),
  shown: new Set(),
  collapsed: new Set(),
})

export const MIN_SPLIT_RATIO = 0.25
export const MAX_SPLIT_RATIO = 0.75
export const DEFAULT_SPLIT_RATIO = 0.55

/** 分割比率を扱いやすい範囲に丸める */
export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio))
}

/** 参照ペインのズーム先を変える（null で全体）。表示だけの展開状態はズーム前後で引き継がない */
export function zoomRefPane(state: RefPaneState, id: string | null, outline: Outline): RefPaneState {
  if (id === state.focus) return state
  if (!id || !outline.sentences.some((s) => s.id === id)) {
    return emptyRefPane()
  }
  const idx = state.trail.indexOf(id)
  const trail = idx >= 0 ? state.trail.slice(0, idx) : (ancestry(layout(outline).roots, id) ?? [])
  return {
    focus: id,
    trail,
    open: new Set(),
    shown: new Set(),
    collapsed: new Set(),
  }
}

/** 文書が変わった後に、消えた文へのズームやパンくずを取り除く */
export function reconcileRefPane(state: RefPaneState, outline: Outline): RefPaneState {
  if (!state.focus) return state
  const exists = new Set(outline.sentences.map((s) => s.id))
  if (!exists.has(state.focus)) return emptyRefPane()
  const nextTrail = state.trail.filter((id) => exists.has(id))
  if (nextTrail.length === state.trail.length) return state
  return { ...state, trail: nextTrail }
}

/** Set の鍵を切り替える */
export function toggleSetKey(set: ReadonlySet<string>, key: string, force?: boolean): Set<string> {
  const next = new Set(set)
  const on = force ?? !next.has(key)
  if (on) next.add(key)
  else next.delete(key)
  return next
}
