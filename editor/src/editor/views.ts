// 行に付けた HTML を、行の下（子より前）に出す（ADR 0092）。同じ文が何度出ても最初の出現だけ。
// 中身は views.ts の viewFrame（sandbox の iframe）。付ける・外すの保存は App が行い、ここには viewsKey で渡す
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { T } from '../i18n/index.ts'
import { viewFrame } from '../views.ts'

export interface ViewsState {
  /** 文の ID → 付けた HTML */
  views: Record<string, string>
  /** 畳んだ文の ID（アプリを開いている間だけ覚える） */
  folded: string[]
}

export const viewsKey = new PluginKey<ViewsState>('views')

/** 外す（App が `.leanings/views` から消す） */
export const viewActions: { remove: (id: string) => void } = { remove: () => {} }

/** 中身が変わったら描き直すための短い鍵 */
function hash(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return `${s.length}:${h >>> 0}`
}

function button(text: string, title: string, onPress: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.className = 'link'
  b.textContent = text
  b.title = title
  b.onmousedown = (e) => {
    e.preventDefault()
    onPress(b)
  }
  return b
}

export const Views = Extension.create({
  name: 'views',
  addProseMirrorPlugins() {
    const editor = this.editor
    const setFolded = (id: string, fold: boolean) => {
      const st = viewsKey.getState(editor.state)!
      const folded = fold ? [...st.folded, id] : st.folded.filter((x) => x !== id)
      editor.view.dispatch(editor.state.tr.setMeta(viewsKey, { ...st, folded }))
    }
    return [
      new Plugin<ViewsState>({
        key: viewsKey,
        state: {
          init: () => ({ views: {}, folded: [] }),
          apply: (tr, v) => tr.getMeta(viewsKey) ?? v,
        },
        props: {
          decorations(state) {
            const st = viewsKey.getState(state)
            if (!st || !Object.keys(st.views).length) return DecorationSet.empty
            const seen = new Set<string>()
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const id = n.attrs.id as string | null
              const html = id ? st.views[id] : undefined
              if (!id || html === undefined || seen.has(id)) return true
              seen.add(id)
              const folded = st.folded.includes(id)
              const make = () => {
                const box = document.createElement('div')
                box.className = 'view' + (folded ? ' folded' : '')
                box.contentEditable = 'false'
                const head = document.createElement('div')
                head.className = 'view-head'
                const name = document.createElement('span')
                name.textContent = T.editor.viewTitle
                head.append(
                  name,
                  button(folded ? '▸' : '▾', folded ? T.editor.viewOpen : T.editor.viewFold, () => setFolded(id, !folded)),
                  // 取り消せないので、2回押して外す
                  button('✕', T.editor.viewRemove, (b) => {
                    if (b.dataset.sure) return viewActions.remove(id)
                    b.dataset.sure = '1'
                    b.textContent = T.editor.viewRemoveSure
                  }),
                )
                box.append(head)
                if (!folded) box.append(viewFrame(html, T.editor.viewTitle))
                return box
              }
              // 行の段落の後（子の箇条書きより前）。鍵が同じなら iframe を作り直さない（中の状態が残る）
              decos.push(
                Decoration.widget(pos + 1 + n.firstChild!.nodeSize, make, {
                  side: -1,
                  ignoreSelection: true,
                  key: `view|${id}|${folded ? 'f' : 'o'}|${hash(html)}`,
                }),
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
