// 設定の画面（ADR 0025）。節ごとに左に並べ、キーボードだけで操作できる。
// ⌘, で開く。パレットの「AI の設定…」は AI の節を開く。
import { langNames, langSetting, setLangSetting, T, type Lang, type LangSetting } from './i18n/index.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { aiLabel, effortsOf, moveAi, withModel, type AiChoice, type AiEntry, type AiSettings } from './ai.ts'
import { groupCommands, targetLabels, type AiCommand } from './commands.ts'
import { mathlibProgressText, type MathlibProgress } from './mathlib.ts'
import { presetRelations, relationLaws, relationStyles, type Relation, type RelationLaw, type RelationStyle } from './model.ts'
import { LeanCodeEditor } from './LeanCodeEditor.tsx'
import { isIme, joinPath } from './util.ts'

export type SettingsSection = 'general' | 'ai' | 'commands' | 'workspace' | 'relations'

const sections: { id: SettingsSection; title: string }[] = [
  { id: 'general', title: T.settings.general },
  { id: 'ai', title: T.settings.ai },
  { id: 'commands', title: T.settings.commands },
  { id: 'workspace', title: T.settings.workspace },
  { id: 'relations', title: T.settings.relations },
]

export function Settings(props: {
  section: SettingsSection
  onSection: (s: SettingsSection) => void
  onClose: () => void
  general: GeneralSectionProps
  ai: AiSectionProps
  workspace: WorkspaceSectionProps
  commands: CommandsSectionProps
  relations: RelationsSectionProps
}) {
  const nav = useRef<HTMLDivElement>(null)
  // 開いたら左の節に置く（↑↓ で節を選び、Tab で中へ）
  useEffect(() => {
    nav.current?.querySelector<HTMLButtonElement>('button.selected')?.focus()
  }, [])
  const step = (d: number) => {
    const i = sections.findIndex((s) => s.id === props.section)
    const next = sections[(i + d + sections.length) % sections.length].id
    props.onSection(next)
    requestAnimationFrame(() => nav.current?.querySelector<HTMLButtonElement>(`button[data-section="${next}"]`)?.focus())
  }
  let body: ReactNode
  if (props.section === 'general') body = <GeneralSection {...props.general} />
  else if (props.section === 'ai') body = <AiSection {...props.ai} />
  else if (props.section === 'commands') body = <CommandsSection {...props.commands} />
  else if (props.section === 'relations') body = <RelationsSection {...props.relations} />
  else body = <WorkspaceSection {...props.workspace} />

  return (
    <div className="report-backdrop settings-backdrop" onMouseDown={props.onClose}>
      <div
        className="report settings"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="report-head">
          <strong>{T.settings.title}</strong>
          <button className="btn-ghost" onClick={props.onClose}>
            {T.common.close}
          </button>
        </div>
        <div className="settings-main">
          <div
            className="settings-nav"
            ref={nav}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                step(e.key === 'ArrowDown' ? 1 : -1)
              }
            }}
          >
            {sections.map((s) => (
              <button
                key={s.id}
                data-section={s.id}
                className={s.id === props.section ? 'selected' : ''}
                tabIndex={s.id === props.section ? 0 : -1}
                onClick={() => props.onSection(s.id)}
              >
                {s.title}
              </button>
            ))}
          </div>
          <div className="settings-body">{body}</div>
        </div>
      </div>
    </div>
  )
}

// ---- AI（ADR 0023）：使える AI の一覧、優先順位、有効無効、ユーザーのコマンドを足す ----

export interface AiSectionProps {
  entries: AiEntry[]
  settings: AiSettings
  detecting: boolean
  searched: string[]
  onChange: (s: AiSettings) => void
  onDetect: () => void
}

