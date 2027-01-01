// Lean 向け編集コマンド（コメントトグル・インデント引き継ぎ改行・Unicode 自動展開）。
import type { ChangeSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { exactUnicode } from '../leanDisplay.ts'

export function toggleLeanComment(view: EditorView): boolean {
  const { state } = view
  const lineNums = new Set<number>()
  for (const r of state.selection.ranges) {
    const start = state.doc.lineAt(r.from).number
    const endPos = r.to > r.from && state.doc.lineAt(r.to).from === r.to ? r.to - 1 : r.to
    const end = state.doc.lineAt(endPos).number
    for (let n = start; n <= end; n++) lineNums.add(n)
  }
  const lines = [...lineNums].sort((a, b) => a - b).map((n) => state.doc.line(n))
  const nonEmpty = lines.filter((l) => l.text.trim().length > 0)
  const target = nonEmpty.length ? nonEmpty : lines
  const allCommented = target.every((l) => /^\s*--/.test(l.text))
  const changes: ChangeSpec[] = []
  if (allCommented) {
    for (const l of target) {
      const m = l.text.match(/^(\s*)-- ?/)
      if (m) changes.push({ from: l.from + m[1].length, to: l.from + m[0].length, insert: '' })
    }
  } else {
    const minIndent = Math.min(...target.map((l) => l.text.length - l.text.trimStart().length))
    for (const l of target) {
      const pos = l.from + Math.min(minIndent, l.text.length)
      changes.push({ from: pos, to: pos, insert: '-- ' })
    }
  }
  if (!changes.length) return false
  view.dispatch({ changes })
  return true
}

export function insertLeanNewline(view: EditorView): boolean {
  const { state } = view
  const sel = state.selection.main
  const line = state.doc.lineAt(sel.from)
  const before = line.text.slice(0, sel.from - line.from)
  const indentMatch = line.text.match(/^[ \t]*/)
  let indent = indentMatch ? indentMatch[0] : ''
  if (/(?:\b(?:by|where|do|with)|:=|=>)\s*$/.test(before)) indent += '  '
  const insert = '\n' + indent
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from + insert.length },
    scrollIntoView: true,
  })
  return true
}

const UNICODE_TRIGGER_CHARS = new Set([' ', '(', ')', ',', ':', ';', '[', ']', '{', '}'])

export const unicodeAutoExpand = EditorView.inputHandler.of((view, from, to, text) => {
  if (from !== to || text.length !== 1 || !UNICODE_TRIGGER_CHARS.has(text)) return false
  const line = view.state.doc.lineAt(from)
  const before = line.text.slice(0, from - line.from)
  const m = before.match(/(\\[A-Za-z0-9_<>:=|.-]+)$/)
  if (!m) return false
  const sym = exactUnicode(m[1])
  if (!sym) return false
  const replaceFrom = from - m[1].length
  view.dispatch({
    changes: { from: replaceFrom, to, insert: sym + text },
    selection: { anchor: replaceFrom + sym.length + text.length },
  })
  return true
})
