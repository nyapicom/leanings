// 組み込みの AI のコマンド（ADR 0026）。ユーザーのコマンドと同じ形の .md をアプリに埋め込む。
// 表示の言語ごとに用意する（ADR 0060）。英語は commands/en/
import { parseCommand, type AiCommand } from './commands.ts'
import { lang, T } from './i18n/index.ts'

const ja = import.meta.glob('./commands/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const en = import.meta.glob('./commands/en/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** パレットに出す順（グループ順） */
const names = [
  'formalize-prove',
  'fix-formal',
  'fix-errors',
  'refactor',
  'build-tree',
  'arrange',
  'place',
  'demo',
  'review-argument',
  'review-relations',
]

export const builtinCommands: AiCommand[] = names.map((n) =>
  parseCommand(`builtin:${n}`, n, (lang === 'en' ? en[`./commands/en/${n}.md`] : undefined) ?? ja[`./commands/${n}.md`], true),
)

/** 新しいコマンドの雛形 */
export const commandTemplate = T.commands.template
