// 出現（項目）とモデルの対応：カーソルのある出現、モデルからの描き直し、打った本文のモデルへの写し。
// 1つの項目が1つの出現。同じ文は何か所にも出る（展開するのは最初の1か所だけ）。
import type { Editor, JSONContent } from '@tiptap/core'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { isTypical, parsePieces, relationOf, piecesToText, type Outline, type Piece, type Sentence } from '../model.ts'
import type { Occ, Rel } from '../layout.ts'
import { get, update } from '../ops.ts'
import { store, type Hint } from '../store.ts'
import { relOf } from './schema.ts'
import { patchDoc } from './diffDoc.ts'
import { T } from '../i18n/index.ts'

// ---- 出現とモデルの対応 ----

/** カーソルのある出現 */
export interface Current {
  pos: number
  node: PMNode
  key: string
  id: string
  parent: string | null
  rel: Rel
  /** 段落の中のカーソルの位置 */
  offset: number
  /** 同じ箇条書きの中での番号 */
  index: number
}

export function currentOcc(editor: Editor): Current | null {
  const $from = editor.state.selection.$from
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d)
    if (node.type.name === 'listItem') {
      const inPara = $from.parent.type.name === 'paragraph' && $from.depth === d + 1
      return {
        pos: $from.before(d),
        node,
        key: node.attrs.key,
        id: node.attrs.id,
        parent: node.attrs.parent ?? null,
        rel: relOf(node.attrs),
        offset: inPara ? $from.parentOffset : 0,
        index: $from.index(d - 1),
      }
    }
  }
  return null
}

/** 表示の順のすべての出現（項目の位置つき） */
export function rows(doc: PMNode): { pos: number; node: PMNode }[] {
  const out: { pos: number; node: PMNode }[] = []
  doc.descendants((n, pos) => {
    if (n.type.name === 'listItem') out.push({ pos, node: n })
    return true
  })
  return out
}

/** 段落の本文（リンクは `[[ID|表示名]]`） */
export function paragraphText(p: PMNode | null | undefined): string {
  if (!p) return ''
  const pieces: Piece[] = []
  p.forEach((c) => {
    if (c.isText) pieces.push({ kind: 'str', text: c.text ?? '' })
    else if (c.type.name === 'leanLink') pieces.push({ kind: 'link', target: c.attrs.target, alias: c.attrs.alias ?? null })
    else if (c.type.name === 'hardBreak') pieces.push({ kind: 'str', text: ' ' })
  })
  return piecesToText(pieces)
}

/** リンクの表示（リンク先の本文。リンクは1段だけ展開する） */
export function labelOf(o: Outline, id: string): string | undefined {
  const t = get(o, id)?.text
  return t === undefined ? undefined : parsePieces(t).map((p) => (p.kind === 'str' ? p.text : p.alias ?? '…')).join('')
}

export function inlineFromText(o: Outline, text: string): JSONContent[] {
  return parsePieces(text).map((p) =>
    p.kind === 'str'
      ? { type: 'text', text: p.text }
      : { type: 'leanLink', attrs: { target: p.target, alias: p.alias, label: labelOf(o, p.target) ?? '' } },
  )
}

/** 支え（前提・裏付け・証明が使った前提）を持つか（ADR 0036） */
function hasSupport(s: Sentence): boolean {
  return s.froms.some((g) => g.length > 0) || s.items.some((it) => it.kind === '+')
}

/**
 * 畳んだ支えの印（`∵2 +1`。ADR 0035）。使った定義は数を出さず、∵・+ があればそれと一緒に畳み、
 * なければ汎用の印 ▸ だけ（ADR 0106）
 */
export function foldedLabel(f: { premise: number; plus: number; def: number }): string {
  const s = [f.premise ? `∵${f.premise}` : '', f.plus ? `+${f.plus}` : ''].filter(Boolean).join(' ')
  return s || (f.def ? '▸' : '')
}

