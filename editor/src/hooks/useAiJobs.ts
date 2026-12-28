// AI CLI の検出・設定・ワークスペースコマンド・並列ジョブ管理と結果の適用（ADR 0023・0026〜0028・0041〜0044・0113）
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { T } from '../i18n/index.ts'
import type { Diagnostic } from '../lsp.ts'
import { outlineToLean, type Outline } from '../model.ts'
import { combinedSource, fileOutlines, homeOf, homesOf } from '../workspace.ts'
import { store } from '../store.ts'
import type { ResultState } from '../Result.tsx'
import type { SettingsSection } from '../Settings.tsx'
import { builtinCommands } from '../builtins.ts'
import { buildPrompt, mergeCommands, parseCommand, targetIds, targetLabels, type AiCommand, type CommandTarget } from '../commands.ts'
import { applyEdits, commandKeys, describeError, pruneEdits, rangesOverlap, realizeIds, staleKeys } from '../edits.ts'
import { jobHoldsRange, jobLocksRange, rootsOf, runAiCommand, startableJobs, type LeanMsg } from '../runCommand.ts'
import { notifyAway } from '../notify.ts'
import { aiEntries, aiLabel, emptyAiSettings, firstAi, providerOf, type AiDetectResult, type AiEntry, type AiSettings, type FoundAi } from '../ai.ts'
import { baseName, recall, remember } from '../util.ts'
import {
  dropUnshown,
  hintHere,
  labelOf,
  placements,
  runningActions,
  runningKey,
  staleFormalActions,
  targetSentenceIds,
  whenNotComposing,
  type RunningState,
} from '../editor/index.ts'
import type { Placement } from '../ops.ts'

/** AI のコマンドの実行（ADR 0041） */
export interface Job {
  id: number
  name: string
  cmdId: string
  output: AiCommand['output']
  where: string
  path: string
  range: string[] | null
  snapshot: Outline
  result: ResultState
  waiting?: { cmd: AiCommand; target: CommandTarget; use: AiEntry; cursor: string[] }
  at: Placement[]
}

/** 実行中か待っている（範囲を押さえている）コマンド */
export const isJobActive = (j: Job) => j.result.busy || !!j.waiting

export interface UseAiJobsDeps {
  editor: Editor | null
  workspace: string
  workspaceRef: MutableRefObject<string>
  lakeRoot: MutableRefObject<string>
  mathlibRef: MutableRefObject<string[] | null>
  setMathlib: (m: string[] | null) => void
  lastTexts: MutableRefObject<Map<string, string>>
  fileDiags: MutableRefObject<Map<string, Diagnostic[]>>
  timer: MutableRefObject<number | undefined>
  sync: () => Promise<void>
  openWorkspace: (dir: string) => Promise<void>
  confirmFormal: (ids: readonly string[]) => void
  setStatus: (s: string) => void
  setSettings: (s: SettingsSection | null) => void
  setPanelOpen: (f: (open: boolean) => boolean) => void
}

