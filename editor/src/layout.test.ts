import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ancestry, equivClasses, layout, flatten, provedEquiv, type Occ } from './layout.ts'
import { emptySentence, establishedOf, type Outline, type Sentence } from './model.ts'
import { addRel, detachEquiv, removeRel, setRels } from './ops.ts'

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
  // A→B→C→A は同値。D は A から導かれるので根。同値類は D の下に出て、A の下に ⇔ でまとめる（ADR 0051）
  const l = layout(o)
  assert.deepEqual(show(l.roots), ['D', '  ∵A', '    ⇔B', '    ⇔C'])
  assert.deepEqual(l.warnings, [])
})

test('同値類だけなら、ファイルで最初の文を根にする', () => {
  const o = doc(s('A', { froms: [['B']] }), s('B', { froms: [['A']] }))
  assert.deepEqual(show(layout(o).roots), ['A', '  ⇔B'])
})

test('同値類（ADR 0051）：前提1つの組だけで作り、類の外の子は各自の下に出す', () => {
  // A ⇐ B、B ⇐ A は同値。B のほかの前提 P と、2つの組 C ⇐ A X（A と C は同値ではない）
  const o = doc(
    s('A', { froms: [['B']], items: [{ kind: '∋', id: 'E' }] }),
    s('B', { froms: [['A'], ['P']] }),
    s('C', { froms: [['A', 'X']] }),
    s('A2', { froms: [['A']] }),
    s('P'),
    s('X'),
    s('E'),
  )
  assert.deepEqual(show(layout(o).roots), ['C', '  ∵A', '    ⇔B', '      ∵P', '    ∋E', '  ∵X', 'A2', '  ∵A…'])
  // 2回目以降の出現を開くと、⇔ も出す
  const l = layout(o, undefined, new Set(['/root:A2/∵0:A']))
  assert.deepEqual(show(l.roots).slice(6), ['A2', '  ∵A', '    ⇔B…', '    ∋E'])
})

test('同値類：⇔ を足すと互いに前提1つの組、空の行の Backspace で外す', () => {
  let o = doc(s('A'), s('B'))
  o = addRel(o, 'A', { kind: '⇔' }, 'B')
  assert.deepEqual(o.sentences.map((x) => x.froms), [[['B']], [['A']]])
  assert.deepEqual(show(layout(o).roots), ['A', '  ⇔B'])
  assert.deepEqual(detachEquiv(o, 'B', ['A', 'B']).sentences.map((x) => x.froms), [[], []])
  // ⇔ の関係を外すと類から外れる（ADR 0052）
  assert.deepEqual(removeRel(o, 'A', { kind: '⇔' }, 'B').sentences.map((x) => x.froms), [[], []])
})

test('同値類：Enter で足した ⇔ の文を Tab で前の ⇔ の文の子にできる（ADR 0052）', () => {
  // 1 ⇐ 2、2 ⇐ 3、3 ⇐ 1。2 の ⇔ の行で Enter → 新しい文 N は 1 と同値。Tab で 2 の • の子へ
  let o = doc(s('1', { froms: [['2']] }), s('2', { froms: [['3']] }), s('3', { froms: [['1']] }), s('N'))
  o = addRel(o, '1', { kind: '⇔' }, 'N')
  assert.deepEqual(show(layout(o).roots), ['1', '  ⇔2', '  ⇔3', '  ⇔N'])
  o = addRel(removeRel(o, '1', { kind: '⇔' }, 'N'), '2', { kind: '•' }, 'N')
  assert.deepEqual(show(layout(o).roots), ['1', '  ⇔2', '    •N', '  ⇔3'])
  // ⌥ で関係を変える：⇔ の 3 を 1 の裏付けに（類から外れ、2 ⇐ 3 も外れる）
  o = setRels(o, [{ parent: '1', rel: { kind: '⇔' }, child: '3' }], '+')
  assert.deepEqual(show(layout(o).roots), ['1', '  ∵2', '    •N', '  +3'])
})

