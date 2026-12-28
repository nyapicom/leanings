// 行に重ねる印：2回目以降の出現の開く・畳む、支えの畳み（ADR 0035）、Lean のエラー、証明の状態（ADR 0011・0016・0020）。
import { T } from '../i18n/index.ts'
import { isIme } from '../util.ts'
import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import { store } from '../store.ts'
import type { StaleMap } from '../staleFormal.ts'
import { provedEquiv } from '../layout.ts'
import { displayText, isUnusedPremise, parsePieces } from '../model.ts'
import { foundation } from '../foundation.ts'
import { get, update } from '../ops.ts'
import { hideUrlPreview, openExternalUrl, scheduleHideUrlPreview, showUrlPreview, urlHost } from '../urls.ts'
import { hintHere, labelOf, pullTexts } from './view.ts'
import { insideHint } from './structure.ts'

/** 行末に添える説明バッジ（p::after は ProseMirror が末尾に挿す trailingBreak の後ろへ回り改行するためウィジェットで描く） */
function rowBadge(cls: string, text: string): HTMLElement {
  const b = document.createElement('span')
  b.className = 'row-badge ' + cls
  b.textContent = text
  b.contentEditable = 'false'
  return b
}

/** 行末に添える外部 URL バッジ（押すとブラウザで開き、ホバーで概要プレビューを出す。ADR 0137） */
function urlBadge(url: string, getFallbackTitle: () => string): HTMLElement {
  const b = document.createElement('span')
  b.className = 'row-badge url-badge'
  b.textContent = `${urlHost(url)} ↗`
  b.contentEditable = 'false'
  b.onmousedown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    hideUrlPreview()
    openExternalUrl(url)
  }
  b.onmouseenter = () => showUrlPreview(b, url, getFallbackTitle())
  b.onmouseleave = () => scheduleHideUrlPreview()
  return b
}

