// 文ごとの切り取り・写し・貼り付け（⌘X・⌘C・⌘V）。
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { deleteSentence, addRel, addSentence, get, moveAfter, placeUnder, removeRel, type Placement } from '../ops.ts'
import { emptySentence, newId } from '../model.ts'
import { countPasteNodes, insertMarkdownTree, parseMarkdownPaste } from '../markdownPaste.ts'
import { descendants } from '../commands.ts'
import { relOf } from './schema.ts'
import { store, type Clip, type Hint } from '../store.ts'
import { currentOcc, hintHere, idOf, paragraphText, parentOf, pullTexts } from './view.ts'
import { crossing, dropUnshown, landing, removeRows, selHint, targets } from './selection.ts'

/** 行の見えている本文（リンクは表示名） */
function rowLabel(row: PMNode): string {
  let t = ''
  row.firstChild?.forEach((c) => {
    if (c.isText) t += c.text ?? ''
    else if (c.type.name === 'leanLink') t += c.attrs.alias || c.attrs.label || c.attrs.target
    else if (c.type.name === 'hardBreak') t += ' '
  })
  return t
}

/** 行の中の子の行（見えているもの。開いた2回目以降の出現の中身も） */
function childRows(row: PMNode): PMNode[] {
  const out: PMNode[] = []
  row.forEach((c) => c.type.name === 'bulletList' && c.forEach((li) => out.push(li)))
  return out
}

const escapeHtml = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/**
 * 外のアプリへ渡す形（ADR 0033）：行と、その下の見えている行を字下げした箇条書き。
 * 順序（relStyle === 'order'）の行は Markdown の番号付きリスト（1. 2. 3.）と HTML の ol にする。
 * それ以外は Markdown の箇条書き（-、タブで字下げ）と入れ子の ul
 */
export function rowsForExport(roots: PMNode[]): { text: string; html: string } {
  const lines: string[] = []
  const isOrder = (r: PMNode) => r.attrs.relStyle === 'order'
  const labelWithUrl = (r: PMNode) => {
    const label = rowLabel(r)
    const url = typeof r.attrs.url === 'string' && r.attrs.url ? r.attrs.url : null
    return { label, url }
  }
  const walkList = (rs: PMNode[], depth: number) => {
    let num = 0
    for (const r of rs) {
      const { label, url } = labelWithUrl(r)
      const md = url ? `[${label || url}](${url})` : label
      if (isOrder(r)) {
        num++
        lines.push('\t'.repeat(depth) + `${num}. ` + md)
      } else {
        num = 0
        lines.push('\t'.repeat(depth) + '- ' + md)
      }
      walkList(childRows(r), depth + 1)
    }
  }
  walkList(roots, 0)
  const renderList = (rs: PMNode[]): string => {
    if (!rs.length) return ''
    let out = ''
    let i = 0
    while (i < rs.length) {
      const ord = isOrder(rs[i])
      const tag = ord ? 'ol' : 'ul'
      let items = ''
      while (i < rs.length && isOrder(rs[i]) === ord) {
        const r = rs[i++]
        const { label, url } = labelWithUrl(r)
        const body = url
          ? `<a href="${escapeHtml(url)}">${escapeHtml(label || url)}</a>`
          : escapeHtml(label)
        items += `<li>${body}${renderList(childRows(r))}</li>`
      }
      out += `<${tag}>${items}</${tag}>`
    }
    return out
  }
  return { text: lines.join('\n'), html: renderList(roots) }
}

/** クリップボードへ（WKWebView でも動くよう execCommand を使う）。html があれば一緒に入れる */
function copyText(editor: Editor, text: string, html?: string) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  const onCopy = (e: ClipboardEvent) => {
    if (!html || !e.clipboardData) return
    e.clipboardData.setData('text/plain', text)
    e.clipboardData.setData('text/html', html)
    e.preventDefault()
  }
  document.addEventListener('copy', onCopy, true)
  try {
    document.execCommand('copy')
  } finally {
    document.removeEventListener('copy', onCopy, true)
    ta.remove()
    editor.view.focus()
  }
}

/**
 * ⌘X（移す）・⌘C（参照を足す）：カーソルのある文（項目をまたいで選んでいれば、選んだ行）を覚える。
 * ⌘X はその場所から文を外す（⌘V で置くまで、ほかで使われていなければ画面から消える）。
 * 置かずにもう一度 ⌘X すると、前に外した文は消える（⌘X を続けて行の削除に使える）
 */
export function clip(editor: Editor, mode: 'move' | 'ref'): boolean {
  const multi = crossing(editor.state)
  if (!multi && !editor.state.selection.empty) return false // 1つの文の中の選択は、ふつうの切り取り・コピー
  pullTexts(editor)
  const ts = targets(editor)
  if (!ts.length) return multi
  const ids = [...new Set(ts.map(idOf))]
  const hint = selHint(editor)
  // 複数行は、外のアプリへ子孫ごと箇条書きで渡す（1行だけならその本文だけ）
  const exp = multi ? rowsForExport(ts.map((r) => r.node)) : null
  const text = exp ? exp.text : ids.map((id) => get(store.outline, id)?.text ?? '').join('\n')
  copyText(editor, text, exp?.html)
  const cl: Clip = { ids, mode, text }
  if (mode === 'ref') {
    // 切り取ったまま置いていない文は、写しに替えても戻さずに消す（VS Code・Obsidian と同じ）。⌘Z で戻る
    if (store.clip?.mode === 'move') store.commit(dropUnshown(store.outline, new Set(store.clip.ids), ids), { clip: cl, hint })
    else store.setClip(cl, hint)
    return true
  }
  // カーソルを移す先：切り取る行の子孫より後の行（同じ桁）。なければ前の行の末尾（ほかのエディタと同じ）
  const to = landing(editor, ts, multi ? 0 : (currentOcc(editor)?.offset ?? 0))
  if (!to) return true // すべての文は切り取らない
  let o = store.outline
  // 前に切り取ったまま置いていない文は消す（画面に出ていない文。その子孫でほかに出ないものも）。⌘Z で戻る
  if (store.clip?.mode === 'move') o = dropUnshown(o, new Set(store.clip.ids), [])
  o = removeRows(o, ts)
  store.commit(o, { clip: cl, hint: to })
  return true
}

