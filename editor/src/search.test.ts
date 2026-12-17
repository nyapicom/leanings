import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allHits, matchSegments, replaceAllInOutline, replaceInSentence, replaceInText } from './search.ts'
import { emptySentence, type Outline } from './model.ts'
import { store } from './store.ts'

test('matchSegments：大文字と小文字を区別せず、すべての一致を返す', () => {
  assert.deepEqual(matchSegments([{ text: 'Abc abc', from: 10, atom: false }], 'ABC'), [
    { from: 10, to: 13 },
    { from: 14, to: 17 },
  ])
  assert.deepEqual(matchSegments([{ text: 'a', from: 0, atom: false }], ''), [])
})

test('matchSegments：リンクの表示名に一致したらリンクの節点ごと', () => {
  const segs = [
    { text: 'x ', from: 1, atom: false },
    { text: '素数', from: 3, atom: true },
    { text: 'の和', from: 4, atom: false },
  ]
  assert.deepEqual(matchSegments(segs, '数の'), [{ from: 3, to: 5 }])
  assert.deepEqual(matchSegments(segs, '素'), [{ from: 3, to: 4 }])
})

test('replaceInText：[[ID]] リンクを壊さずに本文の文字列部分だけを置換する', () => {
  const src = 's_1 の解説 [[s_1]] と s_1 の別名 [[s_1|s_1]]'
  const r = replaceInText(src, 's_1', '定理A')
  assert.equal(r.count, 2)
  assert.equal(r.text, '定理A の解説 [[s_1]] と 定理A の別名 [[s_1|s_1]]')

  const first = replaceInText(src, 's_1', '定理A', true)
  assert.equal(first.count, 1)
  assert.equal(first.text, '定理A の解説 [[s_1]] と s_1 の別名 [[s_1|s_1]]')
})

test('replaceInSentence・replaceAllInOutline・allHits（形式化含む）', () => {
  const a = emptySentence('s_a', '有限整域 R')
  a.formal = '∀ R, IsDomain R'
  const b = emptySentence('s_b', 'R は体')
  b.formal = '∀ R, IsDomain R → IsField R'
  const o: Outline = { header: 'import Leanings', sentences: [a, b], rawAfter: {} }

  store.load(o)
  assert.equal(allHits('IsDomain', false).length, 0)
  const fhits = allHits('IsDomain', true)
  assert.deepEqual(
    fhits.map((h) => ({ id: h.id, inText: h.inText, inFormal: h.inFormal })),
    [
      { id: 's_a', inText: false, inFormal: true },
      { id: 's_b', inText: false, inFormal: true },
    ],
  )

  const one = replaceInSentence(o, 's_a', 'IsDomain', 'IsIntegralDomain', { includeFormal: true, firstOnly: true })
  assert.equal(one.count, 1)
  assert.equal(one.outline.sentences[0].formal, '∀ R, IsIntegralDomain R')

  const all = replaceAllInOutline(o, ['s_a', 's_b'], 'IsDomain', 'IsIntegralDomain', { includeFormal: true })
  assert.equal(all.count, 2)
  assert.equal(all.sentences, 2)
  assert.equal(all.outline.sentences[0].formal, '∀ R, IsIntegralDomain R')
  assert.equal(all.outline.sentences[1].formal, '∀ R, IsIntegralDomain R → IsField R')
})
