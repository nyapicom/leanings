// エディタ本体（TipTap / ProseMirror）の拡張。
// 文書のモデルは store.ts が持ち、ここではモデルから作った配置（layout.ts）を箇条書きとして描く。
// 1つの項目が1つの出現。同じ文は何か所にも出る（展開するのは最初の1か所だけ）。
// 本文の入力はモデルへ写し、構造の操作（Enter・Tab・Backspace・切り取りなど）は関係の変更にする（ADR 0010）。
import { Extension, Node, mergeAttributes, type Editor, type JSONContent } from '@tiptap/core'
import { ListItem } from '@tiptap/extension-list'
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import Suggestion from '@tiptap/suggestion'
import { emptySentence, newId, parsePieces, piecesToText, type Outline, type Piece } from './model.ts'
import type { Occ, Rel } from './layout.ts'
import { addRel, addSentence, deleteSentence, get, isReferenced, moveAfter, removeRel, update } from './ops.ts'
import { store, type Clip, type Hint } from './store.ts'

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
      /** root・premise・∋・+・• */
      rel: dataAttr('rel', 'root'),
      group: dataAttr('group'),
      gstart: dataAttr('gstart', false),
      gend: dataAttr('gend', false),
      gkey: dataAttr('gkey'),
      /** 2回目以降の出現で、子を畳んでいる */
      collapsed: dataAttr('collapsed', false),
      claimed: dataAttr('claimed', false),
      formal: dataAttr('formal', false),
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
})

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

export function relOf(attrs: Record<string, unknown>): Rel {
  const r = attrs.rel as string
  if (r === 'premise') return { kind: 'premise', group: Number(attrs.group ?? 0) }
  if (r === '∋' || r === '+' || r === '•') return { kind: r }
  return { kind: 'root' }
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
function rows(doc: PMNode): { pos: number; node: PMNode }[] {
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

function inlineFromText(o: Outline, text: string): JSONContent[] {
  return parsePieces(text).map((p) =>
    p.kind === 'str'
      ? { type: 'text', text: p.text }
      : { type: 'leanLink', attrs: { target: p.target, alias: p.alias, label: labelOf(o, p.target) ?? '' } },
  )
}

function occToJSON(o: Outline, occ: Occ): JSONContent {
  const s = get(o, occ.id)!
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
      collapsed: occ.hasChildren && !occ.expanded,
      claimed: s.claimed,
      formal: !!s.formal?.trim(),
    },
    content: [
      { type: 'paragraph', content: s.text ? inlineFromText(o, s.text) : [] },
      ...(occ.children.length ? [{ type: 'bulletList', content: occ.children.map((c) => occToJSON(o, c)) }] : []),
    ],
  }
}

/** 今のカーソルの場所（描き直した後に戻すため） */
export function hintHere(editor: Editor): Hint | undefined {
  const c = currentOcc(editor)
  return c ? { key: c.key, id: c.id, parent: c.parent, offset: c.offset } : undefined
}

/** モデルから描き直し、カーソルを hint の場所に置く */
export function render(editor: Editor, hint?: Hint) {
  const o = store.outline
  const h = hint ?? hintHere(editor)
  const roots = store.layout.roots
  const content: JSONContent = {
    type: 'doc',
    content: [
      {
        type: 'bulletList',
        content: roots.length
          ? roots.map((r) => occToJSON(o, r))
          : [{ type: 'listItem', attrs: { key: '', id: null }, content: [{ type: 'paragraph' }] }],
      },
    ],
  }
  store.rendering = true
  try {
    editor.commands.setContent(content, { emitUpdate: false })
    if (h) {
      const all = rows(editor.state.doc)
      const hit =
        all.find((r) => h.key && r.node.attrs.key === h.key) ??
        all.find((r) => r.node.attrs.id === h.id && h.parent !== undefined && r.node.attrs.parent === h.parent) ??
        all.find((r) => r.node.attrs.id === h.id)
      if (hit) {
        const para = hit.node.firstChild!
        const off = h.end ? para.content.size : Math.min(h.offset ?? 0, para.content.size)
        const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, hit.pos + 2 + off))
        editor.view.dispatch(tr.setMeta('leanings', true).scrollIntoView())
      }
    }
  } finally {
    store.rendering = false
  }
}

