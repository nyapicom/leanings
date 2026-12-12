import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyEdits, buildPrompt, commandKeys, parseCommand, parseEdits, targetIds } from './commands.ts'
import { emptySentence, type Outline } from './model.ts'

test('parseCommand：設定と手順を読み、誤りを示す', () => {
  const c = parseCommand('p', 'fix', '---\ntitle: 直す\noutput: edits # 案\ntargets: document, sentence\n---\n手順\n')
  assert.equal(c.title, '直す')
  assert.equal(c.output, 'edits')
  assert.deepEqual(c.targets, ['document', 'sentence'])
  assert.equal(c.body, '手順')
  assert.equal(c.error, undefined)
  const d = parseCommand('q', 'raw', '設定なしの手順')
  assert.equal(d.title, 'raw')
  assert.deepEqual(d.targets, ['document'])
  assert.equal(d.output, 'report')
  assert.ok(parseCommand('r', 'x', '---\noutput: patch\ntargets: all\n---\nあ').error)
})

test('parseEdits：leanings-edits のブロックから、複数行の項も含めて取り出す', () => {
  const a = '理由…\n```leanings-edits\nsentence s_a ≝ ∀ n : Nat, n = n\nsentence s_b ≝ fun x : Nat =>\n  x % 2 = 0\n```\n後書き'
  assert.deepEqual(parseEdits(a), [
    { id: 's_a', formal: '∀ n : Nat, n = n' },
    { id: 's_b', formal: 'fun x : Nat =>\n  x % 2 = 0' },
  ])
  assert.deepEqual(parseEdits('```lean\nsentence s_c ≝ True\n```'), [{ id: 's_c', formal: 'True' }])
  assert.deepEqual(parseEdits('案なし'), [])
})

const outline = (): Outline => ({
  header: 'import Leanings',
  rawAfter: {},
  sentences: [
    { ...emptySentence('s_a', '主張 [[s_b]]'), claimed: true },
    { ...emptySentence('s_b', '補足'), formal: 'True' },
    { ...emptySentence('s_c', 'もう一つ'), claimed: true, formal: 'False' },
  ],
})

test('targetIds・applyEdits・buildPrompt', () => {
  const o = outline()
  assert.deepEqual(targetIds(o, 'unformalized-claims', []), ['s_a'])
  assert.deepEqual(targetIds(o, 'sentence', ['s_c']), ['s_c'])
  const o2 = applyEdits(o, [{ id: 's_a', formal: '1 = 1' }, { id: 's_zz', formal: 'True' }])
  assert.equal(o2.sentences[0].formal, '1 = 1')
  assert.equal(o.sentences[0].formal, null)
  const cmd = parseCommand('b', 'f', '---\noutput: edits\n---\n手順X')
  const p = buildPrompt(cmd, o, '/d.lean', 'SRC', ['s_a'])
  assert.match(p, /手順X/)
  assert.match(p, /leanings-edits/)
  assert.match(p, /- s_a：主張 補足（未形式化）/)
  assert.match(p, /SRC/)
})

test('commandKeys：行ごとに属するコマンド', () => {
  const src = 'import Leanings\n\nsentence s_a ≝ fun x =>\n  x\nsentence s_a "本文"\nsentence s_a := by\n  simp\ntheorem t : True := trivial'
  assert.deepEqual(commandKeys(src), ['other', 'other', 'formal:s_a', 'formal:s_a', 'sentence:s_a', 'proof:s_a', 'proof:s_a', 'other'])
})
