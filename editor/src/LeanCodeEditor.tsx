// 右パネル用の CodeMirror 6 ベース Lean エディタ（ADR 0122）。
// - Lean 4 シンタックスハイライト
// - `s_...` / `h_...` の自然言語本文チップ表示（カーソルを載せると展開、⌘クリックで文へ移動）
// - バックスラッシュ Unicode 入力（`\forall` → `∀` 等：補完＋空白で自動変換）
// - `@` / `s_` / `h_` からの文テキスト検索補完
// - カーソル連動の Tactic ゴール（Infoview）とホバー型表示、およびエラー・ゴール内の ID チップ化
import { useEffect, useRef, useState } from 'react'
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap, placeholder as cmPlaceholder, type DecorationSet } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { autocompletion, completionKeymap, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { tags } from '@lezer/highlight'
import { T } from './i18n/index.ts'
import {
  chipDisplayText,
  exactUnicode,
  hypNameFor,
  matchUnicodePrefix,
  tokenizeLeanRefs,
  type ResolvedRef,
} from './leanDisplay.ts'
import { fuzzyScore } from './fuzzy.ts'

// ---- Lean 4 軽量シンタックス定義 ----

const LEAN_KEYWORDS = new Set([
  'by', 'fun', 'forall', 'let', 'have', 'show', 'in', 'do', 'match', 'with', 'if', 'then', 'else',
  'where', 'calc', 'return', 'suffices', 'from', 'at', 'using', 'only', 'def', 'theorem', 'lemma',
  'example', 'opaque', 'axiom', 'structure', 'inductive', 'class', 'instance', 'open', 'namespace',
])

const LEAN_TACTICS = new Set([
  'intro', 'intros', 'exact', 'apply', 'rw', 'simp', 'simp_all', 'dsimp', 'rfl', 'decide', 'omega',
  'linarith', 'nlinarith', 'ring', 'norm_num', 'aesop', 'constructor', 'cases', 'rcases', 'induction',
  'obtain', 'use', 'refine', 'specialize', 'ext', 'congr', 'trivial', 'assumption', 'contradiction',
  'exfalso', 'left', 'right', 'split', 'exists', 'change', 'unfold', 'push_neg', 'by_contra',
  'by_cases', 'clear', 'rename_i', 'revert', 'generalize', 'subst', 'injection', 'symm', 'trans',
  'rcases', 'fin_cases', 'tauto', 'positivity', 'field_simp', 'ring_nf', 'polyrith', 'gcongr',
])

const LEAN_TYPES = new Set([
  'Prop', 'Type', 'Sort', 'Nat', 'Int', 'Bool', 'String', 'True', 'False', 'Unit', 'List', 'Option',
  'Set', 'Finset', 'Real', 'Rat', 'Complex', '例外',
])

const leanLanguage = StreamLanguage.define<{ commentDepth: number }>({
  startState: () => ({ commentDepth: 0 }),
  token(stream, state) {
    if (state.commentDepth > 0) {
      while (!stream.eol()) {
        if (stream.match('/-')) state.commentDepth++
        else if (stream.match('-/')) {
          state.commentDepth--
          if (state.commentDepth === 0) break
        } else stream.next()
      }
      return 'comment'
    }
    if (stream.eatSpace()) return null
    if (stream.match('--')) {
      stream.skipToEnd()
      return 'comment'
    }
    if (stream.match('/-')) {
      state.commentDepth = 1
      while (!stream.eol()) {
        if (stream.match('/-')) state.commentDepth++
        else if (stream.match('-/')) {
          state.commentDepth--
          if (state.commentDepth === 0) break
        } else stream.next()
      }
      return 'comment'
    }
    if (stream.peek() === '"') {
      stream.next()
      while (!stream.eol()) {
        const ch = stream.next()
        if (ch === '\\') stream.next()
        else if (ch === '"') break
      }
      return 'string'
    }
    if (stream.match(/^[0-9]+/)) return 'number'
    if (stream.match(/^(?::=|=>|->|<-|<->|[∀∃→←↔∧∨¬⊢⇐≔∷≝≤≥≠∣∈∉⊆⊂⊇∪∩⟨⟩×·∘λ↦⊤⊥∅])/)) return 'operator'
    if (stream.match(/^[A-Za-z_例外][A-Za-z0-9_'例外]*/)) {
      const w = stream.current()
      if (LEAN_KEYWORDS.has(w)) return 'keyword'
      if (LEAN_TACTICS.has(w)) return 'macroName'
      if (LEAN_TYPES.has(w)) return 'typeName'
      return 'variableName'
    }
    stream.next()
    return null
  },
})

const leanHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--follows)', fontWeight: '600' },
  { tag: tags.macroName, color: 'var(--link)' },
  { tag: tags.typeName, color: 'var(--qualifies)' },
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: tags.string, color: 'var(--derives)' },
  { tag: tags.number, color: 'var(--derives)' },
  { tag: tags.operator, color: 'var(--follows)' },
])

