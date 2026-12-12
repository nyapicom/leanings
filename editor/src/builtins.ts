// 組み込みの AI のコマンド（ADR 0026）。ユーザーのコマンドと同じ形の .md をアプリに埋め込む
import formalizeProve from './commands/formalize-prove.md?raw'
import fixFormal from './commands/fix-formal.md?raw'
import fixErrors from './commands/fix-errors.md?raw'
import reviewArgument from './commands/review-argument.md?raw'
import fillRows from './commands/fill-rows.md?raw'
import buildTree from './commands/build-tree.md?raw'
import arrange from './commands/arrange.md?raw'
import reviewRelations from './commands/review-relations.md?raw'
import { parseCommand, type AiCommand } from './commands.ts'

export const builtinCommands: AiCommand[] = [
  parseCommand('builtin:formalize-prove', 'formalize-prove', formalizeProve, true),
  parseCommand('builtin:fix-formal', 'fix-formal', fixFormal, true),
  parseCommand('builtin:fix-errors', 'fix-errors', fixErrors, true),
  parseCommand('builtin:review-argument', 'review-argument', reviewArgument, true),
  parseCommand('builtin:review-relations', 'review-relations', reviewRelations, true),
  parseCommand('builtin:fill-rows', 'fill-rows', fillRows, true),
  parseCommand('builtin:build-tree', 'build-tree', buildTree, true),
  parseCommand('builtin:arrange', 'arrange', arrange, true),
]

/** 新しいコマンドの雛形 */
export const commandTemplate = `---
title: 新しいコマンド
output: report                # report（報告を出す）か edits（形式化・証明の書き換え案。エディタが Lean で確かめ、差分を見せる）
targets: document, sentence   # document（文書全体）・sentence（カーソルの文。行を選んでいればその文たち）・subtree（カーソルの文とその下）
# edits: formal, proof        # output が edits のとき、書き換えてよいもの：text（本文）・children（子の文を足す）・arrange（子の並びを置き換える。今ある文の本文は変えない）・formal（形式化）・proof（証明）。既定は formal, proof
---
# AI への手順

ここに、AI にしてほしいことを書く。文書の中身（Lean のソース）、対象の文、今の Lean のエラーはエディタがプロンプトに入れる。
output が edits なら、Leanings の形式化・証明の書き方と、書き換え案の返し方もエディタが足す。
`
