import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jobHoldsRange, jobLocksRange, runAiCommand, startableJobs, type JobLike, type LeanMsg } from './runCommand.ts'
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

test('整理（ADR 0040）：対象の外の文の子の並びの案を除き、前後の木を出す', async () => {
  const o: Outline = {
    header: 'import Leanings',
    rawAfter: {},
    sentences: [
      { ...emptySentence('s_r', '題'), items: [{ kind: '•', id: 's_a' }, { kind: '•', id: 's_b' }] },
      emptySentence('s_a', 'あ'),
      emptySentence('s_b', 'い'),
      { ...emptySentence('s_x', '外'), items: [{ kind: '•', id: 's_y' }] },
      emptySentence('s_y', 'え'),
    ],
  }
  const arrange = parseCommand('builtin:arrange', 'arrange', '---\noutput: edits\nedits: arrange\ntargets: subtree\n---\n整理する')
  const ui = panel()
  const answer = '```leanings-edits\nsentence s_r "題" • new_1\nsentence new_1 "あい" • s_a • s_b\nsentence s_x "外" + s_y\n```'
  await runAiCommand(arrange, o, outlineToLean(o), '最初', '題', 'AI', { ...ui.deps, ask: async () => answer, leanCheck: async () => [] }, ['s_r', 's_a', 's_b'])
  const r = ui.get()
  assert.deepEqual(r.edits!.map((e) => e.key), ['arrange:s_r', 'arrange:new_1'])
  assert.match(r.text, /^（対象の外の文の子の並びの案を除いた：「外」）/)
  assert.ok(r.edits!.every((e) => e.accept))
  const cmp = r.compare!(r.edits!.map((e) => e.edit))
  assert.equal(cmp.before, '題\n  • あ\n  • い')
  assert.equal(cmp.after, '題\n  • あい\n    • あ\n    • い')
})

test('キューと編集ロック：edits 実行中だけロックし、範囲が重なるときだけ適用・破棄まで待たせる', () => {
  const dummyEdit = { key: 'k' } as never
  const mk = (id: number, output: JobLike['output'], range: string[] | null, extra: Partial<JobLike> = {}): JobLike => ({
    id,
    output,
    range,
    result: { busy: false },
    ...extra,
  })
  // 編集ロックは edits の実行中だけ
  assert.equal(jobLocksRange(mk(1, 'edits', ['s_a'], { result: { busy: true } })), true)
  assert.equal(jobLocksRange(mk(2, 'report', ['s_a'], { result: { busy: true } })), false)
  assert.equal(jobLocksRange(mk(3, 'html', ['s_a'], { result: { busy: true } })), false)
  assert.equal(jobLocksRange(mk(4, 'place', ['s_a'], { result: { busy: true } })), false)
  assert.equal(jobLocksRange(mk(5, 'edits', ['s_a'], { result: { busy: false, edits: [dummyEdit] } })), false)

  // 未適用の edits がある間は同じ範囲の待機ジョブを待たせ、重ならない範囲は即動かす
  const aPending = mk(1, 'edits', ['s_a'], { result: { busy: false, edits: [dummyEdit], applied: false } })
  const bSame = mk(2, 'edits', ['s_a', 's_b'], { waiting: true })
  const cOther = mk(3, 'edits', ['s_c'], { waiting: true })
  assert.equal(jobHoldsRange(aPending), true)
  assert.deepEqual(startableJobs([aPending, bSame, cOther], new Set()), [3])

  // A を適用したら、同じ範囲の B が動き出す
  const aApplied = mk(1, 'edits', ['s_a'], { result: { busy: false, edits: [dummyEdit], applied: true } })
  assert.equal(jobHoldsRange(aApplied), false)
  assert.deepEqual(startableJobs([aApplied, bSame], new Set()), [2])

  // A の案が 0 件、あるいは report が終わった直後は待たせずに B が動き出す
  const aEmpty = mk(1, 'edits', ['s_a'], { result: { busy: false, edits: [] } })
  const aReport = mk(1, 'report', ['s_a'], { result: { busy: false } })
  assert.deepEqual(startableJobs([aEmpty, bSame], new Set()), [2])
  assert.deepEqual(startableJobs([aReport, bSame], new Set()), [2])

  // モジュール追加提案だけ未適用の間も、範囲が重なる後続ジョブを待たせる（ADR 0113）
  const dummyMod = { module: 'Mathlib.Data.Real.Basic', status: 'ok' as const, errors: '', accept: true }
  const aModOnly = mk(1, 'edits', ['s_a'], { result: { busy: false, edits: [], modules: [dummyMod], applied: false } })
  assert.equal(jobHoldsRange(aModOnly), true)
  assert.deepEqual(startableJobs([aModOnly, bSame], new Set()), [])
})

