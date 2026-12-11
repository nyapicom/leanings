// エディタ本体（TipTap / ProseMirror）の拡張。
// 文書は1つの箇条書き。箇条書きの項目が文で、入れ子が文の親子（ノートという単位はない）。
import { Extension, Node, mergeAttributes, type Editor, type JSONContent } from '@tiptap/core'
import { ListItem } from '@tiptap/extension-list'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import Suggestion from '@tiptap/suggestion'
import { newId, parsePieces, piecesToText, type Outline, type Piece, type Sentence } from './model'

/** 文書の一番上は箇条書き1つだけ */
export const Doc = Node.create({ name: 'doc', topNode: true, content: 'bulletList' })

/** 文。ID・主張しているか・根拠（⇐）を属性に持つ */
export const SentenceItem = ListItem.extend({
  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-id'),
        renderHTML: (a) => (a.id ? { 'data-id': a.id } : {}),
      },
      claimed: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-claimed') === 'true',
        renderHTML: (a) => (a.claimed ? { 'data-claimed': 'true' } : {}),
      },
      froms: { default: [], rendered: false },
    }
  },
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // ⌘Enter で「主張」を切り替える
      'Mod-Enter': () => {
        const item = currentItem(this.editor)
        if (!item) return false
        return this.editor
          .chain()
          .command(({ tr }) => {
            tr.setNodeMarkup(item.pos, undefined, { ...item.node.attrs, claimed: !item.node.attrs.claimed })
            return true
          })
          .run()
      },
    }
  },
  addProseMirrorPlugins() {
    return [idsAndLabels()]
  },
})

/** 文中のリンク `[[ID|表示名]]`。表示は表示名、なければリンク先の文の本文 */
export const LeanLink = Node.create({
  name: 'leanLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      target: { default: null, parseHTML: (el) => el.getAttribute('data-link') },
      alias: { default: null, rendered: false },
      label: { default: '', rendered: false },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-link]' }]
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-link': node.attrs.target, class: 'lean-link' }),
      node.attrs.alias || node.attrs.label || node.attrs.target,
    ]
  },
  renderText({ node }) {
    return node.attrs.alias || node.attrs.label || ''
  },
})

/** カーソルのある文 */
export function currentItem(editor: Editor): { pos: number; node: PMNode } | null {
  const $from = editor.state.selection.$from
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d)
    if (node.type.name === 'listItem') return { pos: $from.before(d), node }
  }
  return null
}

/** 文の表示用の本文（リンクは表示名かリンク先の本文） */
export function itemLabel(item: PMNode): string {
  const para = item.firstChild
  if (!para) return ''
  let s = ''
  para.forEach((n) => {
    if (n.isText) s += n.text
    else if (n.type.name === 'leanLink') s += n.attrs.alias || n.attrs.label || n.attrs.target
  })
  return s
}

/** すべての文（ID と表示用の本文） */
export function allSentences(editor: Editor): { id: string; label: string }[] {
  const out: { id: string; label: string }[] = []
  editor.state.doc.descendants((n) => {
    if (n.type.name === 'listItem' && n.attrs.id) out.push({ id: n.attrs.id, label: itemLabel(n) })
    return true
  })
  return out
}

/**
 * 文書が変わるたびに：
 * - ID のない文、ID が重複した文（Enter で分けた後ろ側）に新しい ID を振る
 * - リンクの表示（リンク先の本文）を最新にする
 */
function idsAndLabels() {
  return new Plugin({
    key: new PluginKey('idsAndLabels'),
    appendTransaction(trs, _old, state) {
      if (!trs.some((t) => t.docChanged)) return null
      const tr = state.tr
      let changed = false
      const seen = new Set<string>()
      state.doc.descendants((node, pos) => {
        if (node.type.name !== 'listItem') return true
        const id = node.attrs.id as string | null
        if (!id || seen.has(id)) {
          const fresh = newId()
          seen.add(fresh)
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, id: fresh, claimed: false, froms: [] })
          changed = true
        } else seen.add(id)
        return true
      })
      const labels = new Map<string, string>()
      tr.doc.descendants((n) => {
        if (n.type.name === 'listItem' && n.attrs.id) labels.set(n.attrs.id, itemLabel(n))
        return true
      })
      tr.doc.descendants((n, pos) => {
        if (n.type.name === 'leanLink') {
          const l = labels.get(n.attrs.target)
          if (l !== undefined && l !== n.attrs.label) {
            tr.setNodeMarkup(pos, undefined, { ...n.attrs, label: l })
            changed = true
          }
        }
        return true
      })
      return changed ? tr : null
    },
  })
}

/** Lean の結果（エラー）を文に重ねて表示する */
export const statusKey = new PluginKey<Record<string, string>>('status')

