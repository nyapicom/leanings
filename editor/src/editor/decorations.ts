// 行に重ねる印：2回目以降の出現の開く・畳む、Lean のエラー、証明の状態（ADR 0011・0016・0020）。
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { store } from '../store.ts'
import { pullTexts } from './view.ts'
import { insideHint } from './structure.ts'

/** 2回目以降の出現の行末に、開く ⋯・畳む ▴ の印を出す（押すと切り替える） */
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
              if (n.type.name !== 'listItem' || !(n.attrs.collapsed || n.attrs.opened)) return true
              const key = n.attrs.key as string
              const id = n.attrs.id as string
              const end = pos + 2 + n.firstChild!.content.size
              decos.push(
                Decoration.widget(
                  end,
                  () => {
                    const b = document.createElement('span')
                    b.className = 'fold-mark' + (n.attrs.opened ? ' opened' : '')
                    b.textContent = n.attrs.opened ? ' ▴' : ' ⋯'
                    b.title = n.attrs.opened ? '畳む（⌘↑）' : 'ここで開く（⌘↓）'
                    b.contentEditable = 'false'
                    b.onmousedown = (e) => {
                      e.preventDefault()
                      pullTexts(editor)
                      editor.view.focus() // エディタの外から押しても、続けてキーで操作できるように
                      const opening = !n.attrs.opened
                      store.toggleOpen(key, opening, opening ? insideHint(key, id) : { key, id, end: true })
                    }
                    return b
                  },
                  { side: 1, ignoreSelection: true, key: `${key}|${n.attrs.opened ? 1 : 0}` },
                ),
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