/** 行末の印を作る（押すと切り替える）。エディタの外から押しても、続けてキーで操作できるようにする */
function mark(editor: Editor, cls: string, text: string, title: string, onPress: () => void): HTMLElement {
  const b = document.createElement('span')
  b.className = 'fold-mark ' + cls
  if (cls === 'supports-shown') {
    // 幅 0 の inline-block の外へ描くため、内側に実幅を持つ span を置いて WKWebView でもホバー・押下を確実に拾う
    const inner = document.createElement('span')
    inner.textContent = text
    b.append(inner)
  } else {
    b.textContent = text
  }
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
    // 記号と数（使った定義だけなら汎用の ▸。ADR 0106）
    const [, mark, num] = part.match(/^(\D+)(\d+)$/) ?? [part, part, '']
    const sym = document.createElement('span')
    sym.className = mark === '∵' ? 'sym premise' : 'sym'
    sym.textContent = mark
    b.append(sym, num)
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
    let cache: { doc: PMNode; set: DecorationSet } | null = null
    return [
      new Plugin({
        key: new PluginKey('foldMarks'),
        props: {
          decorations(state) {
            if (cache && cache.doc === state.doc) return cache.set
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
              if (a.typical) add('typical', () => rowBadge('typical', T.editor.typical))
              if (typeof a.url === 'string' && a.url) {
                const url = a.url
                add(`url:${url}`, () =>
                  urlBadge(url, () => displayText(get(store.outline, id)?.text ?? '', (x) => get(store.outline, x)?.text)),
                )
              }
              if (a.collapsed || a.opened)
                add(a.opened ? 'opened' : 'collapsed', () =>
                  mark(editor, a.opened ? 'opened' : '', a.opened ? ' ▴' : ' ⋯', a.opened ? T.editor.fold : T.editor.openHere, () =>
                    store.toggleOpen(key, !a.opened, a.opened ? here : insideHint(key, id)),
                  ),
                )
              if (a.userCollapsed && a.foldedChildren)
                add(`userCollapsed:${a.foldedChildren}`, () =>
                  mark(editor, 'user-collapsed', ` ▸${a.foldedChildren}`, T.editor.expandChildren, () =>
                    store.toggleCollapse(key, false, here),
                  ),
                )
              if (a.folded)
                add(`folded:${a.folded}`, () =>
                  supportsMark(
                    a.folded === '▸'
                      ? mark(editor, 'supports generic', ' ', T.editor.showDefs, () => store.toggleSupports(key, true, here))
                      : mark(editor, 'supports', ' ', T.editor.showSupports, () => store.toggleSupports(key, true, here)),
                    a.folded,
                  ),
                )
              if (a.supportsShown)
                add('shown', () =>
                  mark(editor, 'supports-shown', ' ▴', T.editor.foldSupports, () => store.toggleSupports(key, false, here)),
                )
              else if (a.canCollapse && !a.userCollapsed)
                add('canCollapse', () =>
                  mark(editor, 'supports-shown', ' ▴', T.editor.collapseChildren, () => store.toggleCollapse(key, true, here)),
                )
              return true
            })
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, set }
            return set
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
    let cache: { doc: PMNode; errors: Record<string, string>; set: DecorationSet } | null = null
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
            if (cache && cache.doc === state.doc && cache.errors === errors) return cache.set
            if (!Object.keys(errors).length) {
              cache = { doc: state.doc, errors, set: DecorationSet.empty }
              return DecorationSet.empty
            }
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name === 'listItem' && errors[n.attrs.id]) {
                decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'has-error', title: errors[n.attrs.id] }))
              }
              return true
            })
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, errors, set }
            return set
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
    let cache: { doc: PMNode; st: ProvedState | undefined; structVer: number; equiv: unknown; refs: unknown; set: DecorationSet } | null = null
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
            const structVer = store.structureVersion
            const eqMap = store.layout.equiv
            if (cache && cache.doc === state.doc && cache.st === st && cache.structVer === structVer && cache.equiv === eqMap && cache.refs === store.refs) {
              return cache.set
            }
            const done = new Set(st?.done ?? [])
            const est = new Set(st?.established ?? [])
            const equiv = provedEquiv(eqMap, done)
            const bMap = basisMap(st)
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const cls: string[] = []
              const key = (n.attrs.key as string) || (n.attrs.id as string) || String(pos)
              const end = pos + 2 + n.firstChild!.content.size
              const gkey: string | null = n.attrs.gkey
              if (gkey && done.has(gkey)) {
                cls.push('proved')
                const premises = gkey.slice(gkey.indexOf('|') + 1).split(' ').filter(Boolean)
                if (!premises.every((p) => est.has(p))) cls.push('conditional')
              }
              const stepGkey: string | null = n.attrs.stepGkey
              if (stepGkey && done.has(stepGkey)) cls.push('step-proved')
              // 余計な前提（ADR 0058）：結論の済んだ証明がこの前提を使っていない
              if (gkey && n.attrs.rel === 'premise') {
                const premises = gkey.slice(gkey.indexOf('|') + 1).split(' ').filter(Boolean)
                const u = st?.used[`${n.attrs.parent}|`] ?? st?.used[gkey]
                if (isUnusedPremise(u, premises, n.attrs.id)) {
                  cls.push('unused-premise')
                  decos.push(
                    Decoration.widget(end, () => rowBadge('unused-premise', T.editor.unusedPremise), {
                      side: 1,
                      ignoreSelection: true,
                      key: `${key}|unused-premise`,
                    }),
                  )
                }
              }
              if (n.attrs.id && est.has(n.attrs.id)) cls.push('established')
              // 前提から導いた（ADR 0085・0108）：定理でも主張でもなく、前提の欄の前提からこの文まで途中がすべて証明済みの文。
              // 左に緑の →（欄も緑）。自分の組だけ済んだ文は欄と同じく青い →
              else if (n.attrs.id && !n.attrs.claimed && bMap.get(n.attrs.id)?.proved)
                cls.push('follows-proved')
              if (n.attrs.rel === '⇔' && equiv.has(n.attrs.id)) cls.push('equiv-proved')
              // 定理への反証（ADR 0057）：反証が誤りか、親の形式化の誤訳か、文書の矛盾
              if (n.attrs.rel === '-' && n.attrs.parent && est.has(n.attrs.parent)) {
                cls.push('refutes-theorem')
                decos.push(
                  Decoration.widget(end, () => rowBadge('refutes-theorem', T.editor.refutesTheorem), {
                    side: 1,
                    ignoreSelection: true,
                    key: `${key}|refutes-theorem`,
                  }),
                )
              }
              if (cls.length) decos.push(Decoration.node(pos, pos + n.nodeSize, { class: cls.join(' ') }))
              return true
            })
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, st, structVer, equiv: eqMap, refs: store.refs, set }
            return set
          },
        },
      }),
    ]
  },
})

