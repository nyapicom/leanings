// 画面全体：上の欄、エディタ、右の欄と、各フック（ワークスペース・AI・付けもの）の組み立て。
// ヘッダ・バナー・空状態・問題一覧・コマンド定義は ./app/ に分割している。
import { T } from './i18n/index.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { homeOf } from './workspace.ts'
import { get, update, type Placement } from './ops.ts'
import { store } from './store.ts'
import { Palette, type Command, type PaletteItem } from './Palette.tsx'
import { Settings, type SettingsSection, type UpdateInfo } from './Settings.tsx'
import { Result } from './Result.tsx'
import { SentencePanel } from './SentencePanel.tsx'
import { ReferencePane } from './ReferencePane.tsx'
import {
  clampSplitRatio,
  DEFAULT_SPLIT_RATIO,
  emptyRefPane,
  reconcileRefPane,
  toggleSetKey,
  zoomRefPane,
  type RefPaneState,
} from './splitPane.ts'
import { LeanSourceView } from './LeanSourceView.tsx'
import { buildChipLabelMap, buildFormalMap, buildLabelMap } from './leanDisplay.ts'
import { useSearch } from './SearchBar.tsx'
import { commandTemplate } from './builtins.ts'
import { baseName, isErrorStatus, isIme, recall, relativeTo, remember } from './util.ts'
import {
  basisActions,
  currentOcc,
  extensions,
  hintHere,
  initialContent,
  labelOf,
  placeAt,
  placements,
  pullTexts,
  unplaceable,
} from './editor/index.ts'
import { addPremiseToGroup, removeDirectPremise } from './paletteTree.ts'
import { STEP_PENALTY, ranker, recordPick } from './rank.ts'
import { argumentSteps } from './foundation.ts'
import { alignMarks } from './editor/marks.ts'
import { useAttachments } from './hooks/useAttachments.ts'
import { useWorkspace } from './hooks/useWorkspace.ts'
import { isJobActive, useAiJobs } from './hooks/useAiJobs.ts'
import { AppHeader } from './app/AppHeader.tsx'
import { AppBanners } from './app/AppBanners.tsx'
import { WorkspaceEmptyState } from './app/WorkspaceEmptyState.tsx'
import { ProblemsSection } from './app/ProblemsSection.tsx'
import { buildCommands } from './app/buildCommands.ts'
import { startHorizontalDrag } from './app/dragResize.ts'

/** 長い本文を max 文字で切る */
const short = (t: string, max: number) => (t.length > max ? t.slice(0, max) + '…' : t)

const DEFAULT_PANEL_WIDTH = 340
const clampPanelWidth = (w: number) => Math.max(260, Math.min(760, Math.round(w)))

