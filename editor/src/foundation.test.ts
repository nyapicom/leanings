import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dependents, foundation, traceGroups } from './foundation.ts'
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
  assert.deepEqual(f, {
    established: false,
    assumed: ['s_d'],
    unformal: ['s_e'],
    unproven: ['s_a'],
    settled: ['s_b'],
    typical: [],
    normal: [],
    alternatives: true,
    cyclic: false,
    basisGroups: [['s_d'], ['s_e']],
    proved: false,
    defs: [],
    basis: ['s_d', 's_e'],
  })
  assert.equal(foundation(o, 's_b', new Map(), new Set(['s_b']), (id) => done[id] ?? []).established, true)
  // 証明が使った前提（書いていない組）もたどる。循環しても止まる
  const cyc: Outline = { ...o, sentences: [{ ...emptySentence('s_x', 'x'), formal: 'True', proof: 'p' }, { ...emptySentence('s_y', 'y'), froms: [['s_x']] }] }
  const g = foundation(cyc, 's_x', new Map([['s_x', ['s_y']]]), new Set(), (id) => (id === 's_x' ? [['s_y']] : []))
  assert.deepEqual(g.unproven, ['s_y'])
  assert.deepEqual(g.assumed, [])
})

test('dependents：すべての組に崩れた文があれば倒れる。別の組があれば残る。裏付けは止まる', () => {
  // s_a が崩れる：s_c ⇐ s_a s_b は倒れ、s_a の別の組を持つ s_f は残り、s_c を裏付けに持つ s_g は裏付けが減る
  const d: Outline = {
    header: 'import Leanings',
    rawAfter: {},
    sentences: [
      emptySentence('s_a', 'a'),
      emptySentence('s_b', 'b'),
      { ...emptySentence('s_c', 'c'), froms: [['s_a', 's_b']] },
      { ...emptySentence('s_e', 'e'), froms: [['s_c']] },
      { ...emptySentence('s_f', 'f'), froms: [['s_a'], ['s_b']] },
      { ...emptySentence('s_g', 'g'), items: [{ kind: '+', id: 's_e' }] },
      { ...emptySentence('s_h', 'h'), proof: 'p' },
    ],
  }
  // s_h は証明が s_c を使った（書いていない組）
  assert.deepEqual(dependents(d, 's_a', new Map([['s_h', ['s_c']]])), { fallen: ['s_c', 's_e', 's_h'], shaken: ['s_f'], lessSupport: ['s_g'] })
  assert.deepEqual(dependents(d, 's_g', new Map()), { fallen: [], shaken: [], lessSupport: [] })
})

test('foundation：限定（∖）を持つ前提を挙げる（ADR 0049）', () => {
  const q: Outline = {
    header: 'import Leanings',
    rawAfter: {},
    sentences: [
      { ...emptySentence('s_c', 'ピーちゃんは飛ぶ'), froms: [['s_a', 's_b']] },
      { ...emptySentence('s_a', '鳥は飛ぶ'), items: [{ kind: '∖', id: 's_p' }] },
      emptySentence('s_b', 'ピーちゃんは鳥'),
      emptySentence('s_p', 'ペンギン'),
    ],
  }
  const f = foundation(q, 's_c', new Map(), new Set(), () => [])
  assert.deepEqual(f.typical, ['s_a'])
  assert.deepEqual(f.unformal, ['s_a', 's_b'])
})

test('証明が使っていない前提はたどらない（ADR 0057）', () => {
  // s_x ⇐ s_p s_q だが証明は s_p だけを使う。s_y ⇐ s_p だが証明は前提を使わない
  const o2: Outline = {
    header: 'import Leanings',
    rawAfter: {},
    sentences: [
      { ...emptySentence('s_x', 'x'), froms: [['s_p', 's_q']], formal: 'True' },
      { ...emptySentence('s_y', 'y'), froms: [['s_p']], formal: 'True' },
      { ...emptySentence('s_p', 'p'), formal: 'True' },
      { ...emptySentence('s_q', 'q'), formal: 'True' },
    ],
  }
  const used = new Map([
    ['s_x', ['s_p']],
    ['s_y', []],
  ])
  assert.deepEqual(traceGroups([['s_p', 's_q']], undefined, ['s_p']), [['s_p']])
  assert.deepEqual(traceGroups([['s_p']], undefined, []), [[]])
  assert.deepEqual(dependents(o2, 's_q', new Map(), used).fallen, [])
  assert.deepEqual(dependents(o2, 's_p', new Map(), used).fallen, ['s_x'])
  const f = foundation(o2, 's_x', new Map(), new Set(), (x) => (x === 's_x' ? [['s_p']] : []), used)
  assert.deepEqual(f.assumed, ['s_p'])
})

test('典型性の仮定（¬ 例外 X t）は根拠のない前提と分けて出し、例外の述語で形式化した文は典型的な前提に入る（ADR 0076）', () => {
  const t: Outline = {
    header: 'import Leanings',
    rawAfter: {},
    sentences: [
      { ...emptySentence('s_t', 'トゥイーティーは飛ぶ'), froms: [['s_a', 's_n']], formal: 'fly tweety' },
      { ...emptySentence('s_a', '鳥は飛ぶ'), formal: '∀ x, bird x → ¬ 例外 s_a x → fly x' },
      { ...emptySentence('s_n', '普通の鳥'), formal: 'bird tweety ∧ ¬ 例外 s_a tweety' },
    ],
  }
  const f = foundation(t, 's_t', new Map(), new Set(), () => [['s_a', 's_n']])
  assert.deepEqual([f.assumed, f.normal, f.typical], [['s_a'], ['s_n'], ['s_a']])
})