/**
 * 結論の前の前提（ADR 0080・0084・0141）：前提の組を持つ文の最初の出現のうち、支えを畳んでいる行の直前に、
 * たどった先の確立していない土台（定理でない葉）を要約として出す（使った定義は配下の「定義」の行。ADR 0104）。
 * 展開した行では出さず、畳んだままの前提（∵ の子）へ分散させる。文書の中でそれより前に出た文も出す。押すとその文へ移る。表示の層だけ
 */
/** proved：結論から欄の前提（groups のいずれかの組）まで、途中もすべて Lean で導いてある（欄を緑にする。ADR 0107・0110） */
type BasisOf = { groups: string[][]; proved: boolean }
let basisCache: { structVer: number; st: unknown; refs: unknown; map: Map<string, BasisOf> } | null = null
function basisMap(st: ProvedState | undefined): Map<string, BasisOf> {
  const structVer = store.structureVersion
  if (basisCache && basisCache.structVer === structVer && basisCache.st === st && basisCache.refs === store.refs) return basisCache.map
  const o = store.outline
  const est = new Set(st?.established ?? [])
  const doneById = new Map<string, string[][]>()
  for (const k of st?.done ?? []) {
    const bar = k.indexOf('|')
    if (bar < 0) continue
    const x = k.slice(0, bar)
    const ps = k.slice(bar + 1).split(' ').filter(Boolean)
    const list = doneById.get(x)
    if (list) list.push(ps)
    else doneById.set(x, [ps])
  }
  const used = new Map(Object.entries(st?.used ?? {}))
  for (const [k, u] of used) {
    const bar = k.indexOf('|')
    if (bar < 0) continue
    const x = k.slice(0, bar)
    const list = doneById.get(x)
    if (list) list.push(u)
    else doneById.set(x, [u])
  }
  const doneGroups = (x: string) => doneById.get(x) ?? []
  const map = new Map<string, BasisOf>()
  for (const s of o.sentences)
    if (s.froms.some((g) => g.length)) {
      // 使った定義は欄に出さず、配下の畳んだ「定義」の行で見せる（ADR 0104）
      const f = foundation(o, s.id, est, doneGroups, used, store.refs)
      if (f.basisGroups.length) map.set(s.id, { groups: f.basisGroups, proved: f.proved })
    }
  basisCache = { structVer, st, refs: store.refs, map }
  return map
}

import { isDirectPremise } from '../paletteTree.ts'

/** 前提の欄からの操作（App が登録する：前提を足す・直接の前提を外す） */
export const basisActions: {
  add: (conclusionId: string) => void
  remove: (conclusionId: string, premiseId: string) => void
} = { add: () => {}, remove: () => {} }

/**
 * 前提の欄の1行（ADR 0093）。本文を押すとその場で直せる（Enter・欄の外へ出ると決める、Esc でやめる、
 * ↑↓・Tab で欄の中を動く）。行末の → でその文へ移る（論証の中で出す）。結論の直接の前提なら × で外せる。リンクを含む本文は直さず、押すと移る
 */
