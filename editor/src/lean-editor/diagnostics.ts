// CodeMirror 用のインライン診断波線とホバーツールチップ（ADR 0129・0134）。
import { EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, hoverTooltip, type DecorationSet, type Tooltip } from '@codemirror/view'
import { tokenizeLeanRefs, type LocalDiagnostic } from '../leanDisplay.ts'
import { appendChipFormattedText } from './chips.ts'

export const setDiagnosticsEffect = StateEffect.define<readonly LocalDiagnostic[]>()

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

export function createDiagExtension(initial: readonly LocalDiagnostic[]) {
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

export function createHoverExtension(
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
