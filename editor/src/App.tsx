import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { LeanClient, type Diagnostic } from './lsp'
import { establishedOf, outlineFromLean, outlineToLean, proofKey, sameGroup, type DocJson, type ItemKind, type SentenceJson } from './model.ts'
import { addRel, get, removeRel, update } from './ops.ts'
import type { Rel } from './layout.ts'
import { store } from './store.ts'
import { Palette, type Command, type PaletteItem } from './Palette.tsx'
import { Settings, type SettingsSection } from './Settings.tsx'
import { Result, type EditRow, type ResultState } from './Result.tsx'
import { builtinCommands, commandTemplate } from './builtins.ts'
import { applyEdits, buildPrompt, commandKeys, currentOf, describeError, editKey, editLabel, editLineKeys, editProblem, editShow, emptyOld, linkedGroups, mergeCommands, parentsOfEdit, realizeIds, parseCommand, parseEdits, retryPrompt, targetIds, targetLabels, unchanged, type AiCommand, type CommandTarget, type Edit } from './commands.ts'
import { displayText } from './model.ts'
import { Search, searchHits, searchKey } from './search.ts'
import { TextSelection } from '@tiptap/pm/state'
import { aiEntries, emptyAiSettings, firstAi, type AiEntry, type AiSettings, type FoundAi } from './ai.ts'
import {
  Doc,
  LeanLink,
  LinkSuggest,
  Proved,
  FoldMarks,
  SentenceItem,
  SentenceKeys,
  Status,
  currentOcc,
  targetSentenceIds,
  hintHere,
  labelOf,
  provedKey,
  pullTexts,
  render,
  statusKey,
  whenNotComposing,
} from './editor.ts'

const DEBOUNCE_MS = 400
/** 書き換え案が Lean で通らないとき、エラーを渡して AI にやり直させる回数（ADR 0028） */
const RETRIES = 2

/** 親との関係の選び方（ADR 0006〜0010） */
const relLabels: Record<'premise' | ItemKind, string> = {
  premise: '∵ 前提（親を導く）',
  '+': '+ 裏付け（親を支えるが導かない）',
  '∋': '∋ 例示（子は親（概念）の一例）',
  '•': '• その他（補足・説明など）',
}

/**
 * エディタの設定は描き直しのたびに同じオブジェクトを渡す。TipTap の useEditor は、設定が前と違うと
 * 描き直しのたびに view.updateState を呼び、日本語の変換中だと WKWebView で文字が二重に入る
 */