export default function App() {
  const [status, setStatus] = useState(T.app.starting)
  const [, setTick] = useState(0)
  const bumpTick = useCallback(() => setTick((t) => t + 1), [])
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
  // 2 ペイン分割（参照ペイン。ADR 0124）
  const [splitOpen, setSplitOpenState] = useState(() => recall('split') === 'open')
  const setSplitOpen = useCallback((f: (open: boolean) => boolean) => {
    setSplitOpenState((o) => {
      const n = f(o)
      remember('split', n ? 'open' : 'closed')
      return n
    })
  }, [])
  const [splitRatio, setSplitRatio] = useState(() => {
    const raw = recall('splitRatio')
    return raw ? clampSplitRatio(Number(raw)) : DEFAULT_SPLIT_RATIO
  })
  // 右パネルの幅リサイズ（ADR 0134）
  const [panelWidth, setPanelWidth] = useState(() => {
    const raw = Number(recall('panelWidth'))
    return Number.isFinite(raw) && raw > 0 ? clampPanelWidth(raw) : DEFAULT_PANEL_WIDTH
  })
  // Lean 表示の「本文チップ / 生 ID」トグルをアプリ全体で共有（ADR 0122・0134）
  const [leanReadable, setLeanReadable] = useState(() => recall('leanReadable') !== 'raw')
  const toggleLeanReadable = useCallback(() => {
    setLeanReadable((v) => {
      const next = !v
      remember('leanReadable', next ? 'chips' : 'raw')
      return next
    })
  }, [])
  const [refPane, setRefPane] = useState<RefPaneState>(emptyRefPane)
  const panesRef = useRef<HTMLDivElement | null>(null)
  /** コマンドパレット（ADR 0022） */
  const [palette, setPalette] = useState<'commands' | 'docs' | 'pick' | null>(null)
  const [pick, setPick] = useState<{ placeholder: string; items: PaletteItem[] }>()
  const showPick = useCallback((placeholder: string, items: PaletteItem[]) => {
    setPick({ placeholder, items })
    setPalette('pick')
  }, [])
  /** 設定の画面（ADR 0025）。null は閉じている */
  const [settings, setSettings] = useState<SettingsSection | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  /** 新バージョンの確認（ADR 0145）。起動時は無音で確認し、閉じた版は覚える */
  const [appVersion, setAppVersion] = useState('')
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [updateChecking, setUpdateChecking] = useState(false)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [dismissedUpdate, setDismissedUpdate] = useState(() => recall('dismissedUpdate') ?? '')
  const checkForUpdates = useCallback(async (silent = false) => {
    setUpdateChecking(true)
    if (!silent) setUpdateError(null)
    try {
      const info = await invoke<UpdateInfo>('check_update')
      setAppVersion(info.current)
      setUpdateInfo(info)
      setUpdateError(null)
    } catch (e) {
      if (!silent) setUpdateError(String(e))
    } finally {
      setUpdateChecking(false)
    }
  }, [])
  const openExternalUrl = useCallback((url: string) => {
    void invoke('open_url', { url }).catch((e) => setStatus(T.common.error(String(e))))
  }, [])
  useEffect(() => {
    void invoke<string>('app_version').then(setAppVersion).catch(() => {})
    void checkForUpdates(true)
  }, [checkForUpdates])
  const searchOpen = useRef(false)
  const lastSelSig = useRef('')

  // 行頭の記号の縦位置を、使っている書体で測って合わせる（ADR 0086）
  useEffect(() => {
    alignMarks()
    void document.fonts.ready.then(alignMarks)
  }, [])

  const editor = useEditor({
    extensions,
    content: initialContent,
    onUpdate: ({ editor, transaction }) => {
      if (!store.rendering) pullTexts(editor, transaction)
      if (searchOpen.current) setTick((t) => t + 1)
    },
    onSelectionUpdate: ({ editor }) => {
      const c = currentOcc(editor)
      const sig = `${c?.key ?? ''}|${c?.id ?? ''}|${c?.parent ?? ''}|${c?.rel.kind ?? ''}|${editor.state.selection.empty ? 0 : 1}`
      if (sig === lastSelSig.current) return
      lastSelSig.current = sig
      setTick((t) => t + 1)
    },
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

  /** 検索・置換（⌘F・⌥⌘F。ADR 0024・0121） */
  const search = useSearch(editor, backToEditor, {
    onOpenPanel: () => setPanelOpen(() => true),
    onStatus: setStatus,
  })
  searchOpen.current = search.isOpen
  const searchRef = useRef(search)
  searchRef.current = search

  const aiBusyRef = useRef(false)
  const ws = useWorkspace({ editor, setStatus, onTick: bumpTick, showPick, aiBusyRef })
  const { views, writeView } = useAttachments(editor, ws.workspace, ws.workspaceRef, setStatus)
  const ai = useAiJobs({
    editor,
    workspace: ws.workspace,
    workspaceRef: ws.workspaceRef,
    lakeRoot: ws.lakeRoot,
    mathlibRef: ws.mathlibRef,
    setMathlib: ws.setMathlib,
    lastTexts: ws.lastTexts,
    fileDiags: ws.fileDiags,
    timer: ws.timer,
    sync: ws.sync,
    openWorkspace: ws.openWorkspace,
    confirmFormal: ws.confirmFormal,
    setStatus,
    setSettings,
    setPanelOpen,
  })
  const hasActiveAi = ai.jobs.some(isJobActive)
  aiBusyRef.current = hasActiveAi
  // AI 実行中で保留されていた外部変更は、AI が終わったら自動で再確認して取り込む（ADR 0125）
  useEffect(() => {
    if (!hasActiveAi && ws.externalPending?.reason === 'ai') {
      void ws.checkExternalChanges([])
    }
  }, [hasActiveAi, ws.externalPending, ws.checkExternalChanges])

  /** 設定を開く（⌘,・メニュー・上のボタン・パレット） */
  const openSettings = (section: SettingsSection = 'ai') => {
    if (editor) pullTexts(editor)
    setSettings((x) => x ?? section)
    void ai.detectAi()
    void ai.loadCommands(ws.workspace)
  }
  const openSettingsRef = useRef(openSettings)
  openSettingsRef.current = openSettings

  const workspaceKeysRef = useRef({ open: ws.chooseWorkspace, create: ws.newWorkspace })
  workspaceKeysRef.current = { open: ws.chooseWorkspace, create: ws.newWorkspace }

  // アプリのメニューの「設定…」（ADR 0025）
  useEffect(() => {
    let off: (() => void) | undefined
    let gone = false
    listen('open-settings', () => openSettingsRef.current()).then(
      (f) => (gone ? f() : (off = f)),
      () => {},
    )
    return () => {
      gone = true
      off?.()
    }
  }, [])

  const cur = editor ? currentOcc(editor) : null
  const o = store.outline
  const sel = cur ? get(o, cur.id) : undefined
  const label = (id: string) => labelOf(o, id) || id

  // ワークスペースが変わったら参照ペインのズームをリセットし、文が消えたら追従する（ADR 0124）
  useEffect(() => {
    setRefPane(emptyRefPane())
  }, [ws.workspace])
  useEffect(() => {
    setRefPane((prev) => reconcileRefPane(prev, o))
  }, [o])

  /** 参照ペインで指定の文を開く（閉じていれば開く） */
  const openInSplit = (id: string | null) => {
    setRefPane((prev) => zoomRefPane(prev, id, store.outline))
    setSplitOpen(() => true)
  }

  /** パレットから参照ペインのズーム先を選ぶ */
  const pickSplitFocus = () => {
    if (editor) pullTexts(editor)
    showPick(T.split.pickPlaceholder, [
      {
        key: 'split:all',
        title: baseName(ws.workspace) || T.app.whole,
        detail: T.split.showAll,
        run: () => {
          openInSplit(null)
          backToEditor()
        },
      },
      ...sentenceItems().map((it) => ({
        ...it,
        run: () => {
          const sid = it.sentenceId!
          recordPick(sid)
          openInSplit(sid)
          backToEditor()
        },
      })),
    ])
  }

  /** メインペインと参照ペインのズーム先を入れ替える */
  const swapSplitFocus = () => {
    if (editor) pullTexts(editor)
    const mainFocus = store.focus
    const refFocus = refPane.focus
    setRefPane((prev) => zoomRefPane(prev, mainFocus, store.outline))
    zoomTo(refFocus)
    backToEditor()
  }

  /** 参照ペインからメインペインのカーソル位置へ [[リンク]] を挿入する */
  const insertLinkFromSplit = (targetId: string) => {
    if (!editor) return
    editor
      .chain()
      .focus()
      .insertContent({ type: 'leanLink', attrs: { target: targetId, alias: null, label: label(targetId) } })
      .run()
    pullTexts(editor)
    setStatus(T.app.insertedLink(short(label(targetId), 20)))
  }

  /** 参照ペインからメイン選択文へ直接の前提を追加する */
  const addPremiseFromSplit = (premiseId: string) => {
    if (!editor || !sel || sel.id === premiseId) return
    pullTexts(editor)
    if (store.commit(addPremiseToGroup(store.outline, sel.id, premiseId, 0), { hint: hintHere(editor) })) {
      setStatus(T.app.premiseAdded(short(label(premiseId), 20)))
    }
    backToEditor()
  }

  /** 2 ペイン境界のドラッグリサイズ */
  const startSplitResize = (e: React.MouseEvent) => {
    const box = panesRef.current?.getBoundingClientRect()
    if (!box || box.width <= 0) return
    let last = splitRatio
    startHorizontalDrag(e, {
      onMove: (x) => {
        last = clampSplitRatio((x - box.left) / box.width)
        setSplitRatio(last)
      },
      onEnd: () => remember('splitRatio', String(Math.round(last * 1000) / 1000)),
    })
  }

  /** 右パネル左端のドラッグリサイズ（ADR 0134） */
  const startPanelResize = (e: React.MouseEvent) => {
    const startX = e.clientX
    const startW = panelWidth
    let last = startW
    startHorizontalDrag(e, {
      onMove: (x) => {
        last = clampPanelWidth(startW + (startX - x))
        setPanelWidth(last)
      },
      onEnd: () => remember('panelWidth', String(last)),
    })
  }

  const openInSplitRef = useRef<() => void>(() => {})
  openInSplitRef.current = () => {
    if (editor) pullTexts(editor)
    if (cur) openInSplit(cur.id)
    else setSplitOpen((v) => !v)
  }

  /** ズームする文を変える（null で全体。ADR 0038） */
  const zoomTo = (id: string | null) => {
    if (editor) pullTexts(editor)
    const at = cur?.id ?? store.focus
    const i = id ? store.trail.indexOf(id) : -1
    store.setFocus(id, at ? { id: at, end: true } : undefined, i >= 0 ? store.trail.slice(0, i) : undefined)
  }

  /**
   * パンくずのボタン：押した瞬間に動かし、エディタのフォーカスを外さない（WKWebView 対策）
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
    const steps = argumentSteps(o)
    const ancMap = store.ancestryAll()
    return o.sentences
      .filter((s) => s.text.trim())
      .map((s) => {
        const up = ancMap.get(s.id) ?? []
        const t = label(s.id)
        return {
          key: `sentence:${s.id}`,
          sentenceId: s.id,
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

  /** カーソルの文（選んだ行）を、選んだ文の子に移す（move）か、その子に参照を置く（ref。ADR 0078） */
  const placeTo = (at: Placement[], dest: string, mode: 'move' | 'ref') => {
    if (!editor) return
    const ok = placeAt(editor, at, dest, mode)
    setStatus(ok ? (mode === 'move' ? T.app.movedTo : T.app.refPlaced)(short(label(dest), 20)) : T.app.cannotPlace)
    backToEditor()
  }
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
  const pickPlaceRef = useRef(pickPlace)
  pickPlaceRef.current = pickPlace

  /** カーソルのある文の「主張」を切り替える */
  const toggleClaim = () => {
    if (!editor || !cur) return
    pullTexts(editor)
    store.commit(update(store.outline, cur.id, (s) => void (s.claimed = !s.claimed)), { hint: hintHere(editor) })
  }

  /** 前提の欄・パレットから結論へ前提を足す（組が複数なら組を選んでから文を選ぶ） */
  const pickPremiseFor = (conclusionId: string, chosenGroup?: number) => {
    if (!editor) return
    pullTexts(editor)
    const target = get(store.outline, conclusionId)
    if (!target) return
    if (chosenGroup === undefined && target.froms.length > 1) {
      showPick(T.app.pickPremiseGroup, [
        ...target.froms.map((g, i) => ({
          key: `group:${i}`,
          title: T.app.premiseGroupN(i + 1, g.map((id) => short(label(id), 14)).join(T.common.sep)),
          run: () => setTimeout(() => pickPremiseFor(conclusionId, i)),
        })),
        {
          key: 'group:new',
          title: T.app.premiseGroupNew,
          run: () => setTimeout(() => pickPremiseFor(conclusionId, target.froms.length)),
        },
      ])
      return
    }
    const group = chosenGroup ?? 0
    const existing = new Set(target.froms[group] ?? [])
    showPick(
      T.app.pickPremise,
      sentenceItems()
        .filter((it) => {
          const sid = it.sentenceId
          return !!sid && sid !== conclusionId && !existing.has(sid)
        })
        .map((it) => ({
          ...it,
          run: () => {
            const sid = it.sentenceId!
            recordPick(sid)
            if (store.commit(addPremiseToGroup(store.outline, conclusionId, sid, group), { hint: hintHere(editor) })) {
              setStatus(T.app.premiseAdded(short(label(sid), 20)))
            }
            backToEditor()
          },
        })),
    )
  }

  /** 前提の欄から結論の直接の前提を外す */
  const removePremiseFrom = (conclusionId: string, premiseId: string) => {
    if (!editor) return
    pullTexts(editor)
    const next = removeDirectPremise(store.outline, conclusionId, premiseId)
    if (next !== store.outline && store.commit(next, { hint: hintHere(editor) })) {
      setStatus(T.app.premiseRemoved(short(label(premiseId), 20)))
    }
    backToEditor()
  }

  basisActions.add = (conclusionId) => pickPremiseFor(conclusionId)
  basisActions.remove = (conclusionId, premiseId) => removePremiseFrom(conclusionId, premiseId)

  // 窓全体のキー：⌘⇧P・F1 でコマンド、⌘P で文書を開く（ADR 0022）、⌘F・⌘G で検索、⌘, で設定、⌘O・⌘⇧N でワークスペース、Esc で欄を閉じる。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      const take = (f: () => void) => {
        e.preventDefault()
        e.stopPropagation()
        f()
      }
      const openPalette = (m: 'commands' | 'docs') => {
        if (editor) pullTexts(editor)
        setPalette(m)
      }
      if ((mod && e.shiftKey && key === 'p') || e.key === 'F1') take(() => openPalette('commands'))
      else if (mod && !e.shiftKey && !e.altKey && key === 'p') take(() => openPalette('docs'))
      else if (mod && !e.altKey && key === 'f') take(() => searchRef.current.open(false))
      else if (mod && e.altKey && !e.shiftKey && e.code === 'KeyF') take(() => searchRef.current.open(true))
      else if (mod && !e.altKey && key === 'g' && searchRef.current.isOpen) take(() => searchRef.current.step(e.shiftKey ? -1 : 1))
      else if (mod && !e.shiftKey && !e.altKey && e.key === ',') take(() => openSettingsRef.current())
      else if (mod && !e.shiftKey && !e.altKey && key === 'o') take(() => void workspaceKeysRef.current.open())
      else if (mod && e.shiftKey && !e.altKey && key === 'n') take(() => void workspaceKeysRef.current.create())
      else if (mod && e.altKey && !e.shiftKey && e.code === 'KeyB') take(() => setPanelOpen((o) => !o))
      else if (mod && !e.altKey && !e.shiftKey && e.code === 'Backslash') take(() => setSplitOpen((o) => !o))
      else if (mod && !e.altKey && e.shiftKey && e.code === 'Backslash') take(() => openInSplitRef.current())
      else if (mod && e.shiftKey && !e.altKey && (e.code === 'KeyM' || e.code === 'KeyR')) take(() => pickPlaceRef.current(e.code === 'KeyM' ? 'move' : 'ref'))
      else if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Minus')
        take(() => {
          if (editor) pullTexts(editor)
          store.travel(e.shiftKey ? 1 : -1)
        })
      else if (e.key === 'Escape' && !isIme(e)) {
        if (ai.reportRef.current) editor?.commands.focus()
        ai.closeJobRef.current(ai.openJobRef.current)
        if (settingsRef.current) editor?.commands.focus()
        setSettings(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [editor, setPanelOpen, setSplitOpen, ai.reportRef, ai.closeJobRef, ai.openJobRef])

  // Esc を画面の中で使い切る（macOS の全画面表示解除を防ぐ）
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isIme(e)) e.preventDefault()
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [])

  const commands: Command[] =
    palette === 'commands'
      ? buildCommands({
          editor,
          cur,
          sel,
          outline: o,
          workspace: ws.workspace,
          isGuide: ws.isGuide,
          backup: ws.backup,
          mathlib: ws.mathlib,
          lastDoc: ws.lastDoc.current,
          panelOpen,
          splitOpen,
          showLean,
          aiCommands: ai.aiCommands,
          ais: ai.ais,
          firstUse: ai.firstUse,
          jobs: ai.jobs,
          setPalette,
          showPick,
          setPanelOpen,
          setSplitOpen,
          setShowLean,
          setSettings,
          openSettings,
          detectAi: ai.detectAi,
          runAiCommand: ai.runCommand,
          cancelJob: ai.cancelJob,
          chooseWorkspace: ws.chooseWorkspace,
          newWorkspace: ws.newWorkspace,
          openGuide: ws.openGuide,
          openWorkspace: ws.openWorkspace,
          optimizeScopePlacement: ws.optimizeScopePlacement,
          chooseBackup: ws.chooseBackup,
          restoreBackup: ws.restoreBackup,
          toggleMathlib: ws.toggleMathlib,
          addMathlibModule: ws.addMathlibModule,
          removeMathlibModule: ws.removeMathlibModule,
          openInSplit,
          pickSplitFocus,
          swapSplitFocus,
          checkForUpdates,
          pickPlace,
          pickPremiseFor,
          toggleClaim,
          openSearchReplace: () => searchRef.current.open(true),
          zoomTo,
          backToEditor,
        })
      : []
  const docItems: PaletteItem[] = useMemo(() => (palette === 'docs' ? sentenceItems() : []), [palette, o])

  const otherDiags = ws.diags.filter((x) => x.d.severity === 1)
  const diagLabelMap = useMemo(() => buildLabelMap(o), [o])
  const chipLabelMap = useMemo(() => buildChipLabelMap(diagLabelMap), [diagLabelMap])
  const formalMap = useMemo(() => buildFormalMap(o), [o])
  const sourceFile = (cur && homeOf(o, cur.id)) || o.files?.[0]?.path || ''
  const problemCount = ws.problems.length + otherDiags.length + store.layout.warnings.length + ws.cycles.length
  const statusIsError = isErrorStatus(status, {
    errorPrefix: T.common.errorPrefix,
    autoCommitPrefix: T.app.autoCommitFailed(''),
    lspExited: T.lsp.exited,
  })
  const jumpAndFocus = (id: string) => {
    store.jump({ id, end: true })
    editor?.commands.focus()
  }

  return (
    <div className="app">
      {palette && (
        <Palette
          mode={palette}
          commands={commands}
          docs={docItems}
          pick={pick}
          outline={o}
          labelOf={label}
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
          general={{
            version: appVersion,
            update: updateInfo,
            checking: updateChecking,
            error: updateError,
            onCheckUpdate: () => void checkForUpdates(false),
            onOpenUrl: openExternalUrl,
          }}
          ai={{ entries: ai.ais, settings: ai.aiSettings, detecting: ai.aiDetecting, searched: ai.aiSearched, onChange: ai.setAiSettings, onDetect: () => void ai.detectAi() }}
          workspace={{
            path: ws.workspace,
            docCount: o.files?.length ?? 0,
            onOpen: () => void ws.chooseWorkspace(),
            onNew: () => void ws.newWorkspace(),
            onGuide: () => {
              setSettings(null)
              void ws.openGuide()
            },
            onRefresh: () => ws.workspace && void ws.openWorkspace(ws.workspace, { guide: ws.isGuide }),
            mathlib: ws.mathlib,
            progress: ws.mathlibProgress,
            onMathlib: () => void ws.toggleMathlib(),
            onAddModule: () => void ws.addMathlibModule(),
            onRemoveModule: (m) => void ws.setMathlibModules((ws.mathlib ?? []).filter((x) => x !== m)),
            backup: ws.backup,
            gitReady: ws.gitReady,
            onBackup: (m) => void ws.changeBackup(m),
            onRestore: () => void ws.restoreBackup(),
          }}
          relations={{
            relations: o.relations ?? [],
            onChange: (rs) => void store.commit({ ...store.outline, relations: rs }, { render: true }),
            labelMap: diagLabelMap,
            chipLabelMap,
            formalMap,
            readable: leanReadable,
          }}
          commands={{
            commands: ai.aiCommands,
            workspace: ws.workspace,
            onNew: () => void ai.writeCommand('new-command', commandTemplate),
            onCustomize: (c) => void ai.writeCommand(c.name, c.source),
            onOpen: (c) => void invoke('open_path', { path: c.id }).catch((e) => setStatus(T.common.error(String(e)))),
            onReload: () => void ai.loadCommands(ws.workspace),
          }}
        />
      )}
      {ai.report && ai.openJob != null && (
        <Result
          result={ai.report}
          onChange={(r) => ai.updateJob(ai.openJob!, () => r)}
          onApply={() => void ai.applyChosen()}
          hasView={(id) => id in views}
          onAttach={() => {
            const job = ai.jobs.find((j) => j.id === ai.openJob)
            const v = job?.result.view
            if (!job || !v) return
            writeView(v.id, v.html)
            ai.updateJob(job.id, (r) => ({ ...r, view: r.view && { ...r.view, attached: true } }))
          }}
          onPlace={(p) => {
            const job = ai.jobs.find((j) => j.id === ai.openJob)
            if (!job || !editor) return
            const at = job.at.filter((x) => x.id === p.id)
            const ok = placeAt(editor, at.length ? at : [{ id: p.id, parent: null, rel: { kind: 'root' } }], p.dest, 'move')
            if (!ok) return setStatus(T.app.cannotPlace)
            ai.updateJob(job.id, (r) => ({ ...r, places: r.places?.map((x) => (x.key === p.key ? { ...x, done: true } : x)) }))
            setStatus(T.app.movedTo(short(p.destText, 20)))
          }}
          onClose={() => {
            ai.closeJob(ai.openJob)
            backToEditor()
          }}
          onCancel={() => {
            ai.cancelJob(ai.openJob!)
            backToEditor()
          }}
          labelMap={diagLabelMap}
          chipLabelMap={chipLabelMap}
          formalMap={formalMap}
          readable={leanReadable}
          onToggleReadable={toggleLeanReadable}
          onJump={(id) => {
            ai.closeJob(ai.openJob)
            jumpAndFocus(id)
          }}
        />
      )}
      <AppHeader
        workspace={ws.workspace}
        isGuide={ws.isGuide}
        loading={ws.loading}
        status={status}
        statusIsError={statusIsError}
        jobs={ai.jobs}
        splitOpen={splitOpen}
        panelOpen={panelOpen}
        problemCount={problemCount}
        onChooseWorkspace={() => void ws.chooseWorkspace()}
        onOpenJob={ai.setOpenJob}
        onToggleSplit={() => setSplitOpen((o) => !o)}
        onTogglePanel={() => setPanelOpen((o) => !o)}
        onOpenSettings={() => openSettings()}
      />
      <AppBanners
        workspace={ws.workspace}
        status={status}
        statusIsError={statusIsError}
        onDismissStatus={() => setStatus('')}
        updateInfo={updateInfo}
        dismissedUpdate={dismissedUpdate}
        onOpenUrl={openExternalUrl}
        onDismissUpdate={(version) => {
          remember('dismissedUpdate', version)
          setDismissedUpdate(version)
        }}
        isGuide={ws.isGuide}
        prevWorkspace={ws.prevWorkspace}
        onResetGuide={() => void ws.openGuide(true)}
        onCloseGuide={() => void ws.closeGuide()}
        externalPending={ws.externalPending}
        onApplyExternalReload={() => void ws.applyExternalReload()}
        onKeepLocalOverExternal={() => void ws.keepLocalOverExternal()}
        onDismissExternal={ws.dismissExternal}
      />
      <main>
        <div className={`panes${splitOpen ? ' split' : ''}`} ref={panesRef}>
          <div className="editor-col" style={splitOpen ? { flex: `0 0 ${splitRatio * 100}%` } : undefined}>
            {search.bar}
            {store.focus && (
              <nav className="crumbs" aria-label={T.app.crumbs}>
                <button className="link" {...pressNow(() => zoomTo(null))} title={T.app.crumbsRoot}>
                  {baseName(ws.workspace) || T.app.whole}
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
            <WorkspaceEmptyState
              workspace={ws.workspace}
              loading={ws.loading}
              status={status}
              leanSetupProgress={ws.leanSetupProgress}
              setupError={ws.setupError}
              needLean={ws.needLean}
              onRetrySetup={() => void ws.retrySetup()}
              onChooseWorkspace={() => void ws.chooseWorkspace()}
              onNewWorkspace={() => void ws.newWorkspace()}
              onOpenGuide={() => void ws.openGuide()}
              onInstallLean={() => void ws.installLean()}
            />
            <div
              className={`editor-wrap${store.focus ? ' zoomed' : ''}`}
              style={ws.loading || ws.setupError || !ws.workspace || ws.needLean ? { display: 'none' } : undefined}
            >
              <EditorContent editor={editor} className="editor" />
            </div>
          </div>
          {splitOpen && (
            <>
              <div
                className="split-resizer"
                role="separator"
                aria-orientation="vertical"
                title={T.split.resizerLabel}
                onMouseDown={startSplitResize}
                onDoubleClick={() => {
                  setSplitRatio(0.5)
                  remember('splitRatio', '0.5')
                }}
              />
              <ReferencePane
                outline={o}
                workspaceName={baseName(ws.workspace)}
                refs={store.refs}
                definitions={store.definitions}
                doc={ws.lastDoc.current}
                mainSelectedId={cur?.id ?? null}
                state={refPane}
                onZoom={(id) => setRefPane((prev) => zoomRefPane(prev, id, store.outline))}
                onToggleOpen={(key) => setRefPane((prev) => ({ ...prev, open: toggleSetKey(prev.open, key) }))}
                onToggleSupports={(key) => setRefPane((prev) => ({ ...prev, shown: toggleSetKey(prev.shown, key) }))}
                onToggleCollapse={(key) => setRefPane((prev) => ({ ...prev, collapsed: toggleSetKey(prev.collapsed, key) }))}
                onPickFocus={pickSplitFocus}
                onSwapFocus={swapSplitFocus}
                onJumpMain={(id) => {
                  if (editor) pullTexts(editor)
                  jumpAndFocus(id)
                }}
                onInsertLink={insertLinkFromSplit}
                onAddPremise={sel ? addPremiseFromSplit : undefined}
                onClose={() => {
                  setSplitOpen(() => false)
                  backToEditor()
                }}
              />
            </>
          )}
        </div>
        {panelOpen && (
          <>
            <div
              className="panel-resizer"
              role="separator"
              aria-orientation="vertical"
              title={T.panel.panelResizerLabel}
              onMouseDown={startPanelResize}
              onDoubleClick={() => {
                setPanelWidth(DEFAULT_PANEL_WIDTH)
                remember('panelWidth', String(DEFAULT_PANEL_WIDTH))
              }}
            />
            <aside style={{ width: panelWidth }}>
              <section className="selected">
                <h3>{T.app.selected}</h3>
                {editor && cur && sel ? (
                  <SentencePanel
                    editor={editor}
                    cur={cur}
                    sel={sel}
                    outline={o}
                    doc={ws.lastDoc.current}
                    extraErrors={ws.extraErrors}
                    extraDiags={ws.extraDiags}
                    stale={ws.staleMap[sel.id]}
                    onFixFormal={() => {
                      const fix = ai.aiCommands.find((c) => c.id === 'builtin:fix-formal')
                      if (fix) ai.runCommand(fix, 'sentence')
                    }}
                    onFixLeanError={
                      ai.aiCommands.some((c) => c.id === 'builtin:fix-errors')
                        ? () => {
                            const fix = ai.aiCommands.find((c) => c.id === 'builtin:fix-errors')
                            if (fix) ai.runCommand(fix, 'sentence')
                          }
                        : undefined
                    }
                    onKeepFormal={() => ws.confirmFormal([sel.id])}
                    onAddPremise={(id, group) => pickPremiseFor(id, group)}
                    checkSeq={ws.checkSeq}
                    checking={ws.checking}
                    labelMap={diagLabelMap}
                    chipLabelMap={chipLabelMap}
                    formalMap={formalMap}
                    readable={leanReadable}
                    onToggleReadable={toggleLeanReadable}
                    queryLeanInfo={ws.queryLeanInfo}
                    queryLeanHover={ws.queryLeanHover}
                    queryLeanCompletion={ws.queryLeanCompletion}
                    queryLeanDefinition={ws.queryLeanDefinition}
                    runLeanEval={ws.runLeanEval}
                    backToEditor={backToEditor}
                  />
                ) : (
                  <div className="muted">{T.app.putCursor}</div>
                )}
              </section>
              <ProblemsSection
                workspace={ws.workspace}
                outline={o}
                warnings={store.layout.warnings}
                cycles={ws.cycles}
                problems={ws.problems}
                otherDiags={otherDiags}
                label={label}
                onFixCycle={ws.fixCycle}
                labelMap={diagLabelMap}
                chipLabelMap={chipLabelMap}
                formalMap={formalMap}
                readable={leanReadable}
                onJump={jumpAndFocus}
              />
              <section className="lean-source">
                <h3>
                  <button className="link" onClick={() => setShowLean((s) => !s)}>
                    {showLean ? '▾' : '▸'} {T.app.leanSource}
                  </button>
                </h3>
                {showLean && sourceFile && (
                  <LeanSourceView
                    fileLabel={relativeTo(ws.workspace, sourceFile)}
                    source={ws.lastTexts.current.get(sourceFile) ?? ''}
                    selectedId={sel?.id ?? null}
                    labelMap={diagLabelMap}
                    chipLabelMap={chipLabelMap}
                    formalMap={formalMap}
                    readable={leanReadable}
                    onToggleReadable={toggleLeanReadable}
                    onJump={jumpAndFocus}
                  />
                )}
              </section>
            </aside>
          </>
        )}
      </main>
    </div>
  )
}