/**
 * エディタで打った本文をモデルへ写す。同じ文の他の出現と、その文へのリンクの表示も合わせる。
 * 日本語の変換中は他の出現を書き換えない（変換が終わった後の入力で合わせる）
 */
export function pullTexts(editor: Editor) {
  if (store.rendering) return
  const changed = new Map<string, string>()
  const here = currentOcc(editor)
  // カーソルのある出現を優先する（同じ文のほかの出現は古いままのことがある）
  const all = rows(editor.state.doc).sort((a, b) => (a.node.attrs.key === here?.key ? -1 : b.node.attrs.key === here?.key ? 1 : 0))
  for (const r of all) {
    const id = r.node.attrs.id as string | null
    if (!id || changed.has(id)) continue
    const t = paragraphText(r.node.firstChild)
    const s = get(store.outline, id)
    if (s && s.text !== t) changed.set(id, t)
  }
  if (changed.size) {
    let o = store.outline
    for (const [id, t] of changed) o = update(o, id, (s) => void (s.text = t))
    store.commit(o, { typing: true })
  }
  if (!editor.view.composing) syncOccurrences(editor)
}

/** 変換を始めたときの、段落の中の変換する範囲（前後に残る長さで持つ） */
type ComposeStart = { key: string; before: number; after: number }
let composeStart: ComposeStart | null = null
/** 最後に届いた変換中の文字（compositionupdate の data） */
let lastComposed = ''

function composeRange(state: EditorState): ComposeStart | null {
  const { $from, $to } = state.selection
  if (!$from.sameParent($to) || $from.parent.type.name !== 'paragraph') return null
  const item = $from.node($from.depth - 1)
  if (item?.type.name !== 'listItem') return null
  return { key: item.attrs.key, before: $from.parentOffset, after: $from.parent.content.size - $to.parentOffset }
}

/**
 * 確定した文字が、変換を始めた場所にそのまま入っているかを確かめ、違えば直す。
 * WKWebView は文節に分けて変換した後の確定で、変換中の範囲を最初の文節だけと取り違え、
 * 残りの文節を二重に入れることがある（「日本語入力を」→「日本語入力を入力を」）
 */
function fixComposed(editor: Editor, start: ComposeStart, data: string) {
  const row = rows(editor.state.doc).find((r) => r.node.attrs.key === start.key)
  if (!row) return
  const para = row.node.firstChild!
  const from = row.pos + 2 + start.before
  const to = row.pos + 2 + para.content.size - start.after
  if (to < from) return
  const actual = editor.state.doc.textBetween(from, to, '', '￼')
  if (actual === data || actual.includes('￼')) return
  // 直すのは「確定した文字＋その後ろの部分の繰り返し」の形だけ。音声入力などでは compositionend の data が
  // 空や途中のことがあり、それに合わせると入れた文字が消える
  const tail = actual.slice(data.length)
  if (!data || !actual.startsWith(data) || !tail || !data.endsWith(tail)) return
  const tr = editor.state.tr.insertText(data, from, to)
  tr.setSelection(TextSelection.create(tr.doc, from + data.length))
  editor.view.dispatch(tr)
}

/** 変換が終わったら実行する処理（変換中に文書を書き換えると WKWebView で文字が二重に入る） */
const afterCompose: (() => void)[] = []

