// `[[` で文の候補を出し、リンクを入れる。
import { T } from '../i18n/index.ts'
import { Extension } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion from '@tiptap/suggestion'
import { emptySentence, newId } from '../model.ts'
import { addSentence } from '../ops.ts'
import { store } from '../store.ts'
import { orderKey, ranker, recordPick } from '../rank.ts'
import { isIme } from '../util.ts'
import { currentOcc, hintHere, labelOf, pullTexts } from './view.ts'

// ---- `[[` で文の候補 ----

type SuggestItem = { id?: string; label: string; create?: string }

/** `[[` で文の候補を出す。候補になければ、その語句だけの文（根）を作ってリンクする */
export const LinkSuggest = Extension.create({
  name: 'linkSuggest',
  priority: 1100, // 候補を出している間の Enter を、SentenceKeys（文を分ける）より先に受ける
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      Suggestion<SuggestItem>({
        editor,
        pluginKey: new PluginKey('linkSuggest'),
        char: '[[',
        allowSpaces: true,
        allowedPrefixes: null, // 前に空白がなくても（日本語の文中でも）候補を出す
        startOfLine: false,
        items: ({ query }) => {
          const q = query.toLowerCase()
          const here = currentOcc(editor)?.id
          const o = store.outline
          const label = (id: string) => labelOf(o, id) ?? ''
          // 合うものを、続けて含む位置が前のもの・よく選ぶ文・関係の多い文・短い文の順に（ADR 0079）
          const rank = ranker(o, label)
          const found: SuggestItem[] = o.sentences
            .map((s) => ({ s, at: s.id === here ? -1 : label(s.id).toLowerCase().indexOf(q) }))
            .filter((x) => x.at >= 0)
            .map((x) => ({ ...x, key: orderKey(x.at, rank(x.s.id)) }))
            .sort((a, b) => a.key - b.key)
            .slice(0, 8)
            .map(({ s }) => ({ id: s.id, label: label(s.id) }))
          if (query.trim()) found.push({ label: T.editor.newSentence(query.trim()), create: query.trim() })
          return found
        },
        command: ({ editor, range, props }) => {
          const target = props.create ? newId() : props.id
          if (props.id) recordPick(props.id)
          const label = props.create ?? props.label
          editor.chain().focus().deleteRange(range).insertContent({ type: 'leanLink', attrs: { target, label } }).run()
          pullTexts(editor)
          if (props.create && target)
            store.commit(addSentence(store.outline, emptySentence(target, props.create)), { hint: hintHere(editor) })
        },
        render: () => {
          let el: HTMLDivElement | null = null
          let items: SuggestItem[] = []
          let index = 0
          let run: (i: SuggestItem) => void = () => {}
          const draw = () => {
            if (!el) return
            el.innerHTML = ''
            items.forEach((it, i) => {
              const b = document.createElement('div')
              b.className = 'suggest-item' + (i === index ? ' active' : '') + (it.create ? ' create' : '')
              b.textContent = it.label || T.common.empty
              b.onmousedown = (e) => {
                e.preventDefault()
                run(it)
              }
              el!.appendChild(b)
            })
          }
          const place = (rect: DOMRect | null | undefined) => {
            if (!el || !rect) return
            el.style.left = `${rect.left}px`
            el.style.top = `${rect.bottom + 4}px`
          }
          return {
            onStart: (props) => {
              el = document.createElement('div')
              el.className = 'suggest'
              document.body.appendChild(el)
              items = props.items
              index = 0
              run = props.command
              draw()
              place(props.clientRect?.())
            },
            onUpdate: (props) => {
              items = props.items
              index = Math.min(index, Math.max(items.length - 1, 0))
              run = props.command
              draw()
              place(props.clientRect?.())
            },
            onKeyDown: ({ event }) => {
              if (isIme(event)) return false
              if (event.key === 'ArrowDown') index = (index + 1) % Math.max(items.length, 1)
              else if (event.key === 'ArrowUp') index = (index - 1 + items.length) % Math.max(items.length, 1)
              else if (event.key === 'Enter') {
                if (items[index]) run(items[index])
                return true
              } else return false
              draw()
              return true
            },
            onExit: () => {
              el?.remove()
              el = null
            },
          }
        },
      }),
    ]
  },
})