function AiSection(props: AiSectionProps) {
  const { entries, settings: s } = props
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  /** 動かした後に、その行へキーボードの焦点を戻す */
  const [focusId, setFocusId] = useState<string | null>(null)
  const rows = useRef(new Map<string, HTMLDivElement>())
  useEffect(() => {
    if (focusId) rows.current.get(focusId)?.focus()
  }, [focusId, entries])
  const toggle = (id: string, on: boolean) =>
    props.onChange({ ...s, disabled: on ? s.disabled.filter((x) => x !== id) : [...s.disabled, id] })
  const move = (i: number, d: number) => {
    if (i + d < 0 || i + d >= entries.length) return
    setFocusId(entries[i].id)
    props.onChange({ ...s, order: moveAi(entries, i, d) })
  }
  const add = () => {
    if (!name.trim() || !command.trim()) return
    const id = `custom-${Date.now().toString(36)}`
    props.onChange({ ...s, custom: [...s.custom, { id, name: name.trim(), command: command.trim() }] })
    setName('')
    setCommand('')
  }
  const remove = (id: string) =>
    props.onChange({
      ...s,
      custom: s.custom.filter((c) => c.id !== id),
      order: s.order.filter((x) => x !== id),
      disabled: s.disabled.filter((x) => x !== id),
    })
  const first = entries.find((e) => e.enabled && e.available)
  const choose = (id: string, c: AiChoice) => props.onChange({ ...s, choice: { ...s.choice, [id]: c } })

  return (
    <div className="settings-pane">
      <section className="settings-group">
        <div className="settings-head">
          <h3>{T.settings.aiHead}</h3>
          <button className="link" onClick={props.onDetect} disabled={props.detecting}>
            {props.detecting ? T.settings.detecting : T.settings.detectAgain}
          </button>
        </div>
        <div className="settings-note">
          {T.settings.aiNote(first ? aiLabel(first) : T.common.none)}
        </div>
        <div className="settings-list">
          {entries.map((e, i) => (
            <div
              key={e.id}
              ref={(el) => void (el ? rows.current.set(e.id, el) : rows.current.delete(e.id))}
              tabIndex={0}
              className={`ai-row${e.available ? '' : ' unavailable'}`}
              onKeyDown={(ev) => {
                if (ev.target !== ev.currentTarget) return
                if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
                  ev.preventDefault()
                  move(i, ev.key === 'ArrowUp' ? -1 : 1)
                } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
                  ev.preventDefault()
                  const next = entries[i + (ev.key === 'ArrowUp' ? -1 : 1)]
                  if (next) rows.current.get(next.id)?.focus()
                } else if (ev.key === ' ') {
                  ev.preventDefault()
                  toggle(e.id, !e.enabled)
                } else if ((ev.key === 'Backspace' || ev.key === 'Delete') && e.command) {
                  ev.preventDefault()
                  remove(e.id)
                }
              }}
            >
              <span className="ai-move">
                <button className="link" tabIndex={-1} disabled={i === 0} onClick={() => move(i, -1)} title={T.settings.up}>
                  ▲
                </button>
                <button className="link" tabIndex={-1} disabled={i === entries.length - 1} onClick={() => move(i, 1)} title={T.settings.down}>
                  ▼
                </button>
              </span>
              <input type="checkbox" tabIndex={-1} checked={e.enabled} onChange={(ev) => toggle(e.id, ev.target.checked)} title={T.settings.use} />
              <span className="ai-name">{e.name}</span>
              <span className="ai-detail">{e.detail}</span>
              {e.known && e.available && <ModelPicker entry={e} onChange={(c) => choose(e.id, c)} />}
              {e.command && (
                <button className="link" tabIndex={-1} onClick={() => remove(e.id)} title={T.settings.removeTitle}>
                  {T.settings.remove}
                </button>
              )}
            </div>
          ))}
        </div>
        {(entries.some((e) => e.known && !e.available) || props.searched.length > 0) && (
          <div className="ai-path-hint">
            {entries.some((e) => e.known && !e.available) && (
              <div className="settings-note">{T.settings.aiPathHint}</div>
            )}
            {props.searched.length > 0 && (
              <details className="ai-path-details">
                <summary>{T.settings.aiSearched(props.searched.length)}</summary>
                <pre className="ai-path-list">{props.searched.join('\n')}</pre>
              </details>
            )}
          </div>
        )}
      </section>
      <section className="settings-group">
        <div className="settings-note">
          {T.settings.addAi}
          <code>ollama run qwen3</code>
          {T.common.sep}
          <code>llm -m gpt-5</code>
          {T.settings.addAiEnd}
        </div>
        <div className="ai-add">
          <input className="ai-add-name" placeholder={T.settings.name} value={name} onChange={(e) => setName(e.target.value)} />
          <input placeholder={T.settings.command} value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => !isIme(e) && e.key === 'Enter' && add()} />
          <button onClick={add} disabled={!name.trim() || !command.trim()}>
            {T.settings.add}
          </button>
        </div>
      </section>
    </div>
  )
}

