import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, type Outline, type Sentence } from './model.ts'
import { addSentence, dropUnusedPremises, get, insertStepAfter, insertStepBefore, movePremiseAcrossStep, placeUnder, setRels, spliceOutChainStep, swapChainSteps, unusedPremises, update } from './ops.ts'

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

test('証明に不要な前提を組から外し、その他にする（ADR 0059）', () => {
  const o = doc(s('P', { froms: [['a', 'b'], ['c', 'd']], proofs: { 'a b': 'by simp_all' } }), s('a'), s('b'), s('c'), s('d'))
  assert.deepEqual(unusedPremises(get(o, 'P')!, ['a']), ['b'])
  const n = dropUnusedPremises(o, 'P', ['a'])
  // 使った前提を含まない組（c d）は変えない
  assert.deepEqual(get(n, 'P')!.froms, [['a'], ['c', 'd']])
  assert.deepEqual(get(n, 'P')!.items, [{ kind: '•', id: 'b' }])
  assert.deepEqual(get(n, 'P')!.proofs, { a: 'by simp_all' })
})

test('前提なしで証明できれば組ごと外す。ほかの組や子にあるものは足さない', () => {
  const o = doc(s('P', { froms: [['a', 'b'], ['b']], items: [{ kind: '+', id: 'a' }] }), s('a'), s('b'))
  assert.deepEqual(unusedPremises(get(o, 'P')!, []), ['a', 'b'])
  const n = dropUnusedPremises(o, 'P', [])
  assert.deepEqual(get(n, 'P')!.froms, [])
  assert.deepEqual(get(n, 'P')!.items, [{ kind: '+', id: 'a' }, { kind: '•', id: 'b' }])
})

test('文を選んだ文の子に移す・参照を置く（ADR 0078）', () => {
  const o = doc(s('P', { froms: [['a']], items: [{ kind: '+', id: 'b' }] }), s('a'), s('b'), s('Q', { items: [{ kind: '•', id: 'x' }] }), s('x'), s('r'))
  // 移す：関係は引き継ぐ（前提・根はその他）。先の子の末尾
  const m = placeUnder(o, [{ id: 'a', parent: 'P', rel: { kind: 'premise', group: 0 } }, { id: 'b', parent: 'P', rel: { kind: '+' } }, { id: 'r', parent: null, rel: { kind: 'root' } }], 'Q', 'move')
  assert.deepEqual(get(m, 'P')!.froms, [])
  assert.deepEqual(get(m, 'P')!.items, [])
  assert.deepEqual(get(m, 'Q')!.items, [{ kind: '•', id: 'x' }, { kind: '•', id: 'a' }, { kind: '+', id: 'b' }, { kind: '•', id: 'r' }])
  // 参照：今の場所に残す
  const r = placeUnder(o, [{ id: 'b', parent: 'P', rel: { kind: '+' } }], 'Q', 'ref')
  assert.deepEqual(get(r, 'P')!.items, [{ kind: '+', id: 'b' }])
  assert.deepEqual(get(r, 'Q')!.items, [{ kind: '•', id: 'x' }, { kind: '+', id: 'b' }])
  // 同じ親へ移すのは何もしない
  assert.deepEqual(placeUnder(o, [{ id: 'x', parent: 'Q', rel: { kind: '•' } }], 'Q', 'move'), o)
})

test('update は対象文だけを複製し、他の文は参照を共有して元を破壊しない', () => {
  const o = doc(s('A', { items: [{ kind: '•', id: 'B' }] }), s('B'), s('C'))
  const n = update(o, 'B', (x) => void (x.text = 'updated'))
  assert.equal(get(o, 'B')!.text, 'B')
  assert.equal(get(n, 'B')!.text, 'updated')
  assert.notEqual(get(o, 'B'), get(n, 'B'))
  assert.equal(get(o, 'A'), get(n, 'A'))
  assert.equal(get(o, 'C'), get(n, 'C'))
})