/** 切り取ったまま置いていない文（⌘X）を消し、覚えたものを捨てる */
export function dropCut(editor: Editor) {
  if (store.clip?.mode !== 'move') return
  pullTexts(editor)
  // 選択はそのまま残す（コピーした後も選んだまま）
  store.commit(dropUnshown(store.outline, new Set(store.clip.ids), []), { clip: null, hint: selHint(editor) })
}

/** 覚えた文を、カーソルのある文の次（空の文ならその場所）に、同じ関係で置く。複数なら並びのまま */
export function pasteClip(editor: Editor): boolean {
  const cl = store.clip
  pullTexts(editor)
  const c = currentOcc(editor)
  if (!cl || !c || !c.id || cl.ids.includes(c.id)) return true
  let o = store.outline
  const ids = cl.ids.filter((id) => get(o, id))
  if (!ids.length) return true
  const s = get(o, c.id)!
  const replace =
    s.text === '' && !s.url && !s.froms.length && !s.items.length && (store.layout.occurrences.get(c.id)?.length ?? 0) <= 1
  let anchor = c.id
  for (const id of ids) {
    o = addRel(o, c.parent, c.rel, id, { id: anchor, after: true })
    if (!c.parent) o = moveAfter(o, id, anchor)
    anchor = id
  }
  if (replace) o = deleteSentence(removeRel(o, c.parent, c.rel, c.id), c.id)
  const last: Hint = { id: ids[ids.length - 1], parent: c.parent, end: true }
  const hint: Hint = ids.length > 1 ? { id: ids[0], parent: c.parent, offset: 0, to: last } : last
  store.commit(o, { hint, ...(cl.mode === 'move' ? { clip: null } : {}) })
  return true
}

/** 操作の対象の行（カーソルの行か、またいで選んだ行）の出現 */
export function placements(editor: Editor): Placement[] {
  return targets(editor).map((r) => ({ id: idOf(r), parent: parentOf(r), rel: relOf(r.node.attrs) }))
}

/** 文 dest の子に置けないもの：対象の文とその子孫（置くと関係が循環する） */
export function unplaceable(at: Placement[]): Set<string> {
  return new Set(descendants(store.outline, [...new Set(at.map((p) => p.id))]))
}

/**
 * 対象の文を dest の子に移す（move）か、dest の子に参照を置く（ref。ADR 0078）。カーソルは移すなら外した後の行、参照ならその場。
 * 置けない（dest が対象かその子孫）なら false
 */
export function placeAt(editor: Editor, at: Placement[], dest: string, mode: 'move' | 'ref'): boolean {
  pullTexts(editor)
  if (!at.length || unplaceable(at).has(dest)) return false
  const ts = targets(editor)
  const same = ts.length === at.length && ts.every((r, i) => idOf(r) === at[i].id && parentOf(r) === at[i].parent)
  const hint = mode === 'move' && same ? (landing(editor, ts, 0) ?? undefined) : hintHere(editor)
  return store.commit(placeUnder(store.outline, at, dest, mode), { hint })
}

/**
 * Markdown・複数行テキストを階層つきの文として貼り付ける（ADR 0119）。
 * 単一ノードにしかならない場合は false を返し、通常の単一行ペーストに任せる
 */
export function pasteMarkdown(editor: Editor, text: string): boolean {
  const tree = parseMarkdownPaste(text)
  if (countPasteNodes(tree) <= 1) return false
  pullTexts(editor)
  if (!store.outline.sentences.length) {
    const first = emptySentence(newId(), '')
    store.commit(addSentence(store.outline, first), { hint: { id: first.id, end: true } })
  }
  const c = currentOcc(editor)
  if (!c || !c.id) return false
  const para = c.node.firstChild!
  const sel = editor.state.selection
  const fromOff = c.offset
  const toOff = sel.$to.parent === para ? sel.$to.parentOffset : fromOff
  const before = paragraphText(para.cut(0, fromOff))
  const after = paragraphText(para.cut(toOff))
  const s = get(store.outline, c.id)
  if (!s) return false
  const occs = store.layout.occurrences.get(c.id)?.length ?? 0
  const emptyLeaf = s.text === '' && !s.froms.length && !s.items.length && occs <= 1
  const kids = childRows(c.node)
  const firstChild = kids.find((n) => n.attrs.rel !== '⇔' && n.attrs.rel !== 'def')
  const { outline, lastId, lastParent } = insertMarkdownTree(
    store.outline,
    {
      id: c.id,
      parent: c.parent,
      rel: c.rel,
      before,
      after,
      isZoomRoot: c.rel.kind === 'root' && c.id === store.focus,
      emptyLeaf,
      hasExpandedChildren: !c.node.attrs.collapsed && !c.node.attrs.userCollapsed && kids.length > 0,
      firstChildId: firstChild?.attrs.id ?? null,
    },
    tree,
  )
  store.commit(outline, { hint: { id: lastId, parent: lastParent, end: true } })
  return true
}
