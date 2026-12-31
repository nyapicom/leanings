#!/usr/bin/env node
// ローカルビルドでも最新の git タグ（v*）の版番号を Tauri に渡すラッパー。
// GitHub Actions（release.yml）以外でビルドしたときに版が古いままになり、
// 誤って「新しい版が公開されています」と通知されるのを防ぐ（ADR 0145）。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SEMVER_RE = /^[vV]?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/
const CONFIG_SUBCOMMANDS = new Set(['build', 'dev', 'bundle'])

export function parseSemver(raw) {
  if (typeof raw !== 'string') return null
  const m = raw.trim().match(SEMVER_RE)
  if (!m) return null
  const major = Number(m[1])
  const minor = Number(m[2])
  const patch = Number(m[3])
  const pre = m[4] ?? null
  return {
    major,
    minor,
    patch,
    pre,
    version: pre ? `${major}.${minor}.${patch}-${pre}` : `${major}.${minor}.${patch}`,
  }
}

export function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  if (a.patch !== b.patch) return a.patch - b.patch
  if (a.pre === b.pre) return 0
  if (a.pre === null) return 1
  if (b.pre === null) return -1
  return a.pre < b.pre ? -1 : 1
}

export function pickAppVersion({ configVersion, gitTags = [], envTag = '' }) {
  const candidates = [configVersion, envTag, ...gitTags].map(parseSemver).filter(Boolean)
  if (candidates.length === 0) return configVersion || null
  let best = candidates[0]
  for (const c of candidates.slice(1)) {
    if (compareSemver(c, best) > 0) best = c
  }
  return best.version
}

export function withVersionConfig(args, version, configVersion) {
  if (!version || version === configVersion) return args
  if (args.includes('--help') || args.includes('-h') || args.includes('--version') || args.includes('-V')) {
    return args
  }
  const dd = args.indexOf('--')
  const limit = dd === -1 ? args.length : dd
  const subIdx = args.slice(0, limit).findIndex((a) => !a.startsWith('-'))
  if (subIdx === -1 || !CONFIG_SUBCOMMANDS.has(args[subIdx])) return args
  const out = args.slice()
  out.splice(subIdx + 1, 0, '--config', JSON.stringify({ version }))
  return out
}

function readGitTags(cwd) {
  try {
    const out = execFileSync('git', ['tag', '--merged', 'HEAD', '--list', 'v[0-9]*'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

function readConfigVersion(editorDir) {
  try {
    const raw = readFileSync(path.join(editorDir, 'src-tauri', 'tauri.conf.json'), 'utf8')
    const parsed = JSON.parse(raw)
    return typeof parsed.version === 'string' ? parsed.version : ''
  } catch {
    return ''
  }
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isMain) {
  const editorDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const configVersion = readConfigVersion(editorDir)
  const version = pickAppVersion({
    configVersion,
    gitTags: readGitTags(editorDir),
    envTag: process.env.TAG || '',
  })
  const args = withVersionConfig(process.argv.slice(2), version, configVersion)
  const require = createRequire(import.meta.url)
  const cli = require('@tauri-apps/cli')
  const binName = process.env.npm_lifecycle_event ? `npm run ${process.env.npm_lifecycle_event}` : 'tauri'
  cli.run(args, binName).catch((err) => {
    cli.logError(err.message)
    process.exit(1)
  })
}
