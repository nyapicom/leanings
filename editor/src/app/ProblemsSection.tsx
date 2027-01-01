// 右パネルの「問題」節：配置の警告・循環インポート・Lean 診断エラーの一覧と一括コピー。
import { useMemo } from 'react'
import { T } from '../i18n/index.ts'
import type { Outline } from '../model.ts'
import { cycleFix, type ScopeNeed } from '../workspace.ts'
import type { Diagnostic } from '../lsp.ts'
import { LeanRichText, type LeanRichContext } from '../LeanCodeEditor.tsx'
import { CopyButton } from '../CopyButton.tsx'
import { relativeTo } from '../util.ts'

const short = (t: string, max: number) => (t.length > max ? t.slice(0, max) + '…' : t)

export function ProblemsSection(
  props: LeanRichContext & {
    workspace: string
    outline: Outline
    warnings: readonly string[]
    cycles: readonly ScopeNeed[]
    problems: readonly string[]
    otherDiags: readonly { path: string; d: Diagnostic }[]
    label: (id: string) => string
    onFixCycle: (c: ScopeNeed) => void
  },
) {
  const {
    workspace,
    outline,
    warnings,
    cycles,
    problems,
    otherDiags,
    label,
    onFixCycle,
    labelMap,
    chipLabelMap,
    formalMap,
    readable,
    onJump,
  } = props

  const problemCount = problems.length + otherDiags.length + warnings.length + cycles.length
  const cycleFixes = useMemo(
    () => (cycles.length ? cycles.map((c) => cycleFix(outline, c, '')) : []),
    [outline, cycles],
  )
  const problemsCopyText =
    problemCount > 0
      ? [
          ...warnings,
          ...cycles.map((c) => T.app.scopeCycle(short(label(c.by), 30), short(label(c.uses), 30))),
          ...problems,
          ...otherDiags.map(({ path, d }) => T.app.fileLine(relativeTo(workspace, path), d.range.start.line + 1, d.message)),
        ].join('\n')
      : ''

  return (
    <section className="problems">
      <h3 className="problems-head">
        <span>
          {T.app.problems}
          {problemCount > 0 && <span className="count">{problemCount}</span>}
        </span>
        {problemCount > 0 && <CopyButton text={problemsCopyText} className="copy-mini" />}
      </h3>
      {problemCount === 0 && <div className="muted">{T.app.noProblems}</div>}
      {warnings.map((w, i) => (
        <div key={`w${i}`} className="problem warning">
          {w}
        </div>
      ))}
      {cycles.map((c, i) => {
        const fix = cycleFixes[i]
        return (
          <div key={`c${i}`} className="problem">
            {T.app.scopeCycle(short(label(c.by), 30), short(label(c.uses), 30))}
            {fix && (
              <button
                className="fix"
                onClick={() => onFixCycle(c)}
                title={T.app.fixCycleTitle(short(label(fix.moved[0]), 30), fix.moved.length)}
              >
                {T.app.fixCycle}
              </button>
            )}
          </div>
        )
      })}
      {problems.map((p, i) => (
        <div key={i} className="problem">
          {p}
        </div>
      ))}
      {otherDiags.map(({ path, d }, i) => (
        <div key={i} className="problem">
          <LeanRichText
            text={T.app.fileLine(relativeTo(workspace, path), d.range.start.line + 1, d.message)}
            labelMap={labelMap}
            chipLabelMap={chipLabelMap}
            formalMap={formalMap}
            readable={readable}
            onJump={onJump}
          />
        </div>
      ))}
    </section>
  )
}
