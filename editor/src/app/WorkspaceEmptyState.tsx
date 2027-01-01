// ワークスペース読み込み中・セットアップエラー・未選択/Lean 未導入時の状態ビュー。
import { T } from '../i18n/index.ts'
import type { LeanSetupProgress, SetupError } from '../leanSetup.ts'
import { LeanLoadingView, SetupErrorView } from '../SetupCard.tsx'
import { baseName } from '../util.ts'

export function WorkspaceEmptyState(props: {
  workspace: string
  loading: boolean
  status: string
  leanSetupProgress: LeanSetupProgress | null
  setupError: SetupError | null
  needLean: boolean
  onRetrySetup: () => void
  onChooseWorkspace: () => void
  onNewWorkspace: () => void
  onOpenGuide: () => void
  onInstallLean: () => void
}) {
  const {
    workspace,
    loading,
    status,
    leanSetupProgress,
    setupError,
    needLean,
    onRetrySetup,
    onChooseWorkspace,
    onNewWorkspace,
    onOpenGuide,
    onInstallLean,
  } = props

  if (loading) {
    return (
      <LeanLoadingView
        title={T.app.loadingTitle(baseName(workspace))}
        status={status}
        progress={leanSetupProgress}
      />
    )
  }
  if (setupError) {
    return <SetupErrorView error={setupError} onRetry={onRetrySetup} onOpenOther={onChooseWorkspace} />
  }
  if (!workspace || needLean) {
    return (
      <div className="empty-state">
        <p>{needLean ? T.app.noLean : T.app.chooseOrCreate}</p>
        {needLean && <p className="setup-hint">{T.app.noLeanNote}</p>}
        <div className="settings-actions">
          {needLean ? (
            <>
              <button className="btn-primary" onClick={onInstallLean}>
                {T.app.installLean}
              </button>
              <button onClick={onChooseWorkspace}>{T.app.leanSetup.openOther}</button>
            </>
          ) : (
            <>
              <button className="btn-primary" onClick={onNewWorkspace}>
                {T.cmd.newWorkspace}
              </button>
              <button onClick={onChooseWorkspace}>{T.cmd.openWorkspace}</button>
              <button onClick={onOpenGuide}>{T.cmd.openGuide}</button>
            </>
          )}
        </div>
      </div>
    )
  }
  return null
}
