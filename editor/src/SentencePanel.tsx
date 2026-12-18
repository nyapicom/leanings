// 右の欄の「選択中の文」：主張、形式化、親との関係、出てくる場所、前提の組と証明（前提なしを含む）、乗っているもの、土台にしているもの。
import { useMemo, useRef, useState } from 'react'
import { T } from './i18n/index.ts'
import type { Editor } from '@tiptap/react'
import { allRelations, displayText, establishedOf, isTypical, normalityOf, proofKey, relationKind, type BuiltinKind, type DocJson, type ItemKind, type Outline, type Sentence } from './model.ts'
import type { StaleInfo } from './staleFormal.ts'
import { dropUnusedPremises, get, removeRel, update } from './ops.ts'
import { store } from './store.ts'
import { definedUsers, dependents, foundation } from './foundation.ts'
import { provedEquiv } from './layout.ts'
import { provedGroups, usedForGroup, usedOf } from './leanResult.ts'
import { highlightKey, hintHere, labelOf, pullTexts, setRelation, type Current } from './editor/index.ts'
import {
  applyEmptyProofEdit,
  applyGroupProofEdit,
  buildLabelMap,
  extractHypPremises,
  mapFileRangeToLocal,
  parseTryThis,
  type LocalDiagnostic,
} from './leanDisplay.ts'
import { LeanCodeEditor, LeanRichText, type LeanInfoResult } from './LeanCodeEditor.tsx'
import type { LspCompletionItem } from './lsp.ts'
import type { ExtraDiagWithSource, LeanDefinitionResult, LeanPosRequest } from './hooks/useWorkspace.ts'
import { recall, remember } from './util.ts'

/** 親との関係の選び方（ADR 0006〜0010） */
const relLabels: Record<'premise' | BuiltinKind, string> = T.panel.relLabels

