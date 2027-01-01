// 右パネル用の CodeMirror 6 ベース Lean エディタ（ADR 0122・0129・0134）。
// 各拡張（構文・チップ・診断/ホバー・コマンド・補完・Infoview）は ./lean-editor/ に分割している。
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, syntaxHighlighting } from '@codemirror/language'
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { T } from './i18n/index.ts'
import type { LspCompletionItem } from './lsp.ts'
import type { LeanDefinitionResult } from './hooks/useWorkspace.ts'
import { applyTryThisSuggestion, type LocalDiagnostic } from './leanDisplay.ts'
import { leanHighlight, leanLanguage } from './lean-editor/syntax.ts'
import { createChipExtension, setChipConfig } from './lean-editor/chips.ts'
import { createDiagExtension, createHoverExtension, setDiagnosticsEffect } from './lean-editor/diagnostics.ts'
import { insertLeanNewline, toggleLeanComment, unicodeAutoExpand } from './lean-editor/commands.ts'
import { makeCompletionSource, makeLspCompletionSource } from './lean-editor/completion.ts'
import { LeanInfoview, type LeanInfoResult } from './lean-editor/LeanInfoview.tsx'

export { LeanRichText, type LeanRichContext } from './lean-editor/LeanRichText.tsx'
export type { LeanInfoResult } from './lean-editor/LeanInfoview.tsx'

export interface LeanCodeEditorHandle {
  /** カーソル位置（未フォーカスなら末尾）へ Lean テキストを挿入してフォーカスする */
  insertAtCursor: (text: string) => void
  /** 指定したオフセットへカーソルを移動してフォーカスする */
  focusOffset: (offset: number) => void
}

export interface LeanCodeEditorProps {
  value: string
  onChange: (next: string, headOffset: number) => void
  placeholder?: string
  labelMap: ReadonlyMap<string, string>
  /** 衝突回避済みの短縮チップラベル辞書（ADR 0134） */
  chipLabelMap?: ReadonlyMap<string, string>
  /** 文 ID → 形式化テキスト（ホバー・補完プレビュー用。ADR 0134） */
  formalMap?: ReadonlyMap<string, string>
  readable: boolean
  /** 組の証明のときは前提 ID 一覧を渡す（仮定補完に使う） */
  premises?: readonly string[]
  /** 証明欄で自動前提追加の候補になる形式化済み命題 ID 一覧（ADR 0123） */
  formalPropIds?: readonly string[]
  /** 証明欄なら true（高さを少し広げ、ゴール状態を表示） */
  isProof?: boolean
  /** コンパクト高さ（#eval や関係の意味述語入力用。ADR 0134） */
  compact?: boolean
  /** 一時拡大ボタン（⤢）を出すか（既定: compact でなければ true） */
  expandable?: boolean
  /** フォーカス時に操作ヒントバーを出すか */
  showHint?: boolean
  /** Lean が未同期・検証中か（鮮度インジケータ用。ADR 0134） */
  checking?: boolean
  /** ⌘Enter / Ctrl+Enter で確定するコールバック（設定の入力欄など用） */
  onModEnter?: (value: string) => void
  /** ⌘R / Ctrl+R で実行するコールバック（#eval 欄用） */
  onModR?: (value: string) => void
  /** マウント時に自動フォーカスして置くカーソル位置（昇格時や新規追加時のフォーカス維持） */
  autoFocusOffset?: number | null
  /** Lean のチェック完了のたびに増える連番（ゴールを再取得する） */
  checkSeq?: number
  /** この欄に紐づくローカル診断（エラー・警告・情報・Try this 提案。ADR 0129） */
  diagnostics?: readonly LocalDiagnostic[]
  /** カーソル位置のゴール・Term ゴール・ホバー情報を問い合わせる */
  queryInfo?: (localLine: number, localChar: number) => Promise<LeanInfoResult>
  /** マウスホバー位置の型情報を問い合わせる（ADR 0129） */
  queryHover?: (localLine: number, localChar: number) => Promise<string | null>
  /** カーソル位置の LSP 補完候補を問い合わせる（ADR 0129） */
  queryCompletion?: (localLine: number, localChar: number) => Promise<LspCompletionItem[]>
  /** カーソル位置の定義先を問い合わせる（ADR 0129） */
  queryDefinition?: (localLine: number, localChar: number) => Promise<LeanDefinitionResult | null>
  /** チップをクリック・⌘クリックして対応する文へ移動 */
  onJump?: (id: string) => void
}

