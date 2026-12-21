// 2 ペイン分割の参照ペイン（ADR 0124）。
// 単一の Outline を共有しつつ、メインペインとは独立したズーム先・折りたたみ・支え展開・スクロールを持つ。
import { useMemo } from 'react'
import { T } from './i18n/index.ts'
import { layout, provedEquiv, type Occ, type Refs } from './layout.ts'
import {
  establishedOf,
  isTypical,
  parsePieces,
  proofKey,
  relationOf,
  type DocJson,
  type Outline,
  type Sentence,
} from './model.ts'
import { get } from './ops.ts'
import { provedGroups } from './leanResult.ts'
import { foldedLabel, labelOf } from './editor/view.ts'
import { inkOffset } from './editor/marks.ts'
import { hideUrlPreview, openExternalUrl, scheduleHideUrlPreview, showUrlPreview, urlHost } from './urls.ts'
import type { RefPaneState } from './splitPane.ts'

export interface ReferencePaneProps {
  outline: Outline
  workspaceName: string
  refs: Refs
  definitions: ReadonlySet<string>
  doc: DocJson | null
  mainSelectedId: string | null
  state: RefPaneState
  onZoom: (id: string | null) => void
  onToggleOpen: (key: string) => void
  onToggleSupports: (key: string) => void
  onToggleCollapse: (key: string) => void
  onPickFocus: () => void
  onSwapFocus: () => void
  onJumpMain: (id: string) => void
  onInsertLink: (id: string) => void
  onAddPremise?: (premiseId: string) => void
  onClose: () => void
}

const short = (t: string, max: number) => (t.length > max ? t.slice(0, max) + '…' : t)

function hasSupport(s: Sentence): boolean {
  return s.froms.some((g) => g.length > 0) || s.items.some((it) => it.kind === '+')
}

