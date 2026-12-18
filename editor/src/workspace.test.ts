import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, outlineToLean, type Outline, type Sentence } from './model.ts'
import { clone, get } from './ops.ts'
import { layout } from './layout.ts'
import { baseName, dirName, isErrorStatus, joinPath, relativeTo, samePath } from './util.ts'
import { combinedSource, cycleFix, dependentsOf, fileOutline, fileOutlines, headerWithMathlib, homesOf, keyBetween, mathlibImports, mergeOutlines, moduleOf, optimizeScopes, resolveCycles, scopeGraph, scopeNeeds, splitFile, splitLarge, withHomes } from './workspace.ts'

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

test('形式化が別のファイルの文を参照すれば、そのファイルを import する', () => {
  const o = clone(ws())
  get(o, 'b1')!.formal = 'a2 ∧ True'
  const { files, imports, cycles } = fileOutlines(o, '/w')
  assert.deepEqual(imports.get('/w/B.lean'), ['/w/A.lean'])
  assert.equal(cycles.length, 0)
  assert.equal(files.get('/w/B.lean')!.header, 'import Leanings\nimport A')
  assert.equal(files.get('/w/A.lean')!.header, 'import Leanings')
  assert.deepEqual([...dependentsOf(imports, ['/w/A.lean'])], ['/w/B.lean'])
})

test('参照しなくなった import は外し、循環する参照は入れずに知らせる', () => {
  const o = clone(ws())
  o.files = o.files!.map((f) => (f.path === '/w/A.lean' ? { ...f, header: 'import Leanings\nimport B\nimport Other' } : f))
  get(o, 'b1')!.froms = [['a2']]
  get(o, 'b1')!.proofs = { a2: 'id' }
  get(o, 'a1')!.formal = 'b2'
  const { files, cycles } = fileOutlines(o, '/w')
  assert.equal(files.get('/w/A.lean')!.header, 'import Leanings\nimport Other\nimport B')
  assert.deepEqual(cycles.map((c) => [c.by, c.uses]), [['b1', 'a2']])
})

test('組の証明は前提のファイルを import する', () => {
  const o = clone(ws())
  get(o, 'b2')!.froms = [['a1']]
  get(o, 'b2')!.proofs = { a1: 'id' }
  const { imports } = fileOutlines(o, '/w')
  assert.deepEqual(imports.get('/w/B.lean'), ['/w/A.lean'])
})

test('headerWithMathlib：選んだ Mathlib のモジュールだけを import する（ADR 0070）', () => {
  const R = 'Mathlib.Data.Real.Basic'
  assert.equal(headerWithMathlib('import Leanings\nimport Notes.A', [R]), `import ${R}\nimport Leanings\nimport Notes.A`)
  assert.equal(headerWithMathlib(`import Mathlib\nimport Leanings`, [R]), `import ${R}\nimport Leanings`)
  assert.equal(headerWithMathlib(`import ${R}\nimport Leanings`, []), 'import Leanings')
  assert.deepEqual(mathlibImports(`import ${R}\nimport Mathlibx\nimport Leanings`), [R])
})

test('循環は、使う文を使われる文の置き場へ移して直す（書き手の Lean を持つ文は動かさない）', () => {
  const o = clone(ws())
  get(o, 'b1')!.froms = [['a2']]
  get(o, 'b1')!.proofs = { a2: 'id' }
  get(o, 'a1')!.formal = 'b2'
  const [need] = scopeGraph(o).cycles
  const fix = cycleFix(o, need, '/w/f_1.lean')!
  assert.deepEqual([fix.moved, fix.to, fix.created], [['b1'], '/w/A.lean', undefined])
  assert.equal(scopeGraph(fix.outline).cycles.length, 0)
})

