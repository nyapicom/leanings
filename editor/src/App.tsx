import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { invoke } from '@tauri-apps/api/core'
import { LeanClient, type Diagnostic } from './lsp'
import { groupsAdd, proofKey, outlineFromLean, outlineToLean, type DocJson, type Groups, type Outline, type SentenceJson } from './model'
import {
  Doc,
  EmptySentenceBackspace,
  SentenceEnter,
  SentenceClipboard,
  LeanLink,
  LinkSuggest,
  SentenceItem,
  Status,
  allSentences,
  currentItem,
  Relations,
  editorContentFromOutline,
  movePremiseUnder,
  parentRelation,
  parentRelationLabels,
  setParentRelation,
  type ParentRelation,
  outlineFromEditor,
  relationsKey,
  statusKey,
} from './editor'

const DEBOUNCE_MS = 400

type Selected = {
  pos: number
  id: string
  claimed: boolean
  froms: Groups
  formal: string | null
  proofs: Record<string, string>
  parent: { id: string; kind: ParentRelation } | null
} | null

export default function App() {
  const lean = useRef(new LeanClient())
  const path = useRef('')
  const base = useRef<Outline>({ header: 'import Leanings', roots: [], rawAfter: {} })
  const lastText = useRef('')
  const version = useRef(1)
  const timer = useRef<number | undefined>(undefined)
  const sentencesRef = useRef<SentenceJson[]>([])
  const [status, setStatus] = useState('起動中…')
  const [problems, setProblems] = useState<string[]>([])
  const [diags, setDiags] = useState<Diagnostic[]>([])
  const [selected, setSelected] = useState<Selected>(null)
  const [, setTick] = useState(0)
  const [showLean, setShowLean] = useState(false)
  /** 形式化（`formal:<ID>`）と証明（`proof:<ID>|<proofKey>`）のエラー */
  const [extraErrors, setExtraErrors] = useState<Record<string, string>>({})

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ document: false, listItem: false, link: false, codeBlock: false, heading: false, blockquote: false, horizontalRule: false, orderedList: false }),
      Doc,
      SentenceItem,
      LeanLink,
      LinkSuggest,
      Status,
      Relations,
      EmptySentenceBackspace,
      SentenceEnter,
      SentenceClipboard,
    ],
    content: { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }] },
    onUpdate: () => {
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => sync(), DEBOUNCE_MS)
      setTick((t) => t + 1)
    },
    onSelectionUpdate: ({ editor }) => updateSelected(editor),
  })

  // 開発時はブラウザから操作して確かめられるように
  if (import.meta.env.DEV && editor) (window as unknown as { editor: Editor }).editor = editor

  const updateSelected = (ed: Editor) => {
    const it = currentItem(ed)
    if (!it) return setSelected(null)
    const rel = parentRelation(ed.state.doc, it.pos)
    setSelected({
      pos: it.pos,
      id: it.node.attrs.id,
      claimed: it.node.attrs.claimed,
      froms: it.node.attrs.froms,
      formal: it.node.attrs.formal,
      proofs: it.node.attrs.proofs ?? {},
      parent: rel && { id: rel.id, kind: rel.kind },
    })
  }

  /** Lean の結果を画面に反映する */
  const lastDoc = useRef<DocJson | null>(null)
  const applyDoc = useCallback(
    (doc: DocJson, ds: Diagnostic[]) => {
      lastDoc.current = doc
      sentencesRef.current = doc.sentences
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
      editor.view.dispatch(
        editor.state.tr
          .setMeta(statusKey, errors)
          .setMeta(relationsKey, { proofs: doc.arrows.filter((a) => a.kind === 'proof'), done }),
      )
    },
    [editor],
  )

  /** エディタの内容を正本（Lean ファイル）に書き、Lean に確かめさせる */
  const sync = useCallback(async () => {
    if (!editor || !path.current) return
    const outline = outlineFromEditor(editor.getJSON(), base.current)
    const text = outlineToLean(outline)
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
  }, [editor, applyDoc])

  const diagsRef = useRef<Diagnostic[]>([])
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
        base.current = outlineFromLean(text, doc)
        editor.commands.setContent(editorContentFromOutline(base.current), { emitUpdate: false })
        applyDoc(doc, diagsRef.current)
        setStatus(`開いた（${Math.round(performance.now() - t0)} ms）`)
      } catch (e) {
        setStatus(`エラー：${typeof e === 'string' ? e : JSON.stringify(e)}`)
      }
    })()
  }, [editor, applyDoc])

  const setAttrs = (attrs: Partial<{ claimed: boolean; froms: Groups; formal: string | null; proofs: Record<string, string> }>) => {
    if (!editor || !selected) return
    editor
      .chain()
      .command(({ tr }) => {
        const node = tr.doc.nodeAt(selected.pos)
        if (!node) return false
        tr.setNodeMarkup(selected.pos, undefined, { ...node.attrs, ...attrs })
        return true
      })
      .run()
    updateSelected(editor)
  }

  /**
   * 右の欄で操作したら、編集中の文へフォーカスを戻す。選択欄にフォーカスが残ると、
   * 打った文字で選択肢が選ばれて関係が変わってしまう（WKWebView）
   */
  const backToEditor = (el?: EventTarget | null) => {
    if (el instanceof HTMLElement) el.blur()
    editor?.commands.focus()
  }

  /** 前提を組 group に足し（組の数なら新しい組）、その文を子へ移す */
  const addPremise = (id: string, group: number) => {
    if (!editor || !selected) return
    setAttrs({ froms: groupsAdd(selected.froms, id, group) })
    if (movePremiseUnder(editor, selected.pos, id)) updateSelected(editor)
  }

  /** 組の証明（ADR 0011）の状態 */
  const proofStatus = (id: string, group: string[]) => {
    const key = proofKey(group)
    const err = extraErrors[`proof:${id}|${key}`]
    const p = lastDoc.current?.sentences.find((s) => s.id === id)?.proofs?.find((p) => proofKey(p.premises) === key)
    return { err, done: !!p?.done && !err }
  }

  /** 組の前提だけを使って、この文を結論にする定理（Lean に直接書いたもの） */
  const proofsOf = (id: string, group: string[]) => {
    const byThm = new Map<string, string[]>()
    for (const a of lastDoc.current?.arrows ?? []) {
      if (a.kind === 'proof' && a.dst === id && a.via) byThm.set(a.via, [...(byThm.get(a.via) ?? []), a.src])
    }
    return [...byThm].filter(([, srcs]) => srcs.every((s) => group.includes(s))).map(([t]) => t)
  }

  const sentences = editor ? allSentences(editor) : []
  const labelOf = (id: string) => sentences.find((s) => s.id === id)?.label || id
  const otherDiags = diags.filter((d) => d.severity === 1)

  return (
    <div className="app">
      <header>
        <strong>Leanings</strong>
        <span className="path">{path.current}</span>
        <span className="status">{status}</span>
      </header>
      <main>
        <div className="editor-wrap">
          <EditorContent editor={editor} className="editor" />
        </div>
        <aside>
          <section>
            <h3>選択中の文</h3>
            {selected ? (
              <>
                <div className="muted">ID: {selected.id}</div>
                <label>
                  <input type="checkbox" checked={selected.claimed} onChange={(e) => {
                      setAttrs({ claimed: e.target.checked })
                      backToEditor(e.target)
                    }} />
                  主張する（⌘Enter）
                </label>
                <div className="formal">
                  <div>
                    形式化（Lean の項。名詞なら述語でよい）{selected.formal?.trim() ? ' ✓' : ''}
                  </div>
                  <textarea
                    value={selected.formal ?? ''}
                    placeholder="例：∀ x, 食器 x → 耐久財 x"
                    onChange={(e) => setAttrs({ formal: e.target.value || null })}
                  />
                  {extraErrors[`formal:${selected.id}`] && <div className="error">{extraErrors[`formal:${selected.id}`]}</div>}
                </div>
                {selected.parent && (
                  <div className="froms">
                    <div>親「{labelOf(selected.parent.id)}」との関係</div>
                    <select
                      value={selected.parent.kind}
                      onChange={(e) => {
                        if (!editor) return
                        setParentRelation(editor, selected.pos, e.target.value as ParentRelation)
                        updateSelected(editor)
                        backToEditor(e.target)
                      }}
                    >
                      {(Object.keys(parentRelationLabels) as ParentRelation[]).map((k) => (
                        <option key={k} value={k}>
                          {parentRelationLabels[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="froms">
                  <div>この文の前提（組ごとに、組の前提がすべて成り立てばこの文が成り立つ）</div>
                  {selected.froms.map((g, gi) => {
                    const thms = proofsOf(selected.id, g)
                    const key = proofKey(g)
                    const st = proofStatus(selected.id, g)
                    const unformal = [...g, selected.id].filter((x) => !sentences.find((s) => s.id === x)?.formal)
                    const proofText = selected.proofs[key] ?? ''
                    return (
                      <div key={gi} className="group">
                        <div className="group-head">
                          <span>組 {gi + 1}</span>
                          <span className={st.done || thms.length ? 'proved' : 'muted'}>
                            {st.done
                              ? '証明済み'
                              : thms.length
                                ? `証明あり（${thms.join('、')}）`
                                : proofText.trim()
                                  ? '証明を書きかけ'
                                  : '引き受け（⇐）'}
                          </span>
                        </div>
                        {g.map((f) => (
                          <div key={f} className="from">
                            <span>{labelOf(f)}</span>
                            <button
                              onClick={(e) => {
                                setAttrs({
                                  froms: selected.froms.map((h, hi) => (hi === gi ? h.filter((x) => x !== f) : h)).filter((h) => h.length),
                                })
                                backToEditor(e.currentTarget)
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        <code className="prop">{[...g, selected.id].join(' → ')}</code>
                        {unformal.length === 0 ? (
                          <>
                            <textarea
                              value={proofText}
                              placeholder={'証明（Lean の項）。例：\nby\nintro h1 h2\nexact …'}
                              onChange={(e) => {
                                const proofs = { ...selected.proofs }
                                if (e.target.value) proofs[key] = e.target.value
                                else delete proofs[key]
                                setAttrs({ proofs })
                              }}
                            />
                            {st.err && <div className="error">{st.err}</div>}
                          </>
                        ) : (
                          <div className="muted">
                            組の文がすべて形式化（✓）されると証明を書ける。未形式化：{unformal.map(labelOf).join('、')}
                          </div>
                        )}
                        <PremiseSelect
                          label="この組に前提を追加…"
                          options={sentences.filter((s) => s.id !== selected.id && !g.includes(s.id))}
                          onPick={(id, el) => {
                            addPremise(id, gi)
                            backToEditor(el)
                          }}
                        />
                      </div>
                    )
                  })}
                  <PremiseSelect
                    label={selected.froms.length ? '別の組（別の導き方）で前提を追加…' : '前提を追加…'}
                    options={sentences.filter((s) => s.id !== selected.id)}
                    onPick={(id, el) => {
                      addPremise(id, selected.froms.length)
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
            {problems.length === 0 && otherDiags.length === 0 && <div className="muted">なし</div>}
            {problems.map((p, i) => (
              <div key={i} className="problem">{p}</div>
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

function PremiseSelect(props: {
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
