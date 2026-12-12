// 組み込みの AI のコマンド（ADR 0026）。ユーザーのコマンドと同じ形の .md をアプリに埋め込む
import checkFormal from './commands/check-formal.md?raw'
import fixFormal from './commands/fix-formal.md?raw'
import formalize from './commands/formalize.md?raw'
import prove from './commands/prove.md?raw'
import { parseCommand, type AiCommand } from './commands.ts'

export const builtinCommands: AiCommand[] = [
  parseCommand('builtin:check-formal', 'check-formal', checkFormal, true),
  parseCommand('builtin:fix-formal', 'fix-formal', fixFormal, true),
  parseCommand('builtin:formalize', 'formalize', formalize, true),
  parseCommand('builtin:prove', 'prove', prove, true),
]

/** 新しいコマンドの雛形 */
export const commandTemplate = `---
title: 新しいコマンド
output: report                # report（報告を出す）か edits（形式化・証明の書き換え案。エディタが Lean で確かめ、差分を見せる）
targets: document, sentence   # document（文書全体）・sentence（カーソルの文）・unformalized-claims（未形式化の主張すべて）・unproved-claims（証明のない主張すべて）
---
# AI への手順

ここに、AI にしてほしいことを書く。文書の中身（Lean のソース）と、対象の文はエディタがプロンプトに入れる。
output が edits なら、書き換え案の返し方もエディタが足す。
`
