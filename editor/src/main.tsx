import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import App from './App'
import { lang, T } from './i18n/index.ts'
import './styles.css'

// 表示の言語（ADR 0060）。CSS の ::after で出す印の文言も渡す
const root = document.documentElement
root.lang = lang
root.style.setProperty('--label-unused-premise', JSON.stringify(T.editor.unusedPremise))
root.style.setProperty('--label-refutes-theorem', JSON.stringify(T.editor.refutesTheorem))
root.style.setProperty('--label-typical', JSON.stringify(T.editor.typical))
// Rust 側のエラーの文言とメニューも合わせる（Tauri の外では何もしない）
try {
  invoke('set_lang', { lang }).catch(() => {})
} catch {}

createRoot(document.getElementById('root')!).render(
  // StrictMode は開発時に起動処理を2回走らせ、Lean を二重に起動してしまうので使わない
  <App />,
)
