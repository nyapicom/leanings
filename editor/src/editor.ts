// エディタ本体（TipTap / ProseMirror）の拡張。
// 文書は1つの箇条書き。箇条書きの項目が文で、入れ子が文の親子（ノートという単位はない）。
import { Extension, Node, mergeAttributes, type Editor, type JSONContent } from '@tiptap/core'
import { ListItem } from '@tiptap/extension-list'
import { NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import Suggestion from '@tiptap/suggestion'
import { groupOf, groupsAdd, groupsRemove, newId, proofKey, parsePieces, piecesToText, type ArrowJson, type Groups, type Outline, type Piece, type Sentence } from './model'

/** 文書の一番上は箇条書き1つだけ */
export const Doc = Node.create({ name: 'doc', topNode: true, content: 'bulletList' })

/** 文。ID・主張しているか・前提（⇐）を属性に持つ */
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
      // DOM にも書き出す。入力（日本語の変換など）で ProseMirror が DOM を読み直しても消えないように
      froms: {
        default: [],
        // 組は「|」、組の中は空白で区切る
        parseHTML: (el) =>
          (el.getAttribute('data-froms') ?? '')
            .split('|')
            .map((g) => g.split(' ').filter(Boolean))
            .filter((g) => g.length),
        renderHTML: (a) => (a.froms?.length ? { 'data-froms': (a.froms as Groups).map((g) => g.join(' ')).join('|') } : {}),
      },
      supports: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-supports') === 'true',
        renderHTML: (a) => (a.supports ? { 'data-supports': 'true' } : {}),
      },
      exemplifies: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-exemplifies') === 'true',
        renderHTML: (a) => (a.exemplifies ? { 'data-exemplifies': 'true' } : {}),
      },
      // 形式化（ADR 0011）。あれば ✓ を出す（CSS の li[data-formal]）
      formal: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-formal'),
        renderHTML: (a) => (a.formal?.trim() ? { 'data-formal': a.formal } : {}),
      },
      proofs: {
        default: {},
        parseHTML: (el) => {
          try {
            return JSON.parse(el.getAttribute('data-proofs') ?? '{}')
          } catch {
            return {}
          }
        },
        renderHTML: (a) => (a.proofs && Object.keys(a.proofs).length ? { 'data-proofs': JSON.stringify(a.proofs) } : {}),
      },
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

/**
 * 空の文（子なし）で Backspace を押したら、その文を消して前の文の末尾へ移る。
 * 既定（ListKeymap）は空の子を親の階層へ持ち上げるだけで、空行が残る。
 */
export const EmptySentenceBackspace = Extension.create({
  name: 'emptySentenceBackspace',
  priority: 1000, // ListKeymap より先に
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state, view } = this.editor
        const sel = state.selection
        if (!sel.empty) return false
        const $from = sel.$from
        if ($from.parent.type.name !== 'paragraph' || $from.parent.content.size !== 0) return false
        const d = $from.depth - 1
        const item = $from.node(d)
        if (item?.type.name !== 'listItem' || item.childCount !== 1) return false
        const list = $from.node(d - 1)
        if (d - 1 === 1 && list.childCount === 1) return false // 文書に文が1つだけなら残す
        // 兄弟がいなければ、入れ子の箇条書きごと消す
        const [from, to] = list.childCount === 1 ? [$from.before(d - 1), $from.after(d - 1)] : [$from.before(d), $from.after(d)]
        const tr = state.tr.delete(from, to)
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size)), -1))
        view.dispatch(tr.scrollIntoView())
        return true
      },
    }
  },
})

/**
 * Enter で文を分けるときの調整。既定（splitListItem）は子を後ろ半分の新しい文へ渡すので、
 * 子を持つ文の末尾で Enter を押すと、元の文が子（前提）を失い、子が新しい文の下へ移ってしまう。
 * - 子を持つ文で Enter：カーソルより後ろを、最初の子として新しい文にする（子は元の文に残る）
 * - 空でない文の先頭で Enter：前に空の文を足す（ID・主張・前提は元の文に残る）
 */
