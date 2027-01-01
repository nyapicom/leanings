// 右の欄の「選択中の文」：Lean 関連（形式化、前提の組と証明、関係の証明、Lean で試す）をメインに置き、依存（乗っているもの・土台）と構造（親との関係・同値・出てくる場所）は下の折りたたみサブ領域にまとめる（ADR 0135）。
// 各節の実装は ./sentence-panel/ に分割している。
import { useMemo } from 'react'
import type { Editor } from '@tiptap/react'
import { T } from './i18n/index.ts'
import { establishedOf, isRelationKind, relationOf, relProofKey, type DocJson, type Outline, type Sentence, type SentenceJson } from './model.ts'
import type { StaleInfo } from './staleFormal.ts'
import { update } from './ops.ts'
import { store } from './store.ts'
import { usedOf } from './leanResult.ts'
import { hintHere, labelOf, pullTexts, type Current } from './editor/index.ts'
import { buildChipLabelMap, buildFormalMap, buildLabelMap } from './leanDisplay.ts'
import type { LeanInfoResult, LeanRichContext } from './LeanCodeEditor.tsx'
import type { EvalResult, LspCompletionItem } from './lsp.ts'
import type { ExtraDiagWithSource, LeanDefinitionResult, LeanPosRequest } from './hooks/useWorkspace.ts'
import { SentenceHeader } from './sentence-panel/SentenceHeader.tsx'
import { FormalSection } from './sentence-panel/FormalSection.tsx'
import { ProofsSection } from './sentence-panel/ProofsSection.tsx'
import { RelProofsSection, type ProvableRelItem } from './sentence-panel/RelProofsSection.tsx'
import { EvalSection } from './sentence-panel/EvalSection.tsx'
import { DependenciesSection } from './sentence-panel/DependenciesSection.tsx'
import { StructureSection } from './sentence-panel/StructureSection.tsx'
import type { LeanQueryHandlers, OutlineCommitFn, SentenceChangeFn } from './sentence-panel/types.ts'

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
    onToggleReadable,
    queryLeanInfo,
    queryLeanHover,
    queryLeanCompletion,
    queryLeanDefinition,
    runLeanEval,
    backToEditor,
  } = props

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
  const label = (id: string) => labelOf(o, id) || id

  const docSentenceMap = useMemo(() => {
    const m = new Map<string, SentenceJson>()
    for (const s of doc?.sentences ?? []) m.set(s.id, s)
    return m
  }, [doc])
  const established = useMemo(() => (doc ? establishedOf(doc) : new Set<string>()), [doc])
  const usedMap = useMemo(() => usedOf(doc), [doc])

  /** 文を変える（本文の入力を先にモデルへ写す） */
  const change: SentenceChangeFn = (f, opts = {}) => {
    pullTexts(editor)
    store.commit(update(store.outline, sel.id, f), { hint: hintHere(editor), render: opts.render ?? true })
  }
  /** 構造を変える（関係の付け外し） */
  const commitRel: OutlineCommitFn = (f) => {
    pullTexts(editor)
    store.commit(f(store.outline), { hint: hintHere(editor) })
  }

  /** 反証（`-`）と意味述語付きカスタム関係（`⟨rel⟩`）の子（重複なし。ADR 0131） */
  const provableRelItems = useMemo(() => {
    const out: ProvableRelItem[] = []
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

  const docSel = docSentenceMap.get(sel.id)
  const relProofsOfSel = docSel?.relProofs ?? []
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
    for (const p of docSel?.proofs ?? []) {
      if (p.done) names.push(`${sel.id}.«⇐ ${p.premises.join(' ')}»`)
    }
    for (const rp of relProofsOfSel) {
      if (rp.done) names.push(`${sel.id}.«${rp.kind} ${rp.child}»`)
    }
    return names
  }, [docSel, sel.id, relProofsOfSel])

  const richProps: LeanRichContext = { labelMap, chipLabelMap, formalMap, readable, onJump: jumpTo }
  const queryHandlers: LeanQueryHandlers = {
    queryLeanInfo,
    queryLeanHover,
    queryLeanCompletion,
    queryLeanDefinition,
  }
  const lockedBy = store.locked.get(sel.id) ?? store.locked.get('*')

  return (
    <>
      {lockedBy && <div className="error">{T.panel.locked(lockedBy)}</div>}
      <SentenceHeader
        editor={editor}
        sel={sel}
        isEstablished={established.has(sel.id)}
        isRefuted={isRefuted}
        change={change}
        backToEditor={backToEditor}
      />
      <FormalSection
        {...richProps}
        {...queryHandlers}
        sel={sel}
        decls={docSel?.decls ?? []}
        error={extraErrors[`formal:${sel.id}`]}
        extraDiags={extraDiags}
        stale={stale}
        checking={checking}
        checkSeq={checkSeq}
        label={label}
        change={change}
        onToggleReadable={onToggleReadable}
        onFixFormal={onFixFormal}
        onFixLeanError={onFixLeanError}
        onKeepFormal={onKeepFormal}
        backToEditor={backToEditor}
      />
      <ProofsSection
        {...richProps}
        {...queryHandlers}
        editor={editor}
        outline={o}
        sel={sel}
        docSentenceMap={docSentenceMap}
        usedMap={usedMap}
        established={established}
        formalPropIds={formalPropIds}
        extraErrors={extraErrors}
        extraDiags={extraDiags}
        checking={checking}
        checkSeq={checkSeq}
        label={label}
        commitRel={commitRel}
        onAddPremise={onAddPremise}
        onFixLeanError={onFixLeanError}
        backToEditor={backToEditor}
      />
      <RelProofsSection
        {...richProps}
        {...queryHandlers}
        outline={o}
        sel={sel}
        items={provableRelItems}
        relProofs={relProofsOfSel}
        established={established}
        formalPropIds={formalPropIds}
        extraErrors={extraErrors}
        extraDiags={extraDiags}
        checking={checking}
        checkSeq={checkSeq}
        label={label}
        change={change}
        onFixLeanError={onFixLeanError}
        backToEditor={backToEditor}
      />
      {runLeanEval && (
        <EvalSection
          {...richProps}
          sentenceId={sel.id}
          provedTheoremNames={provedTheoremNames}
          runLeanEval={runLeanEval}
        />
      )}
      <div className="panel-secondary">
        <DependenciesSection
          o={o}
          id={sel.id}
          docSentenceMap={docSentenceMap}
          usedMap={usedMap}
          established={established}
          label={label}
          editor={editor}
        />
        <StructureSection
          editor={editor}
          cur={cur}
          sel={sel}
          outline={o}
          doc={doc}
          established={established}
          label={label}
          backToEditor={backToEditor}
        />
      </div>
    </>
  )
}
