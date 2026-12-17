// ワークスペースの開閉・LSP との同期・Mathlib・バックアップ・形式化ズレ監視（ADR 0063〜0071・0097・0111）
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { ask, open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { T } from '../i18n/index.ts'
import { LeanClient, type Diagnostic } from '../lsp.ts'
import { establishedOf, outlineToLean, proofKey, type DocJson, type Outline } from '../model.ts'
import { mapLocalToFilePos } from '../leanDisplay.ts'
import { cycleFix, dependentsOf, fileOutlines, isSplitFile, mergeDocs, optimizeScopes, outlineFromFiles, type ScopeNeed } from '../workspace.ts'
import { store } from '../store.ts'
import { BACKUP_MODES, type BackupMode } from '../Settings.tsx'
import { mathlibProgressText, type MathlibProgress } from '../mathlib.ts'
import type { PaletteItem } from '../Palette.tsx'
import { definitionsOf, errorsOf, provedGroups, refsOf, usedOf } from '../leanResult.ts'
import { markChecked, parseBaselines, staleFormals, syncBaselines, type FormalBaselines, type StaleMap } from '../staleFormal.ts'
import { recall, remember } from '../util.ts'
import { setPickWorkspace } from '../rank.ts'
import { dropUnshown, hintHere, provedKey, render, staleFormalKey, statusKey, whenNotComposing } from '../editor/index.ts'

const DEBOUNCE_MS = 400
// 書くのが止まってから自動コミットするまで（ADR 0097）
const AUTOCOMMIT_MS = 5 * 60 * 1000
// 初回読み込み時に言語サーバーへ並列投入する上限（LRU 上限以下に抑える）
const LOAD_CONCURRENCY = 6

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return out
}

interface FixResult {
  migrated: boolean
  from_version: number
  to_version: number
  toolchain_changed: boolean
  newer_app_needed: boolean
  app_version: number
}

export interface UseWorkspaceDeps {
  editor: Editor | null
  setStatus: (s: string) => void
  onTick: () => void
  showPick: (placeholder: string, items: PaletteItem[]) => void
}

