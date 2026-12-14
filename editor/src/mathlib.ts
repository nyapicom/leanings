// Mathlib を取ってくる進み具合の表示（ADR 0071）。
import { T } from './i18n/index.ts'

/** Mathlib を取ってくる進み具合（Rust の mathlib::Progress。ADR 0071） */
export interface MathlibProgress {
  phase: 'start' | 'clone' | 'build' | 'download' | 'decompress'
  done: number
  total: number
  detail: string
}

/** 進み具合の文言（分かれば割合も） */
export function mathlibProgressText(p: MathlibProgress): string {
  const label = T.app.mathlibPhase[p.phase](p.detail)
  return p.total ? T.app.mathlibRatio(label, p.done, p.total, Math.floor((100 * p.done) / p.total)) : label
}
