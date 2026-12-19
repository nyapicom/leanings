// AI のコマンドの結果（ADR 0026）。報告と、書き換え案（Lean で確かめた結果つき）を出し、選んだ案を入れる
import { T } from './i18n/index.ts'
import { useEffect, useRef } from 'react'
import type { Edit } from './edits.ts'
import { toggleRows } from './runCommand.ts'
import { viewFrame } from './views.ts'
import { CopyButton } from './CopyButton.tsx'
import { LeanRichText } from './LeanCodeEditor.tsx'

/** 行に付ける HTML の下見（ADR 0092）。iframe は views.ts で作る（行の下に出すものと同じ） */
function ViewPreview(props: { html: string; title: string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const f = viewFrame(props.html, props.title)
    box.current?.replaceChildren(f)
    return () => f.remove()
  }, [props.html, props.title])
  return <div className="view-preview" ref={box} />
}

/** 追加提案された Mathlib のモジュール（ADR 0113） */
export interface ModuleRow {
  module: string
  status: 'checking' | 'ok' | 'error' | 'unknown'
  errors: string
  accept: boolean
}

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
  /** 一緒に入れる案のまとまり（子を動かす子の並びの案と、その新しい文。ADR 0034） */
  group?: string
  /** 新しい文を関係で指す案の鍵（どれか1つを選ばないと入れられない。ADR 0040） */
  parents?: string[]
  /** 本文のリンクで指す新しい文の案の鍵（すべて選ばないと入れられない） */
  requires?: string[]
  status: 'checking' | 'ok' | 'error' | 'unknown'
  errors: string
  accept: boolean
}

/** 移す先の候補（ADR 0078）：対象の文 id を dest の子に移す */
export interface PlaceRow {
  key: string
  id: string
  dest: string
  reason: string
  /** 対象の文と移す先の文の本文（表示用） */
  text: string
  destText: string
  /** 移した（同じ対象のほかの候補は選べなくなる） */
  done?: boolean
}

export interface ResultState {
  title: string
  text: string
  busy: boolean
  /** 追加提案された Mathlib のモジュール（ADR 0113） */
  modules?: ModuleRow[]
  /** 書き換え案（output が edits のとき） */
  edits?: EditRow[]
  /** 案を入れると通らなくなる証明・ほかのエラー */
  broken?: string[]
  applied?: boolean
  /** Mathlib のモジュールを追加してワークスペースを読み直した（Undo で戻らないので表示を分ける） */
  appliedModules?: boolean
  /** 進み具合（やり直し中・適用中など） */
  note?: string
  /** 選んだ案を入れる前と後の、対象の下の木（子を足す・並べ替える案。ADR 0040） */
  compare?: (chosen: Edit[]) => { before: string; after: string }
  /** 移す先の候補（output が place のとき） */
  places?: PlaceRow[]
  /** 行に付ける HTML（output が html のとき。ADR 0092）。text は対象の文の本文（表示用） */
  view?: { id: string; html: string; text?: string; attached?: boolean }
}

