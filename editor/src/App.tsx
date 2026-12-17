// 画面全体：上の欄、エディタ、右の欄と、正本（Lean ファイル）・Lean の言語サーバー・AI とのやり取り。
import { langNames, langSetting, setLangSetting, T, type LangSetting } from './i18n/index.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { ask, open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { LeanClient, type Diagnostic } from './lsp'
import { establishedOf, outlineToLean, type DocJson, type Outline } from './model.ts'
import { combinedSource, cycleFix, dependentsOf, fileOutlines, homeOf, homesOf, isSplitFile, mergeDocs, outlineFromFiles, type ScopeNeed } from './workspace.ts'
import { dropUnusedPremises, get, unusedPremises, update } from './ops.ts'
import { store, type Attach } from './store.ts'
import { Palette, type Command, type PaletteItem } from './Palette.tsx'
import { BACKUP_MODES, Settings, type BackupMode, type SettingsSection } from './Settings.tsx'
import { mathlibProgressText, type MathlibProgress } from './mathlib.ts'
import { Result, type ResultState } from './Result.tsx'
import { SentencePanel } from './SentencePanel.tsx'
import { useSearch } from './SearchBar.tsx'
import { builtinCommands, commandTemplate } from './builtins.ts'
import { buildPrompt, mergeCommands, parseCommand, targetIds, targetLabels, type AiCommand, type CommandTarget } from './commands.ts'
import { applyEdits, commandKeys, describeError, pruneEdits, rangesOverlap, realizeIds, staleKeys } from './edits.ts'
import { jobHoldsRange, jobLocksRange, rootsOf, runAiCommand, startableJobs, type LeanMsg } from './runCommand.ts'
import { notifyAway } from './notify.ts'
import { definitionsOf, derivedOf, errorsOf, provedGroups, refsOf, usedOf } from './leanResult.ts'
import { markChecked, parseBaselines, staleFormals, syncBaselines, type FormalBaselines, type StaleMap } from './staleFormal.ts'
import { aiEntries, aiLabel, emptyAiSettings, firstAi, providerOf, type AiEntry, type AiSettings, type FoundAi } from './ai.ts'
import { baseName, recall, relativeTo, remember } from './util.ts'
import {
  currentOcc,
  dropUnshown,
  extensions,
  hintHere,
  initialContent,
  labelOf,
  provedKey,
  pullTexts,
  runningActions,
  runningKey,
  staleFormalActions,
  staleFormalKey,
  imageExt,
  viewActions,
  viewsKey,
  type AttachedImage,
  type RunningState,
  render,
  setRelation,
  statusKey,
  zoomIn,
  zoomOut,
  targetSentenceIds,
  whenNotComposing,
  placements,
  placeAt,
  unplaceable,
} from './editor/index.ts'
import type { Placement } from './ops.ts'
import { STEP_PENALTY, ranker, recordPick, setPickWorkspace } from './rank.ts'
import { imageName } from './views.ts'
import { argumentSteps } from './foundation.ts'
import { alignMarks } from './editor/marks.ts'

const DEBOUNCE_MS = 400
// 書くのが止まってから自動コミットするまで（ADR 0097）
const AUTOCOMMIT_MS = 5 * 60 * 1000

/** 長い本文を max 文字で切る */
const short = (t: string, max: number) => (t.length > max ? t.slice(0, max) + '…' : t)

/** AI のコマンドの実行（ADR 0041） */
interface Job {
  id: number
  /** コマンドの題（上の印に出す） */
  name: string
  /** コマンドの ID（誤訳を直す完了時の自動確認済みに使う。ADR 0111） */
  cmdId: string
  /** コマンドの出力の種類（edits の実行中だけ範囲をロックする。未適用の結果があれば範囲の重なる次を待たせる） */
  output: AiCommand['output']
  /** 対象の最初の文の本文の頭（上の印に出す） */
  where: string
  /** 対象の最初の文の置き場のファイル（AI に正本として渡し、案を確かめる。ADR 0063） */
  path: string
  /** 対象の文。null は文書全体 */
  range: string[] | null
  /** 頼んだときの文書（待っている間は頼んだ時点、動き出したら動き出した時点） */
  snapshot: Outline
  result: ResultState
  /** 範囲の重なるコマンドが終わるのを待っている（ADR 0043）。動き出すときに使うもの */
  waiting?: { cmd: AiCommand; target: CommandTarget; use: AiEntry; cursor: string[] }
  /** 頼んだときの対象の行の出現（移す先の候補を選んだとき、ここから外す。ADR 0078） */
  at: Placement[]
}

/** 実行中か待っている（範囲を押さえている）コマンド */
const active = (j: Job) => j.result.busy || !!j.waiting

