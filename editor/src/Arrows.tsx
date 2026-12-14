// 依存の矢印（ADR 0083）：前提 → 結論（書いた組と証明が使った組）と、定義で使う文 → 使う文を、行の文末の右に弧で重ねる。
// 表示の層だけ。結論は最初の出現、前提は結論の行にいちばん近い出現（結論の下の ∵ の中の出現は木が示すので除く）
import { useEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { store } from './store.ts'
import { currentOcc } from './editor/view.ts'
import { dependencyEdges, type Edge } from './dependencies.ts'

/** y1・x1：前提の行（文末）、y2・x2：結論の行、x：間の行の文末のうち最も右 */
type Arc = { key: string; x1: number; y1: number; x2: number; y2: number; x: number; kind: Edge['kind']; on: boolean }

export function Arrows({ editor, wrap }: { editor: Editor; wrap: HTMLElement | null }) {
  const [arcs, setArcs] = useState<Arc[]>([])
  const [box, setBox] = useState({ w: 0, h: 0 })

  useEffect(() => {
    if (!wrap) return
    let raf = 0
    const measure = () => {
      raf = 0
      const root = editor.view.dom as HTMLElement
      const wr = wrap.getBoundingClientRect()
      // 行（li > p）ごとの、最初の行の高さの中ほどと文末の位置
      const rows = new Map<Element, { y: number; end: number }>()
      const range = document.createRange()
      for (const p of root.querySelectorAll('li > p')) {
        const r = p.getBoundingClientRect()
        range.selectNodeContents(p)
        const rects = [...range.getClientRects()]
        const end = rects.length ? Math.max(...rects.map((x) => x.right)) : r.left
        rows.set(p, { y: r.top - wr.top + wrap.scrollTop + 13, end: end - wr.left + wrap.scrollLeft })
      }
      const rowOf = (li: Element) => rows.get(li.querySelector(':scope > p')!)!
      const ends = [...rows.values()]
      const items = new Map<string, HTMLElement[]>()
      for (const li of root.querySelectorAll<HTMLElement>('li[data-id]')) {
        if (!li.querySelector(':scope > p')) continue
        const id = li.dataset.id!
        items.set(id, [...(items.get(id) ?? []), li])
      }
      const cur = currentOcc(editor)?.id
      const out: Arc[] = []
      for (const e of dependencyEdges(store.outline.sentences, store.derived, store.refs)) {
        const dst = items.get(e.dst)?.[0]
        if (!dst) continue
        const b = rowOf(dst)
        let a: { y: number; end: number } | null = null
        for (const li of items.get(e.src) ?? []) {
          if (dst.contains(li)) continue
          const r = rowOf(li)
          if (!a || Math.abs(r.y - b.y) < Math.abs(a.y - b.y)) a = r
        }
        if (!a) continue
        const lo = Math.min(a.y, b.y)
        const hi = Math.max(a.y, b.y)
        const x = Math.max(...ends.filter((r) => r.y >= lo && r.y <= hi).map((r) => r.end))
        out.push({ key: `${e.src}>${e.dst}`, x1: a.end, y1: a.y, x2: b.end, y2: b.y, x, kind: e.kind, on: cur === e.src || cur === e.dst })
      }
      setBox({ w: wrap.scrollWidth, h: wrap.scrollHeight })
      setArcs(out)
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure)
    }
    schedule()
    editor.on('transaction', schedule)
    const unsub = store.subscribe(schedule)
    const ro = new ResizeObserver(schedule)
    ro.observe(wrap)
    ro.observe(editor.view.dom)
    return () => {
      editor.off('transaction', schedule)
      unsub()
      ro.disconnect()
      if (raf) cancelAnimationFrame(raf)
    }
  }, [editor, wrap])

  if (!arcs.length) return null
  return (
    <svg className="dep-arrows" width={box.w} height={box.h} aria-hidden="true">
      {arcs.map((a) => {
        const b = Math.min(48, 14 + Math.abs(a.y2 - a.y1) * 0.1)
        const x = a.x + 6
        const x1 = a.x1 + 6
        const x2 = a.x2 + 6
        return (
          <g key={a.key} className={`dep-arc ${a.kind}${a.on ? ' on' : ''}`}>
            <path d={`M${x1},${a.y1} H${x} C${x + b},${a.y1} ${x + b},${a.y2} ${x},${a.y2} H${x2 + 6}`} />
            <path className="head" d={`M${x2},${a.y2} L${x2 + 7},${a.y2 - 3.5} L${x2 + 7},${a.y2 + 3.5} z`} />
          </g>
        )
      })}
    </svg>
  )
}
