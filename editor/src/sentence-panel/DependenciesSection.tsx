// 右パネル下部の折りたたみサブ領域：乗っているもの（ADR 0045）・土台にしているもの（ADR 0048）。
import { useMemo, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { T } from '../i18n/index.ts'
import { isTypical, normalityOf, type Outline, type SentenceJson } from '../model.ts'
import { get } from '../ops.ts'
import { store } from '../store.ts'
import { definedUsers, dependents, foundation } from '../foundation.ts'
import { highlightKey } from '../editor/index.ts'

export function DependenciesSection(props: {
  o: Outline
  id: string
  docSentenceMap: ReadonlyMap<string, SentenceJson>
  usedMap: ReadonlyMap<string, string[]>
  established: Set<string>
  label: (id: string) => string
  editor: Editor
}) {
  const [open, setOpen] = useState(false)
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
          {T.panel.subDependencies}
        </span>
      </button>
      {open && (
        <div className="panel-sub-body">
          <Foundation {...props} />
          <Dependents o={props.o} id={props.id} usedMap={props.usedMap} label={props.label} editor={props.editor} />
        </div>
      )}
    </div>
  )
}

/** この文が乗っているもの（ADR 0045）：前提をたどって、確立していない土台を示す */
function Foundation(props: {
  o: Outline
  id: string
  docSentenceMap: ReadonlyMap<string, SentenceJson>
  usedMap: ReadonlyMap<string, string[]>
  established: Set<string>
  label: (id: string) => string
  editor: Editor
}) {
  const { o, id, docSentenceMap, usedMap, established, label, editor } = props
  const refs = store.refs
  const f = useMemo(
    () =>
      foundation(
        o,
        id,
        established,
        (x) => (docSentenceMap.get(x)?.proofs ?? []).filter((p) => p.done).map((p) => p.used ?? p.premises),
        usedMap,
        refs,
      ),
    [o, id, established, docSentenceMap, usedMap, refs],
  )
  const go = (x: string) => {
    store.jump({ id: x, end: true })
    editor.commands.focus()
  }
  const list = (title: string, ids: string[], cls = '') =>
    ids.length > 0 && (
      <>
        <div className={`muted ${cls}`}>{title}</div>
        {ids.map((x) => (
          <button key={x} className="from place" onClick={() => go(x)}>
            {label(x) || T.common.empty}
          </button>
        ))}
      </>
    )
  const roots = f.assumed.length + f.unformal.length + f.unproven.length
  const self = get(o, id)
  const exceptions = (self?.items ?? []).filter((i) => i.kind === '∖').map((i) => label(i.id) || T.common.empty)
  const normalOf = self ? normalityOf(self).map((x) => label(x) || x) : []
  return (
    <div className="froms foundation">
      <div className="sub">{T.panel.foundation}</div>
      {exceptions.length > 0 ? (
        <div className="qualified">{T.panel.typical(exceptions.join(T.common.sep))}</div>
      ) : (
        self && isTypical(self) && <div className="qualified">{T.panel.typicalFormal}</div>
      )}
      {normalOf.length > 0 && <div className="qualified">{T.panel.normalSelf(normalOf.join(T.common.sep))}</div>}
      {list(T.panel.defs, f.defs)}
      {f.established ? (
        <div className="proved">{T.panel.theoremPlain}</div>
      ) : f.cyclic ? (
        <>
          <div className="muted">{T.panel.cyclicOnly}</div>
          {f.unproven.includes(id) && <div className="muted">{T.panel.unprovenSelf}</div>}
          {list(T.panel.unproven, f.unproven.filter((x) => x !== id))}
        </>
      ) : roots === 0 && !f.settled.length ? (
        <div className="muted">{T.panel.noPremises}</div>
      ) : (
        <>
          {f.unproven.includes(id) && <div className="muted">{T.panel.unprovenSelf}</div>}
          {list(T.panel.assumed, f.assumed)}
          {list(T.panel.unformal, f.unformal)}
          {list(T.panel.unproven, f.unproven.filter((x) => x !== id))}
          {list(T.panel.settled, f.settled, 'proved')}
          {list(T.panel.normal, f.normal, 'qualified')}
          {list(T.panel.typicalPremises, f.typical, 'qualified')}
          {f.alternatives && <div className="muted">{T.panel.alternatives}</div>}
        </>
      )}
    </div>
  )
}

/** この文を土台にしているもの（ADR 0048）：この文が崩れたら倒れる文・別の組で残る文・裏付けが減る文 */
function Dependents(props: {
  o: Outline
  id: string
  usedMap: ReadonlyMap<string, string[]>
  label: (id: string) => string
  editor: Editor
}) {
  const { o, id, usedMap, label, editor } = props
  const refs = store.refs
  const d = useMemo(() => dependents(o, id, usedMap), [o, id, usedMap])
  const users = useMemo(() => definedUsers(o, id, refs), [o, id, refs])
  // カーソルを乗せている間、本文の行にも印を付ける（表示の層だけ）
  const mark = (marks: Record<string, string>) => editor.view.dispatch(editor.state.tr.setMeta(highlightKey, marks))
  const marksOf = (ids: string[], cls: string) => Object.fromEntries(ids.map((x) => [x, cls]))
  const all = {
    ...marksOf(d.lessSupport, 'hl-less'),
    ...marksOf(d.shaken, 'hl-shaken'),
    ...marksOf(d.fallen, 'hl-fallen'),
    [id]: 'hl-origin',
  }
  const go = (x: string) => {
    mark({})
    store.jump({ id: x, end: true })
    editor.commands.focus()
  }
  const list = (title: string, ids: string[], cls: string) =>
    ids.length > 0 && (
      <div onMouseEnter={() => mark({ ...marksOf(ids, cls), [id]: 'hl-origin' })} onMouseLeave={() => mark(all)}>
        <div className="muted">{title}</div>
        {ids.map((x) => (
          <button
            key={x}
            className={`from place ${cls}`}
            onClick={() => go(x)}
            onMouseEnter={() => mark({ [x]: cls, [id]: 'hl-origin' })}
            onMouseLeave={() => mark({ ...marksOf(ids, cls), [id]: 'hl-origin' })}
          >
            {get(o, x)?.claimed && '⊢ '}
            {label(x) || T.common.empty}
          </button>
        ))}
      </div>
    )
  const none = !d.fallen.length && !d.shaken.length && !d.lessSupport.length && !users.length
  return (
    <div className="froms dependents" onMouseEnter={() => !none && mark(all)} onMouseLeave={() => mark({})}>
      <div className="sub">{T.panel.dependents}</div>
      {none ? (
        <div className="muted">{T.panel.noDependents}</div>
      ) : (
        <>
          {list(T.panel.fallen, d.fallen, 'hl-fallen')}
          {list(T.panel.shaken, d.shaken, 'hl-shaken')}
          {list(T.panel.lessSupport, d.lessSupport, 'hl-less')}
          {list(T.panel.usedBy, users, 'hl-shaken')}
        </>
      )}
    </div>
  )
}
