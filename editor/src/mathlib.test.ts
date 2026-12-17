import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mathlibProgressText, suggestMathlibModules } from './mathlib.ts'

test('suggestMathlibModules は分割された子モジュールや親・一致語を優先して返す', () => {
  const available = [
    'Mathlib',
    'Mathlib.Data.Nat.Prime.Basic',
    'Mathlib.Data.Nat.Prime.Defs',
    'Mathlib.Data.Nat.Prime.Factorial',
    'Mathlib.Data.Nat.Basic',
    'Mathlib.Algebra.Group.Basic',
  ]
  const got = suggestMathlibModules('Mathlib.Data.Nat.Prime', available, 4)
  assert.equal(got[0], 'Mathlib.Data.Nat.Prime.Basic')
  assert.equal(got[1], 'Mathlib.Data.Nat.Prime.Defs')
  assert.ok(!got.includes('Mathlib'))
  assert.equal(got.length, 4)
})

test('mathlibProgressText は件数があるとき割合を含める', () => {
  const withRatio = mathlibProgressText({ phase: 'download', done: 1, total: 4, detail: '' })
  assert.ok(withRatio.includes('1/4') && withRatio.includes('25%'))
  const withoutTotal = mathlibProgressText({ phase: 'clone', done: 0, total: 0, detail: 'mathlib4' })
  assert.ok(withoutTotal.includes('mathlib4'))
})
