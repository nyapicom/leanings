import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, outlineToLean, type Outline, type Sentence } from './model.ts'
import { clone, get } from './ops.ts'
import { layout } from './layout.ts'
import { cycleFix, dependentsOf, fileOutline, fileOutlines, headerWithMathlib, homesOf, mathlibImports, mergeOutlines, scopeGraph, withHomes } from './workspace.ts'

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
  get(o, 'b1')!.proof = 'by exact h_a2'
  get(o, 'a1')!.formal = 'b2'
  const { files, cycles } = fileOutlines(o, '/w')
  assert.equal(files.get('/w/A.lean')!.header, 'import Leanings\nimport Other\nimport B')
  assert.deepEqual(cycles.map((c) => [c.by, c.uses]), [['b1', 'a2']])
})

test('証明が名前を書かずに使った前提も import を残す理由になる', () => {
  const o = clone(ws())
  const { imports } = fileOutlines(o, '/w', new Map([['b2', ['a1']]]))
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
  get(o, 'b1')!.proof = 'by exact h_a2'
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
