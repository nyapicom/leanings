// 行に重ねる印：2回目以降の出現の開く・畳む、支えの畳み（ADR 0035）、Lean のエラー、証明の状態（ADR 0011・0016・0020）。
import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { store } from '../store.ts'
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
                  mark(editor, a.opened ? 'opened' : '', a.opened ? ' ▴' : ' ⋯', a.opened ? '畳む（⌘↑）' : 'ここで開く（⌘↓）', () =>
                    store.toggleOpen(key, !a.opened, a.opened ? here : insideHint(key, id)),
                  ),
                )
              if (a.folded)
                add(`folded:${a.folded}`, () =>
                  supportsMark(
                    mark(editor, 'supports', ' ', '前提・裏付けを出す（⌘↓）', () => store.toggleSupports(key, true, here)),
                    a.folded,
                  ),
                )
              if (a.supportsShown)
                add('shown', () =>
                  mark(editor, 'supports-shown', ' ▴', '前提・裏付けを畳む（⌘↑）', () => store.toggleSupports(key, false, here)),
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
 */
export type ProvedState = { done: string[]; established: string[] }
export const provedKey = new PluginKey<ProvedState>('proved')

export const Proved = Extension.create({
  name: 'proved',
  addProseMirrorPlugins() {
    return [
      new Plugin<ProvedState>({
        key: provedKey,
        state: {
          init: () => ({ done: [], established: [] }),
          apply: (tr, v) => tr.getMeta(provedKey) ?? v,
        },
        props: {
          decorations(state) {
            const st = provedKey.getState(state)
            const done = new Set(st?.done ?? [])
            const est = new Set(st?.established ?? [])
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
              if (n.attrs.id && est.has(n.attrs.id)) cls.push('established')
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
 * AI のコマンドの実行中の範囲（ADR 0041）。文の ID → コマンドの題。`*` は文書全体
 */
export const runningKey = new PluginKey<Record<string, string>>('running')

export const Running = Extension.create({
  name: 'running',
  addProseMirrorPlugins() {
    return [
      new Plugin<Record<string, string>>({
        key: runningKey,
        state: {
          init: () => ({}),
          apply: (tr, v) => tr.getMeta(runningKey) ?? v,
        },
        props: {
          decorations(state) {
            const run = runningKey.getState(state) ?? {}
            if (!Object.keys(run).length) return DecorationSet.empty
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const t = run[n.attrs.id] ?? run['*']
              if (t) decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'running', title: `${t} を実行中` }))
              return true
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})