test('結論の前に出す前提と、論証の途中の文（ADR 0080）', async () => {
  const { argumentSteps, foundation } = await import('./foundation.ts')
  const { emptySentence } = await import('./model.ts')
  const s = (id: string, extra = {}) => ({ ...emptySentence(id, id), ...extra })
  // C ⇐ M, d ／ M ⇐ a, b。a は定理
  const o = { header: '', rawAfter: {}, sentences: [s('C', { froms: [['M', 'd']] }), s('M', { froms: [['a', 'b']] }), s('a'), s('b'), s('d'), s('R', { items: [{ kind: '•' as const, id: 'C' }] })] }
  const f = foundation(o, 'C', new Map(), new Set(['a']), () => [])
  assert.deepEqual(f.basis, ['d', 'b'])
  assert.deepEqual([...argumentSteps(o)], ['M'])
})

test('定義で使った文（ADR 0081・0102）：直接使ったものだけ、結論の前に定義、前提の順で出す', async () => {
  const { definedUsers, foundation } = await import('./foundation.ts')
  const { emptySentence } = await import('./model.ts')
  const s = (id: string, extra = {}) => ({ ...emptySentence(id, id), ...extra })
  // L は名前（∷）。P「とする」は L を使い、C は P を前提に L を使う
  const o = { header: '', rawAfter: {}, sentences: [s('L', { formal: '∷ Nat → Prop' }), s('P', { formal: '∀ n, L n' }), s('C', { formal: 'L 0' })] }
  const refs = new Map([['P', ['L']], ['C', ['L']]])
  const f = foundation(o, 'C', new Map([['C', ['P']]]), new Set(), () => [['P']], new Map([['C', ['P']]]), refs)
  assert.deepEqual(f.defs, ['L'])
  assert.deepEqual(f.basis, ['L', 'P'])
  assert.deepEqual(definedUsers(o, 'L', refs), ['P', 'C'])
  // A は定義 B を、B は定義 C を使う：A の定義は B だけ、C を使うのは B だけ。前提 P が使う定義も出さない
  const o2 = { header: '', rawAfter: {}, sentences: [s('A', { formal: 'B' }), s('B', { formal: 'C' }), s('C', { formal: '∷ Prop' }), s('P', { formal: 'C' })] }
  const refs2 = new Map([['A', ['B']], ['B', ['C']], ['P', ['C']]])
  const g = foundation(o2, 'A', new Map([['A', ['P']]]), new Set(), () => [['P']], new Map([['A', ['P']]]), refs2)
  assert.deepEqual(g.defs, ['B'])
  assert.deepEqual(g.basis, ['B', 'P'])
  assert.deepEqual(definedUsers(o2, 'C', refs2), ['B', 'P'])
})

test('複数組の証明済み経路と未証明の組を混ぜない・循環のみの未確立を見分ける', () => {
  const s = (id: string, extra = {}) => ({ ...emptySentence(id, id), ...extra })
  // X に証明済みの {B} と未証明の {A} がある：緑の欄には B だけが出る（A は混ざらない）
  const o1: Outline = {
    header: '',
    rawAfter: {},
    sentences: [s('X', { froms: [['A'], ['B']], formal: 'True' }), s('A', { formal: 'True' }), s('B', { formal: 'True' })],
  }
  const f1 = foundation(o1, 'X', new Map(), new Set(), (id) => (id === 'X' ? [['B']] : []))
  assert.equal(f1.proved, true)
  assert.deepEqual(f1.basisGroups, [['B']])

  // 証明済みの {B} があるのに、途中に未証明を含む別組 {Y}（Y ⇐ Z）を足しても緑のまま
  const o2: Outline = {
    header: '',
    rawAfter: {},
    sentences: [
      s('X', { froms: [['B'], ['Y']], formal: 'True' }),
      s('B', { formal: 'True' }),
      s('Y', { froms: [['Z']] }),
      s('Z'),
    ],
  }
  const f2 = foundation(o2, 'X', new Map(), new Set(), (id) => (id === 'X' ? [['B']] : []))
  assert.equal(f2.proved, true)
  assert.deepEqual(f2.basisGroups, [['B']])

  // 証明済みの経路が複数ある（{A} と {B, C} と冗長な {A, B}）：極小な組 [{A}, {B, C}] が組ごとに残る
  const o3: Outline = {
    header: '',
    rawAfter: {},
    sentences: [s('X', { froms: [['A'], ['B', 'C'], ['A', 'B']], formal: 'True' }), s('A'), s('B'), s('C')],
  }
  const f3 = foundation(o3, 'X', new Map(), new Set(), (id) => (id === 'X' ? [['A'], ['B', 'C'], ['A', 'B']] : []))
  assert.equal(f3.proved, true)
  assert.deepEqual(f3.basisGroups, [['A'], ['B', 'C']])

  // 循環のみで土台がない（A ⇐ B, B ⇐ A 両方証明済み・未確立）：cyclic = true, proved = false, basisGroups = []
  const o4: Outline = {
    header: '',
    rawAfter: {},
    sentences: [s('A', { froms: [['B']], formal: 'True' }), s('B', { froms: [['A']], formal: 'True' })],
  }
  const f4 = foundation(o4, 'A', new Map(), new Set(), (id) => (id === 'A' ? [['B']] : id === 'B' ? [['A']] : []))
  assert.equal(f4.cyclic, true)
  assert.equal(f4.proved, false)
  assert.deepEqual(f4.basisGroups, [])
})
