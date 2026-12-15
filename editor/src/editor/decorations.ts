// 行に重ねる印：2回目以降の出現の開く・畳む、支えの畳み（ADR 0035）、Lean のエラー、証明の状態（ADR 0011・0016・0020）。
import { T } from '../i18n/index.ts'
import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import { store } from '../store.ts'
import { provedEquiv } from '../layout.ts'
import { displayText, isUnusedPremise } from '../model.ts'
import { foundation } from '../foundation.ts'
import { get } from '../ops.ts'
import { pullTexts } from './view.ts'
import { insideHint } from './structure.ts'

/** 行末の印を作る（押すと切り替える）。エディタの外から押しても、続けてキーで操作できるようにする */
function mark(editor: Editor, cls: string, text: string, title: string, onPress: () => void): HTMLElement {
  const b = document.createElement('span')
  b.className = 'fold-mark ' + cls
  b.textContent = text
  b.title = title
  b.contentEditable = 'false'
  b.onmousedown = (e) => {
    e.preventDefault()
    pullTexts(editor)
    editor.view.focus()
    onPress()
  }
  return b
}

/** 支えの数の印（`∵2 +1`）。∵ は小さく下に見えるので、記号だけ span にして CSS で整える */
function supportsMark(b: HTMLElement, label: string): HTMLElement {
  for (const part of label.split(' ')) {
    if (b.childNodes.length > 1) b.append(' ')
    const sym = document.createElement('span')
    sym.className = part[0] === '∵' ? 'sym premise' : 'sym'
    sym.textContent = part[0]
    b.append(sym, part.slice(1))
  }
  return b
}

/**
 * 行末の印：2回目以降の出現の開く ⋯・畳む ▴（ADR 0016）と、畳んだ支えの数 `∵2 +1`・支えを畳む ▴（ADR 0035）。
 * 支えを畳む ▴ は行に重ねたときだけ見せる
 */
