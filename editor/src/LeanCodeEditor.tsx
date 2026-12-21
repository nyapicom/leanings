// 右パネル用の CodeMirror 6 ベース Lean エディタ（ADR 0122・0129・0134）。
// - Lean 4 シンタックスハイライト、括弧対応、自動閉じ括弧、コメントトグル（⌘/）、インデント引き継ぎ
// - `s_...` / `h_...` の自然言語本文チップ表示（境界接触ではガタつかず、内部進入・ダブルクリックで展開、ホバーで形式化プレビュー、⌘クリックで文へ移動）
// - バックスラッシュ Unicode 入力（`\forall` → `∀` 等：補完＋空白で自動変換）
// - `@` / `s_` / `h_` からの文テキスト検索補完（形式化プレビュー付き）＋ Lean LSP 補完（`textDocument/completion`）
// - インライン診断波線（エラー・警告・情報）、ホバーツールチップ、`Try this:` ワンクリック適用
// - カーソル連動の Tactic ゴール / Term ゴール（ピン留め対応）・検証中表示・定義ジャンプ（⌘クリック / F12）・一時拡大
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField, type ChangeSpec } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  hoverTooltip,
  keymap,
  placeholder as cmPlaceholder,
  WidgetType,
  type DecorationSet,
  type Tooltip,
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete'
import { tags } from '@lezer/highlight'
import { T } from './i18n/index.ts'
import type { LspCompletionItem } from './lsp.ts'
import type { LeanDefinitionResult } from './hooks/useWorkspace.ts'
import {
  applyTryThisSuggestion,
  chipDisplayText,
  exactUnicode,
  hypNameFor,
  lspCompletionKindToType,
  matchUnicodePrefix,
  shouldExpandChipAtRanges,
  tokenizeLeanRefs,
  type LocalDiagnostic,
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
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  readable: boolean
  onJump?: (id: string) => void
}

const setChipConfig = StateEffect.define<ChipConfig>()