// ---- s_... / h_... のインラインチップ ----

interface ChipConfig {
  labelMap: ReadonlyMap<string, string>
  readable: boolean
  onJump?: (id: string) => void
}

const setChipConfig = StateEffect.define<ChipConfig>()

class RefChipWidget extends WidgetType {
  readonly ref: ResolvedRef
  readonly onJump?: (id: string) => void
  constructor(ref: ResolvedRef, onJump?: (id: string) => void) {
    super()
    this.ref = ref
    this.onJump = onJump
  }
  eq(other: RefChipWidget) {
    return this.ref.raw === other.ref.raw && this.ref.short === other.ref.short && this.ref.isHyp === other.ref.isHyp
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = this.ref.isHyp ? 'lean-chip hyp' : 'lean-chip'
    el.textContent = chipDisplayText(this.ref)
    el.title = T.leanEditor.chipTitle(this.ref.full, this.ref.raw)
    el.onmousedown = (e) => {
      if ((e.metaKey || e.ctrlKey) && this.onJump) {
        e.preventDefault()
        e.stopPropagation()
        this.onJump(this.ref.id)
      }
    }
    return el
  }
  ignoreEvent() {
    return false
  }
}

function buildChipDecorations(state: EditorState, cfg: ChipConfig, hasFocus: boolean): DecorationSet {
  if (!cfg.readable || !cfg.labelMap.size) return Decoration.none
  const text = state.doc.toString()
  const segs = tokenizeLeanRefs(text, cfg.labelMap)
  const ranges = hasFocus ? state.selection.ranges : []
  const b = new RangeSetBuilder<Decoration>()
  for (const seg of segs) {
    if (seg.kind !== 'ref') continue
    const touched = ranges.some((r) => r.from <= seg.to && r.to >= seg.from)
    if (touched) continue
    b.add(seg.from, seg.to, Decoration.replace({ widget: new RefChipWidget(seg, cfg.onJump) }))
  }
  return b.finish()
}

function createChipExtension(initial: ChipConfig) {
  const cfgField = StateField.define<ChipConfig>({
    create: () => initial,
    update: (v, tr) => {
      for (const e of tr.effects) if (e.is(setChipConfig)) return e.value
      return v
    },
  })
  const decoField = StateField.define<{ hasFocus: boolean; decos: DecorationSet }>({
    create: (s) => ({ hasFocus: false, decos: buildChipDecorations(s, initial, false) }),
    update: (prev, tr) => {
      const cfg = tr.state.field(cfgField)
      let hasFocus = prev.hasFocus
      for (const e of tr.effects) {
        if (e.is(setFocusEffect)) hasFocus = e.value
      }
      if (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(setChipConfig) || e.is(setFocusEffect))) {
        return { hasFocus, decos: buildChipDecorations(tr.state, cfg, hasFocus) }
      }
      return prev
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
  })
  return [
    cfgField,
    decoField,
    EditorView.domEventHandlers({
      focus: (_e, view) => {
        view.dispatch({ effects: setFocusEffect.of(true) })
        return false
      },
      blur: (_e, view) => {
        view.dispatch({ effects: setFocusEffect.of(false) })
        return false
      },
    }),
  ]
}

const setFocusEffect = StateEffect.define<boolean>()

// ---- Unicode 記号自動展開（空白・区切り文字で即変換） ----

const UNICODE_TRIGGER_CHARS = new Set([' ', '(', ')', ',', ':', ';', '[', ']', '{', '}'])

const unicodeAutoExpand = EditorView.inputHandler.of((view, from, to, text) => {
  if (from !== to || text.length !== 1 || !UNICODE_TRIGGER_CHARS.has(text)) return false
  const line = view.state.doc.lineAt(from)
  const before = line.text.slice(0, from - line.from)
  const m = before.match(/(\\[A-Za-z0-9_<>:=|.-]+)$/)
  if (!m) return false
  const sym = exactUnicode(m[1])
  if (!sym) return false
  const replaceFrom = from - m[1].length
  view.dispatch({
    changes: { from: replaceFrom, to, insert: sym + text },
    selection: { anchor: replaceFrom + sym.length + text.length },
  })
  return true
})

// ---- 補完（Unicode `\...` と 文・仮定 `@...` / `s_` / `h_`） ----