test('順行鎖の操作（ADR 0142）：insertStepAfter・insertStepBefore・spliceOutChainStep', () => {
  // 1段追加：E ⇐ [A, B, C] の末尾 C の後ろに X → X ⇐ [A, B, C], E ⇐ [X]
  let o = doc(s('E', { froms: [['A', 'B', 'C']] }), s('A'), s('B'), s('C'))
  o = insertStepAfter(addSentence(o, s('X')), 'E', 0, 'C', 'X')
  assert.deepEqual(get(o, 'X')!.froms, [['A', 'B', 'C']])
  assert.deepEqual(get(o, 'E')!.froms, [['X']])

  // 途中への1段追加：D ⇐ [A, B, C] の B の後ろに Y → Y ⇐ [A, B], D ⇐ [Y, C]
  let o2 = doc(s('D', { froms: [['A', 'B', 'C']] }), s('A'), s('B'), s('C'))
  o2 = insertStepAfter(addSentence(o2, s('Y')), 'D', 0, 'B', 'Y')
  assert.deepEqual(get(o2, 'Y')!.froms, [['A', 'B']])
  assert.deepEqual(get(o2, 'D')!.froms, [['Y', 'C']])

  // 先頭での1段追加（step 行の前）：C ⇐ [B], B ⇐ [A] の B の前に Z → Z ⇐ [A], B ⇐ [Z]
  let o3 = doc(s('C', { froms: [['B']] }), s('B', { froms: [['A']] }), s('A'))
  o3 = insertStepBefore(addSentence(o3, s('Z')), 'C', 0, 'B', 'Z', true)
  assert.deepEqual(get(o3, 'Z')!.froms, [['A']])
  assert.deepEqual(get(o3, 'B')!.froms, [['Z']])

  // step 行を外して下流へつなぎ直す：A ↓ B ↓ C から B を外す → C ⇐ [A], B.froms = []
  let o4 = doc(s('C', { froms: [['B']] }), s('B', { froms: [['A']] }), s('A'))
  o4 = spliceOutChainStep(o4, 'C', 0, 'B')
  assert.deepEqual(get(o4, 'C')!.froms, [['A']])
  assert.deepEqual(get(o4, 'B')!.froms, [])

  // 複数前提からの合流と skipIds：E ⇐ [D, T], D ⇐ [A, B, C] で C・D をまとめて外す → E ⇐ [A, B, T]
  let o5 = doc(s('E', { froms: [['D', 'T']] }), s('D', { froms: [['A', 'B', 'C']] }), s('A'), s('B'), s('C'), s('T'))
  o5 = spliceOutChainStep(o5, 'E', 0, 'D', new Set(['C', 'D']))
  assert.deepEqual(get(o5, 'E')!.froms, [['A', 'B', 'T']])
  assert.deepEqual(get(o5, 'D')!.froms, [])
})

test('順行鎖の並べ替え（ADR 0143）：swapChainSteps・movePremiseAcrossStep の往復と循環ガード', () => {
  // 1本道 A ↓ B ↓ C → B と C をスワップ → A ↓ C ↓ B → もう1回で元に戻る
  let o = doc(s('E', { froms: [['C']] }), s('C', { froms: [['B']] }), s('B', { froms: [['A']] }), s('A'))
  o = swapChainSteps(o, 'E', 0, 'B', 'C')
  assert.deepEqual(get(o, 'E')!.froms, [['B']])
  assert.deepEqual(get(o, 'B')!.froms, [['C']])
  assert.deepEqual(get(o, 'C')!.froms, [['A']])
  o = swapChainSteps(o, 'E', 0, 'C', 'B')
  assert.deepEqual(get(o, 'E')!.froms, [['C']])
  assert.deepEqual(get(o, 'C')!.froms, [['B']])
  assert.deepEqual(get(o, 'B')!.froms, [['A']])

  // 先頭の葉とスワップ：A ↓ B → B ↓ A
  let o2 = doc(s('E', { froms: [['B', 'T']] }), s('B', { froms: [['A']] }), s('A'), s('T'))
  o2 = swapChainSteps(o2, 'E', 0, 'A', 'B')
  assert.deepEqual(get(o2, 'E')!.froms, [['A', 'T']])
  assert.deepEqual(get(o2, 'A')!.froms, [['B']])
  assert.deepEqual(get(o2, 'B')!.froms, [])

  // 複数前提のステップ境界またぎ：[A, B, C] ↓ D, T ⇔ [A, B] ↓ D, C, T
  let o3 = doc(s('E', { froms: [['D', 'T']] }), s('D', { froms: [['A', 'B', 'C']] }), s('A'), s('B'), s('C'), s('T'))
  o3 = movePremiseAcrossStep(o3, 'E', 0, 'D', 'C', 'down')
  assert.deepEqual(get(o3, 'D')!.froms, [['A', 'B']])
  assert.deepEqual(get(o3, 'E')!.froms, [['D', 'C', 'T']])
  o3 = movePremiseAcrossStep(o3, 'E', 0, 'D', 'C', 'up')
  assert.deepEqual(get(o3, 'D')!.froms, [['A', 'B', 'C']])
  assert.deepEqual(get(o3, 'E')!.froms, [['D', 'T']])
})
