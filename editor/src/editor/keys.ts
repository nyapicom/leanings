// キーと入力の受け口：構造の操作のキー、構造を変える変更の拒否、貼り付け、変換（日本語入力・音声入力）。
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { Slice, type Node as PMNode } from '@tiptap/pm/model'
import { get, update } from '../ops.ts'
import { store } from '../store.ts'
import { fetchUrlMeta, getCachedUrlMeta, parseSingleUrl, scheduleHideUrlPreview, showUrlPreview } from '../urls.ts'
import { isIme } from '../util.ts'
import { currentOcc, hintHere, pullTexts, rows } from './view.ts'
import { crossing, selectedTops } from './selection.ts'
import { backspace, deleteRows, enter, enterSiblingPremise, fold, indent, moveRows, outdent, setRelation, splitStray, zoomIn, zoomInto, zoomOut, bulletAt } from './structure.ts'
import { clip, dropCut, pasteClip, pasteMarkdown } from './clipboard.ts'
import { afterComposing, compositionEvents } from './compose.ts'
import { imageFiles, rowIdAt, viewActions } from './views.ts'

/**
 * 段落の中で、カーソルより下の視覚行に編集可能な中身（本文・リンク）があるか。
 * 行末のウィジェット（「典型的に」等のバッジ・畳む印・古い印等）は含めない。
 * WKWebView はこれらが次の行に折り返されたり末尾に並んだりすると、↓ で次の項目へ抜けられず止まる。
 */
function hasEditableLineBelow(view: EditorView, pos: number, pDOM: HTMLElement): boolean {
  const coords = view.coordsAtPos(pos, 1)
  const range = document.createRange()
  for (let child = pDOM.firstChild; child; child = child.nextSibling) {
    let boxes: DOMRectList
    if (child.nodeType === 1) {
      const el = child as HTMLElement
      if (el.classList.contains('ProseMirror-widget') || el.classList.contains('ProseMirror-trailingBreak') || el.tagName === 'BR') continue
      boxes = el.getClientRects()
    } else if (child.nodeType === 3) {
      const len = child.nodeValue?.length ?? 0
      if (!len) continue
      range.setStart(child, 0)
      range.setEnd(child, len)
      boxes = range.getClientRects()
    } else {
      continue
    }
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i]
      if (box.bottom > box.top + 1 && box.bottom - coords.bottom > (coords.bottom - box.top) * 2) return true
    }
  }
  return false
}

/** 段落の編集可能な最終行から、次の項目の1行目の goalX 付近へカーソルを移す */
function moveDownRow(view: EditorView, goalX: number): boolean {
  const { state } = view
  const sel = state.selection
  if (!(sel instanceof TextSelection) || !sel.empty) return false
  const { $head } = sel
  if ($head.parent.type.name !== 'paragraph') return false
  const rowPos = $head.before($head.depth - 1)
  const all = rows(state.doc)
  const idx = all.findIndex((r) => r.pos === rowPos)
  if (idx < 0 || idx + 1 >= all.length) return false
  const next = all[idx + 1]
  const nextStart = next.pos + 2
  const nextEnd = nextStart + next.node.firstChild!.content.size
  let targetPos = nextStart
  if (nextEnd > nextStart) {
    let head = view.coordsAtPos(nextStart, 1)
    // 次の行が画面外だと posAtCoords が null になるので、先に見える位置へ寄せてから測る
    if (head.bottom > window.innerHeight || head.top < 0) {
      const nextDOM = view.nodeDOM(next.pos + 1)
      if (nextDOM instanceof HTMLElement) {
        nextDOM.scrollIntoView({ block: 'nearest' })
        head = view.coordsAtPos(nextStart, 1)
      }
    }
    if (goalX > head.left) {
      const y = (head.top + head.bottom) / 2
      const hit = view.posAtCoords({ left: goalX, top: y })
      if (hit && hit.pos >= nextStart && hit.pos <= nextEnd) {
        targetPos = hit.pos
        // 複数行の次の段落で1行目の右端を超えて2行目の先頭へ回ったときは1行目の末尾へ戻す
        if (targetPos > nextStart) {
          const tc = view.coordsAtPos(targetPos, 1)
          if (tc.top >= head.bottom - 1 && targetPos < nextEnd) {
            targetPos = Math.max(nextStart, targetPos - 1)
          } else if (tc.top >= head.bottom - 1 && targetPos === nextEnd) {
            const tcBefore = view.coordsAtPos(targetPos, -1)
            if (tcBefore.top >= head.bottom - 1) targetPos = Math.max(nextStart, targetPos - 1)
          }
        }
      } else if (!hit) {
        targetPos = Math.min(nextEnd, nextStart + $head.parentOffset)
      } else {
        targetPos = nextEnd
      }
    }
  }
  view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(targetPos))).scrollIntoView())
  return true
}