function basisRow(editor: Editor, id: string, conclusionId: string, conclusionKey: string): HTMLElement {
  const o = store.outline
  const raw = get(o, id)?.text ?? ''
  const label = (x: string) => get(o, x)?.text ?? x
  const row = document.createElement('div')
  row.className = 'basis-item'
  const text = document.createElement('span')
  text.className = 'basis-text'
  text.textContent = displayText(raw, label) || T.common.empty
  const jump = () => {
    pullTexts(editor)
    store.jump({ id, end: true })
    editor.view.focus()
  }
  const go = document.createElement('span')
  go.className = 'basis-go'
  go.textContent = '→'
  go.title = T.editor.basisJump
  go.onmousedown = (e) => {
    e.preventDefault()
    jump()
  }
  row.append(text, go)
  if (isDirectPremise(o, conclusionId, id)) {
    const rm = document.createElement('span')
    rm.className = 'basis-remove'
    rm.textContent = '×'
    rm.title = T.editor.basisRemove
    rm.onmousedown = (e) => {
      e.preventDefault()
      basisActions.remove(conclusionId, id)
    }
    row.append(rm)
  }
  if (raw.includes('[[')) {
    text.textContent = ''
    for (const p of parsePieces(raw)) {
      if (p.kind === 'str') {
        text.append(p.text)
      } else {
        const link = document.createElement('span')
        link.className = 'lean-link'
        link.dataset.link = p.target
        link.textContent = p.alias ?? labelOf(o, p.target) ?? p.target
        link.onmousedown = (e) => {
          if (e.button !== 0 || e.shiftKey || e.altKey) return
          if (!get(store.outline, p.target)) return
          e.preventDefault()
          e.stopPropagation()
          hideUrlPreview()
          editor.view.dom.focus({ preventScroll: true })
          pullTexts(editor)
          store.jump({ id: p.target, end: true })
        }
        text.append(link)
      }
    }
    text.title = T.editor.basisJump
    text.onmousedown = (e) => {
      e.preventDefault()
      jump()
    }
    return row
  }
  text.contentEditable = 'plaintext-only'
  text.spellcheck = false
  text.title = T.editor.basisEdit
  text.dataset.id = id
  if (!raw) text.onfocus = () => text.textContent === T.common.empty && (text.textContent = '')
  /** 決めた本文を文書に入れる。いつも同じ文の本文なので、ほかの出現にも出る */
  const commit = () => {
    const t = (text.textContent ?? '').replace(/\s*\n\s*/g, ' ').trim()
    const now = get(store.outline, id)
    if (!now || now.text === t) return false
    pullTexts(editor)
    return store.commit(update(store.outline, id, (s) => void (s.text = t)), { render: true, hint: hintHere(editor) })
  }
  let cancelled = false
  text.onblur = () => {
    if (!cancelled) commit()
    cancelled = false
  }
  text.onkeydown = (e) => {
    if (isIme(e)) return
    const items = () => [...document.querySelectorAll<HTMLElement>(`.basis[data-key="${CSS.escape(conclusionKey)}"] .basis-text[data-id]`)]
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault()
      if (e.key === 'Escape') {
        cancelled = true
        text.textContent = displayText(raw, label) || T.common.empty
      }
      text.blur()
      leaveBasis(editor, conclusionKey, 1)
      return
    }
    const step = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) ? 1 : e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = items().indexOf(text)
    const nextId = items()[i + step]?.dataset.id
    cancelled = true
    commit()
    // 決めると欄が作り直されるので、描き直した後の欄で次の行を探す
    requestAnimationFrame(() => {
      const next = nextId && items().find((x) => x.dataset.id === nextId)
      if (next) placeCaretEnd(next)
      // 欄の端からは、下（↓）なら結論の行、上（↑）なら欄の上の行へ
      else leaveBasis(editor, conclusionKey, step)
    })
  }
  return row
}

