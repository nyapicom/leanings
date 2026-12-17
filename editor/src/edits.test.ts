import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, type Outline } from './model.ts'
import {
  applyEdits,
  commandKeys,
  describeError,
  editKey,
  editNeeds,
  editProblem,
  linkedGroups,
  newIds,
  parseEdits,
  parseImports,
  parseRelations,
  pruneEdits,
  rangesOverlap,
  realizeIds,
  staleKeys,
  treeText,
  unchanged,
} from './edits.ts'

const doc = (...sentences: Outline['sentences']): Outline => ({ header: 'import Leanings', rawAfter: {}, sentences })

test('parseRelations は前提組・記号・マイナス/バックスラッシュ異体字・名前付き関係を読む', () => {
  const r = parseRelations('⊢ ⇐ s_a s_b ∋ s_c − s_d \\ s_e ⟨order⟩ s_f -- comment')
  assert.deepEqual(r, {
    claimed: true,
    froms: [['s_a', 's_b']],
    items: [
      { kind: '∋', id: 's_c' },
      { kind: '-', id: 's_d' },
      { kind: '∖', id: 's_e' },
      { kind: '⟨order⟩', id: 's_f' },
    ],
  })
  assert.equal(parseRelations('???'), null)
})

test('parseEdits と parseImports は leanings-edits を優先し、名前宣言 ∷ や複数行証明・スコープ制限を扱う', () => {
  const answer = [
    '説明文',
    '```lean',
    'sentence s_ignored ≝ True',
    '```',
    '```leanings-edits',
    'import Mathlib.Data.Real.Basic',
    'import Mathlib.Data.Real.Basic -- duplicate',
    'sentence s_a "新しい本文" ⇐ s_b',
    'sentence s_name ∷ Nat → Prop',
    'sentence s_a ≝ True',
    'sentence s_a ⇐ s_b :=',
    '  by',
    '    intro h',
    '    trivial',
    'sentence s_c := trivial',
    '```',
  ].join('\n')

  assert.deepEqual(parseImports(answer), ['Mathlib.Data.Real.Basic'])

  const edits = parseEdits(answer, ['text', 'children', 'formal', 'proof'])
  assert.equal(edits.length, 5)
  assert.deepEqual(edits[0], { kind: 'text', id: 's_a', text: '新しい本文', claimed: false, froms: [['s_b']], items: [] })
  assert.deepEqual(edits[1], { kind: 'formal', id: 's_name', text: '∷ Nat → Prop' })
  assert.deepEqual(edits[2], { kind: 'formal', id: 's_a', text: 'True' })
  assert.deepEqual(edits[3], { kind: 'groupProof', id: 's_a', group: ['s_b'], text: 'by\nintro h\ntrivial' })
  assert.deepEqual(edits[4], { kind: 'proof', id: 's_c', text: 'trivial' })

  // formal のみ許可すると他は落ちる
  const onlyFormal = parseEdits(answer, ['formal'])
  assert.deepEqual(onlyFormal.map((e) => e.id), ['s_name', 's_a'])
})

test('新しい文の検知・realizeIds・applyEdits（関係と組の証明の同時追加）', () => {
  const o = doc(emptySentence('s_root', '結論'))
  const edits = parseEdits(
    [
      '```leanings-edits',
      'sentence s_root "結論" ⇐ new_1',
      'sentence new_1 "根拠（[[new_1]]）"',
      'sentence new_1 ≝ True',
      'sentence s_root ≝ True',
      'sentence s_root ⇐ new_1 := by intro h_new_1; exact h_new_1',
      '```',
    ].join('\n'),
    ['text', 'children', 'formal', 'proof'],
  )

  assert.deepEqual([...newIds(o, edits)], ['new_1'])
  for (const e of edits) assert.equal(editProblem(o, e, edits), undefined)

  // 仮の ID を実際の ID に置換（本文リンクと証明内の h_new_1 も替わる）
  let seq = 0
  const realized = realizeIds(o, edits, () => `s_real${++seq}`)
  const after = applyEdits(o, realized)
  const root = after.sentences.find((s) => s.id === 's_root')!
  const child = after.sentences.find((s) => s.id === 's_real1')!
  assert.deepEqual(root.froms, [['s_real1']])
  assert.equal(root.proofs['s_real1'], 'by intro h_s_real1; exact h_s_real1')
  assert.equal(child.text, '根拠（[[s_real1]]）')
  assert.equal(child.formal, 'True')
})

