// AI のコマンドを動かす（ADR 0026・0028）。output が edits なら、書き換え案を Lean で確かめ、
// 通らない案はエラーを渡して AI にやり直させ（RETRIES 回まで）、結果の欄に差分を出す。
// 画面や Tauri には触らない：AI・Lean・結果の欄は deps で受け取る。
import { T } from './i18n/index.ts'
import { displayText, outlineToLean, type Outline } from './model.ts'
import { get } from './ops.ts'
import { descendants, parsePlaces, retryPrompt, type AiCommand } from './commands.ts'
import { headerWithMathlib, mathlibImports } from './workspace.ts'
import { suggestMathlibModules } from './mathlib.ts'
import {
  applyEdits,
  commandKeys,
  currentOf,
  describeError,
  editKey,
  editLabel,
  editLineKeys,
  editNeeds,
  editProblem,
  editShow,
  emptyOld,
  linkedGroups,
  parentsOfEdit,
  parseEdits,
  parseImports,
  pruneEdits,
  rangesOverlap,
  treeText,
  unchanged,
  type Edit,
} from './edits.ts'
import type { EditRow, ModuleRow, PlaceRow, ResultState } from './Result.tsx'
import { extractHtml } from './views.ts'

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
  /** 案を入れた文書の正本（確かめるファイル）。extraModules があれば Mathlib の import に足す。省けば文書全体を1ファイルにする（ADR 0063・0113） */
  toSource?: (o: Outline, extraModules?: readonly string[]) => string
  /** Mathlib が有効なとき、現在 import しているモジュール（0 件なら空配列）。無効なら null / undefined（ADR 0113） */
  currentModules?: readonly string[] | null
  /** ワークスペースで使える Mathlib のモジュール一覧（提案があったときだけ呼ぶ。存在確認と近い候補に使う） */
  getAvailableModules?: () => Promise<readonly string[]>
  /** すでに LSP で検証済みの変更前エラー集合（`${cmdKey}\u0000${message}`）。渡せば変更前 source の leanCheck を省ける */
  baseErrors?: ReadonlySet<string>
}

/**
 * コマンドを動かす。o・source は頼んだときの文書と正本、prompt は最初のプロンプト、aiName は欄に出す AI の名前
 */
