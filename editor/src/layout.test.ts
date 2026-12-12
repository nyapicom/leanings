import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layout, flatten, type Occ } from './layout.ts'
import { emptySentence, type Outline, type Sentence } from './model.ts'
import { addRel, removeRel } from './ops.ts'

const s = (id: string, extra: Partial<Sentence> = {}): Sentence => ({ ...emptySentence(id, id), ...extra })
const doc = (...sentences: Sentence[]): Outline => ({ header: '', rawAfter: {}, sentences })
const show = (roots: Occ[]) =>
  flatten(roots).map((o) => {
    const depth = o.key.split('/').length - 2
    const sym = o.rel.kind === 'root' ? '' : o.rel.kind === 'premise' ? '∵' : o.rel.kind
    return '  '.repeat(depth) + sym + o.id + (o.hasChildren && !o.expanded ? '…' : '')
  })

test('骨格は → だけ：前提は結論の下、当てはめた結論は根になる', () => {
  // 系1・系2 は主張から導かれる。主張は「機能」の • の子
  const o = doc(
    s('機能', { items: [{ kind: '•', id: '主張' }] }),
    s('主張', { froms: [['前提']], items: [{ kind: '∋', id: '例' }] }),
    s('前提'),
    s('例'),
    s('系1', { froms: [['主張']] }),
    s('系2', { froms: [['主張']] }),
  )
  assert.deepEqual(show(layout(o).roots), [
    '機能',
    '  •主張',
    '    ∵前提',
    '    ∋例',
    '系1',
    '  ∵主張…',
    '系2',
    '  ∵主張…',
  ])
})

test('同値類は1つの根にまとめる', () => {
  const o = doc(s('A', { froms: [['C']] }), s('B', { froms: [['A']] }), s('C', { froms: [['B']] }), s('D', { froms: [['A']] }))
  // A→B→C→A は同値。D は A から導かれるので根。同値類は D の下に出る
  const l = layout(o)
  assert.deepEqual(show(l.roots), ['D', '  ∵A', '    ∵C', '      ∵B', '        ∵A…'])
  assert.deepEqual(l.warnings, [])
})

test('同値類だけなら、ファイルで最初の文を根にする', () => {
  const o = doc(s('A', { froms: [['B']] }), s('B', { froms: [['A']] }))
  assert.deepEqual(show(layout(o).roots), ['A', '  ∵B', '    ∵A…'])
})

test('∋ の親が子から導かれるなら警告し、たどれない文は根に出す', () => {
  // C ∋ X かつ C が X の前提（C → X）
  const o = doc(s('C', { items: [{ kind: '∋', id: 'X' }] }), s('X', { froms: [['C']] }))
  const l = layout(o)
  assert.equal(l.warnings.length, 2)
  assert.match(l.warnings[0], /たどれない/)
  assert.match(l.warnings[1], /例示としてはおかしい/)
  assert.deepEqual(show(l.roots), ['C', '  ∋X', '    ∵C…'])
})

test('前提の組の最初と最後', () => {
  const o = doc(s('P', { froms: [['a', 'b'], ['c']] }), s('a'), s('b'), s('c'))
  const kids = layout(o).roots[0].children
  assert.deepEqual(
    kids.map((k) => [k.id, !!k.gstart, !!k.gend]),
    [
      ['a', true, false],
      ['b', false, true],
      ['c', true, true],
    ],
  )
})

test('関係の付け外し', () => {
  let o = doc(s('P', { froms: [['a']], items: [{ kind: '•', id: 'x' }] }), s('a'), s('b'), s('x'))
  o = addRel(o, 'P', { kind: 'premise', group: 0 }, 'b', { id: 'a', after: false })
  assert.deepEqual(o.sentences[0].froms, [['b', 'a']])
  o = addRel(o, 'P', { kind: '∋' }, 'b', { id: 'a', after: true }) // 前提の後ろ＝子の先頭
  assert.deepEqual(o.sentences[0].items, [{ kind: '∋', id: 'b' }, { kind: '•', id: 'x' }])
  o = removeRel(o, 'P', { kind: 'premise', group: 0 }, 'b')
  o = removeRel(o, 'P', { kind: 'premise', group: 0 }, 'a')
  assert.deepEqual(o.sentences[0].froms, [])
  assert.equal(addRel(o, 'P', { kind: '•' }, 'P'), o) // 自分自身は子にしない
})

test('切り取り中（hidden）で親のなくなった文は、子孫ごと出さない', () => {
  const o = doc(s('A', { items: [{ kind: '•', id: 'B' }] }), s('B', { items: [{ kind: '•', id: 'C' }] }), s('C'))
  const cut = removeRel(o, 'A', { kind: '•' }, 'B')
  assert.deepEqual(show(layout(cut, new Set(['B'])).roots), ['A'])
  assert.deepEqual(layout(cut, new Set(['B'])).warnings, [])
  // ほかの親が残っていれば、そこには出る
  assert.deepEqual(show(layout(doc(s('X', { items: [{ kind: '•', id: 'B' }] }), ...cut.sentences), new Set(['B'])).roots), [
    'X',
    '  •B',
    '    •C',
    'A',
  ])
})
