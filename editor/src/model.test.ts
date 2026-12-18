import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  establishedOf,
  isUnusedPremise,
  groupOf,
  groupsAdd,
  groupsRemove,
  outlineFromLean,
  outlineToLean,
  parsePieces,
  piecesToText,
  sentenceCommand,
  emptySentence,
  formalOrder,
  formalRefs,
  type DocJson,
  type Outline,
  type SentenceJson,
} from './model.ts'

/** ソースの中で prefix で始まる行（から n 行）の範囲 */
const rangeIn = (src: string) => {
  const ls = src.split('\n')
  return (prefix: string, n = 1) => {
    const l = ls.findIndex((x) => x.startsWith(prefix))
    return { start: { line: l, character: 0 }, end: { line: l + n - 1, character: ls[l + n - 1].length } }
  }
}

const sj = (id: string, text: string, extra: Partial<SentenceJson>, range: SentenceJson['range']): SentenceJson => ({
  id,
  text,
  claimed: false,
  froms: [],
  items: [],
  formal: null,
  proofs: [],
  range,
  ...extra,
})

const source = `import Leanings

sentence s_root01 "耐久財は最上のもの以外捨てるべき" ⇐ s_law001 ∋ s_ex0002 • s_dg0001
sentence s_law001 "耐久財は\\"最上\\"以外捨てるべき" ⊢
sentence s_ex0002 "たとえば2番目に好きな茶碗"
sentence s_dg0001 "食器は[[s_law001|耐久財]]"

theorem keep_of (h : s_law001 → s_root01) (a : s_law001) : s_root01 := h a
`
const at = rangeIn(source)
const doc: DocJson = {
  sentences: [
    sj('s_root01', '耐久財は最上のもの以外捨てるべき', { froms: [['s_law001']], items: [{ kind: '∋', id: 's_ex0002' }, { kind: '•', id: 's_dg0001' }] }, at('sentence s_root01')),
    sj('s_law001', '耐久財は"最上"以外捨てるべき', { claimed: true }, at('sentence s_law001')),
    sj('s_ex0002', 'たとえば2番目に好きな茶碗', {}, at('sentence s_ex0002')),
    sj('s_dg0001', '食器は[[s_law001|耐久財]]', {}, at('sentence s_dg0001')),
  ],
  arrows: [],
  problems: [],
  extra: [],
}

test('Lean のソースから文書を組み立てる', () => {
  const o = outlineFromLean(source, doc)
  assert.equal(o.header.trim(), 'import Leanings')
  assert.deepEqual(o.sentences.map((s) => s.id), ['s_root01', 's_law001', 's_ex0002', 's_dg0001'])
  assert.deepEqual(o.sentences[0].items, [{ kind: '∋', id: 's_ex0002' }, { kind: '•', id: 's_dg0001' }])
  assert.match(o.rawAfter['s_dg0001'], /^theorem keep_of/)
})

test('文書から Lean のソースに戻すと、元と同じになる', () => {
  assert.equal(outlineToLean(outlineFromLean(source, doc)), source)
})

test('本文のリンクを分けて戻す', () => {
  const t = 'A は [[s_1|これ]] と [[s_2]] の話'
  const p = parsePieces(t)
  assert.equal(p.length, 5)
  assert.deepEqual(p[1], { kind: 'link', target: 's_1', alias: 'これ' })
  assert.equal(piecesToText(p), t)
})

test('前提の組（ADR 0009）と子（ADR 0010）', () => {
  const s = { ...emptySentence('s_p', 'p'), claimed: true, froms: [['s_a', 's_b'], ['s_c']], items: [{ kind: '+' as const, id: 's_d' }, { kind: '-' as const, id: 's_e' }] }
  assert.equal(sentenceCommand(s), 'sentence s_p "p" ⊢ ⇐ s_a s_b ⇐ s_c + s_d - s_e')
  assert.deepEqual(groupsAdd([], 's_a'), [['s_a']])
  assert.deepEqual(groupsAdd([['s_a']], 's_b'), [['s_a', 's_b']])
  assert.deepEqual(groupsAdd([['s_a']], 's_b', 1), [['s_a'], ['s_b']])
  assert.deepEqual(groupsRemove([['s_a'], ['s_b', 's_a']], 's_a'), [['s_b']])
  assert.equal(groupOf([['s_a'], ['s_b']], 's_b'), 1)
})

