// 文書の中の検索（⌘F。ADR 0024）：文ごとに1回、最初の出現で止まる。
import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { TextSelection } from '@tiptap/pm/state'
import { searchHits, searchKey } from './search.ts'
import { pullTexts } from './editor/index.ts'

/** null は閉じている。current は今の文の出現の鍵 */
type SearchState = { query: string; current: string | null } | null

/** 検索の状態と操作。open・step は、窓全体のキー（⌘F・⌘G）から呼ぶ */
export function useSearch(editor: Editor | null, backToEditor: () => void) {
  const [search, setSearch] = useState<SearchState>(null)
  const input = useRef<HTMLInputElement>(null)

  // 検索の状態をエディタの印に渡す
  useEffect(() => {
    if (!editor) return
    editor.view.dispatch(editor.state.tr.setMeta(searchKey, search ?? { query: '', current: null }))
  }, [editor, search])

  const hits = search && editor ? searchHits(editor.state.doc, search.query) : []
  const index = hits.findIndex((h) => h.key === search?.current)

  /** i 番目の文へ（一致した最初の文字を選ぶ。検索欄から離れない） */
  const go = (hs: typeof hits, i: number, query: string) => {
    const h = hs[i]
    setSearch({ query, current: h?.key ?? null })
    if (!h || !editor) return
    const r = h.ranges[0]
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, r.from, r.to)).scrollIntoView())
  }
  /** カーソルの位置から dir の向きで最初の文 */
  const fromCursor = (hs: typeof hits, dir: 1 | -1) => {
    const at = editor?.state.selection.from ?? 0
    if (dir > 0) return Math.max(0, hs.findIndex((h) => h.ranges.at(-1)!.to >= at))
    const i = hs.filter((h) => h.ranges[0].from < at).length - 1
    return i < 0 ? hs.length - 1 : i
  }
  const step = (dir: 1 | -1) => {
    if (!search || !hits.length) return
    const i = index < 0 ? fromCursor(hits, dir) : (index + dir + hits.length) % hits.length
    go(hits, i, search.query)
  }
  const changeQuery = (query: string) => {
    if (!editor) return
    const hs = searchHits(editor.state.doc, query)
    if (!hs.length) return setSearch({ query, current: null })
    // 今の文がまだ合えばそこに、でなければカーソルから先の最初の文
    const keep = hs.findIndex((h) => h.key === search?.current)
    go(hs, keep >= 0 ? keep : fromCursor(hs, 1), query)
  }
  /** 検索を開き、検索語を選ぶ */
  const open = () => {
    if (editor) pullTexts(editor)
    setSearch((s) => s ?? { query: '', current: null })
    requestAnimationFrame(() => input.current?.select())
  }
  const close = () => {
    setSearch(null)
    backToEditor()
  }

  const bar = search && (
    <div className="search-bar">
      <input
        ref={input}
        autoFocus
        placeholder="文書の中を探す"
        value={search.query}
        onChange={(e) => changeQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            step(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            close()
          }
        }}
      />
      <span className="search-count">
        {search.query ? (hits.length ? `${index < 0 ? '?' : index + 1} / ${hits.length}` : '見つからない') : ''}
      </span>
      <button className="link" title="前の文（⇧Enter・⇧⌘G）" disabled={!hits.length} onClick={() => step(-1)}>
        ↑
      </button>
      <button className="link" title="次の文（Enter・⌘G）" disabled={!hits.length} onClick={() => step(1)}>
        ↓
      </button>
      <button className="link" title="閉じる（Esc）" onClick={close}>
        ×
      </button>
    </div>
  )

  return { isOpen: !!search, open, step, bar }
}
