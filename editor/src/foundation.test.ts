import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foundation } from './foundation.ts'
import { emptySentence, type Outline } from './model.ts'

// s_c ⇐ s_a s_b（証明済み）、s_a ⇐ s_d（引き受け）、s_d は形式化だけ、s_b は確立、s_e は未形式化で s_a の別の組
const o: Outline = {
  header: 'import Leanings',
  rawAfter: {},
  sentences: [
    { ...emptySentence('s_c', '結論'), froms: [['s_a', 's_b']], formal: 'True' },
    { ...emptySentence('s_a', '中間'), froms: [['s_d'], ['s_e']], formal: 'True' },
    { ...emptySentence('s_b', '確立'), formal: 'True' },
    { ...emptySentence('s_d', '仮定'), formal: 'True' },
    emptySentence('s_e', '未形式化'),
  ],
}
const done: Record<string, string[][]> = { s_c: [['s_a', 's_b']], s_b: [[]] }

test('foundation：根拠のない前提・確かめていない導き・確立で止まる', () => {
  const f = foundation(o, 's_c', new Map(), new Set(['s_b']), (id) => done[id] ?? [])
  assert.deepEqual(f, { established: false, assumed: ['s_d'], unformal: ['s_e'], unproven: ['s_a'], settled: ['s_b'], alternatives: true })
  assert.equal(foundation(o, 's_b', new Map(), new Set(['s_b']), (id) => done[id] ?? []).established, true)
  // 証明が使った前提（書いていない組）もたどる。循環しても止まる
  const cyc: Outline = { ...o, sentences: [{ ...emptySentence('s_x', 'x'), formal: 'True', proof: 'p' }, { ...emptySentence('s_y', 'y'), froms: [['s_x']] }] }
  const g = foundation(cyc, 's_x', new Map([['s_x', ['s_y']]]), new Set(), (id) => (id === 's_x' ? [['s_y']] : []))
  assert.deepEqual(g.unproven, ['s_y'])
  assert.deepEqual(g.assumed, [])
})