export const LeanCodeEditor = forwardRef<LeanCodeEditorHandle, LeanCodeEditorProps>(function LeanCodeEditor(props, ref) {
  const {
    value,
    onChange,
    placeholder,
    labelMap,
    chipLabelMap,
    formalMap,
    readable,
    premises = [],
    formalPropIds = [],
    isProof = false,
    compact = false,
    expandable = !compact,
    showHint = !compact,
    checking = false,
    onModEnter,
    onModR,
    autoFocusOffset,
    checkSeq,
    diagnostics = [],
    queryInfo,
    queryHover,
    queryCompletion,
    queryDefinition,
    onJump,
  } = props
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const labelMapRef = useRef(labelMap)
  labelMapRef.current = labelMap
  const chipLabelMapRef = useRef(chipLabelMap)
  chipLabelMapRef.current = chipLabelMap
  const formalMapRef = useRef(formalMap)
  formalMapRef.current = formalMap
  const readableRef = useRef(readable)
  readableRef.current = readable
  const premisesRef = useRef(premises)
  premisesRef.current = premises
  const formalPropIdsRef = useRef(formalPropIds)
  formalPropIdsRef.current = formalPropIds
  const isProofRef = useRef(isProof)
  isProofRef.current = isProof
  const onJumpRef = useRef(onJump)
  onJumpRef.current = onJump
  const onModEnterRef = useRef(onModEnter)
  onModEnterRef.current = onModEnter
  const onModRRef = useRef(onModR)
  onModRRef.current = onModR
  const queryInfoRef = useRef(queryInfo)
  queryInfoRef.current = queryInfo
  const queryHoverRef = useRef(queryHover)
  queryHoverRef.current = queryHover
  const queryCompletionRef = useRef(queryCompletion)
  queryCompletionRef.current = queryCompletion
  const queryDefinitionRef = useRef(queryDefinition)
  queryDefinitionRef.current = queryDefinition
  const placeholderComp = useRef(new Compartment())

  const [focused, setFocused] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [info, setInfo] = useState<LeanInfoResult>({ goals: null, termGoal: null, hover: null })
  const [pinnedInfo, setPinnedInfo] = useState<LeanInfoResult>({ goals: null, termGoal: null, hover: null })
  const [externalDef, setExternalDef] = useState<Extract<LeanDefinitionResult, { kind: 'external' }> | null>(null)
  const cursorPosRef = useRef<{ line: number; char: number }>({ line: 0, char: 0 })
  const queryTimerRef = useRef<number | undefined>(undefined)
  const reqSeqRef = useRef(0)

  useImperativeHandle(
    ref,
    () => ({
      insertAtCursor(text: string) {
        const view = viewRef.current
        if (!view) {
          const next = value ? `${value} ${text}` : text
          onChangeRef.current(next, next.length)
          return
        }
        const doc = view.state.doc
        const sel = view.hasFocus ? view.state.selection.main : { from: doc.length, to: doc.length }
        const before = sel.from > 0 ? doc.sliceString(sel.from - 1, sel.from) : ''
        const needSpace = before && !/[\s([{,]/.test(before) && !/^\s/.test(text)
        const insert = (needSpace ? ' ' : '') + text
        const anchor = sel.from + insert.length
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert },
          selection: { anchor },
          scrollIntoView: true,
        })
        view.focus()
      },
      focusOffset(offset: number) {
        const view = viewRef.current
        if (!view) return
        const pos = Math.max(0, Math.min(offset, view.state.doc.length))
        view.dispatch({ selection: { anchor: pos }, scrollIntoView: true })
        view.focus()
      },
    }),
    [value],
  )

  const triggerDefinition = (view: EditorView, pos: number) => {
    const q = queryDefinitionRef.current
    if (!q) return
    const ln = view.state.doc.lineAt(pos)
    void q(ln.number - 1, pos - ln.from).then((res) => {
      if (!res) return
      if (res.kind === 'sentence') {
        setExternalDef(null)
        onJumpRef.current?.(res.id)
      } else {
        setExternalDef(res)
      }
    })
  }

  const scheduleInfo = (line: number, char: number) => {
    cursorPosRef.current = { line, char }
    clearTimeout(queryTimerRef.current)
    const q = queryInfoRef.current
    if (!q) return
    queryTimerRef.current = window.setTimeout(() => {
      const seq = ++reqSeqRef.current
      void q(line, char).then((res) => {
        if (reqSeqRef.current !== seq) return
        setInfo(res)
        if (res.goals !== null || res.termGoal) {
          setPinnedInfo(res)
        }
      })
    }, 160)
  }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const diagExt = createDiagExtension(diagnostics)
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          // Lean は識別子に `'` をよく使うため、シングルクォートは自動閉じから外す
          EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '"'] } }]),
          closeBrackets(),
          bracketMatching(),
          keymap.of([
            ...completionKeymap,
            ...closeBracketsKeymap,
            {
              key: 'Mod-Enter',
              run: (v) => {
                if (!onModEnterRef.current) return false
                onModEnterRef.current(v.state.doc.toString())
                return true
              },
            },
            {
              key: 'Mod-r',
              run: (v) => {
                if (!onModRRef.current) return false
                onModRRef.current(v.state.doc.toString())
                return true
              },
            },
            { key: 'Mod-/', run: toggleLeanComment },
            {
              key: 'F12',
              run: (v) => {
                triggerDefinition(v, v.state.selection.main.head)
                return true
              },
            },
            { key: 'Enter', run: insertLeanNewline },
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          leanLanguage,
          syntaxHighlighting(leanHighlight),
          EditorView.lineWrapping,
          placeholderComp.current.of(placeholder ? cmPlaceholder(placeholder) : []),
          unicodeAutoExpand,
          autocompletion({
            override: [
              makeCompletionSource(
                labelMapRef,
                chipLabelMapRef,
                formalMapRef,
                readableRef,
                premisesRef,
                formalPropIdsRef,
                isProofRef,
              ),
              makeLspCompletionSource(queryCompletionRef, labelMapRef),
            ],
            activateOnTyping: true,
            maxRenderedOptions: 25,
          }),
          createChipExtension({
            labelMap,
            chipLabelMap,
            formalMap,
            readable,
            onJump: (id) => onJumpRef.current?.(id),
          }),
          ...diagExt.extensions,
          createHoverExtension(
            diagExt.listField,
            labelMapRef,
            chipLabelMapRef,
            formalMapRef,
            readableRef,
            onJumpRef,
            queryHoverRef,
          ),
          EditorView.domEventHandlers({
            mousedown: (e, v) => {
              if (!(e.metaKey || e.ctrlKey) || e.button !== 0) return false
              const pos = v.posAtCoords({ x: e.clientX, y: e.clientY })
              if (pos === null) return false
              e.preventDefault()
              triggerDefinition(v, pos)
              return true
            },
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString(), u.state.selection.main.head)
            if (u.focusChanged) {
              setFocused(u.view.hasFocus)
              if (u.view.hasFocus) {
                const head = u.state.selection.main.head
                const ln = u.state.doc.lineAt(head)
                scheduleInfo(ln.number - 1, head - ln.from)
              }
            } else if (u.selectionSet && u.view.hasFocus) {
              const head = u.state.selection.main.head
              const ln = u.state.doc.lineAt(head)
              scheduleInfo(ln.number - 1, head - ln.from)
            }
          }),
        ],
      }),
    })
    viewRef.current = view
    if (autoFocusOffset !== undefined && autoFocusOffset !== null) {
      const pos = Math.max(0, Math.min(autoFocusOffset, view.state.doc.length))
      view.dispatch({ selection: { anchor: pos } })
      view.focus()
    }
    return () => {
      clearTimeout(queryTimerRef.current)
      view.destroy()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 外部からの値変更（別の文を選んだ・Undo・AI 適用）を同期
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const cur = view.state.doc.toString()
    if (cur !== value) {
      view.dispatch({ changes: { from: 0, to: cur.length, insert: value } })
      setExternalDef(null)
    }
  }, [value])

  // placeholder 更新
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: placeholderComp.current.reconfigure(placeholder ? cmPlaceholder(placeholder) : []) })
  }, [placeholder])

  // チップ設定（labelMap / chipLabelMap / formalMap / readable）更新
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: setChipConfig.of({
        labelMap,
        chipLabelMap,
        formalMap,
        readable,
        onJump: (id) => onJumpRef.current?.(id),
      }),
    })
  }, [labelMap, chipLabelMap, formalMap, readable])

  // 診断波線更新（ADR 0129）
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: setDiagnosticsEffect.of(diagnostics) })
  }, [diagnostics])

  // Lean の検証が終わったらカーソル位置のゴールを再取得（フォーカス中またはピン留め中）
  useEffect(() => {
    if ((!focused && !pinned) || !queryInfo) return
    scheduleInfo(cursorPosRef.current.line, cursorPosRef.current.char)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkSeq])

  const applySuggestion = (d: LocalDiagnostic, replacement: string) => {
    const view = viewRef.current
    const cur = view ? view.state.doc.toString() : value
    const next = applyTryThisSuggestion(cur, { from: d.from, to: d.to }, replacement)
    if (view) {
      view.dispatch({ changes: { from: 0, to: cur.length, insert: next } })
      view.focus()
    } else {
      onChange(next, next.length)
    }
  }

  return (
    <div className={`lean-cm-wrap${isProof ? ' proof' : ''}${compact ? ' compact' : ''}${expanded ? ' expanded' : ''}`}>
      <div className="lean-cm-box">
        <div className="lean-cm" ref={hostRef} />
        {(checking || expandable) && (
          <div className="lean-cm-overlay">
            {checking && focused && <span className="lean-checking-pill">{T.leanEditor.checking}</span>}
            {expandable && (
              <button
                type="button"
                className="lean-expand-btn"
                title={expanded ? T.leanEditor.collapse : T.leanEditor.expand}
                aria-label={expanded ? T.leanEditor.collapse : T.leanEditor.expand}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded ? '⤡' : '⤢'}
              </button>
            )}
          </div>
        )}
      </div>
      {showHint && focused && <div className="lean-hint-bar">{T.leanEditor.hintBar}</div>}
      <LeanInfoview
        labelMap={labelMap}
        chipLabelMap={chipLabelMap}
        formalMap={formalMap}
        readable={readable}
        onJump={onJump}
        diagnostics={diagnostics}
        isProof={isProof}
        focused={focused}
        pinned={pinned}
        checking={checking}
        info={info}
        pinnedInfo={pinnedInfo}
        externalDef={externalDef}
        onApplySuggestion={applySuggestion}
        onCloseExternalDef={() => setExternalDef(null)}
        onTogglePin={() => {
          setPinned((v) => {
            if (!v) setPinnedInfo(info)
            return !v
          })
        }}
      />
    </div>
  )
})
