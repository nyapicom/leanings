// AI のコマンドを動かす（ADR 0026・0028）。output が edits なら、書き換え案を Lean で確かめ、
// 通らない案はエラーを渡して AI にやり直させ（RETRIES 回まで）、結果の欄に差分を出す。
// 画面や Tauri には触らない：AI・Lean・結果の欄は deps で受け取る。
import { displayText, outlineToLean, type Outline } from './model.ts'
import { get } from './ops.ts'
import { retryPrompt, type AiCommand } from './commands.ts'
import {
  applyEdits,
  commandKeys,
  currentOf,
  describeError,
  editKey,
  editLabel,
  editLineKeys,
  editProblem,
  editShow,
  emptyOld,
  linkedGroups,
  parentsOfEdit,
  parseEdits,
  unchanged,
  type Edit,
} from './edits.ts'
import type { EditRow, ResultState } from './Result.tsx'

/** 書き換え案が Lean で通らないとき、エラーを渡して AI にやり直させる回数（ADR 0028） */
export const RETRIES = 2

/** Lean（`lake env lean`）のメッセージ */
export type LeanMsg = { line: number; severity: string; message: string }

export interface RunDeps {
  /** AI にプロンプトを渡し、答えを受け取る */
  ask: (prompt: string) => Promise<string>
  /** 文書のソースを Lean で確かめる */
  leanCheck: (text: string) => Promise<LeanMsg[]>
  /** 結果の欄を出し直す */
  show: (r: ResultState) => void
  /** 結果の欄を変える（この実行の欄がまだ開いているときだけ f を当てる） */
  patch: (f: (r: ResultState) => ResultState) => void
  /** リンク先の文の表示 */
  label: (id: string) => string
}

/**
 * コマンドを動かす。o・source は頼んだときの文書と正本、prompt は最初のプロンプト、aiName は欄に出す AI の名前
 */
export async function runAiCommand(cmd: AiCommand, o: Outline, source: string, prompt: string, title: string, aiName: string, deps: RunDeps) {
  const { ask, leanCheck, show, patch } = deps
  show({ title, text: `${aiName} が考えている…（1〜数分かかる）`, busy: true })
  let text: string
  try {
    text = await ask(prompt)
  } catch (e) {
    return show({ title, text: `エラー：${String(e)}`, busy: false })
  }
  if (cmd.output !== 'edits') return show({ title, text, busy: false })

  /** 今と同じ案は出さない */
  const changed = (es: Edit[]) => es.filter((e) => !unchanged(o, e))
  let edits = changed(parseEdits(text, cmd.edits))
  const rowOf = (e: Edit): EditRow => rowOfEdit(o, e, edits, deps.label)
  let answers = text
  show({ title, text: answers, busy: false, edits: edits.map(rowOf) })
  if (!edits.length) return
  const srcKeys = commandKeys(source)
  try {
    // 入れる前のエラー（案で新しく出たものだけを見るため）
    const base = await leanCheck(source)
    const old = new Set(base.filter((m) => m.severity === 'error').map((m) => `${srcKeys[m.line]}\u0000${m.message}`))
    for (let round = 0; ; round++) {
      const known = edits.filter((e) => !editProblem(o, e, edits))
      const after = outlineToLean(applyEdits(o, known))
      const keys = commandKeys(after)
      const cand = await leanCheck(after)
      const fresh = cand.filter((m) => m.severity === 'error' && !old.has(`${keys[m.line]}\u0000${m.message}`))
      const errsOf = (e: Edit) => {
        const ks = editLineKeys(e)
        return fresh.filter((m) => ks.includes(keys[m.line])).map((m) => m.message)
      }
      const mine = new Set(known.flatMap(editLineKeys))
      const broken = fresh.filter((m) => !mine.has(keys[m.line]))
      const rows0 = edits.map((e): EditRow => {
        const r = rowOf(e)
        if (r.status === 'unknown') return r
        const errs = errsOf(e)
        return { ...r, status: errs.length ? 'error' : 'ok', errors: errs.join('\n'), accept: !errs.length }
      })
      // 新しい文とそれを指す案は一緒に入れる：まとまりの中に通らない案があれば、どれも選ばない
      const badGroups = new Set(rows0.filter((r) => r.status !== 'ok').map((r) => r.group))
      const rows = rows0.map((r) => (badGroups.has(r.group) ? { ...r, accept: false } : r))
      const done = !fresh.length || round >= RETRIES
      patch((r) => ({
        ...r,
        text: answers,
        edits: rows,
        broken: broken.map((m) => describeError(keys, m).slice(2)),
        busy: !done,
        note: done ? undefined : `Lean のエラーを ${aiName} に渡して直させている（${round + 1} 回目）…`,
      }))
      if (done) return
      // 通らなかった案を、エラーを添えてやり直させる。返ってきた案で置き換える
      const again = await ask(retryPrompt(prompt, answers, fresh.map((m) => describeError(keys, m))))
      answers += `\n\n---\n（Lean のエラーを渡した ${round + 1} 回目の答え）\n\n${again}`
      const byKey = new Map(edits.map((e) => [editKey(e), e]))
      for (const e of changed(parseEdits(again, cmd.edits))) byKey.set(editKey(e), e)
      // 取り下げた案（エラーが出たのに直されなかったもの）は残す（エラーのまま示す）
      edits = [...byKey.values()]
    }
  } catch (e) {
    patch((r) => ({
      ...r,
      busy: false,
      note: undefined,
      edits: r.edits?.map((x) => (x.status === 'checking' ? { ...x, status: 'error', errors: `確かめられない：${String(e)}` } : x)),
    }))
  }
}

/** 案を結果の欄の1行にする（Lean で確かめる前） */
export function rowOfEdit(o: Outline, e: Edit, all: Edit[], label: (id: string) => string): EditRow {
  const s = get(o, e.id)
  const problem = editProblem(o, e, all)
  return {
    key: editKey(e),
    edit: e,
    label: editLabel(e, o),
    text: s ? displayText(s.text, label) : parentsOfEdit(o, all, e.id),
    old: currentOf(o, e),
    oldEmpty: emptyOld(o, e),
    next: editShow(o, e, all),
    group: linkedGroups(o, all).get(editKey(e)),
    status: problem ? 'unknown' : 'checking',
    errors: problem ?? '',
    accept: false,
  }
}
