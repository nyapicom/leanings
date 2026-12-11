import { test } from 'node:test'
import assert from 'node:assert/strict'
import { outlineFromLean, outlineToLean, parsePieces, piecesToText, type DocJson } from './model.ts'

const source = `import Leanings

sentence s_root01 "耐久財は最上のもの以外捨てるべき"
sentence s_law001 in s_root01 "耐久財は\\"最上\\"以外捨てるべき" ⊢
sentence s_keep01 in s_root01 "食器は[[s_dg0001|耐久財]]" ⊢ ⇐ s_law001
sentence s_ex0001 in s_root01 "うちの食器は1位以外捨てても困らなかった" +
sentence s_ex0002 in s_root01 "たとえば2番目に好きな茶碗" ∋
sentence s_dg0001 "耐久財"

theorem keep_of (h : s_law001 → s_keep01) (a : s_law001) : s_keep01 := h a
`

const lines = source.split('\n')
const at = (needle: string) => {
  const line = lines.findIndex((l) => l.startsWith(needle))
  return { start: { line, character: 0 }, end: { line, character: lines[line].length } }
}

const doc: DocJson = {
  sentences: [
    { id: 's_root01', parent: null, text: '耐久財は最上のもの以外捨てるべき', claimed: false, froms: [], supports: false, exemplifies: false, formal: null, proofs: [], range: at('sentence s_root01') },
    { id: 's_law001', parent: 's_root01', text: '耐久財は"最上"以外捨てるべき', claimed: true, froms: [], supports: false, exemplifies: false, formal: null, proofs: [], range: at('sentence s_law001') },
    { id: 's_keep01', parent: 's_root01', text: '食器は[[s_dg0001|耐久財]]', claimed: true, froms: [['s_law001']], supports: false, exemplifies: false, formal: null, proofs: [], range: at('sentence s_keep01') },
    { id: 's_ex0001', parent: 's_root01', text: 'うちの食器は1位以外捨てても困らなかった', claimed: false, froms: [], supports: true, exemplifies: false, formal: null, proofs: [], range: at('sentence s_ex0001') },
    { id: 's_ex0002', parent: 's_root01', text: 'たとえば2番目に好きな茶碗', claimed: false, froms: [], supports: false, exemplifies: true, formal: null, proofs: [], range: at('sentence s_ex0002') },
    { id: 's_dg0001', parent: null, text: '耐久財', claimed: false, froms: [], supports: false, exemplifies: false, formal: null, proofs: [], range: at('sentence s_dg0001') },
  ],
  arrows: [],
  problems: [],
  extra: [],
}

test('Lean のソースから文書を組み立てる', () => {
  const o = outlineFromLean(source, doc)
  assert.equal(o.header.trim(), 'import Leanings')
  assert.deepEqual(o.roots.map((r) => r.id), ['s_root01', 's_dg0001'])
  assert.deepEqual(o.roots[0].children.map((c) => c.id), ['s_law001', 's_keep01', 's_ex0001', 's_ex0002'])
  assert.equal(o.roots[0].children[2].supports, true)
  assert.equal(o.roots[0].children[3].exemplifies, true)
  assert.match(o.rawAfter['s_dg0001'], /^theorem keep_of/)
})

test('文書から Lean のソースに戻すと、元と同じになる', () => {
  assert.equal(outlineToLean(outlineFromLean(source, doc)), source)
})

test('本文のリンクを分けて戻す', () => {
  const t = 'A は [[s_1|これ]] と [[s_2]] の話'
  const p = parsePieces(t)
  assert.equal(p.length, 5)
  assert.deepEqual(p[1], { kind: 'link', target: 's_1', alias: 'これ' })
  assert.equal(piecesToText(p), t)
})

test('前提の組（ADR 0009）', async () => {
  const { sentenceCommand, groupsAdd, groupsRemove, groupOf } = await import('./model.ts')
  const s = { id: 's_p', text: 'p', claimed: true, froms: [['s_a', 's_b'], ['s_c']], supports: false, exemplifies: false, formal: null, proofs: {}, children: [] }
  assert.equal(sentenceCommand(s, null), 'sentence s_p "p" ⊢ ⇐ s_a s_b ⇐ s_c')
  assert.deepEqual(groupsAdd([], 's_a'), [['s_a']])
  assert.deepEqual(groupsAdd([['s_a']], 's_b'), [['s_a', 's_b']])
  assert.deepEqual(groupsAdd([['s_a']], 's_b', 1), [['s_a'], ['s_b']])
  assert.deepEqual(groupsRemove([['s_a'], ['s_b', 's_a']], 's_a'), [['s_b']])
  assert.equal(groupOf([['s_a'], ['s_b']], 's_b'), 1)
})

test('形式化と証明（ADR 0011）を往復させる', async () => {
  const { outlineFromLean, outlineToLean } = await import('./model.ts')
  const src = `import Leanings

sentence s_a ≝ ∀ n : Nat, n + 0 = n
sentence s_p ≝ (∀ n : Nat, n + 0 = n) ∧
  1 = 1

sentence s_p "結論" ⊢ ⇐ s_a
sentence s_a in s_p "前提"

theorem user_thm : True := trivial

sentence s_p ⇐ s_a := by
  intro ha
  exact ⟨ha, rfl⟩
`
  const ls = src.split('\n')
  const line = (prefix: string, n = 1) => {
    const l = ls.findIndex((x) => x.startsWith(prefix))
    return { start: { line: l, character: 0 }, end: { line: l + n - 1, character: ls[l + n - 1].length } }
  }
  const d = {
    sentences: [
      { id: 's_p', parent: null, text: '結論', claimed: true, froms: [['s_a']], supports: false, exemplifies: false,
        formal: '(∀ n : Nat, n + 0 = n) ∧\n  1 = 1', proofs: [{ premises: ['s_a'], text: 'by\n  intro ha\n  exact ⟨ha, rfl⟩', done: true }],
        range: line('sentence s_p "') },
      { id: 's_a', parent: 's_p', text: '前提', claimed: false, froms: [], supports: false, exemplifies: false,
        formal: '∀ n : Nat, n + 0 = n', proofs: [], range: line('sentence s_a in') },
    ],
    arrows: [],
    problems: [],
    extra: [
      { id: 's_a', kind: 'formal' as const, range: line('sentence s_a ≝') },
      { id: 's_p', kind: 'formal' as const, range: line('sentence s_p ≝', 2) },
      { id: 's_p', kind: 'proof' as const, range: line('sentence s_p ⇐', 3) },
    ],
  }
  const o = outlineFromLean(src, d)
  assert.equal(o.header.trim(), 'import Leanings')
  assert.equal(o.roots[0].proofs['s_a'], 'by\nintro ha\nexact ⟨ha, rfl⟩')
  assert.equal(o.rawAfter['s_a'], 'theorem user_thm : True := trivial')
  // 形式化は文の順（s_p → s_a）に並べ直すので、元の順とは違ってよい。もう一度往復すれば同じ
  const once = outlineToLean(o)
  assert.match(once, /sentence s_p ≝ \(∀ n : Nat, n \+ 0 = n\) ∧\n  1 = 1\nsentence s_a ≝/)
  assert.match(once, /sentence s_p ⇐ s_a := by\n  intro ha\n  exact ⟨ha, rfl⟩\n$/)
})
