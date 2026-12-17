// 行に付ける HTML（ADR 0092）。AI のコマンド（output: html）が作り、ワークスペースの `html/<文の ID>.html` に置く（ADR 0109）。
// 正本（Lean）には書かない：文の ID で付く付けもの。取り消しの単位には入る（store の Attach）。行の下に、外へ触れられない iframe で出す。
import { invoke } from '@tauri-apps/api/core'

/** 付けた HTML の中で許すもの：インラインのスクリプト・スタイルと data: の画像だけ。通信・外部の読み込みはさせない */
export const VIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:"

/** AI の答えから HTML を取り出す。```html のブロック、なければ答え全体が HTML の文書ならそれ。rest は残りの文 */
export function extractHtml(text: string): { html: string; rest: string } | null {
  const m = text.match(/```html[^\n]*\n([\s\S]*?)\n```/i)
  if (m) return { html: m[1].trim(), rest: (text.slice(0, m.index) + text.slice(m.index! + m[0].length)).trim() }
  const t = text.trim()
  if (/^(<!doctype html|<html)/i.test(t)) return { html: t, rest: '' }
  return null
}

/**
 * iframe の srcdoc にする文書。先頭に CSP を入れ、高さを親へ知らせるスクリプトを足す（sandbox で同一オリジンを
 * 許さないので、親は中を読めない。高さは postMessage で受け取る）
 */
export function frameDoc(html: string): string {
  // color-scheme を親の iframe とそろえる（そろわないと背景が不透明になる）
  const head = `<meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta http-equiv="Content-Security-Policy" content="${VIEW_CSP}">`
  // 高さは body で測る（documentElement の scrollHeight は iframe の高さより小さくならず、縮まない）
  const tail = `<script>(()=>{const b=document.body,f=()=>{const c=getComputedStyle(b);parent.postMessage({leaningsViewHeight:b.getBoundingClientRect().height+parseFloat(c.marginTop)+parseFloat(c.marginBottom)},'*')};new ResizeObserver(f).observe(b);addEventListener('load',f);f()})()</script>`
  const withHead = /<head[^>]*>/i.test(html)
    ? html.replace(/<head[^>]*>/i, (h) => h + head)
    : /<html[^>]*>/i.test(html)
      ? html.replace(/<html[^>]*>/i, (h) => `${h}<head>${head}</head>`)
      : `<!doctype html><html><head>${head}</head><body>${html}</body></html>`
  return /<\/body>/i.test(withHead) ? withHead.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${tail}</body>`) : withHead + tail
}

/** iframe の高さの上限（これを超える分は iframe の中でスクロールする） */
export const MAX_VIEW_HEIGHT = 720

/** 付けた HTML を見せる iframe を作る。高さは中から知らせてもらう */
export function viewFrame(html: string, title: string): HTMLIFrameElement {
  const f = document.createElement('iframe')
  f.className = 'view-frame'
  f.title = title
  // allow-same-origin は付けない：中のスクリプトから親（Tauri の IPC・文書）に触れさせない
  f.setAttribute('sandbox', 'allow-scripts')
  const doc = frameDoc(html)
  // Tauri の中では独立プロトコル（leanings-view://）から読み、本体の厳格な CSP（script-src 'self'）を継承させない（ADR 0114）
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    void invoke<string>('register_view_frame', { html: doc })
      .then((url) => {
        if (f.isConnected || !f.src) f.src = url
      })
      .catch(() => {
        f.srcdoc = doc
      })
  } else {
    f.srcdoc = doc
  }
  f.style.height = '160px'
  const onMessage = (e: MessageEvent) => {
    if (!f.isConnected) return removeEventListener('message', onMessage)
    if (e.source !== f.contentWindow) return
    const h = Number((e.data as { leaningsViewHeight?: unknown })?.leaningsViewHeight)
    if (h > 0) f.style.height = `${Math.min(Math.ceil(h), MAX_VIEW_HEIGHT)}px`
  }
  addEventListener('message', onMessage)
  return f
}

/**
 * 付ける画像のファイル名 `<文の ID>-<時刻>.<拡張子>`（ADR 0098・0109）。付けた順に並ぶよう時刻（ミリ秒）にし、
 * 付いている画像（取り消しで戻るものは消えたので重ならない）と、一緒に付けるものと重ならないようずらす
 */
export function imageName(id: string, ext: string, a: { images: Record<string, { name: string }[]> }, adding: { name: string }[] = [], now = Date.now()): string {
  const taken = new Set([...Object.values(a.images).flat(), ...adding].map((x) => x.name))
  for (let t = now; ; t++) {
    const name = `${id}-${t}.${ext.toLowerCase()}`
    if (!taken.has(name)) return name
  }
}