export const FoldMarks = Extension.create({
  name: 'foldMarks',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        key: new PluginKey('foldMarks'),
        props: {
          decorations(state) {
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const a = n.attrs
              const key = a.key as string
              const id = a.id as string
              const end = pos + 2 + n.firstChild!.content.size
              const here = { key, id, end: true }
              const add = (k: string, f: () => HTMLElement) =>
                decos.push(Decoration.widget(end, f, { side: 1, ignoreSelection: true, key: `${key}|${k}` }))
              if (a.collapsed || a.opened)
                add(a.opened ? 'opened' : 'collapsed', () =>
                  mark(editor, a.opened ? 'opened' : '', a.opened ? ' ▴' : ' ⋯', a.opened ? T.editor.fold : T.editor.openHere, () =>
                    store.toggleOpen(key, !a.opened, a.opened ? here : insideHint(key, id)),
                  ),
                )
              if (a.folded)
                add(`folded:${a.folded}`, () =>
                  supportsMark(
                    mark(editor, 'supports', ' ', T.editor.showSupports, () => store.toggleSupports(key, true, here)),
                    a.folded,
                  ),
                )
              if (a.supportsShown)
                add('shown', () =>
                  mark(editor, 'supports-shown', ' ▴', T.editor.foldSupports, () => store.toggleSupports(key, false, here)),
                )
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

// ---- Lean の結果の表示 ----

/** Lean の結果（エラー）を文に重ねて表示する */
export const statusKey = new PluginKey<Record<string, string>>('status')

export const Status = Extension.create({
  name: 'status',
  addProseMirrorPlugins() {
    return [
      new Plugin<Record<string, string>>({
        key: statusKey,
        state: {
          init: () => ({}),
          apply: (tr, v) => tr.getMeta(statusKey) ?? v,
        },
        props: {
          decorations(state) {
            const errors = statusKey.getState(state) ?? {}
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name === 'listItem' && errors[n.attrs.id]) {
                decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'has-error', title: errors[n.attrs.id] }))
              }
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

/**
 * 証明の状態（ADR 0011・0020）。done：証明済みの組（`<結論>|<proofKey>`）、established：確立した文の ID。
 * 証明済みの組は括弧を緑に、前提に確立していない文があれば括弧を点線に（条件付き）。確立した文は ✓ を緑に。
 * 前提から導いた文（定理でも主張でもない）は左に →（ADR 0085）。同値が証明済みの類（ADR 0053）は ⇔ を緑に。定理への反証（ADR 0057）・余計な前提（ADR 0058。used：済んだ証明が使った前提）は行末に印。
 */
export type ProvedState = { done: string[]; established: string[]; used: Record<string, string[]> }
export const provedKey = new PluginKey<ProvedState>('proved')

export const Proved = Extension.create({
  name: 'proved',
  addProseMirrorPlugins() {
    return [
      new Plugin<ProvedState>({
        key: provedKey,
        state: {
          init: () => ({ done: [], established: [], used: {} }),
          apply: (tr, v) => tr.getMeta(provedKey) ?? v,
        },
        props: {
          decorations(state) {
            const st = provedKey.getState(state)
            const done = new Set(st?.done ?? [])
            const est = new Set(st?.established ?? [])
            const equiv = provedEquiv(store.layout.equiv, done)
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const cls: string[] = []
              const gkey: string | null = n.attrs.gkey
              if (gkey && done.has(gkey)) {
                cls.push('proved')
                const premises = gkey.slice(gkey.indexOf('|') + 1).split(' ').filter(Boolean)
                if (!premises.every((p) => est.has(p))) cls.push('conditional')
              }
              // 余計な前提（ADR 0058）：結論の済んだ証明がこの前提を使っていない
              if (gkey && n.attrs.rel === 'premise') {
                const premises = gkey.slice(gkey.indexOf('|') + 1).split(' ').filter(Boolean)
                if (isUnusedPremise(st?.used[n.attrs.parent], premises, n.attrs.id)) cls.push('unused-premise')
              }
              if (n.attrs.id && est.has(n.attrs.id)) cls.push('established')
              // 前提から導いた（ADR 0085）：前提のある証明済みの組を持つが、定理でも主張でもない文。左に → を出す
              else if (n.attrs.id && !n.attrs.claimed && [...done].some((k) => k.startsWith(n.attrs.id + '|') && k.length > n.attrs.id.length + 1))
                cls.push('follows-proved')
              if (n.attrs.rel === '⇔' && equiv.has(n.attrs.id)) cls.push('equiv-proved')
              // 定理への反証（ADR 0057）：反証が誤りか、親の形式化の誤訳か、文書の矛盾
              if (n.attrs.rel === '-' && n.attrs.parent && est.has(n.attrs.parent)) cls.push('refutes-theorem')
              if (cls.length) decos.push(Decoration.node(pos, pos + n.nodeSize, { class: cls.join(' ') }))
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

/**
 * 結論の前の前提（ADR 0080・0084・0088）：前提の組を持つ文の、論証の外（∵ の子でない）の最初の出現の直前に、
 * 使う定義と、たどった先の確立していない土台（定理でない葉）を出す。
 * 文書の中でそれより前に出た文も出す。押すとその文へ移る。表示の層だけ
 */
type BasisOf = { defs: string[]; premises: string[] }
let basisCache: { o: unknown; st: unknown; derived: unknown; refs: unknown; map: Map<string, BasisOf> } | null = null
function basisMap(st: ProvedState | undefined): Map<string, BasisOf> {
  const o = store.outline
  if (basisCache && basisCache.o === o && basisCache.st === st && basisCache.derived === store.derived && basisCache.refs === store.refs) return basisCache.map
  const est = new Set(st?.established ?? [])
  const done = st?.done ?? []
  const used = new Map(Object.entries(st?.used ?? {}))
  const doneGroups = (x: string) => done.filter((k) => k.startsWith(x + '|')).map((k) => k.slice(x.length + 1).split(' ').filter(Boolean))
  const map = new Map<string, BasisOf>()
  for (const s of o.sentences)
    if (s.froms.some((g) => g.length) || store.derived.get(s.id)?.length || store.refs.get(s.id)?.length) {
      const f = foundation(o, s.id, store.derived, est, doneGroups, used, store.refs)
      if (f.basis.length) map.set(s.id, { defs: f.defs, premises: f.basis.filter((x) => !f.defs.includes(x)) })
    }
  basisCache = { o, st, derived: store.derived, refs: store.refs, map }
  return map
}

export const Basis = Extension.create({
  name: 'basis',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        key: new PluginKey('basis'),
        props: {
          decorations(state) {
            const map = basisMap(provedKey.getState(state))
            if (!map.size) return DecorationSet.empty
            const o = store.outline
            const label = (x: string) => get(o, x)?.text ?? x
            const seen = new Set<string>()
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const id = n.attrs.id as string | null
              if (!id) return true
              // 論証の中（∵ の子）には出さない：下の ∵ の木が前提を見せている。途中の文はズームすれば根になって出る（ADR 0088）
              if (n.attrs.rel === 'premise') return true
              const first = !seen.has(id)
              seen.add(id)
              const bo = first ? map.get(id) : undefined
              // 前に出た文でも出す（Lean を見なくても何に乗っているかが読めるように。ADR 0084）
              const defs = bo?.defs ?? []
              const premises = bo?.premises ?? []
              const b = [...defs, ...premises]
              if (!b.length) return true
              const box = document.createElement('div')
              box.className = 'basis'
              box.contentEditable = 'false'
              for (const x of b) {
                if (x === defs[0] || x === premises[0]) {
                  const head = document.createElement('div')
                  head.className = 'basis-head'
                  head.textContent = x === defs[0] ? T.editor.basisDefs : T.editor.basis
                  box.append(head)
                }
                const row = document.createElement('div')
                row.className = 'basis-item'
                row.textContent = displayText(get(o, x)?.text ?? '', label) || T.common.empty
                row.title = T.editor.basisJump
                row.onmousedown = (e) => {
                  e.preventDefault()
                  pullTexts(editor)
                  store.jump({ id: x, end: true })
                  editor.view.focus()
                }
                box.append(row)
              }
              decos.push(Decoration.widget(pos, box, { side: -1, ignoreSelection: true, key: `basis|${n.attrs.key}|${b.join(' ')}` }))
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

/**
 * AI のコマンドの実行（ADR 0041・0042）。lines：実行中の範囲の文の ID → コマンドの題（`*` は文書全体）。
 * この行は書き換えられない。labels：範囲の根の行末に出す印（実行中・終わって結果がある）
 */
export type RunningState = {
  lines: Record<string, string>
  labels: { id: string; text: string; job: number; busy: boolean }[]
}
export const runningKey = new PluginKey<RunningState>('running')
/** 印を押したとき（App が登録する。終わったコマンドの結果を開く） */
export const runningActions: { open: (job: number) => void } = { open: () => {} }

/** 書き換えられない行の本文の範囲（文書の中の位置） */
function lockedParagraphs(doc: PMNode, lines: Record<string, string>): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  if (!Object.keys(lines).length) return out
  doc.descendants((n, pos) => {
    if (n.type.name === 'listItem' && (lines[n.attrs.id] ?? lines['*']) !== undefined) out.push({ from: pos + 1, to: pos + 1 + n.firstChild!.nodeSize })
    return true
  })
  return out
}

export const Running = Extension.create({
  name: 'running',
  addProseMirrorPlugins() {
    return [
      new Plugin<RunningState>({
        key: runningKey,
        state: {
          init: () => ({ lines: {}, labels: [] }),
          apply: (tr, v) => tr.getMeta(runningKey) ?? v,
        },
        // 実行中の範囲の行の本文は変えさせない（描き直しは通す。構造の操作は store が断る。ADR 0042）
        filterTransaction: (tr, state) => {
          if (!tr.docChanged || store.rendering || tr.getMeta('leanings')) return true
          const locked = lockedParagraphs(state.doc, runningKey.getState(state)?.lines ?? {})
          if (!locked.length) return true
          let hit = false
          tr.steps.forEach((step, i) => {
            const back = tr.mapping.slice(0, i)
            step.getMap().forEach((from, to) => {
              if (locked.some((r) => back.map(r.from, 1) <= to && from <= back.map(r.to, -1))) hit = true
            })
          })
          if (hit) {
            const name = Object.values(runningKey.getState(state)!.lines)[0]
            store.onRefuse?.(T.editor.lockedRange(name))
          }
          return !hit
        },
        props: {
          decorations(state) {
            const run = runningKey.getState(state)
            if (!run || (!Object.keys(run.lines).length && !run.labels.length)) return DecorationSet.empty
            const decos: Decoration[] = []
            const labeled = new Set<string>()
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const id = n.attrs.id as string
              const t = run.lines[id] ?? run.lines['*']
              const end = pos + 1 + n.firstChild!.nodeSize
              if (t !== undefined) {
                decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'running', title: T.editor.running(t) }))
                decos.push(Decoration.node(pos + 1, end, { contenteditable: 'false' }))
              }
              for (const l of run.labels)
                if ((l.id === id || (l.id === '*' && !labeled.size)) && !labeled.has(`${l.job}`)) {
                  labeled.add(`${l.job}`)
                  decos.push(
                    Decoration.widget(
                      end - 1,
                      () => {
                        const b = document.createElement('span')
                        b.className = l.busy ? 'run-label busy' : 'run-label done'
                        b.textContent = l.text
                        b.contentEditable = 'false'
                        if (!l.busy) {
                          b.title = T.editor.openResult
                          b.onmousedown = (e) => {
                            e.preventDefault()
                            runningActions.open(l.job)
                          }
                        }
                        return b
                      },
                      { side: 1, ignoreSelection: true, key: `run|${l.job}|${l.text}` },
                    ),
                  )
                }
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

/** 行に一時的に付ける印（文の ID → クラス）。右の欄の「この文を土台にしているもの」にカーソルを乗せたとき（ADR 0048） */
export const highlightKey = new PluginKey<Record<string, string>>('highlight')

export const Highlight = Extension.create({
  name: 'highlight',
  addProseMirrorPlugins() {
    return [
      new Plugin<Record<string, string>>({
        key: highlightKey,
        state: {
          init: () => ({}),
          apply: (tr, v) => tr.getMeta(highlightKey) ?? v,
        },
        props: {
          decorations(state) {
            const marks = highlightKey.getState(state) ?? {}
            if (!Object.keys(marks).length) return DecorationSet.empty
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const cls = marks[n.attrs.id as string]
              if (cls) decos.push(Decoration.node(pos + 1, pos + 1 + n.firstChild!.nodeSize, { class: cls }))
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})
