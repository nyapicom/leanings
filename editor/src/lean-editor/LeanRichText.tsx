// エラー・ゴール・型・Lean ソース内の s_... / h_... ID を自然言語チップとして描画する（ADR 0122・0134）。
import { T } from '../i18n/index.ts'
import { chipDisplayText, tokenizeLeanRefs } from '../leanDisplay.ts'

export interface LeanRichContext {
  labelMap: ReadonlyMap<string, string>
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  readable: boolean
  onJump?: (id: string) => void
}

export function LeanRichText(props: LeanRichContext & { text: string; className?: string }) {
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