function occToJSON(o: Outline, occ: Occ): JSONContent {
  const s = get(o, occ.id)!
  const decl = relationOf(o, occ.rel.kind)
  return {
    type: 'listItem',
    attrs: {
      key: occ.key,
      id: occ.id,
      parent: occ.parent,
      rel: occ.rel.kind,
      group: occ.rel.kind === 'premise' ? occ.rel.group : null,
      gstart: !!occ.gstart,
      gend: !!occ.gend,
      gkey: occ.gkey ?? null,
      chain: occ.chain ?? null,
      chainEnd: !!occ.chainEnd,
      stepGkey: occ.stepGkey ?? null,
      collapsed: occ.hasChildren && !occ.expanded,
      opened: !!occ.opened,
      folded: occ.folded ? foldedLabel(occ.folded) : null,
      supportsShown: !!occ.supportsShown,
      userCollapsed: !!occ.userCollapsed,
      foldedChildren: occ.foldedChildren ?? 0,
      canCollapse: !!occ.canCollapse,
      claimed: s.claimed,
      unsupported: s.claimed && !hasSupport(s),
      formal: !!s.formal?.trim(),
      definition: store.definitions.has(s.id),
      typical: isTypical(s),
      url: s.url ?? null,
      // 使った定義の子は灰色の線でまとめ、最初の行の上に「定義」（ADR 0106）
      symbol: occ.rel.kind === 'def' ? T.editor.defMark : (decl?.symbol ?? null),
      relStyle: decl?.style ?? null,
    },
    content: [
      { type: 'paragraph', content: s.text ? inlineFromText(o, s.text) : [] },
      ...(occ.children.length ? [{ type: 'bulletList', content: childrenToJSON(o, occ.children) }] : []),
    ],
  }
}

/** 子の並び */
function childrenToJSON(o: Outline, children: Occ[]): JSONContent[] {
  return children.map((c) => occToJSON(o, c))
}

/** 今のカーソルの場所（描き直した後に戻すため） */
export function hintHere(editor: Editor): Hint | undefined {
  const c = currentOcc(editor)
  return c ? { key: c.key, id: c.id, parent: c.parent, offset: c.offset } : undefined
}

/** hint の場所（文書の中の位置） */
function posOf(doc: PMNode, h: Hint): number | undefined {
  const all = rows(doc)
  const hit =
    all.find((r) => h.key && r.node.attrs.key === h.key) ??
    all.find((r) => r.node.attrs.id === h.id && h.parent !== undefined && r.node.attrs.parent === h.parent) ??
    all.find((r) => r.node.attrs.id === h.id) ??
    // 文がなくなっていれば親の末尾（どこにもなければ ProseMirror が文書の末尾に置くので）
    (h.parent ? all.find((r) => r.node.attrs.id === h.parent) : undefined)
  if (!hit) return undefined
  if (hit.node.attrs.id !== h.id) return hit.pos + 2 + hit.node.firstChild!.content.size
  const para = hit.node.firstChild!
  return hit.pos + 2 + (h.end ? para.content.size : Math.min(h.offset ?? 0, para.content.size))
}

/** モデルから最小差分で描き直し、カーソルを hint の場所に置く（ADR 0126） */
export function render(editor: Editor, hint?: Hint) {
  const o = store.outline
  const h = hint ?? hintHere(editor)
  const roots = store.layout.roots
  const newRoots: JSONContent[] = roots.length
    ? roots.map((r) => occToJSON(o, r))
    : [{ type: 'listItem', attrs: { key: '', id: null }, content: [{ type: 'paragraph' }] }]
  store.rendering = true
  try {
    const tr = editor.state.tr
    patchDoc(tr, editor.schema, newRoots)
    const at = h && posOf(tr.doc, h)
    if (at !== undefined && h) {
      const head = (h.to && posOf(tr.doc, h.to)) ?? at
      const curSel = tr.selection
      if (tr.docChanged || curSel.anchor !== at || curSel.head !== head) {
        tr.setSelection(TextSelection.create(tr.doc, at, head))
        if (hint !== undefined || tr.docChanged) tr.scrollIntoView()
      }
    }
    if (tr.docChanged || tr.selectionSet) {
      editor.view.dispatch(tr.setMeta('leanings', true))
    }
  } finally {
    store.rendering = false
  }
}

/** 変換中に見送った他出現・リンクラベルの同期がまだ残っているか */
let pendingOccSync = false

