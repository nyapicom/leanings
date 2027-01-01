// 右パネルの「関係の証明」節：反証（`-`）と意味述語付きカスタム関係の証明カード（ADR 0131）。
import { useRef } from 'react'
import { T } from '../i18n/index.ts'
import { relProofKey, type ItemKind, type Outline, type Relation, type RelProofJson, type Sentence } from '../model.ts'
import { get } from '../ops.ts'
import type { ExtraDiagWithSource } from '../hooks/useWorkspace.ts'
import { LeanCodeEditor, type LeanCodeEditorHandle, type LeanRichContext } from '../LeanCodeEditor.tsx'
import { LeanErrorBox } from '../components/LeanErrorBox.tsx'
import { localDiagsFor, lspPropsFor, type LeanQueryHandlers, type SentenceChangeFn } from './types.ts'

export interface ProvableRelItem {
  kind: ItemKind
  id: string
  rel?: Relation
}

export function RelProofsSection(
  props: LeanRichContext &
    LeanQueryHandlers & {
      outline: Outline
      sel: Sentence
      items: readonly ProvableRelItem[]
      relProofs: readonly RelProofJson[]
      established: Set<string>
      formalPropIds: readonly string[]
      extraErrors: Record<string, string>
      extraDiags?: Record<string, ExtraDiagWithSource[]>
      checking: boolean
      checkSeq?: number
      label: (id: string) => string
      change: SentenceChangeFn
      onFixLeanError?: () => void
      backToEditor: (el?: EventTarget | null) => void
    },
) {
  const {
    outline: o,
    sel,
    items,
    relProofs,
    established,
    formalPropIds,
    extraErrors,
    extraDiags,
    checking,
    checkSeq,
    label,
    change,
    onFixLeanError,
    backToEditor,
    labelMap,
    chipLabelMap,
    formalMap,
    readable,
    onJump,
  } = props

  const relEditorRefs = useRef(new Map<string, LeanCodeEditorHandle>())
  const formalOf = (id: string) => !!get(o, id)?.formal?.trim()
  const richProps: LeanRichContext = { labelMap, chipLabelMap, formalMap, readable, onJump }

  if (!items.length) return null

  return (
    <div className="panel-group">
      <div className="froms">
        <div className="sub" title={T.panel.relProofsTitle}>{T.panel.relProofs}</div>
        {items.map((it) => {
          const rk = relProofKey(it.kind, it.id)
          const diagKey = `rel:${sel.id}|${it.kind}|${it.id}`
          const err = extraErrors[diagKey]
          const rp = relProofs.find((x) => x.kind === it.kind && x.child === it.id)
          const done = !!rp?.done && !err
          const refutedHere = it.kind === '-' && done && established.has(it.id)
          const proofText = sel.relProofs?.[rk] ?? ''
          const unformal = [sel.id, it.id].filter((x) => !formalOf(x))
          const heading =
            it.kind === '-'
              ? T.panel.refuteProofLabel(label(it.id))
              : T.panel.customRelProofLabel(it.rel?.symbol ?? it.kind, it.rel?.label ?? it.kind, label(it.id))
          const canEdit = unformal.length === 0 || !!proofText.trim()
          const relDiags = canEdit ? localDiagsFor(extraDiags, diagKey, proofText) : []
          const firstRelErr = relDiags.find((d) => d.severity === 1)
          const goalLabel =
            it.kind === '-' ? T.panel.relGoalRefute : T.panel.relGoalCustom(it.rel?.meaning?.trim() ?? '')
          const skeleton = it.kind === '-' ? 'by\n  intro h\n  ' : 'by\n  '

          return (
            <div key={rk} className="group">
              <div className="group-head">
                <button className="link rel-proof-title" onClick={() => onJump?.(it.id)}>
                  {heading}
                </button>
                <span className={refutedHere ? 'refuted' : done ? 'proved' : 'muted'}>
                  {refutedHere
                    ? T.panel.refutedBadge
                    : done
                      ? T.panel.groupProved
                      : proofText.trim()
                        ? T.panel.groupDraft
                        : T.panel.emptyUnproved}
                </span>
              </div>
              {canEdit ? (
                <>
                  <div className="rel-proof-context">
                    <span className="muted rel-goal-hint">{goalLabel}</span>
                    {!proofText.trim() && (
                      <button
                        type="button"
                        className="lean-mode-btn"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => relEditorRefs.current.get(rk)?.insertAtCursor(skeleton)}
                      >
                        {T.panel.insertSkeleton}
                      </button>
                    )}
                    <button
                      type="button"
                      className="lean-mode-btn"
                      title={T.panel.insertTerm(label(it.id))}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => relEditorRefs.current.get(rk)?.insertAtCursor(it.id)}
                    >
                      ↳ {chipLabelMap?.get(it.id) ?? label(it.id)}
                    </button>
                  </div>
                  <LeanCodeEditor
                    ref={(h) => {
                      if (h) relEditorRefs.current.set(rk, h)
                      else relEditorRefs.current.delete(rk)
                    }}
                    value={proofText}
                    placeholder={T.panel.relProofPlaceholder}
                    {...richProps}
                    checking={checking}
                    formalPropIds={formalPropIds}
                    isProof
                    checkSeq={checkSeq}
                    diagnostics={relDiags}
                    {...lspPropsFor(props, sel.id, 'rel_proof', undefined, it.kind, it.id)}
                    onChange={(next) => {
                      change(
                        (s) => {
                          const nextMap = { ...(s.relProofs ?? {}) }
                          if (next.trim()) nextMap[rk] = next
                          else delete nextMap[rk]
                          s.relProofs = Object.keys(nextMap).length ? nextMap : undefined
                        },
                        { render: false },
                      )
                    }}
                  />
                  {unformal.length > 0 && (
                    <div className="muted">{T.panel.relProofUnformal(unformal.map(label).join(T.common.sep))}</div>
                  )}
                  {err && (
                    <LeanErrorBox
                      error={err}
                      checking={checking}
                      {...richProps}
                      onJumpToError={firstRelErr ? () => relEditorRefs.current.get(rk)?.focusOffset(firstRelErr.from) : undefined}
                      onFixLeanError={onFixLeanError}
                      backToEditor={backToEditor}
                    />
                  )}
                </>
              ) : (
                <div className="muted">{T.panel.relProofUnformal(unformal.map(label).join(T.common.sep))}</div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
