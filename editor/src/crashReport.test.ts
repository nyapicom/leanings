import test from 'node:test'
import assert from 'node:assert/strict'
import { formatCrashReport } from './crashReport.ts'

test('Error と componentStack を読みやすい文字列にまとめる', () => {
  const err = new TypeError('cannot read foo')
  const report = formatCrashReport(err, '\n    at SentencePanel\n    at App')
  assert.match(report, /TypeError: cannot read foo/)
  assert.match(report, /Component stack:\n\s*at SentencePanel/)
})

test('stack がない Error・文字列・オブジェクトでも落ちずに整形する', () => {
  const err = new Error('boom')
  err.stack = undefined
  assert.equal(formatCrashReport(err), 'Error: boom')
  assert.equal(formatCrashReport('plain failure'), 'plain failure')
  assert.match(formatCrashReport({ code: 42 }), /"code": 42/)
})
