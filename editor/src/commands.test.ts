import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyEdits, buildPrompt, commandKeys, currentOf, editProblem, parseCommand, parseEdits, targetIds } from './commands.ts'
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
    { kind: 'formal', id: 's_a', text: '∀ n : Nat, n = n' },
    { kind: 'formal', id: 's_b', text: 'fun x : Nat =>\n  x % 2 = 0' },
  ])
  assert.deepEqual(parseEdits('```lean\nsentence s_c ≝ True\n```'), [{ kind: 'formal', id: 's_c', text: 'True' }])
  const p = '```leanings-edits\nsentence s_a := by\n  exact h_s_b\nsentence s_c ⇐ s_a s_b := fun a _ => a\n```'
  assert.deepEqual(parseEdits(p), [
    { kind: 'proof', id: 's_a', text: 'by\n  exact h_s_b' },
    { kind: 'groupProof', id: 's_c', group: ['s_a', 's_b'], text: 'fun a _ => a' },
  ])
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
  assert.deepEqual(targetIds(o, 'unproved-claims', []), ['s_c'])
  const o2 = applyEdits(o, [
    { kind: 'formal', id: 's_a', text: '1 = 1' },
    { kind: 'formal', id: 's_zz', text: 'True' },
    { kind: 'proof', id: 's_c', text: 'by simp' },
    { kind: 'groupProof', id: 's_c', group: ['s_b'], text: 'id' },
  ])
  assert.equal(o2.sentences[0].formal, '1 = 1')
  assert.equal(o2.sentences[2].proof, 'by simp')
  assert.equal(o.sentences[0].formal, null)
  assert.deepEqual(targetIds(o2, 'unproved-claims', []), ['s_a'])
  assert.equal(editProblem(o, { kind: 'groupProof', id: 's_c', group: ['s_b'], text: 'id' }), 'その前提の組は文書にない')
  const o3 = { ...o, sentences: o.sentences.map((s) => (s.id === 's_c' ? { ...s, froms: [['s_b']], proofs: { s_b: 'old' } } : s)) }
  assert.equal(currentOf(o3, { kind: 'groupProof', id: 's_c', group: ['s_b'], text: 'id' }), 'old')
  assert.equal(applyEdits(o3, [{ kind: 'groupProof', id: 's_c', group: ['s_b'], text: 'id' }]).sentences[2].proofs.s_b, 'id')
  const cmd = parseCommand('b', 'f', '---\noutput: edits\n---\n手順X')
  const p = buildPrompt(cmd, o, '/d.lean', 'SRC', ['s_a'])
  assert.match(p, /手順X/)
  assert.match(p, /leanings-edits/)
  assert.match(p, /- s_a：主張 補足（未形式化）/)
  assert.match(p, /SRC/)
})

test('commandKeys：行ごとに属するコマンド', () => {
  const src = 'import Leanings\n\nsentence s_a ≝ fun x =>\n  x\nsentence s_a "本文"\nsentence s_a := by\n  simp\nsentence s_b ⇐ s_a := id\ntheorem t : True := trivial'
  assert.deepEqual(commandKeys(src), ['other', 'other', 'formal:s_a', 'formal:s_a', 'sentence:s_a', 'proof:s_a', 'proof:s_a', 'proof:s_b', 'other'])
})
