// 設定の画面（ADR 0025）。節ごとに左に並べ、キーボードだけで操作できる。
// ⌘, で開く。パレットの「AI の設定…」は AI の節を開く。
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { moveAi, type AiEntry, type AiSettings } from './ai.ts'
import { targetLabels, type AiCommand } from './commands.ts'

export type SettingsSection = 'ai' | 'commands' | 'workspace'

const sections: { id: SettingsSection; title: string }[] = [
  { id: 'ai', title: 'AI' },
  { id: 'commands', title: 'AI のコマンド' },
  { id: 'workspace', title: 'ワークスペース' },
]

export function Settings(props: {
  section: SettingsSection
  onSection: (s: SettingsSection) => void
  onClose: () => void
  ai: AiSectionProps
  workspace: WorkspaceSectionProps
  commands: CommandsSectionProps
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
  if (props.section === 'ai') body = <AiSection {...props.ai} />
  else if (props.section === 'commands') body = <CommandsSection {...props.commands} />
  else body = <WorkspaceSection {...props.workspace} />

  return (
    <div className="report-backdrop settings-backdrop" onMouseDown={props.onClose}>
      <div
        className="report settings"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="report-head">
          <strong>設定</strong>
          <button className="link" onClick={props.onClose}>
            閉じる（Esc）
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

  return (
    <div className="ai-body">
      <div className="settings-head">
        <h3>使う AI と優先順位</h3>
        <button className="link" onClick={props.onDetect} disabled={props.detecting}>
          {props.detecting ? '探している…' : 'もう一度探す'}
        </button>
      </div>
      <div className="muted">
        上から順に、使えて有効な最初の AI を使う。いま使うのは {first ? first.name : '（なし）'}。行を選んで ⌥↑↓ で動かし、Space で使う・使わないを切り替える。
      </div>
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
            <button className="link" tabIndex={-1} disabled={i === 0} onClick={() => move(i, -1)} title="上へ（⌥↑）">
              ▲
            </button>
            <button className="link" tabIndex={-1} disabled={i === entries.length - 1} onClick={() => move(i, 1)} title="下へ（⌥↓）">
              ▼
            </button>
          </span>
          <input type="checkbox" tabIndex={-1} checked={e.enabled} onChange={(ev) => toggle(e.id, ev.target.checked)} title="使う（Space）" />
          <span className="ai-name">{e.name}</span>
          <span className="ai-detail">{e.detail}</span>
          {e.command && (
            <button className="link" tabIndex={-1} onClick={() => remove(e.id)} title="消す（Delete）">
              消す
            </button>
          )}
        </div>
      ))}
      <div className="ai-add">
        <div className="muted">
          ほかの AI を足す：プロンプトを標準入力で受け取り、答えを標準出力に出すコマンド（ログインシェルで動かす。例：<code>ollama run qwen3</code>、
          <code>llm -m gpt-5</code>）
        </div>
        <input placeholder="名前" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="コマンド" value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button onClick={add} disabled={!name.trim() || !command.trim()}>
          足す
        </button>
      </div>
    </div>
  )
}

// ---- ワークスペース（ADR 0018） ----

export interface WorkspaceSectionProps {
  path: string
  docCount: number
  onOpen: () => void
  onRefresh: () => void
}

function WorkspaceSection(props: WorkspaceSectionProps) {
  return (
    <div className="ai-body">
      <h3>ワークスペース（文書を探すフォルダ）</h3>
      <div className="ws-path">{props.path || '（開いていない）'}</div>
      <div className="muted">文書（import Leanings を含む .lean）：{props.docCount} 件</div>
      <div className="settings-actions">
        <button onClick={props.onOpen}>フォルダを開く…</button>
        <button onClick={props.onRefresh} disabled={!props.path}>
          文書の一覧を読み直す
        </button>
      </div>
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
  const dir = props.workspace ? `${props.workspace}/.leanings/commands/` : '（ワークスペースを開いていない）'
  /** 中身を開いているコマンド */
  const [open, setOpen] = useState<string | null>(null)
  const rows = useRef<(HTMLDivElement | null)[]>([])
  return (
    <div className="ai-body">
      <div className="settings-head">
        <h3>AI のコマンド</h3>
        <button className="link" onClick={props.onReload}>
          読み直す
        </button>
      </div>
      <div className="muted">
        パレット（⌘⇧P）から呼べる。組み込みのものと、ワークスペースの <code>{dir}</code> に置いた .md ファイル。ファイルの頭の{' '}
        <code>---</code> の間に title・output（report か edits）・targets（edits なら書き換えてよいもの edits も）を書き、残りに AI への手順を書く。組み込みのものを写して書き換えると、写したものが組み込みに代わる。行を選んで
        Enter で中身を見る。
      </div>
      {props.commands.map((c, i) => (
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
                  {c.output === 'edits' ? `書き換え案（${c.edits.map((x) => ({ text: '本文', children: '子', arrange: '子の並び', formal: '形式化', proof: '証明' })[x]).join('・')}）` : '報告'}・{c.targets.map((t) => targetLabels[t]).join('／')}
                  {'　'}
                  {c.builtin ? '組み込み' : c.id}
                </>
              )}
            </span>
            {c.builtin ? (
              <button
                className="link"
                disabled={!props.workspace}
                title="ワークスペースに写して書き換える"
                onClick={(e) => {
                  e.stopPropagation()
                  props.onCustomize(c)
                }}
              >
                写して書き換える
              </button>
            ) : (
              <button
                className="link"
                title="既定のアプリで開く"
                onClick={(e) => {
                  e.stopPropagation()
                  props.onOpen(c)
                }}
              >
                開く
              </button>
            )}
          </div>
          {open === c.id && <pre className="command-source">{c.source}</pre>}
        </div>
      ))}
      <div className="settings-actions">
        <button onClick={props.onNew} disabled={!props.workspace}>
          新しいコマンドの雛形を作る
        </button>
      </div>
    </div>
  )
}
