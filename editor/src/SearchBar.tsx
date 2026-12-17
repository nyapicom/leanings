// 文書の中の検索・置換（⌘F・⌥⌘F。ADR 0024・0121）：文ごとに1回、最初の出現で止まる。畳んだ支え・折りたたんだ子の中も探す。
import { T } from './i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { TextSelection } from '@tiptap/pm/state'
import { allHits, replaceAllInOutline, replaceInSentence, searchHits, searchKey } from './search.ts'
import { store } from './store.ts'
import { hintHere, pullTexts } from './editor/index.ts'
import { isIme } from './util.ts'

/** null は閉じている。current は今の文の ID */
type SearchState = {
  query: string
  current: string | null
  replaceOpen: boolean
  replacement: string
  includeFormal: boolean
} | null

/** 検索・置換の状態と操作。open・step は窓全体のキー（⌘F・⌥⌘F・⌘G）から呼ぶ */
export function useSearch(
  editor: Editor | null,
  backToEditor: () => void,
  opts?: { onOpenPanel?: () => void; onStatus?: (s: string) => void },
) {
  const [search, setSearch] = useState<SearchState>(null)
  const input = useRef<HTMLInputElement>(null)
  const replaceInput = useRef<HTMLInputElement>(null)

  // 検索の状態をエディタの印に渡す
  useEffect(() => {
    if (!editor) return
    editor.view.dispatch(
      editor.state.tr.setMeta(searchKey, search ? { query: search.query, current: search.current } : { query: '', current: null }),
    )
  }, [editor, search?.query, search?.current])

  // 数えて移るのは畳んだ支え・一般の折りたたみの中も含めた文。印を付けるのは見えている行（searchHits）
  const hits = search ? allHits(search.query, search.includeFormal) : []
  const index = hits.findIndex((h) => h.id === search?.current)
  const currentHit = index >= 0 ? hits[index] : undefined

  /** i 番目の文へ（隠れていれば支え・折りたたみを開き、一致した最初の文字を選ぶ。検索欄から離れない） */
  const go = (hs: typeof hits, i: number, next: Omit<NonNullable<SearchState>, 'current'>) => {
    const h = hs[i]
    setSearch({ ...next, current: h?.id ?? null })
    if (!h || !editor) return
    if (h.inFormal && !h.inText) opts?.onOpenPanel?.()
    if (!h.inText || !searchHits(editor.state.doc, next.query).some((v) => v.id === h.id)) {
      store.goto({ key: h.key, id: h.id, offset: 0 })
    }
    const v = searchHits(editor.state.doc, next.query).find((x) => x.id === h.id)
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
    go(hits, i, search)
  }

  const refresh = (next: Omit<NonNullable<SearchState>, 'current'>, keepId = search?.current ?? null) => {
    if (!editor) return setSearch({ ...next, current: null })
    const hs = allHits(next.query, next.includeFormal)
    if (!hs.length) return setSearch({ ...next, current: null })
    const keep = keepId ? hs.findIndex((h) => h.id === keepId) : -1
    go(hs, keep >= 0 ? keep : fromCursor(hs, 1), next)
  }

  const changeQuery = (query: string) => {
    if (!search) return
    refresh({ ...search, query })
  }

  const toggleFormal = () => {
    if (!search) return
    refresh({ ...search, includeFormal: !search.includeFormal })
  }

  const replaceCurrent = () => {
    if (!search || !search.query || !editor || !hits.length) return
    pullTexts(editor)
    const curIndex = index >= 0 ? index : fromCursor(hits, 1)
    const target = hits[curIndex]
    if (!target) return
    const res = replaceInSentence(store.outline, target.id, search.query, search.replacement, {
      includeFormal: search.includeFormal,
      firstOnly: true,
    })
    if (res.count > 0) {
      store.commit(res.outline, { hint: { key: target.key, id: target.id, offset: 0 } })
      opts?.onStatus?.(T.search.replacedOne)
    }
    const nextHits = allHits(search.query, search.includeFormal)
    if (!nextHits.length) return setSearch({ ...search, current: null })
    // 同じ文にまだ残りがあればそこ、なければ次の候補へ
    const sameIdx = nextHits.findIndex((h) => h.id === target.id)
    const nextIdx = sameIdx >= 0 ? sameIdx : Math.min(curIndex, nextHits.length - 1)
    go(nextHits, nextIdx, search)
  }

  const replaceAll = () => {
    if (!search || !search.query || !editor || !hits.length) return
    pullTexts(editor)
    const res = replaceAllInOutline(
      store.outline,
      hits.map((h) => h.id),
      search.query,
      search.replacement,
      { includeFormal: search.includeFormal },
    )
    if (res.count > 0) {
      store.commit(res.outline, { hint: hintHere(editor) })
      opts?.onStatus?.(T.search.replacedAll(res.count, res.sentences))
    }
    refresh(search, null)
  }

  /** 検索（または置換つき検索）を開き、入力欄を選ぶ */
  const open = (withReplace = false) => {
    if (editor) pullTexts(editor)
    setSearch((s) =>
      s
        ? { ...s, replaceOpen: withReplace ? true : s.replaceOpen }
        : { query: '', current: null, replaceOpen: withReplace, replacement: '', includeFormal: false },
    )
    requestAnimationFrame(() => (withReplace && search?.query ? replaceInput.current?.select() : input.current?.select()))
  }

  const close = () => {
    setSearch(null)
    backToEditor()
  }

  const bar = search && (
    <div className="search-bar">
      <div className="search-row">
        <button
          className="link search-toggle"
          title={T.search.toggleReplace}
          aria-expanded={search.replaceOpen}
          onClick={() => setSearch((s) => s && { ...s, replaceOpen: !s.replaceOpen })}
        >
          {search.replaceOpen ? '▾' : '▸'}
        </button>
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
        <button
          className={`search-pill${search.includeFormal ? ' on' : ''}`}
          title={T.search.includeFormalTitle}
          aria-pressed={search.includeFormal}
          onClick={toggleFormal}
        >
          {T.search.includeFormal}
        </button>
        <span className="search-count" title={currentHit?.inFormal && !currentHit.inText ? T.search.inFormalOnly : undefined}>
          {search.query
            ? hits.length
              ? `${index < 0 ? '?' : index + 1} / ${hits.length}${currentHit?.inFormal && !currentHit.inText ? ' (Lean)' : ''}`
              : T.search.notFound
            : ''}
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
      {search.replaceOpen && (
        <div className="search-row replace-row">
          <input
            ref={replaceInput}
            placeholder={T.search.replacePlaceholder}
            value={search.replacement}
            onChange={(e) => setSearch((s) => s && { ...s, replacement: e.target.value })}
            onKeyDown={(e) => {
              if (isIme(e)) return
              if (e.key === 'Enter') {
                e.preventDefault()
                if (e.metaKey || e.ctrlKey) replaceAll()
                else replaceCurrent()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                close()
              }
            }}
          />
          <button className="search-action" title={T.search.replaceOneTitle} disabled={!hits.length || !search.query} onClick={replaceCurrent}>
            {T.search.replaceOne}
          </button>
          <button className="search-action" title={T.search.replaceAllTitle} disabled={!hits.length || !search.query} onClick={replaceAll}>
            {T.search.replaceAll}
          </button>
        </div>
      )}
    </div>
  )

  return { isOpen: !!search, open, step, bar }
}