export default function App() {
  const lean = useRef(new LeanClient())
  /** 開いているワークスペース（ADR 0063。ワークスペースのファイルを1つの文書として見せる） */
  const workspaceRef = useRef('')
  /** ファイルごとの、最後に書いた正本・確かめに出した最新の版・RPC の結果・診断 */
  const lastTexts = useRef(new Map<string, string>())
  const latest = useRef(new Map<string, number>())
  const fileDocs = useRef(new Map<string, DocJson>())
  const fileDiags = useRef(new Map<string, Diagnostic[]>())
  /** ワークスペースの Lake プロジェクトの根（ファイルのモジュール名に使う） */
  const lakeRoot = useRef('')
  /** ワークスペースが Mathlib を使うなら、import するモジュール（ADR 0069・0070）。文書のファイルはすべて同じモジュールを import する */
  const mathlibRef = useRef<string[] | null>(null)
  const [mathlib, setMathlib] = useState<string[] | null>(null)
  /** Mathlib を取ってきている間の進み具合（ADR 0071）。取ってきていなければ null */
  const [mathlibProgress, setMathlibProgress] = useState<MathlibProgress | null>(null)
  /** 循環するので import にしなかった参照（ADR 0064） */
  const [cycles, setCycles] = useState<ScopeNeed[]>([])
  const version = useRef(1)
  const timer = useRef<number | undefined>(undefined)
  // バックアップの方式と、自動コミットを待つ時計（ADR 0097）
  const [backup, setBackup] = useState<BackupMode | null>(null)
  const backupRef = useRef<BackupMode | null>(null)
  const [gitReady, setGitReady] = useState(false)
  const commitTimer = useRef<number | undefined>(undefined)
  useEffect(() => void invoke<boolean>('git_ready').then(setGitReady).catch(() => {}), [])
  const [status, setStatus] = useState(T.app.starting)
  const [problems, setProblems] = useState<string[]>([])
  const [diags, setDiags] = useState<{ path: string; d: Diagnostic }[]>([])
  const [, setTick] = useState(0)
  const [showLean, setShowLean] = useState(false)
  // 右の欄（選択中の文・問題・Lean のソース）は証明を書くときだけ要るので出し入れする。既定は隠す（ADR 0074）
  const [panelOpen, setPanelOpenState] = useState(() => recall('panel') === 'open')
  const setPanelOpen = useCallback((f: (open: boolean) => boolean) => {
    setPanelOpenState((o) => {
      const n = f(o)
      remember('panel', n ? 'open' : 'closed')
      return n
    })
  }, [])
  /** コマンドパレット（ADR 0022） */
  const [palette, setPalette] = useState<'commands' | 'docs' | 'pick' | null>(null)
  const [pick, setPick] = useState<{ placeholder: string; items: PaletteItem[] }>()
  /** AI（ADR 0023）：見つけた CLI、設定、設定の欄を開いているか */
  const [aiFound, setAiFound] = useState<FoundAi[]>([])
  const [aiDetecting, setAiDetecting] = useState(false)
  const [aiSettings, setAiSettingsState] = useState<AiSettings>(() => {
    try {
      return { ...emptyAiSettings, ...JSON.parse(recall('ai') ?? '{}') }
    } catch {
      return emptyAiSettings
    }
  })
  /** 設定の画面（ADR 0025）。null は閉じている */
  const [settings, setSettings] = useState<SettingsSection | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  /**
   * AI のコマンドの実行（ADR 0041）。範囲の重ならないものは並べて動かす。range は対象の文（null は文書全体）、
   * snapshot は頼んだときの文書。結果の欄に出しているのは openJob の1つ
   */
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
    setJobs((js) => js.filter((j) => j.id !== id || active(j)))
  }
  const closeJobRef = useRef(closeJob)
  closeJobRef.current = closeJob
  /** 動いているものをやめる（結果を捨てる。AI の CLI は裏で終わるまで動く） */
  const cancelJob = (id: number) => {
    setOpenJob(null)
    setJobs((js) => js.filter((j) => j.id !== id))
  }
  /** ワークスペースのコマンド（ADR 0026） */
  const [wsCommands, setWsCommands] = useState<AiCommand[]>([])
  /** 形式化・証明のエラー（leanResult.ts の DocErrors.extra） */
  const [extraErrors, setExtraErrors] = useState<Record<string, string>>({})
  /** 形式化後に本文・限定が変わった文の検知（ADR 0111）。基準はワークスペースごとに localStorage へ保存 */
  const baselinesRef = useRef<FormalBaselines>({})
  const staleRef = useRef<StaleMap>({})
  const [staleMap, setStaleMap] = useState<StaleMap>({})
  const lastDoc = useRef<DocJson | null>(null)
  const searchOpen = useRef(false)

  // 行頭の記号の縦位置を、使っている書体で測って合わせる（ADR 0086）
  useEffect(() => {
    alignMarks()
    void document.fonts.ready.then(alignMarks)
  }, [])

  const editor = useEditor({
    extensions,
    content: initialContent,
    onUpdate: ({ editor }) => {
      if (!store.rendering) pullTexts(editor)
      if (searchOpen.current) setTick((t) => t + 1)
    },
    onSelectionUpdate: () => setTick((t) => t + 1),
  })

  // 開発時はブラウザから操作して確かめられるように
  if (import.meta.env.DEV && editor) Object.assign(window, { editor, store })

  /**
   * 右の欄で操作したら、編集中の文へフォーカスを戻す。選択欄にフォーカスが残ると、
   * 打った文字で選択肢が選ばれて関係が変わってしまう（WKWebView）
   */
  const backToEditor = (el?: EventTarget | null) => {
    if (el instanceof HTMLElement) el.blur()
    editor?.commands.focus()
  }

  /** 検索（⌘F。ADR 0024） */
  const search = useSearch(editor, backToEditor)
  searchOpen.current = search.isOpen
  const searchRef = useRef(search)
  searchRef.current = search

  // 実行中の範囲を行に示し、edits コマンドの実行中だけ書き換えられないようにする。範囲の根の行末に、実行中か結果があるかを出す（ADR 0041・0042）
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
  }, [editor, jobs])

  /** 形式化ズレの印を画面とエディタへ反映する（変化がなければ再描画しない） */
  const pushStale = useCallback(
    (next: StaleMap) => {
      const same = JSON.stringify(staleRef.current) === JSON.stringify(next)
      staleRef.current = next
      if (!same) setStaleMap(next)
      if (!editor) return
      if (!same) whenNotComposing(editor, () => editor.view.dispatch(editor.state.tr.setMeta(staleFormalKey, next)))
    },
    [editor],
  )
  const refreshStale = useCallback(
    (o: Outline, dir = workspaceRef.current) => {
      if (!dir) return
      const synced = syncBaselines(o, baselinesRef.current)
      baselinesRef.current = synced
      remember(`staleFormal:${dir}`, JSON.stringify(synced))
      pushStale(staleFormals(o, synced))
    },
    [pushStale],
  )
  const confirmFormal = useCallback(
    (ids: readonly string[]) => {
      const dir = workspaceRef.current
      if (!dir || !ids.length) return
      const next = markChecked(store.outline, baselinesRef.current, ids)
      baselinesRef.current = next
      remember(`staleFormal:${dir}`, JSON.stringify(next))
      pushStale(staleFormals(store.outline, next))
    },
    [pushStale],
  )
  useEffect(() => {
    if (!editor) return
    whenNotComposing(editor, () => editor.view.dispatch(editor.state.tr.setMeta(staleFormalKey, staleRef.current)))
  }, [editor])


  /** ファイルごとの Lean の結果をまとめて画面に反映する */
  const applyAll = useCallback(() => {
    const files = [...fileDocs.current.entries()]
    const doc = mergeDocs(files.map(([, d]) => d))
    lastDoc.current = doc
    setProblems(doc.problems)
    if (!editor) return
    const each = files.map(([p, d]) => errorsOf(d, fileDiags.current.get(p) ?? []))
    const errors = {
      sentences: Object.assign({}, ...each.map((e) => e.sentences)) as Record<string, string>,
      extra: Object.assign({}, ...each.map((e) => e.extra)) as Record<string, string>,
    }
    setExtraErrors(errors.extra)
    whenNotComposing(editor, () => {
      store.setDerived(derivedOf(doc), refsOf(doc), definitionsOf(doc))
      editor.view.dispatch(
        editor.state.tr
          .setMeta(statusKey, errors.sentences)
          .setMeta(provedKey, { done: provedGroups(doc), established: [...establishedOf(doc)], used: Object.fromEntries(usedOf(doc)) }),
      )
    })
  }, [editor])

  /**
   * 書いたファイルを言語サーバーで確かめ、結果を覚える（版が古くなっていたら覚えない）。
   * reopen なら開き直す（import 先が変わったとき。開き直すと Lake が import 先を作り直す。ADR 0064）
   */
  const check = useCallback(async (p: string, text: string, reopen = false) => {
    const v = ++version.current
    latest.current.set(p, v)
    await lean.current.start(p)
    if (reopen) lean.current.reopen(p, text, v)
    else lean.current.change(p, text, v)
    await lean.current.waitDone(p, v)
    if (latest.current.get(p) !== v) return
    const doc = await lean.current.getDoc(p)
    if (latest.current.get(p) !== v) return
    fileDocs.current.set(p, doc)
  }, [])

  /**
   * 文書を正本（ワークスペースのファイル）に書き、書き換えたファイルを Lean に確かめさせる（ADR 0063）。
   * import はエディタが形式化・証明の参照から決める。書き換えたファイルを import しているファイルは、その後で開き直す（ADR 0064）
   */
  const sync = useCallback(async () => {
    if (!workspaceRef.current) return
    // 新しい文の置き場を決める（取り消しの単位にしない）
    store.settleHomes()
    // ⌘X で外したまま置いていない文は書かない。書くと、閉じて開き直したときに親のない文（根）として出る
    const cut = store.clip?.mode === 'move' ? new Set(store.clip.ids) : null
    const o = cut ? dropUnshown(store.outline, cut, []) : store.outline
    const { files, imports, cycles } = fileOutlines(o, lakeRoot.current, store.derived, mathlibRef.current ?? [])
    setCycles(cycles)
    const changed = new Map<string, string>()
    for (const [p, part] of files) {
      const text = outlineToLean(part)
      const prev = lastTexts.current.get(p)
      if (text === prev) continue
      // まだないファイル（空のワークスペースの最初のファイル）は、文ができてから作る
      if (prev === undefined && !part.sentences.length) continue
      changed.set(p, text)
    }
    // 文書から消えたファイル（循環を直して・分けて作ったファイルを ⌘Z で戻したとき。ADR 0075・0095）は空にする。
    // `import Leanings` がなくなるので、次に開くときは文書として読まない。空にするのはエディタが作ったファイルだけ
    // （書き手のファイルは消さない。文書が読み込み前の空の状態になったときに全部を空にしないためにも）
    if (o.files?.length)
      for (const p of lastTexts.current.keys())
        if (!files.has(p) && isSplitFile(p) && lastTexts.current.get(p) !== '') changed.set(p, '')
    if (!changed.size) return
    // 書き換えたファイルを（間接に）import しているファイル。書き換えたファイルどうしでも、import 先が変われば開き直す
    const reopen = new Set<string>()
    for (const c of changed.keys()) for (const d of dependentsOf(imports, [c])) reopen.add(d)
    const t0 = performance.now()
    setStatus(T.app.checking)
    try {
      for (const [p, text] of changed) {
        lastTexts.current.set(p, text)
        await invoke('write_file', { path: p, content: text, workspace: workspaceRef.current })
      }
      await Promise.all([...changed].filter(([p]) => !reopen.has(p)).map(([p, text]) => check(p, text)))
      // 開き直すと Lake が import 先を作り直すので、import 先から順に1つずつ
      const order = [...reopen].sort((a, b) => dependentsOf(imports, [b]).size - dependentsOf(imports, [a]).size)
      for (const p of order) await check(p, lastTexts.current.get(p) ?? '', true)
    } catch (e) {
      return setStatus(T.common.error(typeof e === 'string' ? e : JSON.stringify(e)))
    }
    applyAll()
    setStatus(`✓ ${Math.round(performance.now() - t0)} ms`)
    // 自動コミットは、書くのが止まって少したってから（ADR 0097）
    if (backupRef.current === 'git-auto') {
      clearTimeout(commitTimer.current)
      const dir = workspaceRef.current
      commitTimer.current = window.setTimeout(
        () => void invoke('git_autocommit', { dir }).catch((e) => setStatus(T.app.autoCommitFailed(String(e)))),
        AUTOCOMMIT_MS,
      )
    }
  }, [applyAll, check])

  // 文書が変わったら、画面を更新し、少し待って Lean に確かめさせる
  useEffect(() => {
    if (!editor) return
    store.renderer = (hint) => render(editor, hint)
    store.locator = () => hintHere(editor)
    return store.subscribe(() => {
      setTick((t) => t + 1)
      refreshStale(store.outline)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => sync(), DEBOUNCE_MS)
    })
  }, [editor, sync, refreshStale])

  useEffect(() => {
    lean.current.onDiagnostics = (p, d) => {
      fileDiags.current.set(p, d)
      setDiags([...fileDiags.current].flatMap(([path, ds]) => ds.map((d) => ({ path, d }))))
      // 診断は確かめ終わりの後に届くこともあるので、届くたびに文への表示を更新する
      if (lastDoc.current) applyAll()
    }
  }, [applyAll])

  // 窓全体のキー：⌘⇧P・F1 でコマンド、⌘P で文書を開く（ADR 0022）、⌘F・⌘G で検索、⌘, で設定、⌘O・⌘⇧N でワークスペース、Esc で欄を閉じる。
  // エディタより先に受ける
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      const take = (f: () => void) => {
        e.preventDefault()
        e.stopPropagation()
        f()
      }
      if ((mod && e.shiftKey && key === 'p') || e.key === 'F1') take(() => openPalette('commands'))
      else if (mod && !e.shiftKey && !e.altKey && key === 'p') take(() => openPalette('docs'))
      else if (mod && !e.altKey && key === 'f') take(() => searchRef.current.open())
      else if (mod && !e.altKey && key === 'g' && searchRef.current.isOpen) take(() => searchRef.current.step(e.shiftKey ? -1 : 1))
      else if (mod && !e.shiftKey && !e.altKey && e.key === ',') take(() => openSettingsRef.current())
      // ⌘O でワークスペースを開き、⌘⇧N で新しく作る（ADR 0072）
      else if (mod && !e.shiftKey && !e.altKey && key === 'o') take(() => void workspaceKeysRef.current.open())
      else if (mod && e.shiftKey && !e.altKey && key === 'n') take(() => void workspaceKeysRef.current.create())
      // ⌥⌘B で右の欄を出し入れする（VS Code の副サイドバーと同じ。ADR 0074）。⌥ で文字が変わるので物理キーで見る
      else if (mod && e.altKey && !e.shiftKey && e.code === 'KeyB') take(() => setPanelOpen((o) => !o))
      // ⌘⇧M で移す先を選んで移し、⌘⇧R で参照を置く先を選ぶ（ADR 0078）
      else if (mod && e.shiftKey && !e.altKey && (e.code === 'KeyM' || e.code === 'KeyR')) take(() => pickPlaceRef.current(e.code === 'KeyM' ? 'move' : 'ref'))
      // VS Code と同じく ⌃- で移動の履歴を戻り、⌃⇧- で進む（ADR 0039）。JIS 配列では ⇧- の文字が = になり、
      // キーの名前では拾えないので、物理キー（code）で見る
      else if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Minus')
        take(() => {
          if (editor) pullTexts(editor)
          store.travel(e.shiftKey ? 1 : -1)
        })
      else if (e.key === 'Escape') {
        if (reportRef.current) editor?.commands.focus()
        closeJobRef.current(openJobRef.current)
        // 設定の欄はここで閉じると中のキーの処理まで届かないので、ここでエディタに戻す
        if (settingsRef.current) editor?.commands.focus()
        setSettings(null)
      }
    }
    const openPalette = (m: 'commands' | 'docs') => {
      if (editor) pullTexts(editor)
      setPalette(m)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [editor, setPanelOpen])

  // Esc を画面の中で使い切る。止めないと、macOS の全画面表示で Esc がウィンドウに届き、全画面が解除される
  // （欄を閉じた Esc でも）。ほかの処理が済んだ後（泡立ちの最後）に止める。変換中の Esc は IME に任せる
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) e.preventDefault()
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [])

  // ---- ワークスペース（ADR 0063） ----

  /** ワークスペース（フォルダ）。中の文書（import Leanings を含む .lean）をすべて1つの文書として見せる */
  const [workspace, setWorkspace] = useState('')
  // 探して選んだ文の記録はワークスペースごと（ADR 0079）
  useEffect(() => setPickWorkspace(workspace), [workspace])

  // ---- 行の付けもの（ADR 0092・0098・0109）。`html/<文の ID>.html`・`images/<文の ID>-<時刻>.<拡張子>` ----
  // store が持ち、取り消しの単位に入る。変わったら（付けた・外した・⌘Z）ファイルに書く
  const [views, setViews] = useState<Record<string, string>>({})
  const [images, setImages] = useState<Record<string, AttachedImage[]>>({})
  store.onAttach = (prev, next) => {
    setViews(next.views)
    setImages(next.images)
    const ws = workspaceRef.current
    if (!ws || prev === next) return
    const fail = (e: unknown) => setStatus(T.common.error(String(e)))
    for (const id of new Set([...Object.keys(prev.views), ...Object.keys(next.views)]))
      if (prev.views[id] !== next.views[id]) invoke('write_view', { dir: ws, id, html: next.views[id] ?? '' }).catch(fail)
    const names = (a: Attach) => new Map(Object.values(a.images).flat().map((im) => [im.name, im.url]))
    const [was, now] = [names(prev), names(next)]
    for (const [name, url] of now)
      if (!was.has(name)) invoke('write_image', { dir: ws, name, data: url.slice(url.indexOf(',') + 1) }).catch(fail)
    for (const name of was.keys()) if (!now.has(name)) invoke('remove_image', { dir: ws, name }).catch(fail)
  }
  useEffect(() => {
    store.loadAttach({ views: {}, images: {} })
    if (!workspace) return
    void Promise.all([
      invoke<[string, string][]>('list_views', { dir: workspace }),
      invoke<[string, string, string][]>('list_images', { dir: workspace }),
    ])
      .then(([vs, xs]) => {
        if (workspaceRef.current !== workspace) return
        const imgs: Record<string, AttachedImage[]> = {}
        for (const [id, name, url] of xs) (imgs[id] ??= []).push({ name, url })
        store.loadAttach({ views: Object.fromEntries(vs), images: imgs })
      })
      .catch((e) => setStatus(T.common.error(String(e))))
  }, [workspace])
  /** 行に HTML を付ける（html が空なら外す） */
  const writeView = (id: string, html: string) => {
    const views = { ...store.attach.views }
    if (html) views[id] = html
    else delete views[id]
    store.commitAttach({ ...store.attach, views })
  }
  viewActions.remove = (id) => writeView(id, '')
  /** 貼り付けた画像を行に付ける（何枚でも1回の取り消し） */
  viewActions.addImages = async (id, files) => {
    const ws = workspace
    if (!ws) return
    const added: AttachedImage[] = []
    try {
      for (const f of files) {
        const ext = imageExt(f)
        if (!ext) continue
        const url = await new Promise<string>((ok, ng) => {
          const r = new FileReader()
          r.onload = () => ok(String(r.result))
          r.onerror = () => ng(r.error)
          r.readAsDataURL(f)
        })
        added.push({ name: imageName(id, ext, store.attach, added), url })
      }
    } catch (e) {
      setStatus(T.common.error(String(e)))
    }
    if (!added.length || workspaceRef.current !== ws) return
    const a = store.attach
    store.commitAttach({ ...a, images: { ...a.images, [id]: [...(a.images[id] ?? []), ...added] } })
  }
  viewActions.removeImage = (name) => {
    const a = store.attach
    const images = Object.fromEntries(
      Object.entries(a.images)
        .map(([id, xs]) => [id, xs.filter((x) => x.name !== name)] as const)
        .filter(([, xs]) => xs.length),
    )
    store.commitAttach({ ...a, images })
  }
  useEffect(() => {
    if (!editor) return
    whenNotComposing(editor, () => {
      const st = viewsKey.getState(editor.state)
      editor.view.dispatch(editor.state.tr.setMeta(viewsKey, { folded: st?.folded ?? [], views, images }))
    })
  }, [editor, views, images])
  /** Lean（elan）が入っていない（ADR 0066）。入れるボタンを出す */
  const [needLean, setNeedLean] = useState(false)
  /** 読み込み中（Lean の用意・ファイルを確かめる・Mathlib を取ってくる）。エディタの代わりにその旨を出す */
  const [loading, setLoading] = useState(false)

  /** ワークスペースを開く（開き直す）。書きかけは先に保存する */
  const openWorkspace = useCallback(
    async (dir: string) => {
      clearTimeout(timer.current)
      if (workspaceRef.current) await sync()
      clearTimeout(commitTimer.current)
      // 前のワークスペースが自動コミットなら、Rust の側がコミットしてから替える
      const mode = await invoke<BackupMode>('backup_open', { dir }).catch(() => null)
      backupRef.current = mode
      setBackup(mode)
      workspaceRef.current = dir
      setWorkspace(dir)
      remember('workspace', dir)
      lean.current.closeAll()
      lastTexts.current.clear()
      latest.current.clear()
      fileDocs.current.clear()
      fileDiags.current.clear()
      lastDoc.current = null
      setDiags([])
      setProblems([])
      setExtraErrors({})
      setCycles([])
      baselinesRef.current = {}
      pushStale({})
      setNeedLean(false)
      setLoading(true)
      setStatus(T.app.loadingWorkspace)
      const t0 = performance.now()
      try {
        // ワークスペースを今の Leanings のライブラリに向け、Lean を用意する（初回は取ってくるので数分。ADR 0066）
        await invoke('fix_workspace', { dir })
        mathlibRef.current = await invoke<string[] | null>('workspace_mathlib', { dir })
        setMathlib(mathlibRef.current)
        setStatus(T.app.preparingLean)
        try {
          await invoke('prepare_lean', { dir })
        } catch (e) {
          if (e !== 'NO_ELAN') throw e
          setNeedLean(true)
          return setStatus(T.app.noLean)
        }
        setStatus(T.app.checking)
        const list: string[] = await invoke('list_docs', { dir })
        lakeRoot.current = (await invoke<string | null>('doc_root', { path: list[0] ?? `${dir}/Main.lean` })) ?? dir
        if (!list.length) {
          const first: string = await invoke('new_doc_path', { dir })
          store.load({ header: '', sentences: [], rawAfter: {}, files: [{ path: first, header: 'import Leanings' }], home: {} })
          baselinesRef.current = parseBaselines(recall(`staleFormal:${dir}`))
          refreshStale(store.outline, dir)
          return setStatus(T.app.emptyWorkspace)
        }
        await lean.current.start(list[0])
        let done = 0
        setStatus(T.app.loadingFiles(0, list.length))
        const loaded = await Promise.all(
          list.map(async (p) => {
            const source: string = await invoke('read_file', { path: p })
            const v = ++version.current
            latest.current.set(p, v)
            lastTexts.current.set(p, source)
            lean.current.open(p, source, v)
            await lean.current.waitDone(p, v)
            const doc = await lean.current.getDoc(p)
            fileDocs.current.set(p, doc)
            if (workspaceRef.current === dir) setStatus(T.app.loadingFiles(++done, list.length))
            return { path: p, source, doc }
          }),
        )
        if (workspaceRef.current !== dir) return
        const merged = mergeDocs(loaded.map((l) => l.doc))
        store.load(outlineFromFiles(loaded), derivedOf(merged), refsOf(merged), definitionsOf(merged))
        baselinesRef.current = parseBaselines(recall(`staleFormal:${dir}`))
        refreshStale(store.outline, dir)
        applyAll()
        setStatus(`✓ ${Math.round(performance.now() - t0)} ms`)
      } catch (e) {
        setStatus(T.common.error(typeof e === 'string' ? e : JSON.stringify(e)))
      } finally {
        if (workspaceRef.current === dir) setLoading(false)
      }
    },
    [applyAll, sync],
  )

  // アプリのメニューの「設定…」（ADR 0025）
  useEffect(() => {
    let off: (() => void) | undefined
    let gone = false
    listen('open-settings', () => openSettingsRef.current()).then(
      (f) => (gone ? f() : (off = f)),
      () => {}, // Tauri の外（ブラウザ）では何もしない
    )
    return () => {
      gone = true
      off?.()
    }
  }, [])

  // 起動時に使える AI を探しておく（ADR 0023）
  useEffect(() => {
    void invoke<FoundAi[]>('ai_detect').then(setAiFound, () => {})
  }, [])

  // 起動：前に開いていたワークスペースと文書（なければ既定の文書のフォルダ）を開く（1回だけ）
  const started = useRef(false)
  useEffect(() => {
    if (!editor || started.current) return
    started.current = true
    ;(async () => {
      // 前に開いていたワークスペース。なければ、開発中はリポジトリの文書のフォルダ（.app では選んでもらう。ADR 0066）
      const def: string | null = await invoke('default_doc_path')
      const ws = recall('workspace') ?? (def ? def.slice(0, def.lastIndexOf('/')) : null)
      if (ws) await openWorkspace(ws)
      else setStatus(T.app.chooseOrCreate)
    })()
  }, [editor, openWorkspace])

  const chooseWorkspace = async () => {
    const dir = await openDialog({ directory: true, defaultPath: workspace || undefined, title: T.app.chooseWorkspace })
    if (typeof dir === 'string') await openWorkspace(dir)
  }

  /** 新しいワークスペース（ADR 0065）：Leanings を使う Lake プロジェクトを作り、説明の文書を入れて開く */
  const newWorkspace = async () => {
    const parent = workspace ? workspace.slice(0, workspace.lastIndexOf('/')) : undefined
    const dir = await saveDialog({ title: T.app.newWorkspace, defaultPath: parent ? `${parent}/${T.app.newWorkspaceName}` : T.app.newWorkspaceName })
    if (!dir) return
    try {
      await invoke('create_workspace', { dir })
    } catch (e) {
      return setStatus(T.common.error(String(e)))
    }
    await openWorkspace(dir)
    chooseBackup()
  }
  /** バックアップの方式を選ぶ（ADR 0097） */
  const chooseBackup = () =>
    showPick(
      T.app.pickBackup,
      BACKUP_MODES.map((m) => ({
        key: m,
        title: T.settings.backupModes[m],
        detail: T.settings.backupNotes[m],
        disabled: m !== 'files' && !gitReady ? T.settings.noGit : undefined,
        run: () => void changeBackup(m),
      })),
    )
  const changeBackup = async (m: BackupMode) => {
    const dir = workspaceRef.current
    if (!dir) return
    try {
      await invoke('set_backup_mode', { dir, mode: m })
    } catch (e) {
      return setStatus(T.common.error(String(e)))
    }
    backupRef.current = m
    setBackup(m)
    setStatus(T.app.backupSet(T.settings.backupModes[m]))
  }
  /** ファイルに残した版に戻す（ADR 0097）。今の中身も版に残るので、戻したことも同じ操作で取り消せる */
  const restoreBackup = async () => {
    const dir = workspaceRef.current
    if (!dir) return
    const list = await invoke<[number, number][]>('list_backups', { dir }).catch(() => [])
    if (!list.length) return setStatus(T.app.noBackups)
    showPick(
      T.app.pickRestore,
      list.map(([t, n]) => ({
        key: String(t),
        title: T.app.backupAt(t),
        detail: T.app.backupFiles(n),
        run: async () => {
          await sync()
          try {
            const k = await invoke<number>('restore_backup', { dir, stamp: t })
            await openWorkspace(dir)
            setStatus(T.app.restored(k))
          } catch (e) {
            setStatus(T.common.error(String(e)))
          }
        },
      })),
    )
  }
  /** 説明の文書を今のワークスペースに入れて読み直す（既存のワークスペースでも。ADR 0089） */
  const restoreWelcome = async () => {
    if (!workspace) return
    await sync()
    try {
      await invoke('restore_welcome', { dir: workspace })
    } catch (e) {
      return setStatus(T.common.error(String(e)))
    }
    await openWorkspace(workspace)
  }
  const workspaceKeysRef = useRef({ open: chooseWorkspace, create: newWorkspace })
  workspaceKeysRef.current = { open: chooseWorkspace, create: newWorkspace }

  /** Lean（elan）を入れて、ワークスペースを開き直す（ADR 0066）。ネットから取ってくるので先に確かめる */
  const installLean = async () => {
    if (!(await ask(T.app.installLeanAsk, { title: T.app.installLean }))) return
    setStatus(T.app.installingLean)
    setLoading(true)
    try {
      await invoke('install_elan')
    } catch (e) {
      return setStatus(T.common.error(String(e)))
    } finally {
      setLoading(false)
    }
    if (workspace) await openWorkspace(workspace)
  }

  /**
   * このワークスペースで Mathlib を使う・使わない（ADR 0069）。使うときは取ってくる（数 GB）ので先に確かめ、
   * 取ってきたら import するモジュールを選んでもらう（ADR 0070）。lakefile が変わるので言語サーバーを起動し直す
   */
  const toggleMathlib = async () => {
    if (!workspace) return
    const on = !mathlibRef.current
    if (on && !(await ask(T.app.mathlibAsk, { title: T.cmd.useMathlib }))) return
    clearTimeout(timer.current)
    await sync()
    setStatus(on ? T.app.fetchingMathlib : T.app.checking)
    setLoading(true)
    // 取ってくる進み具合を、設定の Mathlib の節と状態の欄に出す（ADR 0071）
    const start: MathlibProgress = { phase: 'start', done: 0, total: 0, detail: '' }
    if (on) setMathlibProgress(start)
    const off = on
      ? await listen<MathlibProgress>('mathlib-progress', (e) => {
          setMathlibProgress(e.payload)
          setStatus(mathlibProgressText(e.payload))
        }).catch(() => undefined)
      : undefined
    try {
      await invoke('set_mathlib', { dir: workspace, on })
    } catch (e) {
      setLoading(false)
      return setStatus(T.common.error(String(e)))
    } finally {
      off?.()
      setMathlibProgress(null)
    }
    lean.current.restart()
    await openWorkspace(workspace)
    if (on) await addMathlibModule()
  }

  /** import する Mathlib のモジュールを変える（ADR 0070）。文書のファイルすべての先頭を書き換え、ワークスペースを読み直す */
  const setMathlibModules = async (mods: string[]) => {
    if (!workspace) return
    clearTimeout(timer.current)
    await sync()
    try {
      await invoke('set_mathlib_modules', { dir: workspace, modules: [...new Set(mods)].sort() })
    } catch (e) {
      return setStatus(T.common.error(String(e)))
    }
    await openWorkspace(workspace)
  }

  /** 取ってきた Mathlib のモジュールから選んで足す */
  const addMathlibModule = async () => {
    if (!workspace || !mathlibRef.current) return
    const now = mathlibRef.current
    const all = await invoke<string[]>('mathlib_modules', { dir: workspace })
    showPick(
      T.app.pickMathlibModule,
      all
        .filter((m) => !now.includes(m))
        .map((m) => ({ key: m, title: m, detail: m === 'Mathlib' ? T.app.mathlibWhole : undefined, run: () => void setMathlibModules([...now, m]) })),
    )
  }

  const removeMathlibModule = () => {
    const now = mathlibRef.current ?? []
    showPick(
      T.app.pickMathlibRemove,
      now.map((m) => ({ key: m, title: m, run: () => void setMathlibModules(now.filter((x) => x !== m)) })),
    )
  }

  const cur = editor ? currentOcc(editor) : null
  const o = store.outline
  const sel = cur ? get(o, cur.id) : undefined
  const label = (id: string) => labelOf(o, id) || id

  /** ズームする文を変える（null で全体。ADR 0038）。今の文（なければズームしていた文）にカーソルを置く */
  const zoomTo = (id: string | null) => {
    if (editor) pullTexts(editor)
    const at = cur?.id ?? store.focus
    const i = id ? store.trail.indexOf(id) : -1
    // パンくずの祖先へ戻るなら、道をそこまでにする
    store.setFocus(id, at ? { id: at, end: true } : undefined, i >= 0 ? store.trail.slice(0, i) : undefined)
  }

  /**
   * パンくずのボタン：押した瞬間に動かし、エディタのフォーカスを外さない。WKWebView では、エディタから
   * フォーカスが移る1回目の押しが click にならないことがある。キーボード（detail が 0 の click）でも押せる
   */
  const pressNow = (f: () => void) => ({
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      f()
    },
    onClick: (e: React.MouseEvent) => {
      if (e.detail === 0) f()
    },
  })

  /** ⌘P で探す文（本文のある文。説明は祖先） */
  const sentenceItems = (): PaletteItem[] => {
    const rank = ranker(o, label)
    // 論証の途中の文は同じ段の中で下げる（外すとカーソルを移すのに使えない。ADR 0080・0109）
    const steps = argumentSteps(o)
    return o.sentences
      .filter((s) => s.text.trim())
      .map((s) => {
        const up = store.ancestry(s.id) ?? []
        const t = label(s.id)
        return {
          key: `sentence:${s.id}`,
          title: t,
          match: t,
          detail: up.length ? up.map((a) => short(label(a), 12)).join(' › ') : T.app.sentenceDetail,
          rank: rank(s.id) - (steps.has(s.id) ? STEP_PENALTY : 0),
          run: () => {
            recordPick(s.id)
            store.jump({ id: s.id, end: true })
          },
        }
      })
  }

  /**
   * カーソルの文（選んだ行）を、選んだ文の子に移す（move）か、その子に参照を置く（ref。ADR 0078）。
   * 移す先は ⌘P と同じ候補から、対象とその子孫（置くと循環する）を除いたもの
   */
  const pickPlace = (mode: 'move' | 'ref', at?: Placement[]) => {
    if (!editor) return
    pullTexts(editor)
    const from = at ?? placements(editor)
    if (!from.length) return setStatus(T.common.noCursor)
    const no = unplaceable(from)
    showPick(
      mode === 'move' ? T.app.pickMoveTo : T.app.pickRefTo,
      sentenceItems()
        .filter((it) => !no.has(it.key.slice('sentence:'.length)))
        .map((it) => {
          const id = it.key.slice('sentence:'.length)
          return {
            ...it,
            run: () => {
              recordPick(id)
              placeTo(from, id, mode)
            },
          }
        }),
    )
  }
  const placeTo = (at: Placement[], dest: string, mode: 'move' | 'ref') => {
    if (!editor) return
    const ok = placeAt(editor, at, dest, mode)
    setStatus(ok ? (mode === 'move' ? T.app.movedTo : T.app.refPlaced)(short(label(dest), 20)) : T.app.cannotPlace)
    backToEditor()
  }
  const pickPlaceRef = useRef(pickPlace)
  pickPlaceRef.current = pickPlace

  /** カーソルのある文の「主張」を切り替える */
  const toggleClaim = () => {
    if (!editor || !cur) return
    pullTexts(editor)
    store.commit(update(store.outline, cur.id, (s) => void (s.claimed = !s.claimed)), { hint: hintHere(editor) })
  }

  // ---- AI（ADR 0023・0025〜0028） ----

  const setAiSettings = (s: AiSettings) => {
    setAiSettingsState(s)
    remember('ai', JSON.stringify(s))
  }
  const detectAi = async () => {
    setAiDetecting(true)
    try {
      setAiFound(await invoke('ai_detect'))
    } catch (e) {
      setStatus(T.common.error(String(e)))
    } finally {
      setAiDetecting(false)
    }
  }
  /** 設定を開く（⌘,・メニュー・上のボタン・パレット） */
  const openSettings = (section: SettingsSection = 'ai') => {
    if (editor) pullTexts(editor)
    setSettings((x) => x ?? section)
    void detectAi()
    void loadCommands(workspace)
  }
  const openSettingsRef = useRef(openSettings)
  openSettingsRef.current = openSettings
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

  /** 循環になる参照を、文の置き場を移して直す（ADR 0075）。押すことが書き手の確認。⌘Z で戻せる */
  const fixCycle = (c: ScopeNeed) => {
    const o = store.outline
    const dir = c.to.slice(0, c.to.lastIndexOf('/'))
    const taken = new Set((o.files ?? []).map((f) => f.path))
    let path = ''
    do path = `${dir}/f_${Math.random().toString(16).slice(2, 8)}.lean`
    while (taken.has(path) || lastTexts.current.has(path))
    const fix = cycleFix(o, c, path, store.derived)
    if (!fix) return setStatus(T.app.noCycleFix)
    if (store.commit(fix.outline, { render: false })) setStatus(T.app.cycleFixed(fix.moved.length))
  }

  /** AI のコマンドを動かす。書きかけを正本に書いてから、文書と今の Lean のエラーを渡す。ai を省くと優先順位の最初 */
  const runCommand = (cmd: AiCommand, target: CommandTarget, ai?: AiEntry) => {
    if (!workspace || !editor) return
    const use = ai ?? firstAi(ais)
    if (!use) {
      setSettings('ai')
      return setStatus(T.app.noAi)
    }
    const cursor = targetSentenceIds(editor)
    const ids = targetIds(target, cursor, store.outline, store.derived)
    if (!ids.length) return setStatus(T.common.noCursor)
    const p = homeOf(store.outline, ids[0]) ?? ''
    const range = ids
    const id = ++jobSeq.current
    // 上の印に、対象の最初の文を添える（同じコマンドを並べて動かしても見分けられるように）
    const head = (labelOf(store.outline, ids[0]) ?? '').slice(0, 12) || T.app.emptySentence
    const title = T.app.jobTitle(cmd.title, targetLabels[target], ids.length, aiLabel(use))
    // 範囲の重なるコマンドが実行中・待機中・未適用の結果待ちなら、待ち行列に入れる（ADR 0043）。適用・破棄後に順に動き出す
    const clash = jobsRef.current.find((j) => jobHoldsRange(j) && rangesOverlap(j.range, range))
    const job: Job = { id, name: cmd.title, cmdId: cmd.id, output: cmd.output, where: head, path: p, range, snapshot: store.outline, result: { title, text: '', busy: false }, waiting: { cmd, target, use, cursor }, at: placements(editor) }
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
    const ids = targetIds(target, cursor.filter((id) => o.sentences.some((s) => s.id === id)), o, store.derived)
    if (!ids.length) {
      setJobs((js) => js.filter((j) => j.id !== job.id))
      return setStatus(T.app.targetGone(cmd.title))
    }
    const range = ids
    // 対象や書き換え案が複数ファイルにまたがるときも、依存を中継するファイルごと結合して AI と lean_check に渡す（ADR 0063・0110）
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
      return combinedSource(x, lakeRoot.current, [...paths], store.derived, mods).source
    }
    const initial = combinedSource(o, lakeRoot.current, basePaths, store.derived, mathlibRef.current ?? [])
    const source = initial.source
    // 今の Lean のエラー（対象がまたがる全ファイルの診断）
    const nowErrors = initial.paths.flatMap((fp) => {
      const last = lastTexts.current.get(fp)
      if (!last) return []
      const keys = commandKeys(last)
      return (fileDiags.current.get(fp) ?? [])
        .filter((d) => d.severity === 1)
        .map((d) => describeError(keys, { line: d.range.start.line, message: d.message }))
    })
    const title = job.result.title
    const id = job.id
    const ws = workspaceRef.current
    const curMathlib = mathlibRef.current
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, waiting: undefined, range, snapshot: o, result: { title, text: '', busy: true } } : j)))
    const view = cmd.output === 'html' ? store.attach.views[ids[0]] : undefined
    await runAiCommand(cmd, o, source, buildPrompt(cmd, o, p, source, ids, nowErrors, view, curMathlib), title, aiLabel(use), {
      ask: (prompt) => invoke('ai_run', { provider: providerOf(use), prompt, path: p }),
      leanCheck: (text) => invoke<LeanMsg[]>('lean_check', { path: p, text }),
      show: (r) => updateJob(id, () => r),
      patch: (f) => updateJob(id, f),
      label: (id) => labelOf(o, id) || id,
      toSource,
      currentModules: curMathlib,
      getAvailableModules: curMathlib !== null ? () => invoke<string[]>('mathlib_modules', { dir: ws }) : undefined,
    }, ids)
    // 最後の結果が描かれてから読む
    await new Promise((r) => setTimeout(r, 0))
    const done = jobsRef.current.find((j) => j.id === id)
    if (!done) return
    if (openJobRef.current !== id) setStatus(T.app.jobDone(cmd.title))
    // アプリを見ていなければ OS の通知で知らせる（ADR 0044）
    const n = (done.result.edits?.length ?? 0) + (done.result.modules?.length ?? 0)
    const isErr = done.result.text.startsWith(T.common.errorPrefix)
    // 「誤訳を直す」で問題なし（案 0 件・エラーなし）なら確認済みにする（ADR 0111）
    if (cmd.id === 'builtin:fix-formal' && !isErr && !n) confirmFormal(ids)
    void notifyAway(T.app.notifyTitle(cmd.title), T.app.notifyBody(job.where, n || undefined, isErr))
  }
  const startJobRef = useRef(startJob)
  startJobRef.current = startJob
  /** 動き出したコマンド（同じものを二度動かさない） */
  const startedJobs = useRef(new Set<number>())
  // 待っているコマンドのうち、前に頼んだ実行中・待機中・未適用結果のものと範囲が重ならないものを、頼んだ順に動かす（ADR 0043）
  useEffect(() => {
    for (const id of startableJobs(jobs, startedJobs.current)) {
      const j = jobs.find((x) => x.id === id)
      if (!j) continue
      startedJobs.current.add(id)
      void startJobRef.current(j)
    }
  }, [jobs])


  /** 選んだ書き換え案と Mathlib モジュール追加案を入れる（モジュール追加がなければ1回の取り消しで戻る） */
  const applyChosen = async () => {
    const job = jobs.find((j) => j.id === openJob)
    if (!job || !editor || (!job.result.edits && !job.result.modules)) return
    const o = store.outline
    const editRows = job.result.edits ?? []
    const modRows = job.result.modules ?? []
    // 頼んだ後に変わった文への案は入れない（ADR 0041）。ほかのコマンドの実行中の範囲の文への案も入れない（ADR 0042）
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

    // 選ばなかった新しい文を指す関係を外し（ADR 0040）、新しい文の仮の ID（new_1 など）を本当の ID に替えて入れる（ADR 0031）
    let done = chosen.length > 0 && store.commit(applyEdits(o, realizeIds(o, pruneEdits(o, chosen))), { hint: hintHere(editor) })
    if (done && job.cmdId === 'builtin:fix-formal') confirmFormal(job.range ?? [])

    if (addMods.length > 0 && workspace && mathlibRef.current) {
      // 追加する Mathlib モジュールがあるときは、新しい import 付きで書き出してからワークスペースを読み直す（ADR 0070・0113）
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
        const { files } = fileOutlines(curOutline, lakeRoot.current, store.derived, nextMods)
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

  // ---- コマンドパレット（ADR 0022） ----

  /** コマンドの題（対象が複数ならパレットに対象ごとに出す） */
  const commandTitle = (c: AiCommand, t: CommandTarget) => (c.targets.length > 1 ? T.app.commandWithTarget(c.title, targetLabels[t]) : c.title)
  const commandEntries = aiCommands.flatMap((c) => c.targets.map((t) => ({ c, t })))
  const showPick = (placeholder: string, items: PaletteItem[]) => {
    setPick({ placeholder, items })
    setPalette('pick')
  }
  const pickAi = (c: AiCommand, t: CommandTarget) =>
    showPick(
      T.app.pickAi(commandTitle(c, t)),
      ais.map((a) => ({
        key: a.id,
        title: aiLabel(a),
        detail: a.detail,
        disabled: a.available ? undefined : T.app.notFound,
        run: () => void runCommand(c, t, a),
      })),
    )
  const noDoc = workspace ? undefined : T.common.notOpen

  const commands: Command[] = [
    { id: 'docs.open', title: T.cmd.openDoc, keys: '⌘P', run: () => setPalette('docs') },
    { id: 'workspace.open', title: T.cmd.openWorkspace, keys: '⌘O', run: () => void chooseWorkspace() },
    { id: 'workspace.new', title: T.cmd.newWorkspace, keys: '⌘⇧N', run: () => void newWorkspace() },
    { id: 'workspace.welcome', title: T.cmd.restoreWelcome, disabled: noDoc, run: () => void restoreWelcome() },
    { id: 'workspace.backup', title: T.cmd.backupMode, disabled: noDoc, run: chooseBackup },
    ...(backup === 'files' ? [{ id: 'workspace.restore', title: T.cmd.restoreBackup, run: () => void restoreBackup() }] : []),
    { id: 'lean.reload', title: T.cmd.reloadLean, disabled: noDoc, run: () => void openWorkspace(workspace) },
    { id: 'workspace.mathlib', title: mathlib ? T.cmd.stopMathlib : T.cmd.useMathlib, disabled: noDoc, run: () => void toggleMathlib() },
    ...(mathlib
      ? [
          { id: 'workspace.mathlib.add', title: T.cmd.addMathlibModule, run: () => void addMathlibModule() },
          { id: 'workspace.mathlib.remove', title: T.cmd.removeMathlibModule, disabled: mathlib.length ? undefined : T.app.noMathlibModules, run: removeMathlibModule },
        ]
      : []),
    ...commandEntries.map(({ c, t }) => ({
      id: `ai:${c.id}:${t}`,
      title: T.cmd.aiSuffix(commandTitle(c, t)),
      detail: [firstUse && aiLabel(firstUse), c.builtin ? undefined : baseName(c.id)].filter(Boolean).join('　'),
      disabled: c.error ?? noDoc,
      run: () => void runCommand(c, t),
    })),
    {
      id: 'ai.runWith',
      title: T.cmd.runWith,
      disabled: noDoc,
      run: () =>
        showPick(
          T.cmd.pickCommand,
          commandEntries.map(({ c, t }) => ({
            key: `${c.id}:${t}`,
            title: commandTitle(c, t),
            disabled: c.error,
            run: () => setTimeout(() => pickAi(c, t)),
          })),
        ),
    },
    {
      id: 'ai.cancel',
      title: T.cmd.cancel,
      disabled: jobs.some(active) ? undefined : T.cmd.nothingRunning,
      run: () =>
        showPick(
          T.cmd.pickCancel,
          jobs
            .filter(active)
            .map((j) => ({ key: `${j.id}`, title: `${j.waiting ? '⏳' : '⟳'} ${j.name}${T.common.dot}${j.where}`, detail: baseName(j.path), run: () => cancelJob(j.id) })),
        ),
    },
    { id: 'ai.commands', title: T.cmd.aiCommands, run: () => openSettings('commands') },
    {
      id: 'ai.settings',
      title: T.cmd.aiSettings,
      run: () => {
        setSettings('ai')
        void detectAi()
      },
    },
    { id: 'panel.toggle', title: panelOpen ? T.cmd.hidePanel : T.cmd.showPanel, keys: '⌥⌘B', run: () => setPanelOpen((o) => !o) },
    { id: 'settings.open', title: T.cmd.settings, keys: '⌘,', run: () => openSettings() },
    {
      id: 'settings.language',
      title: T.cmd.language,
      run: () =>
        showPick(
          T.cmd.pickLanguage,
          (['auto', ...Object.keys(langNames)] as LangSetting[]).map((v) => ({
            key: v,
            title: v === 'auto' ? T.cmd.langAuto : langNames[v],
            detail: v === langSetting() ? '✓' : undefined,
            run: () => setLangSetting(v),
          })),
        ),
    },
    ...(['move', 'ref'] as const).map((mode) => ({
      id: `sentence.${mode}To`,
      title: mode === 'move' ? T.cmd.moveTo : T.cmd.refTo,
      keys: mode === 'move' ? '⌘⇧M' : '⌘⇧R',
      disabled: sel ? undefined : T.common.noCursor,
      run: () => setTimeout(() => pickPlace(mode)),
    })),
    {
      id: 'sentence.claim',
      title: sel?.claimed ? T.cmd.unclaim : T.cmd.claim,
      keys: '⌘Enter',
      disabled: sel ? undefined : T.common.noCursor,
      run: () => {
        toggleClaim()
        backToEditor()
      },
    },
    (() => {
      // カーソルの文の組、またはカーソルの行が証明に不要な前提ならその親の組から外す（ADR 0059）
      const used = usedOf(lastDoc.current)
      const target = [cur?.id, cur?.parent].find((x) => {
        const s = x ? get(o, x) : undefined
        const u = s ? unusedPremises(s, used.get(s.id)) : []
        return x === cur?.id ? u.length > 0 : u.includes(cur?.id ?? '')
      })
      return {
        id: 'sentence.dropUnused',
        title: T.cmd.dropUnused,
        disabled: target ? undefined : T.cmd.noUnused,
        run: () => {
          if (!editor || !target) return
          pullTexts(editor)
          store.commit(dropUnusedPremises(store.outline, target, used.get(target)!), { hint: hintHere(editor) })
          backToEditor()
        },
      }
    })(),
    ...(
      [
        ['•', T.relSet['•'], '⌥1'],
        ['premise', T.relSet.premise, '⌥2'],
        ['+', T.relSet['+'], '⌥3'],
        ['∋', T.relSet['∋'], '⌥4'],
        ['-', T.relSet['-'], '⌥5'],
        ['∖', T.relSet['∖'], '⌥6'],
        ['⟨order⟩', T.presetRel.order, '⌥7'],
      ] as const
    ).map(([kind, name, keys]) => ({
      id: `sentence.rel.${kind === '⟨order⟩' ? 'order' : kind}`,
      title: T.cmd.setRel(name),
      keys,
      disabled: editor ? undefined : T.common.noDoc,
      run: () => {
        if (editor) setRelation(editor, kind)
        backToEditor()
      },
    })),
    ...([true, false] as const).map((show) => ({
      id: `view.supports.${show ? 'show' : 'fold'}`,
      title: show ? T.cmd.showSupports : T.cmd.foldSupports,
      disabled: editor ? undefined : T.common.noDoc,
      run: () => {
        if (editor) {
          pullTexts(editor)
          store.setAllSupports(show, hintHere(editor))
        }
        backToEditor()
      },
    })),
    {
      id: 'view.zoomIn',
      title: T.cmd.zoomIn,
      keys: '⌘.',
      disabled: cur ? undefined : T.common.noCursor,
      run: () => {
        if (editor) zoomIn(editor)
        backToEditor()
      },
    },
    {
      id: 'view.zoomOut',
      title: T.cmd.zoomOut,
      keys: '⌘⇧.',
      disabled: store.focus ? undefined : T.cmd.notZoomed,
      run: () => {
        zoomOut(editor ?? undefined)
        backToEditor()
      },
    },
    ...([-1, 1] as const).map((dir) => ({
      id: dir < 0 ? 'nav.back' : 'nav.forward',
      title: dir < 0 ? T.cmd.historyBack : T.cmd.historyForward,
      keys: dir < 0 ? '⌃-' : '⌃⇧-',
      disabled: (dir < 0 ? store.canGoBack() : store.canGoForward()) ? undefined : T.cmd.noHistory,
      run: () => {
        if (editor) pullTexts(editor)
        store.travel(dir)
        backToEditor()
      },
    })),
    {
      id: 'view.zoomTop',
      title: T.cmd.zoomReset,
      disabled: store.focus ? undefined : T.cmd.notZoomed,
      run: () => {
        zoomTo(null)
        backToEditor()
      },
    },
    { id: 'view.lean', title: showLean ? T.cmd.hideLean : T.cmd.showLean, run: () => setShowLean((s) => !s) },
  ]
  // ⌘P でワークスペースの文を探す（ADR 0038・0063）。説明に祖先を出すが、探すのは本文だけ
  const docItems: PaletteItem[] = palette === 'docs' ? sentenceItems() : []

  const otherDiags = diags.filter((x) => x.d.severity === 1)
  /** Lean のソースの欄に出すファイル：カーソルの文の置き場 */
  const sourceFile = (cur && homeOf(o, cur.id)) || o.files?.[0]?.path || ''

  const problemCount = problems.length + otherDiags.length + store.layout.warnings.length + cycles.length
  return (
    <div className="app">
      {palette && (
        <Palette
          mode={palette}
          commands={commands}
          docs={docItems}
          pick={pick}
          onClose={() => {
            setPalette(null)
            backToEditor()
          }}
        />
      )}
      {settings && (
        <Settings
          section={settings}
          onSection={setSettings}
          onClose={() => {
            setSettings(null)
            backToEditor()
          }}
          ai={{ entries: ais, settings: aiSettings, detecting: aiDetecting, onChange: setAiSettings, onDetect: () => void detectAi() }}
          workspace={{
            path: workspace,
            docCount: o.files?.length ?? 0,
            onOpen: () => void chooseWorkspace(),
            onNew: () => void newWorkspace(),
            onWelcome: () => void restoreWelcome(),
            onRefresh: () => workspace && void openWorkspace(workspace),
            mathlib,
            progress: mathlibProgress,
            onMathlib: () => void toggleMathlib(),
            onAddModule: () => void addMathlibModule(),
            onRemoveModule: (m) => void setMathlibModules((mathlib ?? []).filter((x) => x !== m)),
            backup,
            gitReady,
            onBackup: (m) => void changeBackup(m),
            onRestore: () => void restoreBackup(),
          }}
          relations={{
            relations: o.relations ?? [],
            onChange: (rs) => void store.commit({ ...store.outline, relations: rs }, { render: true }),
          }}
          commands={{
            commands: aiCommands,
            workspace,
            onNew: () => void writeCommand('new-command', commandTemplate),
            onCustomize: (c) => void writeCommand(c.name, c.source),
            onOpen: (c) => void invoke('open_path', { path: c.id }).catch((e) => setStatus(T.common.error(String(e)))),
            onReload: () => void loadCommands(workspace),
          }}
        />
      )}
      {report && openJob != null && (
        <Result
          result={report}
          onChange={(r) => updateJob(openJob, () => r)}
          onApply={() => void applyChosen()}
          hasView={(id) => id in views}
          onAttach={() => {
            const job = jobs.find((j) => j.id === openJob)
            const v = job?.result.view
            if (!job || !v) return
            writeView(v.id, v.html)
            updateJob(job.id, (r) => ({ ...r, view: r.view && { ...r.view, attached: true } }))
          }}
          onPlace={(p) => {
            const job = jobs.find((j) => j.id === openJob)
            if (!job || !editor) return
            const at = job.at.filter((x) => x.id === p.id)
            const ok = placeAt(editor, at.length ? at : [{ id: p.id, parent: null, rel: { kind: 'root' } }], p.dest, 'move')
            if (!ok) return setStatus(T.app.cannotPlace)
            updateJob(job.id, (r) => ({ ...r, places: r.places?.map((x) => (x.key === p.key ? { ...x, done: true } : x)) }))
            setStatus(T.app.movedTo(short(p.destText, 20)))
          }}
          onClose={() => {
            closeJob(openJob)
            backToEditor()
          }}
          onCancel={() => {
            cancelJob(openJob)
            backToEditor()
          }}
        />
      )}
      <header>
        <button className="ws" onClick={chooseWorkspace} title={T.app.workspaceTitle(workspace)}>
          {baseName(workspace) || T.app.workspace}
          <span className="chevron" aria-hidden>▾</span>
        </button>
        <span className="spacer" />
        {jobs.map((j) => (
          <button
            key={j.id}
            className={`job${active(j) ? ' busy' : ''}`}
            onClick={() => {
              // 実行中・待っている間は範囲へ行くだけ（結果の欄は終わってから。ADR 0042）
              if (!active(j)) return setOpenJob(j.id)
              const root = j.range ? (rootsOf(j.snapshot, j.range)[0] ?? j.range[0]) : null
              if (root) store.jump({ id: root, end: true })
            }}
            title={active(j) ? T.app.jobChipActive(j.result.title, !!j.waiting) : T.app.jobChipDone(j.result.title)}
          >
            {j.waiting ? '⏳ ' : j.result.busy ? '⟳ ' : '✓ '}
            {j.name.replace(/\s*[（(][^（(]*[）)]$/, '')}
            {T.common.dot}
            {j.where}
            {!j.result.busy && (j.result.edits?.length ?? 0) + (j.result.modules?.length ?? 0) > 0 && !j.result.applied
              ? T.app.jobChipEdits((j.result.edits?.length ?? 0) + (j.result.modules?.length ?? 0))
              : ''}
          </button>
        ))}
        <span className={`status${loading ? ' loading' : ''}`} title={status}>
          {status}
        </span>
        <button
          className={`ws icon panel-toggle${panelOpen ? ' on' : ''}`}
          onClick={() => setPanelOpen((o) => !o)}
          title={panelOpen ? T.app.hidePanel : T.app.showPanel}
          aria-label={T.app.panelLabel}
          aria-pressed={panelOpen}
        >
          <PanelIcon />
          {!panelOpen && problemCount > 0 && <span className="count">{problemCount}</span>}
        </button>
        <button className="ws icon" onClick={() => openSettings()} title={T.app.settings} aria-label={T.app.settingsLabel}>
          <GearIcon />
        </button>
      </header>
      <main>
        <div className="editor-col">
          {search.bar}
          {store.focus && (
            <nav className="crumbs" aria-label={T.app.crumbs}>
              <button className="link" {...pressNow(() => zoomTo(null))} title={T.app.crumbsRoot}>
                {baseName(workspace) || T.app.whole}
              </button>
              {store.trail.map((a) => (
                <span key={a}>
                  <span className="sep">›</span>
                  <button className="link" {...pressNow(() => zoomTo(a))}>
                    {short(label(a), 24)}
                  </button>
                </span>
              ))}
              <span className="sep">›</span>
              <span className="here">{short(label(store.focus), 24)}</span>
            </nav>
          )}
          {loading && !needLean && (
            <div className="empty-state loading-state" role="status" aria-live="polite">
              <span className="spinner" aria-hidden />
              <div>
                <p>{T.app.loadingTitle(baseName(workspace))}</p>
                <p className="muted">{status}</p>
              </div>
            </div>
          )}
          {(!workspace || needLean) && !loading && (
            <div className="empty-state">
              <p>{needLean ? T.app.noLean : T.app.chooseOrCreate}</p>
              <div className="settings-actions">
                {needLean ? (
                  <button className="btn-primary" onClick={() => void installLean()}>{T.app.installLean}</button>
                ) : (
                  <>
                    <button className="btn-primary" onClick={() => void newWorkspace()}>{T.cmd.newWorkspace}</button>
                    <button onClick={() => void chooseWorkspace()}>{T.cmd.openWorkspace}</button>
                  </>
                )}
              </div>
            </div>
          )}
          <div className={`editor-wrap${store.focus ? ' zoomed' : ''}`} style={loading ? { display: 'none' } : undefined}>
            <EditorContent editor={editor} className="editor" />
          </div>
        </div>
        {panelOpen && (
          <aside>
            <section className="selected">
              <h3>{T.app.selected}</h3>
              {editor && cur && sel ? (
                <SentencePanel
                  editor={editor}
                  cur={cur}
                  sel={sel}
                  outline={o}
                  doc={lastDoc.current}
                  extraErrors={extraErrors}
                  stale={staleMap[sel.id]}
                  onFixFormal={() => {
                    const fix = aiCommands.find((c) => c.id === 'builtin:fix-formal')
                    if (fix) runCommand(fix, 'sentence')
                  }}
                  onKeepFormal={() => confirmFormal([sel.id])}
                  backToEditor={backToEditor}
                />
              ) : (
                <div className="muted">{T.app.putCursor}</div>
              )}
            </section>
            <section className="problems">
              <h3>
                {T.app.problems}
                {problemCount > 0 && <span className="count">{problemCount}</span>}
              </h3>
              {problemCount === 0 && <div className="muted">{T.app.noProblems}</div>}
              {store.layout.warnings.map((w, i) => (
                <div key={`w${i}`} className="problem warning">
                  {w}
                </div>
              ))}
              {cycles.map((c, i) => {
                const fix = cycleFix(o, c, '', store.derived)
                return (
                  <div key={`c${i}`} className="problem">
                    {T.app.scopeCycle(short(label(c.by), 30), short(label(c.uses), 30))}
                    {fix && (
                      <button className="fix" onClick={() => fixCycle(c)} title={T.app.fixCycleTitle(short(label(fix.moved[0]), 30), fix.moved.length)}>
                        {T.app.fixCycle}
                      </button>
                    )}
                  </div>
                )
              })}
              {problems.map((p, i) => (
                <div key={i} className="problem">
                  {p}
                </div>
              ))}
              {otherDiags.map(({ path, d }, i) => (
                <div key={i} className="problem">
                  {T.app.fileLine(relativeTo(workspace, path), d.range.start.line + 1, d.message)}
                </div>
              ))}
            </section>
            <section className="lean-source">
              <h3>
                <button className="link" onClick={() => setShowLean((s) => !s)}>
                  {showLean ? '▾' : '▸'} {T.app.leanSource}
                </button>
              </h3>
              {showLean && sourceFile && (
                <>
                  <div className="muted">{relativeTo(workspace, sourceFile)}</div>
                  <pre className="lean">{lastTexts.current.get(sourceFile) ?? ''}</pre>
                </>
              )}
            </section>
          </aside>
        )}
      </main>
    </div>
  )
}

// 上の欄のアイコン。文字の記号はフォントで上下の位置が変わり、状態の文字と中心が揃わないので SVG で描く
const PanelIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
    <rect x="1.65" y="2.65" width="12.7" height="10.7" rx="1.5" />
    <path d="M10 2.65v10.7" />
    <path d="M10 2.65h2.85a1.5 1.5 0 0 1 1.5 1.5v7.7a1.5 1.5 0 0 1-1.5 1.5H10z" fill="currentColor" stroke="none" />
  </svg>
)

// 8 枚の歯の対称な歯車（計算で作った点）
const GearIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
    <path d="M10.79 4.70 L11.02 2.45 L12.98 2.45 L13.21 4.70 L16.30 5.98 L18.06 4.56 L19.44 5.94 L18.02 7.70 L19.30 10.79 L21.55 11.02 L21.55 12.98 L19.30 13.21 L18.02 16.30 L19.44 18.06 L18.06 19.44 L16.30 18.02 L13.21 19.30 L12.98 21.55 L11.02 21.55 L10.79 19.30 L7.70 18.02 L5.94 19.44 L4.56 18.06 L5.98 16.30 L4.70 13.21 L2.45 12.98 L2.45 11.02 L4.70 10.79 L5.98 7.70 L4.56 5.94 L5.94 4.56 L7.70 5.98Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)
