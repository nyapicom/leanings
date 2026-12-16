import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aiEntries, aiLabel, effortsOf, firstAi, moveAi, providerOf, withModel, emptyAiSettings } from './ai.ts'

const found = [
  { id: 'claude', name: 'Claude Code', path: '/bin/claude', version: '2.0', models: [], efforts: ['low', 'max'] },
  {
    id: 'codex',
    name: 'Codex CLI',
    path: '/bin/codex',
    version: null,
    models: [
      { id: 'a', name: 'A', efforts: ['low', 'ultra'] },
      { id: 'b', name: 'B', efforts: ['low'] },
    ],
    efforts: ['low', 'ultra'],
  },
  { id: 'gemini', name: 'Gemini CLI', path: null, version: null, models: [], efforts: [] },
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

test('モデルと推論の強さ：見せる名前・渡す引数・モデルを変えたら受けない強さを外す', () => {
  const s = { ...emptyAiSettings, choice: { codex: { model: 'a', effort: 'ultra' }, gemini: { model: 'gemini-x' } } }
  const [claude, codex, gemini] = aiEntries(found, s)
  assert.equal(aiLabel(claude), 'Claude Code')
  assert.equal(aiLabel(codex), 'Codex CLI · A ultra')
  assert.equal(aiLabel(gemini), 'Gemini CLI · gemini-x')
  assert.deepEqual(providerOf(codex), { id: 'codex', command: null, model: 'a', effort: 'ultra' })
  assert.deepEqual(effortsOf(codex, 'b'), ['low'])
  assert.deepEqual(withModel(codex, 'b'), { model: 'b', effort: undefined })
  assert.deepEqual(withModel(codex, ''), { model: undefined, effort: 'ultra' })
})