test('形式化と証明（ADR 0011）を往復させる', () => {
  const src = `import Leanings

sentence s_a ≝ ∀ n : Nat, n + 0 = n
sentence s_p ≝ (∀ n : Nat, n + 0 = n) ∧
  1 = 1

sentence s_p "結論" ⊢ ⇐ s_a
sentence s_a "前提"

theorem user_thm : True := trivial

sentence s_p ⇐ s_a := by
  intro ha
  exact ⟨ha, rfl⟩
`
  const r = rangeIn(src)
  const d: DocJson = {
    sentences: [
      sj('s_p', '結論', {
        claimed: true,
        froms: [['s_a']],
        formal: '(∀ n : Nat, n + 0 = n) ∧\n  1 = 1',
        proofs: [{ premises: ['s_a'], text: 'by\n  intro ha\n  exact ⟨ha, rfl⟩', done: true }],
      }, r('sentence s_p "')),
      sj('s_a', '前提', { formal: '∀ n : Nat, n + 0 = n' }, r('sentence s_a "')),
    ],
    arrows: [],
    problems: [],
    extra: [
      { id: 's_a', kind: 'formal', range: r('sentence s_a ≝') },
      { id: 's_p', kind: 'formal', range: r('sentence s_p ≝', 2) },
      { id: 's_p', kind: 'proof', range: r('sentence s_p ⇐', 3) },
    ],
  }
  const o = outlineFromLean(src, d)
  assert.equal(o.header.trim(), 'import Leanings')
  assert.equal(o.sentences[0].proofs['s_a'], 'by\nintro ha\nexact ⟨ha, rfl⟩')
  assert.equal(o.rawAfter['s_a'], 'theorem user_thm : True := trivial')
  // 形式化は文の順（s_p → s_a）に並べ直すので、元の順とは違ってよい
  const once = outlineToLean(o)
  assert.match(once, /sentence s_p ≝ \(∀ n : Nat, n \+ 0 = n\) ∧\n  1 = 1\nsentence s_a ≝/)
  assert.match(once, /sentence s_p ⇐ s_a := by\n  intro ha\n  exact ⟨ha, rfl⟩\n$/)
})

test('形式化は依存の順に書き出す（ADR 0017）', () => {
  const mk = (id: string, formal: string | null) => ({ ...emptySentence(id, id), formal })
  const ss = [mk('s_a', 's_b ∧ s_c'), mk('s_b', '∀ x : Nat, s_d.foo x = x'), mk('s_c', null), mk('s_d', '1 = 1'), mk('s_e', null)]
  assert.deepEqual(formalRefs('s_b ∧ s_c ∧ xs_c ∧ y.s_e', new Set(['s_b', 's_c', 's_e'])), ['s_b', 's_c'])
  assert.deepEqual(
    formalOrder(ss).map((c) => `${c.kind}:${c.s.id}`),
    ['sentence:s_c', 'formal:s_d', 'formal:s_b', 'formal:s_a'],
  )
  const src = outlineToLean({ header: 'import Leanings', sentences: ss, rawAfter: { s_c: 'theorem t : True := trivial' } })
  // 参照される未形式化の文 s_c は頭に移る。後ろのユーザーのコードは元の場所に残る
  assert.equal(
    src,
    `import Leanings

sentence s_c "s_c"
sentence s_d ≝ 1 = 1
sentence s_b ≝ ∀ x : Nat, s_d.foo x = x
sentence s_a ≝ s_b ∧ s_c

sentence s_a "s_a"
sentence s_b "s_b"

theorem t : True := trivial

sentence s_d "s_d"
sentence s_e "s_e"
`,
  )
})

