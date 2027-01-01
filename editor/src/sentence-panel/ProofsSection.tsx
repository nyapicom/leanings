// 右パネルの「前提の組と証明」節：組ごとの証明カード・前提 0 証明・新規下書き・典型性の仮定追加。
import { useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { T } from '../i18n/index.ts'
import { emptySentence, exceptionRefs, newId, proofKey, type Outline, type Sentence, type SentenceJson } from '../model.ts'
import { addSentence, dropUnusedPremises, get, removeRel, update } from '../ops.ts'
import { store } from '../store.ts'
import { usedForGroup } from '../leanResult.ts'
import { hintHere, pullTexts } from '../editor/index.ts'
import { applyEmptyProofEdit, applyGroupProofEdit, extractHypPremises, hypNameFor } from '../leanDisplay.ts'
import type { ExtraDiagWithSource } from '../hooks/useWorkspace.ts'
import { LeanCodeEditor, type LeanCodeEditorHandle, type LeanRichContext } from '../LeanCodeEditor.tsx'
import { LeanErrorBox } from '../components/LeanErrorBox.tsx'
import { isIme } from '../util.ts'
import { localDiagsFor, lspPropsFor, type LeanQueryHandlers, type OutlineCommitFn } from './types.ts'

export function ProofsSection(
  props: LeanRichContext &
    LeanQueryHandlers & {
      editor: Editor
      outline: Outline
      sel: Sentence
      docSentenceMap: ReadonlyMap<string, SentenceJson>
      usedMap: ReadonlyMap<string, string[]>
      established: Set<string>
      formalPropIds: readonly string[]
      extraErrors: Record<string, string>
      extraDiags?: Record<string, ExtraDiagWithSource[]>
      checking: boolean
      checkSeq?: number
      label: (id: string) => string
      commitRel: OutlineCommitFn
      onAddPremise: (conclusionId: string, group: number) => void
      onFixLeanError?: () => void
      backToEditor: (el?: EventTarget | null) => void
    },
) {
  const {
    editor,
    outline: o,
    sel,
    docSentenceMap,
    usedMap,
    established,
    formalPropIds,
    extraErrors,
    extraDiags,
    checking,
    checkSeq,
    label,
    commitRel,
    onAddPremise,
    onFixLeanError,
    backToEditor,
    labelMap,
    chipLabelMap,
    formalMap,
    readable,
    onJump,
  } = props

  /** 「証明を追加」で開いた空の証明枠（前提なし証明がまだない文用） */
  const [showEmptyFor, setShowEmptyFor] = useState<string | null>(null)
  /** 前提なし証明が既にある文で「証明を追加」を押したときの下書き枠（ADR 0123） */
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null)
  /** 典型性の仮定を追加するミニ入力欄（ADR 0076・0131） */
  const [normalPrompt, setNormalPrompt] = useState<{ groupIdx: number; targetId: string; subj: string } | null>(null)
  /** 空の証明枠が h_ID 参照で組へ昇格した直後にフォーカスを引き継ぐ先 */
  const promotedFocusRef = useRef<{ sentenceId: string; groupIdx: number; offset: number } | null>(null)
  const emptyEditorRef = useRef<LeanCodeEditorHandle | null>(null)
  const groupEditorRefs = useRef(new Map<number, LeanCodeEditorHandle>())

  const formalOf = (id: string) => !!get(o, id)?.formal?.trim()
  const proofsOf = (id: string) => docSentenceMap.get(id)?.proofs ?? []
  const unestablished = (premises: string[]) => premises.filter((p) => !established.has(p))

  const groupStatus = (group: string[]) => {
    const key = proofKey(group)
    const err = extraErrors[`proof:${sel.id}|${key}`]
    const p = proofsOf(sel.id).find((p) => p.premises.length > 0 && proofKey(p.premises) === key)
    const u = usedForGroup(usedMap, sel.id, group)
    const unused = u ? group.filter((x) => !u.includes(x)) : []
    const proved = !!p?.done && !err
    return { err, done: proved && unused.length === 0, hasUnused: proved && unused.length > 0, unused, used: u }
  }

  const emptyStatus = (() => {
    const err = extraErrors[`proof:${sel.id}|`]
    const p = proofsOf(sel.id).find((p) => p.premises.length === 0)
    return { err, done: !!p?.done && !err }
  })()

  const isDef = store.definitions.has(sel.id)
  const isFormalProp = !!sel.formal?.trim() && !isDef
  const hasEmptyProof = !!sel.proof?.trim()
  const showEmptyBox = hasEmptyProof || showEmptyFor === sel.id || (sel.froms.length === 0 && isFormalProp)
  const showDraftBox = isFormalProp && hasEmptyProof && draft?.id === sel.id
  const canAddProof = isFormalProp && (!showEmptyBox || (hasEmptyProof && !showDraftBox))

  /** 典型的な文 targetId について「subj は targetId の例外でない」文を作り、組 groupIdx に追加する（ADR 0076・0131） */
  const addNormalityAssumption = (groupIdx: number, targetId: string, subjRaw: string) => {
    const subj = subjRaw.trim()
    if (!subj) return
    const nid = newId()
    const created: Sentence = {
      ...emptySentence(nid, T.panel.addNormalText(subj, targetId)),
      formal: `¬ 例外 ${targetId} ${subj}`,
    }
    commitRel((curOutline) => {
      const withNew = addSentence(curOutline, created, sel.id)
      return update(withNew, sel.id, (s) => {
        const g = s.froms[groupIdx]
        if (g && !g.includes(nid)) g.push(nid)
      })
    })
    setNormalPrompt(null)
  }

  const richProps: LeanRichContext = { labelMap, chipLabelMap, formalMap, readable, onJump }

  return (
    <div className="panel-group">
      <div className="froms">
        <div className="sub" title={T.panel.premisesTitle}>{T.panel.premises}</div>
        {sel.froms.map((g, gi) => {
          const key = proofKey(g)
          const st = groupStatus(g)
          const unformal = [...g, sel.id].filter((x) => !formalOf(x))
          const proofText = sel.proofs[key] ?? ''
          const autoFocusOffset =
            promotedFocusRef.current?.sentenceId === sel.id && promotedFocusRef.current.groupIdx === gi
              ? promotedFocusRef.current.offset
              : null
          if (autoFocusOffset !== null) promotedFocusRef.current = null
          const typicalInGroup = g.filter((f) => {
            const fs = get(o, f)
            return fs?.formal ? exceptionRefs(fs.formal).some((r) => r.id === f) : false
          })
          const activeNormal = normalPrompt?.groupIdx === gi
          const showGroupEditor = isFormalProp && (unformal.length === 0 || !!proofText.trim())
          const groupDiags = showGroupEditor ? localDiagsFor(extraDiags, `proof:${sel.id}|${key}`, proofText) : []
          const firstErr = groupDiags.find((d) => d.severity === 1)

          return (
            <div key={gi} className="group">
              <div className="group-head">
                <span>{T.panel.group(gi + 1)}</span>
                <span className={st.done ? 'proved' : 'muted'}>
                  {st.done
                    ? unestablished(g).length
                      ? T.panel.groupProvedConditional
                      : T.panel.groupProved
                    : st.hasUnused
                      ? T.panel.groupUnused
                      : proofText.trim()
                        ? T.panel.groupDraft
                        : T.panel.groupAccepted}
                </span>
              </div>
              {st.unused.length > 0 && (
                <div className="muted">
                  {T.panel.unused(st.unused.map(label).join(T.common.sep))}{' '}
                  <button
                    title={T.panel.dropUnusedTitle}
                    onClick={(e) => {
                      const used = st.used!
                      commitRel((curOutline) => dropUnusedPremises(curOutline, sel.id, used, key))
                      backToEditor(e.currentTarget)
                    }}
                  >
                    {T.panel.dropUnused}
                  </button>
                </div>
              )}
              <div className="premise-pills">
                {g.map((f) => {
                  const fFormal = formalMap?.get(f)
                  const canInsert = isFormalProp && (unformal.length === 0 || !!proofText.trim()) && formalOf(f)
                  const hName = hypNameFor(f)
                  return (
                    <span
                      key={f}
                      className={`premise-pill${!formalOf(f) ? ' unformal' : ''}`}
                      title={T.panel.premisePillTitle(label(f), f, fFormal)}
                    >
                      <button className="pill-label" onClick={() => onJump?.(f)}>
                        {label(f)}
                      </button>
                      {canInsert && (
                        <button
                          type="button"
                          className="pill-insert"
                          title={T.panel.insertHypTitle(hName, fFormal)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => groupEditorRefs.current.get(gi)?.insertAtCursor(hName)}
                        >
                          ↳
                        </button>
                      )}
                      <button
                        className="pill-x"
                        title={T.editor.basisRemove}
                        onClick={(e) => {
                          commitRel((curOutline) => removeRel(curOutline, sel.id, { kind: 'premise', group: gi }, f))
                          backToEditor(e.currentTarget)
                        }}
                      >
                        ×
                      </button>
                    </span>
                  )
                })}
                <button className="premise-pill add" title={T.panel.addToGroup} onClick={() => onAddPremise(sel.id, gi)}>
                  +
                </button>
              </div>
              {typicalInGroup.length > 0 && (
                <div className="normal-add-row">
                  {!activeNormal ? (
                    typicalInGroup.map((tId) => (
                      <button
                        key={tId}
                        className="lean-mode-btn"
                        onClick={() => setNormalPrompt({ groupIdx: gi, targetId: tId, subj: '' })}
                      >
                        {T.panel.addNormalBtn}
                        {typicalInGroup.length > 1 ? ` (${label(tId)})` : ''}
                      </button>
                    ))
                  ) : (
                    <div className="normal-add-form">
                      <input
                        autoFocus
                        placeholder={T.panel.addNormalPlaceholder}
                        value={normalPrompt.subj}
                        onChange={(e) => setNormalPrompt({ ...normalPrompt, subj: e.target.value })}
                        onKeyDown={(e) => {
                          if (isIme(e)) return
                          if (e.key === 'Enter') addNormalityAssumption(gi, normalPrompt.targetId, normalPrompt.subj)
                          else if (e.key === 'Escape') setNormalPrompt(null)
                        }}
                      />
                      <button
                        className="btn-primary"
                        disabled={!normalPrompt.subj.trim()}
                        onClick={() => addNormalityAssumption(gi, normalPrompt.targetId, normalPrompt.subj)}
                      >
                        {T.panel.addNormalConfirm}
                      </button>
                      <button onClick={() => setNormalPrompt(null)}>×</button>
                    </div>
                  )}
                </div>
              )}
              {showGroupEditor ? (
                <>
                  <LeanCodeEditor
                    ref={(h) => {
                      if (h) groupEditorRefs.current.set(gi, h)
                      else groupEditorRefs.current.delete(gi)
                    }}
                    value={proofText}
                    placeholder={T.panel.groupProofPlaceholder}
                    {...richProps}
                    checking={checking}
                    premises={g}
                    formalPropIds={formalPropIds}
                    isProof
                    autoFocusOffset={autoFocusOffset}
                    checkSeq={checkSeq}
                    diagnostics={groupDiags}
                    {...lspPropsFor(props, sel.id, 'proof', g)}
                    onChange={(next) => {
                      let added = false
                      pullTexts(editor)
                      const updated = update(store.outline, sel.id, (s) => {
                        const r = applyGroupProofEdit(s, gi, next, store.outline, store.definitions)
                        added = r.added.length > 0
                      })
                      store.commit(updated, { hint: hintHere(editor), render: added })
                    }}
                  />
                  {unformal.length > 0 && (
                    <div className="muted">{T.panel.groupUnformal(unformal.map(label).join(T.common.sep))}</div>
                  )}
                  {st.err && (
                    <LeanErrorBox
                      error={st.err}
                      checking={checking}
                      {...richProps}
                      onJumpToError={firstErr ? () => groupEditorRefs.current.get(gi)?.focusOffset(firstErr.from) : undefined}
                      onFixLeanError={onFixLeanError}
                      backToEditor={backToEditor}
                    />
                  )}
                </>
              ) : proofText.trim() || formalOf(sel.id) ? (
                <div className="muted">{T.panel.groupUnformal(unformal.map(label).join(T.common.sep))}</div>
              ) : null}
            </div>
          )
        })}
        {showEmptyBox && (
          <div className="group">
            <div className="group-head">
              <span>{T.panel.emptyGroup}</span>
              <span className={emptyStatus.done ? 'proved' : 'muted'}>
                {emptyStatus.done ? T.panel.groupProved : hasEmptyProof ? T.panel.groupDraft : T.panel.emptyUnproved}
                {sel.froms.length > 0 && !hasEmptyProof && (
                  <>
                    {' '}
                    <button onClick={() => setShowEmptyFor(null)}>×</button>
                  </>
                )}
              </span>
            </div>
            {isFormalProp ? (
              <>
                <div className="premise-pills">
                  <span className="premise-hint">{T.panel.emptyPremiseHint}</span>
                  <button
                    className="premise-pill add"
                    title={T.panel.addPremise}
                    onClick={() => {
                      setShowEmptyFor(null)
                      onAddPremise(sel.id, sel.froms.length)
                    }}
                  >
                    +
                  </button>
                </div>
                {(() => {
                  const emptyDiags = localDiagsFor(extraDiags, `proof:${sel.id}|`, sel.proof ?? '')
                  const firstEmptyErr = emptyDiags.find((d) => d.severity === 1)
                  return (
                    <>
                      <LeanCodeEditor
                        ref={emptyEditorRef}
                        value={sel.proof ?? ''}
                        placeholder={T.panel.emptyProofPlaceholder}
                        {...richProps}
                        checking={checking}
                        formalPropIds={formalPropIds}
                        isProof
                        autoFocusOffset={showEmptyFor === sel.id && !hasEmptyProof ? 0 : null}
                        checkSeq={checkSeq}
                        diagnostics={emptyDiags}
                        {...lspPropsFor(props, sel.id, 'proof', [])}
                        onChange={(next, head) => {
                          let promoted: number | null = null
                          pullTexts(editor)
                          const updated = update(store.outline, sel.id, (s) => {
                            const r = applyEmptyProofEdit(s, next, store.outline, store.definitions)
                            promoted = r.groupIndex
                          })
                          if (promoted !== null) {
                            promotedFocusRef.current = { sentenceId: sel.id, groupIdx: promoted, offset: head }
                            setShowEmptyFor(null)
                          }
                          store.commit(updated, { hint: hintHere(editor), render: promoted !== null })
                        }}
                      />
                      {emptyStatus.err && (
                        <LeanErrorBox
                          error={emptyStatus.err}
                          checking={checking}
                          {...richProps}
                          onJumpToError={firstEmptyErr ? () => emptyEditorRef.current?.focusOffset(firstEmptyErr.from) : undefined}
                          onFixLeanError={onFixLeanError}
                          backToEditor={backToEditor}
                        />
                      )}
                    </>
                  )
                })()}
              </>
            ) : (
              <div className="muted">{T.panel.formalizeFirst}</div>
            )}
          </div>
        )}
        {showDraftBox && (
          <div className="group">
            <div className="group-head">
              <span>{T.panel.newProof}</span>
              <button onClick={() => setDraft(null)}>×</button>
            </div>
            <div className="premise-pills">
              <span className="premise-hint">{T.panel.draftPremiseHint}</span>
              <button
                className="premise-pill add"
                title={T.panel.addPremise}
                onClick={() => {
                  setDraft(null)
                  onAddPremise(sel.id, sel.froms.length)
                }}
              >
                +
              </button>
            </div>
            <LeanCodeEditor
              value={draft.text}
              placeholder={T.panel.groupProofPlaceholder}
              {...richProps}
              formalPropIds={formalPropIds}
              isProof
              autoFocusOffset={0}
              onChange={(next, head) => {
                const hyps = extractHypPremises(next, store.outline, sel.id, store.definitions)
                if (!hyps.length) return setDraft({ id: sel.id, text: next })
                let groupIdx = 0
                pullTexts(editor)
                const updated = update(store.outline, sel.id, (s) => {
                  const key = proofKey(hyps)
                  const existing = s.froms.findIndex((g) => proofKey(g) === key)
                  if (existing >= 0) groupIdx = existing
                  else {
                    groupIdx = s.froms.length
                    s.froms.push(hyps)
                  }
                  s.proofs[key] = next
                })
                promotedFocusRef.current = { sentenceId: sel.id, groupIdx, offset: head }
                setDraft(null)
                store.commit(updated, { hint: hintHere(editor), render: true })
              }}
            />
          </div>
        )}
        {isFormalProp ? (
          canAddProof && (
            <button
              className="panel-pick"
              onClick={() => {
                if (!showEmptyBox) setShowEmptyFor(sel.id)
                else setDraft({ id: sel.id, text: '' })
              }}
            >
              {T.panel.addProof}
            </button>
          )
        ) : (
          <button className="panel-pick" onClick={() => onAddPremise(sel.id, sel.froms.length)}>
            {sel.froms.length ? T.panel.addGroup : T.panel.addPremise}
          </button>
        )}
      </div>
    </div>
  )
}
