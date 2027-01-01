// 右パネルの「形式化」節：宣言テンプレート挿入・LeanCodeEditor・宣言名チップ・エラー・ズレ通知。
import { useRef } from 'react'
import { T } from '../i18n/index.ts'
import { displayText, type Sentence } from '../model.ts'
import type { StaleInfo } from '../staleFormal.ts'
import type { ExtraDiagWithSource } from '../hooks/useWorkspace.ts'
import { LeanCodeEditor, type LeanCodeEditorHandle, type LeanRichContext } from '../LeanCodeEditor.tsx'
import { LeanModeToggle } from '../components/LeanModeToggle.tsx'
import { LeanErrorBox } from '../components/LeanErrorBox.tsx'
import { localDiagsFor, lspPropsFor, type LeanQueryHandlers, type SentenceChangeFn } from './types.ts'

export function FormalSection(
  props: LeanRichContext &
    LeanQueryHandlers & {
      sel: Sentence
      decls: readonly string[]
      error?: string
      extraDiags?: Record<string, ExtraDiagWithSource[]>
      stale?: StaleInfo
      checking: boolean
      checkSeq?: number
      label: (id: string) => string
      change: SentenceChangeFn
      onToggleReadable: () => void
      onFixFormal?: () => void
      onFixLeanError?: () => void
      onKeepFormal?: () => void
      backToEditor: (el?: EventTarget | null) => void
    },
) {
  const {
    sel,
    decls,
    error,
    extraDiags,
    stale,
    checking,
    checkSeq,
    label,
    change,
    onToggleReadable,
    onFixFormal,
    onFixLeanError,
    onKeepFormal,
    backToEditor,
    labelMap,
    chipLabelMap,
    formalMap,
    readable,
    onJump,
  } = props
  const formalEditorRef = useRef<LeanCodeEditorHandle | null>(null)
  const formalDiags = localDiagsFor(extraDiags, `formal:${sel.id}`, sel.formal ?? '')
  const firstFormalErr = formalDiags.find((d) => d.severity === 1)
  const visibleDecls = decls.filter((d) => d !== sel.id && !d.startsWith('inst'))

  return (
    <div className="panel-group">
      <div className="formal">
        <div className="formal-head">
          <div className="sub" title={T.panel.formalTitle}>
            {T.panel.formal}
            {sel.formal?.trim() ? ' ✓' : ''}
          </div>
          <div className="formal-head-actions">
            <select
              className="lean-decl-select"
              value=""
              title={T.panel.insertDeclTitle}
              aria-label={T.panel.insertDecl}
              onChange={(e) => {
                const kind = e.target.value
                if (!kind) return
                const templates: Record<string, string> = {
                  structure: `structure ${sel.id} where\n  field : Type`,
                  inductive: `inductive ${sel.id} where\n  | case1\n  | case2`,
                  class: `class ${sel.id} (α : Type) where\n  op : α → α`,
                  abbrev: `abbrev ${sel.id} := _`,
                  def: `def ${sel.id} (x : _) : _ :=\n  _`,
                  instance: `instance : _ where\n  _`,
                  opaque: `∷ Type`,
                }
                const tpl = templates[kind]
                if (!tpl) return
                const curText = sel.formal?.trim() ?? ''
                const next = curText ? `${curText}\n\n${tpl}` : tpl
                change((s) => void (s.formal = next), { render: !curText })
              }}
            >
              <option value="">{T.panel.insertDecl}</option>
              <option value="structure">structure</option>
              <option value="inductive">inductive</option>
              <option value="class">class</option>
              <option value="abbrev">abbrev</option>
              <option value="def">def</option>
              <option value="instance">instance</option>
              <option value="opaque">∷ opaque</option>
            </select>
            <LeanModeToggle readable={readable} onToggle={onToggleReadable} />
          </div>
        </div>
        <LeanCodeEditor
          ref={formalEditorRef}
          value={sel.formal ?? ''}
          placeholder={T.panel.formalPlaceholder}
          labelMap={labelMap}
          chipLabelMap={chipLabelMap}
          formalMap={formalMap}
          readable={readable}
          checking={checking}
          checkSeq={checkSeq}
          diagnostics={formalDiags}
          {...lspPropsFor(props, sel.id, 'formal')}
          onJump={onJump}
          onChange={(next) => {
            const had = !!sel.formal?.trim()
            const has = !!next.trim()
            change((s) => void (s.formal = next || null), { render: had !== has })
          }}
        />
        {visibleDecls.length > 0 && (
          <div className="formal-decls">
            <span className="muted">{T.panel.declsLabel}:</span>
            {visibleDecls.map((d) => (
              <code key={d} className="formal-decl-chip">{d}</code>
            ))}
          </div>
        )}
        {error && (
          <LeanErrorBox
            error={error}
            checking={checking}
            labelMap={labelMap}
            chipLabelMap={chipLabelMap}
            formalMap={formalMap}
            readable={readable}
            onJump={onJump}
            onJumpToError={firstFormalErr ? () => formalEditorRef.current?.focusOffset(firstFormalErr.from) : undefined}
            onFixLeanError={onFixLeanError}
            backToEditor={backToEditor}
          />
        )}
        {stale && (
          <div className="stale-box">
            <div>
              {stale.textChanged && stale.qualifiersChanged
                ? T.panel.staleBoth(displayText(stale.prevText, label))
                : stale.textChanged
                  ? T.panel.staleText(displayText(stale.prevText, label))
                  : T.panel.staleQualifiers}
            </div>
            <div className="stale-actions">
              {onFixFormal && (
                <button
                  className="btn-primary"
                  onClick={(e) => {
                    onFixFormal()
                    backToEditor(e.target)
                  }}
                >
                  {T.panel.staleFix}
                </button>
              )}
              {onKeepFormal && (
                <button
                  onClick={(e) => {
                    onKeepFormal()
                    backToEditor(e.target)
                  }}
                >
                  {T.panel.staleKeep}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