test('証明（ADR 0019）を往復させる', () => {
  const src = `import Leanings

sentence s_a ≝ 1 = 1

sentence s_a "甲"

sentence s_a := by
  exact rfl
`
  const r = rangeIn(src)
  const d: DocJson = {
    sentences: [sj('s_a', '甲', { formal: '1 = 1', proofs: [{ premises: [], text: 'by\n  exact rfl', done: true, used: [] }] }, r('sentence s_a "'))],
    arrows: [],
    problems: [],
    extra: [
      { id: 's_a', kind: 'formal', range: r('sentence s_a ≝') },
      { id: 's_a', kind: 'proof', premises: [], range: r('sentence s_a :=', 2) },
    ],
  }
  const o = outlineFromLean(src, d)
  assert.equal(o.sentences[0].proof, 'by\nexact rfl')
  assert.deepEqual(o.sentences[0].proofs, {})
  assert.deepEqual(o.rawAfter, {})
  assert.equal(outlineToLean(o), src)
})

const pj = (id: string, ...proofs: [string[], boolean][]) => ({
  id,
  proofs: proofs.map(([premises, done]) => ({ premises, text: '', done })),
})

test('establishedOf：前提がすべて確立した証明だけが確立させる（ADR 0020）', () => {
  const doc = {
    sentences: [
      pj('a', [[], true]),
      pj('b'),
      pj('c', [['a'], true]),
      pj('d', [['a', 'b'], true]),
      pj('e', [['c'], false]),
      pj('f', [['d'], true], [['c'], true]),
    ],
  }
  assert.deepEqual([...establishedOf(doc)].sort(), ['a', 'c', 'f'])
})

test('establishedOf：循環だけでは確立しない', () => {
  assert.equal(establishedOf({ sentences: [pj('x', [['y'], true]), pj('y', [['x'], true])] }).size, 0)
})

test('余計な前提（ADR 0058）：済んだ証明が使った前提が組に含まれ、その前提を使っていない', () => {
  assert.equal(isUnusedPremise(['a'], ['a', 'b'], 'b'), true)
  assert.equal(isUnusedPremise(['a'], ['a', 'b'], 'a'), false)
  assert.equal(isUnusedPremise([], ['a'], 'a'), true)
  // 使った前提が組の外にもあるなら、この組についての証明ではない
  assert.equal(isUnusedPremise(['a', 'c'], ['a', 'b'], 'b'), false)
  // 証明がなければ言えない
  assert.equal(isUnusedPremise(undefined, ['a', 'b'], 'b'), false)
})

test('例外の述語：自分の例外で形式化した文は典型的、別の文の ¬ 例外 は典型性の仮定（ADR 0076）', async () => {
  const { exceptionRefs, isTypical, normalityOf, emptySentence: e } = await import('./model.ts')
  assert.deepEqual(exceptionRefs('¬ (例外 s_a t) ∧ abnormal% s_b t'), [{ id: 's_a', negated: true }, { id: 's_b', negated: false }])
  assert.equal(isTypical({ ...e('s_a'), formal: '∀ x, b x → ¬ 例外 s_a x → f x' }), true)
  assert.equal(isTypical({ ...e('s_a'), formal: '∀ x, b x → f x' }), false)
  assert.deepEqual(normalityOf({ ...e('s_n'), formal: 'b t ∧ ¬ 例外 s_a t' }), ['s_a'])
  assert.deepEqual(normalityOf({ ...e('s_p'), formal: '∀ x, p x → 例外 s_a x' }), [])
})

