// 文を探すときの順位（ADR 0079）。文字の合い方を先に決め、同じ段の中を、よく選ぶ文・関係の多い文・短い文の順に並べる。
// 選んだ回数は時間とともに減らす（1日ごとに DECAY 倍）。記録は書き手が書いたものではないので、正本に書かず
// アプリに覚える（ワークスペースごと）。
import { recall, remember } from './util.ts'
import type { Outline, Sentence } from './model.ts'

/** 選んだ重みが1日ごとに何倍になるか（半分になるのは約2週間） */
export const DECAY = 0.95
const DAY = 24 * 60 * 60 * 1000

/** 文の ID ごとの、選んだ重みと最後に選んだ時刻 */
export type Picks = Record<string, { w: number; t: number }>

/** 今の重み */
export function pickWeight(p: Picks, id: string, now: number): number {
  const x = p[id]
  return x ? x.w * DECAY ** ((now - x.t) / DAY) : 0
}

/** 選んだことを足す（新しい記録を返す） */
export function addPick(p: Picks, id: string, now: number): Picks {
  return { ...p, [id]: { w: pickWeight(p, id, now) + 1, t: now } }
}

/** 文の関係の数（親として持つ子と、子として持たれる親） */
export function relationCounts(o: Outline): Map<string, number> {
  const n = new Map<string, number>()
  const bump = (id: string) => n.set(id, (n.get(id) ?? 0) + 1)
  for (const s of o.sentences)
    for (const c of [...s.froms.flat(), ...s.items.map((i) => i.id)]) {
      bump(s.id)
      bump(c)
    }
  return n
}

/** 文の点（大きいほど上）：よく選ぶ・関係が多い・短い */
export function sentenceRank(s: Sentence, label: string, picks: Picks, rels: Map<string, number>, now: number): number {
  return 2 * Math.log1p(pickWeight(picks, s.id, now)) + 0.5 * Math.log1p(rels.get(s.id) ?? 0) + 0.5 * (40 / (40 + label.length))
}

/** 論証の途中の文（ADR 0080）の点から引く分。同じ段の中で下げるだけで、探せなくはしない（選んだ重み 1 回ほど。ADR 0109） */
export const STEP_PENALTY = 1.5

/**
 * 文字の合い方（fuzzyScore。小さいほど良い。続けて含むものは 1000 未満）と文の点から、並べる鍵（小さいほど上）。
 * 続けて含むか・部分列で合うかの段を先に決め、段の中は文の点（合う位置が前なら少し上）
 */
export function orderKey(score: number, rank: number): number {
  const tier = score >= 1000 ? 1 : 0
  const pos = score >= 1000 ? score - 1000 : score
  return tier * 1e6 - rank * 100 + Math.min(pos, 100) * 0.5
}

// ---- 記録（ワークスペースごとにアプリに覚える） ----

let current: { ws: string; picks: Picks } = { ws: '', picks: {} }

function load(ws: string): Picks {
  try {
    return JSON.parse(recall(`picks:${ws}`) ?? '{}') as Picks
  } catch {
    return {}
  }
}

/** 開いているワークスペースを切り替える（その記録を読む） */
export function setPickWorkspace(ws: string) {
  if (current.ws !== ws) current = { ws, picks: load(ws) }
}

/** 探して文を選んだことを覚える。古い記録（重みが 0.01 未満）は捨てる */
export function recordPick(id: string, now = Date.now()) {
  if (!current.ws) return
  const next = addPick(current.picks, id, now)
  for (const k of Object.keys(next)) if (pickWeight(next, k, now) < 0.01) delete next[k]
  current = { ws: current.ws, picks: next }
  remember(`picks:${current.ws}`, JSON.stringify(next))
}

/** 文書の文の点を求める関数（開いているワークスペースの記録で） */
export function ranker(o: Outline, label: (id: string) => string, now = Date.now()): (id: string) => number {
  const rels = relationCounts(o)
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  return (id) => {
    const s = byId.get(id)
    return s ? sentenceRank(s, label(id), current.picks, rels, now) : 0
  }
}