export function useWorkspace({ editor, setStatus, onTick, showPick }: UseWorkspaceDeps) {
  const lean = useRef(new LeanClient())
  const [workspace, setWorkspace] = useState('')
  const workspaceRef = useRef('')
  /** 独立したガイド（説明の文書）を開いているか・開く前の自分のワークスペース */
  const [isGuide, setIsGuide] = useState(false)
  const isGuideRef = useRef(false)
  const [prevWorkspace, setPrevWorkspace] = useState('')
  const prevWorkspaceRef = useRef('')
  /** ファイルごとの、最後に書いた正本・確かめに出した最新の版・RPC の結果・診断 */
  const lastTexts = useRef(new Map<string, string>())
  const latest = useRef(new Map<string, number>())
  const fileDocs = useRef(new Map<string, DocJson>())
  const fileDiags = useRef(new Map<string, Diagnostic[]>())
  /** ワークスペースの Lake プロジェクトの根（ファイルのモジュール名に使う） */
  const lakeRoot = useRef('')
  /** ワークスペースが Mathlib を使うなら、import するモジュール（ADR 0069・0070） */
  const mathlibRef = useRef<string[] | null>(null)
  const [mathlib, setMathlib] = useState<string[] | null>(null)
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

  const [problems, setProblems] = useState<string[]>([])
  const [diags, setDiags] = useState<{ path: string; d: Diagnostic }[]>([])
  const [extraErrors, setExtraErrors] = useState<Record<string, string>>({})
  const [checkSeq, setCheckSeq] = useState(0)
  const lastDoc = useRef<DocJson | null>(null)

  /** 形式化後に本文・限定が変わった文の検知（ADR 0111）。基準はワークスペースごとに localStorage へ保存 */
  const baselinesRef = useRef<FormalBaselines>({})
  const staleRef = useRef<StaleMap>({})
  const [staleMap, setStaleMap] = useState<StaleMap>({})

  /** Lean（elan）が入っていない（ADR 0066）。入れるボタンを出す */
  const [needLean, setNeedLean] = useState(false)
  /** 読み込み中（Lean の用意・ファイルを確かめる・Mathlib を取ってくる） */
  const [loading, setLoading] = useState(false)

  // 探して選んだ文の記録はワークスペースごと（ADR 0079）
  useEffect(() => setPickWorkspace(workspace), [workspace])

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
    setCheckSeq((n) => n + 1)
    whenNotComposing(editor, () => {
      store.setLeanMeta(refsOf(doc), definitionsOf(doc))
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
    store.settleHomes()
    // ⌘X で外したまま置いていない文は書かない。書くと、閉じて開き直したときに親のない文（根）として出る
    const cut = store.clip?.mode === 'move' ? new Set(store.clip.ids) : null
    const o = cut ? dropUnshown(store.outline, cut, []) : store.outline
    const { files, imports, cycles } = fileOutlines(o, lakeRoot.current, mathlibRef.current ?? [])
    setCycles(cycles)
    const changed = new Map<string, string>()
    for (const [p, part] of files) {
      const text = outlineToLean(part)
      const prev = lastTexts.current.get(p)
      if (text === prev) continue
      if (prev === undefined && !part.sentences.length) continue
      changed.set(p, text)
    }
    if (o.files?.length)
      for (const p of lastTexts.current.keys())
        if (!files.has(p) && isSplitFile(p) && lastTexts.current.get(p) !== '') changed.set(p, '')
    if (!changed.size) return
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
      const order = [...reopen].sort((a, b) => dependentsOf(imports, [b]).size - dependentsOf(imports, [a]).size)
      for (const p of order) await check(p, lastTexts.current.get(p) ?? '', true)
    } catch (e) {
      return setStatus(T.common.error(typeof e === 'string' ? e : JSON.stringify(e)))
    }
    applyAll()
    setStatus(`✓ ${Math.round(performance.now() - t0)} ms`)
    if (backupRef.current === 'git-auto') {
      clearTimeout(commitTimer.current)
      const dir = workspaceRef.current
      commitTimer.current = window.setTimeout(
        () => void invoke('git_autocommit', { dir }).catch((e) => setStatus(T.app.autoCommitFailed(String(e)))),
        AUTOCOMMIT_MS,
      )
    }
  }, [applyAll, check, setStatus])

  // 文書が変わったら、画面を更新し、少し待って Lean に確かめさせる
  useEffect(() => {
    if (!editor) return
    store.renderer = (hint) => render(editor, hint)
    store.locator = () => hintHere(editor)
    return store.subscribe(() => {
      onTick()
      refreshStale(store.outline)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => sync(), DEBOUNCE_MS)
    })
  }, [editor, sync, refreshStale, onTick])

  useEffect(() => {
    lean.current.onDiagnostics = (p, d) => {
      fileDiags.current.set(p, d)
      setDiags([...fileDiags.current].flatMap(([path, ds]) => ds.map((d) => ({ path, d }))))
      if (lastDoc.current) applyAll()
    }
    lean.current.onExit = () => setStatus(T.lsp.exited)
  }, [applyAll, setStatus])

  /** ワークスペースを開く（開き直す）。書きかけは先に保存する */
  const openWorkspace = useCallback(
    async (dir: string, opts?: { guide?: boolean }) => {
      const guide = !!opts?.guide
      clearTimeout(timer.current)
      if (workspaceRef.current) await sync()
      clearTimeout(commitTimer.current)
      const mode = await invoke<BackupMode>('backup_open', { dir }).catch(() => null)
      backupRef.current = mode
      setBackup(mode)
      workspaceRef.current = dir
      setWorkspace(dir)
      isGuideRef.current = guide
      setIsGuide(guide)
      // ガイド表示は前回開いたワークスペースの記録を上書きしない
      if (!guide) remember('workspace', dir)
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
      let upgradeNote = ''
      try {
        const fix = await invoke<FixResult | null>('fix_workspace', { dir }).catch((e) => {
          throw e
        })
        if (fix?.newer_app_needed) {
          upgradeNote = T.app.workspaceNewerApp(fix.from_version, fix.app_version)
        } else if (fix?.migrated) {
          upgradeNote = T.app.workspaceMigrated(fix.from_version, fix.to_version)
        } else if (fix?.toolchain_changed) {
          upgradeNote = T.app.workspaceToolchainUpdated
        }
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
          return setStatus(upgradeNote || T.app.emptyWorkspace)
        }
        await lean.current.start(list[0])
        let done = 0
        setStatus(T.app.loadingFiles(0, list.length))
        const loaded = await mapLimit(list, LOAD_CONCURRENCY, async (p) => {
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
        })
        if (workspaceRef.current !== dir) return
        const merged = mergeDocs(loaded.map((l) => l.doc))
        store.load(outlineFromFiles(loaded), refsOf(merged), definitionsOf(merged))
        baselinesRef.current = parseBaselines(recall(`staleFormal:${dir}`))
        refreshStale(store.outline, dir)
        applyAll()
        setStatus(upgradeNote || `✓ ${Math.round(performance.now() - t0)} ms`)
      } catch (e) {
        setStatus(T.common.error(typeof e === 'string' ? e : JSON.stringify(e)))
      } finally {
        if (workspaceRef.current === dir) setLoading(false)
      }
    },
    [applyAll, pushStale, refreshStale, setStatus, sync],
  )

  // 起動：前に開いていたワークスペースと文書（なければ既定の文書のフォルダ）を開く（1回だけ）
  const started = useRef(false)
  useEffect(() => {
    if (!editor || started.current) return
    started.current = true
    ;(async () => {
      const def: string | null = await invoke('default_doc_path')
      const ws = recall('workspace') ?? (def ? def.slice(0, def.lastIndexOf('/')) : null)
      if (ws) await openWorkspace(ws)
      else setStatus(T.app.chooseOrCreate)
    })()
  }, [editor, openWorkspace, setStatus])

  const chooseWorkspace = async () => {
    const dir = await openDialog({ directory: true, defaultPath: workspace || undefined, title: T.app.chooseWorkspace })
    if (typeof dir === 'string') await openWorkspace(dir)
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

  /** ファイルに残した版に戻す（ADR 0097） */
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

  /** 独立したガイド（説明の文書）ワークスペースを開く（書き手の文書には混ぜない） */
  const openGuide = async (reset = false) => {
    if (!isGuideRef.current && workspaceRef.current) {
      prevWorkspaceRef.current = workspaceRef.current
      setPrevWorkspace(workspaceRef.current)
    }
    try {
      const dir = await invoke<string>('guide_workspace', { reset })
      await openWorkspace(dir, { guide: true })
    } catch (e) {
      setStatus(T.common.error(String(e)))
    }
  }

  /** ガイドを閉じて元のワークスペースに戻る */
  const closeGuide = async () => {
    const back = prevWorkspaceRef.current || recall('workspace')
    if (back) await openWorkspace(back)
  }

  /** 形式化の置き場を整える（下ろす・共通の先祖へ上げる。ADR 0063 の 3） */
  const optimizeScopePlacement = () => {
    const res = optimizeScopes(store.outline)
    if (!res.moved.length) return setStatus(T.app.scopesNoChange)
    const down = res.moved.filter((m) => m.kind === 'down').length
    const up = res.moved.filter((m) => m.kind === 'up').length
    if (store.commit(res.outline, { render: false })) setStatus(T.app.scopesOptimized(down, up))
  }

  /** Lean（elan）を入れて、ワークスペースを開き直す（ADR 0066） */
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

  /** import する Mathlib のモジュールを変える（ADR 0070） */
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

  /** このワークスペースで Mathlib を使う・使わない（ADR 0069） */
  const toggleMathlib = async () => {
    if (!workspace) return
    const on = !mathlibRef.current
    if (on && !(await ask(T.app.mathlibAsk, { title: T.cmd.useMathlib }))) return
    clearTimeout(timer.current)
    await sync()
    setStatus(on ? T.app.fetchingMathlib : T.app.checking)
    setLoading(true)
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

  /** 循環になる参照を、文の置き場を移して直す（ADR 0075） */
  const fixCycle = (c: ScopeNeed) => {
    const o = store.outline
    const dir = c.to.slice(0, c.to.lastIndexOf('/'))
    const taken = new Set((o.files ?? []).map((f) => f.path))
    let path = ''
    do path = `${dir}/f_${Math.random().toString(16).slice(2, 8)}.lean`
    while (taken.has(path) || lastTexts.current.has(path))
    const fix = cycleFix(o, c, path)
    if (!fix) return setStatus(T.app.noCycleFix)
    if (store.commit(fix.outline, { render: false })) setStatus(T.app.cycleFixed(fix.moved.length))
  }

  /** 右パネルの形式化・証明欄のカーソル位置から Lean のゴール状態・ホバー情報を問い合わせる（ADR 0122） */
  const queryLeanInfo = useCallback(
    async (req: {
      id: string
      kind: 'formal' | 'proof'
      premises?: string[]
      localLine: number
      localChar: number
    }): Promise<{ goals: string[] | null; hover: string | null }> => {
      const wantKey = proofKey(req.premises ?? [])
      for (const [path, doc] of fileDocs.current.entries()) {
        const extra = (doc.extra ?? []).find(
          (e) =>
            e.id === req.id &&
            e.kind === req.kind &&
            (req.kind === 'formal' || proofKey(e.premises ?? []) === wantKey),
        )
        if (!extra) continue
        const src = lastTexts.current.get(path)
        if (!src || !lean.current.isOpen(path)) return { goals: null, hover: null }
        const pos = mapLocalToFilePos(src, extra, req.localLine, req.localChar)
        if (!pos) return { goals: null, hover: null }
        const [goals, hover] = await Promise.all([
          req.kind === 'proof' ? lean.current.plainGoal(path, pos.line, pos.character) : Promise.resolve(null),
          lean.current.hover(path, pos.line, pos.character),
        ])
        return { goals, hover }
      }
      return { goals: null, hover: null }
    },
    [],
  )

  return {
    workspace,
    workspaceRef,
    lakeRoot,
    lastTexts,
    fileDiags,
    lastDoc,
    timer,
    mathlib,
    mathlibRef,
    setMathlib,
    mathlibProgress,
    cycles,
    backup,
    gitReady,
    problems,
    diags,
    extraErrors,
    checkSeq,
    staleMap,
    needLean,
    loading,
    sync,
    openWorkspace,
    chooseWorkspace,
    newWorkspace,
    isGuide,
    prevWorkspace,
    openGuide,
    closeGuide,
    optimizeScopePlacement,
    installLean,
    chooseBackup,
    changeBackup,
    restoreBackup,
    toggleMathlib,
    setMathlibModules,
    addMathlibModule,
    removeMathlibModule,
    confirmFormal,
    fixCycle,
    queryLeanInfo,
  }
}
