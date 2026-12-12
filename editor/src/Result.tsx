// AI のコマンドの結果（ADR 0026）。報告と、書き換え案（Lean で確かめた結果つき）を出し、選んだ案を入れる
import { useEffect, useRef } from 'react'
import type { Edit } from './commands.ts'

export interface EditRow {
  key: string
  edit: Edit
  /** 形式化・証明・組の証明 */
  label: string
  /** 文の本文（表示用） */
  text: string
  /** 今の形式化・証明 */
  old: string | null
  /** 今がないときの言い方 */
  oldEmpty: string
  /** 新しい中身（見せる形） */
  next: string
  /** 一緒に入れる案のまとまり（新しい文と、それを指す案。ADR 0031） */
  group?: string
  status: 'checking' | 'ok' | 'error' | 'unknown'
  errors: string
  accept: boolean
}

export interface ResultState {
  title: string
  text: string
  busy: boolean
  /** 書き換え案（output が edits のとき） */
  edits?: EditRow[]
  /** 案を入れると通らなくなる証明・ほかのエラー */
  broken?: string[]
  applied?: boolean
  /** 進み具合（やり直し中など） */
  note?: string
}

export function Result(props: {
  result: ResultState
  onChange: (r: ResultState) => void
  onApply: () => void
  onClose: () => void
}) {
  const r = props.result
  const rows = useRef<(HTMLDivElement | null)[]>([])
  const hasEdits = !!r.edits?.length
  const checking = r.edits?.some((e) => e.status === 'checking')
  const chosen = r.edits?.filter((e) => e.accept) ?? []
  // 案が出たら最初の案に焦点を置く（↑↓・Space・⌘Enter で操作できるように）
  useEffect(() => {
    if (hasEdits && !r.busy) rows.current[0]?.focus()
  }, [hasEdits, r.busy])
  const toggle = (i: number) => {
    const t = r.edits![i]
    const on = !t.accept
    props.onChange({ ...r, edits: r.edits!.map((e, j) => (j === i || (t.group && e.group === t.group) ? { ...e, accept: on } : e)) })
  }

  return (
    <div className={r.busy ? 'report-backdrop busy-backdrop' : 'report-backdrop'} onMouseDown={() => !r.busy && props.onClose()}>
      <div
        className="report"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && chosen.length && !checking && !r.busy && !r.applied) {
            e.preventDefault()
            props.onApply()
          }
        }}
      >
        <div className="report-head">
          <strong>{r.title}</strong>
          <span style={{ display: 'flex', gap: 16 }}>
            {hasEdits && !r.applied && (
              <button className="link" disabled={!chosen.length || checking || r.busy} onClick={props.onApply}>
                選んだ {chosen.length} 件を入れる（⌘Enter）
              </button>
            )}
            <button className="link" onClick={props.onClose} disabled={r.busy}>
              閉じる（Esc）
            </button>
          </span>
        </div>
        <div className="result-body">
          {hasEdits && (
            <div className="edits">
              <div className="muted">
                {r.applied
                  ? '入れた（⌘Z で戻せる）'
                  : r.note
                    ? r.note
                    : checking
                    ? 'Lean で確かめている…'
                    : '書き換え案（Lean で確かめた。新しく出たエラーだけを示す）。↑↓ で選び、Space で入れる・入れないを切り替える'}
              </div>
              {r.edits!.map((e, i) => (
                <div
                  key={e.key}
                  ref={(el) => void (rows.current[i] = el)}
                  tabIndex={0}
                  className={`edit-row ${e.status}`}
                  onKeyDown={(ev) => {
                    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                      ev.preventDefault()
                      rows.current[i + (ev.key === 'ArrowDown' ? 1 : -1)]?.focus()
                    } else if (ev.key === ' ' && !r.applied) {
                      ev.preventDefault()
                      toggle(i)
                    }
                  }}
                >
                  <div className="edit-head">
                    <input type="checkbox" tabIndex={-1} checked={e.accept} disabled={r.applied} onChange={() => toggle(i)} />
                    <span className="edit-kind">{e.label}</span>
                    <span className="edit-text">{e.text}</span>
                    <span className="edit-status">
                      {e.status === 'checking' ? '確かめ中…' : e.status === 'ok' ? 'Lean で通る' : e.status === 'error' ? 'Lean のエラー' : '入れられない'}
                    </span>
                  </div>
                  <pre className="edit-old">{e.old ?? e.oldEmpty}</pre>
                  <pre className="edit-new">{e.next}</pre>
                  {e.errors && <pre className="edit-errors">{e.errors}</pre>}
                </div>
              ))}
              {!!r.broken?.length && (
                <div className="edit-broken">
                  <div>案をすべて入れると、ほかに次のエラーが出る（Lean で確かめた）：</div>
                  {r.broken.map((b, i) => (
                    <pre key={i}>{b}</pre>
                  ))}
                </div>
              )}
            </div>
          )}
          <pre>{r.text}</pre>
        </div>
      </div>
    </div>
  )
}
