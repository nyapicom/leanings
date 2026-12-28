import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { countPasteNodes, insertMarkdownTree, parseMarkdownPaste } from './markdownPaste.ts'
import { emptySentence, type Outline } from './model.ts'

describe('markdownPaste', () => {
  it('箇条書きのインデントから親子階層を復元する', () => {
    const md = [
      '- 親1',
      '  - 子1a',
      '    - 孫1a1',
      '  - 子1b',
      '- 親2',
      '  1. 番号1',
      '  2. 番号2',
    ].join('\n')
    const tree = parseMarkdownPaste(md)
    assert.deepEqual(tree, [
      {
        text: '親1',
        children: [
          { text: '子1a', children: [{ text: '孫1a1', children: [] }] },
          { text: '子1b', children: [] },
        ],
      },
      {
        text: '親2',
        children: [
          { text: '番号1', children: [], ordered: true },
          { text: '番号2', children: [], ordered: true },
        ],
      },
    ])
    assert.equal(countPasteNodes(tree), 7)
  })

  it('見出しレベルと配下の箇条書き・段落を階層化する', () => {
    const md = [
      '# 章1',
      '導入の文',
      '## 節1.1',
      '- 要点A',
      '  - 詳細A1',
      '## 節1.2 ##',
      'まとめ',
      '# 章2',
    ].join('\n')
    const tree = parseMarkdownPaste(md)
    assert.deepEqual(tree, [
      {
        text: '章1',
        children: [
          { text: '導入の文', children: [] },
          {
            text: '節1.1',
            children: [{ text: '要点A', children: [{ text: '詳細A1', children: [] }] }],
          },
          {
            text: '節1.2',
            children: [{ text: 'まとめ', children: [] }],
          },
        ],
      },
      { text: '章2', children: [] },
    ])
  })

  it('箇条書き直後の折り返し継続行をつなぎ、空行を挟んだルーズリストも保つ', () => {
    const md = ['- 項目1', '  続きの文', '', '  - 子1', '', '- 項目2'].join('\n')
    const tree = parseMarkdownPaste(md)
    assert.deepEqual(tree, [
      { text: '項目1 続きの文', children: [{ text: '子1', children: [] }] },
      { text: '項目2', children: [] },
    ])
  })

  it('インデントされた通常の複数行テキストも階層化する', () => {
    const text = ['親', '  子A', '    孫A1', '  子B'].join('\n')
    const tree = parseMarkdownPaste(text)
    assert.deepEqual(tree, [
      {
        text: '親',
        children: [
          { text: '子A', children: [{ text: '孫A1', children: [] }] },
          { text: '子B', children: [] },
        ],
      },
    ])
  })

  it('空の文への挿入で最初のノードを流し込み、子と兄弟を作る', () => {
    let seq = 1
    const makeId = () => `s_n${seq++}`
    const o: Outline = {
      header: 'import Leanings',
      sentences: [emptySentence('s_root', '親'), emptySentence('s_empty', '')],
      rawAfter: {},
    }
    o.sentences[0].items.push({ kind: '•', id: 's_empty' })

    const tree = parseMarkdownPaste('- 項目1\n  - 子1\n- 項目2')
    const res = insertMarkdownTree(
      o,
      {
        id: 's_empty',
        parent: 's_root',
        rel: { kind: '•' },
        before: '',
        after: '',
        isZoomRoot: false,
        emptyLeaf: true,
        hasExpandedChildren: false,
      },
      tree,
      makeId,
    )
    const byId = new Map(res.outline.sentences.map((s) => [s.id, s]))
    assert.equal(byId.get('s_empty')?.text, '項目1')
    assert.deepEqual(byId.get('s_empty')?.items, [{ kind: '•', id: 's_n1' }])
    assert.equal(byId.get('s_n1')?.text, '子1')
    assert.deepEqual(byId.get('s_root')?.items, [
      { kind: '•', id: 's_empty' },
      { kind: '•', id: 's_n2' },
    ])
    assert.equal(byId.get('s_n2')?.text, '項目2')
    assert.equal(res.lastId, 's_n2')
  })

  it('本文のある文の途中に貼ると前後に分け、間の木を挿入する', () => {
    let seq = 1
    const makeId = () => `s_n${seq++}`
    const o: Outline = {
      header: 'import Leanings',
      sentences: [emptySentence('s_a', '前半後半')],
      rawAfter: {},
    }
    const tree = parseMarkdownPaste('- 挿入1\n  - 挿入子\n- 挿入2')
    const res = insertMarkdownTree(
      o,
      {
        id: 's_a',
        parent: null,
        rel: { kind: 'root' },
        before: '前半',
        after: '後半',
        isZoomRoot: false,
        emptyLeaf: false,
        hasExpandedChildren: false,
      },
      tree,
      makeId,
    )
    const byId = new Map(res.outline.sentences.map((s) => [s.id, s]))
    assert.equal(byId.get('s_a')?.text, '前半挿入1')
    assert.deepEqual(byId.get('s_a')?.items, [{ kind: '•', id: 's_n1' }])
    assert.equal(byId.get('s_n1')?.text, '挿入子')
    assert.equal(byId.get('s_n2')?.text, '挿入2後半')
  })

  it('番号付きリスト（1. 2. 3.）は順序関係 ⟨order⟩ として挿入する', () => {
    let seq = 1
    const makeId = () => `s_o${seq++}`
    const o: Outline = {
      header: 'import Leanings',
      sentences: [emptySentence('s_root', '親'), emptySentence('s_empty', '')],
      rawAfter: {},
    }
    o.sentences[0].items.push({ kind: '•', id: 's_empty' })

    // 親の下の空行に番号付きリストを貼ると、1行目も含めてすべて ⟨order⟩ になり、配下の混在も保つ
    const md = ['1. 朝', '  - メモ', '  1. 起きる', '  2. 食べる', '2. 昼', '- 補足'].join('\n')
    const tree = parseMarkdownPaste(md)
    const res = insertMarkdownTree(
      o,
      {
        id: 's_empty',
        parent: 's_root',
        rel: { kind: '•' },
        before: '',
        after: '',
        isZoomRoot: false,
        emptyLeaf: true,
        hasExpandedChildren: false,
      },
      tree,
      makeId,
    )
    const byId = new Map(res.outline.sentences.map((s) => [s.id, s]))
    assert.deepEqual(byId.get('s_root')?.items, [
      { kind: '⟨order⟩', id: 's_empty' },
      { kind: '⟨order⟩', id: 's_o4' },
      { kind: '•', id: 's_o5' },
    ])
    assert.equal(byId.get('s_empty')?.text, '朝')
    assert.deepEqual(byId.get('s_empty')?.items, [
      { kind: '•', id: 's_o1' },
      { kind: '⟨order⟩', id: 's_o2' },
      { kind: '⟨order⟩', id: 's_o3' },
    ])
    assert.equal(byId.get('s_o4')?.text, '昼')
    assert.equal(byId.get('s_o5')?.text, '補足')
  })
})