test('同値類のどれかが • の子なら、類のほかの文を根にしない', () => {
  const o = doc(s('見出し', { items: [{ kind: '•', id: 'A' }] }), s('A', { froms: [['C']] }), s('B', { froms: [['A']] }), s('C', { froms: [['B']] }))
  const l = layout(o)
  assert.deepEqual(show(l.roots), ['見出し', '  •A', '    ⇔B', '    ⇔C'])
  assert.deepEqual(l.warnings, [])
})

test('同値が証明済み（ADR 0053）：証明済みの前提1つの組だけで類がつながる。確立とは別', () => {
  const o = doc(s('1', { froms: [['2']] }), s('2', { froms: [['3']] }), s('3', { froms: [['1']] }), s('4'))
  const cls = equivClasses(o)
  assert.deepEqual([...provedEquiv(cls, new Set(['1|2', '2|3']))], [])
  assert.deepEqual([...provedEquiv(cls, new Set(['1|2', '2|3', '3|1']))], ['1', '2', '3'])
  // 証明済みでも、循環だけでは確立しない。外から1つが確立すれば、ほかも確立する
  const proofs = (id: string, p: string) => ({ id, proofs: [{ premises: [p], done: true }] })
  const sents = [proofs('1', '2'), proofs('2', '3'), proofs('3', '1')]
  assert.deepEqual([...establishedOf({ sentences: sents as never })], [])
  const withBase = [...sents, { id: '4', proofs: [{ premises: [], done: true }] }, proofs('3', '4')]
  assert.deepEqual([...establishedOf({ sentences: withBase as never })].sort(), ['1', '2', '3', '4'])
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

test('2回目以降の出現は、open に鍵があればその場で1段開く（中の写しは数えない）', () => {
  const o = doc(s('X', { froms: [['P']] }), s('P', { froms: [['Q']] }), s('Q'), s('Y', { froms: [['P']] }))
  const closed = layout(o)
  // X の下は枝分かれがないため Q ↓ P と順行展開される（ADR 0142）。Y の下の P は 2 回目出現で畳まれる
  assert.deepEqual(show(closed.roots), ['X', '  ∵Q', '  ∵P', 'Y', '  ∵P…'])
  const key = flatten(closed.roots).find((x) => x.id === 'P' && !x.expanded)!.key
  const l = layout(o, undefined, new Set([key]))
  assert.deepEqual(show(l.roots), ['X', '  ∵Q', '  ∵P', 'Y', '  ∵P', '    ∵Q'])
  const occs = flatten(l.roots)
  assert.ok(occs.find((x) => x.key === key)!.opened)
  assert.ok(occs.filter((x) => x.id === 'Q').at(-1)!.mirror)
  // 写しは出現に数えない（文を消すかどうかの判断に使うため）
  assert.equal(l.occurrences.get('Q')!.length, 1)
  assert.equal(l.occurrences.get('P')!.length, 2)
})

test('開いた出現の中の2回目以降の出現は、さらに開くまで畳む（循環しても止まる）', () => {
  // 2つの組の循環（同値類ではない。ADR 0051）
  const o = doc(s('A', { froms: [['B', 'X']] }), s('B', { froms: [['A', 'X']] }), s('X'))
  const k1 = '/root:A/∵0:B/∵0:A'
  const l = layout(o, undefined, new Set([k1]))
  assert.deepEqual(show(l.roots), ['A', '  ∵B', '    ∵A', '      ∵B…', '      ∵X', '    ∵X', '  ∵X'])
  const l2 = layout(o, undefined, new Set([k1, k1 + '/∵0:B']))
  assert.deepEqual(show(l2.roots).slice(0, 5), ['A', '  ∵B', '    ∵A', '      ∵B', '        ∵A…'])
})

test('支え（∵・+）は shown を渡せば畳む。数を数え、畳んだ文はほかの場所で展開する（ADR 0035）', () => {
  const o = doc(
    s('題', { items: [{ kind: '•', id: '主張' }, { kind: '•', id: '別' }] }),
    s('主張', { froms: [['P', 'Q']], items: [{ kind: '+', id: '例1' }, { kind: '∋', id: '例2' }] }),
    s('P', { froms: [['R']] }),
    s('Q'),
    s('R'),
    s('例1'),
    s('例2'),
    s('別', { items: [{ kind: '•', id: 'P' }] }),
  )
  const l = layout(o, undefined, undefined, new Set())
  assert.deepEqual(show(l.roots), ['題', '  •主張', '    ∋例2', '  •別', '    •P'])
  const occs = flatten(l.roots)
  assert.deepEqual(occs.find((x) => x.id === '主張')!.folded, { premise: 2, plus: 1, def: 0 })
  assert.deepEqual(occs.find((x) => x.id === 'P')!.folded, { premise: 1, plus: 0, def: 0 })
  assert.deepEqual(l.warnings, [])
  // 主張の支えを出すと、枝分かれがない R → P → (P, Q) → 主張 が順行展開され、P は主張の下で最初に出る（別の下は2回目）
  const key = occs.find((x) => x.id === '主張')!.key
  const l2 = layout(o, undefined, undefined, new Set([key]))
  assert.deepEqual(show(l2.roots), ['題', '  •主張', '    ∵R', '    ∵P', '    ∵Q', '    +例1', '    ∋例2', '  •別', '    •P…'])
  assert.equal(flatten(l2.roots).find((x) => x.id === '主張')!.supportsShown, true)
})

test('使った定義（ADR 0104）：直接の子でないものを 「定義」の子として先頭に出し、支えと同じく畳む', () => {
  // A は定義 B・C を直接使う。C は A の • の子なので ≝ には出さない。B は D の子で、そこで展開する
  const o = doc(
    s('題', { items: [{ kind: '•', id: 'A' }, { kind: '•', id: 'D' }] }),
    s('A', { items: [{ kind: '•', id: 'C' }] }),
    s('B', { items: [{ kind: '•', id: 'B1' }] }),
    s('B1'),
    s('C'),
    s('D', { items: [{ kind: '•', id: 'B' }] }),
  )
  const refs = new Map([['A', ['B', 'C']]])
  const l = layout(o, undefined, undefined, new Set(), null, refs)
  assert.deepEqual(show(l.roots), ['題', '  •A', '    •C', '  •D', '    •B', '      •B1'])
  assert.deepEqual(flatten(l.roots).find((x) => x.id === 'A')!.folded, { premise: 0, plus: 0, def: 1 })
  const key = flatten(l.roots).find((x) => x.id === 'A')!.key
  const l2 = layout(o, undefined, undefined, new Set([key]), null, refs)
  assert.deepEqual(show(l2.roots), ['題', '  •A', '    defB', '      •B1', '    •C', '  •D', '    •B…'])
  // ≝ の行は外せない。関係を変えると書いた子になる
  const defRel = { kind: 'def' as const }
  assert.equal(removeRel(o, 'A', defRel, 'B'), o)
  assert.deepEqual(setRels(o, [{ parent: 'A', rel: defRel, child: 'B' }], '∋').sentences[1].items, [{ kind: '•', id: 'C' }, { kind: '∋', id: 'B' }])
})

test('focus を渡せば、その文だけを根にしてその下を作る。祖先は最初に出るところまでの道（ADR 0038）', () => {
  const o = doc(
    s('題', { items: [{ kind: '•', id: '主張' }, { kind: '•', id: '別' }] }),
    s('主張', { froms: [['P']], items: [{ kind: '•', id: '例' }] }),
    s('P'),
    s('例'),
    s('別', { items: [{ kind: '•', id: '例' }] }),
    s('孤立'),
  )
  // 全体では「例」は主張の下で展開し、別の下は2回目。ズームすれば別の下で展開する
  assert.deepEqual(show(layout(o, undefined, undefined, undefined, '別').roots), ['別', '  •例'])
  assert.deepEqual(show(layout(o, undefined, undefined, undefined, '主張').roots), ['主張', '  ∵P', '  •例'])
  // ない文なら全体
  assert.equal(layout(o, undefined, undefined, undefined, 'ない').roots.length, 2)
  const full = layout(o).roots
  assert.deepEqual(ancestry(full, 'P'), ['題', '主張'])
  assert.deepEqual(ancestry(full, '題'), [])
  assert.equal(ancestry(full, 'ない'), null)
})

test('一般ノードの折りたたみ（ADR 0120）：collapsed に鍵があれば子を畳み、ズームの根は畳まない', () => {
  const o = doc(
    s('親', { froms: [['P']], items: [{ kind: '•', id: '子1' }, { kind: '•', id: '子2' }] }),
    s('P'),
    s('子1', { items: [{ kind: '•', id: '孫' }] }),
    s('子2'),
    s('孫'),
  )
  // 通常は展開し canCollapse が立つ
  const open = layout(o, undefined, undefined, new Set())
  assert.equal(open.roots[0].canCollapse, true)
  assert.equal(open.roots[0].userCollapsed, undefined)
  assert.equal(open.roots[0].children.length, 2)

  // collapsed に親の鍵を入れると一般の子も支えも畳み、foldedChildren が直下の子数になる
  const key = open.roots[0].key
  const folded = layout(o, undefined, undefined, new Set([key]), null, undefined, new Set([key]))
  assert.equal(folded.roots[0].userCollapsed, true)
  assert.equal(folded.roots[0].foldedChildren, 2)
  assert.equal(folded.roots[0].children.length, 0)
  assert.deepEqual(folded.roots[0].folded, { premise: 1, plus: 0, def: 0 })

  // ズームの根自体は collapsed にあっても畳まない
  const zoomed = layout(o, undefined, undefined, new Set(), '親', undefined, new Set(['/root:親']))
  assert.equal(zoomed.roots[0].userCollapsed, undefined)
  assert.equal(zoomed.roots[0].children.length, 2)
})

test('setFoldDepth と reveal：深さ指定で一括折りたたみでき、ジャンプ時に必要な親だけを開く（ADR 0120）', async () => {
  const { store } = await import('./store.ts')
  const o = doc(
    s('根', { froms: [['前提']], items: [{ kind: '•', id: '節' }] }),
    s('前提'),
    s('節', { items: [{ kind: '•', id: '葉' }] }),
    s('葉'),
  )
  store.load(o)
  store.setFoldDepth(1)
  assert.equal(store.layout.roots[0].userCollapsed, true)
  assert.equal(store.layout.roots[0].children.length, 0)

  // レベル 2 まで表示：根は開き、節（深さ 1）が畳まれる
  store.setFoldDepth(2)
  assert.equal(store.layout.roots[0].userCollapsed, undefined)
  assert.equal(store.layout.roots[0].children.length, 1)
  assert.equal(store.layout.roots[0].children[0].userCollapsed, true)
  assert.equal(store.layout.roots[0].children[0].foldedChildren, 1)

  // 葉へ移動すると折りたたまれた節だけが開き、無関係な前提（支え）は開かない
  store.goto({ id: '葉' })
  assert.equal(store.layout.roots[0].children[0].userCollapsed, undefined)
  assert.equal(store.layout.roots[0].children[0].children[0].id, '葉')
  assert.equal(store.layout.roots[0].supportsShown, undefined)

  // すべて開く
  store.setFoldDepth(1)
  store.setFoldDepth(null)
  assert.equal(store.collapsed.size, 0)
})

test('ancestryAll は全 ID の祖先を 1 パスで返し、textOnly コミットは警告なしなら relayout を省く', async () => {
  const { store } = await import('./store.ts')
  const o = doc(
    s('R', { items: [{ kind: '•', id: 'M' }] }),
    s('M', { items: [{ kind: '•', id: 'L' }] }),
    s('L'),
  )
  store.load(o)
  const map = store.ancestryAll()
  assert.deepEqual(map.get('R'), [])
  assert.deepEqual(map.get('M'), ['R'])
  assert.deepEqual(map.get('L'), ['R', 'M'])
  assert.deepEqual(store.ancestry('L'), ['R', 'M'])

  const prevLayout = store.layout
  const prevStructVer = store.structureVersion
  const next: Outline = {
    ...o,
    sentences: o.sentences.map((x) => (x.id === 'L' ? { ...x, text: '書き換え' } : x)),
  }
  store.commit(next, { typing: true, textOnly: true })
  assert.equal(store.layout, prevLayout)
  assert.equal(store.structureVersion, prevStructVer)
})

test('順行展開（ADR 0142）：枝分かれがない範囲を限界まで順行で並べ、枝分かれ・先頭以外・OR・既出で止める', () => {
  // 1本道 A → B → C → D → E
  const linear = doc(
    s('E', { froms: [['D']] }),
    s('D', { froms: [['C']] }),
    s('C', { froms: [['B']] }),
    s('B', { froms: [['A']] }),
    s('A'),
  )
  const l1 = layout(linear, undefined, undefined, new Set(['/root:E']))
  assert.deepEqual(
    l1.roots[0].children.map((c) => [c.id, c.parent, c.chain, !!c.chainEnd, c.stepGkey ?? null]),
    [
      ['A', 'B', 'top', false, null],
      ['B', 'C', 'step', false, 'B|A'],
      ['C', 'D', 'step', false, 'C|B'],
      ['D', 'E', 'step', true, 'D|C'],
    ],
  )

  // 先頭要素だけが前提を持ち、並列前提の末尾 C に畳まれた前提 C1 があるケース：[A, B, C(∵1)] ↓ D, T → E
  const pipe = doc(
    s('E', { froms: [['D', 'T']] }),
    s('D', { froms: [['A', 'B', 'C']] }),
    s('A'),
    s('B'),
    s('C', { froms: [['C1']] }),
    s('C1'),
    s('T'),
  )
  const l2 = layout(pipe, undefined, undefined, new Set(['/root:E']))
  assert.deepEqual(
    l2.roots[0].children.map((c) => [c.id, c.parent, c.chain, !!c.chainEnd, c.folded?.premise ?? 0]),
    [
      ['A', 'D', 'top', false, 0],
      ['B', 'D', 'mid', false, 0],
      ['C', 'D', 'mid', false, 1],
      ['D', 'E', 'step', false, 0],
      ['T', 'E', 'mid', true, 0],
    ],
  )

  // 枝分かれ（2番目 T も前提を持つ）では順行展開せず木で止まる
  const branch = doc(
    s('E', { froms: [['D', 'T']] }),
    s('D', { froms: [['A']] }),
    s('T', { froms: [['B']] }),
    s('A'),
    s('B'),
  )
  const l3 = layout(branch, undefined, undefined, new Set(['/root:E']))
  assert.deepEqual(
    l3.roots[0].children.map((c) => [c.id, c.chain ?? null, c.folded?.premise ?? 0]),
    [
      ['D', null, 1],
      ['T', null, 1],
    ],
  )

  // OR（前提組が 2 つ）では順行展開せず木で止まる
  const orBranch = doc(s('E', { froms: [['D']] }), s('D', { froms: [['A'], ['B']] }), s('A'), s('B'))
  const l4 = layout(orBranch, undefined, undefined, new Set(['/root:E']))
  assert.deepEqual(
    l4.roots[0].children.map((c) => [c.id, c.chain ?? null, c.folded?.premise ?? 0]),
    [['D', null, 2]],
  )
})
