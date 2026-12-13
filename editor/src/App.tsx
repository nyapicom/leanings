// 画面全体：上の欄、エディタ、右の欄と、正本（Lean ファイル）・Lean の言語サーバー・AI とのやり取り。
import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { LeanClient, type Diagnostic } from './lsp'
import { establishedOf, outlineFromLean, outlineToLean, type DocJson, type Outline } from './model.ts'
import { dropUnusedPremises, get, unusedPremises, update } from './ops.ts'
import { store } from './store.ts'
import { Palette, type Command, type PaletteItem } from './Palette.tsx'
import { Settings, type SettingsSection } from './Settings.tsx'
import { Result, type ResultState } from './Result.tsx'
import { SentencePanel } from './SentencePanel.tsx'
import { useSearch } from './SearchBar.tsx'
import { builtinCommands, commandTemplate } from './builtins.ts'
import { buildPrompt, mergeCommands, parseCommand, targetIds, targetLabels, type AiCommand, type CommandTarget } from './commands.ts'
import { applyEdits, commandKeys, describeError, pruneEdits, rangesOverlap, realizeIds, staleKeys } from './edits.ts'
import { rootsOf, runAiCommand, type LeanMsg } from './runCommand.ts'
import { notifyAway } from './notify.ts'
import { derivedOf, errorsOf, provedGroups, usedOf } from './leanResult.ts'
import { aiEntries, emptyAiSettings, firstAi, type AiEntry, type AiSettings, type FoundAi } from './ai.ts'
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
  type RunningState,
  render,
  setRelation,
  statusKey,
  zoomIn,
  zoomOut,
  targetSentenceIds,
  whenNotComposing,
} from './editor/index.ts'

const DEBOUNCE_MS = 400

/** 長い本文を max 文字で切る */
const short = (t: string, max: number) => (t.length > max ? t.slice(0, max) + '…' : t)

/** AI のコマンドの実行（ADR 0041） */
interface Job {
  id: number
  /** コマンドの題（上の印に出す） */
  name: string
  /** 対象の最初の文の本文の頭（上の印に出す） */
  where: string
  /** 頼んだ文書 */
  path: string
  /** 対象の文。null は文書全体 */
  range: string[] | null
  /** 頼んだときの文書（待っている間は頼んだ時点、動き出したら動き出した時点） */
  snapshot: Outline
  result: ResultState
  /** 範囲の重なるコマンドが終わるのを待っている（ADR 0043）。動き出すときに使うもの */
  waiting?: { cmd: AiCommand; target: CommandTarget; use: AiEntry; cursor: string[] }
}

/** 実行中か待っている（範囲を押さえている）コマンド */
const active = (j: Job) => j.result.busy || !!j.waiting