/** モデルと推論の強さを選ぶ（ADR 0100）。候補がなければ名前を手で書く。空は CLI の既定 */
function ModelPicker({ entry: e, onChange }: { entry: AiEntry; onChange: (c: AiChoice) => void }) {
  const model = e.choice.model ?? ''
  const efforts = effortsOf(e)
  return (
    <span className="ai-model">
      {e.models.length ? (
        <select value={model} onChange={(ev) => onChange(withModel(e, ev.target.value))} title={T.settings.model}>
          <option value="">{T.settings.modelDefault}</option>
          {e.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          {model && !e.models.some((m) => m.id === model) && <option value={model}>{model}</option>}
        </select>
      ) : (
        <input
          key={model}
          className="ai-model-name"
          placeholder={T.settings.modelDefault}
          title={T.settings.modelName}
          defaultValue={model}
          onBlur={(ev) => ev.target.value.trim() !== model && onChange(withModel(e, ev.target.value.trim()))}
          onKeyDown={(ev) => !isIme(ev) && ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()}
        />
      )}
      {efforts.length > 0 && (
        <select value={e.choice.effort ?? ''} onChange={(ev) => onChange({ ...e.choice, effort: ev.target.value || undefined })} title={T.settings.effort}>
          <option value="">{T.settings.effortDefault}</option>
          {efforts.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      )}
    </span>
  )
}

// ---- 一般：表示の言語（ADR 0060）・アプリと更新（ADR 0145） ----

export interface UpdateInfo {
  current: string
  latest: string
  hasUpdate: boolean
  releaseUrl: string
  downloadUrl: string | null
}

export interface GeneralSectionProps {
  version: string
  update: UpdateInfo | null
  checking: boolean
  error: string | null
  onCheckUpdate: () => void
  onOpenUrl: (url: string) => void
}

const fmtVer = (v: string) => (!v ? '' : v.startsWith('v') || v.startsWith('V') ? v : `v${v}`)

function GeneralSection(props: GeneralSectionProps) {
  const cur = langSetting()
  const options: [LangSetting, string][] = [['auto', T.cmd.langAuto], ...(Object.entries(langNames) as [Lang, string][])]
  const { update } = props
  const primaryUrl = update ? update.downloadUrl ?? update.releaseUrl : null
  const showNotes = !!(update && update.downloadUrl && update.downloadUrl !== update.releaseUrl)
  return (
    <div className="settings-pane">
      <section className="settings-group">
        <h3>{T.settings.language}</h3>
        <div className="settings-note">{T.settings.languageNote}</div>
        <select value={cur} onChange={(e) => setLangSetting(e.target.value as LangSetting)}>
          {options.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      </section>
      <section className="settings-group">
        <div className="settings-head">
          <h3>{T.settings.updateHead}</h3>
          <button className="link" onClick={props.onCheckUpdate} disabled={props.checking}>
            {props.checking ? T.settings.checkingUpdate : T.settings.checkUpdate}
          </button>
        </div>
        {props.version && <div className="settings-note">{T.settings.currentVersion(fmtVer(props.version))}</div>}
        {props.error && <div className="settings-note error-text">{props.error}</div>}
        {!props.error && update && !update.hasUpdate && (
          <div className="settings-note">{T.settings.upToDate(fmtVer(update.latest))}</div>
        )}
        {!props.error && update?.hasUpdate && primaryUrl && (
          <>
            <div className="settings-note update-available-text">{T.settings.updateAvailable(fmtVer(update.latest))}</div>
            <div className="settings-note">{T.settings.updateInstallNote}</div>
            <div className="settings-actions">
              <button className="btn-primary" onClick={() => props.onOpenUrl(primaryUrl)}>
                {T.settings.updateDownload}
              </button>
              {showNotes && (
                <button onClick={() => props.onOpenUrl(update.releaseUrl)}>
                  {T.settings.updateNotes}
                </button>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}

// ---- ワークスペース（ADR 0018） ----

export interface WorkspaceSectionProps {
  path: string
  docCount: number
  onOpen: () => void
  /** 新しいワークスペースを作る（ADR 0065） */
  onNew: () => void
  /** ガイド（説明の文書）を独立ワークスペースで開く */
  onGuide: () => void
  onRefresh: () => void
  /** Mathlib を使うなら import するモジュール（ADR 0069・0070） */
  mathlib: string[] | null
  /** Mathlib を取ってきている間の進み具合（ADR 0071） */
  progress: MathlibProgress | null
  onMathlib: () => void
  onAddModule: () => void
  onRemoveModule: (m: string) => void
  /** バックアップの方式（ADR 0097） */
  backup: BackupMode | null
  gitReady: boolean
  onBackup: (m: BackupMode) => void
  onRestore: () => void
}

export type BackupMode = 'files' | 'git-auto' | 'git-manual'
export const BACKUP_MODES: BackupMode[] = ['files', 'git-auto', 'git-manual']

function WorkspaceSection(props: WorkspaceSectionProps) {
  return (
    <div className="settings-pane">
      <section className="settings-group">
        <h3>{T.settings.wsHead}</h3>
        <div className={`ws-path${props.path ? '' : ' muted'}`}>{props.path || T.settings.wsNotOpen}</div>
        <div className="settings-note">{T.settings.wsDocs(props.docCount)}</div>
        <div className="settings-actions">
          <button onClick={props.onOpen}>{T.settings.openFolder}</button>
          <button onClick={props.onNew}>{T.cmd.newWorkspace}</button>
          <button onClick={props.onRefresh} disabled={!props.path}>
            {T.cmd.refreshDocs}
          </button>
          <button onClick={props.onGuide}>
            {T.cmd.openGuide}
          </button>
        </div>
      </section>
      {props.path && props.backup && (
        <section className="settings-group">
          <h3>{T.settings.backupHead}</h3>
          <div className="settings-list">
            {BACKUP_MODES.map((m) => {
              const off = m !== 'files' && !props.gitReady
              return (
                <label key={m} className="settings-radio">
                  <input type="radio" name="backup" checked={props.backup === m} disabled={off} onChange={() => props.onBackup(m)} />
                  {T.settings.backupModes[m]}
                  <div className="settings-note">{off ? T.settings.noGit : T.settings.backupNotes[m]}</div>
                </label>
              )
            })}
          </div>
          {props.backup === 'files' && (
            <div className="settings-actions">
              <button onClick={props.onRestore}>{T.cmd.restoreBackup}</button>
            </div>
          )}
        </section>
      )}
      <section className="settings-group">
        <h3>Mathlib</h3>
        <div className="settings-note">{T.settings.mathlib(!!props.mathlib)}</div>
        {props.mathlib && (
          <ul className="mathlib-modules">
            {props.mathlib.length === 0 && <li className="muted">{T.app.noMathlibModules}</li>}
            {props.mathlib.map((m) => (
              <li key={m}>
                <code>{m}</code>
                <button className="link" onClick={() => props.onRemoveModule(m)}>{T.settings.removeModule}</button>
              </li>
            ))}
          </ul>
        )}
        {props.progress && (
          <div className="mathlib-progress">
            <div className="settings-note">{mathlibProgressText(props.progress)}</div>
            {/* 割合が分からない段階（clone・展開）は value を渡さず、動き続ける棒にする */}
            <progress max={props.progress.total || undefined} value={props.progress.total ? props.progress.done : undefined} />
          </div>
        )}
        <div className="settings-actions">
          {props.mathlib && <button onClick={props.onAddModule}>{T.cmd.addMathlibModule}</button>}
          <button onClick={props.onMathlib} disabled={!props.path || !!props.progress}>
            {props.mathlib ? T.cmd.stopMathlib : T.cmd.useMathlib}
          </button>
        </div>
      </section>
    </div>
  )
}

// ---- AI のコマンド（ADR 0026） ----

export interface CommandsSectionProps {
  commands: AiCommand[]
  workspace: string
  onNew: () => void
  /** 組み込みのコマンドをワークスペースに写す（同じ名前なので、写したものが組み込みに代わる） */
  onCustomize: (c: AiCommand) => void
  /** ワークスペースのコマンドのファイルを既定のアプリで開く */
  onOpen: (c: AiCommand) => void
  onReload: () => void
}

function CommandsSection(props: CommandsSectionProps) {
  const dir = props.workspace ? joinPath(props.workspace, '.leanings', 'commands') : T.settings.noWorkspace
  /** 中身を開いているコマンド */
  const [open, setOpen] = useState<string | null>(null)
  const rows = useRef<(HTMLDivElement | null)[]>([])
  return (
    <div className="settings-pane">
      <section className="settings-group">
        <div className="settings-head">
          <h3>{T.settings.commands}</h3>
          <button className="link" onClick={props.onReload}>
            {T.settings.reload}
          </button>
        </div>
        <div className="settings-note">
          {T.settings.commandsNote1}
          <code>{dir}</code>
          {T.settings.commandsNote2}
          <code>---</code>
          {T.settings.commandsNote3}
        </div>
        <div className="settings-list">
          {(() => {
            let flatIdx = 0
            return groupCommands(props.commands).map((g) => (
              <div key={g.group} className="settings-group">
                <div className="settings-group-head">{g.group}</div>
                {g.commands.map((c) => {
                  const i = flatIdx++
                  return (
                    <div
                      key={c.id}
                      ref={(el) => void (rows.current[i] = el)}
                      tabIndex={0}
                      className="ai-row command-row"
                      onClick={() => setOpen(open === c.id ? null : c.id)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setOpen(open === c.id ? null : c.id)
                        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                          e.preventDefault()
                          rows.current[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
                        }
                      }}
                    >
                      <div className="command-head">
                        <span className="ai-name">{open === c.id ? '▾' : '▸'} {c.title}</span>
                        <span className="ai-detail">
                          {c.error ? (
                            <span className="error-text">{c.error}</span>
                          ) : (
                            <>
                              {c.output === 'edits' ? T.settings.outputEdits(c.edits.map((x) => T.settings.scopes[x]).join(T.common.dot)) : T.settings.outputReport}
                              {T.common.dot}
                              {c.targets.map((t) => targetLabels[t]).join(' / ')}
                              {'　'}
                              {c.builtin ? T.settings.builtin : c.id}
                            </>
                          )}
                        </span>
                        {c.builtin ? (
                          <button
                            className="link"
                            disabled={!props.workspace}
                            title={T.settings.copyTitle}
                            onClick={(e) => {
                              e.stopPropagation()
                              props.onCustomize(c)
                            }}
                          >
                            {T.settings.copy}
                          </button>
                        ) : (
                          <button
                            className="link"
                            title={T.settings.openTitle}
                            onClick={(e) => {
                              e.stopPropagation()
                              props.onOpen(c)
                            }}
                          >
                            {T.settings.open}
                          </button>
                        )}
                      </div>
                      {open === c.id && <pre className="command-source">{c.source}</pre>}
                    </div>
                  )
                })}
              </div>
            ))
          })()}
        </div>
        <div className="settings-actions">
          <button onClick={props.onNew} disabled={!props.workspace}>
            {T.settings.newCommand}
          </button>
        </div>
      </section>
    </div>
  )
}

// ---- 書き手が宣言した関係（ADR 0077） ----

export interface RelationsSectionProps {
  relations: Relation[]
  onChange: (rs: Relation[]) => void
  labelMap?: ReadonlyMap<string, string>
  chipLabelMap?: ReadonlyMap<string, string>
  formalMap?: ReadonlyMap<string, string>
  readable?: boolean
}

const EMPTY_MAP: ReadonlyMap<string, string> = new Map()

function RelationsSection(props: RelationsSectionProps) {
  const { relations: rs, onChange, labelMap = EMPTY_MAP, chipLabelMap, formalMap, readable = true } = props
  const [name, setName] = useState('')
  const [label, setLabel] = useState('')
  const [symbol, setSymbol] = useState('')
  const [style, setStyle] = useState<RelationStyle>('tree')
  const [laws, setLaws] = useState<RelationLaw[]>([])
  const [meaning, setMeaning] = useState('')
  const okName = /^[A-Za-z][A-Za-z0-9_]*$/.test(name) && !rs.some((r) => r.name === name) && !presetRelations.some((p) => p.name === name)
  const toggleLaw = (cur: RelationLaw[] | undefined, law: RelationLaw): RelationLaw[] => {
    const list = cur ?? []
    return list.includes(law) ? list.filter((x) => x !== law) : [...list, law]
  }
  const add = () => {
    if (!okName || !label.trim() || !symbol.trim()) return
    const next: Relation = { name, label: label.trim(), symbol: symbol.trim(), style }
    if (laws.length) next.laws = laws
    if (meaning.trim()) next.meaning = meaning.trim()
    onChange([...rs, next])
    setName('')
    setLabel('')
    setSymbol('')
    setLaws([])
    setMeaning('')
  }
  const set = (i: number, patch: Partial<Relation>) =>
    onChange(
      rs.map((x, j) => {
        if (j !== i) return x
        const merged: Relation = { ...x, ...patch }
        if (!merged.laws?.length) delete merged.laws
        if (!merged.meaning?.trim()) delete merged.meaning
        return merged
      }),
    )
  const styleSelect = (v: RelationStyle, f: (s: RelationStyle) => void) => (
    <select value={v} onChange={(e) => f(e.target.value as RelationStyle)}>
      {relationStyles.map((s) => (
        <option key={s} value={s}>
          {T.settings.relStyles[s]}
        </option>
      ))}
    </select>
  )
  return (
    <div className="settings-pane">
      <section className="settings-group">
        <h3>{T.settings.relHead}</h3>
        <div className="settings-note">{T.settings.relNote}</div>
        {!rs.length && <div className="settings-empty">{T.settings.relNone}</div>}
        {rs.length > 0 && (
          <div className="rel-list">
            {rs.map((r, i) => (
              <div key={r.name} className="rel-card">
                <div className="rel-grid rel-row">
                  <input className="rel-symbol" value={r.symbol} title={T.settings.relSymbol} onChange={(e) => e.target.value.trim() && set(i, { symbol: e.target.value.trim() })} />
                  <input value={r.label} title={T.settings.relLabel} onChange={(e) => e.target.value.trim() && set(i, { label: e.target.value })} />
                  <code className="rel-name" title={r.name}>{r.name}</code>
                  {styleSelect(r.style, (s) => set(i, { style: s }))}
                  <button className="btn-ghost rel-remove" onClick={() => onChange(rs.filter((_, j) => j !== i))}>
                    {T.settings.remove}
                  </button>
                </div>
                <div className="rel-extra">
                  <div className="rel-laws">
                    <span className="muted">{T.settings.relLaws}:</span>
                    {relationLaws.map((law) => (
                      <label key={law} className="rel-law-chip">
                        <input
                          type="checkbox"
                          checked={!!r.laws?.includes(law)}
                          onChange={() => set(i, { laws: toggleLaw(r.laws, law) })}
                        />
                        {T.settings.relLawLabels[law]}
                      </label>
                    ))}
                  </div>
                  <div className="rel-meaning-editor" title={T.settings.relMeaningLabel}>
                    <LeanCodeEditor
                      value={r.meaning ?? ''}
                      placeholder={T.settings.relMeaning}
                      labelMap={labelMap}
                      chipLabelMap={chipLabelMap}
                      formalMap={formalMap}
                      readable={readable}
                      compact
                      expandable={false}
                      showHint={false}
                      onChange={(next) => set(i, { meaning: next.replace(/\s*\n\s*/g, ' ') })}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="settings-group">
        <div className="rel-grid">
          <input className="rel-symbol" placeholder={T.settings.relSymbol} value={symbol} onChange={(e) => setSymbol(e.target.value)} />
          <input placeholder={T.settings.relLabel} value={label} onChange={(e) => setLabel(e.target.value)} />
          <input
            placeholder={T.settings.relName}
            value={name}
            aria-invalid={!!name && !okName}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => !isIme(e) && e.key === 'Enter' && add()}
          />
          {styleSelect(style, setStyle)}
          <button onClick={add} disabled={!okName || !label.trim() || !symbol.trim()}>
            {T.settings.add}
          </button>
        </div>
        <div className="rel-extra rel-extra-add">
          <div className="rel-laws">
            <span className="muted">{T.settings.relLaws}:</span>
            {relationLaws.map((law) => (
              <label key={law} className="rel-law-chip">
                <input type="checkbox" checked={laws.includes(law)} onChange={() => setLaws((cur) => toggleLaw(cur, law))} />
                {T.settings.relLawLabels[law]}
              </label>
            ))}
          </div>
          <div className="rel-meaning-editor">
            <LeanCodeEditor
              value={meaning}
              placeholder={T.settings.relMeaning}
              labelMap={labelMap}
              chipLabelMap={chipLabelMap}
              formalMap={formalMap}
              readable={readable}
              compact
              expandable={false}
              showHint={false}
              onChange={(next) => setMeaning(next.replace(/\s*\n\s*/g, ' '))}
              onModEnter={add}
            />
          </div>
        </div>
        {name && !okName && <div className="settings-note error-text">{T.settings.relBadName}</div>}
      </section>
    </div>
  )
}