function makeCompletionSource(
  labelMapRef: { current: ReadonlyMap<string, string> },
  premisesRef: { current: readonly string[] },
  formalPropIdsRef: { current: readonly string[] },
  isProofRef: { current: boolean },
) {
  return (ctx: CompletionContext): CompletionResult | null => {
    // 1. Unicode 記法（`\forall` 等）
    const uni = ctx.matchBefore(/\\[A-Za-z0-9_<>:=|.-]*/)
    if (uni && (uni.text.length >= 2 || ctx.explicit)) {
      const cands = matchUnicodePrefix(uni.text)
      if (!cands.length) return null
      return {
        from: uni.from,
        options: cands.map((c) => ({
          label: `${c.symbol}  ${c.abbr}`,
          detail: c.abbr,
          apply: c.symbol,
          boost: c.abbr === uni.text ? 99 : 0,
        })),
        filter: false,
      }
    }

    // 2. `@` または `s_` / `h_` からの文・仮定補完
    const refMatch = ctx.matchBefore(/(?:@[^\s()[\]{},:;]*|(?:h_|s_)[A-Za-z0-9_]*)/)
    if (!refMatch) return null
    const raw = refMatch.text
    const isAt = raw.startsWith('@')
    const query = isAt ? raw.slice(1) : raw
    const map = labelMapRef.current
    const premises = premisesRef.current
    const premSet = new Set(premises)
    const options: Completion[] = []

    const bestScore = (q: string, ...targets: string[]): number | null => {
      let best: number | null = null
      for (const t of targets) {
        const s = fuzzyScore(q, t)
        if (s !== null && (best === null || s > best)) best = s
      }
      return best
    }

    // 組の前提は仮定 `h_...` として最上位に提示
    for (const pid of premises) {
      const lbl = map.get(pid) ?? pid
      const hName = hypNameFor(pid)
      const score = query ? bestScore(query, lbl, hName, pid) : 1
      if (query && score === null && !raw.startsWith('h_')) continue
      options.push({
        label: `h:[${lbl}]`,
        detail: hName,
        type: 'variable',
        apply: hName,
        boost: 60 + Math.max(0, score ?? 0),
      })
    }

    // 証明欄では、他の形式化済み命題も `h_...`（選ぶと自動で前提に追加）として提示（ADR 0123）
    if (isProofRef.current && !raw.startsWith('s_')) {
      for (const pid of formalPropIdsRef.current) {
        if (premSet.has(pid)) continue
        const lbl = map.get(pid) ?? pid
        const hName = hypNameFor(pid)
        const score = query ? bestScore(query, lbl, hName, pid) : 0
        if (query && score === null) continue
        options.push({
          label: `h:[${lbl}]`,
          detail: `${hName} (${T.leanEditor.autoAddPremise})`,
          type: 'variable',
          apply: hName,
          boost: 35 + Math.max(0, score ?? 0),
        })
      }
    }

    // 全文から `s_...` を検索
    if (!raw.startsWith('h_')) {
      for (const [id, lbl] of map.entries()) {
        const score = query ? bestScore(query, lbl, id) : 0
        if (query && score === null) continue
        options.push({
          label: `[${lbl}]`,
          detail: id,
          type: 'constant',
          apply: id,
          boost: (premSet.has(id) ? 20 : 0) + Math.max(0, score ?? 0),
        })
      }
    }

    if (!options.length) return null
    options.sort((a, b) => (b.boost ?? 0) - (a.boost ?? 0))
    return {
      from: refMatch.from,
      options: options.slice(0, 30),
      filter: false,
    }
  }
}

// ---- React コンポーネント：LeanRichText（エラー・ゴール・型内の ID をチップ表示） ----

export function LeanRichText(props: {
  text: string
  labelMap: ReadonlyMap<string, string>
  readable: boolean
  onJump?: (id: string) => void
  className?: string
}) {
  const { text, labelMap, readable, onJump, className } = props
  if (!readable || !labelMap.size) return <span className={className}>{text}</span>
  const segs = tokenizeLeanRefs(text, labelMap)
  return (
    <span className={className}>
      {segs.map((seg, i) =>
        seg.kind === 'text' ? (
          <span key={i}>{seg.text}</span>
        ) : (
          <span
            key={i}
            className={seg.isHyp ? 'lean-chip hyp clickable' : 'lean-chip clickable'}
            title={T.leanEditor.chipJumpTitle(seg.full, seg.raw)}
            onClick={(e) => {
              if (!onJump) return
              e.stopPropagation()
              onJump(seg.id)
            }}
          >
            {chipDisplayText(seg)}
          </span>
        ),
      )}
    </span>
  )
}

// ---- React コンポーネント：LeanCodeEditor ----

export interface LeanInfoResult {
  goals: string[] | null
  hover: string | null
}

