import { Component, type ErrorInfo, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { CopyButton } from './CopyButton.tsx'
import { formatCrashReport } from './crashReport.ts'
import { T } from './i18n/index.ts'

interface Props {
  children: ReactNode
}

interface State {
  error: unknown
  componentStack?: string
}

/** 描画中の予期しない例外を受け止め、白画面の代わりに詳細のコピーと再読み込みの導線を出す */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }
  private unlistenClose?: () => void

  static getDerivedStateFromError(error: unknown): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ error, componentStack: info.componentStack ?? undefined })
    // クラッシュ画面表示中に閉じられたら 2 秒待たずに即終了する
    if (!this.unlistenClose) {
      listen('app-close-requested', () => {
        void invoke('finish_close').catch(() => {})
      }).then(
        (off) => {
          if (this.state.error != null) this.unlistenClose = off
          else off()
        },
        () => {},
      )
    }
  }

  componentWillUnmount() {
    this.unlistenClose?.()
    this.unlistenClose = undefined
  }

  private retry = () => {
    this.unlistenClose?.()
    this.unlistenClose = undefined
    this.setState({ error: null, componentStack: undefined })
  }

  render() {
    if (this.state.error == null) return this.props.children
    const report = formatCrashReport(this.state.error, this.state.componentStack)
    return (
      <div className="crash-screen" role="alert">
        <div className="crash-card">
          <h1 className="crash-title">{T.crash.title}</h1>
          <p className="crash-note">{T.crash.note}</p>
          <pre className="crash-detail">{report}</pre>
          <div className="crash-actions">
            <CopyButton text={report} className="crash-btn" />
            <button type="button" className="crash-btn" onClick={this.retry}>
              {T.crash.retry}
            </button>
            <button type="button" className="crash-btn primary" onClick={() => window.location.reload()}>
              {T.crash.reload}
            </button>
          </div>
        </div>
      </div>
    )
  }
}
