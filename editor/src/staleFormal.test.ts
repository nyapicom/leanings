import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, type Outline } from './model.ts'
import { markChecked, parseBaselines, staleFormals, syncBaselines } from './staleFormal.ts'

const doc = (...sentences: Outline['sentences']): Outline => ({ header: 'import Leanings', rawAfter: {}, sentences })

test('本文や限定だけ変わるとズレを検知し、元に戻す・形式化を変える・確認済みで消える（ADR 0111）', () => {
  const s0 = { ...emptySentence('s_a', '鳥は飛ぶ'), formal: '∀ x, Bird x → Fly x' }
  const s1 = emptySentence('s_b', '未形式化')
  // 初回ロード：既存の形式化は基準として記録され、ズレにならない
  let base = syncBaselines(doc(s0, s1), {})
  assert.deepEqual(staleFormals(doc(s0, s1), base), {})

  // 本文だけ変更 → ズレ検知（前の本文も保持）
  const edited = doc({ ...s0, text: 'すべての鳥は飛ぶ' }, s1)
  base = syncBaselines(edited, base)
  assert.deepEqual(staleFormals(edited, base), {
    s_a: { textChanged: true, qualifiersChanged: false, prevText: '鳥は飛ぶ' },
  })

  // ⌘Z などで本文を戻す → ズレが自動で消える
  base = syncBaselines(doc(s0, s1), base)
  assert.deepEqual(staleFormals(doc(s0, s1), base), {})

  // 限定（∖）を追加 → ズレ検知
  const qualified = doc({ ...s0, items: [{ kind: '∖', id: 's_p' }] }, s1)
  base = syncBaselines(qualified, base)
  assert.deepEqual(staleFormals(qualified, base), {
    s_a: { textChanged: false, qualifiersChanged: true, prevText: '鳥は飛ぶ' },
  })

  // 形式化を直す → 基準が更新されズレが消える
  const fixed = doc({ ...s0, items: [{ kind: '∖', id: 's_p' }], formal: '∀ x, Bird x → ¬ 例外 s_a x → Fly x' }, s1)
  base = syncBaselines(fixed, base)
  assert.deepEqual(staleFormals(fixed, base), {})

  // 本文を変えて「合っている」（markChecked）を押す → ズレが消える
  const reworded = doc({ ...fixed.sentences[0], text: '鳥はたいてい飛ぶ' }, s1)
  base = syncBaselines(reworded, base)
  assert.ok(staleFormals(reworded, base).s_a?.textChanged)
  base = markChecked(reworded, base, ['s_a'])
  assert.deepEqual(staleFormals(reworded, base), {})
})

test('形式化を外した文や消えた文は基準から掃除され、破損 JSON でも安全に読める', () => {
  const s0 = { ...emptySentence('s_a', 'あ'), formal: 'True' }
  let base = syncBaselines(doc(s0), {})
  assert.ok(base.s_a)
  base = syncBaselines(doc({ ...s0, formal: null }), base)
  assert.deepEqual(base, {})
  assert.deepEqual(parseBaselines('{broken'), {})
  assert.deepEqual(parseBaselines(JSON.stringify({ s_a: { text: 'あ', formal: 'True', qualifiers: ['s_b', 's_a'] } })), {
    s_a: { text: 'あ', formal: 'True', qualifiers: ['s_a', 's_b'] },
  })
})
