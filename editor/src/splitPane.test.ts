import test from 'node:test'
import assert from 'node:assert/strict'
import type { Outline } from './model.ts'
import { clampSplitRatio, emptyRefPane, reconcileRefPane, toggleSetKey, zoomRefPane } from './splitPane.ts'

const mkOutline = (): Outline => ({
  header: 'import Leanings',
  sentences: [
    { id: 's_1', text: '根', claimed: false, froms: [], items: [{ kind: '•', id: 's_2' }], formal: null, proofs: {}, proof: null },
    { id: 's_2', text: '子', claimed: false, froms: [], items: [{ kind: '•', id: 's_3' }], formal: null, proofs: {}, proof: null },
    { id: 's_3', text: '孫', claimed: false, froms: [], items: [], formal: null, proofs: {}, proof: null },
  ],
  rawAfter: {},
})

test('zoomRefPane は祖先パンくずを計算し、開いた状態をリセットする（ADR 0124）', () => {
  const o = mkOutline()
  const s0 = { ...emptyRefPane(), shown: new Set(['k1']), collapsed: new Set(['k2']) }
  const s1 = zoomRefPane(s0, 's_3', o)
  assert.equal(s1.focus, 's_3')
  assert.deepEqual(s1.trail, ['s_1', 's_2'])
  assert.equal(s1.shown.size, 0)
  assert.equal(s1.collapsed.size, 0)

  // パンくず上の祖先に戻るときは trail を切り詰める
  const s2 = zoomRefPane(s1, 's_2', o)
  assert.equal(s2.focus, 's_2')
  assert.deepEqual(s2.trail, ['s_1'])

  // null で全体に戻る
  const s3 = zoomRefPane(s2, null, o)
  assert.equal(s3.focus, null)
  assert.deepEqual(s3.trail, [])
})

test('存在しない ID へのズームは全体表示になる', () => {
  const o = mkOutline()
  const s1 = zoomRefPane(emptyRefPane(), 's_999', o)
  assert.equal(s1.focus, null)
  assert.deepEqual(s1.trail, [])
})

test('reconcileRefPane は削除されたズーム先を解除し、パンくずの欠落を除く', () => {
  const o = mkOutline()
  const s1 = zoomRefPane(emptyRefPane(), 's_3', o)
  const withoutChild: Outline = { ...o, sentences: o.sentences.filter((s) => s.id !== 's_2') }
  const r1 = reconcileRefPane(s1, withoutChild)
  assert.equal(r1.focus, 's_3')
  assert.deepEqual(r1.trail, ['s_1'])

  const withoutFocus: Outline = { ...o, sentences: o.sentences.filter((s) => s.id !== 's_3') }
  const r2 = reconcileRefPane(s1, withoutFocus)
  assert.equal(r2.focus, null)
  assert.deepEqual(r2.trail, [])
})

test('toggleSetKey と clampSplitRatio が正しく動く', () => {
  const a = toggleSetKey(new Set(), 'k')
  assert.equal(a.has('k'), true)
  assert.equal(toggleSetKey(a, 'k').has('k'), false)
  assert.equal(toggleSetKey(a, 'k', true).has('k'), true)

  assert.equal(clampSplitRatio(0.1), 0.25)
  assert.equal(clampSplitRatio(0.9), 0.75)
  assert.equal(clampSplitRatio(0.5), 0.5)
  assert.equal(clampSplitRatio(Number.NaN), 0.55)
})