export function Result(props: {
  result: ResultState
  onChange: (r: ResultState) => void
  onApply: () => void
  onClose: () => void
  /** 動いているものをやめる（ADR 0041） */
  onCancel: () => void
  /** 移す先の候補を選ぶ（ADR 0078） */
  onPlace: (p: PlaceRow) => void
  /** HTML を行に付ける（ADR 0092） */
  onAttach: () => void
  /** 対象の行にもう HTML が付いているか */
  hasView: (id: string) => boolean
  /** チップ表示用の文辞書（ADR 0134） */
  labelMap?: ReadonlyMap<string, string>
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  readable?: boolean
  onToggleReadable?: () => void
  onJump?: (id: string) => void
}) {
  const r = props.result
  const labelMap = props.labelMap
  const chipLabelMap = props.chipLabelMap
  const formalMap = props.formalMap
  const readable = props.readable ?? true
  const renderRich = (text: string) =>
    labelMap && labelMap.size ? (
      <LeanRichText
        text={text}
        labelMap={labelMap}
        chipLabelMap={chipLabelMap}
        formalMap={formalMap}
        readable={readable}
        onJump={props.onJump}
      />
    ) : (
      text
    )
  const rows = useRef<(HTMLDivElement | null)[]>([])
  const hasEdits = !!r.edits?.length
  const hasModules = !!r.modules?.length
  const hasProposals = hasEdits || hasModules
  const modLen = r.modules?.length ?? 0
  const checking = !!(r.edits?.some((e) => e.status === 'checking') || r.modules?.some((m) => m.status === 'checking'))
  const chosenEdits = r.edits?.filter((e) => e.accept) ?? []
  const chosenMods = r.modules?.filter((m) => m.accept) ?? []
  const chosenCount = chosenEdits.length + chosenMods.length
  // 案が出たら最初の案に焦点を置く（↑↓・Space・⌘Enter で操作できるように）
  const hasPlaces = !!r.places?.length
  useEffect(() => {
    if ((hasProposals || hasPlaces) && !r.busy) rows.current[0]?.focus()
  }, [hasProposals, hasPlaces, r.busy])
  const toggle = (i: number) => props.onChange({ ...r, edits: toggleRows(r.edits!, i) })
  const toggleModule = (i: number) =>
    props.onChange({
      ...r,
      modules: r.modules!.map((m, j) => (j === i && m.status !== 'unknown' ? { ...m, accept: !m.accept } : m)),
    })
  const usable = chosenEdits.filter((e) => e.status !== 'unknown').map((e) => e.edit)
  const cmp = hasEdits && r.compare && !checking ? r.compare(usable) : null

  return (
    <div className="report-backdrop" onMouseDown={() => props.onClose()}>
      <div
        className="report"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && chosenCount && !checking && !r.busy && !r.applied) {
            e.preventDefault()
            props.onApply()
          } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && r.view && !r.view.attached) {
            e.preventDefault()
            props.onAttach()
          }
        }}
      >
        <div className="report-head">
          <strong>{r.title}</strong>
          <span className="report-head-actions">
            {props.onToggleReadable && labelMap && labelMap.size > 0 && (hasEdits || !!r.broken?.length || !!r.text) && (
              <button
                type="button"
                className={`lean-mode-btn${readable ? ' on' : ''}`}
                title={T.leanEditor.readableToggleTitle}
                aria-pressed={readable}
                onClick={props.onToggleReadable}
              >
                {readable ? T.leanEditor.modeChips : T.leanEditor.modeRaw}
              </button>
            )}
            {hasProposals && !r.applied && (
              <button className="btn-primary" disabled={!chosenCount || checking || r.busy} onClick={props.onApply}>
                {T.result.apply(chosenCount)}
              </button>
            )}
            {r.view && !r.view.attached && (
              <button className="btn-primary" autoFocus onClick={props.onAttach}>
                {props.hasView(r.view.id) ? T.result.attachReplace : T.result.attach}
              </button>
            )}
            {!r.busy && r.text && <CopyButton text={r.text} className="btn-ghost" />}
            {r.busy && (
              <button className="btn-ghost" onClick={props.onCancel} title={T.result.discardTitle}>
                {T.result.discard}
              </button>
            )}
            <button className="btn-ghost" onClick={props.onClose} title={r.busy ? T.result.hideTitle : undefined}>
              {r.busy ? T.result.hide : T.common.close}
            </button>
          </span>
        </div>
        <div className="result-body">
          {hasProposals && (
            <div className="edits">
              <div className="muted">
                {r.applied
                  ? r.appliedModules
                    ? T.result.appliedModules
                    : T.result.applied
                  : r.note
                    ? r.note
                    : checking
                    ? T.result.checking
                    : hasEdits
                    ? T.result.editsHelp
                    : T.result.modulesHelp}
              </div>
              {hasModules && hasEdits && !r.applied && !r.note && !checking && <div className="muted">{T.result.modulesHelp}</div>}
              {hasModules &&
                r.modules!.map((m, i) => (
                  <div
                    key={`import:${m.module}`}
                    ref={(el) => void (rows.current[i] = el)}
                    tabIndex={0}
                    className={`edit-row module-row ${m.status}`}
                    onKeyDown={(ev) => {
                      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                        ev.preventDefault()
                        rows.current[i + (ev.key === 'ArrowDown' ? 1 : -1)]?.focus()
                      } else if (ev.key === ' ' && !r.applied && m.status !== 'unknown') {
                        ev.preventDefault()
                        toggleModule(i)
                      }
                    }}
                  >
                    <div className="edit-head">
                      <input type="checkbox" tabIndex={-1} checked={m.accept} disabled={r.applied || m.status === 'unknown'} onChange={() => toggleModule(i)} />
                      <span className="edit-kind">{T.result.addModule}</span>
                      <span className="edit-text mono">{m.module}</span>
                      <span className="edit-status">
                        {m.status === 'checking' ? T.result.statusChecking : m.status === 'ok' ? T.result.statusOk : m.status === 'error' ? T.result.statusError : T.result.statusUnknown}
                      </span>
                    </div>
                    {m.module === 'Mathlib' && <div className="muted module-note">{T.app.mathlibWhole}</div>}
                    {m.errors && (
                      <div className="error-box">
                        <pre className="edit-errors error-text">{renderRich(m.errors)}</pre>
                        <CopyButton text={m.errors} className="copy-mini" />
                      </div>
                    )}
                  </div>
                ))}
              {cmp && cmp.before !== cmp.after && (
                <div className="edit-compare">
                  <div>
                    <div className="muted">{T.result.before}</div>
                    <pre>{cmp.before}</pre>
                  </div>
                  <div>
                    <div className="muted">{r.applied ? T.result.afterApplied : T.result.after}</div>
                    <pre>{cmp.after}</pre>
                  </div>
                </div>
              )}
              {hasEdits &&
                r.edits!.map((e, i) => (
                  <div
                    key={e.key}
                    ref={(el) => void (rows.current[modLen + i] = el)}
                    tabIndex={0}
                    className={`edit-row ${e.status}`}
                    onKeyDown={(ev) => {
                      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                        ev.preventDefault()
                        rows.current[modLen + i + (ev.key === 'ArrowDown' ? 1 : -1)]?.focus()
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
                        {e.status === 'checking' ? T.result.statusChecking : e.status === 'ok' ? T.result.statusOk : e.status === 'error' ? T.result.statusError : T.result.statusUnknown}
                      </span>
                    </div>
                    {(() => {
                      const isLeanEdit = e.edit.kind === 'formal' || e.edit.kind === 'proof' || e.edit.kind === 'groupProof'
                      return (
                        <>
                          <pre className="edit-old">{e.old !== null ? (isLeanEdit ? renderRich(e.old) : e.old) : e.oldEmpty}</pre>
                          <pre className="edit-new">{isLeanEdit ? renderRich(e.next) : e.next}</pre>
                        </>
                      )
                    })()}
                    {e.errors && (
                      <div className="error-box">
                        <pre className="edit-errors error-text">{renderRich(e.errors)}</pre>
                        <CopyButton text={e.errors} className="copy-mini" />
                      </div>
                    )}
                  </div>
                ))}
              {!!r.broken?.length && (
                <div className="edit-broken">
                  <div className="error-box">
                    <div className="error-text">{T.result.combined}</div>
                    <CopyButton text={r.broken.join('\n')} className="copy-mini" />
                  </div>
                  {r.broken.map((b, i) => (
                    <pre key={i}>{renderRich(b)}</pre>
                  ))}
                </div>
              )}
            </div>
          )}
          {hasPlaces && (
            <div className="edits">
              <div className="muted">{T.result.placesHelp}</div>
              {r.places!.map((p, i) => {
                const moved = r.places!.some((x) => x.id === p.id && x.done)
                return (
                  <div
                    key={p.key}
                    ref={(el) => void (rows.current[i] = el)}
                    tabIndex={0}
                    className={`edit-row place-row${p.done ? ' ok' : ''}${moved && !p.done ? ' unknown' : ''}`}
                    onKeyDown={(ev) => {
                      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                        ev.preventDefault()
                        rows.current[i + (ev.key === 'ArrowDown' ? 1 : -1)]?.focus()
                      } else if (ev.key === 'Enter' && !moved) {
                        ev.preventDefault()
                        props.onPlace(p)
                      }
                    }}
                  >
                    <div className="edit-head">
                      <span className="edit-kind">{T.common.quote(p.text.length > 30 ? p.text.slice(0, 30) + '…' : p.text)}</span>
                      <span className="edit-text">→ {p.destText}</span>
                      <span className="edit-status">
                        {p.done ? (
                          T.result.placed
                        ) : (
                          <button className="link" disabled={moved} onClick={() => props.onPlace(p)}>
                            {T.result.placeHere}
                          </button>
                        )}
                      </span>
                    </div>
                    {p.reason && <div className="muted">{p.reason}</div>}
                  </div>
                )
              })}
            </div>
          )}
          {r.view && (
            <div className="edits">
              <div className="muted">{r.view.attached ? T.result.attached : T.result.viewHelp(r.view.text ?? r.view.id)}</div>
              <ViewPreview html={r.view.html} title={r.title} />
            </div>
          )}
          {r.text && <pre className="result-prose">{renderRich(r.text)}</pre>}
        </div>
      </div>
    </div>
  )
}
