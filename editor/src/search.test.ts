import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchSegments } from './search.ts'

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
