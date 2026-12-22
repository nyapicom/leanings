// 行に付けた HTML（ADR 0092）と画像（ADR 0098）を、行の下（子より前）に出す。同じ文が何度出ても最初の出現だけ。
// 中身は views.ts の viewFrame（sandbox の iframe）。付ける・外すの保存は App が行い、ここには viewsKey で渡す
import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { T } from '../i18n/index.ts'
import type { AttachedImage } from '../store.ts'
import { viewFrame } from '../views.ts'

export type { AttachedImage }

export interface ViewsState {
  /** 文の ID → 付けた HTML */
  views: Record<string, string>
  /** 文の ID → 付けた画像（付けた順） */
  images: Record<string, AttachedImage[]>
  /** 畳んだ文の ID（アプリを開いている間だけ覚える） */
  folded: string[]
}

export const viewsKey = new PluginKey<ViewsState>('views')

/** 付ける・外す（App が store の付けものを変え、`html/`・`images/` に書く。取り消せる。ADR 0109） */
export const viewActions: {
  remove: (id: string) => void
  /** 画像を文 id の行に付ける */
  addImages: (id: string, files: File[]) => void
  removeImage: (name: string) => void
} = {
  remove: () => {},
  addImages: () => {},
  removeImage: () => {},
}

/** 貼り付け・落とし込みで届いた画像（ファイルの形で届く） */
export function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return []
  // 文字に画像の形も添えて写すアプリ（Word など）がある。文字のある HTML が来たら文字として貼る
  const html = data.getData('text/html')
  if (html && new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim()) return []
  return [...data.items]
    .filter((i) => i.kind === 'file' && imageExt(i.type) !== null)
    .map((i) => i.getAsFile())
    .filter((f): f is File => !!f)
}

/** 画像の種類から付けるファイルの拡張子。扱わない種類は null */
export function imageExt(f: File | string): string | null {
  const type = typeof f === 'string' ? f : f.type
  return (
    { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }[type] ??
    null
  )
}

/** 画面の座標（CSS の px）にある行の文の ID */
export function rowIdAt(editor: Editor, x: number, y: number): string | null {
  const at = editor.view.posAtCoords({ left: x, top: y })
  if (!at) return null
  const $p = editor.state.doc.resolve(at.inside >= 0 ? at.inside : at.pos)
  for (let d = $p.depth; d > 0; d--) {
    const n = $p.node(d)
    if (n.type.name === 'listItem') return (n.attrs.id as string | null) ?? null
  }
  // 項目そのもの（行の外側）を指していれば、その項目
  const n = at.inside >= 0 ? editor.state.doc.nodeAt(at.inside) : null
  return n?.type.name === 'listItem' ? ((n.attrs.id as string | null) ?? null) : null
}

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
    let cache: { doc: PMNode; st: ViewsState | undefined; set: DecorationSet } | null = null
    return [
      new Plugin<ViewsState>({
        key: viewsKey,
        state: {
          init: () => ({ views: {}, images: {}, folded: [] }),
          apply: (tr, v) => tr.getMeta(viewsKey) ?? v,
        },
        props: {
          decorations(state) {
            const st = viewsKey.getState(state)
            if (cache && cache.doc === state.doc && cache.st === st) return cache.set
            if (!st || (!Object.keys(st.views).length && !Object.keys(st.images).length)) {
              cache = { doc: state.doc, st, set: DecorationSet.empty }
              return DecorationSet.empty
            }
            const seen = new Set<string>()
            const decos: Decoration[] = []
            state.doc.descendants((n, pos) => {
              if (n.type.name !== 'listItem') return true
              const id = n.attrs.id as string | null
              if (!id || seen.has(id)) return true
              const html = st.views[id]
              const imgs = st.images[id] ?? []
              if (html === undefined && !imgs.length) return true
              seen.add(id)
              const at = pos + 1 + n.firstChild!.nodeSize
              // 画像は HTML より上（行の段落のすぐ下）
              if (imgs.length) {
                const make = () => {
                  const box = document.createElement('div')
                  box.className = 'images'
                  box.contentEditable = 'false'
                  for (const im of imgs) {
                    const fig = document.createElement('div')
                    fig.className = 'image'
                    const img = document.createElement('img')
                    img.src = im.url
                    img.alt = ''
                    img.draggable = false
                    // ⌘Z で戻せるので1回で外す（ADR 0109）
                    const x = button('✕', T.editor.imageRemove, () => viewActions.removeImage(im.name))
                    fig.append(img, x)
                    box.append(fig)
                  }
                  return box
                }
                decos.push(
                  Decoration.widget(at, make, {
                    side: -2,
                    ignoreSelection: true,
                    key: `images|${id}|${imgs.map((i) => i.name).join('|')}`,
                  }),
                )
              }
              if (html === undefined) return true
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
                  // ⌘Z で戻せるので1回で外す（ADR 0109）
                  button('✕', T.editor.viewRemove, () => viewActions.remove(id)),
                )
                box.append(head)
                if (!folded) box.append(viewFrame(html, T.editor.viewTitle))
                return box
              }
              // 行の段落の後（子の箇条書きより前）。鍵が同じなら iframe を作り直さない（中の状態が残る）
              decos.push(
                Decoration.widget(at, make, {
                  side: -1,
                  ignoreSelection: true,
                  key: `view|${id}|${folded ? 'f' : 'o'}|${hash(html)}`,
                }),
              )
              return true
            })
            const set = DecorationSet.create(state.doc, decos)
            cache = { doc: state.doc, st, set }
            return set
          },
        },
      }),
    ]
  },
})
