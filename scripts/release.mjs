#!/usr/bin/env node
// 新しいバージョンのリリース手順をまとめて実行するスクリプト。
// 1) バージョン表記の更新（tauri.conf.json / package.json / package-lock.json / Cargo.toml / Cargo.lock）
// 2) リリースコミット作成（.githooks/pre-commit によりローカルの Leanings.app も再ビルドされる）
// 3) git タグ作成（-m / -e で注釈付きタグも作成可能）
// 4) origin へブランチとタグを push（--no-push で省略可能）
//
// 使い方:
//   node scripts/release.mjs <version|patch|minor|major> [-m "ハイライト"] [-e] [--no-push] [--dry-run]
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { compareSemver, parseSemver } from '../editor/scripts/tauri.mjs'

const USAGE = `Usage: node scripts/release.mjs <version|patch|minor|major> [options]

Examples:
  node scripts/release.mjs v0.4.7
  node scripts/release.mjs patch
  node scripts/release.mjs v0.4.7 -m "更新確認の自動化"
  node scripts/release.mjs v0.4.7 --no-push

Options:
  -m, --message <text>  Create an annotated tag with release highlight text
  -e, --edit            Open $EDITOR to write an annotated tag message
  --no-push             Stop after creating commit and tag (do not git push)
  --dry-run             Show planned actions without changing files or git
  -h, --help            Show this help
`

export function parseArgs(argv) {
  const opts = { target: '', message: null, edit: false, push: true, dryRun: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '-h' || a === '--help') {
      opts.help = true
    } else if (a === '--no-push') {
      opts.push = false
    } else if (a === '--dry-run') {
      opts.dryRun = true
    } else if (a === '-e' || a === '--edit') {
      opts.edit = true
    } else if (a === '-m' || a === '--message') {
      const next = argv[++i]
      if (next === undefined) throw new Error(`${a} requires a message`)
      opts.message = next
    } else if (a.startsWith('-')) {
      throw new Error(`Unknown option: ${a}`)
    } else if (!opts.target) {
      opts.target = a
    } else {
      throw new Error(`Unexpected argument: ${a}`)
    }
  }
  return opts
}

export function resolveNextVersion(target, currentVersion) {
  const cur = parseSemver(currentVersion)
  if (target === 'patch' || target === 'minor' || target === 'major') {
    if (!cur) throw new Error(`Current version is not valid SemVer: ${currentVersion}`)
    if (target === 'patch') return `${cur.major}.${cur.minor}.${cur.patch + 1}`
    if (target === 'minor') return `${cur.major}.${cur.minor + 1}.0`
    return `${cur.major + 1}.0.0`
  }
  const parsed = parseSemver(target)
  if (!parsed) throw new Error(`Invalid version: ${target} (expected e.g. v0.4.7, 0.4.7, patch, minor, major)`)
  if (cur && compareSemver(parsed, cur) <= 0) {
    throw new Error(`New version (${parsed.version}) must be newer than current version (${cur.version})`)
  }
  return parsed.version
}

export function replaceTopJsonVersion(text, nextVersion) {
  let replaced = false
  const out = text.replace(/^([ \t]*"version"\s*:\s*")[^"]+(")/m, (_, pre, post) => {
    replaced = true
    return `${pre}${nextVersion}${post}`
  })
  if (!replaced) throw new Error('Could not find top-level "version" field')
  return out
}

