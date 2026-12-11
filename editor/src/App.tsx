import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { invoke } from '@tauri-apps/api/core'
import { LeanClient, type Diagnostic } from './lsp'
import { outlineFromLean, outlineToLean, type ArrowJson, type DocJson, type Outline, type SentenceJson } from './model'
import {
  Doc,
  LeanLink,
  LinkSuggest,
  SentenceItem,
  Status,
  allSentences,
  currentItem,
  editorContentFromOutline,
  outlineFromEditor,
  statusKey,
} from './editor'

const DEBOUNCE_MS = 400

type Selected = { pos: number; id: string; claimed: boolean; froms: string[] } | null

export default function App() {
  const lean = useRef(new LeanClient())
  const path = useRef('')
  const base = useRef<Outline>({ header: 'import Leanings', roots: [], rawAfter: {} })
  const lastText = useRef('')
  const version = useRef(1)
  const timer = useRef<number | undefined>(undefined)
  const sentencesRef = useRef<SentenceJson[]>([])
  const [status, setStatus] = useState('起動中…')
  const [arrows, setArrows] = useState<ArrowJson[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [diags, setDiags] = useState<Diagnostic[]>([])
  const [selected, setSelected] = useState<Selected>(null)
  const [tick, setTick] = useState(0)
  const [showLean, setShowLean] = useState(false)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ document: false, listItem: false, link: false, codeBlock: false, heading: false, blockquote: false, horizontalRule: false, orderedList: false }),
      Doc,
      SentenceItem,
      LeanLink,
      LinkSuggest,
      Status,
    ],
    content: { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }] },
    onUpdate: () => {
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => sync(), DEBOUNCE_MS)
      setTick((t) => t + 1)
    },
    onSelectionUpdate: ({ editor }) => updateSelected(editor),
  })

  const updateSelected = (ed: Editor) => {
    const it = currentItem(ed)
    setSelected(it ? { pos: it.pos, id: it.node.attrs.id, claimed: it.node.attrs.claimed, froms: it.node.attrs.froms } : null)
  }

  /** Lean の結果を画面に反映する */
  const lastDoc = useRef<DocJson | null>(null)
  const applyDoc = useCallback(
    (doc: DocJson, ds: Diagnostic[]) => {
      lastDoc.current = doc
      sentencesRef.current = doc.sentences
      setArrows(doc.arrows)
      setProblems(doc.problems)
      if (!editor) return
      // エラーを文に結びつける（エラーの行を含む文）
      const errors: Record<string, string> = {}
      for (const d of ds) {
        if (d.severity !== 1) continue
        const s = doc.sentences.find((s) => s.range.start.line <= d.range.start.line && d.range.start.line <= s.range.end.line)
        if (s) errors[s.id] = (errors[s.id] ? errors[s.id] + '\n' : '') + d.message
      }
      editor.view.dispatch(editor.state.tr.setMeta(statusKey, errors))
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

  const setAttrs = (attrs: Partial<{ claimed: boolean; froms: string[] }>) => {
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
        <EditorWithArrows editor={editor} arrows={arrows} tick={tick} />
        <aside>
          <section>
            <h3>選択中の文</h3>
            {selected ? (
              <>
                <div className="muted">ID: {selected.id}</div>
                <label>
                  <input type="checkbox" checked={selected.claimed} onChange={(e) => setAttrs({ claimed: e.target.checked })} />
                  主張する（⌘Enter）
                </label>
                <div className="froms">
                  <div>この文の根拠（これらが成り立つならこの文が成り立つ）</div>
                  {selected.froms.map((f) => (
                    <div key={f} className="from">
                      <span>{labelOf(f)}</span>
                      <button onClick={() => setAttrs({ froms: selected.froms.filter((x) => x !== f) })}>×</button>
                    </div>
                  ))}
                  <select
                    value=""
                    onChange={(e) => e.target.value && setAttrs({ froms: [...selected.froms, e.target.value] })}
                  >
                    <option value="">根拠を追加…</option>
                    {sentences
                      .filter((s) => s.id !== selected.id && !selected.froms.includes(s.id))
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label || '（空の文）'}
                        </option>
                      ))}
                  </select>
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

/** エディタと、その右側に重ねた矢印 */
function EditorWithArrows({ editor, arrows, tick }: { editor: Editor | null; arrows: ArrowJson[]; tick: number }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [paths, setPaths] = useState<{ d: string; kind: string; key: string }[]>([])
  const [size, setSize] = useState({ w: 0, h: 0 })

  const layout = useCallback(() => {
    const w = wrap.current
    if (!w) return
    const box = w.getBoundingClientRect()
    const yOf = (id: string) => {
      const p = w.querySelector(`li[data-id="${id}"] > p`)
      if (!p) return null
      const r = p.getBoundingClientRect()
      return r.top - box.top + w.scrollTop + r.height / 2
    }
    const x = box.width - 24
    // 同じ2文の間の矢印は1本にまとめる（follows を優先）
    const uniq = new Map<string, ArrowJson>()
    for (const a of arrows) if (!uniq.has(a.src + '>' + a.dst) || a.kind === 'follows') uniq.set(a.src + '>' + a.dst, a)
    const out: { d: string; kind: string; key: string }[] = []
    for (const a of uniq.values()) {
      const y1 = yOf(a.src)
      const y2 = yOf(a.dst)
      if (y1 === null || y2 === null) continue
      const bulge = Math.min(140, 24 + Math.abs(y2 - y1) * 0.25)
      out.push({ d: `M ${x - 8} ${y1} C ${x + bulge - 40} ${y1}, ${x + bulge - 40} ${y2}, ${x - 8} ${y2}`, kind: a.kind, key: a.src + '>' + a.dst })
    }
    setPaths(out)
    setSize({ w: box.width, h: w.scrollHeight })
  }, [arrows])

  useLayoutEffect(() => {
    layout()
  }, [layout, tick, editor])

  useEffect(() => {
    window.addEventListener('resize', layout)
    return () => window.removeEventListener('resize', layout)
  }, [layout])

  return (
    <div className="editor-wrap" ref={wrap}>
      <EditorContent editor={editor} className="editor" />
      <svg className="arrows" width={size.w} height={size.h}>
        <defs>
          <marker id="head-follows" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="head-follows" />
          </marker>
          <marker id="head-proof" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="head-proof" />
          </marker>
        </defs>
        {paths.map((p) => (
          <path key={p.key} d={p.d} className={`arrow ${p.kind}`} markerEnd={`url(#head-${p.kind})`} />
        ))}
      </svg>
    </div>
  )
}
