// CodeMirror 用の s_... / h_... インライン自然言語チップ拡張と DOM フォーマッタ（ADR 0122・0134）。
import { EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { T } from '../i18n/index.ts'
import { chipDisplayText, shouldExpandChipAtRanges, tokenizeLeanRefs, type ResolvedRef } from '../leanDisplay.ts'

export interface ChipConfig {
  labelMap: ReadonlyMap<string, string>
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  readable: boolean
  onJump?: (id: string) => void
}

export const setChipConfig = StateEffect.define<ChipConfig>()
const setFocusEffect = StateEffect.define<boolean>()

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

export function createChipExtension(initial: ChipConfig) {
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

export function appendChipFormattedText(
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