test('移すだけで直らなければ、使われる文とそれが参照する文を共通のファイルへ移す', () => {
  const o = mergeOutlines([
    { path: '/w/A.lean', outline: doc(s('a1', { formal: 'b1 ∧ a2' }), s('a2', { formal: 'a3' }), s('a3')) },
    { path: '/w/B.lean', outline: doc(s('b1', { formal: 'b2' }), s('b2', { formal: 'a2' })) },
  ])
  const { cycles } = scopeGraph(o)
  assert.deepEqual(cycles.map((c) => [c.by, c.uses]), [['b2', 'a2']])
  const fix = cycleFix(o, cycles[0], '/w/f_1.lean')!
  assert.deepEqual([fix.moved.sort(), fix.to, fix.created], [['a2', 'a3'], '/w/f_1.lean', '/w/f_1.lean'])
  const g = scopeGraph(fix.outline)
  assert.equal(g.cycles.length, 0)
  assert.deepEqual(g.imports.get('/w/A.lean'), ['/w/B.lean', '/w/f_1.lean'])
  assert.deepEqual(g.imports.get('/w/B.lean'), ['/w/f_1.lean'])
  assert.deepEqual(fileOutline(fix.outline, '/w/f_1.lean').sentences.map((x) => x.id), ['a2', 'a3'])
})

test('例外 X は文を名前で指すので、X のファイルを import しない（ADR 0076）', () => {
  const o = clone(ws())
  get(o, 'b1')!.formal = 'True ∧ ¬ 例外 a2 0'
  assert.deepEqual(fileOutlines(o, '/w').imports.get('/w/B.lean'), [])
})

test('宣言した関係はワークスペースで1つにまとめ、最初のファイルの頭にだけ書く（ADR 0077）', () => {
  const rel = { name: 'stage', label: '段階', symbol: '→', style: 'order' as const }
  const o = mergeOutlines([
    { path: '/w/A.lean', outline: doc(s('a1')) },
    { path: '/w/B.lean', outline: { ...doc(s('b1')), relations: [rel] } },
  ])
  assert.deepEqual(o.relations, [rel])
  assert.match(outlineToLean(fileOutline(o, '/w/A.lean')), /sentence ⟨stage⟩ "段階" "→" order/)
  assert.doesNotMatch(outlineToLean(fileOutline(o, '/w/B.lean')), /⟨stage⟩/)
})

test('識別子にならないファイル名は «» で囲んで import する', () => {
  assert.equal(moduleOf('/w/Notes/concept-v2/f_i.lean', '/w'), 'Notes.«concept-v2».f_i')
  assert.equal(moduleOf('/w/Notes/A.lean', '/w'), 'Notes.A')
})

test('keyBetween：前後の鍵の間の鍵を作る', () => {
  for (const [a, b] of [['', null], ['', '1'], ['1', '2'], ['1', '10z'], ['z', null], ['', '01']] as const) {
    const k = keyBetween(a, b)
    assert.ok(a < k && (b === null || k < b), `${a} < ${k} < ${b}`)
    assert.ok(!k.endsWith('0'))
  }
})

// 根 r1（子 c1..c4、それぞれ子を3つ持つ）と根 r2（子1つ）。全部で 1+4*4+2 = 19 文
const big = () => {
  const sents: Sentence[] = [s('r1', { items: ['c1', 'c2', 'c3', 'c4'].map((id) => ({ kind: '•' as const, id })) })]
  for (const c of ['c1', 'c2', 'c3', 'c4']) {
    sents.push(s(c, { items: [1, 2, 3].map((i) => ({ kind: '•' as const, id: `${c}_${i}` })) }))
    for (const i of [1, 2, 3]) sents.push(s(`${c}_${i}`))
  }
  sents.push(s('r2', { items: [{ kind: '•', id: 'r2_1' }] }), s('r2_1'))
  return mergeOutlines([
    { path: '/w/Notes/doc-1.lean', outline: doc(...sents) },
    { path: '/w/Notes/z.lean', outline: doc(s('z1')) },
  ])
}