test('editProblem は未知の参照・孤立した新しい文・arrange による迷子化を検知する', () => {
  const o = doc(
    { ...emptySentence('s_p', '親'), items: [{ kind: '•', id: 's_c' }] },
    emptySentence('s_c', '子'),
  )
  // 未知の文への参照
  assert.ok(editProblem(o, { kind: 'text', id: 's_p', text: '親', items: [{ kind: '•', id: 's_missing' }] }))
  // どの案からも指されない新しい文
  assert.ok(editProblem(o, { kind: 'text', id: 'new_orphan', text: '孤立' }))
  // arrange で既存の子を外し、他のどの文にも移さないと迷子エラー
  const loseChild = { kind: 'arrange' as const, id: 's_p', text: '親', claimed: false, froms: [], items: [] }
  assert.ok(editProblem(o, loseChild, [loseChild]))
})

test('linkedGroups・editNeeds・pruneEdits が依存関係と部分適用を正しく扱う', () => {
  const o = doc(emptySentence('s_a', '親'))
  const edits = parseEdits(
    [
      '```leanings-edits',
      'sentence s_a "親" ⇐ new_1 + new_2',
      'sentence new_1 "子1（[[new_2]]）"',
      'sentence new_2 "子2"',
      'sentence s_a ⇐ new_1 := trivial',
      '```',
    ].join('\n'),
    ['text', 'children', 'formal', 'proof'],
  )

  const needs = editNeeds(o, edits)
  assert.deepEqual(needs.get('text:new_1')?.parents, ['text:s_a'])
  assert.deepEqual(needs.get('text:new_1')?.requires, ['text:new_2'])
  assert.deepEqual(needs.get('groupProof:s_a|new_1')?.requires, ['text:s_a'])

  // new_2 を選ばなかったとき、pruneEdits が s_a から new_2 の関係を外す
  const chosen = edits.filter((e) => e.id !== 'new_2')
  const pruned = pruneEdits(o, chosen)
  const parentEdit = pruned.find((e) => e.id === 's_a' && e.kind === 'text')!
  assert.deepEqual(parentEdit.kind === 'text' ? parentEdit.items : [], [])
  assert.deepEqual(parentEdit.kind === 'text' ? parentEdit.froms : [], [['new_1']])

  // arrange で子を並べ替える複数案は1グループにまとまる
  const o2 = doc(
    { ...emptySentence('s_1', '1'), items: [{ kind: '•', id: 's_x' }] },
    emptySentence('s_2', '2'),
    emptySentence('s_x', 'x'),
  )
  const move = [
    { kind: 'arrange' as const, id: 's_1', text: '1', claimed: false, froms: [], items: [] },
    { kind: 'arrange' as const, id: 's_2', text: '2', claimed: false, froms: [], items: [{ kind: '•' as const, id: 's_x' }] },
  ]
  const g = linkedGroups(o2, move)
  assert.equal(g.get('arrange:s_1'), g.get('arrange:s_2'))
})

test('unchanged・staleKeys・rangesOverlap・commandKeys・describeError・treeText', () => {
  const s = { ...emptySentence('s_a', '本文'), formal: 'True', proof: 'trivial' }
  const o = doc(s, { ...emptySentence('s_b', '子'), claimed: true })

  assert.equal(unchanged(o, { kind: 'formal', id: 's_a', text: '  True  ' }), true)
  assert.equal(unchanged(o, { kind: 'formal', id: 's_a', text: 'False' }), false)

  const changed = doc({ ...s, text: '変更後' }, o.sentences[1])
  const e1 = { kind: 'formal' as const, id: 's_a', text: 'False' }
  const e2 = { kind: 'formal' as const, id: 's_b', text: 'True' }
  assert.deepEqual([...staleKeys(o, changed, [e1, e2])], [editKey(e1)])

  assert.equal(rangesOverlap(['s_a'], ['s_b']), false)
  assert.equal(rangesOverlap(['s_a', 's_b'], ['s_b']), true)
  assert.equal(rangesOverlap(null, ['s_a']), true)

  const src = [
    'import Leanings',
    'import Mathlib.Data.Real.Basic',
    'sentence s_a "本文"',
    'sentence s_a ≝',
    '  True',
    'sentence s_a :=',
    '  trivial',
  ].join('\n')
  const keys = commandKeys(src)
  assert.deepEqual(keys, ['other', 'import:Mathlib.Data.Real.Basic', 'sentence:s_a', 'formal:s_a', 'formal:s_a', 'proof:s_a', 'proof:s_a'])
  assert.ok(describeError(keys, { line: 4, message: 'err' }).includes('s_a'))
  assert.ok(describeError(keys, { line: 1, message: 'missing' }).includes('Mathlib.Data.Real.Basic'))

  const tree = treeText(doc({ ...s, items: [{ kind: '+', id: 's_b' }] }, o.sentences[1]), ['s_a'])
  assert.equal(tree, '本文\n  + ⊢ 子')
})
