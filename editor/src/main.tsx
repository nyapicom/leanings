import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import App from './App'
import { ErrorBoundary } from './ErrorBoundary'
import { lang } from './i18n/index.ts'
import './styles.css'

// 表示の言語（ADR 0060）
document.documentElement.lang = lang
// Rust 側のエラーの文言とメニューも合わせる（Tauri の外では何もしない）
try {
  invoke('set_lang', { lang }).catch(() => {})
} catch {}

createRoot(document.getElementById('root')!).render(
  // StrictMode は開発時に起動処理を2回走らせ、Lean を二重に起動してしまうので使わない
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
)