export function replacePackageLockVersion(text, nextVersion) {
  let count = 0
  const out = text.replace(
    /("name"\s*:\s*"leanings-editor",\r?\n[ \t]*"version"\s*:\s*")[^"]+(")/g,
    (_, pre, post) => {
      count += 1
      return `${pre}${nextVersion}${post}`
    },
  )
  if (count !== 2) throw new Error(`Expected 2 leanings-editor version entries in package-lock.json, found ${count}`)
  return out
}

export function replaceCargoTomlVersion(text, nextVersion) {
  let replaced = false
  const out = text.replace(
    /(\[package\][\s\S]*?\r?\nversion\s*=\s*")[^"]+(")/,
    (_, pre, post) => {
      replaced = true
      return `${pre}${nextVersion}${post}`
    },
  )
  if (!replaced) throw new Error('Could not find [package] version in Cargo.toml')
  return out
}

export function replaceCargoLockVersion(text, nextVersion) {
  let count = 0
  const out = text.replace(
    /(\[\[package\]\]\r?\nname\s*=\s*"leanings-editor"\r?\nversion\s*=\s*")[^"]+(")/g,
    (_, pre, post) => {
      count += 1
      return `${pre}${nextVersion}${post}`
    },
  )
  if (count !== 1) throw new Error(`Expected 1 leanings-editor entry in Cargo.lock, found ${count}`)
  return out
}

const VERSION_FILES = [
  { rel: 'editor/src-tauri/tauri.conf.json', update: replaceTopJsonVersion },
  { rel: 'editor/package.json', update: replaceTopJsonVersion },
  { rel: 'editor/package-lock.json', update: replacePackageLockVersion },
  { rel: 'editor/src-tauri/Cargo.toml', update: replaceCargoTomlVersion },
  { rel: 'editor/src-tauri/Cargo.lock', update: replaceCargoLockVersion },
]

function gitOut(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function gitRun(cwd, ...args) {
  execFileSync('git', args, { cwd, stdio: 'inherit' })
}

function tagExists(cwd, tag) {
  try {
    execFileSync('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { cwd, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    process.stdout.write(USAGE)
    return
  }
  if (!opts.target) {
    process.stderr.write(USAGE)
    process.exit(1)
  }

  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const confText = readFileSync(path.join(rootDir, 'editor/src-tauri/tauri.conf.json'), 'utf8')
  const currentVersion = JSON.parse(confText).version || ''
  const nextVersion = resolveNextVersion(opts.target, currentVersion)
  const tag = `v${nextVersion}`

  const status = gitOut(rootDir, 'status', '--porcelain')
  if (status && !opts.dryRun) {
    throw new Error('Working tree is not clean. Commit or stash your changes before releasing.')
  }

  const branch = gitOut(rootDir, 'symbolic-ref', '--short', 'HEAD')
  if (!branch) throw new Error('HEAD is detached. Switch to a branch before releasing.')
  if (tagExists(rootDir, tag)) throw new Error(`Tag already exists: ${tag}`)

  const planned = VERSION_FILES.map(({ rel, update }) => {
    const abs = path.join(rootDir, rel)
    const before = readFileSync(abs, 'utf8')
    const after = update(before, nextVersion)
    return { rel, abs, after }
  })

  const tagArgs =
    opts.message !== null
      ? ['tag', '-a', tag, '-m', opts.message]
      : opts.edit
        ? ['tag', '-a', tag]
        : ['tag', tag]

  if (opts.dryRun) {
    console.log(`[dry-run] current: v${currentVersion} -> next: ${tag} (branch: ${branch})`)
    if (status) console.log('[dry-run] note: working tree has uncommitted changes (blocked on real run)')
    console.log(`[dry-run] files: ${planned.map((p) => p.rel).join(', ')}`)
    console.log(`[dry-run] commit: git commit -m "Release ${tag}"`)
    console.log(`[dry-run] tag: git ${tagArgs.join(' ')}`)
    console.log(opts.push ? `[dry-run] push: git push origin ${branch} ${tag}` : '[dry-run] push: skipped (--no-push)')
    return
  }

  for (const f of planned) writeFileSync(f.abs, f.after, 'utf8')

  gitRun(rootDir, 'add', ...planned.map((f) => f.rel))
  gitRun(rootDir, 'commit', '-m', `Release ${tag}`)
  gitRun(rootDir, ...tagArgs)

  if (opts.push) {
    gitRun(rootDir, 'push', 'origin', branch, tag)
    console.log(`Released ${tag} (pushed ${branch} and ${tag}).`)
  } else {
    console.log(`Prepared ${tag} locally. Push when ready: git push origin ${branch} ${tag}`)
  }
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isMain) {
  try {
    main()
  } catch (err) {
    console.error(`release: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
}