export const Status = Extension.create({
  name: 'status',
  addProseMirrorPlugins() {
    return [
      new Plugin<Record<string, string>>({
        key: statusKey,
        state: {
          init: () => ({}),
          apply: (tr, v) => tr.getMeta(statusKey) ?? v,
        },
        props: {
          decorations(state) {
            const errors = statusKey.getState(state) ?? {}
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name === 'listItem' && errors[n.attrs.id]) {
                decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'has-error', title: errors[n.attrs.id] }))
              }
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

type SuggestItem = { id?: string; label: string; create?: string }

/** `[[` で文の候補を出す。候補になければ、その語句だけの文（スタブ）を作ってリンクする */
export const LinkSuggest = Extension.create({
  name: 'linkSuggest',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      Suggestion<SuggestItem>({
        editor,
        pluginKey: new PluginKey('linkSuggest'),
        char: '[[',
        allowSpaces: true,
        startOfLine: false,
        items: ({ query }) => {
          const q = query.toLowerCase()
          const here = currentItem(editor)?.node.attrs.id
          const found: SuggestItem[] = allSentences(editor)
            .filter((s) => s.id !== here && s.label.toLowerCase().includes(q))
            .slice(0, 8)
          if (query.trim()) found.push({ label: `新しい文：${query.trim()}`, create: query.trim() })
          return found
        },
        command: ({ editor, range, props }) => {
          let target = props.id
          let label = props.label
          if (props.create) {
            target = newId()
            label = props.create
          }
          editor.chain().focus().deleteRange(range).insertContent({ type: 'leanLink', attrs: { target, label } }).run()
          if (props.create) {
            const list = editor.state.doc.firstChild!
            editor.commands.insertContentAt(list.nodeSize - 1, {
              type: 'listItem',
              attrs: { id: target },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: props.create }] }],
            })
          }
        },
        render: () => {
          let el: HTMLDivElement | null = null
          let items: SuggestItem[] = []
          let index = 0
          let run: (i: SuggestItem) => void = () => {}
          const draw = () => {
            if (!el) return
            el.innerHTML = ''
            items.forEach((it, i) => {
              const b = document.createElement('div')
              b.className = 'suggest-item' + (i === index ? ' active' : '') + (it.create ? ' create' : '')
              b.textContent = it.label || '（空の文）'
              b.onmousedown = (e) => {
                e.preventDefault()
                run(it)
              }
              el!.appendChild(b)
            })
          }
          const place = (rect: DOMRect | null | undefined) => {
            if (!el || !rect) return
            el.style.left = `${rect.left}px`
            el.style.top = `${rect.bottom + 4}px`
          }
          return {
            onStart: (props) => {
              el = document.createElement('div')
              el.className = 'suggest'
              document.body.appendChild(el)
              items = props.items
              index = 0
              run = props.command
              draw()
              place(props.clientRect?.())
            },
            onUpdate: (props) => {
              items = props.items
              index = Math.min(index, Math.max(items.length - 1, 0))
              run = props.command
              draw()
              place(props.clientRect?.())
            },
            onKeyDown: ({ event }) => {
              if (event.key === 'ArrowDown') index = (index + 1) % Math.max(items.length, 1)
              else if (event.key === 'ArrowUp') index = (index - 1 + items.length) % Math.max(items.length, 1)
              else if (event.key === 'Enter') {
                if (items[index]) run(items[index])
                return true
              } else return false
              draw()
              return true
            },
            onExit: () => {
              el?.remove()
              el = null
            },
          }
        },
      }),
    ]
  },
})

// ---- 文書（Outline）とエディタの内容の相互変換 ----

function inlineFromText(text: string, labelOf: (id: string) => string | undefined): JSONContent[] {
  return parsePieces(text).map((p) =>
    p.kind === 'str'
      ? { type: 'text', text: p.text }
      : { type: 'leanLink', attrs: { target: p.target, alias: p.alias, label: labelOf(p.target) ?? '' } },
  )
}

export function editorContentFromOutline(o: Outline): JSONContent {
  const texts = new Map<string, string>()
  const collect = (s: Sentence) => {
    texts.set(s.id, s.text)
    s.children.forEach(collect)
  }
  o.roots.forEach(collect)
  // ラベルはリンクを1段だけ展開した本文（循環しないように）
  const labelOf = (id: string) => {
    const t = texts.get(id)
    return t === undefined ? undefined : parsePieces(t).map((p) => (p.kind === 'str' ? p.text : p.alias ?? '…')).join('')
  }
  const item = (s: Sentence): JSONContent => ({
    type: 'listItem',
    attrs: { id: s.id, claimed: s.claimed, froms: s.froms },
    content: [
      { type: 'paragraph', content: s.text ? inlineFromText(s.text, labelOf) : [] },
      ...(s.children.length ? [{ type: 'bulletList', content: s.children.map(item) }] : []),
    ],
  })
  const roots = o.roots.length ? o.roots : [{ id: newId(), text: '', claimed: false, froms: [], children: [] }]
  return { type: 'doc', content: [{ type: 'bulletList', content: roots.map(item) }] }
}

function textOfParagraph(p: JSONContent | undefined): string {
  const pieces: Piece[] = (p?.content ?? []).flatMap((c): Piece[] => {
    if (c.type === 'text') return [{ kind: 'str', text: c.text ?? '' }]
    if (c.type === 'leanLink') return [{ kind: 'link', target: c.attrs?.target, alias: c.attrs?.alias ?? null }]
    if (c.type === 'hardBreak') return [{ kind: 'str', text: ' ' }]
    return []
  })
  return piecesToText(pieces)
}

export function outlineFromEditor(json: JSONContent, base: Outline): Outline {
  const item = (li: JSONContent): Sentence => {
    const paras = (li.content ?? []).filter((c) => c.type === 'paragraph')
    const lists = (li.content ?? []).filter((c) => c.type === 'bulletList')
    return {
      id: li.attrs?.id,
      text: paras.map(textOfParagraph).join(' '),
      claimed: !!li.attrs?.claimed,
      froms: li.attrs?.froms ?? [],
      children: lists.flatMap((l) => (l.content ?? []).map(item)),
    }
  }
  const list = json.content?.[0]
  const roots = (list?.content ?? []).filter((li) => li.attrs?.id).map(item)
  return { header: base.header, rawAfter: base.rawAfter, roots }
}
