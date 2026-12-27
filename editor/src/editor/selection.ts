// 複数行の選択（ADR 0013）：項目をまたぐ選択の対象の行と、行を外した後の後始末。
import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'
import type { Outline } from '../model.ts'
import { childrenOf, layout, type Occ } from '../layout.ts'
import { deleteSentence, get, removeRel, spliceOutChainStep } from '../ops.ts'
import { store, type Hint } from '../store.ts'
import { relOf } from './schema.ts'
import { currentOcc, idOf, parentOf, rowAt, rows, type Row } from './view.ts'

/** 項目をまたいで選んでいるか */
export function crossing(state: EditorState): boolean {
  const { $from, $to, empty } = state.selection
  return !empty && !($from.sameParent($to) && $from.parent.type.name === 'paragraph')
}

/**
 * 項目をまたいで選んでいるとき、選んだ行のうち一番上のもの（ほかの選んだ行の子孫でないもの。子孫は一緒に動く）。
 * 本文と少しでも重なる行を選んだことにする（次の行の先頭で終わる選択は、その行を含めない）
 */
export function selectedTops(state: EditorState): Row[] {
  if (!crossing(state)) return []
  const { from, to } = state.selection
  const sel = rows(state.doc).filter((r) => {
    const start = r.pos + 2
    const end = start + r.node.firstChild!.content.size
    return start === end ? from <= start && start < to : start < to && end > from
  })
  return sel.filter((r) => !sel.some((s) => s.pos < r.pos && r.pos < s.pos + s.node.nodeSize))
}

/** 操作の対象の行：またいで選んでいれば選んだ行、でなければカーソルのある行 */
export function targets(editor: Editor): Row[] {
  if (crossing(editor.state)) return selectedTops(editor.state)
  const c = currentOcc(editor)
  return c?.id ? [{ pos: c.pos, node: c.node }] : []
}

/** 操作の対象の文の ID（AI のコマンドの対象。ADR 0026） */
export function targetSentenceIds(editor: Editor): string[] {
  return [...new Set(targets(editor).map(idOf))]
}

/** 今の選択を、描き直した後に戻すための hint。親の変わる行は moved に書く（行の key → 新しい親） */
export function selHint(editor: Editor, moved = new Map<string, string | null>()): Hint | undefined {
  const at = (pos: number): Hint | undefined => {
    const r = rowAt(editor.state.doc, Math.max(1, pos)) ?? rows(editor.state.doc)[0]
    if (!r) return undefined
    const key = r.node.attrs.key as string
    const parent = moved.has(key) ? moved.get(key)! : parentOf(r)
    return { id: idOf(r), parent, offset: Math.max(0, Math.min(pos - r.pos - 2, r.node.firstChild!.content.size)) }
  }
  const { anchor, head } = editor.state.selection
  const a = at(anchor)
  return a && anchor !== head ? { ...a, to: at(head) } : a
}

/** 対象の行の関係を外す（前提の組の番号がずれないよう、下の行から。順行鎖の step は下流へつなぎ直す。ADR 0142） */
export function removeRows(o: Outline, ts: Row[]): Outline {
  const chosenIds = new Set(ts.map(idOf))
  for (const r of [...ts].reverse()) {
    const rel = relOf(r.node.attrs)
    if (r.node.attrs.chain === 'step' && rel.kind === 'premise') {
      o = spliceOutChainStep(o, parentOf(r), rel.group, idOf(r), chosenIds)
    } else {
      o = removeRel(o, parentOf(r), rel, idOf(r))
    }
  }
  return o
}

/** ids とその子孫と、それらの形式化・証明が使う文（とその子孫。ADR 0087） */
function withDescendants(o: Outline, ids: Iterable<string>, out = new Set<string>()): Set<string> {
  const exists = (id: string) => !!get(o, id)
  const walk = (id: string) => {
    if (out.has(id) || !exists(id)) return
    out.add(id)
    childrenOf(get(o, id)!, exists).forEach((k) => walk(k.id))
    store.refs.get(id)?.forEach(walk)
  }
  for (const id of ids) walk(id)
  return out
}

/** ほかの文の形式化・証明が使っている文か（消すと Lean の参照が切れる。ADR 0087） */
export function usedFormally(id: string): boolean {
  for (const [k, v] of store.refs) if (k !== id && v.includes(id)) return true
  return false
}

/** 画面に出ない文を消す（keep とその子孫、残る文の形式化・証明が使う文は残す） */
export function dropUnshown(o: Outline, hidden: Set<string>, keep: Iterable<string>): Outline {
  const shown = new Set<string>()
  const walk = (x: Occ) => (shown.add(x.id), x.children.forEach(walk))
  layout(o, hidden).roots.forEach(walk)
  const kept = withDescendants(o, [...keep, ...shown])
  for (const s of o.sentences) if (!kept.has(s.id)) o = deleteSentence(o, s.id)
  return o
}

/** 対象の行を消した後にカーソルを置く行：最後の対象の子孫より後の行（同じ桁）、なければ最初の対象の前の行の末尾 */
export function landing(editor: Editor, ts: Row[], offset: number): Hint | null {
  const all = rows(editor.state.doc)
  const last = ts[ts.length - 1]
  const next = all.find((r) => r.pos >= last.pos + last.node.nodeSize)
  const prev = [...all].reverse().find((r) => r.pos < ts[0].pos)
  const to = next ?? prev
  if (!to) return null
  return { key: to.node.attrs.key, id: idOf(to), ...(next ? { offset } : { end: true }) }
}