test('大きなファイルは部分木の切れ目で分け、根の並びを変えない（ADR 0095）', () => {
  const o = big()
  const next = splitFile(o, '/w/Notes/doc-1.lean', 8)!
  const h = homesOf(next)
  // r1 は収まらないので頭だけを残し、子の部分木（4文ずつ）を新しいファイルへ
  assert.equal(h.r1, '/w/Notes/doc-1.lean')
  const created = next.files!.map((f) => f.path).filter((p) => p.includes('/doc-1/'))
  assert.equal(created.length, 3)
  assert.deepEqual([h.c1, h.c2_3, h.c3, h.c4_1, h.r2_1], [created[0], created[0], created[1], created[1], created[2]])
  // パスの順で元のファイルの直後、z.lean の前
  assert.deepEqual(next.files!.map((f) => f.path), ['/w/Notes/doc-1.lean', ...created, '/w/Notes/z.lean'])
  // 分けたファイルをもう一度分けても、その直後に来る
  const again = splitFile(next, created[0], 2)
  assert.ok(again)
  const paths = again.files!.map((f) => f.path)
  assert.deepEqual(paths, [...paths].sort())
  assert.ok(paths.indexOf(created[0]) < paths.findIndex((p) => p.startsWith(created[0].replace(/\.lean$/, '/'))))
})

test('分けると循環が増える・書き手の Lean がある・小さいファイルは分けない', () => {
  const o = clone(big())
  get(o, 'c1_1')!.formal = 'r2_1'
  get(o, 'r2_1')!.formal = 'c1_2'
  assert.equal(splitFile(o, '/w/Notes/doc-1.lean', 8), null)
  const raw = { ...big(), rawAfter: { c1: 'def x := 1' } }
  assert.equal(splitFile(raw, '/w/Notes/doc-1.lean', 8), null)
  const small = big()
  assert.equal(splitLarge(small), small)
  assert.notEqual(splitLarge(big(), 10, 8), big())
})

test('分けて作ったファイルが空になれば文書から外す', () => {
  const o = splitFile(big(), '/w/Notes/doc-1.lean', 8)!
  const gone = clone(o)
  const last = o.files!.filter((f) => f.path.includes('/doc-1/')).at(-1)!.path
  const h = homesOf(o)
  gone.sentences = gone.sentences.filter((x) => h[x.id] !== last)
  get(gone, 'r1')!.items = get(gone, 'r1')!.items.filter((i) => gone.sentences.some((x) => x.id === i.id))
  const out = splitLarge(gone, 100)
  assert.equal(out.files!.length, o.files!.length - 1)
})

test('最初のファイルは、エディタが作った名前で空になっても文書から外さない', () => {
  const o = mergeOutlines([{ path: '/w/Notes/f_i.lean', outline: doc() }])
  assert.equal(splitLarge(o).files!.length, 1)
})

test('resolveCycles：根の並びを変えずに直せるファイル循環を自動で解消する', () => {
  // A の子 a1 が B の b1 を参照し、B の子 b2 が A の a2 を参照（循環）。どちらも根ではないので移しても根の並びは変わらない
  const o = mergeOutlines([
    {
      path: '/w/Notes/A.lean',
      outline: doc(
        s('rA', { items: [{ kind: '•', id: 'a1' }, { kind: '•', id: 'a2' }] }),
        s('a1', { formal: 'b1' }),
        s('a2', { formal: 'True' }),
      ),
    },
    {
      path: '/w/Notes/B.lean',
      outline: doc(
        s('rB', { items: [{ kind: '•', id: 'b1' }, { kind: '•', id: 'b2' }] }),
        s('b1', { formal: 'True' }),
        s('b2', { formal: 'a2' }),
      ),
    },
  ])
  assert.equal(scopeGraph(o).cycles.length, 1)
  const fixed = resolveCycles(o)
  assert.equal(scopeGraph(fixed).cycles.length, 0)
  // 同じ文書では再実行しても変わらない
  assert.equal(resolveCycles(fixed), fixed)
})

test('combinedSource：複数ファイルと中継ファイルをトポロジカル順に1つのソースへ結合し内側の import を除く', () => {
  // Base ← A ← M ← B。paths = [A, B] のとき中継 M も含まれ、import Notes.Base だけが残る
  const o = mergeOutlines([
    { path: '/w/Notes/Base.lean', outline: doc(s('base', { formal: 'True' })) },
    { path: '/w/Notes/A.lean', outline: doc(s('a', { formal: 'base' })) },
    { path: '/w/Notes/M.lean', outline: doc(s('m', { formal: 'a' })) },
    { path: '/w/Notes/B.lean', outline: doc(s('b', { formal: 'm' })) },
  ])
  const res = combinedSource(o, '/w', ['/w/Notes/A.lean', '/w/Notes/B.lean'])
  assert.deepEqual(res.paths, ['/w/Notes/A.lean', '/w/Notes/M.lean', '/w/Notes/B.lean'])
  assert.match(res.source, /import Notes\.Base/)
  assert.doesNotMatch(res.source, /import Notes\.A/)
  assert.doesNotMatch(res.source, /import Notes\.M/)
  assert.ok(res.source.indexOf('sentence a ≝') < res.source.indexOf('sentence m ≝'))
  assert.ok(res.source.indexOf('sentence m ≝') < res.source.indexOf('sentence b ≝'))
})