export function useAiJobs({
  editor,
  workspace,
  workspaceRef,
  lakeRoot,
  mathlibRef,
  setMathlib,
  lastTexts,
  fileDiags,
  timer,
  sync,
  openWorkspace,
  confirmFormal,
  setStatus,
  setSettings,
  setPanelOpen,
}: UseAiJobsDeps) {
  const [aiFound, setAiFound] = useState<FoundAi[]>([])
  const [aiSearched, setAiSearched] = useState<string[]>([])
  const [aiDetecting, setAiDetecting] = useState(false)
  const [aiSettings, setAiSettingsState] = useState<AiSettings>(() => {
    try {
      return { ...emptyAiSettings, ...JSON.parse(recall('ai') ?? '{}') }
    } catch {
      return emptyAiSettings
    }
  })
  const [wsCommands, setWsCommands] = useState<AiCommand[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [openJob, setOpenJob] = useState<number | null>(null)
  const openJobRef = useRef(openJob)
  openJobRef.current = openJob
  const jobSeq = useRef(0)
  const jobsRef = useRef(jobs)
  jobsRef.current = jobs
  const report = jobs.find((j) => j.id === openJob)?.result ?? null
  const reportRef = useRef(report)
  reportRef.current = report

  const updateJob = (id: number, f: (r: ResultState) => ResultState) =>
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, result: f(j.result) } : j)))

  /** 結果の欄を閉じる。動いているものは隠すだけ（裏で続く）、終わったものは捨てる */
  const closeJob = (id: number | null) => {
    if (id == null) return
    setOpenJob(null)
    setJobs((js) => js.filter((j) => j.id !== id || isJobActive(j)))
  }
  const closeJobRef = useRef(closeJob)
  closeJobRef.current = closeJob

  /** 動いているものをやめる（結果を捨て、裏で走っている AI CLI プロセスも止める） */
  const cancelJob = (id: number) => {
    setOpenJob(null)
    setJobs((js) => js.filter((j) => j.id !== id))
    void invoke('ai_cancel', { jobId: String(id) }).catch(() => {})
  }

  // 起動時に使える AI を探しておく（ADR 0023・0144）
  useEffect(() => {
    void invoke<AiDetectResult>('ai_detect').then(
      (res) => {
        setAiFound(res.found)
        setAiSearched(res.searched)
      },
      () => {},
    )
  }, [])

  // 実行中の範囲を行に示し、edits コマンドの実行中だけ書き換えられないようにする（ADR 0041・0042）
  useEffect(() => {
    store.locked = new Map()
    const st: RunningState = { lines: {}, locked: {}, labels: [] }
    for (const j of jobs) {
      const root = j.range ? (rootsOf(j.snapshot, j.range)[0] ?? j.range[0]) : '*'
      if (j.waiting) st.labels.push({ id: root, job: j.id, busy: true, text: T.app.jobWaiting(j.name) })
      else if (j.result.busy) {
        const lock = jobLocksRange(j)
        for (const id of j.range ?? ['*']) {
          st.lines[id] ??= j.name
          if (lock) {
            st.locked[id] ??= j.name
            if (!store.locked.has(id)) store.locked.set(id, j.name)
          }
        }
        st.labels.push({ id: root, job: j.id, busy: true, text: T.app.jobRunning(j.name) })
      } else if (!j.result.applied && !j.result.view?.attached) {
        const n = (j.result.edits?.length ?? 0) + (j.result.modules?.length ?? 0)
        st.labels.push({ id: root, job: j.id, busy: false, text: T.app.jobFinished(j.name, n) })
      }
    }
    store.onRefuse = setStatus
    runningActions.open = setOpenJob
    staleFormalActions.open = (id) => {
      store.jump({ id, end: true })
      setPanelOpen(() => true)
      editor?.commands.focus()
    }
    if (!editor) return
    whenNotComposing(editor, () => editor.view.dispatch(editor.state.tr.setMeta(runningKey, st)))
  }, [editor, jobs, setStatus, setPanelOpen])

  const setAiSettings = (s: AiSettings) => {
    setAiSettingsState(s)
    remember('ai', JSON.stringify(s))
  }

  const detectAi = async () => {
    setAiDetecting(true)
    try {
      const res = await invoke<AiDetectResult>('ai_detect', { refresh: true })
      setAiFound(res.found)
      setAiSearched(res.searched)
    } catch (e) {
      setStatus(T.common.error(String(e)))
    } finally {
      setAiDetecting(false)
    }
  }

  const ais = aiEntries(aiFound, aiSettings)
  const firstUse = firstAi(ais)

  /** ワークスペースのコマンドを読み直す（ADR 0026） */
  const loadCommands = useCallback(async (dir: string) => {
    if (!dir) return setWsCommands([])
    try {
      const files: [string, string][] = await invoke('list_commands', { dir })
      setWsCommands(files.map(([p, text]) => parseCommand(p, baseName(p).replace(/\.md$/, ''), text)))
    } catch {
      setWsCommands([])
    }
  }, [])
  useEffect(() => void loadCommands(workspace), [workspace, loadCommands])
  const aiCommands = mergeCommands(builtinCommands, wsCommands)

  /** ワークスペースにコマンドのファイルを作り（あれば作らない）、既定のアプリで開く */
  const writeCommand = async (name: string, text: string) => {
    if (!workspace) return setStatus(T.app.noWorkspace)
    try {
      const p: string = await invoke('create_command', { dir: workspace, name, text })
      await loadCommands(workspace)
      await invoke('open_path', { path: p })
      setStatus(T.app.commandFile(p))
    } catch (e) {
      setStatus(T.common.error(String(e)))
    }
  }

  /** AI のコマンドを動かす。書きかけを正本に書いてから、文書と今の Lean のエラーを渡す */
  const runCommand = (cmd: AiCommand, target: CommandTarget, ai?: AiEntry) => {
    if (!workspace || !editor) return
    const use = ai ?? firstAi(ais)
    if (!use) {
      setSettings('ai')
      return setStatus(T.app.noAi)
    }
    const cursor = targetSentenceIds(editor)
    const ids = targetIds(target, cursor, store.outline)
    if (!ids.length) return setStatus(T.common.noCursor)
    const p = homeOf(store.outline, ids[0]) ?? ''
    const range = ids
    const id = ++jobSeq.current
    const head = (labelOf(store.outline, ids[0]) ?? '').slice(0, 12) || T.app.emptySentence
    const title = T.app.jobTitle(cmd.title, targetLabels[target], ids.length, aiLabel(use))
    const clash = jobsRef.current.find((j) => jobHoldsRange(j) && rangesOverlap(j.range, range))
    const job: Job = {
      id,
      name: cmd.title,
      cmdId: cmd.id,
      output: cmd.output,
      where: head,
      path: p,
      range,
      snapshot: store.outline,
      result: { title, text: '', busy: false },
      waiting: { cmd, target, use, cursor },
      at: placements(editor),
    }
    jobsRef.current = [...jobsRef.current, job]
    setJobs((js) => [...js, job])
    setStatus(clash ? T.app.queued(clash.name) : '')
  }

  /** 待っているコマンドを動かす。対象は動き出すときの文書で決め直す */
  const startJob = async (job: Job) => {
    const { cmd, target, use, cursor } = job.waiting!
    const p = job.path
    clearTimeout(timer.current)
    await sync()
    const o = store.outline
    const ids = targetIds(target, cursor.filter((id) => o.sentences.some((s) => s.id === id)), o)
    if (!ids.length) {
      setJobs((js) => js.filter((j) => j.id !== job.id))
      return setStatus(T.app.targetGone(cmd.title))
    }
    const range = ids
    const basePaths = [...new Set(ids.map((x) => homeOf(o, x)).filter((x): x is string => !!x))]
    if (!basePaths.length && p) basePaths.push(p)
    const beforeMap = new Map(o.sentences.map((s) => [s.id, s]))
    const toSource = (x: Outline, extraModules: readonly string[] = []) => {
      const h = homesOf(x)
      const paths = new Set(basePaths)
      for (const s of x.sentences) {
        const prev = beforeMap.get(s.id)
        if (!prev || prev !== s) {
          const fp = h[s.id]
          if (fp) paths.add(fp)
        }
      }
      const mods = [...new Set([...(mathlibRef.current ?? []), ...extraModules])].sort()
      return combinedSource(x, lakeRoot.current, [...paths], mods).source
    }
    const initial = combinedSource(o, lakeRoot.current, basePaths, mathlibRef.current ?? [])
    const source = initial.source
    const nowErrors = initial.paths.flatMap((fp) => {
      const last = lastTexts.current.get(fp)
      if (!last) return []
      const keys = commandKeys(last)
      return (fileDiags.current.get(fp) ?? [])
        .filter((d) => d.severity === 1)
        .map((d) => describeError(keys, { line: d.range.start.line, message: d.message }))
    })
    // 単一ファイルで LSP が最新ソースの診断をすでに持っていれば、変更前ベースラインの lean_check 起動を省く
    let baseErrors: Set<string> | undefined
    if (initial.paths.length === 1) {
      const fp = initial.paths[0]
      if (lastTexts.current.get(fp) === source && fileDiags.current.has(fp)) {
        const keys = commandKeys(source)
        baseErrors = new Set(
          (fileDiags.current.get(fp) ?? [])
            .filter((d) => d.severity === 1)
            .map((d) => `${keys[d.range.start.line]}\u0000${d.message}`),
        )
      }
    }
    const title = job.result.title
    const id = job.id
    const ws = workspaceRef.current
    const curMathlib = mathlibRef.current
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, waiting: undefined, range, snapshot: o, result: { title, text: '', busy: true } } : j)))
    const view = cmd.output === 'html' ? store.attach.views[ids[0]] : undefined
    await runAiCommand(cmd, o, source, buildPrompt(cmd, o, p, source, ids, nowErrors, view, curMathlib), title, aiLabel(use), {
      ask: (prompt) => invoke('ai_run', { provider: providerOf(use), prompt, path: p, jobId: String(id) }),
      leanCheck: (text) => invoke<LeanMsg[]>('lean_check', { path: p, text }),
      show: (r) => updateJob(id, () => r),
      patch: (f) => updateJob(id, f),
      label: (sid) => labelOf(o, sid) || sid,
      toSource,
      currentModules: curMathlib,
      getAvailableModules: curMathlib !== null ? () => invoke<string[]>('mathlib_modules', { dir: ws }) : undefined,
      baseErrors,
    }, ids)
    await new Promise((r) => setTimeout(r, 0))
    const done = jobsRef.current.find((j) => j.id === id)
    if (!done) return
    if (openJobRef.current !== id) setStatus(T.app.jobDone(cmd.title))
    const n = (done.result.edits?.length ?? 0) + (done.result.modules?.length ?? 0)
    const isErr = done.result.text.startsWith(T.common.errorPrefix)
    if (cmd.id === 'builtin:fix-formal' && !isErr && !n) confirmFormal(ids)
    void notifyAway(T.app.notifyTitle(cmd.title), T.app.notifyBody(job.where, n || undefined, isErr))
  }
  const startJobRef = useRef(startJob)
  startJobRef.current = startJob
  const startedJobs = useRef(new Set<number>())

  useEffect(() => {
    for (const id of startableJobs(jobs, startedJobs.current)) {
      const j = jobs.find((x) => x.id === id)
      if (!j) continue
      startedJobs.current.add(id)
      void startJobRef.current(j)
    }
  }, [jobs])

  /** 選んだ書き換え案と Mathlib モジュール追加案を入れる */
  const applyChosen = async () => {
    const job = jobs.find((j) => j.id === openJob)
    if (!job || !editor || (!job.result.edits && !job.result.modules)) return
    const o = store.outline
    const editRows = job.result.edits ?? []
    const modRows = job.result.modules ?? []
    const stale = staleKeys(job.snapshot, o, editRows.filter((e) => e.accept).map((e) => e.edit))
    const busyIn = (id: string) => store.locked.has(id) || store.locked.has('*')
    const rows = editRows.map((e) =>
      stale.has(e.key)
        ? { ...e, status: 'unknown' as const, accept: false, errors: T.app.staleEdit }
        : e.accept && busyIn(e.edit.id)
          ? { ...e, status: 'unknown' as const, accept: false, errors: T.app.lockedEdit(store.locked.get(e.edit.id) ?? store.locked.get('*')!) }
          : e,
    )
    const chosen = rows.filter((e) => e.accept && e.status !== 'unknown').map((e) => e.edit)
    const chosenMods = modRows.filter((m) => m.accept && m.status !== 'unknown').map((m) => m.module)
    const addMods = chosenMods.filter((m) => mathlibRef.current && !mathlibRef.current.includes(m))

    let done = chosen.length > 0 && store.commit(applyEdits(o, realizeIds(o, pruneEdits(o, chosen))), { hint: hintHere(editor) })
    if (done && job.cmdId === 'builtin:fix-formal') confirmFormal(job.range ?? [])

    if (addMods.length > 0 && workspace && mathlibRef.current) {
      const nextMods = [...new Set([...mathlibRef.current, ...addMods])].sort()
      updateJob(job.id, (r) => ({
        ...r,
        ...(editRows.length ? { edits: rows } : {}),
        busy: true,
        note: T.result.applyingModules,
      }))
      clearTimeout(timer.current)
      store.settleHomes()
      const cut = store.clip?.mode === 'move' ? new Set(store.clip.ids) : null
      const curOutline = cut ? dropUnshown(store.outline, cut, []) : store.outline
      const prevMods = mathlibRef.current
      mathlibRef.current = nextMods
      setMathlib(nextMods)
      let addedOk = false
      try {
        const { files } = fileOutlines(curOutline, lakeRoot.current, nextMods)
        for (const [p, part] of files) {
          const text = outlineToLean(part)
          if (text === lastTexts.current.get(p)) continue
          if (lastTexts.current.get(p) === undefined && !part.sentences.length) continue
          lastTexts.current.set(p, text)
          await invoke('write_file', { path: p, content: text, workspace })
        }
        await invoke('set_mathlib_modules', { dir: workspace, modules: nextMods })
        await openWorkspace(workspace)
        addedOk = true
        done = true
      } catch (e) {
        mathlibRef.current = prevMods
        setMathlib(prevMods)
        setStatus(T.common.error(String(e)))
      }
      updateJob(job.id, (r) => ({
        ...r,
        ...(editRows.length ? { edits: rows } : {}),
        busy: false,
        note: undefined,
        applied: done || r.applied,
        appliedModules: addedOk || r.appliedModules,
      }))
    } else {
      const alreadyHasMods = chosenMods.length > 0 && addMods.length === 0
      updateJob(job.id, (r) => ({
        ...r,
        ...(editRows.length ? { edits: rows } : {}),
        applied: done || alreadyHasMods || r.applied,
      }))
    }
    if (stale.size) setStatus(T.app.staleSkipped(stale.size))
  }

  return {
    aiDetecting,
    aiSearched,
    aiSettings,
    setAiSettings,
    detectAi,
    ais,
    firstUse,
    aiCommands,
    loadCommands,
    writeCommand,
    jobs,
    openJob,
    setOpenJob,
    openJobRef,
    report,
    reportRef,
    updateJob,
    closeJob,
    closeJobRef,
    cancelJob,
    runCommand,
    applyChosen,
  }
}
