// LeanCodeEditor 下部の補助情報表示（Try this 提案・警告/情報・定義元・Tactic/Term ゴール・ホバー）。
import { T } from '../i18n/index.ts'
import type { LeanDefinitionResult } from '../hooks/useWorkspace.ts'
import type { LocalDiagnostic } from '../leanDisplay.ts'
import { LeanRichText, type LeanRichContext } from './LeanRichText.tsx'

export interface LeanInfoResult {
  goals: string[] | null
  termGoal?: string | null
  hover: string | null
}

export function LeanInfoview(
  props: LeanRichContext & {
    diagnostics: readonly LocalDiagnostic[]
    isProof: boolean
    focused: boolean
    pinned: boolean
    checking: boolean
    info: LeanInfoResult
    pinnedInfo: LeanInfoResult
    externalDef: Extract<LeanDefinitionResult, { kind: 'external' }> | null
    onApplySuggestion: (d: LocalDiagnostic, replacement: string) => void
    onCloseExternalDef: () => void
    onTogglePin: () => void
  },
) {
  const {
    diagnostics,
    isProof,
    focused,
    pinned,
    checking,
    info,
    pinnedInfo,
    externalDef,
    onApplySuggestion,
    onCloseExternalDef,
    onTogglePin,
    labelMap,
    chipLabelMap,
    formalMap,
    readable,
    onJump,
  } = props

  const richProps: LeanRichContext = { labelMap, chipLabelMap, formalMap, readable, onJump }
  const tryThisItems = diagnostics.flatMap((d) => d.suggestions.map((s) => ({ diag: d, sug: s })))
  const nonErrorDiags = diagnostics.filter((d) => d.severity === 2 || (d.severity === 3 && d.suggestions.length === 0))
  const activeInfo = focused ? info : pinned ? pinnedInfo : info
  const hasTacticGoals = isProof && activeInfo.goals !== null
  const hasTermGoal = !hasTacticGoals && !!activeInfo.termGoal
  const showGoalsBox = (focused || pinned) && (hasTacticGoals || hasTermGoal)
  const showHover = focused && !!info.hover && (!hasTacticGoals || !info.goals?.length) && !hasTermGoal

  return (
    <>
      {tryThisItems.length > 0 && (
        <div className="lean-trythis-box">
          <div className="lean-infoview-head">{T.leanEditor.tryThis}</div>
          {tryThisItems.map(({ diag, sug }, i) => (
            <div key={i} className="lean-trythis-row">
              <button
                className="lean-trythis-btn"
                title={T.leanEditor.applySuggestionTitle(sug.replacement)}
                onClick={() => onApplySuggestion(diag, sug.replacement)}
              >
                {T.leanEditor.applySuggestion}
              </button>
              <code className="lean-trythis-code">
                <LeanRichText text={sug.label} {...richProps} />
              </code>
            </div>
          ))}
        </div>
      )}
      {nonErrorDiags.map((d, i) => (
        <div key={i} className={`lean-diag-note sev-${d.severity}`}>
          <span className="lean-diag-badge">{d.severity === 2 ? T.leanEditor.warning : T.leanEditor.info}</span>
          <span className="lean-diag-msg">
            <LeanRichText text={d.message} {...richProps} />
          </span>
        </div>
      ))}
      {externalDef && (
        <div className="lean-def-box">
          <div className="lean-def-head">
            <span>
              {T.leanEditor.definition}: <code title={externalDef.path}>{externalDef.label}</code>
            </span>
            <button onClick={onCloseExternalDef} title={T.leanEditor.closeDef}>
              ×
            </button>
          </div>
          {externalDef.hover && (
            <pre className="lean-infoview-goal">
              <LeanRichText text={externalDef.hover} {...richProps} />
            </pre>
          )}
        </div>
      )}
      {showGoalsBox && (
        <div className={`lean-infoview${pinned ? ' pinned' : ''}${checking ? ' stale' : ''}`} aria-live="polite">
          <div className="lean-infoview-head">
            <span>{hasTacticGoals ? T.leanEditor.goals : T.leanEditor.termGoal}</span>
            <span className="lean-infoview-actions">
              {checking && <span className="lean-checking-pill">{T.leanEditor.checking}</span>}
              <button
                type="button"
                className={`lean-pin-btn${pinned ? ' on' : ''}`}
                title={pinned ? T.leanEditor.unpinGoals : T.leanEditor.pinGoals}
                aria-pressed={pinned}
                onMouseDown={(e) => e.preventDefault()}
                onClick={onTogglePin}
              >
                📌
              </button>
            </span>
          </div>
          {hasTacticGoals ? (
            activeInfo.goals!.length === 0 ? (
              <div className="lean-infoview-done">{T.leanEditor.noGoals}</div>
            ) : (
              activeInfo.goals!.map((g, i) => (
                <pre key={i} className="lean-infoview-goal">
                  <LeanRichText text={g} {...richProps} />
                </pre>
              ))
            )
          ) : (
            <pre className="lean-infoview-goal">
              <LeanRichText text={activeInfo.termGoal!} {...richProps} />
            </pre>
          )}
        </div>
      )}
      {showHover && (
        <div className={`lean-hover-box${checking ? ' stale' : ''}`}>
          <pre className="lean-infoview-goal">
            <LeanRichText text={info.hover!} {...richProps} />
          </pre>
        </div>
      )}
    </>
  )
}