export const SentenceEnter = Extension.create({
  name: 'sentenceEnter',
  priority: 1000, // ListKeymap・ListItem より先に
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { state, view } = this.editor
        const sel = state.selection
        if (!sel.empty) return false
        const $from = sel.$from
        const para = $from.parent
        if (para.type.name !== 'paragraph') return false
        const d = $from.depth - 1
        const item = $from.node(d)
        if (item?.type.name !== 'listItem' || $from.index(d) !== 0) return false
        const itemPos = $from.before(d)
        const { listItem, paragraph } = state.schema.nodes
        if ($from.parentOffset === 0 && para.content.size > 0) {
          const tr = state.tr.insert(itemPos, listItem.create(null, paragraph.create()))
          view.dispatch(tr.scrollIntoView())
          return true
        }
        let subPos = -1
        item.forEach((c, off) => {
          if (c.type.name === 'bulletList') subPos = itemPos + 1 + off
        })
        if (subPos < 0) return false
        const rest = para.content.cut($from.parentOffset)
        const tr = state.tr.delete($from.pos, $from.end())
        const at = tr.mapping.map(subPos) + 1
        tr.insert(at, listItem.create(null, paragraph.create(null, rest)))
        tr.setSelection(TextSelection.create(tr.doc, at + 2))
        view.dispatch(tr.scrollIntoView())
        return true
      },
    }
  },
})

/**
 * 文ごとのカット・コピー・ペースト（Obsidian の ⌘X に当たる）。
 * - 何も選んでいないときの ⌘X / ⌘C は、カーソルのある文を子ごと切り取る・写す
 *   （子は親との関係（前提・裏付けなど）を持つので、行だけ動かすと関係が崩れる）
 * - 文ごとの内容を ⌘V すると、カーソルのある文が空ならそこに、そうでなければ次（弟）に入れる
 * - 文書にまだある ID（コピーしたもの）には新しい ID を振り、貼った中の前提も付け替える。
 *   切り取った文は ID・関係を保つ（移動になる）
 */
export const SentenceClipboard = Extension.create({
  name: 'sentenceClipboard',
  priority: 1000,
  addKeyboardShortcuts() {
    const whole = (cmd: 'cut' | 'copy') => () => {
      const { state, view } = this.editor
      if (!state.selection.empty) return false
      const item = currentItem(this.editor)
      if (!item) return false
      const before = state.selection
      view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, item.pos)))
      const ok = document.execCommand(cmd) // ProseMirror の cut / copy の処理が今の選択を使う
      if (cmd === 'copy' || !ok) view.dispatch(view.state.tr.setSelection(before.map(view.state.doc, view.state.tr.mapping)))
      return true
    }
    return { 'Mod-x': whole('cut'), 'Mod-c': whole('copy') }
  },
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        key: new PluginKey('sentenceClipboard'),
        props: {
          handlePaste(view, _event, slice) {
            if (!view.state.selection.empty || slice.openStart !== 0 || slice.openEnd !== 0) return false
            const items: PMNode[] = []
            let whole = slice.content.childCount > 0
            slice.content.forEach((n) => {
              if (n.type.name === 'listItem') items.push(n)
              else if (n.type.name === 'bulletList') n.forEach((c) => void items.push(c))
              else whole = false
            })
            if (!whole) return false
            const cur = currentItem(editor)
            if (!cur) return false
            const replace = cur.node.childCount === 1 && cur.node.firstChild!.content.size === 0
            // 文書にある ID（貼る先の空の文を除く）
            const used = new Set<string>()
            view.state.doc.descendants((n, pos) => {
              if (n.type.name === 'listItem' && !(replace && pos === cur.pos)) used.add(n.attrs.id)
              return true
            })
            const rename = new Map<string, string>()
            const collect = (n: PMNode) => {
              if (n.type.name === 'listItem' && (!n.attrs.id || used.has(n.attrs.id))) rename.set(n.attrs.id, newId())
              n.forEach(collect)
            }
            items.forEach(collect)
            const rebuild = (n: PMNode): PMNode => {
              if (n.isText || n.isLeaf) return n
              const kids: PMNode[] = []
              n.forEach((c) => void kids.push(rebuild(c)))
              const attrs =
                n.type.name === 'listItem'
                  ? {
                      ...n.attrs,
                      id: rename.get(n.attrs.id) ?? n.attrs.id,
                      froms: ((n.attrs.froms ?? []) as Groups).map((g) => g.map((f) => rename.get(f) ?? f)),
                      proofs: Object.fromEntries(
                        Object.entries((n.attrs.proofs ?? {}) as Record<string, string>).map(([k, v]) => [
                          k.split(' ').map((f) => rename.get(f) ?? f).join(' '),
                          v,
                        ]),
                      ),
                    }
                  : n.attrs
              return n.type.create(attrs, Fragment.from(kids), n.marks)
            }
            const nodes = items.map(rebuild)
            const at = replace ? cur.pos : cur.pos + cur.node.nodeSize
            const tr = view.state.tr
            if (replace) tr.replaceWith(cur.pos, cur.pos + cur.node.nodeSize, nodes)
            else tr.insert(at, nodes)
            tr.setSelection(TextSelection.create(tr.doc, at + 2 + nodes[0].firstChild!.content.size))
            view.dispatch(tr.scrollIntoView())
            return true
          },
        },
      }),
    ]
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

