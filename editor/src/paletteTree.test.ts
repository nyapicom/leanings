import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, type Outline } from './model.ts'
import { addPremiseToGroup, isDirectPremise, removeDirectPremise, treeChildrenOf, treeParentsOf } from './paletteTree.ts'

const doc = (...sentences: Outline['sentences']): Outline => ({ header: 'import Leanings', rawAfter: {}, sentences })

test('treeChildrenOf・treeParentsOf は前提と関係の子・親を重複なく返す', () => {
  const o = doc(
    { ...emptySentence('s_a', '結論'), froms: [['s_b', 's_c']], items: [{ kind: '+', id: 's_b' }, { kind: '∋', id: 's_d' }] },
    { ...emptySentence('s_b', '途中'), froms: [['s_e']] },
    emptySentence('s_c', '前提C'),
    emptySentence('s_d', '例D'),
    emptySentence('s_e', '土台E'),
  )
  assert.deepEqual(treeChildrenOf(o, 's_a'), ['s_b', 's_c', 's_d'])
  assert.deepEqual(treeChildrenOf(o, 's_b'), ['s_e'])
  assert.deepEqual(treeChildrenOf(o, 's_e'), [])
  assert.deepEqual(treeParentsOf(o, 's_b'), ['s_a'])
  assert.deepEqual(treeParentsOf(o, 's_e'), ['s_b'])
  assert.deepEqual(treeParentsOf(o, 's_a'), [])
})

test('isDirectPremise・addPremiseToGroup・removeDirectPremise', () => {
  const o = doc(
    {
      ...emptySentence('s_a', '結論'),
      froms: [['s_b', 's_c'], ['s_d']],
      proofs: { 's_b s_c': 'p1', s_d: 'p2' },
    },
    { ...emptySentence('s_b', '途中'), froms: [['s_e']] },
    emptySentence('s_c', '前提C'),
    emptySentence('s_d', '前提D'),
    emptySentence('s_e', '土台E'),
    emptySentence('s_f', '新前提F'),
  )
  // 直接の前提と間接の葉を見分ける
  assert.equal(isDirectPremise(o, 's_a', 's_b'), true)
  assert.equal(isDirectPremise(o, 's_a', 's_e'), false)

  // 既存組へ追加・新しい組へ追加
  const added1 = addPremiseToGroup(o, 's_a', 's_f', 0)
  assert.deepEqual(added1.sentences[0].froms[0], ['s_b', 's_c', 's_f'])
  const added2 = addPremiseToGroup(o, 's_a', 's_f', 2)
  assert.deepEqual(added2.sentences[0].froms[2], ['s_f'])

  // 直接の前提を外すと組から消え、変わった組の証明だけ外れ、別組の証明は残る
  const removed = removeDirectPremise(o, 's_a', 's_b')
  assert.deepEqual(removed.sentences[0].froms, [['s_c'], ['s_d']])
  assert.deepEqual(removed.sentences[0].proofs, { s_d: 'p2' })

  // 1文だけの組を外すと組ごと消える
  const removedGroup = removeDirectPremise(removed, 's_a', 's_d')
  assert.deepEqual(removedGroup.sentences[0].froms, [['s_c']])
  assert.deepEqual(removedGroup.sentences[0].proofs, {})

  // 間接の葉に対しては何もしない
  assert.equal(removeDirectPremise(o, 's_a', 's_e'), o)
})
