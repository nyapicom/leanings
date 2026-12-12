// AI の設定（ADR 0023）：使える AI の一覧、優先順位、有効無効、ユーザーのコマンドを足す
import { useState } from 'react'
import { moveAi, type AiEntry, type AiSettings } from './ai.ts'

export function AiPanel(props: {
  entries: AiEntry[]
  settings: AiSettings
  detecting: boolean
  onChange: (s: AiSettings) => void
  onDetect: () => void
  onClose: () => void
}) {
  const { entries, settings: s } = props
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  const toggle = (id: string, on: boolean) =>
    props.onChange({ ...s, disabled: on ? s.disabled.filter((x) => x !== id) : [...s.disabled, id] })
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
    <div className="report-backdrop" onMouseDown={props.onClose}>
      <div className="report ai-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="report-head">
          <strong>AI の設定</strong>
          <span style={{ display: 'flex', gap: 16 }}>
            <button className="link" onClick={props.onDetect} disabled={props.detecting}>
              {props.detecting ? '探している…' : 'もう一度探す'}
            </button>
            <button className="link" onClick={props.onClose}>
              閉じる（Esc）
            </button>
          </span>
        </div>
        <div className="ai-body">
          <div className="muted">上から順に、使えて有効な最初の AI を使う。いま使うのは {first ? first.name : '（なし）'}。</div>
          {entries.map((e, i) => (
            <div key={e.id} className={`ai-row${e.available ? '' : ' unavailable'}`}>
              <span className="ai-move">
                <button className="link" disabled={i === 0} onClick={() => props.onChange({ ...s, order: moveAi(entries, i, -1) })} title="上へ">
                  ▲
                </button>
                <button
                  className="link"
                  disabled={i === entries.length - 1}
                  onClick={() => props.onChange({ ...s, order: moveAi(entries, i, 1) })}
                  title="下へ"
                >
                  ▼
                </button>
              </span>
              <input type="checkbox" checked={e.enabled} onChange={(ev) => toggle(e.id, ev.target.checked)} title="使う" />
              <span className="ai-name">{e.name}</span>
              <span className="ai-detail">{e.detail}</span>
              {e.command && (
                <button className="link" onClick={() => remove(e.id)}>
                  消す
                </button>
              )}
            </div>
          ))}
          <div className="ai-add">
            <div className="muted">
              ほかの AI を足す：プロンプトを標準入力で受け取り、答えを標準出力に出すコマンド（ログインシェルで動かす。例：<code>ollama run qwen3</code>、<code>llm -m gpt-5</code>）
            </div>
            <input placeholder="名前" value={name} onChange={(e) => setName(e.target.value)} />
            <input placeholder="コマンド" value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
            <button onClick={add} disabled={!name.trim() || !command.trim()}>
              足す
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
