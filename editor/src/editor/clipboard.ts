// 文ごとの切り取り・写し・貼り付け（⌘X・⌘C・⌘V）。
import type { Editor } from '@tiptap/core'
import { deleteSentence, addRel, get, moveAfter, removeRel } from '../ops.ts'
import { store, type Clip, type Hint } from '../store.ts'
import { currentOcc, idOf, pullTexts } from './view.ts'
import { crossing, dropUnshown, landing, removeRows, selHint, targets } from './selection.ts'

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
  const text = ids.map((id) => get(store.outline, id)?.text ?? '').join('\n')
  const hint = selHint(editor)
  copyText(editor, text)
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
    s.text === '' && !s.froms.length && !s.items.length && (store.layout.occurrences.get(c.id)?.length ?? 0) <= 1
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
