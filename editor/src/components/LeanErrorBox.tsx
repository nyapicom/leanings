// Lean エラー表示＋位置ジャンプ・AI 修正・1 クリックコピーの共通ボックス（ADR 0134）。
import { T } from '../i18n/index.ts'
import { CopyButton } from '../CopyButton.tsx'
import { LeanRichText, type LeanRichContext } from '../lean-editor/LeanRichText.tsx'

export function LeanErrorBox(
  props: LeanRichContext & {
    error: string
    checking?: boolean
    onJumpToError?: () => void
    onFixLeanError?: () => void
    backToEditor?: (el?: EventTarget | null) => void
  },
) {
  const { error, checking, onJumpToError, onFixLeanError, backToEditor, labelMap, chipLabelMap, formalMap, readable, onJump } = props
  return (
    <div className={`error error-box${checking ? ' stale' : ''}`}>
      <div className="error-text">
        <LeanRichText
          text={error}
          labelMap={labelMap}
          chipLabelMap={chipLabelMap}
          formalMap={formalMap}
          readable={readable}
          onJump={onJump}
        />
      </div>
      <div className="error-box-actions">
        {onJumpToError && (
          <button type="button" className="copy-mini" onClick={onJumpToError}>
            {T.panel.jumpToError}
          </button>
        )}
        {onFixLeanError && (
          <button
            type="button"
            className="copy-mini"
            onClick={(e) => {
              onFixLeanError()
              backToEditor?.(e.currentTarget)
            }}
          >
            {T.panel.fixWithAi}
          </button>
        )}
        <CopyButton text={error} className="copy-mini" />
      </div>
    </div>
  )
}
