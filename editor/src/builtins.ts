// 組み込みの AI のコマンド（ADR 0026）。ユーザーのコマンドと同じ形の .md をアプリに埋め込む
import formalizeProve from './commands/formalize-prove.md?raw'
import fixFormal from './commands/fix-formal.md?raw'
import fixErrors from './commands/fix-errors.md?raw'
import reviewArgument from './commands/review-argument.md?raw'
import { parseCommand, type AiCommand } from './commands.ts'

export const builtinCommands: AiCommand[] = [
  parseCommand('builtin:formalize-prove', 'formalize-prove', formalizeProve, true),
  parseCommand('builtin:fix-formal', 'fix-formal', fixFormal, true),
  parseCommand('builtin:fix-errors', 'fix-errors', fixErrors, true),
  parseCommand('builtin:review-argument', 'review-argument', reviewArgument, true),
]

/** 新しいコマンドの雛形 */
export const commandTemplate = `---
title: 新しいコマンド
output: report                # report（報告を出す）か edits（形式化・証明の書き換え案。エディタが Lean で確かめ、差分を見せる）
targets: document, sentence   # document（文書全体）・sentence（カーソルの文。行を選んでいればその文たち）・subtree（カーソルの文とその下）
---
# AI への手順

ここに、AI にしてほしいことを書く。文書の中身（Lean のソース）、対象の文、今の Lean のエラーはエディタがプロンプトに入れる。
output が edits なら、Leanings の形式化・証明の書き方と、書き換え案の返し方もエディタが足す。
`
