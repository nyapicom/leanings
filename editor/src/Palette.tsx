// コマンドパレット（ADR 0022）。⌘⇧P（と F1）でコマンド、⌘P で文書を開く。
// ⌘P は文書と、今の文書の文を探す（文を選ぶとそこへ行く。ADR 0038）。
// ⌘P の欄で先頭に `>` を打つとコマンドに切り替わる（VS Code・Sublime Text・Zed と同じ）。
import { T } from './i18n/index.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fuzzyScore } from './fuzzy.ts'
import { orderKey } from './rank.ts'
import { isIme } from './util.ts'

/** 出す項目の上限（Mathlib のモジュールは数千ある。打って絞る） */
const MAX_ITEMS = 500

export interface Command {
  id: string
  title: string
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
  detail?: string
  /** 探すときに照らす文字（省けば題と説明） */
  match?: string
  keys?: string
  disabled?: string
  /** 文の点（大きいほど上。ADR 0079）。あれば文字の合い方の段の中をこれで並べる */
  rank?: number
  run: () => void
}

export function Palette(props: {
  /** 'commands'：コマンド、'docs'：文書、'pick'：pick の中から選ぶ（コマンドの続きで使う） */
  mode: 'commands' | 'docs' | 'pick'
  commands: Command[]
  docs: PaletteItem[]
  pick?: { placeholder: string; items: PaletteItem[] }
  onClose: () => void
}) {
  const [query, setQuery] = useState(props.mode === 'commands' ? '>' : '')
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // キーで選択を動かすとリストがスクロールし、止まっているマウスの下に別の項目が来る。
  // WebKit はそのとき mousemove を出すので、座標が変わったときだけマウスで選択を移す
  // （でないと、キーを離した後に少し前の項目へ選択が戻る）。開いて最初の1回は座標を覚えるだけ。
  const lastMouse = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => input.current?.focus(), [])

  const isPick = props.mode === 'pick'
  const isCmd = !isPick && query.startsWith('>')
  const items = useMemo(() => {
    const q = isCmd ? query.slice(1).trim() : query.trim()
    const src: PaletteItem[] = isPick ? (props.pick?.items ?? []) : isCmd ? props.commands.map((c) => ({ key: c.id, ...c })) : props.docs
    return src
      .map((it) => {
        const f = fuzzyScore(q, 'match' in it && it.match !== undefined ? it.match : it.title + (it.detail ? ' ' + it.detail : ''))
        const r = 'rank' in it ? it.rank : undefined
        return { it, s: f === null ? null : r === undefined ? f : orderKey(f, r) }
      })
      .filter((x) => x.s !== null)
      .sort((a, b) => a.s! - b.s!)
      .slice(0, MAX_ITEMS)
      .map((x) => x.it)
  }, [query, isCmd, isPick, props.commands, props.docs, props.pick])

  useEffect(() => setIndex(0), [query])
  useEffect(() => {
    list.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const pick = (it: PaletteItem | undefined) => {
    if (!it || it.disabled) return
    props.onClose()
    it.run()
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
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (isIme(e)) return
              if (e.key === 'ArrowDown') setIndex((i) => Math.min(i + 1, items.length - 1))
              else if (e.key === 'ArrowUp') setIndex((i) => Math.max(i - 1, 0))
              else if (e.key === 'Enter') pick(items[index])
              else if (e.key === 'Escape') props.onClose()
              else return
              e.preventDefault()
            }}
          />
        </div>
        <div className="palette-list" ref={list}>
          {items.length === 0 && <div className="palette-item muted">{isPick ? T.palette.noMatch : isCmd ? T.palette.noCommand : T.palette.noDoc}</div>}
          {items.map((it, i) => (
            <div
              key={it.key}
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
          ))}
        </div>
      </div>
    </div>
  )
}