/** 日本語の変換中でなければすぐに、変換中なら変換が終わってから f を実行する */
export function whenNotComposing(editor: Editor, f: () => void) {
  if (editor.view.composing) afterCompose.push(f)
  else f()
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

// ---- 構造の操作 ----

/** 文書に文がなければ、最初の文を作る */
function ensureFirst(editor: Editor): boolean {
  if (store.outline.sentences.length) return false
  const s = emptySentence(newId(), paragraphText(editor.state.doc.firstChild?.firstChild?.firstChild))
  store.commit(addSentence(store.outline, s), { hint: { id: s.id, end: true } })
  return true
}

/** 子を展開している出現の、最初の子の項目 */
function firstChildRow(node: PMNode): PMNode | null {
  let first: PMNode | null = null
  node.forEach((n) => {
    if (!first && n.type.name === 'bulletList') first = n.firstChild
  })
  return first
}

/** 表示の上で1つ前・後の項目 */
function neighbor(editor: Editor, c: Current, dir: -1 | 1): PMNode | null {
  const all = rows(editor.state.doc)
  const i = all.findIndex((r) => r.pos === c.pos)
  return all[i + dir]?.node ?? null
}

function enter(editor: Editor): boolean {
  if (!editor.state.selection.empty) return true
  pullTexts(editor)
  if (ensureFirst(editor)) return true
  const c = currentOcc(editor)
  if (!c) return false
  const para = c.node.firstChild!
  let o = store.outline
  const s = emptySentence(newId())
  if (c.offset === 0 && para.content.size > 0) {
    // 先頭で Enter：前に空の文を足す
    o = addSentence(o, s, c.id, true)
    o = addRel(o, c.parent, c.rel, s.id, { id: c.id, after: false })
    store.commit(o, { hint: { key: c.key, id: c.id, offset: 0 } })
    return true
  }
  const before = paragraphText(para.cut(0, c.offset))
  s.text = paragraphText(para.cut(c.offset))
  o = update(o, c.id, (x) => void (x.text = before))
  o = addSentence(o, s, c.id)
  const first = !c.node.attrs.collapsed ? firstChildRow(c.node) : null
  if (first) {
    // 子を展開している文：最初の子として（最初の子と同じ関係で）
    o = addRel(o, c.id, relOf(first.attrs), s.id, { id: first.attrs.id, after: false })
    store.commit(o, { hint: { id: s.id, parent: c.id, offset: 0 } })
  } else {
    o = addRel(o, c.parent, c.rel, s.id, { id: c.id, after: true })
    store.commit(o, { hint: { id: s.id, parent: c.parent, offset: 0 } })
  }
  return true
}

/**
 * 項目の中に2つ目の段落があれば、そこで文を分ける。音声入力の途中で return を押すと、キーとしては届かず
 * WebKit が段落を直接足すので、項目の中に段落が2つできる（行頭の点のない行になる）
 */
function splitStray(editor: Editor): boolean {
  if (editor.view.composing || store.rendering) return false
  for (const r of rows(editor.state.doc)) {
    const extra: { pos: number; node: PMNode }[] = []
    r.node.forEach((n, off, i) => {
      if (i > 0 && n.type.name === 'paragraph') extra.push({ pos: r.pos + 1 + off, node: n })
    })
    if (!extra.length) continue
    // 足された段落の本文を最初の段落の後ろへつなげ、つなぎ目で Enter する
    const para = r.node.firstChild!
    const join = r.pos + 2 + para.content.size
    const tr = editor.state.tr
    for (const e of [...extra].reverse()) tr.delete(e.pos, e.pos + e.node.nodeSize)
    const tail = extra.flatMap((e) => (e.node.content.size ? [e.node.content] : []))
    for (const c of [...tail].reverse()) tr.insert(join, c)
    tr.setSelection(TextSelection.create(tr.doc, join))
    editor.view.dispatch(tr.setMeta('leanings', true))
    pullTexts(editor)
    enter(editor)
    return true
  }
  return false
}

/** 変換が終わってから fn を実行する（ProseMirror の composing は compositionend より遅れて下りる） */
function afterComposing(editor: Editor, fn: () => void, tries = 20) {
  if (!editor.view.composing) fn()
  else if (tries > 0) setTimeout(() => afterComposing(editor, fn, tries - 1), 50)
}

function backspace(editor: Editor): boolean {
  const sel = editor.state.selection
  const c = currentOcc(editor)
  if (!c) return false
  if (!sel.empty) return !sel.$from.sameParent(sel.$to) // 項目をまたぐ選択は消さない
  if (c.offset > 0) return false
  pullTexts(editor)
  const s = get(store.outline, c.id)
  if (!s) return true
  const prev = neighbor(editor, c, -1)
  const next = neighbor(editor, c, 1)
  const occs = store.layout.occurrences.get(c.id)?.length ?? 0
  let o = removeRel(store.outline, c.parent, c.rel, c.id)
  const leaf = !s.froms.length && !s.items.length
  if (s.text === '') {
    if (!prev && !next) return true // 最後の1文は残す
    // 空の文：この出現（関係）を消す。どこからも参照されず子もなければ、文ごと消す
    if (leaf && !isReferenced(o, c.id) && occs <= 1) o = deleteSentence(o, c.id)
    else if (c.rel.kind === 'root') return true
    const to = prev ?? next!
    store.commit(o, { hint: { key: to.attrs.key, id: to.attrs.id, end: !!prev } })
    return true
  }
  // 本文のある文の先頭：前の行の文へつなげる（この文がほかに使われていないときだけ）
  if (!prev || !leaf || isReferenced(o, c.id) || occs > 1) return true
  const pid = prev.attrs.id as string
  const pt = get(o, pid)?.text ?? ''
  o = update(o, pid, (x) => void (x.text = pt + s.text))
  o = deleteSentence(o, c.id)
  store.commit(o, { hint: { key: prev.attrs.key, id: pid, offset: prev.firstChild!.content.size } })
  return true
}

function indent(editor: Editor): boolean {
  pullTexts(editor)
  const c = currentOcc(editor)
  if (!c || c.index === 0) return true
  const $p = editor.state.doc.resolve(c.pos)
  const prev = $p.parent.child(c.index - 1)
  let o = removeRel(store.outline, c.parent, c.rel, c.id)
  o = addRel(o, prev.attrs.id, { kind: '•' }, c.id)
  store.commit(o, { hint: { id: c.id, parent: prev.attrs.id, offset: c.offset } })
  return true
}

function outdent(editor: Editor): boolean {
  pullTexts(editor)
  const c = currentOcc(editor)
  if (!c || !c.parent) return true
  const $p = editor.state.doc.resolve(c.pos)
  const parentRow = $p.node($p.depth - 1) // 親の項目
  const grand = (parentRow.attrs.parent as string | null) ?? null
  let o = removeRel(store.outline, c.parent, c.rel, c.id)
  if (grand) o = addRel(o, grand, { kind: '•' }, c.id, { id: parentRow.attrs.id, after: true })
  else o = moveAfter(o, c.id, parentRow.attrs.id)
  store.commit(o, { hint: { id: c.id, parent: grand, offset: c.offset } })
  return true
}

/** 文の本文をクリップボードへ（WKWebView でも動くよう execCommand を使う） */
function copyText(editor: Editor, text: string) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  try {
    document.execCommand('copy')
  } finally {
    ta.remove()
    editor.view.focus()
  }
}