/** すべての文（ID・表示用の本文・形式化されているか） */
export function allSentences(editor: Editor): { id: string; label: string; formal: boolean }[] {
  const out: { id: string; label: string; formal: boolean }[] = []
  editor.state.doc.descendants((n) => {
    if (n.type.name === 'listItem' && n.attrs.id) out.push({ id: n.attrs.id, label: itemLabel(n), formal: !!n.attrs.formal?.trim() })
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
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, id: fresh, claimed: false, froms: [], supports: false, exemplifies: false, formal: null, proofs: {} })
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

/**
 * 文の左の記号で、親や兄弟との関係を示す（矢印の代わり）。
 * - ∵：親の前提（親の ⇐ にこの文がある）。前提の組（ADR 0009）は括弧でくくり、組の最初の文にだけ ∵ を出す
 * - ∴：子以外の文から導かれる（親からの当てはめ、前に置いた前提などから）
 * - +：親を裏付ける（帰納・類推。導かない）
 * - ∋：親の例示（子は親（概念）を満たす。ADR 0008）
 * - 記号なし：その他（補足・説明など）
 * 前提は文の ⇐（属性 froms）と、Lean に直接書いた定理（proof の矢印）から取る。
 */
/** Lean の結果：直接書いた定理の矢印（proof）と、証明済みの前提の組（`<ID>|<proofKey>`） */
export type RelationsState = { proofs: ArrowJson[]; done: string[] }
export const relationsKey = new PluginKey<RelationsState>('relations')

export const Relations = Extension.create({
  name: 'relations',
  addProseMirrorPlugins() {
    return [
      new Plugin<RelationsState>({
        key: relationsKey,
        state: {
          init: () => ({ proofs: [], done: [] }),
          apply: (tr, v) => tr.getMeta(relationsKey) ?? v,
        },
        props: {
          decorations(state) {
            const { proofs, done } = relationsKey.getState(state) ?? { proofs: [], done: [] }
            const doneSet = new Set(done)
            const follows = (n: PMNode) => new Set<string>(((n.attrs.froms ?? []) as Groups).flat())
            const proved = (n: PMNode) => new Set(proofs.filter((a) => a.dst === n.attrs.id).map((a) => a.src))
            const decos: Decoration[] = []
            const walk = (list: PMNode, listPos: number, parent: PMNode | null) => {
              const groups: Groups = parent?.attrs.froms ?? []
              const gs: number[] = []
              list.forEach((c) => void gs.push(groupOf(groups, c.attrs.id)))
              list.forEach((item, offset, index) => {
                const pos = listPos + 1 + offset
                const id = item.attrs.id
                const children = new Set<string>()
                item.forEach((c) => {
                  if (c.type.name === 'bulletList') c.forEach((g) => void children.add(g.attrs.id))
                })
                let cls: string | null = null
                const g = gs[index]
                if (parent && g >= 0) {
                  cls = 'rel-because'
                  if (gs[index - 1] !== g) cls += ' g-start'
                  if (gs[index + 1] !== g) cls += ' g-end'
                  if (doneSet.has(`${parent.attrs.id}|${proofKey(groups[g])}`)) cls += ' via-proof'
                }
                else if (parent && proved(parent).has(id)) cls = 'rel-because via-proof g-start g-end'
                else if (parent && item.attrs.supports) cls = 'rel-supports'
                else if (parent && item.attrs.exemplifies) cls = 'rel-example'
                else if ([...follows(item)].some((f) => !children.has(f))) cls = 'rel-therefore'
                else if ([...proved(item)].some((f) => !children.has(f))) cls = 'rel-therefore via-proof'
                if (cls) decos.push(Decoration.node(pos, pos + item.nodeSize, { class: cls }))
                item.forEach((c, off) => {
                  if (c.type.name === 'bulletList') walk(c, pos + 1 + off, item)
                })
              })
            }
            const top = state.doc.firstChild
            if (top) walk(top, 0, null)
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

/**
 * 子を並べ直す：前提（組の順。同じ組は続けて）→ 裏付け → その他（当てはめ・例示などは元の順のまま）。
 * 親を支える子（∵ +）が先、親から出る子（∴ ∋）が後になる。カーソルは同じ文の同じ位置に保つ
 */
export function arrangeChildren(tr: Transaction, parentPos: number): void {
  const parent = tr.doc.nodeAt(parentPos)
  if (!parent) return
  let listPos = -1
  parent.forEach((c, off) => {
    if (c.type.name === 'bulletList') listPos = parentPos + 1 + off
  })
  if (listPos < 0) return
  const list = tr.doc.nodeAt(listPos)!
  const groups: Groups = parent.attrs.froms ?? []
  const key = (c: PMNode) => {
    const g = groupOf(groups, c.attrs.id)
    return g >= 0 ? g : c.attrs.supports ? groups.length : groups.length + 1
  }
  const kids: PMNode[] = []
  list.forEach((c) => void kids.push(c))
  const sorted = kids.map((c, i) => ({ c, i })).sort((a, b) => key(a.c) - key(b.c) || a.i - b.i).map((x) => x.c)
  if (sorted.every((c, i) => c === kids[i])) return
  // カーソルのある子と、その中での位置を覚えておく
  const head = tr.selection.head
  let keep: { id: string; off: number } | null = null
  list.forEach((c, off) => {
    const start = listPos + 1 + off
    if (start < head && head < start + c.nodeSize) keep = { id: c.attrs.id, off: head - start }
  })
  tr.replaceWith(listPos + 1, listPos + list.nodeSize - 1, sorted)
  if (keep) {
    const { id, off } = keep as { id: string; off: number }
    let at = listPos + 1
    for (const c of sorted) {
      if (c.attrs.id === id) break
      at += c.nodeSize
    }
    tr.setSelection(TextSelection.near(tr.doc.resolve(at + off)))
  }
}

/**
 * 前提を足したら、その文（と子孫）を結論の子へ移し、子を並べ直す（arrangeChildren）。
 * 前の親への裏付け・例示の印は外す。結論の祖先は動かさない。動かしたら true
 */
export function movePremiseUnder(editor: Editor, conclusionPos: number, premiseId: string): boolean {
  const { state } = editor
  const conclusion = state.doc.nodeAt(conclusionPos)
  if (!conclusion) return false
  let premPos = -1
  state.doc.descendants((n, pos) => {
    if (premPos < 0 && n.type.name === 'listItem' && n.attrs.id === premiseId) premPos = pos
    return premPos < 0
  })
  if (premPos < 0) return false
  const found = state.doc.nodeAt(premPos)!
  if (premPos <= conclusionPos && conclusionPos < premPos + found.nodeSize) return false // 祖先
  const prem = found.type.create({ ...found.attrs, supports: false, exemplifies: false }, found.content, found.marks)
  const tr = state.tr
  const $p = state.doc.resolve(premPos)
  if ($p.depth >= 2 && $p.before($p.depth - 1) === conclusionPos) {
    tr.setNodeMarkup(premPos, undefined, prem.attrs) // すでに子：動かさず、印だけ外す
  } else {
    // 消す範囲（兄弟がいなければ入れ子の箇条書きごと）
    const list = $p.parent
    const [from, to] =
      list.childCount === 1 && $p.depth > 1 ? [$p.before($p.depth), $p.after($p.depth)] : [premPos, premPos + found.nodeSize]
    let sub = -1
    conclusion.forEach((c, off) => {
      if (c.type.name === 'bulletList') sub = conclusionPos + 1 + off
    })
    if (sub >= 0) tr.insert(sub + state.doc.nodeAt(sub)!.nodeSize - 1, prem)
    else tr.insert(conclusionPos + conclusion.nodeSize - 1, state.schema.nodes.bulletList.create(null, prem))
    tr.delete(tr.mapping.map(from), tr.mapping.map(to))
  }
  arrangeChildren(tr, tr.mapping.map(conclusionPos))
  editor.view.dispatch(tr)
  return true
}

/** 親との関係（ADR 0006）。当てはめは子の ⇐ に親があること */
export type ParentRelation = 'premise' | 'applies' | 'supports' | 'example' | 'none'

export const parentRelationLabels: Record<ParentRelation, string> = {
  premise: '∵ 前提（親を導く）',
  applies: '∴ 当てはめ・帰結（親から導かれる）',
  supports: '+ 裏付け（親を支えるが導かない）',
  example: '∋ 例示（子は親（概念）の一例）',
  none: 'その他（補足・説明など）',
}

/** 文の親と、親との関係。根の文なら null */
export function parentRelation(doc: PMNode, pos: number): { pos: number; id: string; kind: ParentRelation } | null {
  const $p = doc.resolve(pos)
  if ($p.depth < 2) return null
  const parentPos = $p.before($p.depth - 1)
  const parent = doc.nodeAt(parentPos)!
  const item = doc.nodeAt(pos)!
  const pid: string = parent.attrs.id
  const kind: ParentRelation = groupOf(parent.attrs.froms ?? [], item.attrs.id) >= 0
    ? 'premise'
    : groupOf(item.attrs.froms ?? [], pid) >= 0
      ? 'applies'
      : item.attrs.supports
        ? 'supports'
        : item.attrs.exemplifies
          ? 'example'
          : 'none'
  return { pos: parentPos, id: pid, kind }
}

/**
 * 親との関係を変える。他の種類の印（親の ⇐・子の ⇐ 親・裏付け・例示）は外し、子を並べ直す。
 * 前提にするときは親の最後の組に足す。当てはめは子の ⇐ に親だけの組を足す
 */
export function setParentRelation(editor: Editor, pos: number, kind: ParentRelation): void {
  const doc = editor.state.doc
  const rel = parentRelation(doc, pos)
  const item = doc.nodeAt(pos)
  if (!rel || !item) return
  const parent = doc.nodeAt(rel.pos)!
  const id: string = item.attrs.id
  const pFroms = groupsRemove(parent.attrs.froms ?? [], id)
  const iFroms = groupsRemove(item.attrs.froms ?? [], rel.id)
  const tr = editor.state.tr
  tr.setNodeMarkup(rel.pos, undefined, { ...parent.attrs, froms: kind === 'premise' ? groupsAdd(pFroms, id) : pFroms })
  tr.setNodeMarkup(pos, undefined, {
    ...item.attrs,
    froms: kind === 'applies' ? [...iFroms, [rel.id]] : iFroms,
    supports: kind === 'supports',
    exemplifies: kind === 'example',
  })
  arrangeChildren(tr, rel.pos)
  editor.view.dispatch(tr)
}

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
    attrs: {
      id: s.id,
      claimed: s.claimed,
      froms: s.froms,
      supports: s.supports,
      exemplifies: s.exemplifies,
      formal: s.formal,
      proofs: s.proofs,
    },
    content: [
      { type: 'paragraph', content: s.text ? inlineFromText(s.text, labelOf) : [] },
      ...(s.children.length ? [{ type: 'bulletList', content: s.children.map(item) }] : []),
    ],
  })
  const roots = o.roots.length ? o.roots : [{ id: newId(), text: '', claimed: false, froms: [], supports: false, exemplifies: false, formal: null, proofs: {}, children: [] }]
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
      supports: !!li.attrs?.supports,
      exemplifies: !!li.attrs?.exemplifies,
      formal: li.attrs?.formal?.trim() ? li.attrs.formal : null,
      proofs: li.attrs?.proofs ?? {},
      children: lists.flatMap((l) => (l.content ?? []).map(item)),
    }
  }
  const list = json.content?.[0]
  const roots = (list?.content ?? []).filter((li) => li.attrs?.id).map(item)
  // 消した文を前提から外す（エディタの属性には残すので、元に戻せば復活する）
  const ids = new Set<string>()
  const collect = (s: Sentence): void => {
    ids.add(s.id)
    s.children.forEach(collect)
  }
  roots.forEach(collect)
  // 根の文には裏付け・例示の相手（親）がない
  const prune = (s: Sentence, root: boolean): Sentence => ({
    ...s,
    froms: s.froms.map((g) => g.filter((f) => ids.has(f))).filter((g) => g.length),
    supports: s.supports && !root,
    exemplifies: s.exemplifies && !root,
    children: s.children.map((c) => prune(c, false)),
  })
  return { header: base.header, rawAfter: base.rawAfter, roots: roots.map((r) => prune(r, true)) }
}