export default function App() {
  const lean = useRef(new LeanClient())
  const path = useRef('')
  const lastText = useRef('')
  const version = useRef(1)
  const timer = useRef<number | undefined>(undefined)
  const [status, setStatus] = useState('起動中…')
  const [problems, setProblems] = useState<string[]>([])
  const [diags, setDiags] = useState<Diagnostic[]>([])
  const [, setTick] = useState(0)
  const [showLean, setShowLean] = useState(false)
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
  const lastDoc = useRef<DocJson | null>(null)
  const diagsRef = useRef<Diagnostic[]>([])
  const searchOpen = useRef(false)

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

  // 実行中の範囲を行に示し、書き換えられないようにする。範囲の根の行末に、実行中か結果があるかを出す（ADR 0041・0042）
  useEffect(() => {
    store.locked = new Map()
    const st: RunningState = { lines: {}, labels: [] }
    for (const j of jobs) {
      if (j.path !== path.current) continue
      const root = j.range ? (rootsOf(j.snapshot, j.range)[0] ?? j.range[0]) : '*'
      if (j.waiting) st.labels.push({ id: root, job: j.id, busy: true, text: `⏳ ${j.name} を待っている` })
      else if (j.result.busy) {
        for (const id of j.range ?? ['*']) {
          st.lines[id] ??= j.name
          if (!store.locked.has(id)) store.locked.set(id, j.name)
        }
        st.labels.push({ id: root, job: j.id, busy: true, text: `⟳ ${j.name} を実行中` })
      } else if (!j.result.applied) {
        const n = j.result.edits?.length
        st.labels.push({ id: root, job: j.id, busy: false, text: `✓ ${j.name}：${n ? `案 ${n} 件を見る` : '結果を見る'}` })
      }
    }
    store.onRefuse = setStatus
    runningActions.open = setOpenJob
    if (!editor) return
    whenNotComposing(editor, () => editor.view.dispatch(editor.state.tr.setMeta(runningKey, st)))
  }, [editor, jobs])

  /** Lean の結果を画面に反映する */
  const applyDoc = useCallback(
    (doc: DocJson, ds: Diagnostic[]) => {
      lastDoc.current = doc
      setProblems(doc.problems)
      if (!editor) return
      const errors = errorsOf(doc, ds)
      setExtraErrors(errors.extra)
      whenNotComposing(editor, () => {
        store.setDerived(derivedOf(doc))
        editor.view.dispatch(
          editor.state.tr
            .setMeta(statusKey, errors.sentences)
            .setMeta(provedKey, { done: provedGroups(doc), established: [...establishedOf(doc)], used: Object.fromEntries(usedOf(doc)) }),
        )
      })
    },
    [editor],
  )

  /** 文書を正本（Lean ファイル）に書き、Lean に確かめさせる */
  const sync = useCallback(async () => {
    if (!path.current) return
    // ⌘X で外したまま置いていない文は書かない。書くと、閉じて開き直したときに親のない文（根）として出る
    const cut = store.clip?.mode === 'move' ? new Set(store.clip.ids) : null
    const text = outlineToLean(cut ? dropUnshown(store.outline, cut, []) : store.outline)
    if (text === lastText.current) return
    lastText.current = text
    const v = ++version.current
    const t0 = performance.now()
    setStatus('確かめ中…')
    await invoke('write_file', { path: path.current, content: text })
    lean.current.change(text, v)
    await lean.current.waitDone(v)
    if (v !== version.current) return // もっと新しい版がある
    const doc = await lean.current.getDoc()
    if (v !== version.current) return
    applyDoc(doc, diagsRef.current)
    setStatus(`✓ ${Math.round(performance.now() - t0)} ms`)
  }, [applyDoc])

  // 文書が変わったら、画面を更新し、少し待って Lean に確かめさせる
  useEffect(() => {
    if (!editor) return
    store.renderer = (hint) => render(editor, hint)
    store.locator = () => hintHere(editor)
    return store.subscribe(() => {
      setTick((t) => t + 1)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => sync(), DEBOUNCE_MS)
    })
  }, [editor, sync])

  useEffect(() => {
    lean.current.onDiagnostics = (d) => {
      diagsRef.current = d
      setDiags(d)
      // 診断は確かめ終わりの後に届くこともあるので、届くたびに文への表示を更新する
      if (lastDoc.current) applyDoc(lastDoc.current, d)
    }
  }, [applyDoc])

  // 窓全体のキー：⌘⇧P・F1 でコマンド、⌘P で文書を開く（ADR 0022）、⌘F・⌘G で検索、⌘, で設定、Esc で欄を閉じる。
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
  }, [editor])

  // Esc を画面の中で使い切る。止めないと、macOS の全画面表示で Esc がウィンドウに届き、全画面が解除される
  // （欄を閉じた Esc でも）。ほかの処理が済んだ後（泡立ちの最後）に止める。変換中の Esc は IME に任せる
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) e.preventDefault()
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [])

  // ---- ワークスペースと文書（ADR 0018） ----

  /** ワークスペース（文書を探すフォルダ）と、その中の文書 */
  const [workspace, setWorkspace] = useState('')
  const [docs, setDocs] = useState<string[]>([])

  const refreshDocs = useCallback(async (dir: string) => {
    try {
      setDocs(await invoke('list_docs', { dir }))
    } catch (e) {
      setDocs([])
      setStatus(`エラー：${String(e)}`)
    }
  }, [])

  // 外で足した・消した文書を一覧に出す：アプリに戻ってきたときに読み直す
  useEffect(() => {
    if (!workspace) return
    const onFocus = () => void refreshDocs(workspace)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [workspace, refreshDocs])

  /** 文書を開く。開いている文書の書きかけは先に保存する */
  const openDoc = useCallback(
    async (p: string) => {
      try {
        clearTimeout(timer.current)
        if (path.current && path.current !== p) await sync()
        const text: string = await invoke('read_file', { path: p })
        path.current = p
        remember('doc', p)
        lastText.current = text
        lastDoc.current = null
        diagsRef.current = []
        setDiags([])
        setProblems([])
        setExtraErrors({})
        const t0 = performance.now()
        setStatus('確かめ中…')
        const v = ++version.current
        await lean.current.openDoc(p, text, v)
        await lean.current.waitDone(v)
        const doc = await lean.current.getDoc()
        if (path.current !== p) return
        store.load(outlineFromLean(text, doc), derivedOf(doc))
        applyDoc(doc, diagsRef.current)
        setStatus(`✓ ${Math.round(performance.now() - t0)} ms`)
      } catch (e) {
        setStatus(`エラー：${typeof e === 'string' ? e : JSON.stringify(e)}`)
      }
    },
    [applyDoc, sync],
  )

  /** ワークスペースを選ぶ。前に開いていた文書がその中にあれば開き、なければ最初の文書を開く */
  const openWorkspace = useCallback(
    async (dir: string, doc?: string) => {
      setWorkspace(dir)
      remember('workspace', dir)
      let list: string[] = []
      try {
        list = await invoke('list_docs', { dir })
      } catch (e) {
        setStatus(`エラー：${String(e)}`)
      }
      setDocs(list)
      const target = doc && list.includes(doc) ? doc : list[0]
      if (target) await openDoc(target)
      else setStatus('このフォルダには Leanings の文書（import Leanings を含む .lean）がない。「新しい文書」で作れる')
    },
    [openDoc],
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
      const def: string = await invoke('default_doc_path')
      const ws = recall('workspace') ?? def.slice(0, def.lastIndexOf('/'))
      await openWorkspace(ws, recall('doc') ?? def)
    })()
  }, [editor, openWorkspace])

  const chooseWorkspace = async () => {
    const dir = await openDialog({ directory: true, defaultPath: workspace || undefined, title: 'ワークスペース（フォルダ）を選ぶ' })
    if (typeof dir === 'string') await openWorkspace(dir)
  }

  const newDoc = async () => {
    let p = await saveDialog({
      defaultPath: workspace ? `${workspace}/Untitled.lean` : undefined,
      filters: [{ name: 'Lean', extensions: ['lean'] }],
      title: '新しい文書',
    })
    if (!p) return
    if (!p.endsWith('.lean')) p += '.lean'
    try {
      await invoke('create_doc', { path: p })
    } catch (e) {
      // もうあれば、それを開く
      if (!String(e).startsWith('もうある')) return setStatus(`エラー：${String(e)}`)
    }
    await refreshDocs(workspace)
    await openDoc(p)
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
  const sentenceItems = (): PaletteItem[] =>
    o.sentences
      .filter((s) => s.text.trim())
      .map((s) => {
        const up = store.ancestry(s.id) ?? []
        const t = label(s.id)
        return {
          key: `sentence:${s.id}`,
          title: t,
          match: t,
          detail: up.length ? up.map((a) => short(label(a), 12)).join(' › ') : '文',
          run: () => store.jump({ id: s.id, end: true }),
        }
      })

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
      setStatus(`エラー：${String(e)}`)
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
    if (!workspace) return setStatus('ワークスペースを開いていない')
    try {
      const p: string = await invoke('create_command', { dir: workspace, name, text })
      await loadCommands(workspace)
      await invoke('open_path', { path: p })
      setStatus(`コマンド：${p}（書き換えたら、設定の「読み直す」かパレットを開き直す）`)
    } catch (e) {
      setStatus(`エラー：${String(e)}`)
    }
  }

  /** AI のコマンドを動かす。書きかけを正本に書いてから、文書と今の Lean のエラーを渡す。ai を省くと優先順位の最初 */
  const runCommand = (cmd: AiCommand, target: CommandTarget, ai?: AiEntry) => {
    const p = path.current
    if (!p || !editor) return
    const use = ai ?? firstAi(ais)
    if (!use) {
      setSettings('ai')
      return setStatus('使える AI がない。設定（⌘,）の AI で確かめる')
    }
    const cursor = targetSentenceIds(editor)
    const ids = targetIds(target, cursor, store.outline, store.derived)
    if (!ids.length) return setStatus('文にカーソルがない')
    const range = ids
    const id = ++jobSeq.current
    // 上の印に、対象の最初の文を添える（同じコマンドを並べて動かしても見分けられるように）
    const head = (labelOf(store.outline, ids[0]) ?? '').slice(0, 12) || '空の文'
    const title = `${cmd.title}：${baseName(p)}（${targetLabels[target]}${ids.length ? ` ${ids.length} 文` : ''}・${use.name}）`
    // 範囲の重なるコマンドが実行中か待っていれば、待ち行列に入れる（ADR 0043）。終わったら順に動き出す
    const clash = jobsRef.current.find((j) => j.path === p && active(j) && rangesOverlap(j.range, range))
    const job: Job = { id, name: cmd.title, where: head, path: p, range, snapshot: store.outline, result: { title, text: '', busy: false }, waiting: { cmd, target, use, cursor } }
    jobsRef.current = [...jobsRef.current, job]
    setJobs((js) => [...js, job])
    setStatus(clash ? `「${clash.name}」と範囲が重なるので、終わったら動かす` : '')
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
      return setStatus(`「${cmd.title}」の対象の文がなくなったので、やめた`)
    }
    const range = ids
    const source = outlineToLean(o)
    const srcKeys = commandKeys(source)
    // 今の Lean のエラー（正本を書いた版の診断）
    const nowErrors =
      source === lastText.current
        ? diagsRef.current.filter((d) => d.severity === 1).map((d) => describeError(srcKeys, { line: d.range.start.line, message: d.message }))
        : []
    const title = job.result.title
    const id = job.id
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, waiting: undefined, range, snapshot: o, result: { title, text: '', busy: true } } : j)))
    await runAiCommand(cmd, o, source, buildPrompt(cmd, o, p, source, ids, nowErrors), title, use.name, {
      ask: (prompt) => invoke('ai_run', { provider: { id: use.id, command: use.command ?? null }, prompt, path: p }),
      leanCheck: (text) => invoke<LeanMsg[]>('lean_check', { path: p, text }),
      show: (r) => updateJob(id, () => r),
      patch: (f) => updateJob(id, f),
      label: (id) => labelOf(o, id) || id,
    }, ids)
    // 最後の結果が描かれてから読む
    await new Promise((r) => setTimeout(r, 0))
    const done = jobsRef.current.find((j) => j.id === id)
    if (!done) return
    if (openJobRef.current !== id) setStatus(`「${cmd.title}」が終わった（行末か上の印から結果を開く）`)
    // アプリを見ていなければ OS の通知で知らせる（ADR 0044）
    const n = done.result.edits?.length
    void notifyAway(`${cmd.title}が終わった`, `${job.where}（${baseName(p)}）：${n ? `案 ${n} 件` : done.result.text.startsWith('エラー') ? 'エラー' : '結果あり'}`)
  }
  const startJobRef = useRef(startJob)
  startJobRef.current = startJob
  /** 動き出したコマンド（同じものを二度動かさない） */
  const startedJobs = useRef(new Set<number>())
  // 待っているコマンドのうち、前に頼んだ実行中・待っているものと範囲が重ならないものを、頼んだ順に動かす（ADR 0043）
  useEffect(() => {
    jobs.forEach((j, i) => {
      if (!j.waiting || startedJobs.current.has(j.id) || j.path !== path.current) return
      if (jobs.slice(0, i).some((x) => x.path === j.path && active(x) && rangesOverlap(x.range, j.range))) return
      startedJobs.current.add(j.id)
      void startJobRef.current(j)
    })
  }, [jobs])


  /** 選んだ書き換え案を入れる（1回の取り消しで戻る） */
  const applyChosen = () => {
    const job = jobs.find((j) => j.id === openJob)
    if (!job?.result.edits || !editor) return
    if (job.path !== path.current) return setStatus('頼んだ文書を開いていない')
    const o = store.outline
    // 頼んだ後に変わった文への案は入れない（ADR 0041）。ほかのコマンドの実行中の範囲の文への案も入れない（ADR 0042）
    const stale = staleKeys(job.snapshot, o, job.result.edits.filter((e) => e.accept).map((e) => e.edit))
    const busyIn = (id: string) => store.locked.has(id) || store.locked.has('*')
    const rows = job.result.edits.map((e) =>
      stale.has(e.key)
        ? { ...e, status: 'unknown' as const, accept: false, errors: '頼んだ後に文が変わったので入れない' }
        : e.accept && busyIn(e.edit.id)
          ? { ...e, status: 'unknown' as const, accept: false, errors: `「${store.locked.get(e.edit.id) ?? store.locked.get('*')}」の実行中の範囲なので入れない` }
          : e,
    )
    const chosen = rows.filter((e) => e.accept && e.status !== 'unknown').map((e) => e.edit)
    // 選ばなかった新しい文を指す関係を外し（ADR 0040）、新しい文の仮の ID（new_1 など）を本当の ID に替えて入れる（ADR 0031）
    const done = chosen.length > 0 && store.commit(applyEdits(o, realizeIds(o, pruneEdits(o, chosen))), { hint: hintHere(editor) })
    updateJob(job.id, (r) => ({ ...r, edits: rows, applied: done || r.applied }))
    if (stale.size) setStatus(`頼んだ後に変わった文への案 ${stale.size} 件は入れなかった`)
  }

  // ---- コマンドパレット（ADR 0022） ----

  /** コマンドの題（対象が複数ならパレットに対象ごとに出す） */
  const commandTitle = (c: AiCommand, t: CommandTarget) => (c.targets.length > 1 ? `${c.title}（${targetLabels[t]}）` : c.title)
  const commandEntries = aiCommands.flatMap((c) => c.targets.map((t) => ({ c, t })))
  const showPick = (placeholder: string, items: PaletteItem[]) => {
    setPick({ placeholder, items })
    setPalette('pick')
  }
  const pickAi = (c: AiCommand, t: CommandTarget) =>
    showPick(
      `どの AI で：${commandTitle(c, t)}`,
      ais.map((a) => ({
        key: a.id,
        title: a.name,
        detail: a.detail,
        disabled: a.available ? undefined : '見つからない',
        run: () => void runCommand(c, t, a),
      })),
    )
  const noDoc = path.current ? undefined : '文書を開いていない'

  const commands: Command[] = [
    { id: 'docs.open', title: '文書を開く…', keys: '⌘P', run: () => setPalette('docs') },
    { id: 'docs.new', title: '新しい文書…', run: () => void newDoc() },
    { id: 'workspace.open', title: 'ワークスペース（フォルダ）を開く…', run: () => void chooseWorkspace() },
    { id: 'docs.refresh', title: '文書の一覧を読み直す', run: () => workspace && void refreshDocs(workspace) },
    { id: 'lean.reload', title: 'Lean で確かめ直す（文書を読み直す）', disabled: noDoc, run: () => void openDoc(path.current) },
    ...commandEntries.map(({ c, t }) => ({
      id: `ai:${c.id}:${t}`,
      title: `${commandTitle(c, t)}（AI）`,
      detail: [firstAi(ais)?.name, c.builtin ? undefined : baseName(c.id)].filter(Boolean).join('　'),
      disabled: c.error ?? noDoc,
      run: () => void runCommand(c, t),
    })),
    {
      id: 'ai.runWith',
      title: 'AI を選んでコマンドを実行…',
      disabled: noDoc,
      run: () =>
        showPick(
          'どのコマンドを',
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
      title: '実行中・待っている AI のコマンドをやめる…',
      disabled: jobs.some(active) ? undefined : '実行中のものがない',
      run: () =>
        showPick(
          'どれをやめるか（結果を捨て、範囲を書き換えられるようにする）',
          jobs
            .filter(active)
            .map((j) => ({ key: `${j.id}`, title: `${j.waiting ? '⏳' : '⟳'} ${j.name}・${j.where}`, detail: baseName(j.path), run: () => cancelJob(j.id) })),
        ),
    },
    { id: 'ai.commands', title: 'AI のコマンドの設定…', run: () => openSettings('commands') },
    {
      id: 'ai.settings',
      title: 'AI の設定（使う AI と優先順位）…',
      run: () => {
        setSettings('ai')
        void detectAi()
      },
    },
    { id: 'settings.open', title: '設定を開く…', keys: '⌘,', run: () => openSettings() },
    {
      id: 'sentence.claim',
      title: sel?.claimed ? '主張をやめる' : '主張する',
      keys: '⌘Enter',
      disabled: sel ? undefined : '文にカーソルがない',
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
        title: '証明に不要な前提を組から外す',
        disabled: target ? undefined : 'カーソルの文（または親）の組に、証明に不要な前提がない',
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
        ['premise', '前提', '⌥1'],
        ['+', '裏付け', '⌥2'],
        ['∋', '例示', '⌥3'],
        ['-', '反証', '⌥4'],
        ['∖', '限定', '⌥5'],
        ['•', 'その他', '⌥6'],
      ] as const
    ).map(([kind, name, keys]) => ({
      id: `sentence.rel.${kind}`,
      title: `親との関係を「${name}」にする（選んだ行すべて）`,
      keys,
      disabled: editor ? undefined : '文書がない',
      run: () => {
        if (editor) setRelation(editor, kind)
        backToEditor()
      },
    })),
    ...([true, false] as const).map((show) => ({
      id: `view.supports.${show ? 'show' : 'fold'}`,
      title: show ? '前提と裏付けをすべて出す' : '前提と裏付けをすべて畳む',
      disabled: editor ? undefined : '文書がない',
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
      title: 'カーソルの文にズームする',
      keys: '⌘.',
      disabled: cur ? undefined : '文にカーソルがない',
      run: () => {
        if (editor) zoomIn(editor)
        backToEditor()
      },
    },
    {
      id: 'view.zoomOut',
      title: 'ズームを1段戻す',
      keys: '⌘⇧.',
      disabled: store.focus ? undefined : 'ズームしていない',
      run: () => {
        zoomOut(editor ?? undefined)
        backToEditor()
      },
    },
    ...([-1, 1] as const).map((dir) => ({
      id: dir < 0 ? 'nav.back' : 'nav.forward',
      title: dir < 0 ? '移動の履歴を戻る' : '移動の履歴を進む',
      keys: dir < 0 ? '⌃-' : '⌃⇧-',
      disabled: (dir < 0 ? store.canGoBack() : store.canGoForward()) ? undefined : '履歴がない',
      run: () => {
        if (editor) pullTexts(editor)
        store.travel(dir)
        backToEditor()
      },
    })),
    {
      id: 'view.zoomTop',
      title: 'ズームをやめる（文書全体を見る）',
      disabled: store.focus ? undefined : 'ズームしていない',
      run: () => {
        zoomTo(null)
        backToEditor()
      },
    },
    { id: 'view.lean', title: showLean ? 'Lean のソースを隠す' : 'Lean のソースを見る', run: () => setShowLean((s) => !s) },
  ]
  const docItems: PaletteItem[] = docs.map((d) => {
    const rel = relativeTo(workspace, d)
    return { key: d, title: baseName(d), detail: rel === baseName(d) ? undefined : rel, run: () => void openDoc(d) }
  })
  // ⌘P では今の文書の文も探せる（ADR 0038）。説明に祖先を出すが、探すのは本文だけ
  if (palette === 'docs') docItems.push(...sentenceItems())

  const otherDiags = diags.filter((d) => d.severity === 1)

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
            docCount: docs.length,
            onOpen: () => void chooseWorkspace(),
            onRefresh: () => workspace && void refreshDocs(workspace),
          }}
          commands={{
            commands: aiCommands,
            workspace,
            onNew: () => void writeCommand('new-command', commandTemplate),
            onCustomize: (c) => void writeCommand(c.name, c.source),
            onOpen: (c) => void invoke('open_path', { path: c.id }).catch((e) => setStatus(`エラー：${String(e)}`)),
            onReload: () => void loadCommands(workspace),
          }}
        />
      )}
      {report && openJob != null && (
        <Result
          result={report}
          onChange={(r) => updateJob(openJob, () => r)}
          onApply={applyChosen}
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
        <button className="ws" onClick={chooseWorkspace} title={`ワークスペース：${workspace}（押すと切り替える）`}>
          {baseName(workspace) || 'ワークスペース'} ▾
        </button>
        <select
          className="docs"
          value={path.current}
          title="文書（⌘P で探す）"
          onFocus={() => workspace && refreshDocs(workspace)}
          onChange={(e) => openDoc(e.target.value)}
        >
          {!docs.includes(path.current) && path.current && <option value={path.current}>{baseName(path.current)}</option>}
          {docs.map((d) => (
            <option key={d} value={d}>
              {relativeTo(workspace, d)}
            </option>
          ))}
        </select>
        <button className="ws icon" onClick={newDoc} title="新しい文書" aria-label="新しい文書">
          ＋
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
              if (root && j.path === path.current) store.jump({ id: root, end: true })
            }}
            title={active(j) ? `${j.result.title}（${j.waiting ? '待っている' : '実行中'}。押すと範囲へ）` : `${j.result.title}（押すと結果を開く）`}
          >
            {j.waiting ? '⏳ ' : j.result.busy ? '⟳ ' : '✓ '}
            {j.name.replace(/（.*?）$/, '')}・{j.where}
            {!j.result.busy && j.result.edits?.length && !j.result.applied ? `：案 ${j.result.edits.length}` : ''}
          </button>
        ))}
        <span className="status" title={status}>
          {status}
        </span>
        <button className="ws icon" onClick={() => openSettings()} title="設定（⌘,）" aria-label="設定">
          ⚙
        </button>
      </header>
      <main>
        <div className="editor-col">
          {search.bar}
          {store.focus && (
            <nav className="crumbs" aria-label="ズームしている場所">
              <button className="link" {...pressNow(() => zoomTo(null))} title="文書全体（⌘⇧. で1段戻る）">
                {baseName(path.current) || '全体'}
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
          <div className={`editor-wrap${store.focus ? ' zoomed' : ''}`}>
            <EditorContent editor={editor} className="editor" />
          </div>
        </div>
        <aside>
          <section>
            <h3>選択中の文</h3>
            {editor && cur && sel ? (
              <SentencePanel
                editor={editor}
                cur={cur}
                sel={sel}
                outline={o}
                doc={lastDoc.current}
                extraErrors={extraErrors}
                backToEditor={backToEditor}
              />
            ) : (
              <div className="muted">文にカーソルを置く</div>
            )}
          </section>
          <section>
            <h3>問題</h3>
            {problems.length === 0 && otherDiags.length === 0 && store.layout.warnings.length === 0 && (
              <div className="muted">なし</div>
            )}
            {store.layout.warnings.map((w, i) => (
              <div key={`w${i}`} className="problem warning">
                {w}
              </div>
            ))}
            {problems.map((p, i) => (
              <div key={i} className="problem">
                {p}
              </div>
            ))}
            {otherDiags.map((d, i) => (
              <div key={i} className="problem">
                {d.range.start.line + 1} 行目：{d.message}
              </div>
            ))}
          </section>
          <section>
            <h3>
              <button className="link" onClick={() => setShowLean((s) => !s)}>
                {showLean ? '▾' : '▸'} Lean のソース
              </button>
            </h3>
            {showLean && <pre className="lean">{lastText.current}</pre>}
          </section>
        </aside>
      </main>
    </div>
  )
}