/**
 * ⌘X（移す）・⌘C（参照を足す）：何も選んでいないとき、カーソルのある文を覚える。
 * ⌘X はその場所から文を外す（⌘V で置くまで、ほかで使われていなければ画面から消える）。
 * 置かずにもう一度 ⌘X すると、前に外した文は消える（⌘X を続けて行の削除に使える）
 */
function clip(editor: Editor, mode: 'move' | 'ref'): boolean {
  if (!editor.state.selection.empty) return false
  pullTexts(editor)
  const c = currentOcc(editor)
  if (!c || !c.id) return false
  const text = get(store.outline, c.id)?.text ?? ''
  const at = editor.state.selection.from
  copyText(editor, text)
  const cl: Clip = { id: c.id, mode, from: { parent: c.parent, rel: c.rel }, text }
  if (mode === 'ref') {
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)).setMeta('leanings', true))
    store.setClip(cl)
    return true
  }
  // カーソルを移す先：この文の子孫より後の行（同じ桁）。なければ前の行の末尾（ほかのエディタと同じ）
  const all = rows(editor.state.doc)
  const i = all.findIndex((r) => r.pos === c.pos)
  const next = all.find((r) => r.pos >= c.pos + c.node.nodeSize)
  const to = next ?? all[i - 1]
  if (!to) return true // 最後の1文は切り取らない
  let o = store.outline
  // 前に切り取ったまま置いていない文は消す（画面に出ていない文。その子孫でほかに出ないものも）。⌘Z で戻る
  if (store.clip?.mode === 'move') {
    const shown = new Set<string>()
    const walk = (x: Occ) => (shown.add(x.id), x.children.forEach(walk))
    store.layout.roots.forEach(walk)
    for (const s of o.sentences) if (!shown.has(s.id)) o = deleteSentence(o, s.id)
  }
  o = removeRel(o, c.parent, c.rel, c.id)
  store.commit(o, { clip: cl, hint: { key: to.node.attrs.key, id: to.node.attrs.id, ...(next ? { offset: c.offset } : { end: true }) } })
  return true
}

