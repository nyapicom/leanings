import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import type { JSONContent } from '@tiptap/core'
import { patchDoc } from './editor/diffDoc.ts'
import { get } from './ops.ts'
import { sameStaleMap, syncBaselines, staleFormals } from './staleFormal.ts'
import type { Outline } from './model.ts'

// editor/schema.ts と同等の構造を持つテスト用 ProseMirror スキーマ
const schema = new Schema({
  nodes: {
    doc: { content: 'bulletList' },
    bulletList: { content: 'listItem+' },
    listItem: {
      content: 'paragraph bulletList?',
      attrs: {
        key: { default: null },
        id: { default: null },
        parent: { default: null },
        rel: { default: 'root' },
        folded: { default: null },
        userCollapsed: { default: false },
        foldedChildren: { default: 0 },
        claimed: { default: false },
      },
    },
    paragraph: { content: 'inline*' },
    text: { group: 'inline' },
    leanLink: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: {
        target: { default: null },
        alias: { default: null },
        label: { default: '' },
      },
    },
  },
})

function item(
  id: string,
  text: string,
  opts: {
    key?: string
    parent?: string | null
    rel?: string
    folded?: string | null
    userCollapsed?: boolean
    foldedChildren?: number
    claimed?: boolean
    link?: { target: string; label: string }
    children?: JSONContent[]
  } = {},
): JSONContent {
  const inline: JSONContent[] = []
  if (text) inline.push({ type: 'text', text })
  if (opts.link) inline.push({ type: 'leanLink', attrs: { target: opts.link.target, alias: null, label: opts.link.label } })
  return {
    type: 'listItem',
    attrs: {
      key: opts.key ?? `/${id}`,
      id,
      parent: opts.parent ?? null,
      rel: opts.rel ?? 'root',
      folded: opts.folded ?? null,
      userCollapsed: opts.userCollapsed ?? false,
      foldedChildren: opts.foldedChildren ?? 0,
      claimed: opts.claimed ?? false,
    },
    content: [
      { type: 'paragraph', content: inline },
      ...(opts.children?.length ? [{ type: 'bulletList', content: opts.children }] : []),
    ],
  }
}

function makeState(roots: JSONContent[]): EditorState {
  const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'bulletList', content: roots }] })
  return EditorState.create({ schema, doc })
}

function applyPatch(state: EditorState, nextRoots: JSONContent[]) {
  const tr = state.tr
  const changed = patchDoc(tr, schema, nextRoots)
  const expected = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'bulletList', content: nextRoots }] })
  assert.deepEqual(tr.doc.toJSON(), expected.toJSON())
  return { tr, changed, state: state.apply(tr) }
}

test('patchDoc：変化がないときはトランザクションに変更を積まない（ADR 0126）', () => {
  const roots = [item('s_1', '根', { children: [item('s_2', '子', { key: '/s_1/s_2', parent: 's_1', rel: '•' })] })]
  const st = makeState(roots)
  const { tr, changed } = applyPatch(st, roots)
  assert.equal(changed, false)
  assert.equal(tr.steps.length, 0)
})

test('patchDoc：深い 1 行の属性変更・本文/リンク変更・子開閉が最小ステップで完全一致する', () => {
  const child = (collapsed: boolean, text = '子', linkLabel = '参照先') =>
    item('s_2', text, {
      key: '/s_1/s_2',
      parent: 's_1',
      rel: '•',
      userCollapsed: collapsed,
      foldedChildren: collapsed ? 1 : 0,
      link: { target: 's_9', label: linkLabel },
      children: collapsed ? [] : [item('s_3', '孫', { key: '/s_1/s_2/s_3', parent: 's_2', rel: '•' })],
    })

  const s0 = makeState([item('s_1', '根', { children: [child(false)] }), item('s_9', '参照先')])

  // 1. 深い行の折りたたみ（子 bulletList 削除 + 属性変更 = 2 steps、根や兄弟 s_9 には触れない）
  const r1 = applyPatch(s0, [item('s_1', '根', { children: [child(true)] }), item('s_9', '参照先')])
  assert.equal(r1.changed, true)
  assert.equal(r1.tr.steps.length, 2)

  // 2. 展開 + リンクラベル更新
  const r2 = applyPatch(r1.state, [item('s_1', '根', { children: [child(false, '子（更新）', '新しい参照先')] }), item('s_9', '参照先')])
  assert.equal(r2.changed, true)
  assert.equal(r2.tr.steps.length, 3)

  // 3. 兄弟の挿入・削除・並べ替え
  const r3 = applyPatch(r2.state, [
    item('s_0', '先頭に追加'),
    item('s_1', '根', { children: [child(false, '子（更新）', '新しい参照先')] }),
    item('s_9', '参照先'),
  ])
  assert.equal(r3.changed, true)
  assert.equal(r3.tr.steps.length, 1)

  // 4. 空文書フォールバックへの切替と復帰
  const emptyRoots: JSONContent[] = [{ type: 'listItem', attrs: { key: '', id: null }, content: [{ type: 'paragraph' }] }]
  const r4 = applyPatch(r3.state, emptyRoots)
  assert.equal(r4.changed, true)
  const r5 = applyPatch(r4.state, [item('s_1', '復活')])
  assert.equal(r5.changed, true)
})

test('大規模文書（2,000 文）：get・syncBaselines・patchDoc が正確かつ高速に動く（ADR 0126）', () => {
  const N = 2000
  const sentences = Array.from({ length: N }, (_, i) => ({
    id: `s_${i}`,
    text: `文 ${i} の本文`,
    claimed: i % 10 === 0,
    froms: [] as string[][],
    items: i % 5 === 0 && i + 1 < N ? [{ kind: '•' as const, id: `s_${i + 1}` }] : [],
    formal: i % 4 === 0 ? `True` : null,
    proofs: {},
    proof: null,
  }))
  const outline: Outline = { header: 'import Leanings', sentences, rawAfter: {} }

  // 1. get() の O(1) キャッシュ
  const tGet = performance.now()
  for (let i = 0; i < N; i++) {
    assert.equal(get(outline, `s_${i}`)?.id, `s_${i}`)
  }
  const getMs = performance.now() - tGet
  assert.ok(getMs < 100, `get 2000x took ${getMs}ms`)

  // 2. syncBaselines の参照維持と sameStaleMap
  const b0 = syncBaselines(outline, {})
  const b1 = syncBaselines(outline, b0)
  assert.equal(b1, b0, '変化がなければ同じ参照を返す')
  const st0 = staleFormals(outline, b0)
  const st1 = staleFormals(outline, b1)
  assert.equal(sameStaleMap(st0, st1), true)

  // 3. 2,000 行のうち中央の 1 行だけ属性と本文を変更する patchDoc
  const roots = Array.from({ length: N }, (_, i) => item(`s_${i}`, `文 ${i}`))
  const state = makeState(roots)
  const nextRoots = [...roots]
  nextRoots[1000] = item('s_1000', '文 1000（編集後）', { claimed: true })

  const tPatch = performance.now()
  const { tr, changed } = applyPatch(state, nextRoots)
  const patchMs = performance.now() - tPatch
  assert.equal(changed, true)
  assert.equal(tr.steps.length, 2, '1 行の paragraph 更新と attrs 更新の 2 ステップだけ')
  assert.ok(patchMs < 200, `patchDoc 2000 rows took ${patchMs}ms`)
})
