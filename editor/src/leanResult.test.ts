import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorsOf, provedGroups, usedForGroup, usedOf } from './leanResult.ts'
import type { DocJson, SentenceJson } from './model.ts'

const range = (a: number, b: number): SentenceJson['range'] => ({ start: { line: a, character: 0 }, end: { line: b, character: 0 } })
const sentence = (id: string, line: number, extra: Partial<SentenceJson> = {}): SentenceJson => ({
  id,
  text: id,
  claimed: false,
  froms: [],
  items: [],
  formal: null,
  proofs: [],
  range: range(line, line),
  ...extra,
})

test('エラーを文と形式化・証明に結びつける', () => {
  const doc: DocJson = {
    sentences: [sentence('a', 2), sentence('b', 3, { froms: [['a']] })],
    arrows: [],
    problems: [],
    extra: [
      { id: 'a', kind: 'formal', range: range(1, 1) },
      { id: 'b', kind: 'proof', premises: ['a'], range: range(5, 6) },
      { id: 'a', kind: 'proof', premises: [], range: range(7, 7) },
    ],
  }
  const d = (line: number, message: string, severity = 1) => ({ severity, message, range: { start: { line } } })
  const r = errorsOf(doc, [d(1, '形式化'), d(3, '本文'), d(6, '組'), d(7, '証明'), d(3, '警告', 2)])
  assert.deepEqual(r.sentences, { a: '形式化', b: '本文' })
  assert.deepEqual(r.extra, { 'formal:a': '形式化', 'proof:b|a': '組', 'proof:a|': '証明' })
})

test('証明済みの組：書いた前提をすべて使った組と前提 0 個の証明だけ証明済み', () => {
  const doc: DocJson = {
    sentences: [
      sentence('c', 1, {
        froms: [['a', 'b']],
        proofs: [
          { premises: ['a', 'b'], text: '', done: true, used: ['a', 'b'] },
          { premises: ['x'], text: '', done: false },
        ],
      }),
    ],
    arrows: [],
    problems: [],
    extra: [],
  }
  assert.deepEqual(provedGroups(doc), ['c|a b'])
  assert.equal(usedOf(doc).size, 0)
})

test('証明済みの組：使った前提が書いた組より少ないなら、その組は証明済みにせず usedOf に記録する（ADR 0056・0115）', () => {
  const doc: DocJson = {
    sentences: [
      sentence('c', 1, {
        froms: [['a'], ['a', 'b']],
        proofs: [{ premises: [], text: '', done: true, used: [] }],
      }),
      sentence('d', 2, {
        froms: [['a', 'b']],
        proofs: [{ premises: ['a', 'b'], text: '', done: true, used: ['a'] }],
      }),
    ],
    arrows: [],
    problems: [],
    extra: [],
  }
  assert.deepEqual(provedGroups(doc), ['c|'])
  const used = usedOf(doc)
  assert.deepEqual(usedForGroup(used, 'c', ['a']), [])
  assert.deepEqual(usedForGroup(used, 'd', ['a', 'b']), ['a'])
})