/** 覚えた文を、カーソルのある文の次（空の文ならその場所）に、同じ関係で置く */
function pasteClip(editor: Editor): boolean {
  const cl = store.clip
  pullTexts(editor)
  const c = currentOcc(editor)
  if (!cl || !c || !c.id || cl.id === c.id) return true
  let o = store.outline
  if (!get(o, cl.id)) return true
  const s = get(o, c.id)!
  const replace =
    s.text === '' && !s.froms.length && !s.items.length && (store.layout.occurrences.get(c.id)?.length ?? 0) <= 1
  o = addRel(o, c.parent, c.rel, cl.id, { id: c.id, after: true })
  if (!c.parent) o = moveAfter(o, cl.id, c.id)
  if (replace) o = deleteSentence(removeRel(o, c.parent, c.rel, c.id), c.id)
  store.commit(o, { hint: { id: cl.id, parent: c.parent, end: true }, ...(cl.mode === 'move' ? { clip: null } : {}) })
  return true
}

export const SentenceKeys = Extension.create({
  name: 'sentenceKeys',
  priority: 1000, // ListKeymap・ListItem より先に
  addKeyboardShortcuts() {
    const ed = () => this.editor
    return {
      Enter: () => enter(ed()),
      Backspace: () => backspace(ed()),
      // 項目をまたいでつなげない
      Delete: () => {
        const sel = ed().state.selection
        if (!sel.empty) return !sel.$from.sameParent(sel.$to)
        const c = currentOcc(ed())
        return !!c && c.offset === c.node.firstChild!.content.size
      },
      Tab: () => indent(ed()),
      'Shift-Tab': () => outdent(ed()),
      'Mod-x': () => clip(ed(), 'move'),
      'Mod-c': () => clip(ed(), 'ref'),
      // ⌘Enter で「主張」を切り替える
      'Mod-Enter': () => {
        pullTexts(ed())
        const c = currentOcc(ed())
        if (!c) return false
        store.commit(update(store.outline, c.id, (s) => void (s.claimed = !s.claimed)), { hint: hintHere(ed()) })
        return true
      },
      'Mod-z': () => {
        pullTexts(ed())
        store.undo(hintHere(ed()))
        return true
      },
      'Shift-Mod-z': () => {
        store.redo(hintHere(ed()))
        return true
      },
      'Mod-y': () => {
        store.redo(hintHere(ed()))
        return true
      },
    }
  },
  addProseMirrorPlugins() {
    const editor = this.editor
    const keysOf = (doc: PMNode) => rows(doc).map((r) => r.node.attrs.key).join('\n')
    return [
      new Plugin({
        key: new PluginKey('sentenceGuard'),
        // 止められずに段落が足されたときは、ここで文を分ける
        view: () => ({
          update: (view) => {
            let stray = false
            view.state.doc.descendants((n) => {
              if (n.type.name === 'listItem' && n.childCount > 1 && n.child(1).type.name === 'paragraph') stray = true
              return !stray
            })
            if (stray) setTimeout(() => afterComposing(editor, () => splitStray(editor)), 0)
          },
        }),
        // 描き直し以外で、項目の並び（構造）を変える変更は受け付けない
        filterTransaction: (tr) => {
          if (!tr.docChanged || store.rendering || tr.getMeta('leanings')) return true
          return keysOf(tr.before) === keysOf(tr.doc)
        },
        props: {
          handlePaste: (view, event) => {
            const text = event.clipboardData?.getData('text/plain') ?? ''
            if (store.clip && view.state.selection.empty && text === store.clip.text) return pasteClip(editor)
            if (text.includes('\n')) {
              view.dispatch(view.state.tr.insertText(text.replace(/\s*\n\s*/g, ' ')))
              return true
            }
            return false
          },
          handleDrop: () => true,
          handleDOMEvents: {
            // 変換中（音声入力など）の return はキーとして届かず、WebKit が段落を足そうとする。止めて Enter にする
            beforeinput: (view, event) => {
              const e = event as InputEvent
              if (e.inputType !== 'insertParagraph' && e.inputType !== 'insertLineBreak') return false
              if (!e.cancelable) return false // 足された段落は view の update で分ける
              e.preventDefault()
              setTimeout(() => afterComposing(editor, () => splitStray(editor) || enter(editor)), 0)
              return true
            },
            // ProseMirror が変換の結果を読み終えてから、ほかの出現を合わせ、待たせていた処理を行う
            compositionstart: (view) => {
              composeStart = composeRange(view.state)
              lastComposed = ''
              return false
            },
            compositionupdate: (_view, event) => {
              lastComposed = (event as CompositionEvent).data ?? ''
              return false
            },
            compositionend: (_view, event) => {
              const start = composeStart
              // 音声入力では data が空で届き、本文は compositionend の後に入る。そのときは最後の変換中の文字を使う
              const data = (event as CompositionEvent).data || lastComposed
              composeStart = null
              setTimeout(() => {
                if (editor.view.composing) return
                if (start) fixComposed(editor, start, data)
                pullTexts(editor)
                splitStray(editor)
                afterCompose.splice(0).forEach((f) => f())
              }, 50)
              // 確定の文字が遅れて入ったときのために、もう一度確かめる
              setTimeout(() => {
                if (editor.view.composing || !start) return
                fixComposed(editor, start, data)
                pullTexts(editor)
              }, 300)
              return false
            },
          },
        },
      }),
    ]
  },
})