test('optimizeScopes：1か所からしか使われない形式化を下ろし、複数ファイルで使う形式化を共通ファイルへ上げる', () => {
  // 1. 下ろす：A の中の子文 helper は B からのみ参照され、A 内では使われない → B へ下ろす
  const downWs = mergeOutlines([
    { path: '/w/A.lean', outline: doc(s('rootA', { items: [{ kind: '•', id: 'helper' }] }), s('helper', { formal: 'True' })) },
    { path: '/w/B.lean', outline: doc(s('b1', { formal: 'helper ∧ True' })) },
  ])
  const rDown = optimizeScopes(downWs)
  assert.equal(rDown.moved.length, 1)
  assert.equal(rDown.moved[0].kind, 'down')
  assert.equal(rDown.moved[0].id, 'helper')
  assert.equal(rDown.moved[0].to, '/w/B.lean')
  assert.deepEqual(scopeGraph(rDown.outline).imports.get('/w/B.lean'), [])

  // 2. 上げる：A に他文と同居している shared が B と C の両方から参照される → 新しい共通ファイルへ切り出す
  const upWs = mergeOutlines([
    {
      path: '/w/A.lean',
      outline: doc(
        s('rootA', { items: [{ kind: '•', id: 'shared' }, { kind: '•', id: 'other' }] }),
        s('shared', { formal: 'True' }),
        s('other', { formal: 'False' }),
      ),
    },
    { path: '/w/B.lean', outline: doc(s('b1', { formal: 'shared' })) },
    { path: '/w/C.lean', outline: doc(s('c1', { formal: 'shared' })) },
  ])
  const rUp = optimizeScopes(upWs)
  assert.equal(rUp.moved.length, 1)
  assert.equal(rUp.moved[0].kind, 'up')
  assert.equal(rUp.moved[0].id, 'shared')
  const sharedPath = rUp.moved[0].to
  assert.notEqual(sharedPath, '/w/A.lean')
  // B と C は A 全体ではなく shared の共通ファイルだけを import する
  assert.deepEqual(scopeGraph(rUp.outline).imports.get('/w/B.lean'), [sharedPath])
  assert.deepEqual(scopeGraph(rUp.outline).imports.get('/w/C.lean'), [sharedPath])
  assert.equal(scopeGraph(rUp.outline).cycles.length, 0)

  // 2b. 既存の共通先祖（A_Base）を C と D がすでに import しているなら、B の shared を A_Base へ上げる
  const hoistToExisting = mergeOutlines([
    { path: '/w/A_Base.lean', outline: doc(s('base1', { formal: 'True' })) },
    {
      path: '/w/B.lean',
      outline: doc(
        s('rootB', { items: [{ kind: '•', id: 'shared' }] }),
        s('shared', { formal: 'base1' }),
      ),
    },
    { path: '/w/C.lean', outline: doc(s('c1', { formal: 'base1 ∧ shared' })) },
    { path: '/w/D.lean', outline: doc(s('d1', { formal: 'base1 ∧ shared' })) },
  ])
  const rExisting = optimizeScopes(hoistToExisting)
  assert.equal(rExisting.moved.length, 1)
  assert.equal(rExisting.moved[0].kind, 'up')
  assert.equal(rExisting.moved[0].to, '/w/A_Base.lean')
  assert.deepEqual(scopeGraph(rExisting.outline).imports.get('/w/C.lean'), ['/w/A_Base.lean'])
  assert.deepEqual(scopeGraph(rExisting.outline).imports.get('/w/D.lean'), ['/w/A_Base.lean'])

  // 3. rawAfter 付きの文は動かさない
  const rawWs = mergeOutlines([
    { path: '/w/A.lean', outline: { ...doc(s('rootA', { items: [{ kind: '•', id: 'helper' }] }), s('helper', { formal: 'True' })), rawAfter: { helper: 'def k := 1' } } },
    { path: '/w/B.lean', outline: doc(s('b1', { formal: 'helper' })) },
  ])
  assert.equal(optimizeScopes(rawWs).moved.length, 0)
})

