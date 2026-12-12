// 日本語入力・音声入力（変換）の扱い。WKWebView の変換の確定の取り違えを直し、変換中は文書を書き換えない。
import type { Editor } from '@tiptap/core'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { pullTexts, rows } from './view.ts'
import { splitStray } from './structure.ts'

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

/** 変換が終わってから fn を実行する（ProseMirror の composing は compositionend より遅れて下りる） */
export function afterComposing(editor: Editor, fn: () => void, tries = 20) {
  if (!editor.view.composing) fn()
  else if (tries > 0) setTimeout(() => afterComposing(editor, fn, tries - 1), 50)
}

/**
 * 変換の始まりと終わりの受け口（ProseMirror の handleDOMEvents）。ProseMirror が変換の結果を読み終えてから、
 * 確定の取り違えを直し、ほかの出現を合わせ、待たせていた処理を行う
 */
export function compositionEvents(editor: Editor) {
  return {
    compositionstart: (view: EditorView) => {
      composeStart = composeRange(view.state)
      lastComposed = ''
      return false
    },
    compositionupdate: (_view: EditorView, event: Event) => {
      lastComposed = (event as CompositionEvent).data ?? ''
      return false
    },
    compositionend: (_view: EditorView, event: Event) => {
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
  }
}
