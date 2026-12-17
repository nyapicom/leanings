import test from 'node:test'
import assert from 'node:assert/strict'
import { canAutoReloadExternal, classifyExternalChanges } from './externalSync.ts'

test('classifyExternalChanges：自己書き込み（内容一致）は無視する（ADR 0125）', () => {
  const last = new Map([['/ws/Notes/f_i.lean', 'import Leanings\nsentence s_1 "a"\n']])
  const disk = new Map([['/ws/Notes/f_i.lean', 'import Leanings\nsentence s_1 "a"\n']])
  const res = classifyExternalChanges(last, disk, ['/ws/Notes/f_i.lean'])
  assert.deepEqual(res.docChanged, [])
  assert.deepEqual(res.auxChanged, [])
})

test('classifyExternalChanges：文書の外部編集・新規追加・削除と補助 .lean の変更を分類する', () => {
  const last = new Map([
    ['/ws/Notes/f_i.lean', 'import Leanings\nsentence s_1 "old"\n'],
    ['/ws/Notes/f_j.lean', 'import Leanings\nsentence s_2 "gone"\n'],
    ['/ws/Notes/f_k.lean', ''],
  ])
  const disk = new Map([
    ['/ws/Notes/f_i.lean', 'import Leanings\nsentence s_1 "new"\n'],
    ['/ws/Notes/f_new.lean', 'import Leanings\nsentence s_3 "added"\n'],
  ])
  const res = classifyExternalChanges(last, disk, ['/ws/Notes/f_i.lean', '/ws/Notes/Helper.lean'])
  assert.deepEqual(res.docChanged, ['/ws/Notes/f_i.lean', '/ws/Notes/f_j.lean', '/ws/Notes/f_new.lean'])
  assert.deepEqual(res.auxChanged, ['/ws/Notes/Helper.lean'])
})

test('canAutoReloadExternal：すべて安全な状態のときだけ true を返す', () => {
  const clean = { loading: false, syncing: false, hasUnsavedLocal: false, hasActiveAi: false, isComposing: false }
  assert.equal(canAutoReloadExternal(clean), true)
  assert.equal(canAutoReloadExternal({ ...clean, loading: true }), false)
  assert.equal(canAutoReloadExternal({ ...clean, syncing: true }), false)
  assert.equal(canAutoReloadExternal({ ...clean, hasUnsavedLocal: true }), false)
  assert.equal(canAutoReloadExternal({ ...clean, hasActiveAi: true }), false)
  assert.equal(canAutoReloadExternal({ ...clean, isComposing: true }), false)
})
