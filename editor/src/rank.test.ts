import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addPick, DECAY, orderKey, pickWeight, relationCounts, sentenceRank } from './rank.ts'
import { emptySentence, type Outline, type Sentence } from './model.ts'

const DAY = 86400000
const s = (id: string, extra: Partial<Sentence> = {}): Sentence => ({ ...emptySentence(id, id), ...extra })

test('選んだ重みは1日ごとに DECAY 倍になり、選ぶと1足す（ADR 0079）', () => {
  let p = addPick({}, 'a', 0)
  assert.equal(pickWeight(p, 'a', 0), 1)
  assert.ok(Math.abs(pickWeight(p, 'a', 10 * DAY) - DECAY ** 10) < 1e-9)
  p = addPick(p, 'a', 10 * DAY)
  assert.ok(Math.abs(pickWeight(p, 'a', 10 * DAY) - (1 + DECAY ** 10)) < 1e-9)
  // 最近1回選んだ文は、昔たくさん選んだ文より上になりうる
  let old = {}
  for (let i = 0; i < 3; i++) old = addPick(old, 'b', 0)
  assert.ok(pickWeight(addPick({}, 'c', 100 * DAY), 'c', 100 * DAY) > pickWeight(old, 'b', 100 * DAY))
})

test('段（続けて含む・部分列）を先に決め、段の中は文の点で並べる', () => {
  const o: Outline = { header: '', rawAfter: {}, sentences: [s('P', { froms: [['a']], items: [{ kind: '+', id: 'b' }] }), s('a'), s('b')] }
  const rels = relationCounts(o)
  assert.equal(rels.get('P'), 2)
  assert.equal(rels.get('a'), 1)
  // 関係が多い・短い文が上
  assert.ok(sentenceRank(s('P'), 'P', {}, rels, 0) > sentenceRank(s('a'), 'a', {}, rels, 0))
  assert.ok(sentenceRank(s('x'), 'x', {}, rels, 0) > sentenceRank(s('y'), 'y'.repeat(200), {}, rels, 0))
  // よく選ぶ文は、少し後ろで合っても上。ただし部分列でしか合わない文は続けて含む文より下
  const picked = sentenceRank(s('a'), 'a', addPick({}, 'a', 0), rels, 0)
  const plain = sentenceRank(s('b'), 'b', {}, rels, 0)
  assert.ok(orderKey(5, picked) < orderKey(0, plain))
  assert.ok(orderKey(999, plain) < orderKey(1000, picked * 10))
})
