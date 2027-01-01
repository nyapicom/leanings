// 右パネル上段：主張チェックボックス・文 ID・外部 URL 編集欄（ADR 0137）・定理/反証済みバッジ。
import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { T } from '../i18n/index.ts'
import type { Sentence } from '../model.ts'
import { get, update } from '../ops.ts'
import { store } from '../store.ts'
import { hintHere, pullTexts } from '../editor/index.ts'
import { isIme } from '../util.ts'
import { fetchUrlMeta, openExternalUrl, parseSingleUrl } from '../urls.ts'
import type { SentenceChangeFn } from './types.ts'

export function SentenceHeader(props: {
  editor: Editor
  sel: Sentence
  isEstablished: boolean
  isRefuted: boolean
  change: SentenceChangeFn
  backToEditor: (el?: EventTarget | null) => void
}) {
  const { editor, sel, isEstablished, isRefuted, change, backToEditor } = props
  const [urlEditing, setUrlEditing] = useState(false)
  const [urlDraft, setUrlDraft] = useState(sel.url ?? '')
  const [urlError, setUrlError] = useState<string | null>(null)
  const [urlFetching, setUrlFetching] = useState(false)
  const urlInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setUrlDraft(sel.url ?? '')
    setUrlEditing(false)
    setUrlError(null)
    setUrlFetching(false)
  }, [sel.id, sel.url])

  /** 外部 URL を確定する（空なら外す。新規 URL で本文が空ならタイトルも自動取得する。ADR 0137） */
  const commitUrl = (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) {
      setUrlError(null)
      setUrlEditing(false)
      if (sel.url) change((s) => void delete s.url)
      return
    }
    const valid = parseSingleUrl(trimmed)
    if (!valid) {
      setUrlError(T.panel.urlInvalid)
      return
    }
    setUrlError(null)
    setUrlEditing(false)
    if (valid === sel.url) return
    const hadEmptyText = !sel.text.trim()
    const targetId = sel.id
    change((s) => {
      s.url = valid
      if (!s.text.trim()) s.text = valid
    })
    if (hadEmptyText) {
      setUrlFetching(true)
      void fetchUrlMeta(valid, true).then((meta) => {
        setUrlFetching(false)
        const fetched = meta?.title?.trim()
        if (!fetched || fetched === valid) return
        const latest = get(store.outline, targetId)
        if (!latest || latest.url !== valid || latest.text !== valid) return
        store.commit(
          update(store.outline, targetId, (s) => {
            s.text = fetched
          }),
          { hint: hintHere(editor) },
        )
      })
    }
  }

  /** リンク先からタイトルを再取得して本文へ入れる */
  const refetchUrlTitle = async () => {
    const valid = parseSingleUrl(sel.url ?? '')
    if (!valid || urlFetching) return
    const targetId = sel.id
    setUrlFetching(true)
    try {
      const meta = await fetchUrlMeta(valid, true)
      const fetched = meta?.title?.trim()
      if (!fetched) return
      const latest = get(store.outline, targetId)
      if (!latest || latest.url !== valid || latest.text === fetched) return
      pullTexts(editor)
      store.commit(
        update(store.outline, targetId, (s) => {
          s.text = fetched
        }),
        { hint: hintHere(editor) },
      )
    } finally {
      setUrlFetching(false)
    }
  }

  return (
    <>
      <div className="panel-top">
        <label>
          <input
            type="checkbox"
            checked={sel.claimed}
            onChange={(e) => {
              change((s) => void (s.claimed = e.target.checked))
              backToEditor(e.target)
            }}
          />
          {T.panel.claim} <kbd>⌘Enter</kbd>
        </label>
        <div className="panel-top-right">
          {!sel.url && !urlEditing && (
            <button
              type="button"
              className="btn-ghost panel-url-add"
              title={T.panel.urlAddTitle}
              onClick={() => {
                setUrlEditing(true)
                setUrlDraft('')
                setUrlError(null)
                setTimeout(() => urlInputRef.current?.focus(), 0)
              }}
            >
              {T.panel.urlAdd}
            </button>
          )}
          <span className="panel-id" title={T.panel.sentenceIdTitle}>{sel.id}</span>
        </div>
      </div>
      {(sel.url || urlEditing) && (
        <div className="panel-url">
          <div className="panel-url-row">
            <span className="panel-url-label">{T.panel.urlLabel}</span>
            <input
              ref={urlInputRef}
              type="text"
              className="panel-url-input"
              value={urlDraft}
              placeholder={T.panel.urlPlaceholder}
              onChange={(e) => {
                setUrlDraft(e.target.value)
                if (urlError) setUrlError(null)
              }}
              onBlur={() => commitUrl(urlDraft)}
              onKeyDown={(e) => {
                if (isIme(e)) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commitUrl(urlDraft)
                  backToEditor(e.currentTarget)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setUrlDraft(sel.url ?? '')
                  setUrlError(null)
                  setUrlEditing(false)
                  backToEditor(e.currentTarget)
                }
              }}
            />
            {sel.url && (
              <>
                <button
                  type="button"
                  className="btn-ghost panel-url-btn"
                  title={T.panel.urlOpenTitle}
                  onClick={() => openExternalUrl(sel.url!)}
                >
                  ↗
                </button>
                <button
                  type="button"
                  className="btn-ghost panel-url-btn"
                  title={T.panel.urlFetchTitle}
                  disabled={urlFetching}
                  onClick={() => void refetchUrlTitle()}
                >
                  {urlFetching ? '…' : '↻'}
                </button>
                <button
                  type="button"
                  className="btn-ghost panel-url-btn"
                  title={T.panel.urlRemoveTitle}
                  onClick={(e) => {
                    change((s) => void delete s.url)
                    backToEditor(e.currentTarget)
                  }}
                >
                  ×
                </button>
              </>
            )}
          </div>
          {urlError && <div className="panel-url-error">{urlError}</div>}
        </div>
      )}
      {isEstablished && <div className="proved badge">{T.panel.theorem}</div>}
      {isRefuted && <div className="refuted badge">{T.panel.refutedBadge}</div>}
    </>
  )
}
