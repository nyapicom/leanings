// コマンドパレット（ADR 0022）。⌘⇧P（と F1）でコマンド、⌘P で文書を開く。
// ⌘P は文書と、今の文書の文を探す（文を選ぶとそこへ行く。ADR 0038）。
// ⌘P の欄で先頭に `>` を打つとコマンドに切り替わる（VS Code・Sublime Text・Zed と同じ）。
// 文の候補では ← / → で親・子を木でたどれる（ADR 0079）。
import { T } from './i18n/index.ts'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { fuzzyScore } from './fuzzy.ts'
import { orderKey } from './rank.ts'
import { isIme } from './util.ts'
import type { Outline } from './model.ts'
import { treeChildrenOf, treeParentsOf } from './paletteTree.ts'

/** 出す項目の上限（Mathlib のモジュールは数千ある。打って絞る） */
const MAX_ITEMS = 500

export interface Command {
  id: string
  title: string
  /** パレットの見出しグループ（空検索時にまとめる） */
  group?: string
  /** 表示するショートカット */
  keys?: string
  /** 今は使えない理由（あれば選べない） */
  disabled?: string
  /** 添える説明 */
  detail?: string
  run: () => void
}

export interface PaletteItem {
  key: string
  title: string
  /** パレットの見出しグループ（空検索時にまとめる） */
  group?: string
  detail?: string
  /** 探すときに照らす文字（省けば題と説明） */
  match?: string
  keys?: string
  disabled?: string
  /** 文の点（大きいほど上。ADR 0079）。あれば文字の合い方の段の中をこれで並べる */
  rank?: number
  /** 文の ID（あれば ← / → でその文の親・子を木でたどれる） */
  sentenceId?: string
  run: () => void
}

interface TreeLevel {
  dir: 'children' | 'parents'
  id: string
  label: string
}

const short = (t: string, max: number) => (t.length > max ? t.slice(0, max) + '…' : t)