/**
 * エディタで打った本文をモデルへ写す。同じ文の他の出現と、その文へのリンクの表示も合わせる。
 * 日本語の変換中は他の出現を書き換えない（変換が終わった後の入力で合わせる）。
 * tr が渡された場合は変更範囲と重なる行だけを見て O(変更行数) で済ませる
 */
export function pullTexts(editor: Editor, tr?: Transaction) {
  if (store.rendering) return
  const changed = new Map<string, string>()
  const checkNode = (node: PMNode) => {
    const id = node.attrs.id as string | null
    if (!id || changed.has(id)) return
    const t = paragraphText(node.firstChild)
    const s = get(store.outline, id)
    if (s && s.text !== t) changed.set(id, t)
  }
  const here = currentOcc(editor)
  // カーソルのある出現を優先する（ソートせずに先頭だけ先に見る）
  if (here && here.id) checkNode(here.node)
  if (tr) {
    if (tr.docChanged) {
      const doc = editor.state.doc
      const checkedPos = new Set<number>()
      if (here) checkedPos.add(here.pos)
      const checkAt = (pos: number) => {
        const clamped = Math.max(0, Math.min(pos, doc.content.size))
        const $p = doc.resolve(clamped)
        for (let d = $p.depth; d > 0; d--) {
          const n = $p.node(d)
          if (n.type.name === 'listItem') {
            const p = $p.before(d)
            if (!checkedPos.has(p)) {
              checkedPos.add(p)
              checkNode(n)
            }
            break
          }
        }
      }
      for (let i = 0; i < tr.steps.length; i++) {
        const tail = tr.mapping.slice(i + 1)
        tr.steps[i].getMap().forEach((_oldFrom, _oldTo, newFrom, newTo) => {
          const from = Math.max(0, Math.min(tail.map(newFrom, -1), doc.content.size))
          const to = Math.max(from, Math.min(tail.map(newTo, 1), doc.content.size))
          checkAt(from)
          if (to > from) {
            checkAt(to)
            doc.nodesBetween(from, to, (n, pos) => {
              if (n.type.name === 'listItem' && !checkedPos.has(pos)) {
                checkedPos.add(pos)
                checkNode(n)
              }
              return true
            })
          }
        })
      }
    }
  } else {
    for (const r of rows(editor.state.doc)) checkNode(r.node)
  }
  if (changed.size) {
    let o = store.outline
    for (const [id, t] of changed) o = update(o, id, (s) => void (s.text = t))
    store.commit(o, { typing: true, textOnly: true })
    pendingOccSync = true
  }
  if (!editor.view.composing && pendingOccSync) {
    pendingOccSync = false
    syncOccurrences(editor)
  }
}

/** 同じ文の出現どうしと、リンクの表示を、モデルに合わせる */
function syncOccurrences(editor: Editor) {
  const o = store.outline
  const tr = editor.state.tr
  const here = currentOcc(editor)?.key
  for (const r of rows(editor.state.doc)) {
    const id = r.node.attrs.id as string | null
    if (!id || r.node.attrs.key === here) continue
    const s = get(o, id)
    const para = r.node.firstChild!
    if (s && paragraphText(para) !== s.text) {
      const from = tr.mapping.map(r.pos + 2)
      const to = tr.mapping.map(r.pos + 2 + para.content.size)
      const nodes = inlineFromText(o, s.text).map((j) => editor.schema.nodeFromJSON(j))
      tr.replaceWith(from, to, nodes)
    }
  }
  tr.doc.descendants((n, pos) => {
    if (n.type.name === 'leanLink') {
      const l = labelOf(o, n.attrs.target)
      if (l !== undefined && l !== n.attrs.label) tr.setNodeMarkup(pos, undefined, { ...n.attrs, label: l })
    }
    return true
  })
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('leanings', true))
}

export type Row = { pos: number; node: PMNode }

export const idOf = (r: Row) => r.node.attrs.id as string
export const parentOf = (r: Row) => (r.node.attrs.parent as string | null) ?? null

/** 位置 pos のある行 */
export function rowAt(doc: PMNode, pos: number): Row | null {
  const $p = doc.resolve(pos)
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'listItem') return { pos: $p.before(d), node: $p.node(d) }
  return null
}
