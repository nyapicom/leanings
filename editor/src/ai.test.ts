import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aiEntries, firstAi, moveAi, emptyAiSettings } from './ai.ts'

const found = [
  { id: 'claude', name: 'Claude Code', path: '/bin/claude', version: '2.0' },
  { id: 'codex', name: 'Codex CLI', path: '/bin/codex', version: null },
  { id: 'gemini', name: 'Gemini CLI', path: null, version: null },
]

test('aiEntries：優先順位の順、順位のないものは後ろに元の並びで', () => {
  const s = { ...emptyAiSettings, order: ['gemini', 'codex'], custom: [{ id: 'c1', name: 'Ollama', command: 'ollama run x' }] }
  assert.deepEqual(aiEntries(found, s).map((e) => e.id), ['gemini', 'codex', 'claude', 'c1'])
})

test('firstAi：見つからないもの・使わないものは飛ばす', () => {
  const s = { ...emptyAiSettings, order: ['gemini', 'codex', 'claude'], disabled: ['codex'] }
  assert.equal(firstAi(aiEntries(found, s))?.id, 'claude')
  assert.equal(firstAi(aiEntries([], emptyAiSettings)), undefined)
})

test('moveAi：入れ替え。端では変えない', () => {
  const es = aiEntries(found, emptyAiSettings)
  assert.deepEqual(moveAi(es, 1, -1), ['codex', 'claude', 'gemini'])
  assert.deepEqual(moveAi(es, 0, -1), ['claude', 'codex', 'gemini'])
})