test('宣言ブロックが導入した別名（structure / inductive 等）でも別ファイル import が自動で張られる（ADR 0130）', () => {
  const ws = mergeOutlines([
    {
      path: '/w/A.lean',
      outline: doc(
        s('s_color', { formal: 'inductive Color where\n  | red | blue' }),
      ),
    },
    {
      path: '/w/B.lean',
      outline: doc(
        s('s_use', { formal: '∀ c : Color, c = Color.red ∨ c = Color.blue' }),
      ),
    },
  ])
  const needs = scopeNeeds(ws)
  assert.deepEqual(needs, [{ from: '/w/B.lean', to: '/w/A.lean', by: 's_use', uses: 's_color' }])
  assert.deepEqual(scopeGraph(ws).imports.get('/w/B.lean'), ['/w/A.lean'])
})

test('関係の証明は子のあるファイルと関係宣言元の最初のファイルを自動で import する（ADR 0131）', () => {
  const ws = mergeOutlines([
    {
      path: '/w/A.lean',
      outline: {
        ...doc(s('s_root')),
        relations: [{ name: 'sub', label: '下位概念', symbol: '⊂', style: 'tree', meaning: 'fun p c => ∀ x, c x → p x' }],
      },
    },
    {
      path: '/w/B.lean',
      outline: doc(
        s('s_p', {
          formal: 'fun n : Nat => n > 0',
          items: [{ kind: '⟨sub⟩', id: 's_c' }],
          relProofs: { '⟨sub⟩|s_c': 'by intro n h; omega' },
        }),
      ),
    },
    {
      path: '/w/C.lean',
      outline: doc(s('s_c', { formal: 'fun n : Nat => n > 5' })),
    },
  ])
  assert.deepEqual(scopeGraph(ws).imports.get('/w/B.lean'), ['/w/A.lean', '/w/C.lean'])
})

test('Windows パスでのモジュール名・パス操作（ADR 0132）', () => {
  assert.equal(moduleOf('C:\\Users\\a\\ws\\Notes\\f_i.lean', 'C:\\Users\\a\\ws'), 'Notes.f_i')
  assert.equal(moduleOf('c:\\Users\\a\\ws\\Notes\\concept-v2.lean', 'C:\\Users\\a\\ws'), 'Notes.«concept-v2»')
  assert.equal(baseName('C:\\Users\\a\\ws\\Notes\\f_i.lean'), 'f_i.lean')
  assert.equal(dirName('C:\\Users\\a\\ws\\Notes\\f_i.lean'), 'C:\\Users\\a\\ws\\Notes')
  assert.equal(joinPath('C:\\Users\\a\\ws', '.leanings', 'commands'), 'C:\\Users\\a\\ws\\.leanings\\commands')
  assert.equal(joinPath('/Users/a/ws', '.leanings', 'commands'), '/Users/a/ws/.leanings/commands')
  assert.equal(relativeTo('C:\\Users\\a\\ws', 'C:\\Users\\a\\ws\\Notes\\f_i.lean'), 'Notes/f_i.lean')
  assert.equal(samePath('C:\\Users\\a\\f_i.lean', 'c:/Users/a/f_i.lean'), true)
})

test('isErrorStatus：エラー系ステータスを判別する', () => {
  const markers = { errorPrefix: 'エラー', autoCommitPrefix: '自動コミットできなかった：', lspExited: '言語サーバーが終了した' }
  assert.equal(isErrorStatus('', markers), false)
  assert.equal(isErrorStatus('✓ 120 ms', markers), false)
  assert.equal(isErrorStatus('エラー：elan を入れられない', markers), true)
  assert.equal(isErrorStatus('自動コミットできなかった：git failed', markers), true)
  assert.equal(isErrorStatus('言語サーバーが終了した', markers), true)
})
