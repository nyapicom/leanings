import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, outlineToLean, type Outline, type Sentence } from './model.ts'
import { clone, get } from './ops.ts'
import { layout } from './layout.ts'
import { fileOutline, homesOf, mergeOutlines, withHomes } from './workspace.ts'

const s = (id: string, extra: Partial<Sentence> = {}): Sentence => ({ ...emptySentence(id, id), ...extra })
const doc = (...sentences: Sentence[]): Outline => ({ header: 'import Leanings', rawAfter: {}, sentences })

const ws = () =>
  mergeOutlines([
    { path: '/w/A.lean', outline: { ...doc(s('a1', { items: [{ kind: '•', id: 'b1' }] }), s('a2')), rawAfter: { a2: 'def x := 1' } } },
    { path: '/w/B.lean', outline: doc(s('b1'), s('b2')) },
  ])

test('ファイルをまとめると、文はファイルの順に並び、置き場を覚える', () => {
  const o = ws()
  assert.deepEqual(o.sentences.map((x) => x.id), ['a1', 'a2', 'b1', 'b2'])
  assert.deepEqual(o.home, { a1: '/w/A.lean', a2: '/w/A.lean', b1: '/w/B.lean', b2: '/w/B.lean' })
})

test('ファイルをまたぐ関係は、どちらのファイルの正本にもそのまま書く', () => {
  const o = ws()
  const a = outlineToLean(fileOutline(o, '/w/A.lean'))
  const b = outlineToLean(fileOutline(o, '/w/B.lean'))
  assert.equal(a, 'import Leanings\n\nsentence a1 "a1" • b1\nsentence a2 "a2"\n\ndef x := 1\n')
  assert.equal(b, 'import Leanings\n\nsentence b1 "b1"\nsentence b2 "b2"\n')
})

test('新しい文は親の置き場に、親がなければ前の文の置き場に置く', () => {
  const o = clone(ws())
  get(o, 'b2')!.items.push({ kind: '•', id: 'n1' })
  o.sentences.splice(1, 0, s('n2'))
  o.sentences.push(s('n1'))
  const h = homesOf(o)
  assert.equal(h.n1, '/w/B.lean')
  assert.equal(h.n2, '/w/A.lean')
  const w = withHomes(o)
  assert.equal(withHomes(w), w)
})

test('切り取り・貼り付け（関係の付け替え）では文の置き場は変わらない', () => {
  const o = clone(ws())
  get(o, 'a1')!.items = []
  get(o, 'b2')!.items.push({ kind: '•', id: 'b1' })
  assert.equal(homesOf(o).b1, '/w/B.lean')
})

test('ワークスペースにない文を指す関係を知らせる', () => {
  const o = clone(ws())
  get(o, 'a1')!.froms = [['zz']]
  assert.ok(layout(o).warnings.some((w) => w.includes('zz')))
  assert.ok(!layout(ws()).warnings.some((w) => w.includes('b1')))
})
