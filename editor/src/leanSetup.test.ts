import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifySetupError,
  extractToolchainFromError,
  formatBytes,
  formatErrorReport,
  isWindowsPlatform,
  manualInstallCommand,
  shortToolchainVersion,
} from './leanSetup.ts'

test('classifySetupError: 友人の macOS ダウンロードタイムアウトを network と判定する', () => {
  const raw =
    "Lean を用意できない：info: downloading https://releases.lean-lang.org/lean4/v4.36.0/lean-4.36.0-darwin_aarch64.tar.zst\n" +
    "error: could not download file from 'https://releases.lean-lang.org/lean4/v4.36.0/lean-4.36.0-darwin_aarch64.tar.zst' to '/Users/k_tsuji/.elan/tmp/klfhthlqb_dwmoi9_file'\n" +
    'info: caused by: error during download\n' +
    "info: caused by: [28] Timeout was reached (Recv failure: Can't assign requested address)"
  assert.equal(classifySetupError(raw), 'network')
  assert.equal(extractToolchainFromError(raw), 'leanprover/lean4:v4.36.0')
})

test('classifySetupError: 容量不足・権限エラー・その他を区別する', () => {
  assert.equal(classifySetupError('error: failed to unpack: No space left on device'), 'disk')
  assert.equal(classifySetupError('error: Permission denied (os error 13)'), 'permission')
  assert.equal(classifySetupError('Lake project not found'), 'other')
})

test('shortToolchainVersion と formatBytes', () => {
  assert.equal(shortToolchainVersion('leanprover/lean4:v4.36.0\n'), 'v4.36.0')
  assert.equal(shortToolchainVersion('stable'), 'stable')
  assert.equal(shortToolchainVersion(''), '')
  assert.equal(formatBytes(0), '')
  assert.equal(formatBytes(512 * 1024), '512 KB')
  assert.equal(formatBytes(84 * 1024 * 1024), '84 MB')
  assert.equal(formatBytes(1.5 * 1024 * 1024 * 1024), '1.5 GB')
})

test('manualInstallCommand: OS と段階に応じたコマンドを返す', () => {
  assert.equal(
    manualInstallCommand('lean', 'leanprover/lean4:v4.36.0', false),
    '~/.elan/bin/elan toolchain install leanprover/lean4:v4.36.0',
  )
  assert.equal(
    manualInstallCommand('lean', 'leanprover/lean4:v4.36.0', true),
    'elan toolchain install leanprover/lean4:v4.36.0',
  )
  assert.equal(manualInstallCommand('lean', '', false), null)
  assert.match(manualInstallCommand('elan', '', false) ?? '', /elan-init\.sh/)
  assert.match(manualInstallCommand('elan', '', true) ?? '', /elan-init\.ps1/)
  assert.equal(manualInstallCommand('open', 'leanprover/lean4:v4.36.0', false), null)
})

test('isWindowsPlatform と formatErrorReport', () => {
  assert.equal(isWindowsPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), true)
  assert.equal(isWindowsPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), false)
  const report = formatErrorReport(
    { stage: 'lean', kind: 'network', raw: 'timeout', toolchain: 'leanprover/lean4:v4.36.0' },
    'macOS',
  )
  assert.match(report, /stage: lean/)
  assert.match(report, /toolchain: leanprover\/lean4:v4\.36\.0/)
  assert.match(report, /timeout/)
})
