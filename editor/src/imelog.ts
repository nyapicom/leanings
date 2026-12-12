// 開発時だけ：日本語入力の経過を記録する（WKWebView で文字が二重に入る原因を調べるため）。
// 入力のイベント・ProseMirror の変更・こちらの描き直しを、そのときの段落の中身（モデルと DOM）と一緒に残し、
// 少し止まるたびにファイルへ書き出す。
import type { Editor } from '@tiptap/core'
import { invoke } from '@tauri-apps/api/core'

export const IME_LOG_PATH = '/tmp/leanings-ime.log'

let editorRef: Editor | null = null
const lines: string[] = []
let timer: number | undefined
const t0 = performance.now()

/** 今の段落の中身（ProseMirror の文書と DOM） */
function snapshot(): string {
  const e = editorRef
  if (!e) return ''
  const { $from } = e.state.selection
  const pm = $from.parent.textContent
  const sel = window.getSelection()
  const node = sel?.anchorNode
  const el = node instanceof Element ? node : node?.parentElement
  const dom = el?.closest('p')?.textContent ?? ''
  return `composing=${e.view.composing} pm=${JSON.stringify(pm)} dom=${JSON.stringify(dom)} sel=${$from.parentOffset}/${sel?.anchorOffset}`
}

/** 1行記録する（記録を入れていなければ何もしない） */
export function imeLog(msg: string) {
  if (!editorRef) return
  lines.push(`${(performance.now() - t0).toFixed(0).padStart(7)} ${msg} | ${snapshot()}`)
  if (lines.length > 3000) lines.splice(0, lines.length - 3000)
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    invoke('write_file', { path: IME_LOG_PATH, content: lines.join('\n') + '\n' }).catch(() => {})
  }, 300)
}

export function installImeLog(editor: Editor) {
  if (editorRef) return
  editorRef = editor
  const dom = editor.view.dom
  for (const type of ['keydown', 'compositionstart', 'compositionupdate', 'compositionend', 'beforeinput', 'input']) {
    dom.addEventListener(
      type,
      (ev) => {
        const e = ev as KeyboardEvent & CompositionEvent & InputEvent
        const detail =
          type === 'keydown'
            ? `key=${e.key} code=${e.keyCode} isComposing=${e.isComposing}`
            : type.startsWith('composition')
              ? `data=${JSON.stringify(e.data)}`
              : `inputType=${e.inputType} data=${JSON.stringify(e.data)} isComposing=${e.isComposing}`
        imeLog(`ev ${type} ${detail}`)
      },
      true,
    )
  }
  editor.on('transaction', ({ transaction: tr }) => {
    if (!tr.docChanged) return
    const steps = tr.steps.map((s) => JSON.stringify(s.toJSON())).join(' ')
    const metas = ['leanings', 'composition', 'uiEvent', 'pointer'].filter((k) => tr.getMeta(k) !== undefined)
    imeLog(`tr meta=[${metas.join(',')}] ${steps.slice(0, 300)}`)
  })
  imeLog('start')
}