export async function runAiCommand(
  cmd: AiCommand,
  o: Outline,
  source: string,
  prompt: string,
  title: string,
  aiName: string,
  deps: RunDeps,
  /** 対象の文（空なら文書全体） */
  ids: string[] = [],
) {
  const { ask, leanCheck, show, patch } = deps
  show({ title, text: T.run.thinking(aiName), busy: true })
  let text: string
  try {
    text = await ask(prompt)
  } catch (e) {
    return show({ title, text: T.common.error(String(e)), busy: false })
  }
  if (cmd.output === 'place') return show({ title, text, busy: false, places: placeRows(o, text, ids, deps.label) })
  // 行に付ける HTML（ADR 0092）。付けるかはユーザーが下見して決める
  if (cmd.output === 'html') {
    const got = extractHtml(text)
    if (!got || !ids[0]) return show({ title, text: `${T.run.noHtml}\n\n${text}`, busy: false })
    return show({ title, text: got.rest, busy: false, view: { id: ids[0], html: got.html, text: displayText(get(o, ids[0])?.text ?? '', deps.label).slice(0, 40) } })
  }
  if (cmd.output !== 'edits') return show({ title, text, busy: false })

  /** 対象の外の文の子の並びの案（ADR 0040。除いて、報告の頭に書く） */
  const outside: string[] = []
  const inTarget = (e: Edit) => {
    const ok = !ids.length || e.kind !== 'arrange' || !get(o, e.id) || ids.includes(e.id)
    if (!ok && !outside.includes(e.id)) outside.push(e.id)
    return ok
  }
  /** 今と同じ案は出さない */
  const changed = (es: Edit[]) => es.filter((e) => !unchanged(o, e) && inTarget(e))
  const canSuggestModules = deps.currentModules != null && cmd.edits.some((x) => x === 'formal' || x === 'proof')
  const currentMods = new Set(deps.currentModules ?? [])
  const proposedModules = (ans: string) => (canSuggestModules ? parseImports(ans).filter((m) => !currentMods.has(m)) : [])
  let edits = changed(parseEdits(text, cmd.edits))
  let modules = proposedModules(text)
  const rowOf = (e: Edit): EditRow => rowOfEdit(o, e, edits, deps.label)
  const checkingMods = (ms: readonly string[]): ModuleRow[] | undefined =>
    ms.length ? ms.map((m) => ({ module: m, status: 'checking', errors: '', accept: false })) : undefined
  const head = () =>
    outside.length
      ? T.run.outside(outside.map((id) => T.common.quote(displayText(get(o, id)?.text ?? id, deps.label).slice(0, 30))).join(' '))
      : ''
  let answers = text
  // 子を足す・並べ替える案は、対象の下の前後を並べて見せる（ADR 0040）
  const roots = rootsOf(o, ids)
  const compare =
    roots.length && cmd.edits.some((x) => x === 'children' || x === 'arrange')
      ? (chosen: Edit[]) => ({ before: treeText(o, roots), after: treeText(applyEdits(o, pruneEdits(o, chosen)), roots) })
      : undefined
  show({ title, text: head() + answers, busy: false, edits: edits.map(rowOf), modules: checkingMods(modules), compare })
  if (!edits.length && !modules.length) return
  const srcKeys = commandKeys(source)
  const toSrc = (x: Outline, extra: readonly string[]) => {
    if (deps.toSource) return deps.toSource(x, extra)
    if (!extra.length) return outlineToLean(x)
    const merged = [...new Set([...mathlibImports(x.header), ...extra])].sort()
    return outlineToLean({ ...x, header: headerWithMathlib(x.header, merged) })
  }
  let available: readonly string[] | null = null
  let availableSet: Set<string> | null = null
  try {
    // 入れる前のエラー（案で新しく出たものだけを見るため）。LSP 診断があれば変更前のコールドスタート検証を省く
    const old: ReadonlySet<string> = deps.baseErrors
      ? deps.baseErrors
      : new Set((await leanCheck(source)).filter((m) => m.severity === 'error').map((m) => `${srcKeys[m.line]}\u0000${m.message}`))
    for (let round = 0; ; round++) {
      // 提案されたモジュールがワークスペースの Mathlib に実在するか確かめる（ADR 0113）
      if (modules.length && !availableSet && deps.getAvailableModules) {
        available = await deps.getAvailableModules()
        availableSet = new Set(available)
      }
      const missing = availableSet ? modules.filter((m) => !availableSet!.has(m)) : []
      const validMods = availableSet ? modules.filter((m) => availableSet!.has(m)) : modules
      const missingReason = (m: string) => T.run.unknownModule(m, available ? suggestMathlibModules(m, available) : [])
      // 存在しないモジュール名があるときは、無駄な lean_check を回さず近い候補を添えてやり直させる
      if (missing.length && round < RETRIES) {
        const modRows: ModuleRow[] = modules.map((m) =>
          missing.includes(m)
            ? { module: m, status: 'unknown', errors: missingReason(m), accept: false }
            : { module: m, status: 'checking', errors: '', accept: false },
        )
        patch((r) => ({
          ...r,
          text: head() + answers,
          edits: edits.map(rowOf),
          modules: modRows,
          busy: true,
          note: T.run.retrying(aiName, round + 1),
        }))
        const errs = missing.map((m) => T.edits.errorLine(T.edits.whereImport(m), missingReason(m)))
        const again = await ask(retryPrompt(prompt, answers, errs))
        answers += `\n\n---\n${T.run.retryAnswer(round + 1)}\n\n${again}`
        const byKey = new Map(edits.map((e) => [editKey(e), e]))
        for (const e of changed(parseEdits(again, cmd.edits))) byKey.set(editKey(e), e)
        edits = [...byKey.values()]
        modules = [...new Set([...validMods, ...proposedModules(again)])]
        continue
      }
      const known = edits.filter((e) => !editProblem(o, e, edits))
      const after = toSrc(applyEdits(o, known), validMods)
      const keys = commandKeys(after)
      const cand = await leanCheck(after)
      const fresh = cand.filter((m) => m.severity === 'error' && !old.has(`${keys[m.line]}\u0000${m.message}`))
      const errsOf = (e: Edit) => {
        const ks = editLineKeys(e)
        return fresh.filter((m) => ks.includes(keys[m.line])).map((m) => m.message)
      }
      const modRows: ModuleRow[] | undefined = modules.length
        ? modules.map((m): ModuleRow => {
            if (missing.includes(m)) return { module: m, status: 'unknown', errors: missingReason(m), accept: false }
            const errs = fresh.filter((x) => keys[x.line] === `import:${m}`).map((x) => x.message)
            return { module: m, status: errs.length ? 'error' : 'ok', errors: errs.join('\n'), accept: !errs.length }
          })
        : undefined
      const mine = new Set([...known.flatMap(editLineKeys), ...validMods.map((m) => `import:${m}`)])
      const broken = fresh.filter((m) => !mine.has(keys[m.line]))
      const rows0 = edits.map((e): EditRow => {
        const r = rowOf(e)
        if (r.status === 'unknown') return r
        const errs = errsOf(e)
        return { ...r, status: errs.length ? 'error' : 'ok', errors: errs.join('\n'), accept: !errs.length }
      })
      const rows = settleRows(rows0)
      const done = (!fresh.length && !missing.length) || round >= RETRIES
      patch((r) => ({
        ...r,
        text: head() + answers,
        edits: rows,
        modules: modRows,
        broken: broken.map((m) => describeError(keys, m).slice(2)),
        busy: !done,
        note: done ? undefined : T.run.retrying(aiName, round + 1),
      }))
      if (done) return
      // 通らなかった案を、エラーを添えてやり直させる。返ってきた案で置き換える
      const again = await ask(retryPrompt(prompt, answers, fresh.map((m) => describeError(keys, m))))
      answers += `\n\n---\n${T.run.retryAnswer(round + 1)}\n\n${again}`
      const byKey = new Map(edits.map((e) => [editKey(e), e]))
      for (const e of changed(parseEdits(again, cmd.edits))) byKey.set(editKey(e), e)
      // 取り下げた案（エラーが出たのに直されなかったもの）は残す（エラーのまま示す）
      edits = [...byKey.values()]
      const okMods = (modRows ?? []).filter((m) => m.status === 'ok').map((m) => m.module)
      modules = [...new Set([...okMods, ...proposedModules(again)])]
    }
  } catch (e) {
    patch((r) => ({
      ...r,
      busy: false,
      note: undefined,
      edits: r.edits?.map((x) => (x.status === 'checking' ? { ...x, status: 'error', errors: T.run.cannotCheck(String(e)) } : x)),
      modules: r.modules?.map((x) => (x.status === 'checking' ? { ...x, status: 'error', errors: T.run.cannotCheck(String(e)) } : x)),
    }))
  }
}