test('Mathlib のモジュール追加提案（ADR 0113）：追加して確かめ、既存 import は省く', async () => {
  const checked: string[] = []
  const ui = panel()
  const ans = [
    '```leanings-edits',
    'import Mathlib.Data.Real.Basic',
    'import Mathlib.Data.Nat.Prime.Basic',
    'sentence s_a ≝ Nat.Prime 2',
    '```',
  ].join('\n')
  const o: Outline = { ...outline, header: 'import Mathlib.Data.Real.Basic\nimport Leanings' }
  await runAiCommand(cmd, o, outlineToLean(o), '最初', '題', 'AI', {
    ...ui.deps,
    ask: async () => ans,
    leanCheck: async (text) => {
      checked.push(text)
      // 追加されたモジュールが入っていなければエラーにする
      const line = text.split('\n').findIndex((l) => l.includes('Nat.Prime 2'))
      if (line >= 0 && !text.includes('import Mathlib.Data.Nat.Prime.Basic')) return [{ line, severity: 'error', message: 'unknown Nat.Prime' }]
      return []
    },
    currentModules: ['Mathlib.Data.Real.Basic'],
    getAvailableModules: async () => ['Mathlib.Data.Real.Basic', 'Mathlib.Data.Nat.Prime.Basic'],
  })
  const r = ui.get()
  assert.equal(r.busy, false)
  // 既に import 済みの Mathlib.Data.Real.Basic は提案に含めない
  assert.deepEqual(r.modules, [{ module: 'Mathlib.Data.Nat.Prime.Basic', status: 'ok', errors: '', accept: true }])
  assert.equal(r.edits?.[0].status, 'ok')
  assert.equal(r.edits?.[0].accept, true)
  assert.ok(checked[1].includes('import Mathlib.Data.Nat.Prime.Basic'))
})

test('Mathlib のモジュール追加提案（ADR 0113）：存在しないモジュールは近い候補を添えてやり直させる', async () => {
  const prompts: string[] = []
  const checked: string[] = []
  const answers = [
    '```leanings-edits\nimport Mathlib.Data.Nat.Prime\nsentence s_a ≝ Nat.Prime 2\n```',
    '```leanings-edits\nimport Mathlib.Data.Nat.Prime.Basic\n```',
  ]
  const ui = panel()
  await runAiCommand(cmd, outline, outlineToLean(outline), '最初', '題', 'AI', {
    ...ui.deps,
    ask: async (p) => (prompts.push(p), answers.shift()!),
    leanCheck: async (text) => (checked.push(text), []),
    currentModules: [],
    getAvailableModules: async () => ['Mathlib.Data.Nat.Prime.Basic', 'Mathlib.Data.Nat.Prime.Defs'],
  })
  assert.equal(prompts.length, 2)
  // 1回目のやり直しプロンプトに近いモジュール候補が含まれる
  assert.match(prompts[1], /Mathlib\.Data\.Nat\.Prime\.Basic/)
  // 存在しないモジュールだけの段階では無駄な leanCheck を回さない（base + 最終回の2回だけ）
  assert.equal(checked.length, 2)
  assert.ok(checked[1].includes('import Mathlib.Data.Nat.Prime.Basic'))
  const r = ui.get()
  assert.deepEqual(r.modules, [{ module: 'Mathlib.Data.Nat.Prime.Basic', status: 'ok', errors: '', accept: true }])
  assert.equal(r.edits?.[0].status, 'ok')
  assert.equal(r.edits?.[0].accept, true)
})

test('Mathlib のモジュール追加提案（ADR 0113）：モジュールのみの提案・Mathlib 無効時は無視', async () => {
  const ui1 = panel()
  await runAiCommand(cmd, outline, outlineToLean(outline), '最初', '題', 'AI', {
    ...ui1.deps,
    ask: async () => '```leanings-edits\nimport Mathlib.Data.Real.Basic\n```',
    leanCheck: async () => [],
    currentModules: [],
    getAvailableModules: async () => ['Mathlib.Data.Real.Basic'],
  })
  assert.deepEqual(ui1.get().modules, [{ module: 'Mathlib.Data.Real.Basic', status: 'ok', errors: '', accept: true }])
  assert.equal(ui1.get().edits?.length, 0)

  // Mathlib 無効（currentModules: null）なら import 提案は拾わない
  const ui2 = panel()
  await runAiCommand(cmd, outline, outlineToLean(outline), '最初', '題', 'AI', {
    ...ui2.deps,
    ask: async () => '```leanings-edits\nimport Mathlib.Data.Real.Basic\n```',
    leanCheck: async () => {
      throw new Error('should not check')
    },
    currentModules: null,
  })
  assert.equal(ui2.get().modules, undefined)
})

test('baseErrors が渡されていれば変更前ソースの leanCheck を省く', async () => {
  const checked: string[] = []
  const ui = panel()
  await runAiCommand(cmd, outline, outlineToLean(outline), '最初', '題', 'AI', {
    ...ui.deps,
    ask: async () => '```leanings-edits\nsentence s_a ≝ True\n```',
    leanCheck: async (text) => (checked.push(text), []),
    baseErrors: new Set<string>(),
  })
  assert.equal(checked.length, 1)
  assert.equal(ui.get().edits?.[0].status, 'ok')
})
