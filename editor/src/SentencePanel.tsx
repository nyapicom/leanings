// 右の欄の「選択中の文」：Lean 関連（形式化、前提の組と証明、関係の証明、Lean で試す）をメインに置き、依存（乗っているもの・土台）と構造（親との関係・同値・出てくる場所）は下の折りたたみサブ領域にまとめる（ADR 0135）。
import { useEffect, useMemo, useRef, useState } from 'react'
import { T } from './i18n/index.ts'
import type { Editor } from '@tiptap/react'
import { allRelations, displayText, emptySentence, establishedOf, exceptionRefs, isRelationKind, isTypical, newId, normalityOf, proofKey, relationKind, relationOf, relProofKey, type BuiltinKind, type DocJson, type ItemKind, type Outline, type Sentence, type SentenceJson } from './model.ts'
import type { StaleInfo } from './staleFormal.ts'
import { addSentence, dropUnusedPremises, get, removeRel, update } from './ops.ts'
import { store } from './store.ts'
import { definedUsers, dependents, foundation } from './foundation.ts'
import { provedEquiv } from './layout.ts'
import { provedGroups, usedForGroup, usedOf } from './leanResult.ts'
import { highlightKey, hintHere, labelOf, pullTexts, setRelation, type Current } from './editor/index.ts'
import {
  applyEmptyProofEdit,
  applyGroupProofEdit,
  buildChipLabelMap,
  buildFormalMap,
  buildLabelMap,
  extractHypPremises,
  hypNameFor,
  mapFileRangeToLocal,
  parseTryThis,
  type LocalDiagnostic,
} from './leanDisplay.ts'
import { LeanCodeEditor, LeanRichText, type LeanCodeEditorHandle, type LeanInfoResult } from './LeanCodeEditor.tsx'
import type { EvalResult, LspCompletionItem } from './lsp.ts'
import type { ExtraDiagWithSource, LeanDefinitionResult, LeanPosRequest } from './hooks/useWorkspace.ts'
import { isIme } from './util.ts'
import { fetchUrlMeta, openExternalUrl, parseSingleUrl } from './urls.ts'
import { CopyButton } from './CopyButton.tsx'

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
  /** 「Lean のエラーを直す」をこの文に実行する（ADR 0134） */
  onFixLeanError?: () => void
  /** 「合っている」として形式化のズレ印を消す */
  onKeepFormal?: () => void
  /** 前提を追加するピッカーを開く（組番号。組の数以上なら新しい組。ADR 0116・0121） */
  onAddPremise: (conclusionId: string, group: number) => void
  /** Lean のチェック完了連番（ゴール再取得のトリガ） */
  checkSeq?: number
  /** 未同期・Lean 検証中か（ADR 0134） */
  checking?: boolean
  /** 親（App）で計算済みのラベル・形式化辞書（重複計算を避ける） */
  labelMap?: ReadonlyMap<string, string>
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  /** チップ表示モード（App 全体で共有。ADR 0122・0134） */
  readable: boolean
  onToggleReadable: () => void
  /** Lean のゴール状態・ホバー情報を問い合わせる（ADR 0122） */
  queryLeanInfo?: (req: LeanPosRequest) => Promise<LeanInfoResult>
  /** マウスホバー位置の型情報を問い合わせる（ADR 0129） */
  queryLeanHover?: (req: LeanPosRequest) => Promise<string | null>
  /** カーソル位置の LSP 補完候補を問い合わせる（ADR 0129） */
  queryLeanCompletion?: (req: LeanPosRequest) => Promise<LspCompletionItem[]>
  /** カーソル位置の定義先を問い合わせる（ADR 0129） */
  queryLeanDefinition?: (req: LeanPosRequest) => Promise<LeanDefinitionResult | null>
  /** 正本を変更せず現在のファイル環境で #eval / #check / #print axioms を実行する（ADR 0131） */
  runLeanEval?: (sentenceId: string, code: string) => Promise<EvalResult>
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
    onFixLeanError,
    onKeepFormal,
    onAddPremise,
    checkSeq,
    checking = false,
    labelMap: propLabelMap,
    chipLabelMap: propChipLabelMap,
    formalMap: propFormalMap,
    readable,
    onToggleReadable: toggleReadable,
    queryLeanInfo,
    queryLeanHover,
    queryLeanCompletion,
    queryLeanDefinition,
    runLeanEval,
    backToEditor,
  } = props
  /** 「証明を追加」で開いた空の証明枠（前提なし証明がまだない文用） */
  const [showEmptyFor, setShowEmptyFor] = useState<string | null>(null)
  /** 前提なし証明が既にある文で「証明を追加」を押したときの下書き枠（ADR 0123） */
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null)
  /** 典型性の仮定を追加するミニ入力欄（ADR 0076・0131） */
  const [normalPrompt, setNormalPrompt] = useState<{ groupIdx: number; targetId: string; subj: string } | null>(null)
  /** ライブ試行（#eval / #check / #print axioms。ADR 0131） */
  const [evalCode, setEvalCode] = useState('')
  const [evalBusy, setEvalBusy] = useState(false)
  const [evalResult, setEvalResult] = useState<EvalResult | null>(null)
  /** サブ領域の開閉（Lean 関連をメインにし、その他は既定で畳む。文を移動しても状態を保つ。ADR 0135） */
  const [depsOpen, setDepsOpen] = useState(false)
  const [structureOpen, setStructureOpen] = useState(false)
  /** 外部 URL の編集欄（ADR 0137） */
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
  /** 空の証明枠が h_ID 参照で組へ昇格した直後にフォーカスを引き継ぐ先 */
  const promotedFocusRef = useRef<{ sentenceId: string; groupIdx: number; offset: number } | null>(null)
  /** 各 Lean エディタへの操作ハンドル（前提挿入・エラー箇所ジャンプ用。ADR 0134） */
  const formalEditorRef = useRef<LeanCodeEditorHandle | null>(null)
  const emptyEditorRef = useRef<LeanCodeEditorHandle | null>(null)
  const groupEditorRefs = useRef(new Map<number, LeanCodeEditorHandle>())
  const relEditorRefs = useRef(new Map<string, LeanCodeEditorHandle>())

  const fallbackLabelMap = useMemo(() => (propLabelMap ? null : buildLabelMap(o)), [propLabelMap, o])
  const labelMap = propLabelMap ?? fallbackLabelMap!
  const fallbackChipLabelMap = useMemo(() => (propChipLabelMap ? null : buildChipLabelMap(labelMap)), [propChipLabelMap, labelMap])
  const chipLabelMap = propChipLabelMap ?? fallbackChipLabelMap!
  const fallbackFormalMap = useMemo(() => (propFormalMap ? null : buildFormalMap(o)), [propFormalMap, o])
  const formalMap = propFormalMap ?? fallbackFormalMap!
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
  const lspPropsFor = (kind: 'formal' | 'proof' | 'rel_proof', premises?: string[], relKind?: string, child?: string) => ({
    queryInfo: queryLeanInfo
      ? (localLine: number, localChar: number) => queryLeanInfo({ id: sel.id, kind, premises, relKind, child, localLine, localChar })
      : undefined,
    queryHover: queryLeanHover
      ? (localLine: number, localChar: number) => queryLeanHover({ id: sel.id, kind, premises, relKind, child, localLine, localChar })
      : undefined,
    queryCompletion: queryLeanCompletion
      ? (localLine: number, localChar: number) => queryLeanCompletion({ id: sel.id, kind, premises, relKind, child, localLine, localChar })
      : undefined,
    queryDefinition: queryLeanDefinition
      ? (localLine: number, localChar: number) => queryLeanDefinition({ id: sel.id, kind, premises, relKind, child, localLine, localChar })
      : undefined,
  })
  const label = (id: string) => labelOf(o, id) || id
  const formalOf = (id: string) => !!get(o, id)?.formal?.trim()
  const docSentenceMap = useMemo(() => {
    const m = new Map<string, SentenceJson>()
    for (const s of doc?.sentences ?? []) m.set(s.id, s)
    return m
  }, [doc])
  const established = useMemo(() => (doc ? establishedOf(doc) : new Set<string>()), [doc])
  /** 前提のうち、確立していない文（ADR 0020） */
  const unestablished = (premises: string[]) => premises.filter((p) => !established.has(p))
  const proofsOf = (id: string) => docSentenceMap.get(id)?.proofs ?? []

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
  const places = useMemo(() => {
    const out: { parent: string; sym: string }[] = []
    for (const s of o.sentences) {
      for (const g of s.froms) if (g.includes(sel.id)) out.push({ parent: s.id, sym: '∵' })
      for (const it of s.items) if (it.id === sel.id) out.push({ parent: s.id, sym: it.kind === '-' ? '−' : it.kind })
    }
    return out
  }, [o, sel.id])

  const usedMap = useMemo(() => usedOf(doc), [doc])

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

  /** 反証（`-`）と意味述語付きカスタム関係（`⟨rel⟩`）の子（重複なし。ADR 0131） */
  const provableRelItems = useMemo(() => {
    const out: { kind: ItemKind; id: string; rel?: ReturnType<typeof relationOf> }[] = []
    const seen = new Set<string>()
    for (const it of sel.items) {
      const k = relProofKey(it.kind, it.id)
      if (seen.has(k)) continue
      if (it.kind === '-') {
        seen.add(k)
        out.push({ kind: it.kind, id: it.id })
      } else if (isRelationKind(it.kind)) {
        const rel = relationOf(o, it.kind)
        if (rel?.meaning?.trim()) {
          seen.add(k)
          out.push({ kind: it.kind, id: it.id, rel })
        }
      }
    }
    return out
  }, [o, sel.items])

  const relProofsOfSel = docSentenceMap.get(sel.id)?.relProofs ?? []
  const isRefuted = provableRelItems.some(
    (it) =>
      it.kind === '-' &&
      established.has(it.id) &&
      !extraErrors[`rel:${sel.id}|-|${it.id}`] &&
      relProofsOfSel.some((rp) => rp.kind === '-' && rp.child === it.id && rp.done),
  )

  /** 選択中の文に属する証明済み定理名（`#print axioms` クイック実行用） */
  const provedTheoremNames = useMemo(() => {
    const names: string[] = []
    for (const p of proofsOf(sel.id)) {
      if (p.done) names.push(`${sel.id}.«⇐ ${p.premises.join(' ')}»`)
    }
    for (const rp of relProofsOfSel) {
      if (rp.done) names.push(`${sel.id}.«${rp.kind} ${rp.child}»`)
    }
    return names
  }, [doc, sel.id, relProofsOfSel])

  const executeEval = async (code: string) => {
    if (!runLeanEval || evalBusy || !code.trim()) return
    setEvalBusy(true)
    try {
      const res = await runLeanEval(sel.id, code)
      setEvalResult(res)
    } finally {
      setEvalBusy(false)
    }
  }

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
      {established.has(sel.id) && <div className="proved badge">{T.panel.theorem}</div>}
      {isRefuted && <div className="refuted badge">{T.panel.refutedBadge}</div>}
      <div className="panel-group">
        <div className="formal">
          <div className="formal-head">
            <div className="sub" title={T.panel.formalTitle}>{T.panel.formal}{sel.formal?.trim() ? ' ✓' : ''}</div>
            <div className="formal-head-actions">
              <select
                className="lean-decl-select"
                value=""
                title={T.panel.insertDeclTitle}
                aria-label={T.panel.insertDecl}
                onChange={(e) => {
                  const kind = e.target.value
                  if (!kind) return
                  const templates: Record<string, string> = {
                    structure: `structure ${sel.id} where\n  field : Type`,
                    inductive: `inductive ${sel.id} where\n  | case1\n  | case2`,
                    class: `class ${sel.id} (α : Type) where\n  op : α → α`,
                    abbrev: `abbrev ${sel.id} := _`,
                    def: `def ${sel.id} (x : _) : _ :=\n  _`,
                    instance: `instance : _ where\n  _`,
                    opaque: `∷ Type`,
                  }
                  const tpl = templates[kind]
                  if (!tpl) return
                  const curText = sel.formal?.trim() ?? ''
                  const next = curText ? `${curText}\n\n${tpl}` : tpl
                  change((s) => void (s.formal = next), { render: !curText })
                }}
              >
                <option value="">{T.panel.insertDecl}</option>
                <option value="structure">structure</option>
                <option value="inductive">inductive</option>
                <option value="class">class</option>
                <option value="abbrev">abbrev</option>
                <option value="def">def</option>
                <option value="instance">instance</option>
                <option value="opaque">∷ opaque</option>
              </select>
              <button
                className={`lean-mode-btn${readable ? ' on' : ''}`}
                title={T.leanEditor.readableToggleTitle}
                aria-pressed={readable}
                onClick={toggleReadable}
              >
                {readable ? T.leanEditor.modeChips : T.leanEditor.modeRaw}
              </button>
            </div>
          </div>
          {(() => {
            const formalDiags = localDiagsFor(`formal:${sel.id}`, sel.formal ?? '')
            const firstFormalErr = formalDiags.find((d) => d.severity === 1)
            return (
              <>
                <LeanCodeEditor
                  ref={formalEditorRef}
                  value={sel.formal ?? ''}
                  placeholder={T.panel.formalPlaceholder}
                  labelMap={labelMap}
                  chipLabelMap={chipLabelMap}
                  formalMap={formalMap}
                  readable={readable}
                  checking={checking}
                  checkSeq={checkSeq}
                  diagnostics={formalDiags}
                  {...lspPropsFor('formal')}
                  onJump={jumpTo}
                  onChange={(next) => {
                    const had = !!sel.formal?.trim()
                    const has = !!next.trim()
                    change((s) => void (s.formal = next || null), { render: had !== has })
                  }}
                />
                {(() => {
                  const decls = (docSentenceMap.get(sel.id)?.decls ?? []).filter(
                    (d) => d !== sel.id && !d.startsWith('inst'),
                  )
                  if (!decls.length) return null
                  return (
                    <div className="formal-decls">
                      <span className="muted">{T.panel.declsLabel}:</span>
                      {decls.map((d) => (
                        <code key={d} className="formal-decl-chip">{d}</code>
                      ))}
                    </div>
                  )
                })()}
                {extraErrors[`formal:${sel.id}`] && (
                  <div className={`error error-box${checking ? ' stale' : ''}`}>
                    <div className="error-text">
                      <LeanRichText
                        text={extraErrors[`formal:${sel.id}`]}
                        labelMap={labelMap}
                        chipLabelMap={chipLabelMap}
                        formalMap={formalMap}
                        readable={readable}
                        onJump={jumpTo}
                      />
                    </div>
                    <div className="error-box-actions">
                      {firstFormalErr && (
                        <button
                          type="button"
                          className="copy-mini"
                          onClick={() => formalEditorRef.current?.focusOffset(firstFormalErr.from)}
                        >
                          {T.panel.jumpToError}
                        </button>
                      )}
                      {onFixLeanError && (
                        <button
                          type="button"
                          className="copy-mini"
                          onClick={(e) => {
                            onFixLeanError()
                            backToEditor(e.currentTarget)
                          }}
                        >
                          {T.panel.fixWithAi}
                        </button>
                      )}
                      <CopyButton text={extraErrors[`formal:${sel.id}`]} className="copy-mini" />
                    </div>
                  </div>
                )}
              </>
            )
          })()}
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
                  {g.map((f) => {
                    const fFormal = formalMap.get(f)
                    const canInsert = isFormalProp && (unformal.length === 0 || !!proofText.trim()) && formalOf(f)
                    const hName = hypNameFor(f)
                    return (
                      <span
                        key={f}
                        className={`premise-pill${!formalOf(f) ? ' unformal' : ''}`}
                        title={T.panel.premisePillTitle(label(f), f, fFormal)}
                      >
                        <button className="pill-label" onClick={() => jumpTo(f)}>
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
                            commitRel((o) => removeRel(o, sel.id, { kind: 'premise', group: gi }, f))
                            backToEditor(e.currentTarget)
                          }}
                        >
                          ×
                        </button>
                      </span>
                    )
                  })}
                  <button
                    className="premise-pill add"
                    title={T.panel.addToGroup}
                    onClick={() => onAddPremise(sel.id, gi)}
                  >
                    +
                  </button>
                </div>
                {(() => {
                  const typicalInGroup = g.filter((f) => {
                    const fs = get(o, f)
                    return fs?.formal ? exceptionRefs(fs.formal).some((r) => r.id === f) : false
                  })
                  if (!typicalInGroup.length) return null
                  const active = normalPrompt?.groupIdx === gi
                  return (
                    <div className="normal-add-row">
                      {!active ? (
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
                  )
                })()}
                {isFormalProp && (unformal.length === 0 || proofText.trim()) ? (
                  (() => {
                    const groupDiags = localDiagsFor(`proof:${sel.id}|${key}`, proofText)
                    const firstErr = groupDiags.find((d) => d.severity === 1)
                    return (
                      <>
                        <LeanCodeEditor
                          ref={(h) => {
                            if (h) groupEditorRefs.current.set(gi, h)
                            else groupEditorRefs.current.delete(gi)
                          }}
                          value={proofText}
                          placeholder={T.panel.groupProofPlaceholder}
                          labelMap={labelMap}
                          chipLabelMap={chipLabelMap}
                          formalMap={formalMap}
                          readable={readable}
                          checking={checking}
                          premises={g}
                          formalPropIds={formalPropIds}
                          isProof
                          autoFocusOffset={autoFocusOffset}
                          checkSeq={checkSeq}
                          diagnostics={groupDiags}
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
                          <div className={`error error-box${checking ? ' stale' : ''}`}>
                            <div className="error-text">
                              <LeanRichText
                                text={st.err}
                                labelMap={labelMap}
                                chipLabelMap={chipLabelMap}
                                formalMap={formalMap}
                                readable={readable}
                                onJump={jumpTo}
                              />
                            </div>
                            <div className="error-box-actions">
                              {firstErr && (
                                <button
                                  type="button"
                                  className="copy-mini"
                                  onClick={() => groupEditorRefs.current.get(gi)?.focusOffset(firstErr.from)}
                                >
                                  {T.panel.jumpToError}
                                </button>
                              )}
                              {onFixLeanError && (
                                <button
                                  type="button"
                                  className="copy-mini"
                                  onClick={(e) => {
                                    onFixLeanError()
                                    backToEditor(e.currentTarget)
                                  }}
                                >
                                  {T.panel.fixWithAi}
                                </button>
                              )}
                              <CopyButton text={st.err} className="copy-mini" />
                            </div>
                          </div>
                        )}
                      </>
                    )
                  })()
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
                    const emptyDiags = localDiagsFor(`proof:${sel.id}|`, sel.proof ?? '')
                    const firstEmptyErr = emptyDiags.find((d) => d.severity === 1)
                    return (
                      <>
                        <LeanCodeEditor
                          ref={emptyEditorRef}
                          value={sel.proof ?? ''}
                          placeholder={T.panel.emptyProofPlaceholder}
                          labelMap={labelMap}
                          chipLabelMap={chipLabelMap}
                          formalMap={formalMap}
                          readable={readable}
                          checking={checking}
                          formalPropIds={formalPropIds}
                          isProof
                          autoFocusOffset={showEmptyFor === sel.id && !hasEmptyProof ? 0 : null}
                          checkSeq={checkSeq}
                          diagnostics={emptyDiags}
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
                          <div className={`error error-box${checking ? ' stale' : ''}`}>
                            <div className="error-text">
                              <LeanRichText
                                text={emptyStatus.err}
                                labelMap={labelMap}
                                chipLabelMap={chipLabelMap}
                                formalMap={formalMap}
                                readable={readable}
                                onJump={jumpTo}
                              />
                            </div>
                            <div className="error-box-actions">
                              {firstEmptyErr && (
                                <button
                                  type="button"
                                  className="copy-mini"
                                  onClick={() => emptyEditorRef.current?.focusOffset(firstEmptyErr.from)}
                                >
                                  {T.panel.jumpToError}
                                </button>
                              )}
                              {onFixLeanError && (
                                <button
                                  type="button"
                                  className="copy-mini"
                                  onClick={(e) => {
                                    onFixLeanError()
                                    backToEditor(e.currentTarget)
                                  }}
                                >
                                  {T.panel.fixWithAi}
                                </button>
                              )}
                              <CopyButton text={emptyStatus.err} className="copy-mini" />
                            </div>
                          </div>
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
                labelMap={labelMap}
                chipLabelMap={chipLabelMap}
                formalMap={formalMap}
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
      {provableRelItems.length > 0 && (
        <div className="panel-group">
          <div className="froms">
            <div className="sub" title={T.panel.relProofsTitle}>{T.panel.relProofs}</div>
            {provableRelItems.map((it) => {
              const rk = relProofKey(it.kind, it.id)
              const diagKey = `rel:${sel.id}|${it.kind}|${it.id}`
              const err = extraErrors[diagKey]
              const rp = relProofsOfSel.find((x) => x.kind === it.kind && x.child === it.id)
              const done = !!rp?.done && !err
              const refutedHere = it.kind === '-' && done && established.has(it.id)
              const proofText = sel.relProofs?.[rk] ?? ''
              const unformal = [sel.id, it.id].filter((x) => !formalOf(x))
              const heading =
                it.kind === '-'
                  ? T.panel.refuteProofLabel(label(it.id))
                  : T.panel.customRelProofLabel(it.rel?.symbol ?? it.kind, it.rel?.label ?? it.kind, label(it.id))
              return (
                <div key={rk} className="group">
                  <div className="group-head">
                    <button className="link rel-proof-title" onClick={() => jumpTo(it.id)}>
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
                  {unformal.length === 0 || proofText.trim() ? (
                    (() => {
                      const relDiags = localDiagsFor(diagKey, proofText)
                      const firstRelErr = relDiags.find((d) => d.severity === 1)
                      const goalLabel =
                        it.kind === '-'
                          ? T.panel.relGoalRefute
                          : T.panel.relGoalCustom(it.rel?.meaning?.trim() ?? '')
                      const skeleton = it.kind === '-' ? 'by\n  intro h\n  ' : 'by\n  '
                      return (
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
                              ↳ {chipLabelMap.get(it.id) ?? label(it.id)}
                            </button>
                          </div>
                          <LeanCodeEditor
                            ref={(h) => {
                              if (h) relEditorRefs.current.set(rk, h)
                              else relEditorRefs.current.delete(rk)
                            }}
                            value={proofText}
                            placeholder={T.panel.relProofPlaceholder}
                            labelMap={labelMap}
                            chipLabelMap={chipLabelMap}
                            formalMap={formalMap}
                            readable={readable}
                            checking={checking}
                            formalPropIds={formalPropIds}
                            isProof
                            checkSeq={checkSeq}
                            diagnostics={relDiags}
                            {...lspPropsFor('rel_proof', undefined, it.kind, it.id)}
                            onJump={jumpTo}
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
                            <div className={`error error-box${checking ? ' stale' : ''}`}>
                              <div className="error-text">
                                <LeanRichText
                                  text={err}
                                  labelMap={labelMap}
                                  chipLabelMap={chipLabelMap}
                                  formalMap={formalMap}
                                  readable={readable}
                                  onJump={jumpTo}
                                />
                              </div>
                              <div className="error-box-actions">
                                {firstRelErr && (
                                  <button
                                    type="button"
                                    className="copy-mini"
                                    onClick={() => relEditorRefs.current.get(rk)?.focusOffset(firstRelErr.from)}
                                  >
                                    {T.panel.jumpToError}
                                  </button>
                                )}
                                {onFixLeanError && (
                                  <button
                                    type="button"
                                    className="copy-mini"
                                    onClick={(e) => {
                                      onFixLeanError()
                                      backToEditor(e.currentTarget)
                                    }}
                                  >
                                    {T.panel.fixWithAi}
                                  </button>
                                )}
                                <CopyButton text={err} className="copy-mini" />
                              </div>
                            </div>
                          )}
                        </>
                      )
                    })()
                  ) : (
                    <div className="muted">{T.panel.relProofUnformal(unformal.map(label).join(T.common.sep))}</div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
      {runLeanEval && (
        <div className="panel-group">
          <details
            className="eval-section"
            onKeyDown={(e) => {
              if (e.defaultPrevented) return
              if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.code === 'KeyR') {
                e.preventDefault()
                e.stopPropagation()
                void executeEval(evalCode)
              }
            }}
          >
            <summary className="sub">{T.panel.evalTitle}</summary>
            <div className="eval-quick">
              <button
                className="lean-mode-btn"
                disabled={evalBusy}
                onClick={() => {
                  const cmd = `#check ${sel.id}`
                  setEvalCode(cmd)
                  void executeEval(cmd)
                }}
              >
                {T.panel.evalCheckBtn}
              </button>
              {provedTheoremNames.length > 0 && (
                <button
                  className="lean-mode-btn"
                  disabled={evalBusy}
                  onClick={() => {
                    const cmd = provedTheoremNames.map((n) => `#print axioms ${n}`).join('\n')
                    setEvalCode(cmd)
                    void executeEval(cmd)
                  }}
                >
                  {T.panel.evalAxiomsBtn}
                </button>
              )}
              <button
                className="lean-mode-btn"
                disabled={evalBusy}
                onClick={() => {
                  const cmd = `#eval ${sel.id}`
                  setEvalCode(cmd)
                }}
              >
                {T.panel.evalEvalBtn}
              </button>
            </div>
            <LeanCodeEditor
              value={evalCode}
              placeholder={T.panel.evalPlaceholder}
              labelMap={labelMap}
              chipLabelMap={chipLabelMap}
              formalMap={formalMap}
              readable={readable}
              compact
              expandable={false}
              showHint={false}
              onJump={jumpTo}
              onChange={(next) => setEvalCode(next)}
              onModR={(code) => void executeEval(code)}
            />
            <div className="eval-actions">
              <button
                className="btn-primary"
                disabled={evalBusy || !evalCode.trim()}
                onClick={() => void executeEval(evalCode)}
              >
                {evalBusy ? T.panel.evalRunning : T.panel.evalRun}
              </button>
            </div>
            {evalResult && (
              <div className="eval-output">
                {evalResult.messages.length === 0 ? (
                  <div className="muted">{T.panel.evalEmpty}</div>
                ) : (
                  evalResult.messages.map((m, i) => (
                    <div key={i} className={`eval-msg eval-${m.severity}`}>
                      <LeanRichText
                        text={m.text}
                        labelMap={labelMap}
                        chipLabelMap={chipLabelMap}
                        formalMap={formalMap}
                        readable={readable}
                        onJump={jumpTo}
                      />
                    </div>
                  ))
                )}
              </div>
            )}
          </details>
        </div>
      )}
      <div className="panel-secondary">
        <div className={`panel-sub-section${depsOpen ? ' open' : ''}`}>
          <button
            type="button"
            className="panel-sub-toggle"
            aria-expanded={depsOpen}
            onClick={() => setDepsOpen((v) => !v)}
          >
            <span className="panel-sub-label">
              <span className="panel-sub-caret" aria-hidden>{depsOpen ? '▾' : '▸'}</span>
              {T.panel.subDependencies}
            </span>
          </button>
          {depsOpen && (
            <div className="panel-sub-body">
              <Foundation o={o} id={sel.id} docSentenceMap={docSentenceMap} usedMap={usedMap} established={established} label={label} editor={editor} />
              <Dependents o={o} id={sel.id} usedMap={usedMap} label={label} editor={editor} />
            </div>
          )}
        </div>
        <div className={`panel-sub-section${structureOpen ? ' open' : ''}`}>
          <button
            type="button"
            className="panel-sub-toggle"
            aria-expanded={structureOpen}
            onClick={() => setStructureOpen((v) => !v)}
          >
            <span className="panel-sub-label">
              <span className="panel-sub-caret" aria-hidden>{structureOpen ? '▾' : '▸'}</span>
              {T.panel.subStructure}
            </span>
            {(equiv.length > 0 || places.length > 1) && (
              <span className="panel-sub-meta">
                {[equiv.length > 0 ? '⇔' : '', places.length > 1 ? T.panel.placesCount(places.length) : ''].filter(Boolean).join(' · ')}
              </span>
            )}
          </button>
          {structureOpen && (
            <div className="panel-sub-body">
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
          )}
        </div>
      </div>
    </>
  )
}

/** この文が乗っているもの（ADR 0045）：前提をたどって、確立していない土台を示す */
function Foundation(props: {
  o: Outline
  id: string
  docSentenceMap: ReadonlyMap<string, SentenceJson>
  usedMap: ReadonlyMap<string, string[]>
  established: Set<string>
  label: (id: string) => string
  editor: Editor
}) {
  const { o, id, docSentenceMap, usedMap, established, label, editor } = props
  const refs = store.refs
  const f = useMemo(
    () =>
      foundation(
        o,
        id,
        established,
        (x) => (docSentenceMap.get(x)?.proofs ?? []).filter((p) => p.done).map((p) => p.used ?? p.premises),
        usedMap,
        refs,
      ),
    [o, id, established, docSentenceMap, usedMap, refs],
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
  const self = get(o, id)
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
function Dependents(props: { o: Outline; id: string; usedMap: ReadonlyMap<string, string[]>; label: (id: string) => string; editor: Editor }) {
  const { o, id, usedMap, label, editor } = props
  const refs = store.refs
  const d = useMemo(() => dependents(o, id, usedMap), [o, id, usedMap])
  const users = useMemo(() => definedUsers(o, id, refs), [o, id, refs])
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
            {get(o, x)?.claimed && '⊢ '}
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
