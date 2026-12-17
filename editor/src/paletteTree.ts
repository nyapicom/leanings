// パレットの木たどり（ADR 0079）と前提欄の直接前提操作（追加・削除）の純粋ロジック。
import { proofKey, type Outline } from './model.ts'
import { addRel, get, update } from './ops.ts'

/** 文 id の直接の子（前提の組＋関係の子、重複なし・自分自身を除く） */
export function treeChildrenOf(o: Outline, id: string): string[] {
  const s = get(o, id)
  if (!s) return []
  const out: string[] = []
  for (const c of [...s.froms.flat(), ...s.items.map((i) => i.id)]) {
    if (c !== id && !out.includes(c) && get(o, c)) out.push(c)
  }
  return out
}

/** 文 id を子として指しているすべての親（文書の並び順、重複なし・自分自身を除く） */
export function treeParentsOf(o: Outline, id: string): string[] {
  const out: string[] = []
  for (const s of o.sentences) {
    if (s.id === id) continue
    if (s.froms.some((g) => g.includes(id)) || s.items.some((i) => i.id === id)) out.push(s.id)
  }
  return out
}

/** premiseId が conclusionId の直接の前提（froms のいずれかの組に含まれる）か */
export function isDirectPremise(o: Outline, conclusionId: string, premiseId: string): boolean {
  const s = get(o, conclusionId)
  return !!s && s.froms.some((g) => g.includes(premiseId))
}

/** conclusionId の前提の組 group（組の数以上なら新しい組）に premiseId を足す */
export function addPremiseToGroup(o: Outline, conclusionId: string, premiseId: string, group = 0): Outline {
  return addRel(o, conclusionId, { kind: 'premise', group }, premiseId)
}

/**
 * conclusionId の直接の前提から premiseId を外す（該当するすべての組から外し、空になった組は消す）。
 * 変わった組の証明キーは古いまま残らないように外す
 */
export function removeDirectPremise(o: Outline, conclusionId: string, premiseId: string): Outline {
  if (!isDirectPremise(o, conclusionId, premiseId)) return o
  return update(o, conclusionId, (s) => {
    const nextFroms: string[][] = []
    const nextProofs: Record<string, string> = {}
    for (const g of s.froms) {
      if (!g.includes(premiseId)) {
        nextFroms.push(g)
        const k = proofKey(g)
        if (s.proofs[k] !== undefined) nextProofs[k] = s.proofs[k]
      } else {
        const ng = g.filter((x) => x !== premiseId)
        if (ng.length) nextFroms.push(ng)
      }
    }
    s.froms = nextFroms
    s.proofs = nextProofs
  })
}