test('書き手が宣言した関係：読み込み、頭に書き戻す（ADR 0077）', () => {
  const src = `import Leanings

sentence ⟨stage⟩ "段階" "→" order

sentence s_p "人生" ⟨stage⟩ s_1 • s_x
sentence s_1 "子ども"
sentence s_x "x"
`
  const r = rangeIn(src)
  const d: DocJson = {
    sentences: [
      sj('s_p', '人生', { items: [{ kind: '⟨stage⟩', id: 's_1' }, { kind: '•', id: 's_x' }] }, r('sentence s_p')),
      sj('s_1', '子ども', {}, r('sentence s_1')),
      sj('s_x', 'x', {}, r('sentence s_x')),
    ],
    arrows: [],
    problems: [],
    extra: [],
    relations: [{ name: 'stage', label: '段階', symbol: '→', style: 'order', range: r('sentence ⟨stage⟩') }],
  }
  const o = outlineFromLean(src, d)
  assert.equal(o.header.trim(), 'import Leanings')
  assert.deepEqual(o.relations, [{ name: 'stage', label: '段階', symbol: '→', style: 'order' }])
  assert.deepEqual(o.sentences[0].items[0], { kind: '⟨stage⟩', id: 's_1' })
  assert.equal(outlineToLean(o), src)
})

test('順序（⟨order⟩）は宣言しなくても使え、正本には書かない。同じ名前の宣言が勝つ（ADR 0099）', async () => {
  const { relationOf, allRelations, kindLabel } = await import('./model.ts')
  const o: Outline = { header: 'import Leanings', rawAfter: {}, sentences: [] }
  assert.equal(relationOf(o, '⟨order⟩')?.style, 'order')
  assert.equal(kindLabel(o, '⟨order⟩').symbol, '↓')
  assert.ok(!outlineToLean(o).includes('⟨order⟩'))
  const mine = { ...o, relations: [{ name: 'order', label: 'x', symbol: '>', style: 'tree' as const }] }
  assert.equal(relationOf(mine, '⟨order⟩')?.symbol, '>')
  assert.equal(allRelations(mine).length, 1)
})

test('名前を置く文（∷。ADR 0081）は形式化として頭に書く', async () => {
  const { outlineToLean, emptySentence } = await import('./model.ts')
  const o = { header: 'import Leanings', rawAfter: {}, sentences: [{ ...emptySentence('s_p', 'P'), formal: '∀ n, s_l n' }, { ...emptySentence('s_l', 'L'), formal: '∷ Nat → Prop' }] }
  const src = outlineToLean(o)
  assert.ok(src.indexOf('sentence s_l ∷ Nat → Prop') < src.indexOf('sentence s_p ≝ ∀ n, s_l n'), src)
  assert.ok(!src.includes('sentence s_l "L"\nsentence s_l ∷'))
})

test('宣言ブロック形式化（ADR 0130）：自動判別・依存順・往復変換', async () => {
  const { isDeclFormal, declaredNamesOf, formalCommand } = await import('./model.ts')
  assert.equal(isDeclFormal('structure Person where\n  name : String'), true)
  assert.equal(isDeclFormal('@[simp]\ndef f (n : Nat) : Nat := n + 1'), true)
  assert.equal(isDeclFormal('-- comment\nnoncomputable abbrev X := Nat'), true)
  assert.equal(isDeclFormal('∀ x, Bird x → Flies x'), false)
  assert.equal(isDeclFormal('∷ Type'), false)

  assert.deepEqual(
    declaredNamesOf('structure Person where\n  age : Nat\n\ninstance instP : Inhabited Person := ⟨⟨0⟩⟩'),
    ['Person', 'instP'],
  )
  assert.deepEqual(
    declaredNamesOf('namespace M\ninductive Color | red | blue\nend M'),
    ['M.Color', 'Color'],
  )

  const src = `import Leanings

sentence s_person ⦃
  structure Person where
    name : String
    age : Nat
  deriving DecidableEq
⦄
sentence s_prop ≝ ∀ p : Person, p.age = p.age

sentence s_prop "年齢は等しい"
sentence s_person "人"
`
  const r = rangeIn(src)
  const d: DocJson = {
    sentences: [
      sj(
        's_prop',
        '年齢は等しい',
        { formal: '∀ p : Person, p.age = p.age' },
        r('sentence s_prop "'),
      ),
      sj(
        's_person',
        '人',
        { formal: '  structure Person where\n    name : String\n    age : Nat\n  deriving DecidableEq', definition: true, decls: ['Person'] },
        r('sentence s_person "'),
      ),
    ],
    arrows: [],
    problems: [],
    extra: [
      { id: 's_person', kind: 'formal', block: true, range: r('sentence s_person ⦃', 6) },
      { id: 's_prop', kind: 'formal', block: false, range: r('sentence s_prop ≝') },
    ],
  }
  const o = outlineFromLean(src, d)
  const person = o.sentences.find((s) => s.id === 's_person')!
  assert.equal(person.formal, 'structure Person where\n  name : String\n  age : Nat\nderiving DecidableEq')
  assert.equal(formalCommand('s_person', person.formal!), 'sentence s_person ⦃\n  structure Person where\n    name : String\n    age : Nat\n  deriving DecidableEq\n⦄')
  // 別名 Person 経由の依存でも s_person が s_prop より先に出る
  assert.equal(outlineToLean(o), src)
})

