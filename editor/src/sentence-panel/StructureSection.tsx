// 右パネル下部の折りたたみサブ領域：親との関係・同値類・出てくる場所（ADR 0032・0135）。
import { useMemo, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { T } from '../i18n/index.ts'
import { allRelations, relationKind, type BuiltinKind, type DocJson, type ItemKind, type Outline, type Sentence } from '../model.ts'
import { store } from '../store.ts'
import { provedEquiv } from '../layout.ts'
import { provedGroups } from '../leanResult.ts'
import { setRelation, type Current } from '../editor/index.ts'

/** 親との関係の選び方（ADR 0006〜0010） */
const relLabels: Record<'premise' | BuiltinKind, string> = T.panel.relLabels

export function StructureSection(props: {
  editor: Editor
  cur: Current
  sel: Sentence
  outline: Outline
  doc: DocJson | null
  established: Set<string>
  label: (id: string) => string
  backToEditor: (el?: EventTarget | null) => void
}) {
  const { editor, cur, sel, outline: o, doc, established, label, backToEditor } = props
  const [open, setOpen] = useState(false)

  /** この文が出てくる場所（親と関係）。逆向きにたどる */
  const places = useMemo(() => {
    const out: { parent: string; sym: string }[] = []
    for (const s of o.sentences) {
      for (const g of s.froms) if (g.includes(sel.id)) out.push({ parent: s.id, sym: '∵' })
      for (const it of s.items) if (it.id === sel.id) out.push({ parent: s.id, sym: it.kind === '-' ? '−' : it.kind })
    }
    return out
  }, [o, sel.id])

  const relValue = cur.rel.kind === 'root' || cur.rel.kind === '⇔' || cur.rel.kind === 'def' ? null : cur.rel.kind
  const equiv = (store.layout.equiv.get(sel.id) ?? []).filter((x) => x !== sel.id)
  const setRel = (kind: 'premise' | ItemKind) => setRelation(editor, kind)

  return (
    <div className={`panel-sub-section${open ? ' open' : ''}`}>
      <button
        type="button"
        className="panel-sub-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="panel-sub-label">
          <span className="panel-sub-caret" aria-hidden>{open ? '▾' : '▸'}</span>
          {T.panel.subStructure}
        </span>
        {(equiv.length > 0 || places.length > 1) && (
          <span className="panel-sub-meta">
            {[equiv.length > 0 ? '⇔' : '', places.length > 1 ? T.panel.placesCount(places.length) : '']
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </button>
      {open && (
        <div className="panel-sub-body">
          {cur.parent && relValue && (
            <div className="froms">
              <div className="sub" title={T.panel.parentTitle(label(cur.parent))}>{T.panel.relation}</div>
              <select
                value={relValue}
                onChange={(e) => {
                  setRel(e.target.value as 'premise' | ItemKind)
                  backToEditor(e.target)
                }}
              >
                {/* ⌥1〜⌥7 と同じ順：その他、組み込みの関係、順序、宣言した関係（ADR 0099・0109） */}
                <option value="•">{relLabels['•']}</option>
                {(Object.keys(relLabels) as ('premise' | ItemKind)[])
                  .filter((k) => k !== '•')
                  .map((k) => (
                    <option key={k} value={k}>
                      {relLabels[k as keyof typeof relLabels]}
                    </option>
                  ))}
                {allRelations(o)
                  .filter((r) => r.name === 'order')
                  .map((r) => (
                    <option key={r.name} value={relationKind(r.name)}>
                      {`${r.symbol} ${r.label}`}
                    </option>
                  ))}
                {allRelations(o)
                  .filter((r) => r.name !== 'order')
                  .map((r) => (
                    <option key={r.name} value={relationKind(r.name)}>
                      {`${r.symbol} ${r.label}`}
                    </option>
                  ))}
              </select>
            </div>
          )}
          {equiv.length > 0 && (
            <div className="froms">
              <div className="sub" title={T.panel.equivTitle}>{T.panel.equiv}</div>
              {equiv.map((x) => (
                <button
                  key={x}
                  className="from place"
                  onClick={() => {
                    store.jump({ id: x, offset: 0 })
                    editor.commands.focus()
                  }}
                >
                  {label(x)}
                </button>
              ))}
              {provedEquiv(store.layout.equiv, new Set(doc ? provedGroups(doc) : [])).has(sel.id) ? (
                <div className="proved">{T.panel.equivProved(established.has(sel.id))}</div>
              ) : (
                <div className="muted">{T.panel.equivWritten}</div>
              )}
            </div>
          )}
          <div className="froms">
            <div className="sub">{T.panel.places}</div>
            {places.length === 0 && <div className="muted">{T.panel.root}</div>}
            {places.map((pl, i) => (
              <button
                key={i}
                className="from place"
                onClick={() => {
                  store.jump({ id: sel.id, parent: pl.parent, offset: 0 })
                  editor.commands.focus()
                }}
              >
                {T.panel.placeOf(label(pl.parent), pl.sym)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
