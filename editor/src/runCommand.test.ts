import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runAiCommand, type LeanMsg } from './runCommand.ts'
import { parseCommand } from './commands.ts'
import { emptySentence, outlineToLean, type Outline } from './model.ts'
import type { ResultState } from './Result.tsx'

const outline: Outline = { header: 'import Leanings', rawAfter: {}, sentences: [emptySentence('s_a', '自然数に 0 を足しても変わらない')] }
const cmd = parseCommand('builtin:t', 't', '---\ntitle: 形式化\noutput: edits\n---\n形式化して')
const block = (formal: string) => '```leanings-edits\nsentence s_a ≝ ' + formal + '\n```'

/** 結果の欄を真似る：show で置き換え、patch で変える */
function panel() {
  let state: ResultState | null = null
  return {
    get: () => state!,
    deps: { show: (r: ResultState) => void (state = r), patch: (f: (r: ResultState) => ResultState) => void (state = state && f(state)), label: (id: string) => id },
  }
}

test('通らない案はエラーを渡してやり直させ、直った案を選ぶ', async () => {
  const prompts: string[] = []
  const answers = [block('∀ n, n + 0 = m'), block('∀ n : Nat, n + 0 = n')]
  const ui = panel()
  await runAiCommand(cmd, outline, outlineToLean(outline), '最初', '題', 'AI', {
    ...ui.deps,
    ask: async (p) => (prompts.push(p), answers.shift()!),
    // 案の形式化に `= m` があれば、その行にエラー
    leanCheck: async (text): Promise<LeanMsg[]> => {
      const line = text.split('\n').findIndex((l) => l.includes('= m'))
      return line < 0 ? [] : [{ line, severity: 'error', message: 'unknown identifier m' }]
    },
  })
  assert.equal(prompts.length, 2)
  assert.match(prompts[1], /unknown identifier m/)
  const r = ui.get()
  assert.equal(r.busy, false)
  assert.equal(r.edits?.length, 1)
  assert.equal(r.edits![0].status, 'ok')
  assert.equal(r.edits![0].accept, true)
  assert.equal(r.edits![0].next, '∀ n : Nat, n + 0 = n')
})

test('AI のエラーは結果の欄に出す', async () => {
  const ui = panel()
  await runAiCommand(cmd, outline, '', '最初', '題', 'AI', {
    ...ui.deps,
    ask: async () => {
      throw 'CLI がない'
    },
    leanCheck: async () => [],
  })
  assert.deepEqual(ui.get(), { title: '題', text: 'エラー：CLI がない', busy: false })
})