test('関係の律・Lean 意味述語・反証証明・カスタム関係証明を往復変換する（ADR 0131）', async () => {
  const { relProofKey } = await import('./model.ts')
  const src = `import Leanings

sentence ⟨sub⟩ "下位概念" "⊂" tree [acyclic, irreflexive] := fun p c => ∀ x, c x → p x

sentence s_p ≝ fun n : Nat => n > 0
sentence s_c ≝ fun n : Nat => n > 5

sentence s_p "正の数" ⟨sub⟩ s_c - s_c
sentence s_c "5より大きい"

sentence s_p ⟨sub⟩ s_c := by
  intro n hn
  omega
sentence s_p - s_c := by
  sorry
`
  const r = rangeIn(src)
  const d: DocJson = {
    sentences: [
      sj(
        's_p',
        '正の数',
        {
          formal: 'fun n : Nat => n > 0',
          items: [
            { kind: '⟨sub⟩', id: 's_c' },
            { kind: '-', id: 's_c' },
          ],
          relProofs: [
            { kind: '⟨sub⟩', child: 's_c', text: 'by\n  intro n hn\n  omega', done: true },
            { kind: '-', child: 's_c', text: 'by\n  sorry', done: false },
          ],
        },
        r('sentence s_p "'),
      ),
      sj('s_c', '5より大きい', { formal: 'fun n : Nat => n > 5' }, r('sentence s_c "')),
    ],
    arrows: [],
    problems: [],
    extra: [
      { id: 's_p', kind: 'formal', range: r('sentence s_p ≝') },
      { id: 's_c', kind: 'formal', range: r('sentence s_c ≝') },
      { id: 's_p', kind: 'rel_proof', relKind: '⟨sub⟩', child: 's_c', range: r('sentence s_p ⟨sub⟩', 3) },
      { id: 's_p', kind: 'rel_proof', relKind: '-', child: 's_c', range: r('sentence s_p -', 2) },
    ],
    relations: [
      {
        name: 'sub',
        label: '下位概念',
        symbol: '⊂',
        style: 'tree',
        laws: ['acyclic', 'irreflexive'],
        meaning: 'fun p c => ∀ x, c x → p x',
        range: r('sentence ⟨sub⟩'),
      },
    ],
  }
  const o = outlineFromLean(src, d)
  assert.deepEqual(o.relations, [
    { name: 'sub', label: '下位概念', symbol: '⊂', style: 'tree', laws: ['acyclic', 'irreflexive'], meaning: 'fun p c => ∀ x, c x → p x' },
  ])
  assert.equal(o.sentences[0].relProofs?.[relProofKey('⟨sub⟩', 's_c')], 'by\nintro n hn\nomega')
  assert.equal(o.sentences[0].relProofs?.[relProofKey('-', 's_c')], 'by\nsorry')
  assert.equal(outlineToLean(o), src)
})
