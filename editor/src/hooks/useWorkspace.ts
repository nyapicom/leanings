// ワークスペースの開閉・LSP との同期・Mathlib・バックアップ・形式化ズレ監視（ADR 0063〜0071・0097・0111）
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { ask, open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { T } from '../i18n/index.ts'
import { LeanClient, type Diagnostic, type EvalResult, type LspCompletionItem } from '../lsp.ts'
import { establishedOf, outlineToLean, proofKey, type DocJson, type Outline } from '../model.ts'
import { mapLocalToFilePos } from '../leanDisplay.ts'
import { cycleFix, dependentsOf, fileOutlines, isSplitFile, mergeDocs, optimizeScopes, outlineFromFiles, type ScopeNeed } from '../workspace.ts'
import { store } from '../store.ts'
import { BACKUP_MODES, type BackupMode } from '../Settings.tsx'
import { mathlibProgressText, type MathlibProgress } from '../mathlib.ts'
import {
  classifySetupError,
  extractToolchainFromError,
  formatBytes,
  shortToolchainVersion,
  type LeanSetupProgress,
  type SetupError,
  type SetupStage,
} from '../leanSetup.ts'
import type { PaletteItem } from '../Palette.tsx'
import { definitionsOf, errorsOf, extraDiagnosticsOf, provedGroups, refsOf, usedOf, type ExtraDiagEntry } from '../leanResult.ts'
import { markChecked, parseBaselines, sameStaleMap, staleFormals, syncBaselines, type FormalBaselines, type StaleMap } from '../staleFormal.ts'
import { cloneFoldState, emptyFoldState, foldStorageKey, parseFoldState, sameFoldState, serializeFoldState, type FoldState } from '../foldState.ts'
import { canAutoReloadExternal, classifyExternalChanges } from '../externalSync.ts'
import { baseName, dirName, joinPath, recall, remember, samePath } from '../util.ts'
import { setPickWorkspace } from '../rank.ts'
import { dropUnshown, hintHere, provedKey, pullTexts, render, staleFormalKey, statusKey, whenNotComposing } from '../editor/index.ts'

const DEBOUNCE_MS = 400
// 形式化ズレ検知のデバウンス（毎打鍵での全走査を避ける。ADR 0126）
const STALE_DEBOUNCE_MS = 350
// インクリメンタル診断の連続到着をまとめるバッチ間隔
const DIAG_BATCH_MS = 40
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
  toolchain: string
}

export function leanSetupProgressText(p: LeanSetupProgress): string {
  const ph = T.app.leanSetup.phase
  const ver = shortToolchainVersion(p.toolchain)
  switch (p.phase) {
    case 'elan_install':
      return ph.elan_install()
    case 'check':
      return ph.check()
    case 'download':
      return ph.download(ver, formatBytes(p.downloaded_bytes))
    case 'unpack':
      return ph.unpack(ver)
    case 'retry':
      return ph.retry(p.attempt, p.max_attempts)
    case 'mathlib':
      return ph.mathlib()
  }
}

export interface ExternalPending {
  docChanged: string[]
  auxChanged: string[]
  reason: 'conflict' | 'ai'
}

export type ExtraDiagWithSource = ExtraDiagEntry & { fileSource: string }

export interface LeanPosRequest {
  id: string
  kind: 'formal' | 'proof' | 'rel_proof'
  premises?: string[]
  relKind?: string
  child?: string
  localLine: number
  localChar: number
}

export type LeanDefinitionResult =
  | { kind: 'sentence'; id: string }
  | { kind: 'external'; label: string; path: string; line: number; hover: string | null }

export interface UseWorkspaceDeps {
  editor: Editor | null
  setStatus: (s: string) => void
  onTick: () => void
  showPick: (placeholder: string, items: PaletteItem[]) => void
  aiBusyRef?: { current: boolean }
}

