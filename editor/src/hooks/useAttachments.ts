// 行の付けもの（HTML ビュー・画像）の読み込み・保存とエディタ反映（ADR 0092・0098・0109）
import { useEffect, useState, type MutableRefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { invoke } from '@tauri-apps/api/core'
import { T } from '../i18n/index.ts'
import { store, type Attach } from '../store.ts'
import { imageExt, viewActions, viewsKey, whenNotComposing, type AttachedImage } from '../editor/index.ts'
import { imageName } from '../views.ts'

export function useAttachments(
  editor: Editor | null,
  workspace: string,
  workspaceRef: MutableRefObject<string>,
  setStatus: (s: string) => void,
) {
  const [views, setViews] = useState<Record<string, string>>({})
  const [images, setImages] = useState<Record<string, AttachedImage[]>>({})

  store.onAttach = (prev, next) => {
    setViews(next.views)
    setImages(next.images)
    const ws = workspaceRef.current
    if (!ws || prev === next) return
    const fail = (e: unknown) => setStatus(T.common.error(String(e)))
    for (const id of new Set([...Object.keys(prev.views), ...Object.keys(next.views)]))
      if (prev.views[id] !== next.views[id]) invoke('write_view', { dir: ws, id, html: next.views[id] ?? '' }).catch(fail)
    const names = (a: Attach) => new Map(Object.values(a.images).flat().map((im) => [im.name, im.url]))
    const [was, now] = [names(prev), names(next)]
    for (const [name, url] of now)
      if (!was.has(name)) invoke('write_image', { dir: ws, name, data: url.slice(url.indexOf(',') + 1) }).catch(fail)
    for (const name of was.keys()) if (!now.has(name)) invoke('remove_image', { dir: ws, name }).catch(fail)
  }

  useEffect(() => {
    store.loadAttach({ views: {}, images: {} })
    if (!workspace) return
    void Promise.all([
      invoke<[string, string][]>('list_views', { dir: workspace }),
      invoke<[string, string, string][]>('list_images', { dir: workspace }),
    ])
      .then(([vs, xs]) => {
        if (workspaceRef.current !== workspace) return
        const imgs: Record<string, AttachedImage[]> = {}
        for (const [id, name, url] of xs) (imgs[id] ??= []).push({ name, url })
        store.loadAttach({ views: Object.fromEntries(vs), images: imgs })
      })
      .catch((e) => setStatus(T.common.error(String(e))))
  }, [workspace, workspaceRef, setStatus])

  /** 行に HTML を付ける（html が空なら外す） */
  const writeView = (id: string, html: string) => {
    const next = { ...store.attach.views }
    if (html) next[id] = html
    else delete next[id]
    store.commitAttach({ ...store.attach, views: next })
  }

  viewActions.remove = (id) => writeView(id, '')
  /** 貼り付けた画像を行に付ける（何枚でも1回の取り消し） */
  viewActions.addImages = async (id, files) => {
    const ws = workspace
    if (!ws) return
    const added: AttachedImage[] = []
    try {
      for (const f of files) {
        const ext = imageExt(f)
        if (!ext) continue
        const url = await new Promise<string>((ok, ng) => {
          const r = new FileReader()
          r.onload = () => ok(String(r.result))
          r.onerror = () => ng(r.error)
          r.readAsDataURL(f)
        })
        added.push({ name: imageName(id, ext, store.attach, added), url })
      }
    } catch (e) {
      setStatus(T.common.error(String(e)))
    }
    if (!added.length || workspaceRef.current !== ws) return
    const a = store.attach
    store.commitAttach({ ...a, images: { ...a.images, [id]: [...(a.images[id] ?? []), ...added] } })
  }

  viewActions.removeImage = (name) => {
    const a = store.attach
    const next = Object.fromEntries(
      Object.entries(a.images)
        .map(([id, xs]) => [id, xs.filter((x) => x.name !== name)] as const)
        .filter(([, xs]) => xs.length),
    )
    store.commitAttach({ ...a, images: next })
  }

  useEffect(() => {
    if (!editor) return
    whenNotComposing(editor, () => {
      const st = viewsKey.getState(editor.state)
      editor.view.dispatch(editor.state.tr.setMeta(viewsKey, { folded: st?.folded ?? [], views, images }))
    })
  }, [editor, views, images])

  return { views, images, writeView }
}