export function LeanCodeEditor(props: {
  value: string
  onChange: (next: string, headOffset: number) => void
  placeholder?: string
  labelMap: ReadonlyMap<string, string>
  readable: boolean
  /** 組の証明のときは前提 ID 一覧を渡す（仮定補完に使う） */
  premises?: readonly string[]
  /** 証明欄で自動前提追加の候補になる形式化済み命題 ID 一覧（ADR 0123） */
  formalPropIds?: readonly string[]
  /** 証明欄なら true（高さを少し広げ、ゴール状態を表示） */
  isProof?: boolean
  /** マウント時に自動フォーカスして置くカーソル位置（昇格時や新規追加時のフォーカス維持） */
  autoFocusOffset?: number | null
  /** Lean のチェック完了のたびに増える連番（ゴールを再取得する） */
  checkSeq?: number
  /** カーソル位置のゴール・ホバー情報を問い合わせる */
  queryInfo?: (localLine: number, localChar: number) => Promise<LeanInfoResult>
  /** チップをクリック・⌘クリックして対応する文へ移動 */
  onJump?: (id: string) => void
}) {
  const {
    value,
    onChange,
    placeholder,
    labelMap,
    readable,
    premises = [],
    formalPropIds = [],
    isProof = false,
    autoFocusOffset,
    checkSeq,
    queryInfo,
    onJump,
  } = props
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const labelMapRef = useRef(labelMap)
  labelMapRef.current = labelMap
  const premisesRef = useRef(premises)
  premisesRef.current = premises
  const formalPropIdsRef = useRef(formalPropIds)
  formalPropIdsRef.current = formalPropIds
  const isProofRef = useRef(isProof)
  isProofRef.current = isProof
  const onJumpRef = useRef(onJump)
  onJumpRef.current = onJump
  const queryInfoRef = useRef(queryInfo)
  queryInfoRef.current = queryInfo
  const placeholderComp = useRef(new Compartment())

  const [focused, setFocused] = useState(false)
  const [info, setInfo] = useState<LeanInfoResult>({ goals: null, hover: null })
  const cursorPosRef = useRef<{ line: number; char: number }>({ line: 0, char: 0 })
  const queryTimerRef = useRef<number | undefined>(undefined)
  const reqSeqRef = useRef(0)

  const scheduleInfo = (line: number, char: number) => {
    cursorPosRef.current = { line, char }
    clearTimeout(queryTimerRef.current)
    const q = queryInfoRef.current
    if (!q) return
    queryTimerRef.current = window.setTimeout(() => {
      const seq = ++reqSeqRef.current
      void q(line, char).then((res) => {
        if (reqSeqRef.current === seq) setInfo(res)
      })
    }, 160)
  }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          leanLanguage,
          syntaxHighlighting(leanHighlight),
          EditorView.lineWrapping,
          placeholderComp.current.of(placeholder ? cmPlaceholder(placeholder) : []),
          unicodeAutoExpand,
          autocompletion({
            override: [makeCompletionSource(labelMapRef, premisesRef, formalPropIdsRef, isProofRef)],
            activateOnTyping: true,
            maxRenderedOptions: 20,
          }),
          createChipExtension({ labelMap, readable, onJump: (id) => onJumpRef.current?.(id) }),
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
    }
  }, [value])

  // placeholder 更新
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: placeholderComp.current.reconfigure(placeholder ? cmPlaceholder(placeholder) : []) })
  }, [placeholder])

  // チップ設定（labelMap / readable）更新
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: setChipConfig.of({ labelMap, readable, onJump: (id) => onJumpRef.current?.(id) }),
    })
  }, [labelMap, readable])

  // Lean の検証が終わったらカーソル位置のゴールを再取得
  useEffect(() => {
    if (!focused || !queryInfo) return
    scheduleInfo(cursorPosRef.current.line, cursorPosRef.current.char)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkSeq])

  const showGoals = isProof && focused && info.goals !== null
  const showHover = focused && !!info.hover && (!showGoals || !info.goals?.length)

  return (
    <div className={`lean-cm-wrap${isProof ? ' proof' : ''}`}>
      <div className="lean-cm" ref={hostRef} />
      {showGoals && (
        <div className="lean-infoview" aria-live="polite">
          <div className="lean-infoview-head">{T.leanEditor.goals}</div>
          {info.goals!.length === 0 ? (
            <div className="lean-infoview-done">{T.leanEditor.noGoals}</div>
          ) : (
            info.goals!.map((g, i) => (
              <pre key={i} className="lean-infoview-goal">
                <LeanRichText text={g} labelMap={labelMap} readable={readable} onJump={onJump} />
              </pre>
            ))
          )}
        </div>
      )}
      {showHover && (
        <div className="lean-hover-box">
          <pre className="lean-infoview-goal">
            <LeanRichText text={info.hover!} labelMap={labelMap} readable={readable} onJump={onJump} />
          </pre>
        </div>
      )}
    </div>
  )
}
