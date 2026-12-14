// 文の依存（ADR 0083）：依存の矢印に描く組。表示の層だけ

export type Edge = { src: string; dst: string; kind: 'premise' | 'def' }

/** 文書の依存（重複なし）。前提は書いた組と証明が使った組、def は形式化・証明が定義で使った文（ADR 0081） */
export function dependencyEdges(
  sentences: readonly { id: string; froms: readonly (readonly string[])[] }[],
  derived: ReadonlyMap<string, readonly string[]>,
  refs: ReadonlyMap<string, readonly string[]>,
): Edge[] {
  const out: Edge[] = []
  const seen = new Set<string>()
  const add = (src: string, dst: string, kind: Edge['kind']) => {
    const k = `${src}>${dst}`
    if (src === dst || seen.has(k)) return
    seen.add(k)
    out.push({ src, dst, kind })
  }
  for (const s of sentences) {
    for (const g of s.froms) for (const p of g) add(p, s.id, 'premise')
    for (const p of derived.get(s.id) ?? []) add(p, s.id, 'premise')
  }
  for (const s of sentences) for (const r of refs.get(s.id) ?? []) add(r, s.id, 'def')
  return out
}
