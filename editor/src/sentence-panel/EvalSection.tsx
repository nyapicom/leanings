// 右パネルの「Lean で試す」節：#eval / #check / #print axioms のライブ試行（ADR 0131）。
import { useState } from 'react'
import { T } from '../i18n/index.ts'
import type { EvalResult } from '../lsp.ts'
import { LeanCodeEditor, LeanRichText, type LeanRichContext } from '../LeanCodeEditor.tsx'

export function EvalSection(
  props: LeanRichContext & {
    sentenceId: string
    provedTheoremNames: readonly string[]
    runLeanEval: (sentenceId: string, code: string) => Promise<EvalResult>
  },
) {
  const { sentenceId, provedTheoremNames, runLeanEval, labelMap, chipLabelMap, formalMap, readable, onJump } = props
  const [evalCode, setEvalCode] = useState('')
  const [evalBusy, setEvalBusy] = useState(false)
  const [evalResult, setEvalResult] = useState<EvalResult | null>(null)
  const richProps: LeanRichContext = { labelMap, chipLabelMap, formalMap, readable, onJump }

  const executeEval = async (code: string) => {
    if (evalBusy || !code.trim()) return
    setEvalBusy(true)
    try {
      const res = await runLeanEval(sentenceId, code)
      setEvalResult(res)
    } finally {
      setEvalBusy(false)
    }
  }

  return (
    <div className="panel-group">
      <details
        className="eval-section"
        onKeyDown={(e) => {
          if (e.defaultPrevented) return
          if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.code === 'KeyR') {
            e.preventDefault()
            e.stopPropagation()
            void executeEval(evalCode)
          }
        }}
      >
        <summary className="sub">{T.panel.evalTitle}</summary>
        <div className="eval-quick">
          <button
            className="lean-mode-btn"
            disabled={evalBusy}
            onClick={() => {
              const cmd = `#check ${sentenceId}`
              setEvalCode(cmd)
              void executeEval(cmd)
            }}
          >
            {T.panel.evalCheckBtn}
          </button>
          {provedTheoremNames.length > 0 && (
            <button
              className="lean-mode-btn"
              disabled={evalBusy}
              onClick={() => {
                const cmd = provedTheoremNames.map((n) => `#print axioms ${n}`).join('\n')
                setEvalCode(cmd)
                void executeEval(cmd)
              }}
            >
              {T.panel.evalAxiomsBtn}
            </button>
          )}
          <button
            className="lean-mode-btn"
            disabled={evalBusy}
            onClick={() => {
              const cmd = `#eval ${sentenceId}`
              setEvalCode(cmd)
            }}
          >
            {T.panel.evalEvalBtn}
          </button>
        </div>
        <LeanCodeEditor
          value={evalCode}
          placeholder={T.panel.evalPlaceholder}
          {...richProps}
          compact
          expandable={false}
          showHint={false}
          onChange={(next) => setEvalCode(next)}
          onModR={(code) => void executeEval(code)}
        />
        <div className="eval-actions">
          <button
            className="btn-primary"
            disabled={evalBusy || !evalCode.trim()}
            onClick={() => void executeEval(evalCode)}
          >
            {evalBusy ? T.panel.evalRunning : T.panel.evalRun}
          </button>
        </div>
        {evalResult && (
          <div className="eval-output">
            {evalResult.messages.length === 0 ? (
              <div className="muted">{T.panel.evalEmpty}</div>
            ) : (
              evalResult.messages.map((m, i) => (
                <div key={i} className={`eval-msg eval-${m.severity}`}>
                  <LeanRichText text={m.text} {...richProps} />
                </div>
              ))
            )}
          </div>
        )}
      </details>
    </div>
  )
}
