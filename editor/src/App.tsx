// 画面全体：上の欄、エディタ、右の欄と、各フック（ワークスペース・AI・付けもの）の組み立て。
import { langNames, langSetting, setLangSetting, T, type LangSetting } from './i18n/index.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { cycleFix, homeOf } from './workspace.ts'
import { dropUnusedPremises, get, unusedPremises, update, type Placement } from './ops.ts'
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
import { LeanRichText } from './LeanCodeEditor.tsx'
import { LeanSourceView } from './LeanSourceView.tsx'
import { buildChipLabelMap, buildFormalMap, buildLabelMap } from './leanDisplay.ts'
import { useSearch } from './SearchBar.tsx'
import { commandTemplate } from './builtins.ts'
import { groupCommands, resolveTargets, targetLabels, type AiCommand, type CommandTarget } from './commands.ts'
import { rootsOf } from './runCommand.ts'
import { usedOf } from './leanResult.ts'
import { aiLabel } from './ai.ts'
import { baseName, isErrorStatus, isIme, recall, relativeTo, remember } from './util.ts'
import { CopyButton } from './CopyButton.tsx'
import { LeanLoadingView, SetupErrorView } from './SetupCard.tsx'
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
  setRelation,
  targetSentenceIds,
  unplaceable,
  zoomIn,
  zoomOut,
} from './editor/index.ts'
import { addPremiseToGroup, removeDirectPremise } from './paletteTree.ts'
import { STEP_PENALTY, ranker, recordPick } from './rank.ts'
import { argumentSteps } from './foundation.ts'
import { alignMarks } from './editor/marks.ts'
import { useAttachments } from './hooks/useAttachments.ts'
import { useWorkspace } from './hooks/useWorkspace.ts'
import { isJobActive, useAiJobs } from './hooks/useAiJobs.ts'

