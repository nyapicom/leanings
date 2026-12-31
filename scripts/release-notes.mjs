#!/usr/bin/env node
// GitHub Releases の本文を生成する（.github/workflows/release.yml から呼ぶ）。
// 注釈付きタグ（git tag -a）なら注釈を冒頭のハイライトに載せ、軽量タグなら前回タグからのコミット一覧を本文にする。
import { execFileSync } from 'node:child_process'

const tag = process.argv[2] || process.env.TAG || ''
const repo = process.argv[3] || process.env.GH_REPO || 'nyapicom/leanings'

if (!tag) {
  console.error('Usage: node scripts/release-notes.mjs <tag> [owner/repo]')
  process.exit(1)
}

const git = (...args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

const objType = git('cat-file', '-t', `refs/tags/${tag}`)
const annotation = objType === 'tag' ? git('tag', '-l', '--format=%(contents)', tag) : ''
const prevTag = git('describe', '--tags', '--abbrev=0', '--match', 'v*', `${tag}^`)
const range = prevTag ? `${prevTag}..${tag}` : tag
const logRaw = git('log', '--reverse', '--no-merges', '--pretty=format:%s\t%h', range)
const commits = logRaw
  ? logRaw
      .split('\n')
      .map((line) => {
        const [subject, hash] = line.split('\t')
        return { subject: (subject || '').trim(), hash: (hash || '').trim() }
      })
      .filter((c) => c.subject && !/^Release v\d+\.\d+\.\d+/.test(c.subject))
  : []

const commitLines = commits.map((c) => `- ${c.subject} (${c.hash})`).join('\n')
const sections = []

if (annotation) {
  sections.push(annotation)
  if (commitLines) {
    sections.push(
      `<details>\n<summary>コミット一覧 / Commits (${commits.length})</summary>\n\n${commitLines}\n\n</details>`,
    )
  }
} else if (commitLines) {
  sections.push(`## 変更点 / Changes\n\n${commitLines}`)
}

sections.push(
  [
    '## インストール・更新 / Install & Update',
    '',
    `- **macOS (Universal)**: \`Leanings-${tag}-macOS-universal.zip\` を展開し、\`Leanings.app\` をアプリケーションフォルダへコピーしてください（更新時は置き換え）。未署名ビルドのため初回起動時に警告が出た場合は、右クリック→「開く」（またはシステム設定 → プライバシーとセキュリティ →「このまま開く」）から開けます。`,
    `- **Windows (x64)**: \`Leanings-${tag}-Windows-x64-setup.exe\` を実行してください（更新時はそのまま上書き）。SmartScreen の警告が出た場合は「詳細情報」→「実行」で進めます。`,
    '',
    `*(macOS: unzip \`Leanings-${tag}-macOS-universal.zip\` and move/replace \`Leanings.app\` in Applications; right-click → Open on first launch. Windows: run \`Leanings-${tag}-Windows-x64-setup.exe\`; click "More info" → "Run anyway" if SmartScreen prompts.)*`,
  ].join('\n'),
)

if (prevTag) {
  sections.push(`**Full Changelog**: https://github.com/${repo}/compare/${prevTag}...${tag}`)
}

process.stdout.write(sections.join('\n\n') + '\n')
