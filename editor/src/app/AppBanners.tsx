// ヘッダ直下の通知バナー群（エラー・新バージョン更新・ガイド・外部ファイル変更）。
import { T } from '../i18n/index.ts'
import type { UpdateInfo } from '../Settings.tsx'
import type { ExternalPending } from '../hooks/useWorkspace.ts'
import { CopyButton } from '../CopyButton.tsx'
import { recall, relativeTo } from '../util.ts'

const withV = (v: string) => (v.startsWith('v') || v.startsWith('V') ? v : `v${v}`)

export function AppBanners(props: {
  workspace: string
  status: string
  statusIsError: boolean
  onDismissStatus: () => void
  updateInfo: UpdateInfo | null
  dismissedUpdate: string
  onOpenUrl: (url: string) => void
  onDismissUpdate: (version: string) => void
  isGuide: boolean
  prevWorkspace: string
  onResetGuide: () => void
  onCloseGuide: () => void
  externalPending: ExternalPending | null
  onApplyExternalReload: () => void
  onKeepLocalOverExternal: () => void
  onDismissExternal: () => void
}) {
  const {
    workspace,
    status,
    statusIsError,
    onDismissStatus,
    updateInfo,
    dismissedUpdate,
    onOpenUrl,
    onDismissUpdate,
    isGuide,
    prevWorkspace,
    onResetGuide,
    onCloseGuide,
    externalPending,
    onApplyExternalReload,
    onKeepLocalOverExternal,
    onDismissExternal,
  } = props

  return (
    <>
      {statusIsError && (
        <div className="error-banner" role="alert">
          <pre className="error-banner-text">{status}</pre>
          <span className="error-banner-actions">
            <CopyButton text={status} />
            <button type="button" onClick={onDismissStatus}>
              {T.common.dismiss}
            </button>
          </span>
        </div>
      )}
      {updateInfo?.hasUpdate && dismissedUpdate !== updateInfo.latest && (
        <div className="update-banner" role="status">
          <span>{T.settings.updateBanner(withV(updateInfo.latest), withV(updateInfo.current))}</span>
          <span className="spacer" />
          <button className="btn-primary" onClick={() => onOpenUrl(updateInfo.downloadUrl ?? updateInfo.releaseUrl)}>
            {T.settings.updateDownload}
          </button>
          {updateInfo.downloadUrl && updateInfo.downloadUrl !== updateInfo.releaseUrl && (
            <button onClick={() => onOpenUrl(updateInfo.releaseUrl)}>{T.settings.updateNotes}</button>
          )}
          <button onClick={() => onDismissUpdate(updateInfo.latest)}>{T.common.dismiss}</button>
        </div>
      )}
      {isGuide && (
        <div className="guide-banner" role="status">
          <span>{T.app.guideBanner}</span>
          <span className="spacer" />
          <button onClick={onResetGuide}>{T.app.guideReset}</button>
          {(prevWorkspace || recall('workspace')) && (
            <button className="btn-primary" onClick={onCloseGuide}>
              {T.app.guideBack}
            </button>
          )}
        </div>
      )}
      {externalPending && (
        <div className="external-banner" role="status">
          <span>
            {externalPending.reason === 'ai'
              ? T.external.bannerAiBusy
              : T.external.bannerChanged(
                  relativeTo(workspace, externalPending.docChanged[0] ?? externalPending.auxChanged[0] ?? ''),
                  Math.max(0, externalPending.docChanged.length + externalPending.auxChanged.length - 1),
                )}
          </span>
          <span className="spacer" />
          {externalPending.reason === 'conflict' ? (
            <>
              <button className="btn-primary" onClick={onApplyExternalReload}>
                {T.external.reloadNow}
              </button>
              <button onClick={onKeepLocalOverExternal}>{T.external.keepLocal}</button>
            </>
          ) : (
            <button onClick={onDismissExternal}>{T.external.dismiss}</button>
          )}
        </div>
      )}
    </>
  )
}
