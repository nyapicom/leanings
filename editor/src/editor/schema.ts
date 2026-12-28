// 文書の形（ProseMirror のスキーマ）：箇条書き1つの中に文の出現（項目）が並び、本文にリンクが入る。
import { ListItem } from '@tiptap/extension-list'
import { Node, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { store } from '../store.ts'
import { get } from '../ops.ts'
import { pullTexts } from './view.ts'
import type { Rel } from '../layout.ts'
import { isRelationKind } from '../model.ts'
import { hideUrlPreview } from '../urls.ts'
import { inkOffset } from './marks.ts'

/** 文書の一番上は箇条書き1つだけ */
export const Doc = Node.create({ name: 'doc', topNode: true, content: 'bulletList' })

const dataAttr = (name: string, def: unknown = null) => ({
  default: def,
  parseHTML: (el: HTMLElement) => {
    const v = el.getAttribute(`data-${name}`)
    if (v === null) return def
    if (typeof def === 'boolean') return v === 'true'
    if (name === 'group') return Number(v)
    return v
  },
  renderHTML: (a: Record<string, unknown>) =>
    a[name] === null || a[name] === false || a[name] === undefined ? {} : { [`data-${name}`]: String(a[name]) },
})

/** 文の出現。属性は描き直すたびに配置から決まる（CSS の記号にも使う） */
export const SentenceItem = ListItem.extend({
  addAttributes() {
    return {
      key: dataAttr('key'),
      id: dataAttr('id'),
      parent: dataAttr('parent'),
      /** root・premise・∋・+・-・∖・•・⇔ */
      rel: dataAttr('rel', 'root'),
      group: dataAttr('group'),
      gstart: dataAttr('gstart', false),
      gend: dataAttr('gend', false),
      gkey: dataAttr('gkey'),
      /** 順行展開された論証の鎖の中での役割（ADR 0142） */
      chain: dataAttr('chain'),
      chainEnd: {
        ...dataAttr('chain-end', false),
        renderHTML: (a: Record<string, unknown>) => (a.chainEnd ? { 'data-chain-end': 'true' } : {}),
      },
      stepGkey: {
        ...dataAttr('step-gkey'),
        renderHTML: (a: Record<string, unknown>) => (typeof a.stepGkey === 'string' ? { 'data-step-gkey': a.stepGkey } : {}),
      },
      /** 2回目以降の出現で、子を畳んでいる */
      collapsed: dataAttr('collapsed', false),
      /** 2回目以降の出現を、その場で開いている */
      opened: dataAttr('opened', false),
      /** 畳んだ支えの印（`∵2 +1`。ADR 0035） */
      folded: dataAttr('folded'),
      /** 支えを畳めるのに、出している（ADR 0035） */
      supportsShown: dataAttr('supports-shown', false),
      /** 一般の子（支え以外）を書き手が畳んでいる（ADR 0120） */
      userCollapsed: {
        ...dataAttr('user-collapsed', false),
        renderHTML: (a: Record<string, unknown>) => (a.userCollapsed ? { 'data-user-collapsed': 'true' } : {}),
      },
      /** 書き手が畳んだ一般の子の数 */
      foldedChildren: dataAttr('folded-children', 0),
      /** 一般の子を展開していて、畳める */
      canCollapse: dataAttr('can-collapse', false),
      claimed: dataAttr('claimed', false),
      /** 主張しているのに支え（∵・+）がない（ADR 0036） */
      unsupported: dataAttr('unsupported', false),
      formal: dataAttr('formal', false),
      /** 定義の文（形式化の型が Prop でない。真偽を持たない。ADR 0105） */
      definition: dataAttr('definition', false),
      /** 限定（∖）の子を持つ：例外なくではなく典型的に言える（ADR 0049） */
      typical: dataAttr('typical', false),
      /** 文に結びつけた外部 URL（出典・参考文献など。ADR 0137） */
      url: dataAttr('url'),
      /** 書き手が宣言した関係の子：記号・描き方（tree・order・aside）・列の中の番号（ADR 0077） */
      symbol: {
        ...dataAttr('symbol'),
        // 宣言した記号の縦位置（ADR 0086）。CSS の attr() では記号ごとに測れないので、行に持たせる
        renderHTML: (a: Record<string, unknown>) =>
          typeof a.symbol === 'string' ? { 'data-symbol': a.symbol, style: `--symbol-dy: ${inkOffset(a.symbol)}` } : {},
      },
      // 属性の名前（relStyle）と data- の名前が違うので、renderHTML は自前で（dataAttr は a['rel-style'] を見てしまう）
      relStyle: {
        ...dataAttr('rel-style'),
        renderHTML: (a: Record<string, unknown>) => (typeof a.relStyle === 'string' ? { 'data-rel-style': a.relStyle } : {}),
      },
    }
  },
  // 構造の操作は SentenceKeys が受け持つ
  addKeyboardShortcuts() {
    return {}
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
  // 押すとリンク先の文へ移る（隠れていれば出す。⌃- で戻れる。ADR 0094）。
  // ProseMirror の handleClickOn は atom 選択・ドラッグ判定・微小移動で取りこぼしやすいため mousedown で直接受ける
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        key: new PluginKey('linkJump'),
        props: {
          handleDOMEvents: {
            mousedown(view, event) {
              const e = event as MouseEvent
              if (e.button !== 0 || e.shiftKey || e.altKey) return false
              const el = (e.target as HTMLElement | null)?.closest?.('.lean-link') as HTMLElement | null
              const target = el?.dataset.link
              if (!target || !get(store.outline, target)) return false
              e.preventDefault()
              hideUrlPreview()
              view.dom.focus({ preventScroll: true })
              pullTexts(editor)
              store.jump({ id: target, end: true })
              return true
            },
          },
        },
      }),
    ]
  },
})

export function relOf(attrs: Record<string, unknown>): Rel {
  const r = attrs.rel as string
  if (r === 'premise') return { kind: 'premise', group: Number(attrs.group ?? 0) }
  if (r === '∋' || r === '+' || r === '-' || r === '∖' || r === '•' || r === '⇔' || r === 'def') return { kind: r }
  if (isRelationKind(r)) return { kind: r }
  return { kind: 'root' }
}
