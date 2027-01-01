// コマンドパレット（⌘⇧P / F1）に表示するコマンド一覧の組み立て（ADR 0022・0128）。
import type { Editor } from '@tiptap/react'
import { langNames, langSetting, setLangSetting, T, type LangSetting } from '../i18n/index.ts'
import type { DocJson, Outline, Sentence } from '../model.ts'
import { dropUnusedPremises, get, unusedPremises } from '../ops.ts'
import { store } from '../store.ts'
import type { Command, PaletteItem } from '../Palette.tsx'
import type { SettingsSection } from '../Settings.tsx'
import { groupCommands, resolveTargets, targetLabels, type AiCommand, type CommandTarget } from '../commands.ts'
import { usedOf } from '../leanResult.ts'
import { aiLabel, type AiEntry } from '../ai.ts'
import { baseName } from '../util.ts'
import { hintHere, pullTexts, setRelation, targetSentenceIds, zoomIn, zoomOut, type Current } from '../editor/index.ts'
import { isJobActive, type Job } from '../hooks/useAiJobs.ts'

export interface BuildCommandsInput {
  editor: Editor | null
  cur: Current | null
  sel: Sentence | undefined
  outline: Outline
  workspace: string
  isGuide: boolean
  backup: 'files' | 'git-auto' | 'git-manual' | null
  mathlib: string[] | null
  lastDoc: DocJson | null
  panelOpen: boolean
  splitOpen: boolean
  showLean: boolean
  aiCommands: AiCommand[]
  ais: AiEntry[]
  firstUse: AiEntry | undefined
  jobs: Job[]
  setPalette: (mode: 'commands' | 'docs' | 'pick' | null) => void
  showPick: (placeholder: string, items: PaletteItem[]) => void
  setPanelOpen: (f: (open: boolean) => boolean) => void
  setSplitOpen: (f: (open: boolean) => boolean) => void
  setShowLean: (f: (show: boolean) => boolean) => void
  setSettings: (s: SettingsSection | null) => void
  openSettings: (section?: SettingsSection) => void
  detectAi: () => Promise<unknown>
  runAiCommand: (c: AiCommand, t: CommandTarget, a?: AiEntry) => void | Promise<void>
  cancelJob: (id: number) => void
  chooseWorkspace: () => Promise<void>
  newWorkspace: () => Promise<void>
  openGuide: () => Promise<void>
  openWorkspace: (dir: string, opts?: { guide?: boolean }) => Promise<void>
  optimizeScopePlacement: () => void
  chooseBackup: () => void
  restoreBackup: () => Promise<void>
  toggleMathlib: () => Promise<void>
  addMathlibModule: () => Promise<void>
  removeMathlibModule: () => void
  openInSplit: (id: string | null) => void
  pickSplitFocus: () => void
  swapSplitFocus: () => void
  checkForUpdates: (silent?: boolean) => Promise<void>
  pickPlace: (mode: 'move' | 'ref') => void
  pickPremiseFor: (id: string) => void
  toggleClaim: () => void
  openSearchReplace: () => void
  zoomTo: (id: string | null) => void
  backToEditor: () => void
}

export function buildCommands(input: BuildCommandsInput): Command[] {
  const {
    editor,
    cur,
    sel,
    outline: o,
    workspace,
    isGuide,
    backup,
    mathlib,
    lastDoc,
    panelOpen,
    splitOpen,
    showLean,
    aiCommands,
    ais,
    firstUse,
    jobs,
    setPalette,
    showPick,
    setPanelOpen,
    setSplitOpen,
    setShowLean,
    setSettings,
    openSettings,
    detectAi,
    runAiCommand,
    cancelJob,
    chooseWorkspace,
    newWorkspace,
    openGuide,
    openWorkspace,
    optimizeScopePlacement,
    chooseBackup,
    restoreBackup,
    toggleMathlib,
    addMathlibModule,
    removeMathlibModule,
    openInSplit,
    pickSplitFocus,
    swapSplitFocus,
    checkForUpdates,
    pickPlace,
    pickPremiseFor,
    toggleClaim,
    openSearchReplace,
    zoomTo,
    backToEditor,
  } = input

  const commandTitle = (c: AiCommand, t: CommandTarget) =>
    c.targets.length > 1 ? T.app.commandWithTarget(c.title, targetLabels[t]) : c.title
  const groupedAi = groupCommands(aiCommands)
  const pickAi = (c: AiCommand, t: CommandTarget) =>
    showPick(
      T.app.pickAi(commandTitle(c, t)),
      ais.map((a) => ({
        key: a.id,
        title: aiLabel(a),
        detail: a.detail,
        disabled: a.available ? undefined : T.app.notFound,
        run: () => void runAiCommand(c, t, a),
      })),
    )
  const launchAiCommand = (c: AiCommand, chooseAi: boolean) => {
    const go = (t: CommandTarget) => (chooseAi ? setTimeout(() => pickAi(c, t)) : void runAiCommand(c, t))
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
  const noDoc = workspace ? undefined : T.common.notOpen

  return [
    ...[
      { id: 'docs.open', title: T.cmd.openDoc, keys: '⌘P', run: () => setPalette('docs') },
      { id: 'workspace.open', title: T.cmd.openWorkspace, keys: '⌘O', run: () => void chooseWorkspace() },
      { id: 'workspace.new', title: T.cmd.newWorkspace, keys: '⌘⇧N', run: () => void newWorkspace() },
      { id: 'workspace.guide', title: T.cmd.openGuide, run: () => void openGuide() },
      { id: 'workspace.optimizeScopes', title: T.cmd.optimizeScopes, disabled: noDoc, run: () => optimizeScopePlacement() },
      { id: 'workspace.backup', title: T.cmd.backupMode, disabled: noDoc, run: chooseBackup },
      ...(backup === 'files' ? [{ id: 'workspace.restore', title: T.cmd.restoreBackup, run: () => void restoreBackup() }] : []),
      { id: 'lean.reload', title: T.cmd.reloadLean, disabled: noDoc, run: () => void openWorkspace(workspace, { guide: isGuide }) },
      { id: 'workspace.mathlib', title: mathlib ? T.cmd.stopMathlib : T.cmd.useMathlib, disabled: noDoc, run: () => void toggleMathlib() },
      ...(mathlib
        ? [
            { id: 'workspace.mathlib.add', title: T.cmd.addMathlibModule, run: () => void addMathlibModule() },
            {
              id: 'workspace.mathlib.remove',
              title: T.cmd.removeMathlibModule,
              disabled: mathlib.length ? undefined : T.app.noMathlibModules,
              run: removeMathlibModule,
            },
          ]
        : []),
    ].map((c) => ({ ...c, group: T.cmdGroups.workspace })),
    ...groupedAi.flatMap((g) =>
      g.commands.map((c) => ({
        id: `ai:${c.id}`,
        title: T.cmd.aiSuffix(c.title),
        group: T.cmdGroups.ai(g.group),
        detail: [firstUse && aiLabel(firstUse), c.builtin ? undefined : baseName(c.id)].filter(Boolean).join('　'),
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
        disabled: jobs.some(isJobActive) ? undefined : T.cmd.nothingRunning,
        run: () =>
          showPick(
            T.cmd.pickCancel,
            jobs
              .filter(isJobActive)
              .map((j) => ({
                key: `${j.id}`,
                title: `${j.waiting ? '⏳' : '⟳'} ${j.name}${T.common.dot}${j.where}`,
                detail: baseName(j.path),
                run: () => cancelJob(j.id),
              })),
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
        const used = usedOf(lastDoc)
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
        run: openSearchReplace,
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
}