export function SentencePanel(props: {
  editor: Editor
  cur: Current
  sel: Sentence
  outline: Outline
  /** 最後に Lean から受け取った結果 */
  doc: DocJson | null
  /** 形式化・証明のエラー（leanResult.ts の DocErrors.extra） */
  extraErrors: Record<string, string>
  /** 形式化・証明の全診断（エラー・警告・情報。ADR 0129） */
  extraDiags?: Record<string, ExtraDiagWithSource[]>
  /** 形式化後に本文や限定が変わった情報（ADR 0111） */
  stale?: StaleInfo
  /** 「誤訳を直す」をこの文に実行する */
  onFixFormal?: () => void
  /** 「合っている」として形式化のズレ印を消す */
  onKeepFormal?: () => void
  /** 前提を追加するピッカーを開く（組番号。組の数以上なら新しい組。ADR 0116・0121） */
  onAddPremise: (conclusionId: string, group: number) => void
  /** Lean のチェック完了連番（ゴール再取得のトリガ） */
  checkSeq?: number
  /** Lean のゴール状態・ホバー情報を問い合わせる（ADR 0122） */
  queryLeanInfo?: (req: LeanPosRequest) => Promise<LeanInfoResult>
  /** マウスホバー位置の型情報を問い合わせる（ADR 0129） */
  queryLeanHover?: (req: LeanPosRequest) => Promise<string | null>
  /** カーソル位置の LSP 補完候補を問い合わせる（ADR 0129） */
  queryLeanCompletion?: (req: LeanPosRequest) => Promise<LspCompletionItem[]>
  /** カーソル位置の定義先を問い合わせる（ADR 0129） */
  queryLeanDefinition?: (req: LeanPosRequest) => Promise<LeanDefinitionResult | null>
  /** 右の欄で操作した後、編集中の文へフォーカスを戻す */
  backToEditor: (el?: EventTarget | null) => void
}) {
  const {
    editor,
    cur,
    sel,
    outline: o,
    doc,
    extraErrors,
    extraDiags,
    stale,
    onFixFormal,
    onKeepFormal,
    onAddPremise,
    checkSeq,
    queryLeanInfo,
    queryLeanHover,
    queryLeanCompletion,
    queryLeanDefinition,
    backToEditor,
  } = props
  /** 「証明を追加」で開いた空の証明枠（前提なし証明がまだない文用） */
  const [showEmptyFor, setShowEmptyFor] = useState<string | null>(null)
  /** 前提なし証明が既にある文で「証明を追加」を押したときの下書き枠（ADR 0123） */
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null)
  /** 空の証明枠が h_ID 参照で組へ昇格した直後にフォーカスを引き継ぐ先 */
  const promotedFocusRef = useRef<{ sentenceId: string; groupIdx: number; offset: number } | null>(null)
  /** Lean の式・証明・エラーで s_ID / h_ID を本文チップに置換するか（ADR 0122） */
  const [readable, setReadableState] = useState(() => recall('leanReadable') !== 'raw')
  const toggleReadable = () => {
    setReadableState((v) => {
      const next = !v
      remember('leanReadable', next ? 'chips' : 'raw')
      return next
    })
  }
  const labelMap = useMemo(() => buildLabelMap(o), [o])
  const formalPropIds = useMemo(
    () =>
      o.sentences
        .filter((s) => s.id !== sel.id && !!s.formal?.trim() && !store.definitions.has(s.id))
        .map((s) => s.id),
    [o, sel.id],
  )
  const jumpTo = (id: string) => {
    store.jump({ id, end: true })
    editor.commands.focus()
  }
  const localDiagsFor = (key: string, localText: string): LocalDiagnostic[] => {
    const entries = extraDiags?.[key]
    if (!entries?.length) return []
    const out: LocalDiagnostic[] = []
    for (const e of entries) {
      const r = mapFileRangeToLocal(e.fileSource, e.extra, localText, e.range)
      if (!r) continue
      out.push({
        from: r.from,
        to: r.to,
        severity: e.severity,
        message: e.message,
        suggestions: parseTryThis(e.message),
      })
    }
    return out
  }
  const lspPropsFor = (kind: 'formal' | 'proof', premises?: string[]) => ({
    queryInfo: queryLeanInfo
      ? (localLine: number, localChar: number) => queryLeanInfo({ id: sel.id, kind, premises, localLine, localChar })
      : undefined,
    queryHover: queryLeanHover
      ? (localLine: number, localChar: number) => queryLeanHover({ id: sel.id, kind, premises, localLine, localChar })
      : undefined,
    queryCompletion: queryLeanCompletion
      ? (localLine: number, localChar: number) => queryLeanCompletion({ id: sel.id, kind, premises, localLine, localChar })
      : undefined,
    queryDefinition: queryLeanDefinition
      ? (localLine: number, localChar: number) => queryLeanDefinition({ id: sel.id, kind, premises, localLine, localChar })
      : undefined,
  })
  const label = (id: string) => labelOf(o, id) || id
  const formalOf = (id: string) => !!get(o, id)?.formal?.trim()
  const established = doc ? establishedOf(doc) : new Set<string>()
  /** 前提のうち、確立していない文（ADR 0020） */
  const unestablished = (premises: string[]) => premises.filter((p) => !established.has(p))
  const proofsOf = (id: string) => doc?.sentences.find((s) => s.id === id)?.proofs ?? []

  /** 文を変える（本文の入力を先にモデルへ写す） */
  const change = (f: (s: Sentence) => void, opts: { render?: boolean } = {}) => {
    pullTexts(editor)
    store.commit(update(store.outline, sel.id, f), { hint: hintHere(editor), render: opts.render ?? true })
  }
  /** 構造を変える（関係の付け外し） */
  const commitRel = (f: (o: Outline) => Outline, hint = hintHere(editor)) => {
    pullTexts(editor)
    store.commit(f(store.outline), { hint })
  }

  /** 親との関係を変える（行をまたいで選んでいれば選んだ行すべて。ADR 0032） */
  const setRel = (kind: 'premise' | ItemKind) => setRelation(editor, kind)

  /** この文が出てくる場所（親と関係）。逆向きにたどる */
  const places: { parent: string; sym: string }[] = []
  for (const s of o.sentences) {
    s.froms.forEach((g) => g.includes(sel.id) && places.push({ parent: s.id, sym: '∵' }))
    s.items.forEach((it) => it.id === sel.id && places.push({ parent: s.id, sym: it.kind === '-' ? '−' : it.kind }))
  }

  const usedMap = usedOf(doc)

  /** 組の証明（ADR 0011・0115）の状態 */
  const groupStatus = (group: string[]) => {
    const key = proofKey(group)
    const err = extraErrors[`proof:${sel.id}|${key}`]
    const p = proofsOf(sel.id).find((p) => p.premises.length > 0 && proofKey(p.premises) === key)
    const u = usedForGroup(usedMap, sel.id, group)
    const unused = u ? group.filter((x) => !u.includes(x)) : []
    const proved = !!p?.done && !err
    return { err, done: proved && unused.length === 0, hasUnused: proved && unused.length > 0, unused, used: u }
  }
  /** 前提 0 個の証明（無条件の定理。ADR 0115）の状態 */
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

  const relValue = cur.rel.kind === 'root' || cur.rel.kind === '⇔' || cur.rel.kind === 'def' ? null : cur.rel.kind
  const equiv = (store.layout.equiv.get(sel.id) ?? []).filter((x) => x !== sel.id)

  return (
    <>
      {(store.locked.get(sel.id) ?? store.locked.get('*')) && (
        <div className="error">{T.panel.locked(store.locked.get(sel.id) ?? store.locked.get('*')!)}</div>
      )}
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
        <span className="panel-id" title="ID">{sel.id}</span>
      </div>
      {established.has(sel.id) && <div className="proved badge">{T.panel.theorem}</div>}
      <div className="panel-group">
        <div className="formal">
          <div className="formal-head">
            <div className="sub" title={T.panel.formalTitle}>{T.panel.formal}{sel.formal?.trim() ? ' ✓' : ''}</div>
            <button
              className={`lean-mode-btn${readable ? ' on' : ''}`}
              title={T.leanEditor.readableToggleTitle}
              aria-pressed={readable}
              onClick={toggleReadable}
            >
              {readable ? T.leanEditor.modeChips : T.leanEditor.modeRaw}
            </button>
          </div>
          <LeanCodeEditor
            value={sel.formal ?? ''}
            placeholder={T.panel.formalPlaceholder}
            labelMap={labelMap}
            readable={readable}
            checkSeq={checkSeq}
            diagnostics={localDiagsFor(`formal:${sel.id}`, sel.formal ?? '')}
            {...lspPropsFor('formal')}
            onJump={jumpTo}
            onChange={(next) => {
              const had = !!sel.formal?.trim()
              const has = !!next.trim()
              change((s) => void (s.formal = next || null), { render: had !== has })
            }}
          />
          {extraErrors[`formal:${sel.id}`] && (
            <div className="error">
              <LeanRichText text={extraErrors[`formal:${sel.id}`]} labelMap={labelMap} readable={readable} onJump={jumpTo} />
            </div>
          )}
          {stale && (
            <div className="stale-box">
              <div>
                {stale.textChanged && stale.qualifiersChanged
                  ? T.panel.staleBoth(displayText(stale.prevText, label))
                  : stale.textChanged
                    ? T.panel.staleText(displayText(stale.prevText, label))
                    : T.panel.staleQualifiers}
              </div>
              <div className="stale-actions">
                {onFixFormal && (
                  <button
                    className="btn-primary"
                    onClick={(e) => {
                      onFixFormal()
                      backToEditor(e.target)
                    }}
                  >
                    {T.panel.staleFix}
                  </button>
                )}
                {onKeepFormal && (
                  <button
                    onClick={(e) => {
                      onKeepFormal()
                      backToEditor(e.target)
                    }}
                  >
                    {T.panel.staleKeep}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="panel-group">
        {cur.parent && relValue && (
          <div className="froms">
            <div className="sub" title={T.panel.parentTitle(label(cur.parent))}>{T.panel.relation}</div>
            <select
              value={relValue}
              onChange={(e) => {
                setRel(e.target.value as 'premise' | ItemKind)
                backToEditor(e.target)
              }}
            >
              {/* ⌥1〜⌥7 と同じ順：その他、組み込みの関係、順序、宣言した関係（ADR 0099・0109） */}
              <option value="•">{relLabels['•']}</option>
              {(Object.keys(relLabels) as ('premise' | ItemKind)[]).filter((k) => k !== '•').map((k) => (
                <option key={k} value={k}>
                  {relLabels[k as keyof typeof relLabels]}
                </option>
              ))}
              {allRelations(o).filter((r) => r.name === 'order').map((r) => (
                <option key={r.name} value={relationKind(r.name)}>
                  {`${r.symbol} ${r.label}`}
                </option>
              ))}
              {allRelations(o).filter((r) => r.name !== 'order').map((r) => (
                <option key={r.name} value={relationKind(r.name)}>
                  {`${r.symbol} ${r.label}`}
                </option>
              ))}
            </select>
          </div>
        )}
        {equiv.length > 0 && (
          <div className="froms">
            <div className="sub" title={T.panel.equivTitle}>
              {T.panel.equiv}
            </div>
            {equiv.map((x) => (
              <button
                key={x}
                className="from place"
                onClick={() => {
                  store.jump({ id: x, offset: 0 })
                  editor.commands.focus()
                }}
              >
                {label(x)}
              </button>
            ))}
            {provedEquiv(store.layout.equiv, new Set(doc ? provedGroups(doc) : [])).has(sel.id) ? (
              <div className="proved">
                {T.panel.equivProved(established.has(sel.id))}
              </div>
            ) : (
              <div className="muted">{T.panel.equivWritten}</div>
            )}
          </div>
        )}
        <div className="froms">
          <div className="sub">{T.panel.places}</div>
          {places.length === 0 && <div className="muted">{T.panel.root}</div>}
          {places.map((pl, i) => (
            <button
              key={i}
              className="from place"
              onClick={() => {
                store.jump({ id: sel.id, parent: pl.parent, offset: 0 })
                editor.commands.focus()
              }}
            >
              {T.panel.placeOf(label(pl.parent), pl.sym)}
            </button>
          ))}
        </div>
      </div>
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
                        commitRel((o) => dropUnusedPremises(o, sel.id, used, key))
                        backToEditor(e.currentTarget)
                      }}
                    >
                      {T.panel.dropUnused}
                    </button>
                  </div>
                )}
                <div className="premise-pills">
                  {g.map((f) => (
                    <span key={f} className={`premise-pill${!formalOf(f) ? ' unformal' : ''}`} title={`${label(f)} (${f})`}>
                      <button className="pill-label" onClick={() => jumpTo(f)}>
                        {label(f)}
                      </button>
                      <button
                        className="pill-x"
                        title={T.editor.basisRemove}
                        onClick={(e) => {
                          commitRel((o) => removeRel(o, sel.id, { kind: 'premise', group: gi }, f))
                          backToEditor(e.currentTarget)
                        }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <button
                    className="premise-pill add"
                    title={T.panel.addToGroup}
                    onClick={() => onAddPremise(sel.id, gi)}
                  >
                    +
                  </button>
                </div>
                {isFormalProp && (unformal.length === 0 || proofText.trim()) ? (
                  <>
                    <LeanCodeEditor
                      value={proofText}
                      placeholder={T.panel.groupProofPlaceholder}
                      labelMap={labelMap}
                      readable={readable}
                      premises={g}
                      formalPropIds={formalPropIds}
                      isProof
                      autoFocusOffset={autoFocusOffset}
                      checkSeq={checkSeq}
                      diagnostics={localDiagsFor(`proof:${sel.id}|${key}`, proofText)}
                      {...lspPropsFor('proof', g)}
                      onJump={jumpTo}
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
                      <div className="error">
                        <LeanRichText text={st.err} labelMap={labelMap} readable={readable} onJump={jumpTo} />
                      </div>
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
                  <LeanCodeEditor
                    value={sel.proof ?? ''}
                    placeholder={T.panel.emptyProofPlaceholder}
                    labelMap={labelMap}
                    readable={readable}
                    formalPropIds={formalPropIds}
                    isProof
                    autoFocusOffset={showEmptyFor === sel.id && !hasEmptyProof ? 0 : null}
                    checkSeq={checkSeq}
                    diagnostics={localDiagsFor(`proof:${sel.id}|`, sel.proof ?? '')}
                    {...lspPropsFor('proof', [])}
                    onJump={jumpTo}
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
                    <div className="error">
                      <LeanRichText text={emptyStatus.err} labelMap={labelMap} readable={readable} onJump={jumpTo} />
                    </div>
                  )}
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
                labelMap={labelMap}
                readable={readable}
                formalPropIds={formalPropIds}
                isProof
                autoFocusOffset={0}
                onJump={jumpTo}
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
      <div className="panel-group">
        <Foundation o={o} id={sel.id} doc={doc} established={established} label={label} editor={editor} />
        <Dependents o={o} id={sel.id} doc={doc} label={label} editor={editor} />
      </div>
    </>
  )
}

/** この文が乗っているもの（ADR 0045）：前提をたどって、確立していない土台を示す */
function Foundation(props: { o: Outline; id: string; doc: DocJson | null; established: Set<string>; label: (id: string) => string; editor: Editor }) {
  const { o, id, doc, established, label, editor } = props
  const f = foundation(
    o,
    id,
    established,
    (x) => (doc?.sentences.find((s) => s.id === x)?.proofs ?? []).filter((p) => p.done).map((p) => p.used ?? p.premises),
    usedOf(doc),
    store.refs,
  )
  const go = (x: string) => {
    store.jump({ id: x, end: true })
    editor.commands.focus()
  }
  const list = (title: string, ids: string[], cls = '') =>
    ids.length > 0 && (
      <>
        <div className={`muted ${cls}`}>{title}</div>
        {ids.map((x) => (
          <button key={x} className="from place" onClick={() => go(x)}>
            {label(x) || T.common.empty}
          </button>
        ))}
      </>
    )
  const roots = f.assumed.length + f.unformal.length + f.unproven.length
  const self = o.sentences.find((s) => s.id === id)
  const exceptions = (self?.items ?? []).filter((i) => i.kind === '∖').map((i) => label(i.id) || T.common.empty)
  const normalOf = self ? normalityOf(self).map((x) => label(x) || x) : []
  return (
    <div className="froms foundation">
      <div className="sub">{T.panel.foundation}</div>
      {exceptions.length > 0 ? (
        <div className="qualified">{T.panel.typical(exceptions.join(T.common.sep))}</div>
      ) : (
        self && isTypical(self) && <div className="qualified">{T.panel.typicalFormal}</div>
      )}
      {normalOf.length > 0 && <div className="qualified">{T.panel.normalSelf(normalOf.join(T.common.sep))}</div>}
      {list(T.panel.defs, f.defs)}
      {f.established ? (
        <div className="proved">{T.panel.theoremPlain}</div>
      ) : f.cyclic ? (
        <>
          <div className="muted">{T.panel.cyclicOnly}</div>
          {f.unproven.includes(id) && <div className="muted">{T.panel.unprovenSelf}</div>}
          {list(T.panel.unproven, f.unproven.filter((x) => x !== id))}
        </>
      ) : roots === 0 && !f.settled.length ? (
        <div className="muted">{T.panel.noPremises}</div>
      ) : (
        <>
          {f.unproven.includes(id) && <div className="muted">{T.panel.unprovenSelf}</div>}
          {list(T.panel.assumed, f.assumed)}
          {list(T.panel.unformal, f.unformal)}
          {list(T.panel.unproven, f.unproven.filter((x) => x !== id))}
          {list(T.panel.settled, f.settled, 'proved')}
          {list(T.panel.normal, f.normal, 'qualified')}
          {list(T.panel.typicalPremises, f.typical, 'qualified')}
          {f.alternatives && <div className="muted">{T.panel.alternatives}</div>}
        </>
      )}
    </div>
  )
}

/** この文を土台にしているもの（ADR 0048）：この文が崩れたら倒れる文・別の組で残る文・裏付けが減る文 */
function Dependents(props: { o: Outline; id: string; doc: DocJson | null; label: (id: string) => string; editor: Editor }) {
  const { o, id, doc, label, editor } = props
  const d = dependents(o, id, usedOf(doc))
  const users = definedUsers(o, id, store.refs)
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  // カーソルを乗せている間、本文の行にも印を付ける（表示の層だけ）
  const mark = (marks: Record<string, string>) => editor.view.dispatch(editor.state.tr.setMeta(highlightKey, marks))
  const marksOf = (ids: string[], cls: string) => Object.fromEntries(ids.map((x) => [x, cls]))
  const all = { ...marksOf(d.lessSupport, 'hl-less'), ...marksOf(d.shaken, 'hl-shaken'), ...marksOf(d.fallen, 'hl-fallen'), [id]: 'hl-origin' }
  const go = (x: string) => {
    mark({})
    store.jump({ id: x, end: true })
    editor.commands.focus()
  }
  const list = (title: string, ids: string[], cls: string) =>
    ids.length > 0 && (
      <div onMouseEnter={() => mark({ ...marksOf(ids, cls), [id]: 'hl-origin' })} onMouseLeave={() => mark(all)}>
        <div className="muted">{title}</div>
        {ids.map((x) => (
          <button key={x} className={`from place ${cls}`} onClick={() => go(x)} onMouseEnter={() => mark({ [x]: cls, [id]: 'hl-origin' })} onMouseLeave={() => mark({ ...marksOf(ids, cls), [id]: 'hl-origin' })}>
            {byId.get(x)?.claimed && '⊢ '}
            {label(x) || T.common.empty}
          </button>
        ))}
      </div>
    )
  const none = !d.fallen.length && !d.shaken.length && !d.lessSupport.length && !users.length
  return (
    <div className="froms dependents" onMouseEnter={() => !none && mark(all)} onMouseLeave={() => mark({})}>
      <div className="sub">{T.panel.dependents}</div>
      {none ? (
        <div className="muted">{T.panel.noDependents}</div>
      ) : (
        <>
          {list(T.panel.fallen, d.fallen, 'hl-fallen')}
          {list(T.panel.shaken, d.shaken, 'hl-shaken')}
          {list(T.panel.lessSupport, d.lessSupport, 'hl-less')}
          {list(T.panel.usedBy, users, 'hl-shaken')}
        </>
      )}
    </div>
  )
}
