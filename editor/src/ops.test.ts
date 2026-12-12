import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, type Outline, type Sentence } from './model.ts'
import { get, setRels } from './ops.ts'

const s = (id: string, extra: Partial<Sentence> = {}): Sentence => ({ ...emptySentence(id, id), ...extra })
const doc = (...sentences: Sentence[]): Outline => ({ header: '', rawAfter: {}, sentences })

test('その他の子どうしは並びの場所のまま関係だけ変える', () => {
  const o = doc(s('P', { items: [{ kind: '•', id: 'a' }, { kind: '+', id: 'b' }, { kind: '•', id: 'c' }] }), s('a'), s('b'), s('c'))
  const n = setRels(o, [{ parent: 'P', rel: { kind: '•' }, child: 'a' }, { parent: 'P', rel: { kind: '+' }, child: 'b' }], '∋')
  assert.deepEqual(get(n, 'P')!.items, [{ kind: '∋', id: 'a' }, { kind: '∋', id: 'b' }, { kind: '•', id: 'c' }])
})

test('前提にするものは最後の組へ上から順に足す', () => {
  const o = doc(s('P', { items: [{ kind: '•', id: 'a' }, { kind: '∋', id: 'b' }] }), s('a'), s('b'))
  const n = setRels(o, [{ parent: 'P', rel: { kind: '•' }, child: 'a' }, { parent: 'P', rel: { kind: '∋' }, child: 'b' }], 'premise')
  assert.deepEqual(get(n, 'P')!.froms, [['a', 'b']])
  assert.deepEqual(get(n, 'P')!.items, [])
})

test('前提から外すと、組が空になっても番号がずれずに外れる', () => {
  const o = doc(s('P', { froms: [['a'], ['b', 'c']], items: [{ kind: '•', id: 'd' }] }), s('a'), s('b'), s('c'), s('d'))
  const n = setRels(
    o,
    [
      { parent: 'P', rel: { kind: 'premise', group: 0 }, child: 'a' },
      { parent: 'P', rel: { kind: 'premise', group: 1 }, child: 'b' },
      { parent: null, rel: { kind: 'root' }, child: 'P' },
      { parent: 'P', rel: { kind: '•' }, child: 'd' },
    ],
    '+',
  )
  assert.deepEqual(get(n, 'P')!.froms, [['c']])
  assert.deepEqual(get(n, 'P')!.items, [{ kind: '+', id: 'd' }, { kind: '+', id: 'a' }, { kind: '+', id: 'b' }])
})