/** 欄を出てエディタへ戻る。dir = 1 は結論の行の頭、-1 は欄の上の行の末尾（なければ結論の行） */
function leaveBasis(editor: Editor, conclusionKey: string, dir: 1 | -1) {
  const { state } = editor.view
  let at = -1
  state.doc.descendants((n, pos) => {
    if (at >= 0) return false
    if (n.type.name === 'listItem' && n.attrs.key === conclusionKey) at = pos
    return at < 0
  })
  if (at < 0) return editor.view.focus()
  const head = TextSelection.near(state.doc.resolve(at + 2))
  const before = dir < 0 ? Selection.findFrom(state.doc.resolve(at), -1, true) : null
  editor.view.dispatch(state.tr.setSelection(before ?? head).scrollIntoView())
  editor.view.focus()
}

/** 本文の末尾にカーソルを置く */
function placeCaretEnd(el: HTMLElement) {
  el.focus()
  const r = document.createRange()
  r.selectNodeContents(el)
  r.collapse(false)
  const sel = getSelection()
  sel?.removeAllRanges()
  sel?.addRange(r)
}

export const Basis = Extension.create({
  name: 'basis',
  addProseMirrorPlugins() {
    const editor = this.editor
    let cache: { doc: PMNode; o: unknown; st: ProvedState | undefined; map: Map<string, BasisOf>; set: DecorationSet } | null = null
    return [
      new Plugin({
        key: new PluginKey('basis'),
        props: {
          decorations(state) {
            const st = provedKey.getState(state)
            const map = basisMap(st)
            const o = store.outline
            if (cache && cache.doc === state.doc && cache.o === o && cache.st === st && cache.map === map) return cache.set
            if (!map.size) {
              cache = { doc: state.doc, o, st, map, set: DecorationSet.empty }
              return DecorationSet.empty
            }
            const done = new Set(st?.done ?? [])
            const est = new Set(st?.established ?? [])
            const seen = new Set<string>()
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const id = n.attrs.id as string | null
              if (!id) return true
              const first = !seen.has(id)
              seen.add(id)
              // 前提欄は畳んだ論証の要約：支えを展開した行や順行鎖の step（直上に展開済み）では出さず、畳んだままの前提（∵ の子）へ分散する（ADR 0141・0142）
              if (!first || n.attrs.supportsShown || n.attrs.chain === 'step') return true
              const bo = map.get(id)
              // 前に出た文でも出す（Lean を見なくても何に乗っているかが読めるように。ADR 0084）
              const groups = bo?.groups ?? []
              if (!groups.length) return true
              const key = n.attrs.key as string
              const proved = !!bo?.proved
              const inOrder = n.attrs.relStyle === 'order'
              const inPremise = n.attrs.rel === 'premise'
              const inPremiseMid = inPremise && (n.attrs.chain ? n.attrs.chain !== 'top' : !n.attrs.gstart)
              const gkey = n.attrs.gkey as string | null
              const groupProved = inPremiseMid && !!gkey && done.has(gkey)
              const groupCond =
                groupProved &&
                !gkey!
                  .slice(gkey!.indexOf('|') + 1)
                  .split(' ')
                  .filter(Boolean)
                  .every((p) => est.has(p))
              // 本文が変わったら作り直す（直している間は決めるまで変えないので、作り直されない）
              const allIds = [...new Set(groups.flat())]
              const texts = allIds.map((x) => get(o, x)?.text ?? '').join('\u0000')
              const directSig = allIds.map((x) => (isDirectPremise(o, id, x) ? '1' : '0')).join('')
              const gsig = groups.map((g) => g.join(' ')).join('/')
              // DOM 生成は遅延工場関数にして、キー一致時の無駄な createElement を完全に省く
              const makeBox = () => {
                const box = document.createElement('div')
                box.className = [
                  'basis',
                  proved ? 'proved' : '',
                  inOrder ? 'order-basis' : '',
                  inPremise ? 'premise-basis' : '',
                  inPremiseMid ? 'premise-mid' : '',
                  groupProved ? 'group-proved' : '',
                  groupCond ? 'group-cond' : '',
                ]
                  .filter(Boolean)
                  .join(' ')
                box.contentEditable = 'false'
                box.dataset.key = key
                const head = document.createElement('div')
                head.className = 'basis-head'
                const headText = document.createElement('span')
                headText.textContent = T.editor.basis
                const add = document.createElement('button')
                add.type = 'button'
                add.className = 'basis-add'
                add.textContent = '+'
                add.title = T.editor.basisAdd
                add.onmousedown = (e) => {
                  e.preventDefault()
                  basisActions.add(id)
                }
                head.append(headText, add)
                box.append(head)
                groups.forEach((g, gi) => {
                  if (gi > 0) {
                    const or = document.createElement('div')
                    or.className = 'basis-or'
                    or.textContent = T.editor.basisOr
                    box.append(or)
                  }
                  for (const x of g) box.append(basisRow(editor, x, id, key))
                })
                return box
              }
              decos.push(
                Decoration.widget(pos, makeBox, {
                  side: -1,
                  ignoreSelection: true,
                  key: `basis|${key}|${gsig}|${directSig}|${texts}|${proved ? 1 : 0}|${inOrder ? 1 : 0}|${inPremise ? 1 : 0}|${inPremiseMid ? 1 : 0}|${groupProved ? 1 : 0}|${groupCond ? 1 : 0}`,
                  // 欄の中の入力・キーは ProseMirror に渡さない（欄で本文を直す。ADR 0093）
                  stopEvent: () => true,
                }),
                // 欄の縦線を結論の行の記号へ下ろし、欄がどの文の前提かを示す（ADR 0106）
                Decoration.node(pos, pos + n.nodeSize, { class: proved ? 'has-basis basis-proved' : 'has-basis' }),
              )
              return true
            })
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, o, st, map, set }
            return set
          },
        },
      }),
    ]
  },
})

