import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dependencyEdges } from './dependencies.ts'

test('dependencyEdges：書いた組・証明が使った組・定義で使った文を、重複なしで出す（ADR 0083）', () => {
  const sentences = [
    { id: 'r', froms: [] },
    { id: 'a', froms: [] },
    { id: 'c', froms: [['a']] },
  ]
  const derived = new Map([['c', ['a']], ['d', ['a']]])
  const refs = new Map([['c', ['r']]])
  assert.deepEqual(dependencyEdges(sentences, derived, refs), [
    { src: 'a', dst: 'c', kind: 'premise' },
    { src: 'r', dst: 'c', kind: 'def' },
  ])
})
