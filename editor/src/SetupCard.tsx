import { T } from './i18n/index.ts'
import { CopyButton } from './CopyButton.tsx'
import { leanSetupProgressText } from './hooks/useWorkspace.ts'
import {
  formatErrorReport,
  isWindowsPlatform,
  manualInstallCommand,
  type LeanSetupProgress,
  type SetupError,
} from './leanSetup.ts'

/** ワークスペース読み込み中・Lean ダウンロード中の進捗表示 */
export function LeanLoadingView({
  title,
  status,
  progress,
}: {
  title: string
  status: string
  progress: LeanSetupProgress | null
}) {
  const isHeavySetup = progress !== null && progress.phase !== 'check'
  if (!isHeavySetup) {
    return (
      <div className="empty-state loading-state" role="status" aria-live="polite">
        <span className="spinner" aria-hidden />
        <div>
          <p>{title}</p>
          <p className="muted">{status}</p>
        </div>
      </div>
    )
  }

  const hasTotal = progress.total_bytes > 0
  return (
    <div className="empty-state setup-card" role="status" aria-live="polite">
      <div className="setup-card-head">
        <span className="spinner" aria-hidden />
        <div>
          <p className="setup-card-title">{title}</p>
          <p className="muted">{leanSetupProgressText(progress)}</p>
        </div>
      </div>
      <div className="setup-progress">
        {hasTotal ? (
          <progress value={progress.downloaded_bytes} max={progress.total_bytes} />
        ) : (
          <progress />
        )}
      </div>
      <p className="setup-hint">{T.app.leanSetup.downloadHint}</p>
    </div>
  )
}

/** 初回導入・Lean 用意・ワークスペース読み込みが失敗したときの復旧案内カード */
export function SetupErrorView({
  error,
  onRetry,
  onOpenOther,
}: {
  error: SetupError
  onRetry: () => void
  onOpenOther: () => void
}) {
  const L = T.app.leanSetup
  const isWin = isWindowsPlatform()
  const title =
    error.stage === 'elan'
      ? L.errorTitle.elan
      : error.stage === 'lean'
        ? error.kind === 'network'
          ? L.errorTitle.leanNetwork
          : L.errorTitle.lean
        : L.errorTitle.open
  const summary = L.errorSummary[error.kind]
  const tips = L.tips[error.kind]
  const manualCmd = manualInstallCommand(error.stage, error.toolchain, isWin)
  const platform = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const report = formatErrorReport(error, platform)

  return (
    <div className="empty-state setup-card setup-error" role="alert">
      <p className="setup-card-title setup-error-title">{title}</p>
      <p className="setup-summary">{summary}</p>
      <ul className="setup-tips">
        {tips.map((tip, i) => (
          <li key={i}>{tip}</li>
        ))}
      </ul>
      <div className="settings-actions setup-actions">
        <button type="button" className="btn-primary" onClick={onRetry}>
          {L.retry}
        </button>
        <button type="button" onClick={onOpenOther}>
          {L.openOther}
        </button>
        <CopyButton text={report} label={L.copyError} />
      </div>
      {manualCmd && (
        <div className="setup-manual">
          <div className="setup-manual-head">
            <span>{L.manualHeading}</span>
            <CopyButton text={manualCmd} className="copy-btn" />
          </div>
          <pre className="setup-cmd">
            <code>{manualCmd}</code>
          </pre>
          <p className="setup-hint">{L.manualAfter}</p>
        </div>
      )}
      <details className="setup-details">
        <summary>{L.detailsToggle}</summary>
        <pre>{error.raw}</pre>
      </details>
    </div>
  )
}
