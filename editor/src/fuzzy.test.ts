import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fuzzyScore } from './fuzzy.ts'

test('fuzzyScore：続けて含むものを先に、部分列でも合う', () => {
  assert.equal(fuzzyScore('', '誤訳を確かめる'), 0)
  assert.equal(fuzzyScore('誤訳', '誤訳を確かめる（AI）'), 0)
  assert.ok(fuzzyScore('誤確', '誤訳を確かめる')! >= 1000)
  assert.equal(fuzzyScore('xyz', '誤訳を確かめる'), null)
  assert.equal(fuzzyScore('Erd', 'Erdos242.lean'), 0)
  assert.ok(fuzzyScore('lean', 'Lean のソースを見る')! < fuzzyScore('ln', 'Lean のソースを見る')!)
})
