// Lean 4 軽量シンタックス定義（CodeMirror エディタ・Lean ソース表示で共有）。
import { HighlightStyle, StreamLanguage } from '@codemirror/language'
import { tags } from '@lezer/highlight'

/** Lean 4 の共通キーワード */
export const LEAN_BASE_KEYWORDS = [
  'by', 'fun', 'forall', 'let', 'have', 'show', 'in', 'do', 'match', 'with', 'if', 'then', 'else',
  'where', 'calc', 'def', 'theorem', 'lemma', 'example', 'opaque', 'axiom',
  'structure', 'inductive', 'class', 'instance', 'open', 'namespace',
] as const

/** CodeMirror エディタ用キーワード */
export const LEAN_KEYWORDS = new Set<string>([
  ...LEAN_BASE_KEYWORDS,
  'return', 'suffices', 'from', 'at', 'using', 'only', 'abbrev', 'end',
])

/** ソースビュー用キーワード（import / sentence / abbrev / end を含む） */
export const LEAN_SOURCE_KEYWORDS = new Set<string>([
  ...LEAN_BASE_KEYWORDS,
  'import', 'sentence', 'abbrev', 'end',
])

export const LEAN_TACTICS = new Set([
  'intro', 'intros', 'exact', 'apply', 'rw', 'simp', 'simp_all', 'dsimp', 'rfl', 'decide', 'omega',
  'linarith', 'nlinarith', 'ring', 'norm_num', 'aesop', 'constructor', 'cases', 'rcases', 'induction',
  'obtain', 'use', 'refine', 'specialize', 'ext', 'congr', 'trivial', 'assumption', 'contradiction',
  'exfalso', 'left', 'right', 'split', 'exists', 'change', 'unfold', 'push_neg', 'by_contra',
  'by_cases', 'clear', 'rename_i', 'revert', 'generalize', 'subst', 'injection', 'symm', 'trans',
  'fin_cases', 'tauto', 'positivity', 'field_simp', 'ring_nf', 'polyrith', 'gcongr',
])

export const LEAN_TYPES = new Set([
  'Prop', 'Type', 'Sort', 'Nat', 'Int', 'Bool', 'String', 'True', 'False', 'Unit', 'List', 'Option',
  'Set', 'Finset', 'Real', 'Rat', 'Complex', '例外',
])

/** Lean 演算子・記号の先頭マッチ（CodeMirror・ソース表示共通） */
export const LEAN_OPERATOR_RE = /^(?::=|=>|->|<-|<->|[∀∃→←↔∧∨¬⊢⇐≔∷≝⦃⦄⟨⟩•∋∖≤≥≠∣∈∉⊆⊂⊇∪∩×·∘λ↦⊤⊥∅])/

export const leanLanguage = StreamLanguage.define<{ commentDepth: number }>({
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
    if (stream.match(LEAN_OPERATOR_RE)) return 'operator'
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

export const leanHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--follows)', fontWeight: '600' },
  { tag: tags.macroName, color: 'var(--link)' },
  { tag: tags.typeName, color: 'var(--qualifies)' },
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: tags.string, color: 'var(--derives)' },
  { tag: tags.number, color: 'var(--derives)' },
  { tag: tags.operator, color: 'var(--follows)' },
])
