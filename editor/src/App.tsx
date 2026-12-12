import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { invoke } from '@tauri-apps/api/core'
import { LeanClient, type Diagnostic } from './lsp'
import { outlineFromLean, outlineToLean, proofKey, type DocJson, type ItemKind, type SentenceJson } from './model.ts'
import { addRel, get, removeRel, update } from './ops.ts'
import type { Rel } from './layout.ts'
import { store } from './store.ts'
import { imeLog, installImeLog } from './imelog.ts'
import {
  Doc,
  LeanLink,
  LinkSuggest,
  Proved,
  SentenceItem,
  SentenceKeys,
  Status,
  currentOcc,
  hintHere,
  labelOf,
  provedKey,
  pullTexts,
  render,
  statusKey,
  whenNotComposing,
} from './editor.ts'

const DEBOUNCE_MS = 400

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
  SentenceKeys,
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
  /** 形式化（`formal:<ID>`）と証明（`proof:<ID>|<proofKey>`）のエラー */
  const [extraErrors, setExtraErrors] = useState<Record<string, string>>({})
  const lastDoc = useRef<DocJson | null>(null)
  const diagsRef = useRef<Diagnostic[]>([])

  const editor = useEditor({
    extensions,
    content: initialContent,
    onUpdate: ({ editor }) => {
      if (!store.rendering) pullTexts(editor)
    },
    onSelectionUpdate: () => setTick((t) => t + 1),
  })

  // 開発時はブラウザから操作して確かめられるように
  if (import.meta.env.DEV && editor) {
    Object.assign(window, { editor, store })
    installImeLog(editor)
  }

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
          add(extraErrs, e.kind === 'formal' ? `formal:${e.id}` : `proof:${e.id}|${proofKey(e.premises ?? [])}`, d.message)
        }
      }
      setExtraErrors(extraErrs)
      const done = doc.sentences.flatMap((s) => (s.proofs ?? []).filter((p) => p.done).map((p) => `${s.id}|${proofKey(p.premises)}`))
      imeLog('applyDoc')
      whenNotComposing(editor, () => editor.view.dispatch(editor.state.tr.setMeta(statusKey, errors).setMeta(provedKey, done)))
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

  // 起動：既定の文書を開く（1回だけ）
  const started = useRef(false)
  useEffect(() => {
    if (!editor || started.current) return
    started.current = true
    ;(async () => {
      try {
        const p: string = await invoke('default_doc_path')
        path.current = p
        const text: string = await invoke('read_file', { path: p })
        lastText.current = text
        const t0 = performance.now()
        setStatus('Lean を起動中…')
        await lean.current.start(p)
        lean.current.open(text, 1)
        await lean.current.waitDone(1)
        const doc = await lean.current.getDoc()
        store.load(outlineFromLean(text, doc))
        applyDoc(doc, diagsRef.current)
        setStatus(`開いた（${Math.round(performance.now() - t0)} ms）`)
      } catch (e) {
        setStatus(`エラー：${typeof e === 'string' ? e : JSON.stringify(e)}`)
      }
    })()
  }, [editor, applyDoc])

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
    const p = lastDoc.current?.sentences.find((s) => s.id === id)?.proofs?.find((p) => proofKey(p.premises) === key)
    return { err, done: !!p?.done && !err }
  }

  const relValue = cur?.rel.kind === 'root' ? null : cur?.rel.kind
  const sentenceOptions = o.sentences.map((s) => ({ id: s.id, label: label(s.id) }))

  return (
    <div className="app">
      <header>
        <strong>Leanings</strong>
        <span className="path">{path.current}</span>
        {store.clip && (
          <span className="clip">
            {store.clip.mode === 'move' ? '切り取り中' : '写し中'}：{label(store.clip.id)}（⌘V で置く）
          </span>
        )}
        <span className="status">{status}</span>
      </header>
      <main>
        <div className="editor-wrap">
          <EditorContent editor={editor} className="editor" />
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
                <div className="formal">
                  <div>形式化（Lean の項。名詞なら述語でよい）{sel.formal?.trim() ? ' ✓' : ''}</div>
                  <textarea
                    value={sel.formal ?? ''}
                    placeholder="例：∀ x, 食器 x → 耐久財 x"
                    onChange={(e) => change((s) => void (s.formal = e.target.value || null))}
                  />
                  {extraErrors[`formal:${sel.id}`] && <div className="error">{extraErrors[`formal:${sel.id}`]}</div>}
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
                            {st.done ? '証明済み' : proofText.trim() ? '証明を書きかけ' : '引き受け（⇐）'}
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
                        {unformal.length === 0 ? (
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
