import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorsOf, extraDiagnosticsOf, provedGroups, usedForGroup, usedOf } from './leanResult.ts'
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

  const all = extraDiagnosticsOf(doc, [
    { severity: 1, message: 'err', range: { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } } },
    { severity: 2, message: 'warn', range: { start: { line: 5, character: 0 }, end: { line: 5, character: 4 } } },
    { severity: 3, message: 'Try this: exact h_a', range: { start: { line: 6, character: 2 }, end: { line: 6, character: 8 } } },
    { severity: 2, message: '文の警告（extra外）', range: { start: { line: 3, character: 0 }, end: { line: 3, character: 4 } } },
  ])
  assert.equal(all['formal:a']?.length, 1)
  assert.equal(all['formal:a'][0].severity, 1)
  assert.equal(all['proof:b|a']?.length, 2)
  assert.deepEqual(
    all['proof:b|a'].map((x) => [x.severity, x.message]),
    [
      [2, 'warn'],
      [3, 'Try this: exact h_a'],
    ],
  )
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

test('関係証明（rel_proof）の診断を rel:<id>|<relKind>|<child> に集約する（ADR 0131）', async () => {
  const { extraDiagnosticsOf } = await import('./leanResult.ts')
  const doc: DocJson = {
    sentences: [sentence('p', 5), sentence('c', 6)],
    arrows: [],
    problems: [],
    extra: [
      { id: 'p', kind: 'rel_proof', relKind: '-', child: 'c', range: { start: { line: 10, character: 0 }, end: { line: 12, character: 8 } } },
    ],
  }
  const diags = [
    { severity: 1, message: 'unsolved goals', range: { start: { line: 11, character: 2 }, end: { line: 11, character: 6 } } },
  ]
  const errs = errorsOf(doc, diags)
  assert.equal(errs.extra['rel:p|-|c'], 'unsolved goals')
  const all = extraDiagnosticsOf(doc, diags)
  assert.equal(all['rel:p|-|c']?.length, 1)
  assert.equal(all['rel:p|-|c']?.[0].message, 'unsolved goals')
})