export function Palette(props: {
  /** 'commands'：コマンド、'docs'：文書、'pick'：pick の中から選ぶ（コマンドの続きで使う） */
  mode: 'commands' | 'docs' | 'pick'
  commands: Command[]
  docs: PaletteItem[]
  pick?: { placeholder: string; items: PaletteItem[] }
  /** 木たどり用の文書と表示名（あれば sentenceId 付き候補で ← / → が効く） */
  outline?: Outline
  labelOf?: (id: string) => string
  onClose: () => void
}) {
  const [query, setQuery] = useState(props.mode === 'commands' ? '>' : '')
  const [index, setIndex] = useState(0)
  const [treeStack, setTreeStack] = useState<TreeLevel[]>([])
  const [treeNote, setTreeNote] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const lastMouse = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => input.current?.focus(), [])

  const isPick = props.mode === 'pick'
  const isCmd = !isPick && query.startsWith('>')
  const rawSource: PaletteItem[] = useMemo(
    () => (isPick ? (props.pick?.items ?? []) : isCmd ? props.commands.map((c) => ({ key: c.id, ...c })) : props.docs),
    [isPick, isCmd, props.pick, props.commands, props.docs],
  )
  const itemBySentence = useMemo(() => {
    const m = new Map<string, PaletteItem>()
    for (const it of rawSource) if (it.sentenceId) m.set(it.sentenceId, it)
    return m
  }, [rawSource])
  const canTree = !isCmd && !!props.outline && itemBySentence.size > 0
  const currentLevel = treeStack.length ? treeStack[treeStack.length - 1] : null

  // コマンドモードや別の pick に変わったら木たどり状態を戻す
  useEffect(() => {
    setTreeStack([])
    setTreeNote('')
  }, [isCmd, props.mode, props.pick])

  const searchQuery = isCmd ? query.slice(1).trim() : query.trim()

  const items = useMemo(() => {
    const q = searchQuery
    let src: PaletteItem[] = rawSource
    if (canTree && currentLevel && props.outline) {
      const ids = currentLevel.dir === 'children' ? treeChildrenOf(props.outline, currentLevel.id) : treeParentsOf(props.outline, currentLevel.id)
      src = ids.map((id) => itemBySentence.get(id)).filter((x): x is PaletteItem => !!x)
    }
    return src
      .map((it) => {
        const text = 'match' in it && it.match !== undefined ? it.match : [it.title, it.group, it.detail].filter(Boolean).join(' ')
        const f = fuzzyScore(q, text)
        const r = 'rank' in it ? it.rank : undefined
        return { it, s: f === null ? null : r === undefined ? f : orderKey(f, r) }
      })
      .filter((x) => x.s !== null)
      .sort((a, b) => a.s! - b.s!)
      .slice(0, MAX_ITEMS)
      .map((x) => x.it)
  }, [searchQuery, rawSource, canTree, currentLevel, props.outline, itemBySentence])

  useEffect(() => setIndex(0), [query, treeStack])
  useEffect(() => {
    if (index === 0 && list.current) list.current.scrollTop = 0
    else list.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const pick = (it: PaletteItem | undefined) => {
    if (!it || it.disabled) return
    props.onClose()
    it.run()
  }

  const drill = (dir: 'children' | 'parents') => {
    if (!canTree || !props.outline) return
    if (dir === 'parents' && treeStack.length > 0) {
      setTreeStack((st) => st.slice(0, -1))
      setTreeNote('')
      setQuery('')
      return
    }
    const sel = items[index]
    const sid = sel?.sentenceId
    if (!sid) return
    const nextIds = (dir === 'children' ? treeChildrenOf(props.outline, sid) : treeParentsOf(props.outline, sid)).filter((id) =>
      itemBySentence.has(id),
    )
    if (!nextIds.length) {
      setTreeNote(dir === 'children' ? T.palette.treeNoChildren : T.palette.treeNoParents)
      return
    }
    const label = short(props.labelOf?.(sid) || sel.title, 28)
    setTreeStack((st) => [...st, { dir, id: sid, label }])
    setTreeNote('')
    setQuery('')
  }

  return (
    <div className="palette-backdrop" onMouseDown={props.onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input-wrap">
          <svg className="search-icon" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5L14 14" />
          </svg>
          <input
            ref={input}
            value={query}
            placeholder={isPick ? props.pick?.placeholder : isCmd ? T.palette.findCommand : T.palette.findDoc}
            onChange={(e) => {
              setQuery(e.target.value)
              setTreeNote('')
            }}
            onKeyDown={(e) => {
              if (isIme(e)) return
              if (e.key === 'ArrowDown') setIndex((i) => Math.min(i + 1, Math.max(items.length - 1, 0)))
              else if (e.key === 'ArrowUp') setIndex((i) => Math.max(i - 1, 0))
              else if (e.key === 'Enter') pick(items[index])
              else if (e.key === 'Escape') {
                if (treeStack.length) {
                  setTreeStack((st) => st.slice(0, -1))
                  setTreeNote('')
                  setQuery('')
                } else props.onClose()
              } else if (canTree && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
                const el = input.current
                const atEdge =
                  e.altKey ||
                  !query ||
                  (e.key === 'ArrowLeft' && el?.selectionStart === 0 && el?.selectionEnd === 0) ||
                  (e.key === 'ArrowRight' && el?.selectionStart === query.length && el?.selectionEnd === query.length)
                if (!atEdge) return
                drill(e.key === 'ArrowRight' ? 'children' : 'parents')
              } else return
              e.preventDefault()
            }}
          />
        </div>
        {canTree && (
          <div className="palette-tree-bar">
            {currentLevel ? (
              <>
                <button
                  type="button"
                  className="link"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    drill('parents')
                  }}
                >
                  {T.palette.treeBack}
                </button>
                <span className="palette-tree-where">
                  {currentLevel.dir === 'children' ? T.palette.treeChildrenOf(currentLevel.label) : T.palette.treeParentsOf(currentLevel.label)}
                </span>
              </>
            ) : (
              <span className="muted">{treeNote || T.palette.treeHint}</span>
            )}
            {currentLevel && treeNote && <span className="muted">{treeNote}</span>}
          </div>
        )}
        <div className="palette-list" ref={list}>
          {items.length === 0 && <div className="palette-item muted">{isPick ? T.palette.noMatch : isCmd ? T.palette.noCommand : T.palette.noDoc}</div>}
          {items.map((it, i) => {
            const showHeader = !searchQuery && !!it.group && it.group !== items[i - 1]?.group
            return (
              <Fragment key={it.key}>
                {showHeader && <div className="palette-group">{it.group}</div>}
                <div
                  className={`palette-item${i === index ? ' selected' : ''}${it.disabled ? ' disabled' : ''}`}
                  title={it.disabled}
                  onMouseMove={(e) => {
                    const prev = lastMouse.current
                    lastMouse.current = { x: e.screenX, y: e.screenY }
                    if (!prev || (prev.x === e.screenX && prev.y === e.screenY)) return
                    setIndex(i)
                  }}
                  onClick={() => pick(it)}
                >
                  <span className="palette-title">{it.title}</span>
                  {it.detail && <span className="palette-detail">{it.detail}</span>}
                  {it.disabled && <span className="palette-detail">{it.disabled}</span>}
                  {it.keys && <kbd>{it.keys}</kbd>}
                </div>
              </Fragment>
            )
          })}
        </div>
      </div>
    </div>
  )
}
