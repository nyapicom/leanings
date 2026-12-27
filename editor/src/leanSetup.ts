/** Lean / elan の初回導入・準備の進捗とエラー復旧案内（純粋関数。テスト可能） */

export type LeanSetupPhase = 'elan_install' | 'check' | 'download' | 'unpack' | 'retry' | 'mathlib'

export type LeanSetupProgress = {
  phase: LeanSetupPhase
  toolchain: string
  downloaded_bytes: number
  total_bytes: number
  attempt: number
  max_attempts: number
  detail: string
}

export type SetupStage = 'elan' | 'lean' | 'open'

export type SetupErrorKind = 'network' | 'disk' | 'permission' | 'other'

export type SetupError = {
  stage: SetupStage
  kind: SetupErrorKind
  raw: string
  toolchain: string
}

const DISK_PATTERNS = ['no space left', 'disk full', 'not enough space', 'enospc', 'insufficient disk']

const PERMISSION_PATTERNS = [
  'permission denied',
  'access is denied',
  'operation not permitted',
  'eacces',
  'eperm',
  'executionpolicy',
  'execution of scripts is disabled',
]

const NETWORK_PATTERNS = [
  'could not download',
  'error during download',
  'timeout was reached',
  'timed out',
  'recv failure',
  "can't assign requested address",
  'cannot assign requested address',
  'connection reset',
  'connection refused',
  'connection closed',
  'failed to connect',
  'could not resolve host',
  'broken pipe',
  'unexpected eof',
  'partial file',
  'transfer closed',
  'network is unreachable',
  'temporary failure',
  'curl: (',
  'invoke-webrequest',
  'unable to connect',
  'underlying connection was closed',
  'ssl',
  'tls',
]

/** エラー文字列から原因の種別を判定する */
export function classifySetupError(raw: string): SetupErrorKind {
  const lower = raw.toLowerCase()
  if (DISK_PATTERNS.some((p) => lower.includes(p))) return 'disk'
  if (PERMISSION_PATTERNS.some((p) => lower.includes(p))) return 'permission'
  if (NETWORK_PATTERNS.some((p) => lower.includes(p))) return 'network'
  return 'other'
}

/** `leanprover/lean4:v4.36.0` を短い表示名 `v4.36.0` にする */
export function shortToolchainVersion(toolchain: string): string {
  const t = toolchain.trim()
  if (!t) return ''
  const idx = t.lastIndexOf(':')
  return idx >= 0 ? t.slice(idx + 1).trim() : t
}

/** エラー文字列の中に Lean の版 URL 等が含まれていればツールチェーン名を拾う */
export function extractToolchainFromError(raw: string): string {
  const explicit = raw.match(/leanprover\/lean4:[A-Za-z0-9._-]+/)
  if (explicit) return explicit[0]
  const url = raw.match(/releases\.lean-lang\.org\/lean4\/(v[0-9][A-Za-z0-9._-]*)\//)
  if (url) return `leanprover/lean4:${url[1]}`
  return ''
}

/** ダウンロード済みバイト数を読みやすい表記にする（0 以下は空文字） */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  const MB = 1024 * 1024
  const GB = 1024 * MB
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < GB) return `${Math.round(bytes / MB)} MB`
  return `${(bytes / GB).toFixed(1)} GB`
}

export function isWindowsPlatform(ua?: string): boolean {
  const s = ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  return /windows/i.test(s)
}

/** 失敗時にターミナルで手動実行できるコマンド（該当なしなら null） */
export function manualInstallCommand(stage: SetupStage, toolchain: string, isWindows: boolean): string | null {
  if (stage === 'elan') {
    return isWindows
      ? 'curl.exe -sSfL -o elan-init.ps1 https://raw.githubusercontent.com/leanprover/elan/master/elan-init.ps1; .\\elan-init.ps1 -NoPrompt $true -DefaultToolchain none'
      : 'curl -sSfL https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh | sh -s -- -y --default-toolchain none'
  }
  if (stage === 'lean') {
    const tc = toolchain.trim()
    if (!tc) return null
    return isWindows ? `elan toolchain install ${tc}` : `~/.elan/bin/elan toolchain install ${tc}`
  }
  return null
}

/** 問い合わせ・共有用に整形したエラー情報 */
export function formatErrorReport(err: SetupError, platform: string): string {
  const lines = [`stage: ${err.stage}`, `kind: ${err.kind}`]
  if (err.toolchain) lines.push(`toolchain: ${err.toolchain}`)
  if (platform) lines.push(`platform: ${platform}`)
  lines.push('', err.raw)
  return lines.join('\n')
}