/**
 * AI のコマンドの実行（ADR 0041・0042）。lines：実行中の範囲の文の ID → コマンドの題（`*` は文書全体。青く示す）。
 * locked：書き換えを止める範囲（edits コマンドの実行中だけ。カーソルは置けるので同じ場所へ続けてコマンドを積める）。
 * labels：範囲の根の行末に出す印（実行中・終わって結果がある）
 */
export type RunningState = {
  lines: Record<string, string>
  locked: Record<string, string>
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
    let cache: { doc: PMNode; run: RunningState | undefined; set: DecorationSet } | null = null
    return [
      new Plugin<RunningState>({
        key: runningKey,
        state: {
          init: () => ({ lines: {}, locked: {}, labels: [] }),
          apply: (tr, v) => tr.getMeta(runningKey) ?? v,
        },
        // 実行中の範囲（edits コマンド）の行の本文は変えさせない（カーソル移動・選択は通すのでキューへ積める。構造の操作は store が断る。ADR 0042）
        filterTransaction: (tr, state) => {
          if (!tr.docChanged || store.rendering || tr.getMeta('leanings')) return true
          const lockedMap = runningKey.getState(state)?.locked ?? {}
          const locked = lockedParagraphs(state.doc, lockedMap)
          if (!locked.length) return true
          let hit = false
          tr.steps.forEach((step, i) => {
            const back = tr.mapping.slice(0, i)
            step.getMap().forEach((from, to) => {
              if (locked.some((r) => back.map(r.from, 1) <= to && from <= back.map(r.to, -1))) hit = true
            })
          })
          if (hit) {
            const name = Object.values(lockedMap)[0]
            store.onRefuse?.(T.editor.lockedRange(name))
          }
          return !hit
        },
        props: {
          decorations(state) {
            const run = runningKey.getState(state)
            if (cache && cache.doc === state.doc && cache.run === run) return cache.set
            if (!run || (!Object.keys(run.lines).length && !run.labels.length)) {
              cache = { doc: state.doc, run, set: DecorationSet.empty }
              return DecorationSet.empty
            }
            const decos: Decoration[] = []
            const labeled = new Set<string>()
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const id = n.attrs.id as string
              const t = run.lines[id] ?? run.lines['*']
              const isLocked = (run.locked[id] ?? run.locked['*']) !== undefined
              const end = pos + 1 + n.firstChild!.nodeSize
              if (t !== undefined) {
                decos.push(Decoration.node(pos, pos + n.nodeSize, { class: isLocked ? 'running locked' : 'running', title: T.editor.running(t) }))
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
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, run, set }
            return set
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
    let cache: { doc: PMNode; marks: Record<string, string>; set: DecorationSet } | null = null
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
            if (cache && cache.doc === state.doc && cache.marks === marks) return cache.set
            if (!Object.keys(marks).length) {
              cache = { doc: state.doc, marks, set: DecorationSet.empty }
              return DecorationSet.empty
            }
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const cls = marks[n.attrs.id as string]
              if (cls) decos.push(Decoration.node(pos + 1, pos + 1 + n.firstChild!.nodeSize, { class: cls }))
              return true
            })
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, marks, set }
            return set
          },
        },
      }),
    ]
  },
})