const extensions = [
  StarterKit.configure({
    document: false,
    listItem: false,
    link: false,
    codeBlock: false,
    heading: false,
    blockquote: false,
    horizontalRule: false,
    orderedList: false,
    undoRedo: false, // 取り消しは文書のモデルで行う（store.ts）
    listKeymap: false,
    dropcursor: false,
  }),
  Doc,
  SentenceItem,
  LeanLink,
  LinkSuggest,
  Status,
  Proved,
  FoldMarks,
  SentenceKeys,
  Search,
]
const initialContent = {
  type: 'doc',
  content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }],
}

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
  /** 誤訳の確認の結果（null は閉じている） */
  const [report, setReport] = useState<ResultState | null>(null)
  const reportRef = useRef(report)
  reportRef.current = report
  /** ワークスペースのコマンド（ADR 0026） */
  const [wsCommands, setWsCommands] = useState<AiCommand[]>([])
  /** 形式化（`formal:<ID>`）と証明（`proof:<ID>|<proofKey>`）のエラー */
  const [extraErrors, setExtraErrors] = useState<Record<string, string>>({})
  const lastDoc = useRef<DocJson | null>(null)
  const diagsRef = useRef<Diagnostic[]>([])
  /** 検索（⌘F）。null は閉じている。current は今の文の出現の鍵 */
  const [search, setSearch] = useState<{ query: string; current: string | null } | null>(null)
  const searchOpenRef = useRef(false)
  searchOpenRef.current = !!search
  const searchInput = useRef<HTMLInputElement>(null)

  const editor = useEditor({
    extensions,
    content: initialContent,
    onUpdate: ({ editor }) => {
      if (!store.rendering) pullTexts(editor)
      if (searchOpenRef.current) setTick((t) => t + 1)
    },
    onSelectionUpdate: () => setTick((t) => t + 1),
  })

  // 開発時はブラウザから操作して確かめられるように
  if (import.meta.env.DEV && editor) Object.assign(window, { editor, store })

  // 検索の状態をエディタの印に渡す
  useEffect(() => {
    if (!editor) return
    editor.view.dispatch(editor.state.tr.setMeta(searchKey, search ?? { query: '', current: null }))
  }, [editor, search])

  /** Lean の結果を画面に反映する */
  const applyDoc = useCallback(
    (doc: DocJson, ds: Diagnostic[]) => {
      lastDoc.current = doc
      setProblems(doc.problems)
      if (!editor) return
      // エラーを文に結びつける（エラーの行を含む文）
      const errors: Record<string, string> = {}
      const extraErrs: Record<string, string> = {}
      const add = (m: Record<string, string>, k: string, msg: string) => (m[k] = m[k] ? m[k] + '\n' + msg : msg)
      const within = (r: SentenceJson['range'], line: number) => r.start.line <= line && line <= r.end.line
      for (const d of ds) {
        if (d.severity !== 1) continue
        const line = d.range.start.line
        const s = doc.sentences.find((s) => within(s.range, line))
        if (s) add(errors, s.id, d.message)
        const e = (doc.extra ?? []).find((e) => within(e.range, line))
        if (e) {
          // 形式化のエラーは文にも出す。証明のエラーは右の欄の組にだけ出す
          if (e.kind === 'formal') add(errors, e.id, d.message)
          add(
            extraErrs,
            e.kind === 'formal' ? `formal:${e.id}` : e.derived ? `prove:${e.id}` : `proof:${e.id}|${proofKey(e.premises ?? [])}`,
            d.message,
          )
        }
      }
      setExtraErrors(extraErrs)
      // 証明済みの組。証明が使った前提（ADR 0019）が書いた組と同じなら、その組も証明済み
      const done = doc.sentences.flatMap((s) =>
        (s.proofs ?? [])
          .filter((p) => p.done)
          .flatMap((p) => [
            `${s.id}|${proofKey(p.premises)}`,
            ...(p.derived ? s.froms.filter((g) => sameGroup(g, p.premises)).map((g) => `${s.id}|${proofKey(g)}`) : []),
          ]),
      )
      whenNotComposing(editor, () => {
        store.setDerived(derivedOf(doc))
        editor.view.dispatch(
          editor.state.tr.setMeta(statusKey, errors).setMeta(provedKey, { done, established: [...establishedOf(doc)] }),
        )
      })
    },
    [editor],
  )

  /** 文書を正本（Lean ファイル）に書き、Lean に確かめさせる */
  const sync = useCallback(async () => {
    if (!path.current) return
    const text = outlineToLean(store.outline)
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
    setStatus(`確かめ終わり（${Math.round(performance.now() - t0)} ms）`)
  }, [applyDoc])

  // 文書が変わったら、画面を更新し、少し待って Lean に確かめさせる
  useEffect(() => {
    if (!editor) return
    store.renderer = (hint) => render(editor, hint)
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

  // ⌘⇧P・F1 でコマンド、⌘P で文書を開く（ADR 0022）。エディタより先に受ける
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      let m: 'commands' | 'docs' | null = null
      if ((mod && e.shiftKey && e.key.toLowerCase() === 'p') || e.key === 'F1') m = 'commands'
      else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') m = 'docs'
      else if (mod && !e.altKey && e.key.toLowerCase() === 'f') {
        // ⌘F：検索を開き、検索語を選ぶ
        e.preventDefault()
        e.stopPropagation()
        if (editor) pullTexts(editor)
        setSearch((s) => s ?? { query: '', current: null })
        requestAnimationFrame(() => searchInput.current?.select())
        return
      } else if (mod && !e.altKey && e.key.toLowerCase() === 'g' && searchOpenRef.current) {
        // ⌘G / ⇧⌘G：次・前の文
        e.preventDefault()
        e.stopPropagation()
        searchStep.current(e.shiftKey ? -1 : 1)
        return
      }
      else if (e.key === 'Escape') {
        if (reportRef.current && !reportRef.current.busy) editor?.commands.focus()
        setReport((r) => (r && !r.busy ? null : r))
        // 設定の欄はここで閉じると中のキーの処理まで届かないので、ここでエディタに戻す
        if (settingsRef.current) editor?.commands.focus()
        setSettings(null)
      } else if (mod && !e.shiftKey && !e.altKey && e.key === ',') {
        // ⌘,：設定
        e.preventDefault()
        e.stopPropagation()
        if (editor) pullTexts(editor)
        openSettingsRef.current()
        return
      }
      if (!m) return
      e.preventDefault()
      e.stopPropagation()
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
        setStatus('Lean で確かめ中…')
        const v = ++version.current
        await lean.current.openDoc(p, text, v)
        await lean.current.waitDone(v)
        const doc = await lean.current.getDoc()
        if (path.current !== p) return
        store.load(outlineFromLean(text, doc), derivedOf(doc))
        applyDoc(doc, diagsRef.current)
        setStatus(`開いた（${Math.round(performance.now() - t0)} ms）`)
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

  /**
   * 右の欄で操作したら、編集中の文へフォーカスを戻す。選択欄にフォーカスが残ると、
   * 打った文字で選択肢が選ばれて関係が変わってしまう（WKWebView）
   */
  const backToEditor = (el?: EventTarget | null) => {
    if (el instanceof HTMLElement) el.blur()
    editor?.commands.focus()
  }

  const cur = editor ? currentOcc(editor) : null
  const o = store.outline
  const sel = cur ? get(o, cur.id) : undefined
  const label = (id: string) => labelOf(o, id) || id
  const otherDiags = diags.filter((d) => d.severity === 1)
  const formalOf = (id: string) => !!get(o, id)?.formal?.trim()

  /** カーソルのある文を変える（本文の入力を先にモデルへ写す） */
  const change = (f: Parameters<typeof update>[2], opts: { render?: boolean } = {}) => {
    if (!editor || !cur) return
    pullTexts(editor)
    store.commit(update(store.outline, cur.id, f), { hint: hintHere(editor), render: opts.render ?? true })
  }

  /** 親との関係を変える */
  const setRel = (kind: 'premise' | ItemKind) => {
    if (!editor || !cur || !cur.parent) return
    pullTexts(editor)
    const p = get(store.outline, cur.parent)!
    const rel: Rel = kind === 'premise' ? { kind: 'premise', group: Math.max(p.froms.length - 1, 0) } : { kind }
    let n = removeRel(store.outline, cur.parent, cur.rel, cur.id)
    n = addRel(n, cur.parent, rel, cur.id)
    store.commit(n, { hint: { id: cur.id, parent: cur.parent, offset: cur.offset } })
  }

  /** 前提を組 group に足す（組の数なら新しい組） */
  const addPremise = (id: string, group: number) => {
    if (!editor || !cur) return
    pullTexts(editor)
    store.commit(addRel(store.outline, cur.id, { kind: 'premise', group }, id), { hint: hintHere(editor) })
  }

  /** この文が出てくる場所（親と関係）。逆向きにたどる */
  const placesOf = (id: string) => {
    const out: { parent: string; sym: string }[] = []
    for (const s of o.sentences) {
      s.froms.forEach((g) => g.includes(id) && out.push({ parent: s.id, sym: '∵' }))
      s.items.forEach((it) => it.id === id && out.push({ parent: s.id, sym: it.kind }))
    }
    return out
  }

  /** 組の証明（ADR 0011）の状態 */
  const proofStatus = (id: string, group: string[]) => {
    const key = proofKey(group)
    const err = extraErrors[`proof:${id}|${key}`]
    const ps = lastDoc.current?.sentences.find((s) => s.id === id)?.proofs ?? []
    const p = ps.find((p) => !p.derived && proofKey(p.premises) === key)
    const d = ps.find((p) => p.derived && p.done && sameGroup(p.premises, group))
    return { err, done: (!!p?.done && !err) || !!d }
  }
  /** 前提のうち、確立していない文（ADR 0020） */
  const unestablished = (premises: string[]) => {
    const est = lastDoc.current ? establishedOf(lastDoc.current) : new Set<string>()
    return premises.filter((p) => !est.has(p))
  }
  /** 証明（ADR 0019）の状態 */
  const proveStatus = (id: string) => {
    const p = lastDoc.current?.sentences.find((s) => s.id === id)?.proofs?.find((p) => p.derived)
    return { err: extraErrors[`prove:${id}`], done: !!p?.done, premises: p?.premises ?? [] }
  }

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

  /**
   * AI のコマンドを動かす（ADR 0026・0028）。output が edits なら、書き換え案を Lean で確かめ、
   * 通らない案はエラーを渡して AI にやり直させ（RETRIES 回まで）、差分を出す。ai を省くと優先順位の最初
   */
  const runCommand = async (cmd: AiCommand, target: CommandTarget, ai?: AiEntry) => {
    const p = path.current
    if (!p || !editor) return
    const use = ai ?? firstAi(ais)
    if (!use) {
      setSettings('ai')
      return setStatus('使える AI がない。設定（⌘,）の AI で確かめる')
    }
    const ids = targetIds(target, targetSentenceIds(editor), store.outline, store.derived)
    if (target !== 'document' && !ids.length) return setStatus('文にカーソルがない')
    clearTimeout(timer.current)
    await sync() // 書きかけを正本に書いてから
    const o = store.outline
    const source = outlineToLean(o)
    const srcKeys = commandKeys(source)
    // 今の Lean のエラー（正本を書いた版の診断）
    const nowErrors = source === lastText.current ? diagsRef.current.filter((d) => d.severity === 1).map((d) => describeError(srcKeys, { line: d.range.start.line, message: d.message })) : []
    const title = `${cmd.title}：${baseName(p)}（${targetLabels[target]}${ids.length ? ` ${ids.length} 文` : ''}・${use.name}）`
    const same = (r: ResultState | null) => r?.title === title
    const ask = (prompt: string): Promise<string> =>
      invoke('ai_run', { provider: { id: use.id, command: use.command ?? null }, prompt, path: p })
    const firstPrompt = buildPrompt(cmd, o, p, source, ids, nowErrors)
    setReport({ title, text: `${use.name} が考えている…（1〜数分かかる）`, busy: true })
    let text: string
    try {
      text = await ask(firstPrompt)
    } catch (e) {
      return setReport({ title, text: `エラー：${String(e)}`, busy: false })
    }
    if (cmd.output !== 'edits') return setReport({ title, text, busy: false })

    type LeanMsg = { line: number; severity: string; message: string }
    const rowOf = (e: Edit, all: Edit[] = edits): EditRow => {
      const s = o.sentences.find((x) => x.id === e.id)
      const problem = editProblem(o, e, all)
      return {
        key: editKey(e),
        edit: e,
        label: editLabel(e, o),
        text: s ? displayText(s.text, (t) => label(t)) : parentsOfEdit(o, all, e.id),
        old: currentOf(o, e),
        oldEmpty: emptyOld(o, e),
        next: editShow(o, e, all),
        group: linkedGroups(o, all).get(editKey(e)),
        status: problem ? 'unknown' : 'checking',
        errors: problem ?? '',
        accept: false,
      }
    }
    /** 今と同じ案は出さない */
    const changed = (es: Edit[]) => es.filter((e) => !unchanged(o, e))
    let edits = changed(parseEdits(text, cmd.edits))
    let answers = text
    setReport({ title, text: answers, busy: false, edits: edits.map((e) => rowOf(e)) })
    if (!edits.length) return
    try {
      // 入れる前のエラー（案で新しく出たものだけを見るため）
      const base: LeanMsg[] = await invoke('lean_check', { path: p, text: source })
      const old = new Set(base.filter((m) => m.severity === 'error').map((m) => `${srcKeys[m.line]}\u0000${m.message}`))
      for (let round = 0; ; round++) {
        const known = edits.filter((e) => !editProblem(o, e, edits))
        const after = outlineToLean(applyEdits(o, known))
        const keys = commandKeys(after)
        const cand: LeanMsg[] = await invoke('lean_check', { path: p, text: after })
        const fresh = cand.filter((m) => m.severity === 'error' && !old.has(`${keys[m.line]}\u0000${m.message}`))
        const errsOf = (e: Edit) => {
          const ks = editLineKeys(e)
          return fresh.filter((m) => ks.includes(keys[m.line])).map((m) => m.message)
        }
        const mine = new Set(known.flatMap(editLineKeys))
        const broken = fresh.filter((m) => !mine.has(keys[m.line]))
        const rows0 = edits.map((e) => {
          const r = rowOf(e)
          if (r.status === 'unknown') return r
          const errs = errsOf(e)
          return { ...r, status: errs.length ? 'error' : 'ok', errors: errs.join('\n'), accept: !errs.length } as EditRow
        })
        // 新しい文とそれを指す案は一緒に入れる：まとまりの中に通らない案があれば、どれも選ばない
        const badGroups = new Set(rows0.filter((r) => r.status !== 'ok').map((r) => r.group))
        const rows = rows0.map((r) => (badGroups.has(r.group) ? { ...r, accept: false } : r))
        const done = !fresh.length || round >= RETRIES
        setReport((r) =>
          same(r)
            ? {
                ...r!,
                text: answers,
                edits: rows,
                broken: broken.map((m) => describeError(keys, m).slice(2)),
                busy: !done,
                note: done ? undefined : `Lean のエラーを ${use.name} に渡して直させている（${round + 1} 回目）…`,
              }
            : r,
        )
        if (done) return
        // 通らなかった案を、エラーを添えてやり直させる。返ってきた案で置き換える
        const again = await ask(retryPrompt(firstPrompt, answers, fresh.map((m) => describeError(keys, m))))
        answers += `\n\n---\n（Lean のエラーを渡した ${round + 1} 回目の答え）\n\n${again}`
        const next = changed(parseEdits(again, cmd.edits))
        const byKey = new Map(edits.map((e) => [editKey(e), e]))
        for (const e of next) byKey.set(editKey(e), e)
        // 取り下げた案（エラーが出たのに直されなかったもの）は残す（エラーのまま示す）
        edits = [...byKey.values()]
      }
    } catch (e) {
      setReport((r) =>
        same(r)
          ? { ...r!, busy: false, note: undefined, edits: r!.edits!.map((x) => (x.status === 'checking' ? { ...x, status: 'error', errors: `確かめられない：${String(e)}` } : x)) }
          : r,
      )
    }
  }

  /** 選んだ書き換え案を入れる（1回の取り消しで戻る） */
  const applyChosen = () => {
    if (!report?.edits || !editor) return
    const chosen = report.edits.filter((e) => e.accept && e.status !== 'unknown').map((e) => e.edit)
    if (!chosen.length) return
    // 新しい文の仮の ID（new_1 など）を本当の ID に替えて入れる（ADR 0031）
    store.commit(applyEdits(store.outline, realizeIds(store.outline, chosen)), { hint: hintHere(editor) })
    setReport({ ...report, applied: true })
  }

  /** コマンドの題（対象が複数ならパレットに対象ごとに出す） */
  const commandTitle = (c: AiCommand, t: CommandTarget) => (c.targets.length > 1 ? `${c.title}（${targetLabels[t]}）` : c.title)
  const commandEntries = aiCommands.flatMap((c) => c.targets.map((t) => ({ c, t })))
  const pickAi = (c: AiCommand, t: CommandTarget) => {
    setPick({
      placeholder: `どの AI で：${commandTitle(c, t)}`,
      items: ais.map((a) => ({
        key: a.id,
        title: a.name,
        detail: a.detail,
        disabled: a.available ? undefined : '見つからない',
        run: () => void runCommand(c, t, a),
      })),
    })
    setPalette('pick')
  }

  const commands: Command[] = [
    { id: 'docs.open', title: '文書を開く…', keys: '⌘P', run: () => setPalette('docs') },
    { id: 'docs.new', title: '新しい文書…', run: () => void newDoc() },
    { id: 'workspace.open', title: 'ワークスペース（フォルダ）を開く…', run: () => void chooseWorkspace() },
    { id: 'docs.refresh', title: '文書の一覧を読み直す', run: () => workspace && void refreshDocs(workspace) },
    {
      id: 'lean.reload',
      title: 'Lean で確かめ直す（文書を読み直す）',
      disabled: path.current ? undefined : '文書を開いていない',
      run: () => void openDoc(path.current),
    },
    ...commandEntries.map(({ c, t }) => ({
      id: `ai:${c.id}:${t}`,
      title: `${commandTitle(c, t)}（AI）`,
      detail: [firstAi(ais)?.name, c.builtin ? undefined : baseName(c.id)].filter(Boolean).join('　'),
      disabled: c.error ?? (path.current ? undefined : '文書を開いていない'),
      run: () => void runCommand(c, t),
    })),
    {
      id: 'ai.runWith',
      title: 'AI を選んでコマンドを実行…',
      disabled: path.current ? undefined : '文書を開いていない',
      run: () => {
        setPick({
          placeholder: 'どのコマンドを',
          items: commandEntries.map(({ c, t }) => ({
            key: `${c.id}:${t}`,
            title: commandTitle(c, t),
            disabled: c.error,
            run: () => setTimeout(() => pickAi(c, t)),
          })),
        })
        setPalette('pick')
      },
    },
    {
      id: 'ai.commands',
      title: 'AI のコマンドの設定…',
      run: () => {
        void loadCommands(workspace)
        openSettings('commands')
      },
    },
    {
      id: 'ai.settings',
      title: 'AI の設定（使う AI と優先順位）…',
      run: () => {
        setSettings('ai')
        void detectAi()
      },
    },
    {
      id: 'settings.open',
      title: '設定を開く…',
      keys: '⌘,',
      run: () => openSettings(),
    },
    {
      id: 'sentence.claim',
      title: sel?.claimed ? '主張をやめる' : '主張する',
      keys: '⌘Enter',
      disabled: sel ? undefined : '文にカーソルがない',
      run: () => {
        change((s) => void (s.claimed = !s.claimed))
        backToEditor()
      },
    },
    { id: 'view.lean', title: showLean ? 'Lean のソースを隠す' : 'Lean のソースを見る', run: () => setShowLean((s) => !s) },
  ]
  const docItems = docs.map((d) => {
    const rel = d.startsWith(workspace + '/') ? d.slice(workspace.length + 1) : d
    return { key: d, title: baseName(d), detail: rel === baseName(d) ? undefined : rel, run: () => void openDoc(d) }
  })

  const relValue = cur?.rel.kind === 'root' ? null : cur?.rel.kind
  const sentenceOptions = o.sentences.map((s) => ({ id: s.id, label: label(s.id) }))

  // ---- 検索（⌘F）：文ごとに1回、最初の出現で止まる ----
  const hits = search && editor ? searchHits(editor.state.doc, search.query) : []
  const hitIndex = hits.findIndex((h) => h.key === search?.current)
  /** i 番目の文へ（一致した最初の文字を選ぶ。検索欄から離れない） */
  const goHit = (hs: typeof hits, i: number, query: string) => {
    const h = hs[i]
    setSearch({ query, current: h?.key ?? null })
    if (!h || !editor) return
    const r = h.ranges[0]
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, r.from, r.to)).scrollIntoView())
  }
  /** カーソルの位置から dir の向きで最初の文 */
  const fromCursor = (hs: typeof hits, dir: 1 | -1) => {
    const at = editor?.state.selection.from ?? 0
    if (dir > 0) return Math.max(0, hs.findIndex((h) => h.ranges.at(-1)!.to >= at))
    const i = hs.filter((h) => h.ranges[0].from < at).length - 1
    return i < 0 ? hs.length - 1 : i
  }
  const stepSearch = (dir: 1 | -1) => {
    if (!search || !hits.length) return
    const i = hitIndex < 0 ? fromCursor(hits, dir) : (hitIndex + dir + hits.length) % hits.length
    goHit(hits, i, search.query)
  }
  const searchStep = useRef(stepSearch)
  searchStep.current = stepSearch
  const changeQuery = (query: string) => {
    if (!editor) return
    const hs = searchHits(editor.state.doc, query)
    if (!hs.length) return setSearch({ query, current: null })
    // 今の文がまだ合えばそこに、でなければカーソルから先の最初の文
    const keep = hs.findIndex((h) => h.key === search?.current)
    goHit(hs, keep >= 0 ? keep : fromCursor(hs, 1), query)
  }
  const closeSearch = () => {
    setSearch(null)
    backToEditor()
  }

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
      {report && (
        <Result
          result={report}
          onChange={setReport}
          onApply={applyChosen}
          onClose={() => {
            setReport(null)
            backToEditor()
          }}
        />
      )}
      <header>
        <strong>Leanings</strong>
        <button className="ws" onClick={chooseWorkspace} title={workspace}>
          {baseName(workspace) || 'ワークスペース'} ▾
        </button>
        <select
          className="docs"
          value={path.current}
          onFocus={() => workspace && refreshDocs(workspace)}
          onChange={(e) => openDoc(e.target.value)}
        >
          {!docs.includes(path.current) && path.current && <option value={path.current}>{baseName(path.current)}</option>}
          {docs.map((d) => (
            <option key={d} value={d}>
              {d.startsWith(workspace + '/') ? d.slice(workspace.length + 1) : d}
            </option>
          ))}
        </select>
        <button className="ws" onClick={newDoc}>
          ＋ 新しい文書
        </button>
        <span className="path" />
        {store.clip && (
          <span className="clip">
            {store.clip.mode === 'move' ? '切り取り中' : '写し中'}：{label(store.clip.ids[0])}{store.clip.ids.length > 1 ? ` ほか${store.clip.ids.length - 1}文` : ''}（⌘V で置く）
          </span>
        )}
        <span className="status">{status}</span>
        <button className="ws" onClick={() => openSettings()} title="設定（⌘,）">
          設定
        </button>
      </header>
      <main>
        <div className="editor-col">
          {search && (
            <div className="search-bar">
              <input
                ref={searchInput}
                autoFocus
                placeholder="文書の中を探す"
                value={search.query}
                onChange={(e) => changeQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    stepSearch(e.shiftKey ? -1 : 1)
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    closeSearch()
                  }
                }}
              />
              <span className="search-count">
                {search.query ? (hits.length ? `${hitIndex < 0 ? '?' : hitIndex + 1} / ${hits.length}` : '見つからない') : ''}
              </span>
              <button className="link" title="前の文（⇧Enter・⇧⌘G）" disabled={!hits.length} onClick={() => stepSearch(-1)}>
                ↑
              </button>
              <button className="link" title="次の文（Enter・⌘G）" disabled={!hits.length} onClick={() => stepSearch(1)}>
                ↓
              </button>
              <button className="link" title="閉じる（Esc）" onClick={closeSearch}>
                ×
              </button>
            </div>
          )}
          <div className="editor-wrap">
            <EditorContent editor={editor} className="editor" />
          </div>
        </div>
        <aside>
          <section>
            <h3>選択中の文</h3>
            {cur && sel ? (
              <>
                <div className="muted">ID: {sel.id}</div>
                <label>
                  <input
                    type="checkbox"
                    checked={sel.claimed}
                    onChange={(e) => {
                      change((s) => void (s.claimed = e.target.checked))
                      backToEditor(e.target)
                    }}
                  />
                  主張する（⌘Enter）
                </label>
                {lastDoc.current && establishedOf(lastDoc.current).has(sel.id) && (
                  <div className="proved">確立している（定理）。主張しなくても ⊢ を緑で出す</div>
                )}
                <div className="formal">
                  <div>形式化（Lean の項。名詞なら述語でよい）{sel.formal?.trim() ? ' ✓' : ''}</div>
                  <textarea
                    value={sel.formal ?? ''}
                    placeholder="例：∀ x, 食器 x → 耐久財 x"
                    onChange={(e) => change((s) => void (s.formal = e.target.value || null))}
                  />
                  {extraErrors[`formal:${sel.id}`] && <div className="error">{extraErrors[`formal:${sel.id}`]}</div>}
                </div>
                <div className="formal">
                  <div>証明（Lean の項。文書の文を仮定 h_&lt;ID&gt; に置いて確かめ、使った文を前提の組にする）</div>
                  {sel.formal?.trim() ? (
                    (() => {
                      const ps = proveStatus(sel.id)
                      return (
                        <>
                          <textarea
                            value={sel.proof ?? ''}
                            placeholder={'例：⟨‹s_a›, h_s_b⟩\nby simp_all'}
                            onChange={(e) => change((s) => void (s.proof = e.target.value || null), { render: false })}
                          />
                          {ps.err && <div className="error">{ps.err}</div>}
                          {sel.proof?.trim() && !ps.err && ps.done && (
                            <div className="proved">
                              証明済み。{ps.premises.length ? `使った前提：${ps.premises.map(label).join('、')}` : '前提なしで成り立つ'}
                            </div>
                          )}
                          {sel.proof?.trim() && !ps.err && ps.done && unestablished(ps.premises).length > 0 && (
                            <div className="muted">
                              条件付き（前提がまだ確立していない：{unestablished(ps.premises).map(label).join('、')}）
                            </div>
                          )}
                        </>
                      )
                    })()
                  ) : (
                    <div className="muted">文を形式化（✓）すると証明を書ける</div>
                  )}
                </div>
                {cur.parent && relValue && (
                  <div className="froms">
                    <div>親「{label(cur.parent)}」との関係</div>
                    <select
                      value={relValue}
                      onChange={(e) => {
                        setRel(e.target.value as 'premise' | ItemKind)
                        backToEditor(e.target)
                      }}
                    >
                      {(Object.keys(relLabels) as ('premise' | ItemKind)[]).map((k) => (
                        <option key={k} value={k}>
                          {relLabels[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="froms">
                  <div>この文が出てくる場所</div>
                  {placesOf(sel.id).length === 0 && <div className="muted">根（ほかの文の子ではない）</div>}
                  {placesOf(sel.id).map((pl, i) => (
                    <button
                      key={i}
                      className="from place"
                      onClick={() => {
                        store.renderer?.({ id: sel.id, parent: pl.parent, offset: 0 })
                        editor?.commands.focus()
                      }}
                    >
                      「{label(pl.parent)}」の {pl.sym}
                    </button>
                  ))}
                </div>
                <div className="froms">
                  <div>この文の前提（組ごとに、組の前提がすべて成り立てばこの文が成り立つ）</div>
                  {sel.froms.map((g, gi) => {
                    const key = proofKey(g)
                    const st = proofStatus(sel.id, g)
                    const unformal = [...g, sel.id].filter((x) => !formalOf(x))
                    const proofText = sel.proofs[key] ?? ''
                    return (
                      <div key={gi} className="group">
                        <div className="group-head">
                          <span>組 {gi + 1}</span>
                          <span className={st.done ? 'proved' : 'muted'}>
                            {st.done
                              ? unestablished(g).length
                                ? '証明済み（条件付き）'
                                : '証明済み'
                              : proofText.trim()
                                ? '証明を書きかけ'
                                : '引き受け（⇐）'}
                          </span>
                        </div>
                        {g.map((f) => (
                          <div key={f} className="from">
                            <span>{label(f)}</span>
                            <button
                              onClick={(e) => {
                                pullTexts(editor!)
                                store.commit(removeRel(store.outline, sel.id, { kind: 'premise', group: gi }, f), {
                                  hint: hintHere(editor!),
                                })
                                backToEditor(e.currentTarget)
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        <code className="prop">{[...g, sel.id].join(' → ')}</code>
                        {!proofText.trim() ? null : unformal.length === 0 ? (
                          <>
                            <textarea
                              value={proofText}
                              placeholder={'証明（Lean の項）。例：\nby\nintro h1 h2\nexact …'}
                              onChange={(e) =>
                                change(
                                  (s) => {
                                    if (e.target.value) s.proofs[key] = e.target.value
                                    else delete s.proofs[key]
                                  },
                                  { render: false },
                                )
                              }
                            />
                            {st.err && <div className="error">{st.err}</div>}
                          </>
                        ) : (
                          <div className="muted">
                            組の文がすべて形式化（✓）されると証明を書ける。未形式化：{unformal.map(label).join('、')}
                          </div>
                        )}
                        <SentenceSelect
                          label="この組に前提を追加…"
                          options={sentenceOptions.filter((s) => s.id !== sel.id && !g.includes(s.id))}
                          onPick={(id, el) => {
                            addPremise(id, gi)
                            backToEditor(el)
                          }}
                        />
                      </div>
                    )
                  })}
                  <SentenceSelect
                    label={sel.froms.length ? '別の組（別の導き方）で前提を追加…' : '前提を追加…'}
                    options={sentenceOptions.filter((s) => s.id !== sel.id)}
                    onPick={(id, el) => {
                      addPremise(id, sel.froms.length)
                      backToEditor(el)
                    }}
                  />
                </div>
              </>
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

/** 証明が使った前提（ADR 0019）：結論の ID → 前提の ID */
function derivedOf(doc: DocJson): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const s of doc.sentences) {
    const p = (s.proofs ?? []).find((p) => p.derived)
    if (p?.premises.length) m.set(s.id, p.premises)
  }
  return m
}

function baseName(p: string): string {
  return p.slice(p.lastIndexOf('/') + 1)
}

/** 表示の設定（前に開いていたワークスペースと文書）。読めなくても動く */
function remember(key: string, value: string) {
  try {
    localStorage.setItem(`leanings.${key}`, value)
  } catch {}
}

function recall(key: string): string | null {
  try {
    return localStorage.getItem(`leanings.${key}`)
  } catch {
    return null
  }
}

function SentenceSelect(props: {
  label: string
  options: { id: string; label: string }[]
  onPick: (id: string, el: HTMLSelectElement) => void
}) {
  return (
    <select value="" onChange={(e) => e.target.value && props.onPick(e.target.value, e.target)}>
      <option value="">{props.label}</option>
      {props.options.map((s) => (
        <option key={s.id} value={s.id}>
          {s.label || '（空の文）'}
        </option>
      ))}
    </select>
  )
}