class RefChipWidget extends WidgetType {
  readonly ref: ResolvedRef
  readonly formal?: string
  readonly onJump?: (id: string) => void
  constructor(ref: ResolvedRef, formal?: string, onJump?: (id: string) => void) {
    super()
    this.ref = ref
    this.formal = formal
    this.onJump = onJump
  }
  eq(other: RefChipWidget) {
    return (
      this.ref.raw === other.ref.raw &&
      this.ref.short === other.ref.short &&
      this.ref.isHyp === other.ref.isHyp &&
      this.formal === other.formal
    )
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span')
    el.className = this.ref.isHyp ? 'lean-chip hyp' : 'lean-chip'
    el.textContent = chipDisplayText(this.ref)
    el.title = T.leanEditor.chipTitle(this.ref.full, this.ref.raw, this.formal)
    el.onmousedown = (e) => {
      if ((e.metaKey || e.ctrlKey) && this.onJump) {
        e.preventDefault()
        e.stopPropagation()
        this.onJump(this.ref.id)
      }
    }
    el.ondblclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      const pos = view.posAtDOM(el)
      if (pos >= 0 && pos + 1 <= view.state.doc.length) {
        view.dispatch({ selection: { anchor: pos + 1 } })
        view.focus()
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
  const segs = tokenizeLeanRefs(text, cfg.labelMap, 16, cfg.chipLabelMap)
  const ranges = hasFocus ? state.selection.ranges : []
  const b = new RangeSetBuilder<Decoration>()
  for (const seg of segs) {
    if (seg.kind !== 'ref') continue
    if (shouldExpandChipAtRanges(seg, ranges)) continue
    b.add(seg.from, seg.to, Decoration.replace({ widget: new RefChipWidget(seg, cfg.formalMap?.get(seg.id), cfg.onJump) }))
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

// ---- インライン診断（波線）とホバーツールチップ（ADR 0129） ----

const setDiagnosticsEffect = StateEffect.define<readonly LocalDiagnostic[]>()

function diagRangeInDoc(doc: EditorState['doc'], d: LocalDiagnostic): { from: number; to: number } | null {
  const len = doc.length
  if (len === 0) return null
  let from = Math.max(0, Math.min(d.from, len))
  let to = Math.max(from, Math.min(d.to, len))
  if (from === to) {
    const line = doc.lineAt(from)
    if (from < line.to) to = from + 1
    else if (from > line.from) from = from - 1
    else return null
  }
  return { from, to }
}

function buildDiagDecorations(state: EditorState, diags: readonly LocalDiagnostic[]): DecorationSet {
  const items: { from: number; to: number; cls: string }[] = []
  for (const d of diags) {
    const r = diagRangeInDoc(state.doc, d)
    if (!r) continue
    const cls = d.severity === 1 ? 'lean-diag-error' : d.severity === 2 ? 'lean-diag-warning' : 'lean-diag-info'
    items.push({ from: r.from, to: r.to, cls })
  }
  items.sort((a, b) => a.from - b.from || a.to - b.to)
  const b = new RangeSetBuilder<Decoration>()
  for (const it of items) b.add(it.from, it.to, Decoration.mark({ class: it.cls }))
  return b.finish()
}

function createDiagExtension(initial: readonly LocalDiagnostic[]) {
  const listField = StateField.define<readonly LocalDiagnostic[]>({
    create: () => initial,
    update: (v, tr) => {
      for (const e of tr.effects) if (e.is(setDiagnosticsEffect)) return e.value
      // ドキュメント編集中は古い波線の位置を安全に追従
      if (tr.docChanged && v.length) {
        return v.map((d) => ({
          ...d,
          from: tr.changes.mapPos(d.from, 1),
          to: tr.changes.mapPos(d.to, -1),
        }))
      }
      return v
    },
  })
  const decoField = StateField.define<DecorationSet>({
    create: (s) => buildDiagDecorations(s, initial),
    update: (prev, tr) => {
      if (tr.docChanged || tr.effects.some((e) => e.is(setDiagnosticsEffect))) {
        return buildDiagDecorations(tr.state, tr.state.field(listField))
      }
      return prev
    },
    provide: (f) => EditorView.decorations.from(f),
  })
  return { listField, extensions: [listField, decoField] }
}

function appendChipFormattedText(
  parent: HTMLElement,
  text: string,
  labelMap: ReadonlyMap<string, string>,
  readable: boolean,
  onJump?: (id: string) => void,
  formalMap?: ReadonlyMap<string, string>,
  chipLabelMap?: ReadonlyMap<string, string>,
) {
  if (!readable || !labelMap.size) {
    parent.textContent = text
    return
  }
  for (const seg of tokenizeLeanRefs(text, labelMap, 16, chipLabelMap)) {
    if (seg.kind === 'text') {
      parent.appendChild(document.createTextNode(seg.text))
    } else {
      const chip = document.createElement('span')
      chip.className = seg.isHyp ? 'lean-chip hyp clickable' : 'lean-chip clickable'
      chip.textContent = chipDisplayText(seg)
      chip.title = T.leanEditor.chipJumpTitle(seg.full, seg.raw, formalMap?.get(seg.id))
      if (onJump) {
        chip.onmousedown = (e) => {
          e.preventDefault()
          e.stopPropagation()
          onJump(seg.id)
        }
      }
      parent.appendChild(chip)
    }
  }
}

function createHoverExtension(
  diagField: StateField<readonly LocalDiagnostic[]>,
  labelMapRef: { current: ReadonlyMap<string, string> },
  chipLabelMapRef: { current: ReadonlyMap<string, string> | undefined },
  formalMapRef: { current: ReadonlyMap<string, string> | undefined },
  readableRef: { current: boolean },
  onJumpRef: { current: ((id: string) => void) | undefined },
  queryHoverRef: { current: ((localLine: number, localChar: number) => Promise<string | null>) | undefined },
) {
  return hoverTooltip(
    async (view, pos): Promise<Tooltip | null> => {
      const diags = view.state.field(diagField)
      const hitDiags = diags.filter((d) => {
        const r = diagRangeInDoc(view.state.doc, d)
        return r !== null && pos >= r.from && pos <= r.to
      })
      // カーソル下の s_... / h_... に対応する文（本文と形式化式）をローカルで即座に解決する（ADR 0134）
      const docText = view.state.doc.toString()
      const refSeg = tokenizeLeanRefs(docText, labelMapRef.current, 16, chipLabelMapRef.current).find(
        (s) => s.kind === 'ref' && pos >= s.from && pos <= s.to,
      )
      const ln = view.state.doc.lineAt(pos)
      const hoverText = queryHoverRef.current ? await queryHoverRef.current(ln.number - 1, pos - ln.from) : null
      if (!hitDiags.length && !hoverText && !refSeg) return null
      return {
        pos,
        above: true,
        create() {
          const dom = document.createElement('div')
          dom.className = 'lean-tooltip'
          if (refSeg && refSeg.kind === 'ref') {
            const box = document.createElement('div')
            box.className = 'lean-tooltip-item lean-tooltip-ref'
            const head = document.createElement('div')
            head.className = 'lean-tooltip-ref-head'
            const title = document.createElement('span')
            title.textContent = refSeg.full
            const code = document.createElement('code')
            code.textContent = refSeg.raw
            head.appendChild(title)
            head.appendChild(code)
            box.appendChild(head)
            const formal = formalMapRef.current?.get(refSeg.id)
            if (formal) {
              const fRow = document.createElement('pre')
              fRow.className = 'lean-tooltip-ref-formal'
              appendChipFormattedText(
                fRow,
                formal,
                labelMapRef.current,
                readableRef.current,
                onJumpRef.current,
                formalMapRef.current,
                chipLabelMapRef.current,
              )
              box.appendChild(fRow)
            }
            dom.appendChild(box)
          }
          for (const d of hitDiags) {
            const row = document.createElement('pre')
            row.className = `lean-tooltip-item sev-${d.severity}`
            appendChipFormattedText(
              row,
              d.message,
              labelMapRef.current,
              readableRef.current,
              onJumpRef.current,
              formalMapRef.current,
              chipLabelMapRef.current,
            )
            dom.appendChild(row)
          }
          if (hoverText) {
            const row = document.createElement('pre')
            row.className = 'lean-tooltip-item hover'
            appendChipFormattedText(
              row,
              hoverText,
              labelMapRef.current,
              readableRef.current,
              onJumpRef.current,
              formalMapRef.current,
              chipLabelMapRef.current,
            )
            dom.appendChild(row)
          }
          return { dom }
        },
      }
    },
    { hoverTime: 240 },
  )
}

// ---- Lean 向けコメントトグル（⌘/）とインデント付き改行 ----

function toggleLeanComment(view: EditorView): boolean {
  const { state } = view
  const lineNums = new Set<number>()
  for (const r of state.selection.ranges) {
    const start = state.doc.lineAt(r.from).number
    const endPos = r.to > r.from && state.doc.lineAt(r.to).from === r.to ? r.to - 1 : r.to
    const end = state.doc.lineAt(endPos).number
    for (let n = start; n <= end; n++) lineNums.add(n)
  }
  const lines = [...lineNums].sort((a, b) => a - b).map((n) => state.doc.line(n))
  const nonEmpty = lines.filter((l) => l.text.trim().length > 0)
  const target = nonEmpty.length ? nonEmpty : lines
  const allCommented = target.every((l) => /^\s*--/.test(l.text))
  const changes: ChangeSpec[] = []
  if (allCommented) {
    for (const l of target) {
      const m = l.text.match(/^(\s*)-- ?/)
      if (m) changes.push({ from: l.from + m[1].length, to: l.from + m[0].length, insert: '' })
    }
  } else {
    const minIndent = Math.min(...target.map((l) => l.text.length - l.text.trimStart().length))
    for (const l of target) {
      const pos = l.from + Math.min(minIndent, l.text.length)
      changes.push({ from: pos, to: pos, insert: '-- ' })
    }
  }
  if (!changes.length) return false
  view.dispatch({ changes })
  return true
}

function insertLeanNewline(view: EditorView): boolean {
  const { state } = view
  const sel = state.selection.main
  const line = state.doc.lineAt(sel.from)
  const before = line.text.slice(0, sel.from - line.from)
  const indentMatch = line.text.match(/^[ \t]*/)
  let indent = indentMatch ? indentMatch[0] : ''
  if (/(?:\b(?:by|where|do|with)|:=|=>)\s*$/.test(before)) indent += '  '
  const insert = '\n' + indent
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from + insert.length },
    scrollIntoView: true,
  })
  return true
}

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
  chipLabelMapRef: { current: ReadonlyMap<string, string> | undefined },
  formalMapRef: { current: ReadonlyMap<string, string> | undefined },
  readableRef: { current: boolean },
  premisesRef: { current: readonly string[] },
  formalPropIdsRef: { current: readonly string[] },
  isProofRef: { current: boolean },
) {
  const buildInfo = (lbl: string, rawId: string, formal?: string) => () => {
    const dom = document.createElement('div')
    dom.className = 'lean-completion-info'
    const textEl = document.createElement('div')
    textEl.className = 'lean-completion-text'
    textEl.textContent = lbl
    dom.appendChild(textEl)
    if (formal) {
      const fEl = document.createElement('pre')
      fEl.className = 'lean-completion-formal'
      appendChipFormattedText(
        fEl,
        formal,
        labelMapRef.current,
        readableRef.current,
        undefined,
        formalMapRef.current,
        chipLabelMapRef.current,
      )
      dom.appendChild(fEl)
    }
    const idEl = document.createElement('div')
    idEl.className = 'lean-completion-id'
    idEl.textContent = rawId
    dom.appendChild(idEl)
    return dom
  }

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
    const fMap = formalMapRef.current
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
        info: buildInfo(lbl, hName, fMap?.get(pid)),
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
          info: buildInfo(lbl, hName, fMap?.get(pid)),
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
          info: buildInfo(lbl, id, fMap?.get(id)),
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

// ---- LSP 補完（textDocument/completion。ADR 0129） ----

function makeLspCompletionSource(
  queryCompletionRef: { current: ((localLine: number, localChar: number) => Promise<LspCompletionItem[]>) | undefined },
  labelMapRef: { current: ReadonlyMap<string, string> },
) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const query = queryCompletionRef.current
    if (!query) return null
    // Unicode（`\`）や文テキスト検索（`@`）の入力中はローカル補完に任せる
    if (ctx.matchBefore(/\\[A-Za-z0-9_<>:=|.-]*$/) || ctx.matchBefore(/@[^\s()[\]{},:;]*$/)) return null

    const dotMatch = ctx.matchBefore(/\.[A-Za-z0-9_']*$/)
    const wordMatch = ctx.matchBefore(/[A-Za-z_][A-Za-z0-9_']*$/)
    if (!ctx.explicit) {
      if (!dotMatch && (!wordMatch || wordMatch.text.length < 2)) return null
      // `s_` / `h_` はローカルの文補完が高速に出るので、タイプ中は LSP を待たない（Ctrl+Space なら呼ぶ）
      if (!dotMatch && wordMatch && /^(?:s_|h_)/.test(wordMatch.text)) return null
      // 連続入力中の無駄な LSP リクエストを抑える
      await new Promise<void>((r) => window.setTimeout(r, 180))
      if (ctx.aborted) return null
    }

    const ln = ctx.state.doc.lineAt(ctx.pos)
    const items = await query(ln.number - 1, ctx.pos - ln.from)
    if (ctx.aborted || !items.length) return null

    const from = dotMatch ? dotMatch.from + 1 : wordMatch ? wordMatch.from : ctx.pos
    const map = labelMapRef.current
    const options: Completion[] = items.slice(0, 50).map((it) => {
      const sentLabel = map.get(it.label)
      const detailParts: string[] = []
      if (sentLabel) detailParts.push(`[${sentLabel}]`)
      if (it.detail) {
        const clean = it.detail.replace(/\s+/g, ' ').trim()
        detailParts.push(clean.length > 56 ? clean.slice(0, 56) + '…' : clean)
      }
      const applyText = it.textEdit?.newText ?? it.insertText ?? it.label
      return {
        label: it.label,
        detail: detailParts.join(' ') || undefined,
        info: it.documentation?.trim() || undefined,
        type: lspCompletionKindToType(it.kind),
        apply: applyText,
      }
    })
    return { from, options }
  }
}

// ---- React コンポーネント：LeanRichText（エラー・ゴール・型内の ID をチップ表示） ----

export function LeanRichText(props: {
  text: string
  labelMap: ReadonlyMap<string, string>
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  readable: boolean
  onJump?: (id: string) => void
  className?: string
}) {
  const { text, labelMap, chipLabelMap, formalMap, readable, onJump, className } = props
  if (!readable || !labelMap.size) return <span className={className}>{text}</span>
  const segs = tokenizeLeanRefs(text, labelMap, 16, chipLabelMap)
  return (
    <span className={className}>
      {segs.map((seg, i) =>
        seg.kind === 'text' ? (
          <span key={i}>{seg.text}</span>
        ) : (
          <span
            key={i}
            className={seg.isHyp ? 'lean-chip hyp clickable' : 'lean-chip clickable'}
            title={T.leanEditor.chipJumpTitle(seg.full, seg.raw, formalMap?.get(seg.id))}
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
  termGoal?: string | null
  hover: string | null
}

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

  const tryThisItems = diagnostics.flatMap((d) => d.suggestions.map((s) => ({ diag: d, sug: s })))
  const nonErrorDiags = diagnostics.filter((d) => d.severity === 2 || (d.severity === 3 && d.suggestions.length === 0))
  const activeInfo = focused ? info : pinned ? pinnedInfo : info
  const hasTacticGoals = isProof && activeInfo.goals !== null
  const hasTermGoal = !hasTacticGoals && !!activeInfo.termGoal
  const showGoalsBox = (focused || pinned) && (hasTacticGoals || hasTermGoal)
  const showHover = focused && !!info.hover && (!hasTacticGoals || !info.goals?.length) && !hasTermGoal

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
      {tryThisItems.length > 0 && (
        <div className="lean-trythis-box">
          <div className="lean-infoview-head">{T.leanEditor.tryThis}</div>
          {tryThisItems.map(({ diag, sug }, i) => (
            <div key={i} className="lean-trythis-row">
              <button
                className="lean-trythis-btn"
                title={T.leanEditor.applySuggestionTitle(sug.replacement)}
                onClick={() => applySuggestion(diag, sug.replacement)}
              >
                {T.leanEditor.applySuggestion}
              </button>
              <code className="lean-trythis-code">
                <LeanRichText
                  text={sug.label}
                  labelMap={labelMap}
                  chipLabelMap={chipLabelMap}
                  formalMap={formalMap}
                  readable={readable}
                  onJump={onJump}
                />
              </code>
            </div>
          ))}
        </div>
      )}
      {nonErrorDiags.map((d, i) => (
        <div key={i} className={`lean-diag-note sev-${d.severity}`}>
          <span className="lean-diag-badge">{d.severity === 2 ? T.leanEditor.warning : T.leanEditor.info}</span>
          <span className="lean-diag-msg">
            <LeanRichText
              text={d.message}
              labelMap={labelMap}
              chipLabelMap={chipLabelMap}
              formalMap={formalMap}
              readable={readable}
              onJump={onJump}
            />
          </span>
        </div>
      ))}
      {externalDef && (
        <div className="lean-def-box">
          <div className="lean-def-head">
            <span>
              {T.leanEditor.definition}: <code title={externalDef.path}>{externalDef.label}</code>
            </span>
            <button onClick={() => setExternalDef(null)} title={T.leanEditor.closeDef}>
              ×
            </button>
          </div>
          {externalDef.hover && (
            <pre className="lean-infoview-goal">
              <LeanRichText
                text={externalDef.hover}
                labelMap={labelMap}
                chipLabelMap={chipLabelMap}
                formalMap={formalMap}
                readable={readable}
                onJump={onJump}
              />
            </pre>
          )}
        </div>
      )}
      {showGoalsBox && (
        <div className={`lean-infoview${pinned ? ' pinned' : ''}${checking ? ' stale' : ''}`} aria-live="polite">
          <div className="lean-infoview-head">
            <span>{hasTacticGoals ? T.leanEditor.goals : T.leanEditor.termGoal}</span>
            <span className="lean-infoview-actions">
              {checking && <span className="lean-checking-pill">{T.leanEditor.checking}</span>}
              <button
                type="button"
                className={`lean-pin-btn${pinned ? ' on' : ''}`}
                title={pinned ? T.leanEditor.unpinGoals : T.leanEditor.pinGoals}
                aria-pressed={pinned}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setPinned((v) => {
                    if (!v) setPinnedInfo(info)
                    return !v
                  })
                }}
              >
                📌
              </button>
            </span>
          </div>
          {hasTacticGoals ? (
            activeInfo.goals!.length === 0 ? (
              <div className="lean-infoview-done">{T.leanEditor.noGoals}</div>
            ) : (
              activeInfo.goals!.map((g, i) => (
                <pre key={i} className="lean-infoview-goal">
                  <LeanRichText
                    text={g}
                    labelMap={labelMap}
                    chipLabelMap={chipLabelMap}
                    formalMap={formalMap}
                    readable={readable}
                    onJump={onJump}
                  />
                </pre>
              ))
            )
          ) : (
            <pre className="lean-infoview-goal">
              <LeanRichText
                text={activeInfo.termGoal!}
                labelMap={labelMap}
                chipLabelMap={chipLabelMap}
                formalMap={formalMap}
                readable={readable}
                onJump={onJump}
              />
            </pre>
          )}
        </div>
      )}
      {showHover && (
        <div className={`lean-hover-box${checking ? ' stale' : ''}`}>
          <pre className="lean-infoview-goal">
            <LeanRichText
              text={info.hover!}
              labelMap={labelMap}
              chipLabelMap={chipLabelMap}
              formalMap={formalMap}
              readable={readable}
              onJump={onJump}
            />
          </pre>
        </div>
      )}
    </div>
  )
})
