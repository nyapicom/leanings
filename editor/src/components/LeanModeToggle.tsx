// Lean 表示の「本文チップ / 生 ID」切替ボタン（ADR 0122・0134）。
import { T } from '../i18n/index.ts'

export function LeanModeToggle(props: { readable: boolean; onToggle: () => void }) {
  const { readable, onToggle } = props
  return (
    <button
      type="button"
      className={`lean-mode-btn${readable ? ' on' : ''}`}
      title={T.leanEditor.readableToggleTitle}
      aria-pressed={readable}
      onClick={onToggle}
    >
      {readable ? T.leanEditor.modeChips : T.leanEditor.modeRaw}
    </button>
  )
}