export function useWorkspace({ editor, setStatus, onTick, showPick, aiBusyRef }: UseWorkspaceDeps) {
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
  const staleTimer = useRef<number | undefined>(undefined)
  const diagTimer = useRef<number | undefined>(undefined)
  const lastOutlineRef = useRef<Outline>(store.outline)

  // バックアップの方式と、自動コミットを待つ時計（ADR 0097）
  const [backup, setBackup] = useState<BackupMode | null>(null)
  const backupRef = useRef<BackupMode | null>(null)
  const [gitReady, setGitReady] = useState(false)
  const commitTimer = useRef<number | undefined>(undefined)
  useEffect(() => void invoke<boolean>('git_ready').then(setGitReady).catch(() => {}), [])

  const [problems, setProblems] = useState<string[]>([])
  const [diags, setDiags] = useState<{ path: string; d: Diagnostic }[]>([])
  const [extraErrors, setExtraErrors] = useState<Record<string, string>>({})
  const [extraDiags, setExtraDiags] = useState<Record<string, ExtraDiagWithSource[]>>({})
  const [checkSeq, setCheckSeq] = useState(0)
  /** 未同期の編集待ち（デバウンス中）または Lean 検証中か（ADR 0134） */
  const [checking, setChecking] = useState(false)
  const lastDoc = useRef<DocJson | null>(null)
  const syncPromiseRef = useRef<Promise<void> | null>(null)

  /** 形式化後に本文・限定が変わった文の検知（ADR 0111）。基準はワークスペースごとに localStorage へ保存 */
  const baselinesRef = useRef<FormalBaselines>({})
  const staleRef = useRef<StaleMap>({})
  const [staleMap, setStaleMap] = useState<StaleMap>({})
  /** 折りたたみ状態の永続化（ADR 0136）。読み込み完了済みの通常ワークスペースだけを保存対象にする */
  const loadedWorkspaceRef = useRef('')
  const lastFoldRef = useRef<FoldState>(emptyFoldState())

  /** Lean（elan）が入っていない（ADR 0066）。入れるボタンを出す */
  const [needLean, setNeedLean] = useState(false)
  /** Lean / elan の準備中の進捗と、失敗時の復旧案内 */
  const [leanSetupProgress, setLeanSetupProgress] = useState<LeanSetupProgress | null>(null)
  const [setupError, setSetupError] = useState<SetupError | null>(null)
  const toolchainRef = useRef('')
  /** 読み込み中（Lean の用意・ファイルを確かめる・Mathlib を取ってくる） */
  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)
  const setLoadingBoth = useCallback((v: boolean) => {
    loadingRef.current = v
    setLoading(v)
  }, [])
  /** 外部ファイル変更監視と競合状態（ADR 0125） */
  const [externalPending, setExternalPending] = useState<ExternalPending | null>(null)
  const externalPendingRef = useRef<ExternalPending | null>(null)
  const setExternalBoth = useCallback((next: ExternalPending | null) => {
    externalPendingRef.current = next
    setExternalPending(next)
  }, [])
  const syncingRef = useRef(false)
  const cleanOutlineRef = useRef<Outline>(store.outline)
  const checkingExternalRef = useRef(false)
  const checkQueuedRef = useRef<string[] | null>(null)
  const checkExternalRef = useRef<(paths?: string[]) => Promise<void>>(async () => {})

  // 探して選んだ文の記録はワークスペースごと（ADR 0079）
  useEffect(() => setPickWorkspace(workspace), [workspace])

  /** 形式化ズレの印を画面とエディタへ反映する（変化がなければ再描画しない） */
  const pushStale = useCallback(
    (next: StaleMap) => {
      const same = sameStaleMap(staleRef.current, next)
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
      if (synced !== baselinesRef.current) {
        baselinesRef.current = synced
        if (!isGuideRef.current) remember(`staleFormal:${dir}`, JSON.stringify(synced))
      }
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
      if (!isGuideRef.current) remember(`staleFormal:${dir}`, JSON.stringify(next))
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
    clearTimeout(diagTimer.current)
    diagTimer.current = undefined
    setDiags([...fileDiags.current].flatMap(([path, ds]) => ds.map((x) => ({ path, d: x }))))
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
    const allExtraDiags: Record<string, ExtraDiagWithSource[]> = {}
    for (const [p, d] of files) {
      const fileSource = lastTexts.current.get(p) ?? ''
      const grouped = extraDiagnosticsOf(d, fileDiags.current.get(p) ?? [])
      for (const [k, list] of Object.entries(grouped)) {
        ;(allExtraDiags[k] ??= []).push(...list.map((entry) => ({ ...entry, fileSource })))
      }
    }
    setExtraErrors(errors.extra)
    setExtraDiags(allExtraDiags)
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

  /** 現在のモデルから、前回書き出した内容と差分のあるファイル一覧を集める */
  const collectChangedFiles = useCallback(() => {
    store.settleHomes()
    // ⌘X で外したまま置いていない文は書かない。書くと、閉じて開き直したときに親のない文（根）として出る
    const cut = store.clip?.mode === 'move' ? new Set(store.clip.ids) : null
    const o = cut ? dropUnshown(store.outline, cut, []) : store.outline
    const { files, imports, cycles } = fileOutlines(o, lakeRoot.current, mathlibRef.current ?? [])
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
    return { changed, imports, cycles }
  }, [])

  /**
   * 文書を正本（ワークスペースのファイル）に書き、書き換えたファイルを Lean に確かめさせる（ADR 0063）。
   * import はエディタが形式化・証明の参照から決める。書き換えたファイルを import しているファイルは、その後で開き直す（ADR 0064）
   */
  const sync = useCallback(async () => {
    clearTimeout(timer.current)
    timer.current = undefined
    const run = (async () => {
      if (!workspaceRef.current) return
      // 外部変更と競合中は、書き手が選ぶまでローカル内容で上書きしない（ADR 0125）
      if (externalPendingRef.current?.reason === 'conflict') return
      const { changed, imports, cycles } = collectChangedFiles()
      setCycles(cycles)
      if (!changed.size) {
        cleanOutlineRef.current = store.outline
        setChecking(false)
        return
      }
      const reopen = new Set<string>()
      for (const c of changed.keys()) for (const d of dependentsOf(imports, [c])) reopen.add(d)
      const t0 = performance.now()
      syncingRef.current = true
      setChecking(true)
      setStatus(T.app.checking)
      try {
        for (const [p, text] of changed) lastTexts.current.set(p, text)
        // ガイド表示中の一時編集はディスクへ保存せず、LSP 上のメモリ変更だけで確かめる（ADR 0127）
        if (!isGuideRef.current) {
          await Promise.all(
            [...changed].map(([p, text]) => invoke('write_file', { path: p, content: text, workspace: workspaceRef.current })),
          )
        }
        await Promise.all([...changed].filter(([p]) => !reopen.has(p)).map(([p, text]) => check(p, text)))
        // 依存先ファイルはトポロジカル層ごとに並列で reopen する（依存先が済んだファイルどうしを同時にチェック）
        const pendingReopen = new Set(reopen)
        while (pendingReopen.size > 0) {
          const wave = [...pendingReopen].filter((p) => !(imports.get(p) ?? []).some((dep) => pendingReopen.has(dep)))
          const batch = wave.length ? wave : [[...pendingReopen][0]]
          await Promise.all(batch.map((p) => check(p, lastTexts.current.get(p) ?? '', true)))
          for (const p of batch) pendingReopen.delete(p)
        }
        cleanOutlineRef.current = store.outline
      } catch (e) {
        return setStatus(T.common.error(typeof e === 'string' ? e : JSON.stringify(e)))
      } finally {
        syncingRef.current = false
        if (timer.current === undefined) setChecking(false)
        if (checkQueuedRef.current) {
          const queued = checkQueuedRef.current
          checkQueuedRef.current = null
          void checkExternalRef.current(queued)
        }
      }
      applyAll()
      setStatus(`✓ ${Math.round(performance.now() - t0)} ms`)
      if (!isGuideRef.current && backupRef.current === 'git-auto') {
        clearTimeout(commitTimer.current)
        const dir = workspaceRef.current
        commitTimer.current = window.setTimeout(
          () => void invoke('git_autocommit', { dir }).catch((e) => setStatus(T.app.autoCommitFailed(String(e)))),
          AUTOCOMMIT_MS,
        )
      }
    })()
    syncPromiseRef.current = run
    try {
      await run
    } finally {
      if (syncPromiseRef.current === run) syncPromiseRef.current = null
    }
  }, [applyAll, check, collectChangedFiles, setStatus])

  /** ウィンドウ終了時に、未保存の編集だけを Lean 確認を待たずにディスクへ書き出す */
  const flushBeforeClose = useCallback(async () => {
    clearTimeout(timer.current)
    timer.current = undefined
    if (!workspaceRef.current || isGuideRef.current || loadingRef.current) return
    if (externalPendingRef.current?.reason === 'conflict') return
    if (editor && !store.rendering) pullTexts(editor)
    const { changed } = collectChangedFiles()
    if (!changed.size) {
      cleanOutlineRef.current = store.outline
      return
    }
    for (const [p, text] of changed) {
      lastTexts.current.set(p, text)
      await invoke('write_file', { path: p, content: text, workspace: workspaceRef.current })
    }
    cleanOutlineRef.current = store.outline
  }, [collectChangedFiles, editor])
  const flushBeforeCloseRef = useRef(flushBeforeClose)
  flushBeforeCloseRef.current = flushBeforeClose

  // Rust 側からの終了要求を受けたら、未保存分を書き出してから終了を返す
  useEffect(() => {
    let off: (() => void) | undefined
    let gone = false
    listen('app-close-requested', () => {
      void flushBeforeCloseRef
        .current()
        .catch(() => {})
        .finally(() => void invoke('finish_close').catch(() => {}))
    }).then(
      (f) => (gone ? f() : (off = f)),
      () => {},
    )
    return () => {
      gone = true
      off?.()
    }
  }, [])

  // 文書が変わったら、画面を更新し、少し待ってズレ検知と Lean 確認を行う（表示だけの変更では走らせない。ADR 0126）
  useEffect(() => {
    if (!editor) return
    store.renderer = (hint) => render(editor, hint)
    store.locator = () => hintHere(editor)
    lastOutlineRef.current = store.outline
    const unsub = store.subscribe(() => {
      onTick()
      const foldDir = loadedWorkspaceRef.current
      if (foldDir) {
        const nextFold = store.rootFoldState()
        if (!sameFoldState(lastFoldRef.current, nextFold)) {
          lastFoldRef.current = cloneFoldState(nextFold)
          remember(foldStorageKey(foldDir), serializeFoldState(nextFold))
        }
      }
      if (store.outline === lastOutlineRef.current) return
      lastOutlineRef.current = store.outline
      clearTimeout(staleTimer.current)
      staleTimer.current = window.setTimeout(() => refreshStale(store.outline), STALE_DEBOUNCE_MS)
      clearTimeout(timer.current)
      setChecking(true)
      timer.current = window.setTimeout(() => sync(), DEBOUNCE_MS)
    })
    return () => {
      unsub()
      clearTimeout(staleTimer.current)
    }
  }, [editor, sync, refreshStale, onTick])

  useEffect(() => {
    lean.current.onDiagnostics = (p, d) => {
      fileDiags.current.set(p, d)
      clearTimeout(diagTimer.current)
      diagTimer.current = window.setTimeout(() => {
        diagTimer.current = undefined
        setDiags([...fileDiags.current].flatMap(([path, ds]) => ds.map((x) => ({ path, d: x }))))
        if (lastDoc.current) applyAll()
      }, DIAG_BATCH_MS)
    }
    lean.current.onExit = () => setStatus(T.lsp.exited)
    return () => {
      clearTimeout(diagTimer.current)
      diagTimer.current = undefined
    }
  }, [applyAll, setStatus])

  /** ワークスペースを開く（開き直す）。書きかけは先に保存する */
  const openWorkspace = useCallback(
    async (dir: string, opts?: { guide?: boolean }) => {
      const guide = !!opts?.guide
      clearTimeout(timer.current)
      clearTimeout(staleTimer.current)
      if (workspaceRef.current && !isGuideRef.current) await sync()
      clearTimeout(commitTimer.current)
      const mode = guide ? null : await invoke<BackupMode>('backup_open', { dir }).catch(() => null)
      backupRef.current = mode
      setBackup(mode)
      workspaceRef.current = dir
      setWorkspace(dir)
      loadedWorkspaceRef.current = ''
      lastFoldRef.current = emptyFoldState()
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
      setExtraDiags({})
      setCycles([])
      baselinesRef.current = {}
      pushStale({})
      setExternalBoth(null)
      checkQueuedRef.current = null
      setNeedLean(false)
      setSetupError(null)
      setLeanSetupProgress(null)
      setLoadingBoth(true)
      setStatus(T.app.loadingWorkspace)
      const t0 = performance.now()
      let upgradeNote = ''
      let stage: SetupStage = 'open'
      try {
        const fix = await invoke<FixResult | null>('fix_workspace', { dir }).catch((e) => {
          throw e
        })
        if (fix?.toolchain) toolchainRef.current = fix.toolchain
        if (fix?.newer_app_needed) {
          upgradeNote = T.app.workspaceNewerApp(fix.from_version, fix.app_version)
        } else if (fix?.migrated) {
          upgradeNote = T.app.workspaceMigrated(fix.from_version, fix.to_version)
        } else if (fix?.toolchain_changed) {
          upgradeNote = T.app.workspaceToolchainUpdated
        }
        mathlibRef.current = await invoke<string[] | null>('workspace_mathlib', { dir })
        setMathlib(mathlibRef.current)
        stage = 'lean'
        setStatus(T.app.preparingLean)
        const offSetup = await listen<LeanSetupProgress>('lean-setup-progress', (e) => {
          if (workspaceRef.current !== dir) return
          if (e.payload.toolchain) toolchainRef.current = e.payload.toolchain
          setLeanSetupProgress(e.payload)
          setStatus(leanSetupProgressText(e.payload))
        }).catch(() => undefined)
        try {
          await invoke('prepare_lean', { dir })
        } catch (e) {
          if (e !== 'NO_ELAN') throw e
          setNeedLean(true)
          return setStatus(T.app.noLean)
        } finally {
          offSetup?.()
          setLeanSetupProgress(null)
        }
        stage = 'open'
        setStatus(T.app.checking)
        const list: string[] = await invoke('list_docs', { dir })
        lakeRoot.current = (await invoke<string | null>('doc_root', { path: list[0] ?? `${dir}/Main.lean` })) ?? dir
        if (!list.length) {
          const first: string = await invoke('new_doc_path', { dir })
          const savedFold = guide ? emptyFoldState() : parseFoldState(recall(foldStorageKey(dir)))
          store.load({ header: '', sentences: [], rawAfter: {}, files: [{ path: first, header: 'import Leanings' }], home: {} }, new Map(), new Set(), savedFold)
          if (!guide) {
            const applied = cloneFoldState(store.rootFoldState())
            loadedWorkspaceRef.current = dir
            lastFoldRef.current = applied
            if (!sameFoldState(savedFold, applied)) remember(foldStorageKey(dir), serializeFoldState(applied))
          }
          cleanOutlineRef.current = store.outline
          baselinesRef.current = guide ? {} : parseBaselines(recall(`staleFormal:${dir}`))
          refreshStale(store.outline, dir)
          void invoke('watch_workspace', { dir: guide ? null : dir }).catch(() => {})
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
        const savedFold = guide ? emptyFoldState() : parseFoldState(recall(foldStorageKey(dir)))
        store.load(outlineFromFiles(loaded), refsOf(merged), definitionsOf(merged), savedFold)
        if (!guide) {
          const applied = cloneFoldState(store.rootFoldState())
          loadedWorkspaceRef.current = dir
          lastFoldRef.current = applied
          if (!sameFoldState(savedFold, applied)) remember(foldStorageKey(dir), serializeFoldState(applied))
        }
        cleanOutlineRef.current = store.outline
        baselinesRef.current = guide ? {} : parseBaselines(recall(`staleFormal:${dir}`))
        refreshStale(store.outline, dir)
        applyAll()
        void invoke('watch_workspace', { dir: guide ? null : dir }).catch(() => {})
        setStatus(upgradeNote || `✓ ${Math.round(performance.now() - t0)} ms`)
      } catch (e) {
        const raw = typeof e === 'string' ? e : JSON.stringify(e)
        setSetupError({
          stage,
          kind: classifySetupError(raw),
          raw,
          toolchain: toolchainRef.current || extractToolchainFromError(raw),
        })
        setStatus(T.common.error(raw))
      } finally {
        if (workspaceRef.current === dir) setLoadingBoth(false)
      }
    },
    [applyAll, pushStale, refreshStale, setExternalBoth, setLoadingBoth, setStatus, sync],
  )

  /** 外部で変更されたファイルをディスクから読み込み、表示状態を保ったまま反映する（ADR 0125） */
  const reloadFromDisk = useCallback(
    async (dir: string, docChanged: string[], auxChanged: string[]) => {
      if (!dir || workspaceRef.current !== dir) return
      clearTimeout(timer.current)
      setStatus(T.app.checking)
      try {
        // 補助 .lean ファイルだけの変更なら、文書の中身は触らず LSP で確かめ直すだけ
        if (!docChanged.length && auxChanged.length) {
          const opened = [...lastTexts.current.entries()].filter(([, text]) => text.length > 0)
          await mapLimit(opened, LOAD_CONCURRENCY, async ([p, text]) => {
            await check(p, text, true)
          })
          if (workspaceRef.current !== dir) return
          applyAll()
          setStatus(T.external.auxRechecked)
          return
        }
        const list: string[] = await invoke('list_docs', { dir })
        if (workspaceRef.current !== dir) return
        const diskSet = new Set(list)
        // 消えたファイルの後始末
        for (const oldPath of [...lastTexts.current.keys()]) {
          if (!diskSet.has(oldPath)) {
            lastTexts.current.delete(oldPath)
            fileDocs.current.delete(oldPath)
            fileDiags.current.delete(oldPath)
            latest.current.delete(oldPath)
          }
        }
        if (!list.length) {
          const first: string = await invoke('new_doc_path', { dir })
          store.reloadExternal({ header: '', sentences: [], rawAfter: {}, files: [{ path: first, header: 'import Leanings' }], home: {} })
          cleanOutlineRef.current = store.outline
          refreshStale(store.outline, dir)
          applyAll()
          setStatus(T.external.reloaded(docChanged.length))
          return
        }
        const sources = await mapLimit(list, LOAD_CONCURRENCY, async (p) => ({
          path: p,
          source: await invoke<string>('read_file', { path: p }),
        }))
        if (workspaceRef.current !== dir) return
        const changedSet = new Set(docChanged)
        const needRecheckAll = auxChanged.length > 0 || sources.some((s) => !fileDocs.current.has(s.path))
        const changedStems = [...changedSet].map((p) => baseName(p).replace(/\.lean$/, ''))
        await lean.current.start(list[0])
        const loaded = await mapLimit(sources, LOAD_CONCURRENCY, async ({ path: p, source }) => {
          const prev = lastTexts.current.get(p)
          const direct = prev !== source || changedSet.has(p) || !fileDocs.current.has(p)
          const maybeDep = !direct && changedStems.some((st) => st && source.includes(st))
          lastTexts.current.set(p, source)
          if (direct || maybeDep || needRecheckAll) {
            const v = ++version.current
            latest.current.set(p, v)
            if (lean.current.isOpen(p)) lean.current.reopen(p, source, v)
            else lean.current.open(p, source, v)
            await lean.current.waitDone(p, v)
            const doc = await lean.current.getDoc(p)
            fileDocs.current.set(p, doc)
            return { path: p, source, doc }
          }
          return { path: p, source, doc: fileDocs.current.get(p)! }
        })
        if (workspaceRef.current !== dir) return
        const merged = mergeDocs(loaded.map((l) => l.doc))
        store.reloadExternal(outlineFromFiles(loaded), refsOf(merged), definitionsOf(merged))
        cleanOutlineRef.current = store.outline
        refreshStale(store.outline, dir)
        applyAll()
        setStatus(T.external.reloaded(docChanged.length || auxChanged.length))
      } catch (e) {
        setStatus(T.common.error(typeof e === 'string' ? e : JSON.stringify(e)))
      }
    },
    [applyAll, check, refreshStale, setStatus],
  )

  /** ワークスペースの外部変更を確かめ、安全なら自動リロード・編集中ならバナーで通知する（ADR 0125） */
  const checkExternalChanges = useCallback(
    async (notifiedPaths: string[] = []) => {
      const dir = workspaceRef.current
      if (!dir || loadingRef.current || isGuideRef.current) return
      if (syncingRef.current || checkingExternalRef.current) {
        checkQueuedRef.current = [...new Set([...(checkQueuedRef.current ?? []), ...notifiedPaths])]
        return
      }
      checkingExternalRef.current = true
      try {
        let diskDocs: Map<string, string>
        // 監視イベントで既知の文書ファイルだけが通知されたときは、該当ファイルだけを読んで全件走査を省く
        const allKnownDocs =
          notifiedPaths.length > 0 && notifiedPaths.every((p) => lastTexts.current.has(p))
        if (allKnownDocs) {
          let fallbackFull = false
          const next = new Map(lastTexts.current)
          await mapLimit(notifiedPaths, LOAD_CONCURRENCY, async (p) => {
            try {
              const content = await invoke<string>('read_file', { path: p })
              if (content.split('\n').some((l) => l.trim() === 'import Leanings')) next.set(p, content)
              else fallbackFull = true
            } catch {
              fallbackFull = true
            }
          })
          if (fallbackFull) {
            const list: string[] = await invoke('list_docs', { dir })
            if (workspaceRef.current !== dir) return
            const entries = await mapLimit(list, LOAD_CONCURRENCY, async (p) => [p, await invoke<string>('read_file', { path: p })] as const)
            if (workspaceRef.current !== dir) return
            diskDocs = new Map<string, string>(entries)
          } else {
            diskDocs = next
          }
        } else {
          const list: string[] = await invoke('list_docs', { dir })
          if (workspaceRef.current !== dir) return
          const entries = await mapLimit(list, LOAD_CONCURRENCY, async (p) => [p, await invoke<string>('read_file', { path: p })] as const)
          if (workspaceRef.current !== dir) return
          diskDocs = new Map<string, string>(entries)
        }
        const { docChanged, auxChanged } = classifyExternalChanges(lastTexts.current, diskDocs, notifiedPaths)
        if (!docChanged.length && !auxChanged.length) {
          if (externalPendingRef.current) setExternalBoth(null)
          return
        }
        const hasActiveAi = !!aiBusyRef?.current
        if (!docChanged.length && auxChanged.length) {
          if (!hasActiveAi && !loadingRef.current) await reloadFromDisk(dir, [], auxChanged)
          return
        }
        const isComposing = !!editor?.view?.composing
        const hasUnsavedLocal = cleanOutlineRef.current !== store.outline
        if (canAutoReloadExternal({ loading: loadingRef.current, syncing: syncingRef.current, hasUnsavedLocal, hasActiveAi, isComposing })) {
          setExternalBoth(null)
          await reloadFromDisk(dir, docChanged, auxChanged)
        } else {
          clearTimeout(timer.current)
          setExternalBoth({
            docChanged,
            auxChanged,
            reason: hasActiveAi && !hasUnsavedLocal ? 'ai' : 'conflict',
          })
        }
      } catch {
        // 読み取り途中の一時エラーは次回のチェックで拾う
      } finally {
        checkingExternalRef.current = false
        if (checkQueuedRef.current) {
          const queued = checkQueuedRef.current
          checkQueuedRef.current = null
          void checkExternalRef.current(queued)
        }
      }
    },
    [aiBusyRef, editor, reloadFromDisk, setExternalBoth],
  )
  checkExternalRef.current = checkExternalChanges

  // バックグラウンド監視イベントとウィンドウ復帰で外部変更を検知（ADR 0125）
  useEffect(() => {
    let off: (() => void) | undefined
    let gone = false
    listen<{ dir: string; paths: string[] }>('workspace-files-changed', (e) => {
      if (e.payload.dir === workspaceRef.current) void checkExternalRef.current(e.payload.paths)
    }).then(
      (f) => (gone ? f() : (off = f)),
      () => {},
    )
    const onFocus = () => {
      const dir = workspaceRef.current
      if (!dir || loadingRef.current || isGuideRef.current) return
      // まずメタデータだけで差分を確認し、変化がなければ全ファイル読み込みを省く
      void invoke<string[]>('check_workspace_changes', { dir })
        .then((paths) => {
          if (paths.length > 0 && workspaceRef.current === dir) {
            void checkExternalRef.current(paths)
          }
        })
        .catch(() => {})
    }
    window.addEventListener('focus', onFocus)
    return () => {
      gone = true
      off?.()
      window.removeEventListener('focus', onFocus)
      void invoke('watch_workspace', { dir: null }).catch(() => {})
    }
  }, [])

  /** バナーから外部の変更を明示的に読み込む */
  const applyExternalReload = useCallback(async () => {
    const dir = workspaceRef.current
    const pending = externalPendingRef.current
    if (!dir) return
    if (cleanOutlineRef.current !== store.outline) {
      const ok = await ask(T.external.reloadConfirm, { title: T.external.reloadNow })
      if (!ok) return
    }
    setExternalBoth(null)
    await reloadFromDisk(dir, pending?.docChanged ?? ['*'], pending?.auxChanged ?? [])
  }, [reloadFromDisk, setExternalBoth])

  /** バナーから今のローカル編集を優先して上書き保存する */
  const keepLocalOverExternal = useCallback(async () => {
    setExternalBoth(null)
    await sync()
  }, [setExternalBoth, sync])

  const dismissExternal = useCallback(() => setExternalBoth(null), [setExternalBoth])

  // 起動：前に開いていたワークスペースと文書（なければ既定の文書のフォルダ）を開く（1回だけ）
  const started = useRef(false)
  useEffect(() => {
    if (!editor || started.current) return
    started.current = true
    ;(async () => {
      const def: string | null = await invoke('default_doc_path')
      const ws = recall('workspace') ?? (def ? dirName(def) : null)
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
    const parent = workspace ? dirName(workspace) : undefined
    const dir = await saveDialog({ title: T.app.newWorkspace, defaultPath: parent ? joinPath(parent, T.app.newWorkspaceName) : T.app.newWorkspaceName })
    if (!dir) return
    try {
      await invoke('create_workspace', { dir })
    } catch (e) {
      return setStatus(T.common.error(String(e)))
    }
    await openWorkspace(dir)
    chooseBackup()
  }

  /** 独立したガイド（説明の文書）ワークスペースを開く（毎回最新へ初期化し、編集は保存しない。ADR 0117・0127） */
  const openGuide = async (reset = true) => {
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
  const installLean = async (skipConfirm = false) => {
    if (!skipConfirm && !(await ask(T.app.installLeanAsk, { title: T.app.installLean }))) return
    setSetupError(null)
    setStatus(T.app.installingLean)
    setLoadingBoth(true)
    const initial: LeanSetupProgress = {
      phase: 'elan_install',
      toolchain: toolchainRef.current,
      downloaded_bytes: 0,
      total_bytes: 0,
      attempt: 1,
      max_attempts: 2,
      detail: '',
    }
    setLeanSetupProgress(initial)
    const off = await listen<LeanSetupProgress>('lean-setup-progress', (e) => {
      setLeanSetupProgress(e.payload)
      setStatus(leanSetupProgressText(e.payload))
    }).catch(() => undefined)
    try {
      await invoke('install_elan')
    } catch (e) {
      const raw = typeof e === 'string' ? e : JSON.stringify(e)
      setSetupError({
        stage: 'elan',
        kind: classifySetupError(raw),
        raw,
        toolchain: toolchainRef.current || extractToolchainFromError(raw),
      })
      return setStatus(T.common.error(raw))
    } finally {
      off?.()
      setLeanSetupProgress(null)
      setLoadingBoth(false)
    }
    if (workspace) await openWorkspace(workspace, { guide: isGuideRef.current })
  }

  /** 失敗した初回導入・ワークスペース読み込みをやり直す */
  const retrySetup = async () => {
    if (setupError?.stage === 'elan' || needLean) {
      await installLean(true)
    } else if (workspace) {
      await openWorkspace(workspace, { guide: isGuideRef.current })
    }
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
    setLoadingBoth(true)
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
      setLoadingBoth(false)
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
    const dir = dirName(c.to)
    const taken = new Set((o.files ?? []).map((f) => f.path))
    let path = ''
    do path = joinPath(dir, `f_${Math.random().toString(16).slice(2, 8)}.lean`)
    while (taken.has(path) || lastTexts.current.has(path))
    const fix = cycleFix(o, c, path)
    if (!fix) return setStatus(T.app.noCycleFix)
    if (store.commit(fix.outline, { render: false })) setStatus(T.app.cycleFixed(fix.moved.length))
  }

  /** 未同期の変更があれば先に Lean へ反映する（補完・定義ジャンプの直前用。ADR 0129） */
  const flushSync = useCallback(async () => {
    if (timer.current !== undefined) {
      await sync()
    } else if (syncPromiseRef.current) {
      await syncPromiseRef.current
    }
  }, [sync])

  /** 右パネルのローカル位置に対応する正本ファイルと LSP Position を探す */
  const locateExtraPos = useCallback((req: LeanPosRequest) => {
    const wantKey = proofKey(req.premises ?? [])
    for (const [path, doc] of fileDocs.current.entries()) {
      const extra = (doc.extra ?? []).find(
        (e) =>
          e.id === req.id &&
          e.kind === req.kind &&
          (req.kind === 'formal' ||
            (req.kind === 'rel_proof'
              ? e.relKind === req.relKind && e.child === req.child
              : proofKey(e.premises ?? []) === wantKey)),
      )
      if (!extra) continue
      const src = lastTexts.current.get(path)
      if (!src || !lean.current.isOpen(path)) return null
      const pos = mapLocalToFilePos(src, extra, req.localLine, req.localChar)
      if (!pos) return null
      return { path, pos }
    }
    return null
  }, [])

  /** 右パネルの形式化・証明欄のカーソル位置から Lean のゴール状態・Term ゴール・ホバー情報を問い合わせる（ADR 0122・0131・0134） */
  const queryLeanInfo = useCallback(
    async (req: LeanPosRequest): Promise<{ goals: string[] | null; termGoal: string | null; hover: string | null }> => {
      const hit = locateExtraPos(req)
      if (!hit) return { goals: null, termGoal: null, hover: null }
      const isProofKind = req.kind === 'proof' || req.kind === 'rel_proof'
      const [goals, hover] = await Promise.all([
        isProofKind ? lean.current.plainGoal(hit.path, hit.pos.line, hit.pos.character) : Promise.resolve(null),
        lean.current.hover(hit.path, hit.pos.line, hit.pos.character),
      ])
      const termGoal = goals === null ? await lean.current.plainTermGoal(hit.path, hit.pos.line, hit.pos.character) : null
      return { goals, termGoal, hover }
    },
    [locateExtraPos],
  )

  /** マウスホバー位置の型情報を問い合わせる（ADR 0129） */
  const queryLeanHover = useCallback(
    async (req: LeanPosRequest): Promise<string | null> => {
      const hit = locateExtraPos(req)
      if (!hit) return null
      return lean.current.hover(hit.path, hit.pos.line, hit.pos.character)
    },
    [locateExtraPos],
  )

  /** カーソル位置の LSP 補完候補を問い合わせる（未同期の変更を先に反映する。ADR 0129） */
  const queryLeanCompletion = useCallback(
    async (req: LeanPosRequest): Promise<LspCompletionItem[]> => {
      await flushSync()
      const hit = locateExtraPos(req)
      if (!hit) return []
      return lean.current.completion(hit.path, hit.pos.line, hit.pos.character)
    },
    [flushSync, locateExtraPos],
  )

  /** カーソル位置の定義先を問い合わせる（ワークスペース内の文なら ID、外部ならパスと型を返す。ADR 0129） */
  const queryLeanDefinition = useCallback(
    async (req: LeanPosRequest): Promise<LeanDefinitionResult | null> => {
      await flushSync()
      const hit = locateExtraPos(req)
      if (!hit) return null
      const locs = await lean.current.definition(hit.path, hit.pos.line, hit.pos.character)
      const loc = locs[0]
      if (!loc) return null
      if (loc.path) {
        const doc = fileDocs.current.get(loc.path) ?? [...fileDocs.current.entries()].find(([k]) => samePath(k, loc.path!))?.[1]
        if (doc) {
          const line = loc.range.start.line
          const within = (r: { start: { line: number }; end: { line: number } }) => r.start.line <= line && line <= r.end.line
          const ex = (doc.extra ?? []).find((e) => within(e.range))
          if (ex) return { kind: 'sentence', id: ex.id }
          const sent = doc.sentences.find((s) => within(s.range))
          if (sent) return { kind: 'sentence', id: sent.id }
        }
      }
      const hover = await lean.current.hover(hit.path, hit.pos.line, hit.pos.character)
      const targetPath = loc.path ?? loc.uri
      const lineNum = loc.range.start.line + 1
      return {
        kind: 'external',
        label: `${baseName(targetPath)}:${lineNum}`,
        path: targetPath,
        line: lineNum,
        hover,
      }
    },
    [flushSync, locateExtraPos],
  )

  /** 正本を変更せず、指定した文のファイルの環境上で #eval / #check / #print axioms 等を実行する（ADR 0131） */
  const runLeanEval = useCallback(
    async (sentenceId: string, code: string): Promise<EvalResult> => {
      await flushSync()
      let targetPath: string | null = null
      for (const [path, doc] of fileDocs.current.entries()) {
        if (doc.sentences.some((s) => s.id === sentenceId)) {
          targetPath = path
          break
        }
      }
      if (!targetPath) targetPath = fileDocs.current.keys().next().value ?? null
      if (!targetPath || !lean.current.isOpen(targetPath)) {
        return { messages: [{ severity: 'error', text: T.panel.evalNotReady }] }
      }
      try {
        return await lean.current.evalSnippet(targetPath, code)
      } catch (e) {
        return { messages: [{ severity: 'error', text: typeof e === 'string' ? e : (e as Error)?.message ?? JSON.stringify(e) }] }
      }
    },
    [flushSync],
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
    extraDiags,
    checkSeq,
    checking,
    staleMap,
    needLean,
    leanSetupProgress,
    setupError,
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
    retrySetup,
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
    queryLeanHover,
    queryLeanCompletion,
    queryLeanDefinition,
    runLeanEval,
    externalPending,
    checkExternalChanges,
    applyExternalReload,
    keepLocalOverExternal,
    dismissExternal,
  }
}