/** 対象の文のうち、親が対象の中にないもの（循環ですべて親を持つなら最初の文） */
export function rootsOf(o: Outline, ids: string[]): string[] {
  const kids = new Set(ids.flatMap((id) => {
    const s = get(o, id)
    return s ? [...s.froms.flat(), ...s.items.map((i) => i.id)].filter((c) => c !== id) : []
  }))
  const roots = ids.filter((id) => !kids.has(id))
  return roots.length ? roots : ids.slice(0, 1)
}

/** 行の選び方の決まりを満たすか：新しい文は指す案のどれかが、リンク先の新しい文はすべてが選ばれている */
function satisfied(r: EditRow, on: Set<string>): boolean {
  return (!r.parents?.length || r.parents.some((k) => on.has(k))) && (r.requires ?? []).every((k) => on.has(k))
}

/** 選んだ鍵から、決まりを満たさない行を外していく（外すとそれに頼る行も外れる） */
function dropUnsatisfied(rows: EditRow[], on: Set<string>): Set<string> {
  for (let again = true; again; ) {
    again = false
    for (const r of rows)
      if (on.has(r.key) && !satisfied(r, on)) {
        for (const x of rows) if (x.key === r.key || (r.group && x.group === r.group)) on.delete(x.key)
        again = true
      }
  }
  return on
}

/**
 * Lean で確かめた後の初めの選び方：通った案を選ぶ。子の並びのまとまりに通らない案があれば、まとまりごと選ばない。
 * 通らない新しい文は外し、その下の新しい文も外す（親の文の案は残る。ADR 0040）
 */