export function ReferencePane({
  outline,
  workspaceName,
  refs,
  definitions,
  doc,
  mainSelectedId,
  state,
  onZoom,
  onToggleOpen,
  onToggleSupports,
  onToggleCollapse,
  onPickFocus,
  onSwapFocus,
  onJumpMain,
  onInsertLink,
  onAddPremise,
  onClose,
}: ReferencePaneProps) {
  const lay = useMemo(
    () => layout(outline, undefined, state.open, state.shown, state.focus, refs, state.collapsed),
    [outline, state.open, state.shown, state.focus, refs, state.collapsed],
  )

  const { done, established, equivDone } = useMemo(() => {
    const d = new Set(doc ? provedGroups(doc) : [])
    const est = doc ? establishedOf(doc) : new Set<string>()
    return { done: d, established: est, equivDone: provedEquiv(lay.equiv, d) }
  }, [doc, lay.equiv])

  const label = (id: string) => labelOf(outline, id) || id

  const renderText = (s: Sentence) => {
    const pieces = parsePieces(s.text)
    if (!pieces.length) return <span className="muted">{T.common.emptyShort}</span>
    return pieces.map((p, i) =>
      p.kind === 'str' ? (
        <span key={i}>{p.text}</span>
      ) : (
        <span
          key={i}
          className="lean-link"
          data-link={p.target}
          title={get(outline, p.target)?.url ? undefined : T.split.zoomLink}
          onMouseEnter={(e) => {
            const target = get(outline, p.target)
            if (target?.url) showUrlPreview(e.currentTarget, target.url, e.currentTarget.textContent ?? '')
          }}
          onMouseLeave={() => scheduleHideUrlPreview()}
          onClick={(e) => {
            e.stopPropagation()
            if (get(outline, p.target)) onZoom(p.target)
          }}
        >
          {p.alias || labelOf(outline, p.target) || p.target}
        </span>
      ),
    )
  }

  const renderOcc = (occ: Occ) => {
    const s = get(outline, occ.id)
    if (!s) return null
    const decl = relationOf(outline, occ.rel.kind)
    const isEst = established.has(s.id)
    const isProvedGroup = !!occ.gkey && done.has(occ.gkey)
    const isFollowsProved =
      !isEst && !s.claimed && (s.froms.some((g) => done.has(`${s.id}|${proofKey(g)}`)) || (s.proof !== null && done.has(`${s.id}|`)))
    const isDef = definitions.has(s.id)
    const isUnsupported = s.claimed && !isEst && !hasSupport(s)
    const folded = occ.folded ? foldedLabel(occ.folded) : null
    const collapsedRepeat = occ.hasChildren && !occ.expanded
    const symbol = decl?.symbol ?? (occ.rel.kind === 'def' ? T.editor.defMark : undefined)
    const classes: string[] = ['ref-item']
    if (isEst) classes.push('established')
    if (isFollowsProved) classes.push('follows-proved')
    if (isProvedGroup) classes.push('proved')
    if (occ.rel.kind === '⇔' && equivDone.has(s.id)) classes.push('equiv-proved')
    if (mainSelectedId === s.id) classes.push('ref-main-selected')

    const canAddPremise = !!onAddPremise && !!mainSelectedId && mainSelectedId !== s.id

    return (
      <li
        key={occ.key}
        className={classes.join(' ')}
        data-rel={occ.rel.kind}
        data-gstart={occ.gstart ? 'true' : undefined}
        data-gend={occ.gend ? 'true' : undefined}
        data-opened={occ.opened ? 'true' : undefined}
        data-claimed={s.claimed ? 'true' : undefined}
        data-unsupported={isUnsupported ? 'true' : undefined}
        data-formal={s.formal !== null ? 'true' : undefined}
        data-definition={isDef ? 'true' : undefined}
        data-typical={isTypical(s) ? 'true' : undefined}
        data-symbol={symbol}
        data-rel-style={decl?.style}
        style={symbol && occ.rel.kind !== 'def' ? ({ '--symbol-dy': inkOffset(symbol) } as React.CSSProperties) : undefined}
      >
        <p className="ref-row">
          <span className="ref-row-text">{renderText(s)}</span>
          {isTypical(s) && <span className="row-badge typical">{T.editor.typical}</span>}
          {s.url && (
            <span
              className="row-badge url-badge"
              onMouseEnter={(e) => showUrlPreview(e.currentTarget, s.url!, label(s.id))}
              onMouseLeave={() => scheduleHideUrlPreview()}
              onMouseDown={(e) => {
                if (e.button !== 0) return
                e.preventDefault()
                e.stopPropagation()
                hideUrlPreview()
                openExternalUrl(s.url!)
              }}
            >
              {`${urlHost(s.url)} ↗`}
            </span>
          )}
          {(collapsedRepeat || occ.opened) && (
            <span
              className={`fold-mark${occ.opened ? ' opened' : ''}`}
              title={occ.opened ? T.editor.fold : T.editor.openHere}
              onClick={() => onToggleOpen(occ.key)}
            >
              {occ.opened ? ' ▴' : ' ⋯'}
            </span>
          )}
          {occ.userCollapsed && !!occ.foldedChildren && (
            <span
              className="fold-mark user-collapsed"
              title={T.editor.expandChildren}
              onClick={() => onToggleCollapse(occ.key)}
            >
              {` ▸${occ.foldedChildren}`}
            </span>
          )}
          {folded && (
            <span
              className={`fold-mark supports${folded === '▸' ? ' generic' : ''}`}
              title={folded === '▸' ? T.editor.showDefs : T.editor.showSupports}
              onClick={() => onToggleSupports(occ.key)}
            >
              {' '}
              {folded}
            </span>
          )}
          {occ.supportsShown ? (
            <span
              className="fold-mark supports-shown"
              title={T.editor.foldSupports}
              onClick={() => onToggleSupports(occ.key)}
            >
              {' ▴'}
            </span>
          ) : (
            occ.canCollapse &&
            !occ.userCollapsed && (
              <span
                className="fold-mark supports-shown"
                title={T.editor.collapseChildren}
                onClick={() => onToggleCollapse(occ.key)}
              >
                {' ▴'}
              </span>
            )
          )}
          <span className="ref-row-actions">
            <button type="button" className="ref-act" title={T.split.zoomHere} onClick={() => onZoom(s.id)}>
              ⌖
            </button>
            <button type="button" className="ref-act" title={T.split.jumpMain} onClick={() => onJumpMain(s.id)}>
              ↗
            </button>
            <button type="button" className="ref-act" title={T.split.insertLink} onClick={() => onInsertLink(s.id)}>
              [[]]
            </button>
            {canAddPremise && (
              <button type="button" className="ref-act" title={T.split.addAsPremise} onClick={() => onAddPremise(s.id)}>
                +∵
              </button>
            )}
          </span>
        </p>
        {occ.children.length > 0 && <ul>{occ.children.map(renderOcc)}</ul>}
      </li>
    )
  }

  return (
    <section className="ref-pane" aria-label={T.split.paneLabel}>
      <div className="ref-pane-head">
        <div className="ref-crumbs">
          <span className="ref-badge">{T.split.badge}</span>
          {state.focus ? (
            <>
              <button type="button" className="link" onClick={() => onZoom(null)} title={T.split.showAll}>
                {workspaceName || T.app.whole}
              </button>
              {state.trail.map((a) => (
                <span key={a}>
                  <span className="sep">›</span>
                  <button type="button" className="link" onClick={() => onZoom(a)}>
                    {short(label(a), 18)}
                  </button>
                </span>
              ))}
              <span className="sep">›</span>
              <span className="here">{short(label(state.focus), 22)}</span>
            </>
          ) : (
            <span className="here">{workspaceName || T.app.whole}</span>
          )}
        </div>
        <div className="ref-head-actions">
          <button type="button" className="btn-ghost ref-head-btn" onClick={onPickFocus} title={T.split.pickFocusTitle}>
            {T.split.pickFocus}
          </button>
          <button type="button" className="btn-ghost ref-head-btn" onClick={onSwapFocus} title={T.split.swapTitle}>
            ⇄
          </button>
          <button type="button" className="btn-ghost ref-head-btn" onClick={onClose} title={T.split.closeTitle} aria-label={T.split.closeTitle}>
            ×
          </button>
        </div>
      </div>
      <div className={`ref-pane-body${state.focus ? ' zoomed' : ''}`}>
        <div className="editor ref-tree">
          {lay.roots.length > 0 ? (
            <ul>{lay.roots.map(renderOcc)}</ul>
          ) : (
            <div className="muted ref-empty">{T.common.empty}</div>
          )}
        </div>
      </div>
    </section>
  )
}