/**
 * 形式化後に本文や限定（∖）が変わった文の印（ADR 0111）。行末に控えめなバッジを出し、押すと右の欄を開く。
 * ✓ の色分け（ADR 0020）は変えず、ウィジェットで描く
 */
export const staleFormalKey = new PluginKey<StaleMap>('staleFormal')
export const staleFormalActions: { open: (id: string) => void } = { open: () => {} }

export const StaleFormal = Extension.create({
  name: 'staleFormal',
  addProseMirrorPlugins() {
    let cache: { doc: PMNode; map: StaleMap | undefined; set: DecorationSet } | null = null
    return [
      new Plugin<StaleMap>({
        key: staleFormalKey,
        state: {
          init: () => ({}),
          apply: (tr, v) => tr.getMeta(staleFormalKey) ?? v,
        },
        props: {
          decorations(state) {
            const map = staleFormalKey.getState(state)
            if (cache && cache.doc === state.doc && cache.map === map) return cache.set
            if (!map || !Object.keys(map).length) {
              cache = { doc: state.doc, map, set: DecorationSet.empty }
              return DecorationSet.empty
            }
            const o = store.outline
            const label = (x: string) => get(o, x)?.text ?? x
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const id = n.attrs.id as string
              const info = map[id]
              if (!info) return true
              const prev = displayText(info.prevText, label)
              const reason =
                info.textChanged && info.qualifiersChanged
                  ? T.panel.staleBoth(prev)
                  : info.textChanged
                    ? T.panel.staleText(prev)
                    : T.panel.staleQualifiers
              const end = pos + 1 + n.firstChild!.nodeSize
              decos.push(
                Decoration.widget(
                  end - 1,
                  () => {
                    const b = document.createElement('span')
                    b.className = 'stale-mark'
                    b.textContent = T.editor.staleMark
                    b.title = T.editor.staleMarkTitle(reason)
                    b.contentEditable = 'false'
                    b.onmousedown = (e) => {
                      e.preventDefault()
                      staleFormalActions.open(id)
                    }
                    return b
                  },
                  { side: 1, ignoreSelection: true, key: `stale|${id}|${info.textChanged ? 1 : 0}|${info.qualifiersChanged ? 1 : 0}|${prev}` },
                ),
              )
              return true
            })
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, map, set }
            return set
          },
        },
      }),
    ]
  },
})