/** 長い本文を max 文字で切る */
const short = (t: string, max: number) => (t.length > max ? t.slice(0, max) + '…' : t)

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
  const DEFAULT_PANEL_WIDTH = 340
  const clampPanelWidth = (w: number) => Math.max(260, Math.min(760, Math.round(w)))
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
    if (e.button !== 0) return
    e.preventDefault()
    const box = panesRef.current?.getBoundingClientRect()
    if (!box || box.width <= 0) return
    let last = splitRatio
    const onMove = (ev: MouseEvent) => {
      last = clampSplitRatio((ev.clientX - box.left) / box.width)
      setSplitRatio(last)
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.classList.remove('resizing-split')
      remember('splitRatio', String(Math.round(last * 1000) / 1000))
    }
    document.body.classList.add('resizing-split')
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  /** 右パネル左端のドラッグリサイズ（ADR 0134） */
  const startPanelResize = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    const startX = e.clientX
    const startW = panelWidth
    let last = startW
    const onMove = (ev: MouseEvent) => {
      last = clampPanelWidth(startW + (startX - ev.clientX))
      setPanelWidth(last)
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.classList.remove('resizing-split')
      remember('panelWidth', String(last))
    }
    document.body.classList.add('resizing-split')
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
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

  // ---- コマンドパレット（ADR 0022・0128） ----
  const commandTitle = (c: AiCommand, t: CommandTarget) => (c.targets.length > 1 ? T.app.commandWithTarget(c.title, targetLabels[t]) : c.title)
  const groupedAi = groupCommands(ai.aiCommands)
  const pickAi = (c: AiCommand, t: CommandTarget) =>
    showPick(
      T.app.pickAi(commandTitle(c, t)),
      ai.ais.map((a) => ({
        key: a.id,
        title: aiLabel(a),
        detail: a.detail,
        disabled: a.available ? undefined : T.app.notFound,
        run: () => void ai.runCommand(c, t, a),
      })),
    )
  const launchAiCommand = (c: AiCommand, chooseAi: boolean) => {
    const go = (t: CommandTarget) => (chooseAi ? setTimeout(() => pickAi(c, t)) : void ai.runCommand(c, t))
    const cursor = editor ? targetSentenceIds(editor) : []
    const res = resolveTargets(c, cursor, store.outline)
    if ('immediate' in res) return go(res.immediate)
    setTimeout(() =>
      showPick(
        T.app.pickTarget(c.title),
        res.choices.map(({ target, ids }) => ({
          key: target,
          title: targetLabels[target],
          detail: T.app.targetCount(ids.length),
          run: () => go(target),
        })),
      ),
    )
  }
  const noDoc = ws.workspace ? undefined : T.common.notOpen

  const commands: Command[] =
    palette === 'commands'
      ? [
    ...[
      { id: 'docs.open', title: T.cmd.openDoc, keys: '⌘P', run: () => setPalette('docs') },
      { id: 'workspace.open', title: T.cmd.openWorkspace, keys: '⌘O', run: () => void ws.chooseWorkspace() },
      { id: 'workspace.new', title: T.cmd.newWorkspace, keys: '⌘⇧N', run: () => void ws.newWorkspace() },
      { id: 'workspace.guide', title: T.cmd.openGuide, run: () => void ws.openGuide() },
      { id: 'workspace.optimizeScopes', title: T.cmd.optimizeScopes, disabled: noDoc, run: () => ws.optimizeScopePlacement() },
      { id: 'workspace.backup', title: T.cmd.backupMode, disabled: noDoc, run: ws.chooseBackup },
      ...(ws.backup === 'files' ? [{ id: 'workspace.restore', title: T.cmd.restoreBackup, run: () => void ws.restoreBackup() }] : []),
      { id: 'lean.reload', title: T.cmd.reloadLean, disabled: noDoc, run: () => void ws.openWorkspace(ws.workspace, { guide: ws.isGuide }) },
      { id: 'workspace.mathlib', title: ws.mathlib ? T.cmd.stopMathlib : T.cmd.useMathlib, disabled: noDoc, run: () => void ws.toggleMathlib() },
      ...(ws.mathlib
        ? [
            { id: 'workspace.mathlib.add', title: T.cmd.addMathlibModule, run: () => void ws.addMathlibModule() },
            { id: 'workspace.mathlib.remove', title: T.cmd.removeMathlibModule, disabled: ws.mathlib.length ? undefined : T.app.noMathlibModules, run: ws.removeMathlibModule },
          ]
        : []),
    ].map((c) => ({ ...c, group: T.cmdGroups.workspace })),
    ...groupedAi.flatMap((g) =>
      g.commands.map((c) => ({
        id: `ai:${c.id}`,
        title: T.cmd.aiSuffix(c.title),
        group: T.cmdGroups.ai(g.group),
        detail: [ai.firstUse && aiLabel(ai.firstUse), c.builtin ? undefined : baseName(c.id)].filter(Boolean).join('　'),
        disabled: c.error ?? noDoc,
        run: () => launchAiCommand(c, false),
      })),
    ),
    ...[
      {
        id: 'ai.runWith',
        title: T.cmd.runWith,
        disabled: noDoc,
        run: () =>
          setTimeout(() =>
            showPick(
              T.cmd.pickCommand,
              groupedAi.flatMap((g) =>
                g.commands.map((c) => ({
                  key: c.id,
                  title: c.title,
                  group: g.group,
                  detail: c.builtin ? undefined : baseName(c.id),
                  disabled: c.error,
                  run: () => launchAiCommand(c, true),
                })),
              ),
            ),
          ),
      },
      {
        id: 'ai.cancel',
        title: T.cmd.cancel,
        disabled: ai.jobs.some(isJobActive) ? undefined : T.cmd.nothingRunning,
        run: () =>
          showPick(
            T.cmd.pickCancel,
            ai.jobs
              .filter(isJobActive)
              .map((j) => ({ key: `${j.id}`, title: `${j.waiting ? '⏳' : '⟳'} ${j.name}${T.common.dot}${j.where}`, detail: baseName(j.path), run: () => ai.cancelJob(j.id) })),
          ),
      },
      { id: 'ai.commands', title: T.cmd.aiCommands, run: () => openSettings('commands') },
      {
        id: 'ai.settings',
        title: T.cmd.aiSettings,
        run: () => {
          setSettings('ai')
          void ai.detectAi()
        },
      },
    ].map((c) => ({ ...c, group: T.cmdGroups.aiManage })),
    ...[
      { id: 'panel.toggle', title: panelOpen ? T.cmd.hidePanel : T.cmd.showPanel, keys: '⌥⌘B', run: () => setPanelOpen((o) => !o) },
      { id: 'view.split.toggle', title: splitOpen ? T.cmd.closeSplit : T.cmd.openSplit, keys: '⌘\\', run: () => setSplitOpen((o) => !o) },
      {
        id: 'view.split.openHere',
        title: T.cmd.openInSplit,
        keys: '⌘⇧\\',
        disabled: cur ? undefined : T.common.noCursor,
        run: () => {
          if (cur) openInSplit(cur.id)
          backToEditor()
        },
      },
      { id: 'view.split.pick', title: T.cmd.pickSplitFocus, disabled: noDoc, run: () => setTimeout(pickSplitFocus) },
      {
        id: 'view.split.swap',
        title: T.cmd.swapSplitFocus,
        disabled: splitOpen ? undefined : noDoc,
        run: () => {
          if (!splitOpen) setSplitOpen(() => true)
          swapSplitFocus()
        },
      },
      { id: 'view.lean', title: showLean ? T.cmd.hideLean : T.cmd.showLean, run: () => setShowLean((s) => !s) },
      { id: 'settings.open', title: T.cmd.settings, keys: '⌘,', run: () => openSettings() },
      {
        id: 'app.checkUpdate',
        title: T.cmd.checkUpdate,
        run: () => {
          setSettings('general')
          void checkForUpdates(false)
        },
      },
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
    ].map((c) => ({ ...c, group: T.cmdGroups.viewSettings })),
    ...[
      ...(['move', 'ref'] as const).map((mode) => ({
        id: `sentence.${mode}To`,
        title: mode === 'move' ? T.cmd.moveTo : T.cmd.refTo,
        keys: mode === 'move' ? '⌘⇧M' : '⌘⇧R',
        disabled: sel ? undefined : T.common.noCursor,
        run: () => setTimeout(() => pickPlace(mode)),
      })),
      {
        id: 'sentence.addPremise',
        title: T.cmd.addPremise,
        disabled: sel ? undefined : T.common.noCursor,
        run: () => sel && setTimeout(() => pickPremiseFor(sel.id)),
      },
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
        const used = usedOf(ws.lastDoc.current)
        const target = [cur?.id, cur?.parent].find((x) => {
          const s = x ? get(o, x) : undefined
          const u = s ? unusedPremises(s, used) : []
          return x === cur?.id ? u.length > 0 : u.includes(cur?.id ?? '')
        })
        return {
          id: 'sentence.dropUnused',
          title: T.cmd.dropUnused,
          disabled: target ? undefined : T.cmd.noUnused,
          run: () => {
            if (!editor || !target) return
            pullTexts(editor)
            store.commit(dropUnusedPremises(store.outline, target, used), { hint: hintHere(editor) })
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
    ].map((c) => ({ ...c, group: T.cmdGroups.sentence })),
    ...[
      {
        id: 'search.replace',
        title: T.cmd.replace,
        keys: '⌥⌘F',
        disabled: editor ? undefined : T.common.noDoc,
        run: () => searchRef.current.open(true),
      },
      ...([null, 1, 2, 3] as const).map((level) => ({
        id: level === null ? 'view.fold.expandAll' : `view.fold.level${level}`,
        title:
          level === null
            ? T.cmd.expandAll
            : level === 1
              ? T.cmd.foldLevel1
              : level === 2
                ? T.cmd.foldLevel2
                : T.cmd.foldLevel3,
        disabled: editor ? undefined : T.common.noDoc,
        run: () => {
          if (editor) {
            pullTexts(editor)
            store.setFoldDepth(level, hintHere(editor))
          }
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
    ].map((c) => ({ ...c, group: T.cmdGroups.navigate })),
  ]
      : []
  const docItems: PaletteItem[] = useMemo(() => (palette === 'docs' ? sentenceItems() : []), [palette, o])

  const otherDiags = ws.diags.filter((x) => x.d.severity === 1)
  const diagLabelMap = useMemo(() => buildLabelMap(o), [o])
  const chipLabelMap = useMemo(() => buildChipLabelMap(diagLabelMap), [diagLabelMap])
  const formalMap = useMemo(() => buildFormalMap(o), [o])
  const cycleFixes = useMemo(
    () => (panelOpen && ws.cycles.length ? ws.cycles.map((c) => cycleFix(o, c, '')) : []),
    [panelOpen, o, ws.cycles],
  )
  const sourceFile = (cur && homeOf(o, cur.id)) || o.files?.[0]?.path || ''
  const problemCount = ws.problems.length + otherDiags.length + store.layout.warnings.length + ws.cycles.length
  const statusIsError = isErrorStatus(status, {
    errorPrefix: T.common.errorPrefix,
    autoCommitPrefix: T.app.autoCommitFailed(''),
    lspExited: T.lsp.exited,
  })
  const problemsCopyText =
    problemCount > 0
      ? [
          ...store.layout.warnings,
          ...ws.cycles.map((c) => T.app.scopeCycle(short(label(c.by), 30), short(label(c.uses), 30))),
          ...ws.problems,
          ...otherDiags.map(({ path, d }) => T.app.fileLine(relativeTo(ws.workspace, path), d.range.start.line + 1, d.message)),
        ].join('\n')
      : ''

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
            store.jump({ id, end: true })
            editor?.commands.focus()
          }}
        />
      )}
      <header>
        <button className="ws" onClick={ws.chooseWorkspace} title={T.app.workspaceTitle(ws.workspace)}>
          {ws.isGuide ? T.app.guideTitle : baseName(ws.workspace) || T.app.workspace}
          <span className="chevron" aria-hidden>▾</span>
        </button>
        <span className="spacer" />
        {ai.jobs.map((j) => (
          <button
            key={j.id}
            className={`job${isJobActive(j) ? ' busy' : ''}`}
            onClick={() => {
              if (!isJobActive(j)) return ai.setOpenJob(j.id)
              const root = j.range ? (rootsOf(j.snapshot, j.range)[0] ?? j.range[0]) : null
              if (root) store.jump({ id: root, end: true })
            }}
            title={isJobActive(j) ? T.app.jobChipActive(j.result.title, !!j.waiting) : T.app.jobChipDone(j.result.title)}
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
        <span className={`status${ws.loading ? ' loading' : ''}`} title={statusIsError ? '' : status}>
          {statusIsError ? '' : status}
        </span>
        <button
          className={`ws icon panel-toggle${splitOpen ? ' on' : ''}`}
          onClick={() => setSplitOpen((o) => !o)}
          title={splitOpen ? T.app.hideSplit : T.app.showSplit}
          aria-label={T.app.splitLabel}
          aria-pressed={splitOpen}
        >
          <SplitIcon />
        </button>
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
      {statusIsError && (
        <div className="error-banner" role="alert">
          <pre className="error-banner-text">{status}</pre>
          <span className="error-banner-actions">
            <CopyButton text={status} />
            <button type="button" onClick={() => setStatus('')}>
              {T.common.dismiss}
            </button>
          </span>
        </div>
      )}
      {updateInfo?.hasUpdate && dismissedUpdate !== updateInfo.latest && (
        <div className="update-banner" role="status">
          <span>
            {T.settings.updateBanner(
              updateInfo.latest.startsWith('v') || updateInfo.latest.startsWith('V') ? updateInfo.latest : `v${updateInfo.latest}`,
              updateInfo.current.startsWith('v') || updateInfo.current.startsWith('V') ? updateInfo.current : `v${updateInfo.current}`,
            )}
          </span>
          <span className="spacer" />
          <button
            className="btn-primary"
            onClick={() => openExternalUrl(updateInfo.downloadUrl ?? updateInfo.releaseUrl)}
          >
            {T.settings.updateDownload}
          </button>
          {updateInfo.downloadUrl && updateInfo.downloadUrl !== updateInfo.releaseUrl && (
            <button onClick={() => openExternalUrl(updateInfo.releaseUrl)}>
              {T.settings.updateNotes}
            </button>
          )}
          <button
            onClick={() => {
              remember('dismissedUpdate', updateInfo.latest)
              setDismissedUpdate(updateInfo.latest)
            }}
          >
            {T.common.dismiss}
          </button>
        </div>
      )}
      {ws.isGuide && (
        <div className="guide-banner" role="status">
          <span>{T.app.guideBanner}</span>
          <span className="spacer" />
          <button onClick={() => void ws.openGuide(true)}>{T.app.guideReset}</button>
          {(ws.prevWorkspace || recall('workspace')) && (
            <button className="btn-primary" onClick={() => void ws.closeGuide()}>
              {T.app.guideBack}
            </button>
          )}
        </div>
      )}
      {ws.externalPending && (
        <div className="external-banner" role="status">
          <span>
            {ws.externalPending.reason === 'ai'
              ? T.external.bannerAiBusy
              : T.external.bannerChanged(
                  relativeTo(ws.workspace, ws.externalPending.docChanged[0] ?? ws.externalPending.auxChanged[0] ?? ''),
                  Math.max(0, ws.externalPending.docChanged.length + ws.externalPending.auxChanged.length - 1),
                )}
          </span>
          <span className="spacer" />
          {ws.externalPending.reason === 'conflict' ? (
            <>
              <button className="btn-primary" onClick={() => void ws.applyExternalReload()}>
                {T.external.reloadNow}
              </button>
              <button onClick={() => void ws.keepLocalOverExternal()}>{T.external.keepLocal}</button>
            </>
          ) : (
            <button onClick={ws.dismissExternal}>{T.external.dismiss}</button>
          )}
        </div>
      )}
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
            {ws.loading && (
              <LeanLoadingView
                title={T.app.loadingTitle(baseName(ws.workspace))}
                status={status}
                progress={ws.leanSetupProgress}
              />
            )}
            {!ws.loading && ws.setupError && (
              <SetupErrorView
                error={ws.setupError}
                onRetry={() => void ws.retrySetup()}
                onOpenOther={() => void ws.chooseWorkspace()}
              />
            )}
            {!ws.loading && !ws.setupError && (!ws.workspace || ws.needLean) && (
              <div className="empty-state">
                <p>{ws.needLean ? T.app.noLean : T.app.chooseOrCreate}</p>
                {ws.needLean && <p className="setup-hint">{T.app.noLeanNote}</p>}
                <div className="settings-actions">
                  {ws.needLean ? (
                    <>
                      <button className="btn-primary" onClick={() => void ws.installLean()}>{T.app.installLean}</button>
                      <button onClick={() => void ws.chooseWorkspace()}>{T.app.leanSetup.openOther}</button>
                    </>
                  ) : (
                    <>
                      <button className="btn-primary" onClick={() => void ws.newWorkspace()}>{T.cmd.newWorkspace}</button>
                      <button onClick={() => void ws.chooseWorkspace()}>{T.cmd.openWorkspace}</button>
                      <button onClick={() => void ws.openGuide()}>{T.cmd.openGuide}</button>
                    </>
                  )}
                </div>
              </div>
            )}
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
                  store.jump({ id, end: true })
                  editor?.commands.focus()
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
              <section className="problems">
                <h3 className="problems-head">
                  <span>
                    {T.app.problems}
                    {problemCount > 0 && <span className="count">{problemCount}</span>}
                  </span>
                  {problemCount > 0 && <CopyButton text={problemsCopyText} className="copy-mini" />}
                </h3>
                {problemCount === 0 && <div className="muted">{T.app.noProblems}</div>}
                {store.layout.warnings.map((w, i) => (
                  <div key={`w${i}`} className="problem warning">
                    {w}
                  </div>
                ))}
                {ws.cycles.map((c, i) => {
                  const fix = cycleFixes[i]
                  return (
                    <div key={`c${i}`} className="problem">
                      {T.app.scopeCycle(short(label(c.by), 30), short(label(c.uses), 30))}
                      {fix && (
                        <button className="fix" onClick={() => ws.fixCycle(c)} title={T.app.fixCycleTitle(short(label(fix.moved[0]), 30), fix.moved.length)}>
                          {T.app.fixCycle}
                        </button>
                      )}
                    </div>
                  )
                })}
                {ws.problems.map((p, i) => (
                  <div key={i} className="problem">
                    {p}
                  </div>
                ))}
                {otherDiags.map(({ path, d }, i) => (
                  <div key={i} className="problem">
                    <LeanRichText
                      text={T.app.fileLine(relativeTo(ws.workspace, path), d.range.start.line + 1, d.message)}
                      labelMap={diagLabelMap}
                      chipLabelMap={chipLabelMap}
                      formalMap={formalMap}
                      readable={leanReadable}
                      onJump={(id) => {
                        store.jump({ id, end: true })
                        editor?.commands.focus()
                      }}
                    />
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
                  <LeanSourceView
                    fileLabel={relativeTo(ws.workspace, sourceFile)}
                    source={ws.lastTexts.current.get(sourceFile) ?? ''}
                    selectedId={sel?.id ?? null}
                    labelMap={diagLabelMap}
                    chipLabelMap={chipLabelMap}
                    formalMap={formalMap}
                    readable={leanReadable}
                    onToggleReadable={toggleLeanReadable}
                    onJump={(id) => {
                      store.jump({ id, end: true })
                      editor?.commands.focus()
                    }}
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

// 2 ペイン分割アイコン
const SplitIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
    <rect x="1.65" y="2.65" width="12.7" height="10.7" rx="1.5" />
    <path d="M8 2.65v10.7" />
  </svg>
)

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
