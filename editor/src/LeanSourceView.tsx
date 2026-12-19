// 右パネル下の「Lean のソース」表示：行番号・シンタックスハイライト・チップ切替・選択中の文への自動スクロール（ADR 0134）。
import { useEffect, useMemo, useRef } from 'react'
import { T } from './i18n/index.ts'
import { findSentenceSourceLines } from './leanDisplay.ts'
import { LeanRichText } from './LeanCodeEditor.tsx'

const SOURCE_KEYWORDS = new Set([
  'import', 'sentence', 'by', 'fun', 'forall', 'let', 'have', 'show', 'in', 'do', 'match', 'with',
  'if', 'then', 'else', 'where', 'calc', 'def', 'theorem', 'lemma', 'example', 'opaque', 'axiom',
  'structure', 'inductive', 'class', 'instance', 'abbrev', 'open', 'namespace', 'end',
])

const SOURCE_OPS = /^(?::=|=>|->|<-|<->|[∀∃→←↔∧∨¬⊢⇐≔∷≝⦃⦄⟨⟩•∋∖≤≥≠∣∈∉⊆⊂⊇∪∩×·∘λ↦⊤⊥∅])/

/** 1 行の Lean ソースをコメント・文字列・キーワード・演算子・通常テキストへ軽量分割して描画する */
function HighlightedLeanLine(props: {
  line: string
  labelMap: ReadonlyMap<string, string>
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  readable: boolean
  onJump?: (id: string) => void
}) {
  const { line, labelMap, chipLabelMap, formalMap, readable, onJump } = props
  if (!line) return <>&nbsp;</>
  const nodes: React.ReactNode[] = []
  let i = 0
  let key = 0
  const pushPlain = (chunk: string) => {
    nodes.push(
      <LeanRichText
        key={key++}
        text={chunk}
        labelMap={labelMap}
        chipLabelMap={chipLabelMap}
        formalMap={formalMap}
        readable={readable}
        onJump={onJump}
      />,
    )
  }
  while (i < line.length) {
    // 行コメント
    if (line[i] === '-' && line[i + 1] === '-') {
      nodes.push(<span key={key++} className="ls-comment">{line.slice(i)}</span>)
      break
    }
    // 文字列リテラル
    if (line[i] === '"') {
      const start = i
      i++
      while (i < line.length) {
        if (line[i] === '\\') i += 2
        else if (line[i] === '"') {
          i++
          break
        } else i++
      }
      nodes.push(<span key={key++} className="ls-string">{line.slice(start, i)}</span>)
      continue
    }
    // 演算子・記号
    const opMatch = line.slice(i).match(SOURCE_OPS)
    if (opMatch) {
      nodes.push(<span key={key++} className="ls-op">{opMatch[0]}</span>)
      i += opMatch[0].length
      continue
    }
    // 識別子 / キーワード
    if (/[A-Za-z_]/.test(line[i])) {
      const start = i
      i++
      while (i < line.length && /[A-Za-z0-9_']/.test(line[i])) i++
      const word = line.slice(start, i)
      const prev = start > 0 ? line[start - 1] : ''
      if (prev !== '.' && SOURCE_KEYWORDS.has(word)) {
        nodes.push(<span key={key++} className="ls-kw">{word}</span>)
      } else {
        pushPlain(word)
      }
      continue
    }
    // その他（空白・括弧・日本語等）をまとめて出力
    const start = i
    i++
    while (
      i < line.length &&
      line[i] !== '"' &&
      !(line[i] === '-' && line[i + 1] === '-') &&
      !/[A-Za-z_]/.test(line[i]) &&
      !SOURCE_OPS.test(line.slice(i))
    ) {
      i++
    }
    nodes.push(<span key={key++}>{line.slice(start, i)}</span>)
  }
  return <>{nodes}</>
}

export function LeanSourceView(props: {
  fileLabel: string
  source: string
  selectedId: string | null
  labelMap: ReadonlyMap<string, string>
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  readable: boolean
  onToggleReadable: () => void
  onJump?: (id: string) => void
}) {
  const { fileLabel, source, selectedId, labelMap, chipLabelMap, formalMap, readable, onToggleReadable, onJump } = props
  const lines = useMemo(() => source.split('\n'), [source])
  const activeLines = useMemo(
    () => (selectedId ? findSentenceSourceLines(source, selectedId) : new Set<number>()),
    [source, selectedId],
  )
  const firstActiveLine = useMemo(() => {
    if (!activeLines.size) return -1
    let min = Infinity
    for (const n of activeLines) if (n < min) min = n
    return min === Infinity ? -1 : min
  }, [activeLines])

  const containerRef = useRef<HTMLDivElement>(null)
  const firstActiveRef = useRef<HTMLDivElement | null>(null)

  const scrollToSelected = () => {
    const el = firstActiveRef.current
    const box = containerRef.current
    if (!el || !box) return
    const top = el.offsetTop - box.clientHeight / 3
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }

  useEffect(() => {
    const el = firstActiveRef.current
    const box = containerRef.current
    if (!el || !box) return
    const top = el.offsetTop - box.clientHeight / 3
    box.scrollTo({ top: Math.max(0, top) })
  }, [selectedId, fileLabel])

  return (
    <div className="lean-source-wrap">
      <div className="lean-source-bar">
        <span className="muted lean-source-file" title={fileLabel}>{fileLabel}</span>
        <div className="lean-source-actions">
          {firstActiveLine >= 0 && (
            <button type="button" className="lean-mode-btn" onClick={scrollToSelected}>
              {T.panel.sourceScrollToSel}
            </button>
          )}
          <button
            type="button"
            className={`lean-mode-btn${readable ? ' on' : ''}`}
            title={T.leanEditor.readableToggleTitle}
            aria-pressed={readable}
            onClick={onToggleReadable}
          >
            {readable ? T.leanEditor.modeChips : T.leanEditor.modeRaw}
          </button>
        </div>
      </div>
      <div className="lean-source-code" ref={containerRef}>
        {lines.map((line, i) => {
          const isActive = activeLines.has(i)
          return (
            <div
              key={i}
              ref={i === firstActiveLine ? firstActiveRef : undefined}
              className={`ls-line${isActive ? ' active' : ''}`}
            >
              <span className="ls-num">{i + 1}</span>
              <span className="ls-text">
                <HighlightedLeanLine
                  line={line}
                  labelMap={labelMap}
                  chipLabelMap={chipLabelMap}
                  formalMap={formalMap}
                  readable={readable}
                  onJump={onJump}
                />
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
