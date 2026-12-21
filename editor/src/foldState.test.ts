import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  cloneFoldState,
  emptyFoldState,
  foldStorageKey,
  parseFoldState,
  pruneFoldState,
  sameFoldState,
  serializeFoldState,
  type FoldState,
} from './foldState.ts'
import type { Outline, Sentence } from './model.ts'
import { store } from './store.ts'

const s = (id: string, opts: Partial<Sentence> = {}): Sentence => ({
  id,
  text: id,
  claimed: false,
  formal: null,
  froms: [],
  items: [],
  proofs: {},
  proof: null,
  ...opts,
})

const doc = (...sentences: Sentence[]): Outline => ({ header: 'import Leanings', sentences, rawAfter: {} })

describe('foldState', () => {
  it('normalizes workspace paths for storage keys', () => {
    assert.equal(foldStorageKey('/Users/a/docs'), 'fold:/Users/a/docs')
    assert.equal(foldStorageKey('/Users/a/docs///'), 'fold:/Users/a/docs')
    assert.equal(foldStorageKey('C:\\Users\\a\\docs\\'), 'fold:C:/Users/a/docs')
  })

  it('round-trips serializeFoldState and parseFoldState safely', () => {
    const state: FoldState = {
      collapsed: new Set(['/root:s_1', '/root:s_1/•:s_2']),
      shown: new Set(['/root:s_3']),
      open: new Set(['/root:s_4/•:s_2']),
    }
    const parsed = parseFoldState(serializeFoldState(state))
    assert.equal(sameFoldState(state, parsed), true)
    assert.equal(sameFoldState(parseFoldState(null), emptyFoldState()), true)
    assert.equal(sameFoldState(parseFoldState('{bad json'), emptyFoldState()), true)
    assert.equal(sameFoldState(parseFoldState('{"collapsed":[1,"", "/root:a"],"shown":"x"}'), {
      collapsed: new Set(['/root:a']),
      shown: new Set(),
      open: new Set(),
    }), true)
  })

  it('prunes deleted sentences while preserving nested folds and custom relations', () => {
    const o = doc(
      s('s_1', { items: [{ kind: '•', id: 's_2' }] }),
      s('s_2', { items: [{ kind: '⟨例:特⟩', id: 's_3' }] }),
      s('s_3'),
    )
    const state: FoldState = {
      collapsed: new Set(['/root:s_1', '/root:s_1/•:s_2', '/root:s_1/•:s_2/⟨例:特⟩:s_3', '/root:s_1/•:s_gone', 'malformed']),
      shown: new Set(['/root:s_1', '/root:s_gone']),
      open: new Set(['/root:s_2/•:s_3', '/root:s_gone/•:s_3']),
    }
    const pruned = pruneFoldState(state, o)
    assert.deepEqual([...pruned.collapsed].sort(), ['/root:s_1', '/root:s_1/•:s_2', '/root:s_1/•:s_2/⟨例:特⟩:s_3'])
    assert.deepEqual([...pruned.shown], ['/root:s_1'])
    assert.deepEqual([...pruned.open], ['/root:s_2/•:s_3'])
    // 変更がなければ参照をそのまま返す
    assert.equal(pruneFoldState(pruned, o), pruned)
  })

  it('restores saved fold state on store.load and preserves it across zoom and reloadExternal', () => {
    const o = doc(
      s('s_a', { froms: [['s_p']], items: [{ kind: '•', id: 's_a1' }] }),
      s('s_p'),
      s('s_a1', { items: [{ kind: '•', id: 's_a2' }] }),
      s('s_a2'),
      s('s_b', { items: [{ kind: '•', id: 's_b1' }, { kind: '•', id: 's_a1' }] }),
      s('s_b1', { items: [{ kind: '•', id: 's_b2' }] }),
      s('s_b2'),
    )
    const saved: FoldState = {
      collapsed: new Set(['/root:s_a', '/root:s_a/•:s_a1', '/root:s_deleted']),
      shown: new Set(['/root:s_b']),
      open: new Set(['/root:s_b/•:s_a1']),
    }
    store.load(o, new Map(), new Set(), saved)
    assert.equal(store.layout.roots[0].userCollapsed, true)
    assert.equal(store.layout.roots[0].children.length, 0)
    assert.deepEqual([...store.collapsed].sort(), ['/root:s_a', '/root:s_a/•:s_a1'])
    assert.deepEqual([...store.shown], ['/root:s_b'])
    assert.deepEqual([...store.open], ['/root:s_b/•:s_a1'])

    const beforeZoom = cloneFoldState(store.rootFoldState())
    // ズーム中にズーム内を折りたたんでも全体表示の rootFoldState は変わらない
    store.setFocus('s_b')
    assert.equal(store.focus, 's_b')
    store.toggleCollapse('/root:s_b/•:s_b1', true)
    assert.equal(store.collapsed.has('/root:s_b/•:s_b1'), true)
    assert.equal(sameFoldState(store.rootFoldState(), beforeZoom), true)

    // ズームから戻ると全体表示の折りたたみが復元される
    store.setFocus(null)
    assert.equal(store.focus, null)
    assert.equal(sameFoldState(store.rootFoldState(), beforeZoom), true)
    assert.equal(store.layout.roots[0].userCollapsed, true)

    // ズーム中にズーム外の折りたたまれた文へジャンプすると、全体に戻りつつ必要な親だけ開く
    store.toggleCollapse('/root:s_b', true)
    store.setFocus('s_b1')
    store.jump({ id: 's_a2' })
    assert.equal(store.focus, null)
    assert.equal(store.collapsed.has('/root:s_a'), false)
    assert.equal(store.collapsed.has('/root:s_a/•:s_a1'), false)
    assert.equal(store.collapsed.has('/root:s_b'), true)

    // 履歴の戻る・進むでも全体表示の折りたたみを保つ
    assert.equal(store.travel(-1), true)
    assert.equal(store.focus, 's_b1')
    assert.equal(store.rootFoldState().collapsed.has('/root:s_b'), true)
    assert.equal(store.travel(1), true)
    assert.equal(store.focus, null)
    assert.equal(store.collapsed.has('/root:s_b'), true)

    // 外部リロードで残った文の折りたたみは維持され、消えた文は取り除かれる
    const trimmed = doc(
      s('s_b', { items: [{ kind: '•', id: 's_b1' }] }),
      s('s_b1'),
    )
    store.reloadExternal(trimmed)
    assert.deepEqual([...store.collapsed], ['/root:s_b'])
    assert.deepEqual([...store.open], [])
  })
})