export const SentenceKeys = Extension.create({
  name: 'sentenceKeys',
  priority: 1000, // ListKeymap・ListItem より先に
  addKeyboardShortcuts() {
    const ed = () => this.editor
    return {
      Enter: () => enter(ed()),
      'Shift-Enter': () => enterSiblingPremise(ed()),
      Backspace: () => backspace(ed()),
      // 項目をまたいでつなげない
      Delete: () => {
        if (crossing(ed().state)) return deleteRows(ed())
        if (!ed().state.selection.empty) return false
        const c = currentOcc(ed())
        return !!c && c.offset === c.node.firstChild!.content.size
      },
      Tab: () => indent(ed()),
      'Shift-Tab': () => outdent(ed()),
      // VS Code と同じく ⌥↑・⌥↓ で行を上下に動かす
      'Alt-ArrowUp': () => moveRows(ed(), -1),
      'Alt-ArrowDown': () => moveRows(ed(), 1),
      // Obsidian・VS Code と同じく ⌘] で字下げ、⌘[ で字上げ
      'Mod-]': () => indent(ed()),
      'Mod-[': () => outdent(ed()),
      // Workflowy・Logseq と同じく ⌘↓ で開き、⌘↑ で畳む（2回目以降の出現。ほかの行ではいつもの動き）
      'Mod-ArrowDown': () => fold(ed(), true),
      'Mod-ArrowUp': () => fold(ed(), false),
      // ⌥1〜⌥7 で親との関係を変える（右の欄の並び：その他・前提・裏付け・例示・反証・限定・順序。いちばん使うその他を ⌥1 に。ADR 0032・0109）
      'Alt-1': () => setRelation(ed(), '•'),
      'Alt-2': () => setRelation(ed(), 'premise'),
      'Alt-3': () => setRelation(ed(), '+'),
      'Alt-4': () => setRelation(ed(), '∋'),
      'Alt-5': () => setRelation(ed(), '-'),
      'Alt-6': () => setRelation(ed(), '∖'),
      'Alt-7': () => setRelation(ed(), '⟨order⟩'),
      // ⌘. でカーソルの文にズームし、⌘⇧. で1段戻る（ADR 0038）
      'Mod-.': () => zoomIn(ed()),
      'Shift-Mod-.': () => zoomOut(ed()),
      'Mod-x': () => clip(ed(), 'move'),
      'Mod-c': () => clip(ed(), 'ref'),
      // ⌘Enter で「主張」を切り替える
      'Mod-Enter': () => {
        pullTexts(ed())
        const c = currentOcc(ed())
        if (!c) return false
        store.commit(update(store.outline, c.id, (s) => void (s.claimed = !s.claimed)), { hint: hintHere(ed()) })
        return true
      },
      'Mod-z': () => {
        pullTexts(ed())
        store.undo(hintHere(ed()))
        return true
      },
      'Shift-Mod-z': () => {
        store.redo(hintHere(ed()))
        return true
      },
      'Mod-y': () => {
        store.redo(hintHere(ed()))
        return true
      },
    }
  },
  addProseMirrorPlugins() {
    const editor = this.editor
    const keysOf = (doc: PMNode) => rows(doc).map((r) => r.node.attrs.key).join('\n')
    /** ⇧⌘V が押された直後は複数行でも 1 行に結合して貼る（ADR 0119） */
    let plainPasteUntil = 0
    /** 連続で ↓ を押している間、元の横位置を覚えておく */
    let goalX: number | null = null
    return [
      new Plugin({
        key: new PluginKey('sentenceGuard'),
        // 止められずに段落が足されたときは、ここで文を分ける
        view: () => ({
          update: (view, prevState) => {
            if (view.state.doc !== prevState.doc) goalX = null
            let stray = false
            view.state.doc.descendants((n) => {
              if (n.type.name === 'listItem' && n.childCount > 1 && n.child(1).type.name === 'paragraph') stray = true
              return !stray
            })
            if (stray) setTimeout(() => afterComposing(editor, () => splitStray(editor)), 0)
          },
        }),
        // 描き直し以外で、項目の並び（構造）を変える変更は受け付けない
        filterTransaction: (tr) => {
          if (!tr.docChanged || store.rendering || tr.getMeta('leanings')) return true
          return keysOf(tr.before) === keysOf(tr.doc)
        },
        props: {
          // 項目をまたいで選んでいるときは、操作の対象になる行（子孫ごと）を塗る
          decorations: (state) => {
            const ts = selectedTops(state)
            if (!ts.length) return null
            return DecorationSet.create(
              state.doc,
              ts.map((r) => Decoration.node(r.pos, r.pos + r.node.nodeSize, { class: 'row-selected' })),
            )
          },
          handlePaste: (view, event, slice) => {
            // 画像はカーソルの行に付ける（ADR 0098）。本文には入れない
            const imgs = imageFiles(event.clipboardData)
            if (imgs.length) {
              const id = currentOcc(editor)?.id
              if (id) viewActions.addImages(id, imgs)
              return true
            }
            const text = event.clipboardData?.getData('text/plain') ?? ''
            if (store.clip && view.state.selection.empty && text === store.clip.text) return pasteClip(editor)
            if (text.includes('\n')) {
              const forcePlain = Date.now() < plainPasteUntil
              plainPasteUntil = 0
              if (!forcePlain && !crossing(view.state) && pasteMarkdown(editor, text)) return true
              view.dispatch(view.state.tr.insertText(text.replace(/\s*\n\s*/g, ' ')))
              return true
            }
            // 空の行（または段落全選択）に単一の URL を貼ったら、URL を文に結びつけてリンク先のタイトルを既定の本文にする（ADR 0137）
            const singleUrl = !crossing(view.state) ? parseSingleUrl(text) : null
            if (singleUrl) {
              const c = currentOcc(editor)
              const para = c?.node.firstChild
              const sel = view.state.selection
              const paraEmpty = para ? para.content.size === 0 : false
              const paraAllSelected =
                !!para &&
                !sel.empty &&
                sel.$from.parent === para &&
                sel.$to.parent === para &&
                sel.$from.parentOffset === 0 &&
                sel.$to.parentOffset === para.content.size
              if (c?.id && (paraEmpty || paraAllSelected)) {
                pullTexts(editor)
                const cur = get(store.outline, c.id)
                if (cur && (!cur.url || paraAllSelected)) {
                  const cachedTitle = getCachedUrlMeta(singleUrl)?.title || null
                  const placeholder = cachedTitle ?? singleUrl
                  const sentenceId = c.id
                  store.commit(
                    update(store.outline, sentenceId, (s) => {
                      s.url = singleUrl
                      s.text = placeholder
                    }),
                    { hint: { key: c.key, id: sentenceId, parent: c.parent, end: true } },
                  )
                  if (!cachedTitle) {
                    void fetchUrlMeta(singleUrl, true).then((meta) => {
                      const fetched = meta?.title?.trim()
                      if (!fetched || fetched === placeholder) return
                      afterComposing(editor, () => {
                        pullTexts(editor)
                        const latest = get(store.outline, sentenceId)
                        // 貼った後に書き手が編集・取り消ししていなければ取得タイトルで差し替える
                        if (!latest || latest.url !== singleUrl || latest.text !== placeholder) return
                        store.commit(
                          update(store.outline, sentenceId, (s) => {
                            s.text = fetched
                          }),
                          { hint: hintHere(editor) },
                        )
                      })
                    })
                  }
                  return true
                }
              }
            }
            // 文の中から写した文字（項目ごと写した形で届く）は、中身（文字とリンク）だけを入れる。
            // そのまま貼ると、空の行では項目ごと置き換わり、構造の変更として止められていた
            const blocks: PMNode[] = []
            slice.content.descendants((n) => (n.isTextblock ? (blocks.push(n), false) : true))
            if (blocks.length === 1) {
              view.dispatch(view.state.tr.replaceSelection(new Slice(blocks[0].content, 0, 0)).scrollIntoView())
              return true
            }
            return false
          },
          // 画像（Finder やほかのアプリから落としたもの）は落とした行に付ける。ほかは落とさせない。
          // Finder のファイルもここに来るよう、Tauri の落とし込みは切っている（tauri.conf.json の dragDropEnabled。Tauri の位置は macOS でずれる）
          handleDrop: (view, event) => {
            const imgs = imageFiles(event.dataTransfer)
            const id = imgs.length ? rowIdAt(editor, event.clientX, event.clientY) : null
            if (id) viewActions.addImages(id, imgs)
            return true
          },
          // 段落の編集可能な最終行からの ↓ を自前で次の項目へ移す（WKWebView が行末のウィジェットで止まるのを防ぐ）
          handleKeyDown: (view, event) => {
            if (event.key !== 'ArrowDown' || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || isIme(event) || view.composing) {
              return false
            }
            const sel = view.state.selection
            if (!(sel instanceof TextSelection) || !sel.empty) return false
            const { $head } = sel
            if ($head.parent.type.name !== 'paragraph') return false
            const pDOM = view.nodeDOM($head.before())
            if (!(pDOM instanceof HTMLElement)) return false
            if (goalX === null) goalX = view.coordsAtPos($head.pos, 1).left
            if (hasEditableLineBelow(view, $head.pos, pDOM)) return false
            return moveDownRow(view, goalX)
          },
          handleDOMEvents: {
            // ⇧⌘V の直後の paste は単一行ペーストにする
            keydown: (_view, event) => {
              const e = event as KeyboardEvent
              if (e.key !== 'ArrowDown') goalX = null
              if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'v') plainPasteUntil = Date.now() + 400
              return false
            },
            // 文中の [[…]] リンク先が外部 URL 付きの文ならホバーで概要を出す（ADR 0137）
            mouseover: (_view, event) => {
              const el = (event.target as HTMLElement | null)?.closest?.('.lean-link') as HTMLElement | null
              if (!el?.dataset.link) return false
              const target = get(store.outline, el.dataset.link)
              if (target?.url) showUrlPreview(el, target.url, el.textContent ?? '')
              return false
            },
            mouseout: (_view, event) => {
              const el = (event.target as HTMLElement | null)?.closest?.('.lean-link') as HTMLElement | null
              if (el?.dataset.link) scheduleHideUrlPreview()
              return false
            },
            // 行頭の点（関係の記号）を押すと、その文にズームする（ADR 0039）
            mousedown: (view, event) => {
              goalX = null
              const e = event as MouseEvent
              if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return false
              if ((e.target as HTMLElement).closest('p, .fold-mark')) return false
              const li = bulletAt(view.dom as HTMLElement, e.clientX, e.clientY)
              if (!li?.dataset.key || !li.dataset.id) return false
              e.preventDefault()
              pullTexts(editor)
              zoomInto(li.dataset.key, li.dataset.id)
              view.focus()
              return true
            },
            // 文の中の文字の切り取り・コピー：切り取ったまま置いていない文は消す（VS Code・Obsidian と同じ。⌘Z で戻る）
            copy: () => (setTimeout(() => dropCut(editor), 0), false),
            cut: () => (setTimeout(() => dropCut(editor), 0), false),
            // 変換中（音声入力など）の return はキーとして届かず、WebKit が段落を足そうとする。止めて Enter にする
            beforeinput: (view, event) => {
              const e = event as InputEvent
              if (e.inputType !== 'insertParagraph' && e.inputType !== 'insertLineBreak') return false
              if (!e.cancelable) return false // 足された段落は view の update で分ける
              e.preventDefault()
              setTimeout(() => afterComposing(editor, () => splitStray(editor) || enter(editor)), 0)
              return true
            },
            // 変換（日本語入力・音声入力）の始まりと終わり
            ...compositionEvents(editor),
          },
        },
      }),
    ]
  },
})