export function settleRows(rows: EditRow[]): EditRow[] {
  const bad = new Set(rows.filter((r) => r.status !== 'ok' && r.group && rows.some((x) => x !== r && x.group === r.group)).map((r) => r.group))
  const on = dropUnsatisfied(rows, new Set(rows.filter((r) => r.accept && !bad.has(r.group)).map((r) => r.key)))
  return rows.map((r) => ({ ...r, accept: on.has(r.key) }))
}

/**
 * i 番目の行を切り替える（ADR 0040）。入れるときは、それが頼る行（新しい文の親の案・リンク先の新しい文）も入れる。
 * 外すときは、それに頼る行（その下の新しい文・それをリンクで指す案）も外す。子の並びのまとまりは一緒に切り替わる
 */
export function toggleRows(rows: EditRow[], i: number): EditRow[] {
  const t = rows[i]
  const on = new Set(rows.filter((r) => r.accept).map((r) => r.key))
  const byKey = new Map(rows.map((r) => [r.key, r]))
  const add = (r: EditRow) => {
    if (on.has(r.key) || r.status === 'unknown') return
    for (const x of rows) if (x.key === r.key || (r.group && x.group === r.group)) on.add(x.key)
    for (const x of rows) if (on.has(x.key) && x.key !== r.key && x.group === r.group) need(x)
    need(r)
  }
  const need = (r: EditRow) => {
    if (r.parents?.length && !r.parents.some((k) => on.has(k))) r.parents.forEach((k) => byKey.get(k) && add(byKey.get(k)!))
    for (const k of r.requires ?? []) if (byKey.get(k)) add(byKey.get(k)!)
  }
  if (t.accept) {
    for (const x of rows) if (x.key === t.key || (t.group && x.group === t.group)) on.delete(x.key)
    dropUnsatisfied(rows, on)
  } else add(t)
  return rows.map((r) => ({ ...r, accept: on.has(r.key) }))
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
    ...editNeeds(o, all).get(editKey(e)),
    status: problem ? 'unknown' : 'checking',
    errors: problem ?? '',
    accept: false,
  }
}

/** AI の答えから、移す先の候補の行を作る（ADR 0078）。対象の外の文・ない文・対象の子孫（置くと循環する）は除く */
export function placeRows(o: Outline, text: string, ids: string[], label: (id: string) => string): PlaceRow[] {
  const show = (id: string) => displayText(get(o, id)?.text ?? '', label)
  return parsePlaces(text)
    .filter((c) => ids.includes(c.id) && get(o, c.dest) && !descendants(o, [c.id]).includes(c.dest))
    .map((c) => ({ key: `${c.id}>${c.dest}`, ...c, text: show(c.id), destText: show(c.dest) }))
}

/** 待ち行列と実行中ロックの判定に使うジョブの情報（ADR 0042・0043） */
export interface JobLike {
  id: number
  output: AiCommand['output']
  range: string[] | null
  waiting?: unknown
  result: Pick<ResultState, 'busy' | 'applied' | 'edits' | 'modules' | 'places' | 'view'>
}

/** 実行中の範囲の編集を止めるか：書き換え案を作るコマンド（edits）の実行中だけロックする（report・html・place はロックしない） */
export function jobLocksRange(j: JobLike): boolean {
  return j.output === 'edits' && j.result.busy
}

/** 範囲の重なる次のコマンドを待たせるか：実行中・待機中、または未適用／未反映の結果（edits・place・html）が残っている間 */
export function jobHoldsRange(j: JobLike): boolean {
  if (j.result.busy || !!j.waiting) return true
  if (j.output === 'edits') return !j.result.applied && ((j.result.edits?.length ?? 0) > 0 || (j.result.modules?.length ?? 0) > 0)
  if (j.output === 'place') return (j.result.places?.length ?? 0) > 0 && !j.result.places?.some((p) => p.done)
  if (j.output === 'html') return !!j.result.view && !j.result.view.attached
  return false
}

/** 待っているジョブのうち、前にある範囲を押さえているジョブ（jobHoldsRange）と範囲が重ならないものを頼んだ順に返す */
export function startableJobs(jobs: readonly JobLike[], started: ReadonlySet<number>): number[] {
  const out: number[] = []
  jobs.forEach((j, i) => {
    if (!j.waiting || started.has(j.id)) return
    if (jobs.slice(0, i).some((x) => jobHoldsRange(x) && rangesOverlap(x.range, j.range))) return
    out.push(j.id)
  })
  return out
}
