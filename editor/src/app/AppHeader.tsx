// 上のツールバー：ワークスペース切替・AI 実行チップ・ステータス・分割/右パネル/設定ボタン。
import { T } from '../i18n/index.ts'
import { store } from '../store.ts'
import { rootsOf } from '../runCommand.ts'
import { baseName } from '../util.ts'
import { isJobActive, type Job } from '../hooks/useAiJobs.ts'
import { GearIcon, PanelIcon, SplitIcon } from '../components/Icons.tsx'

export function AppHeader(props: {
  workspace: string
  isGuide: boolean
  loading: boolean
  status: string
  statusIsError: boolean
  jobs: readonly Job[]
  splitOpen: boolean
  panelOpen: boolean
  problemCount: number
  onChooseWorkspace: () => void
  onOpenJob: (id: number) => void
  onToggleSplit: () => void
  onTogglePanel: () => void
  onOpenSettings: () => void
}) {
  const {
    workspace,
    isGuide,
    loading,
    status,
    statusIsError,
    jobs,
    splitOpen,
    panelOpen,
    problemCount,
    onChooseWorkspace,
    onOpenJob,
    onToggleSplit,
    onTogglePanel,
    onOpenSettings,
  } = props

  return (
    <header>
      <button className="ws" onClick={onChooseWorkspace} title={T.app.workspaceTitle(workspace)}>
        {isGuide ? T.app.guideTitle : baseName(workspace) || T.app.workspace}
        <span className="chevron" aria-hidden>▾</span>
      </button>
      <span className="spacer" />
      {jobs.map((j) => (
        <button
          key={j.id}
          className={`job${isJobActive(j) ? ' busy' : ''}`}
          onClick={() => {
            if (!isJobActive(j)) return onOpenJob(j.id)
            const root = j.range ? (rootsOf(j.snapshot, j.range)[0] ?? j.range[0]) : null
            if (root) store.jump({ id: root, end: true })
          }}
          title={isJobActive(j) ? T.app.jobChipActive(j.result.title, !!j.waiting) : T.app.jobChipDone(j.result.title)}
        >
          {j.waiting ? '⏳ ' : j.result.busy ? '⟳ ' : '✓ '}
          {j.name.replace(/\s*[（(][^（(]*[）)]$/, '')}
          {T.common.dot}
          {j.where}
          {!j.result.busy && (j.result.edits?.length ?? 0) + (j.result.modules?.length ?? 0) > 0 && !j.result.applied
            ? T.app.jobChipEdits((j.result.edits?.length ?? 0) + (j.result.modules?.length ?? 0))
            : ''}
        </button>
      ))}
      <span className={`status${loading ? ' loading' : ''}`} title={statusIsError ? '' : status}>
        {statusIsError ? '' : status}
      </span>
      <button
        className={`ws icon panel-toggle${splitOpen ? ' on' : ''}`}
        onClick={onToggleSplit}
        title={splitOpen ? T.app.hideSplit : T.app.showSplit}
        aria-label={T.app.splitLabel}
        aria-pressed={splitOpen}
      >
        <SplitIcon />
      </button>
      <button
        className={`ws icon panel-toggle${panelOpen ? ' on' : ''}`}
        onClick={onTogglePanel}
        title={panelOpen ? T.app.hidePanel : T.app.showPanel}
        aria-label={T.app.panelLabel}
        aria-pressed={panelOpen}
      >
        <PanelIcon />
        {!panelOpen && problemCount > 0 && <span className="count">{problemCount}</span>}
      </button>
      <button className="ws icon" onClick={onOpenSettings} title={T.app.settings} aria-label={T.app.settingsLabel}>
        <GearIcon />
      </button>
    </header>
  )
}
