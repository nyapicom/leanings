import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Node as PMNode } from '@tiptap/pm/model'
import { rowsForExport } from './editor/clipboard.ts'

type FakeNode = {
  type: { name: string }
  isText?: boolean
  text?: string
  attrs: Record<string, unknown>
  firstChild?: FakeNode
  forEach: (f: (n: FakeNode) => void) => void
}

function row(text: string, opts: { relStyle?: string | null; url?: string | null; children?: FakeNode[] } = {}): FakeNode {
  const textNode: FakeNode = { type: { name: 'text' }, isText: true, text, attrs: {}, forEach: () => {} }
  const para: FakeNode = {
    type: { name: 'paragraph' },
    attrs: {},
    forEach: (f) => {
      if (text) f(textNode)
    },
  }
  const kids = opts.children ?? []
  const list: FakeNode | null = kids.length
    ? { type: { name: 'bulletList' }, attrs: {}, forEach: (f) => kids.forEach(f) }
    : null
  return {
    type: { name: 'listItem' },
    attrs: { relStyle: opts.relStyle ?? null, url: opts.url ?? null },
    firstChild: para,
    forEach: (f) => {
      f(para)
      if (list) f(list)
    },
  }
}

test('rowsForExport：順序（order）の行は Markdown の番号付きリスト（1. 2. 3.）と HTML の ol にする', () => {
  const roots = [
    row('1日', {
      children: [
        row('朝', { relStyle: 'order' }),
        row('昼', { relStyle: 'order' }),
        row('夜', { relStyle: 'order' }),
      ],
    }),
  ]
  const out = rowsForExport(roots as unknown as PMNode[])
  assert.equal(out.text, ['- 1日', '\t1. 朝', '\t2. 昼', '\t3. 夜'].join('\n'))
  assert.equal(out.html, '<ul><li>1日<ol><li>朝</li><li>昼</li><li>夜</li></ol></li></ul>')
})

test('rowsForExport：通常行と順序行が混在・ネストしていても連番を正しく区切る', () => {
  const roots = [
    row('流れ', {
      children: [
        row('前置き'),
        row('手順A', {
          relStyle: 'order',
          children: [row('メモ'), row('細目1', { relStyle: 'order' }), row('細目2', { relStyle: 'order' })],
        }),
        row('手順B', { relStyle: 'order', url: 'https://example.com/' }),
        row('補足'),
        row('別列1', { relStyle: 'order' }),
      ],
    }),
  ]
  const out = rowsForExport(roots as unknown as PMNode[])
  assert.equal(
    out.text,
    [
      '- 流れ',
      '\t- 前置き',
      '\t1. 手順A',
      '\t\t- メモ',
      '\t\t1. 細目1',
      '\t\t2. 細目2',
      '\t2. [手順B](https://example.com/)',
      '\t- 補足',
      '\t1. 別列1',
    ].join('\n'),
  )
  assert.equal(
    out.html,
    '<ul><li>流れ<ul><li>前置き</li></ul><ol><li>手順A<ul><li>メモ</li></ul><ol><li>細目1</li><li>細目2</li></ol></li><li><a href="https://example.com/">手順B</a></li></ol><ul><li>補足</li></ul><ol><li>別列1</li></ol></li></ul>',
  )
})
