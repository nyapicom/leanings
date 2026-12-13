// 右の欄の「選択中の文」：主張、形式化、証明、親との関係、出てくる場所、前提の組とその証明、乗っているもの、土台にしているもの。
import type { Editor } from '@tiptap/react'
import { coversGroup, establishedOf, proofKey, sameGroup, type DocJson, type ItemKind, type Outline, type Sentence } from './model.ts'
import { addRel, dropUnusedPremises, get, removeRel, update } from './ops.ts'
import { store } from './store.ts'
import { dependents, foundation } from './foundation.ts'
import { provedEquiv } from './layout.ts'
import { provedGroups, usedOf } from './leanResult.ts'
import { highlightKey, hintHere, labelOf, pullTexts, setRelation, type Current } from './editor/index.ts'

/** 親との関係の選び方（ADR 0006〜0010） */
const relLabels: Record<'premise' | ItemKind, string> = {
  premise: '∵ 前提（親を導く）',
  '+': '+ 裏付け（親を支えるが導かない）',
  '∋': '∋ 例示（子は親（概念）の一例）',
  '-': '− 反証（子は親に反する。導かない）',
  '∖': '∖ 限定（子は親の例外。親は典型的に言える）',
  '•': '• その他（補足・説明など）',
}

export function SentencePanel(props: {
  editor: Editor
  cur: Current
  sel: Sentence
  outline: Outline
  /** 最後に Lean から受け取った結果 */
  doc: DocJson | null
  /** 形式化・証明のエラー（leanResult.ts の DocErrors.extra） */
  extraErrors: Record<string, string>
  /** 右の欄で操作した後、編集中の文へフォーカスを戻す */
  backToEditor: (el?: EventTarget | null) => void
}) {
  const { editor, cur, sel, outline: o, doc, extraErrors, backToEditor } = props
  const label = (id: string) => labelOf(o, id) || id
  const formalOf = (id: string) => !!get(o, id)?.formal?.trim()
  const established = doc ? establishedOf(doc) : new Set<string>()
  /** 前提のうち、確立していない文（ADR 0020） */
  const unestablished = (premises: string[]) => premises.filter((p) => !established.has(p))
  const proofsOf = (id: string) => doc?.sentences.find((s) => s.id === id)?.proofs ?? []

  /** 文を変える（本文の入力を先にモデルへ写す） */
  const change = (f: (s: Sentence) => void, opts: { render?: boolean } = {}) => {
    pullTexts(editor)
    store.commit(update(store.outline, sel.id, f), { hint: hintHere(editor), render: opts.render ?? true })
  }
  /** 構造を変える（関係の付け外し） */
  const commitRel = (f: (o: Outline) => Outline, hint = hintHere(editor)) => {
    pullTexts(editor)
    store.commit(f(store.outline), { hint })
  }

  /** 親との関係を変える（行をまたいで選んでいれば選んだ行すべて。ADR 0032） */
  const setRel = (kind: 'premise' | ItemKind) => setRelation(editor, kind)

  /** この文が出てくる場所（親と関係）。逆向きにたどる */
  const places: { parent: string; sym: string }[] = []
  for (const s of o.sentences) {
    s.froms.forEach((g) => g.includes(sel.id) && places.push({ parent: s.id, sym: '∵' }))
    s.items.forEach((it) => it.id === sel.id && places.push({ parent: s.id, sym: it.kind === '-' ? '−' : it.kind }))
  }

  /** 組の証明（ADR 0011）の状態 */
  const groupStatus = (group: string[]) => {
    const key = proofKey(group)
    const err = extraErrors[`proof:${sel.id}|${key}`]
    const ps = proofsOf(sel.id)
    const p = ps.find((p) => !p.derived && proofKey(p.premises) === key)
    const d = ps.find((p) => p.derived && p.done && sameGroup(p.premises, group))
    // 証明が組の一部しか使わないなら、残りはその証明に要らない前提（ADR 0056）
    const u = ps.find((p) => p.derived && p.done && coversGroup(p.premises, group))
    const unused = u ? group.filter((x) => !u.premises.includes(x)) : []
    return { err, done: (!!p?.done && !err) || !!d, unused, used: u?.premises }
  }
  /** 証明（ADR 0019）の状態 */
  const prove = (() => {
    const p = proofsOf(sel.id).find((p) => p.derived)
    return { err: extraErrors[`prove:${sel.id}`], done: !!p?.done, premises: p?.premises ?? [] }
  })()

  const relValue = cur.rel.kind === 'root' || cur.rel.kind === '⇔' ? null : cur.rel.kind
  const equiv = (store.layout.equiv.get(sel.id) ?? []).filter((x) => x !== sel.id)
  const sentenceOptions = o.sentences.map((s) => ({ id: s.id, label: label(s.id) }))

  return (
    <>
      <div className="muted">ID: {sel.id}</div>
      {(store.locked.get(sel.id) ?? store.locked.get('*')) && (
        <div className="error">「{store.locked.get(sel.id) ?? store.locked.get('*')}」の実行中なので、この文は書き換えられない</div>
      )}
      <label>
        <input
          type="checkbox"
          checked={sel.claimed}
          onChange={(e) => {
            change((s) => void (s.claimed = e.target.checked))
            backToEditor(e.target)
          }}
        />
        主張する <kbd>⌘Enter</kbd>
      </label>
      {established.has(sel.id) && <div className="proved">定理（前提をたどってすべて証明済み）。主張しなくても ⊢ を緑で出す</div>}
      <div className="formal">
        <div className="sub" title="Lean の項。名詞なら述語でよい">形式化{sel.formal?.trim() ? ' ✓' : ''}</div>
        <textarea
          value={sel.formal ?? ''}
          placeholder="例：∀ x, 食器 x → 耐久財 x"
          onChange={(e) => change((s) => void (s.formal = e.target.value || null))}
        />
        {extraErrors[`formal:${sel.id}`] && <div className="error">{extraErrors[`formal:${sel.id}`]}</div>}
      </div>
      <div className="formal">
        <div className="sub" title="Lean の項。文書の文を仮定 h_<ID> に置いて確かめ、使った文を前提の組にする">証明</div>
        {sel.formal?.trim() ? (
          <>
            <textarea
              value={sel.proof ?? ''}
              placeholder={'例：⟨‹s_a›, h_s_b⟩\nby simp_all'}
              onChange={(e) => change((s) => void (s.proof = e.target.value || null), { render: false })}
            />
            {prove.err && <div className="error">{prove.err}</div>}
            {sel.proof?.trim() && !prove.err && prove.done && (
              <>
                <div className="proved">
                  証明済み。{prove.premises.length ? `使った前提：${prove.premises.map(label).join('、')}` : '前提なしで成り立つ'}
                </div>
                {unestablished(prove.premises).length > 0 && (
                  <div className="muted">条件付き（前提がまだ定理でない：{unestablished(prove.premises).map(label).join('、')}）</div>
                )}
              </>
            )}
          </>
        ) : (
          <div className="muted">文を形式化（✓）すると証明を書ける</div>
        )}
      </div>
      {cur.parent && relValue && (
        <div className="froms">
          <div className="sub" title={`親：${label(cur.parent)}`}>親との関係</div>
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
      {equiv.length > 0 && (
        <div className="froms">
          <div className="sub" title="前提が1つだけの組でたどって、互いに導ける文。類の中の前提の組は本文の木に描かず、⇔ でまとめる">
            同値（⇔）
          </div>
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
            <div className="proved">
              同値は証明済み（⇔ が緑）。{established.has(sel.id) ? '類の文はどれも定理' : 'どれかが定理かは別（どれかが定理になれば、ほかも定理になる）'}
            </div>
          ) : (
            <div className="muted">同値は書いただけ（類の中の前提の組に証明していないものがある）</div>
          )}
        </div>
      )}
      <div className="froms">
        <div className="sub">出てくる場所</div>
        {places.length === 0 && <div className="muted">根（ほかの文の子ではない）</div>}
        {places.map((pl, i) => (
          <button
            key={i}
            className="from place"
            onClick={() => {
              store.jump({ id: sel.id, parent: pl.parent, offset: 0 })
              editor.commands.focus()
            }}
          >
            「{label(pl.parent)}」の {pl.sym}
          </button>
        ))}
      </div>
      <div className="froms">
        <div className="sub" title="組ごとに、組の前提がすべて成り立てばこの文が成り立つ">前提</div>
        {sel.froms.map((g, gi) => {
          const key = proofKey(g)
          const st = groupStatus(g)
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
              {st.unused.length > 0 && (
                <div className="muted">
                  証明はこの前提を使っていない（要らない）：{st.unused.map(label).join('、')}{' '}
                  <button
                    title="組から外し、その他（•）の子にする（ADR 0059）"
                    onClick={(e) => {
                      const used = st.used!
                      commitRel((o) => dropUnusedPremises(o, sel.id, used))
                      backToEditor(e.currentTarget)
                    }}
                  >
                    組から外す
                  </button>
                </div>
              )}
              {g.map((f) => (
                <div key={f} className="from">
                  <span>{label(f)}</span>
                  <button
                    onClick={(e) => {
                      commitRel((o) => removeRel(o, sel.id, { kind: 'premise', group: gi }, f))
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
                <div className="muted">組の文がすべて形式化（✓）されると証明を書ける。未形式化：{unformal.map(label).join('、')}</div>
              )}
              <SentenceSelect
                label="この組に前提を追加…"
                options={sentenceOptions.filter((s) => s.id !== sel.id && !g.includes(s.id))}
                onPick={(id, el) => {
                  commitRel((o) => addRel(o, sel.id, { kind: 'premise', group: gi }, id))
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
            commitRel((o) => addRel(o, sel.id, { kind: 'premise', group: sel.froms.length }, id))
            backToEditor(el)
          }}
        />
      </div>
      <Foundation o={o} id={sel.id} doc={doc} established={established} label={label} editor={editor} />
      <Dependents o={o} id={sel.id} doc={doc} label={label} editor={editor} />
    </>
  )
}

/** この文が乗っているもの（ADR 0045）：前提をたどって、確立していない土台を示す */
function Foundation(props: { o: Outline; id: string; doc: DocJson | null; established: Set<string>; label: (id: string) => string; editor: Editor }) {
  const { o, id, doc, established, label, editor } = props
  const f = foundation(o, id, store.derived, established, (x) =>
    (doc?.sentences.find((s) => s.id === x)?.proofs ?? []).filter((p) => p.done).map((p) => p.premises),
    usedOf(doc),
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
            {label(x) || '（空の文）'}
          </button>
        ))}
      </>
    )
  const roots = f.assumed.length + f.unformal.length + f.unproven.length
  const exceptions = (o.sentences.find((s) => s.id === id)?.items ?? []).filter((i) => i.kind === '∖').map((i) => label(i.id) || '（空の文）')
  return (
    <div className="froms foundation">
      <div className="sub">この文が乗っているもの</div>
      {exceptions.length > 0 && <div className="qualified">例外なくではなく、典型的に言える（例外：{exceptions.join('、')}）</div>}
      {f.established ? (
        <div className="proved">定理（条件なしで言える）</div>
      ) : roots === 0 && !f.settled.length ? (
        <div className="muted">前提がない（この文そのものを引き受けている）</div>
      ) : (
        <>
          {f.unproven.includes(id) && <div className="muted">この文への導きは Lean で確かめていない（⇐ を引き受けている）</div>}
          {list('根拠のない前提（形式化して仮定に置いている）', f.assumed)}
          {list('根拠のない前提（未形式化）', f.unformal)}
          {list('確かめていない導き（⇐ を引き受けている）', f.unproven.filter((x) => x !== id))}
          {list('定理になっている土台', f.settled, 'proved')}
          {list('例外のある前提（典型的にしか言えない。例外に当たれば上も言えない）', f.typical, 'qualified')}
          {f.alternatives && <div className="muted">組が複数ある文があり、どれか1つの組が成り立てばよいので、すべてが要るとは限らない</div>}
        </>
      )}
    </div>
  )
}

/** この文を土台にしているもの（ADR 0048）：この文が崩れたら倒れる文・別の組で残る文・裏付けが減る文 */
function Dependents(props: { o: Outline; id: string; doc: DocJson | null; label: (id: string) => string; editor: Editor }) {
  const { o, id, doc, label, editor } = props
  const d = dependents(o, id, store.derived, usedOf(doc))
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  // カーソルを乗せている間、本文の行にも印を付ける（表示の層だけ）
  const mark = (marks: Record<string, string>) => editor.view.dispatch(editor.state.tr.setMeta(highlightKey, marks))
  const marksOf = (ids: string[], cls: string) => Object.fromEntries(ids.map((x) => [x, cls]))
  const all = { ...marksOf(d.lessSupport, 'hl-less'), ...marksOf(d.shaken, 'hl-shaken'), ...marksOf(d.fallen, 'hl-fallen'), [id]: 'hl-origin' }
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
          <button key={x} className={`from place ${cls}`} onClick={() => go(x)} onMouseEnter={() => mark({ [x]: cls, [id]: 'hl-origin' })} onMouseLeave={() => mark({ ...marksOf(ids, cls), [id]: 'hl-origin' })}>
            {byId.get(x)?.claimed && '⊢ '}
            {label(x) || '（空の文）'}
          </button>
        ))}
      </div>
    )
  const none = !d.fallen.length && !d.shaken.length && !d.lessSupport.length
  return (
    <div className="froms dependents" onMouseEnter={() => !none && mark(all)} onMouseLeave={() => mark({})}>
      <div className="sub">この文を土台にしているもの</div>
      {none ? (
        <div className="muted">この文を前提・裏付けにしている文はない</div>
      ) : (
        <>
          {list('この文が崩れると倒れる', d.fallen, 'hl-fallen')}
          {list('前提の組は崩れるが、別の組で残る', d.shaken, 'hl-shaken')}
          {list('裏付けが減る（導かないので、ここで止まる）', d.lessSupport, 'hl-less')}
        </>
      )}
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
