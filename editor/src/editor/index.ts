// エディタ本体（TipTap / ProseMirror）。文書のモデルは store.ts が持ち、ここではモデルから作った配置（layout.ts）を
// 箇条書きとして描く。本文の入力はモデルへ写し、構造の操作（Enter・Tab・Backspace・切り取りなど）は関係の変更にする（ADR 0010）。
//
// - schema.ts：文書の形（文の出現・リンク）
// - view.ts：出現とモデルの対応（描き直し・本文の写し）
// - structure.ts・selection.ts・clipboard.ts：構造の操作、複数行の選択、⌘X/⌘C/⌘V
// - keys.ts：キーと入力の受け口。compose.ts：日本語入力・音声入力
// - decorations.ts：行に重ねる印（開く・畳む、エラー、証明の状態）。views.ts：行に付けた HTML。suggest.ts：`[[` の候補
import StarterKit from '@tiptap/starter-kit'
import { Doc, LeanLink, SentenceItem } from './schema.ts'
import { Basis, FoldMarks, Highlight, Proved, Running, StaleFormal, Status } from './decorations.ts'
import { SentenceKeys } from './keys.ts'
import { Views } from './views.ts'
import { LinkSuggest } from './suggest.ts'
import { Search } from '../search.ts'

export { currentOcc, hintHere, labelOf, pullTexts, render, type Current } from './view.ts'
export { whenNotComposing } from './compose.ts'
export { dropUnshown, targetSentenceIds } from './selection.ts'
export { placeAt, placements, unplaceable } from './clipboard.ts'
export { setRelation, zoomIn, zoomOut } from './structure.ts'
export { imageExt, rowIdAt, viewActions, viewsKey, type AttachedImage } from './views.ts'
export { basisActions, highlightKey, provedKey, runningActions, runningKey, staleFormalActions, staleFormalKey, statusKey, type ProvedState, type RunningState } from './decorations.ts'

/**
 * エディタの拡張。描き直しのたびに同じオブジェクトを渡す。TipTap の useEditor は、設定が前と違うと
 * 描き直しのたびに view.updateState を呼び、日本語の変換中だと WKWebView で文字が二重に入る
 */
export const extensions = [
  StarterKit.configure({
    document: false,
    listItem: false,
    link: false,
    codeBlock: false,
    heading: false,
    blockquote: false,
    horizontalRule: false,
    orderedList: false,
    undoRedo: false, // 取り消しは文書のモデルで行う（store.ts）
    listKeymap: false,
    dropcursor: false,
    // 文は1行。行内の改行（Shift+Enter）は入れない。入れると正本には空白で入り、画面には改行が残って1行あく
    hardBreak: false,
  }),
  Doc,
  SentenceItem,
  LeanLink,
  LinkSuggest,
  Status,
  Proved,
  Running,
  StaleFormal,
  Highlight,
  FoldMarks,
  Basis,
  Views,
  SentenceKeys,
  Search,
]

/** 起動直後（文書を読む前）の中身：空の文が1つ */
export const initialContent = {
  type: 'doc',
  content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }],
}
