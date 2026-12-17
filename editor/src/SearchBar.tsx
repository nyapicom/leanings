// 文書の中の検索（⌘F。ADR 0024）：文ごとに1回、最初の出現で止まる。畳んだ支えの中も探す（ADR 0035）。
import { T } from './i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { TextSelection } from '@tiptap/pm/state'
import { allHits, searchHits, searchKey } from './search.ts'
import { store } from './store.ts'
import { pullTexts } from './editor/index.ts'
import { isIme } from './util.ts'

/** null は閉じている。current は今の文の ID */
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

  // 数えて移るのは畳んだ支えの中も含めた文。印を付けるのは見えている行（searchHits）
  const hits = search ? allHits(search.query) : []
  const index = hits.findIndex((h) => h.id === search?.current)

  /** i 番目の文へ（隠れていれば支えを出し、一致した最初の文字を選ぶ。検索欄から離れない） */
  const go = (hs: typeof hits, i: number, query: string) => {
    const h = hs[i]
    setSearch({ query, current: h?.id ?? null })
    if (!h || !editor) return
    if (!searchHits(editor.state.doc, query).some((v) => v.id === h.id)) store.goto({ key: h.key, id: h.id, offset: 0 })
    const v = searchHits(editor.state.doc, query).find((x) => x.id === h.id)
    if (!v) return
    const r = v.ranges[0]
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, r.from, r.to)).scrollIntoView())
  }
  /** 文の位置：見えていればその行、隠れていれば道の上で見えている一番近い行の直後 */
  const posOf = (h: (typeof hits)[number]): number => {
    if (!editor) return 0
    const doc = editor.state.doc
    const vis = searchHits(doc, search?.query ?? '').find((v) => v.id === h.id)
    if (vis) return vis.ranges[0].from
    const at = new Map<string, number>()
    doc.descendants((n, pos) => {
      if (n.type.name === 'listItem') at.set(n.attrs.key, pos + 1)
      return true
    })
    const parts = h.key.split('/')
    for (let i = parts.length - 1; i > 1; i--) {
      const p = at.get(parts.slice(0, i).join('/'))
      if (p !== undefined) return p + 1
    }
    return 0
  }
  /** カーソルの位置から dir の向きで最初の文 */
  const fromCursor = (hs: typeof hits, dir: 1 | -1) => {
    const at = editor?.state.selection.from ?? 0
    const ps = hs.map(posOf)
    if (dir > 0) return Math.max(0, ps.findIndex((p) => p >= at))
    const i = ps.filter((p) => p < at).length - 1
    return i < 0 ? hs.length - 1 : i
  }
  const step = (dir: 1 | -1) => {
    if (!search || !hits.length) return
    const i = index < 0 ? fromCursor(hits, dir) : (index + dir + hits.length) % hits.length
    go(hits, i, search.query)
  }
  const changeQuery = (query: string) => {
    if (!editor) return
    const hs = allHits(query)
    if (!hs.length) return setSearch({ query, current: null })
    // 今の文がまだ合えばそこに、でなければカーソルから先の最初の文
    const keep = hs.findIndex((h) => h.id === search?.current)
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
      <svg className="search-icon" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
        <circle cx="7" cy="7" r="4.5" />
        <path d="M10.5 10.5L14 14" />
      </svg>
      <input
        ref={input}
        autoFocus
        placeholder={T.search.placeholder}
        value={search.query}
        onChange={(e) => changeQuery(e.target.value)}
        onKeyDown={(e) => {
          if (isIme(e)) return
          if (e.key === 'Enter') {
            e.preventDefault()
            step(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            close()
          }
        }}
      />
      <span className="search-count">
        {search.query ? (hits.length ? `${index < 0 ? '?' : index + 1} / ${hits.length}` : T.search.notFound) : ''}
      </span>
      <button className="link" title={T.search.prev} disabled={!hits.length} onClick={() => step(-1)}>
        ↑
      </button>
      <button className="link" title={T.search.next} disabled={!hits.length} onClick={() => step(1)}>
        ↓
      </button>
      <button className="link" title={T.common.close} onClick={close}>
        ×
      </button>
    </div>
  )

  return { isOpen: !!search, open, step, bar }
}