// ---- Lean の結果の表示 ----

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

/** 証明済みの前提の組（`<結論>|<proofKey>`）。括弧を緑にする（ADR 0011） */
export const provedKey = new PluginKey<string[]>('proved')

export const Proved = Extension.create({
  name: 'proved',
  addProseMirrorPlugins() {
    return [
      new Plugin<string[]>({
        key: provedKey,
        state: {
          init: () => [],
          apply: (tr, v) => tr.getMeta(provedKey) ?? v,
        },
        props: {
          decorations(state) {
            const done = new Set(provedKey.getState(state) ?? [])
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name === 'listItem' && n.attrs.gkey && done.has(n.attrs.gkey))
                decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'proved' }))
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

// ---- `[[` で文の候補 ----

type SuggestItem = { id?: string; label: string; create?: string }

/** `[[` で文の候補を出す。候補になければ、その語句だけの文（根）を作ってリンクする */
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
          const here = currentOcc(editor)?.id
          const found: SuggestItem[] = store.outline.sentences
            .filter((s) => s.id !== here && (labelOf(store.outline, s.id) ?? '').toLowerCase().includes(q))
            .slice(0, 8)
            .map((s) => ({ id: s.id, label: labelOf(store.outline, s.id) ?? '' }))
          if (query.trim()) found.push({ label: `新しい文：${query.trim()}`, create: query.trim() })
          return found
        },
        command: ({ editor, range, props }) => {
          const target = props.create ? newId() : props.id
          const label = props.create ?? props.label
          editor.chain().focus().deleteRange(range).insertContent({ type: 'leanLink', attrs: { target, label } }).run()
          pullTexts(editor)
          if (props.create && target)
            store.commit(addSentence(store.outline, emptySentence(target, props.create)), { hint: hintHere(editor) })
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
