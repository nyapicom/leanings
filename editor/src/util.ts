// 小さな道具。

/** パス区切りを `/` にそろえる（比較・URI 変換用） */
export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/')
}

/** 2 つのファイルパスが同じ場所を指すか（Windows の `\` / `/` やドライブレターの大文字小文字の揺らぎを吸収） */
export function samePath(a: string, b: string): boolean {
  if (a === b) return true
  const na = normalizePath(a)
  const nb = normalizePath(b)
  if (na === nb) return true
  if (/^[A-Za-z]:\//.test(na) && /^[A-Za-z]:\//.test(nb)) {
    return na[0].toLowerCase() === nb[0].toLowerCase() && na.slice(1) === nb.slice(1)
  }
  return false
}

/** パスの最後の部分（ファイル名） */
export function baseName(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return p.slice(i + 1)
}

/** 親フォルダのパス（区切りがなければ空文字） */
export function dirName(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return i >= 0 ? p.slice(0, i) : ''
}

/** フォルダと子要素をつなぐ（元のパスの区切り文字を保つ） */
export function joinPath(dir: string, ...parts: string[]): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
  let out = dir.replace(/[\\/]+$/, '')
  for (const part of parts) {
    const clean = part.replace(/^[\\/]+/, '')
    out = out ? `${out}${sep}${clean}` : clean
  }
  return out
}

/** ワークスペースの中のパスは相対で見せる */
export function relativeTo(dir: string, p: string): string {
  if (!dir) return p
  const nd = normalizePath(dir).replace(/\/+$/, '')
  const np = normalizePath(p)
  if (np.startsWith(nd + '/')) return np.slice(nd.length + 1)
  if (/^[A-Za-z]:\//.test(nd) && /^[A-Za-z]:\//.test(np) && nd[0].toLowerCase() === np[0].toLowerCase() && np.slice(1).startsWith(nd.slice(1) + '/')) {
    return np.slice(nd.length + 1)
  }
  return p
}

/** 表示の設定（前に開いていたワークスペースと文書、AI の設定）を覚える。読み書きできなくても動く */
export function remember(key: string, value: string) {
  try {
    localStorage.setItem(`leanings.${key}`, value)
  } catch {}
}

export function recall(key: string): string | null {
  try {
    return localStorage.getItem(`leanings.${key}`)
  } catch {
    return null
  }
}

/** IME 変換中（または WebKit で変換確定の Enter に付く keyCode === 229）なら true */
export function isIme(
  e: Pick<KeyboardEvent, 'isComposing' | 'keyCode' | 'key'> | { nativeEvent: Pick<KeyboardEvent, 'isComposing' | 'keyCode' | 'key'> },
): boolean {
  const ev = 'nativeEvent' in e ? e.nativeEvent : e
  return ev.isComposing || ev.keyCode === 229 || ev.key === 'Process'
}

/** ステータスの文言がエラー（コピー・全文表示すべき異常）かどうか */
export function isErrorStatus(
  status: string,
  markers: { errorPrefix: string; autoCommitPrefix: string; lspExited: string },
): boolean {
  if (!status) return false
  return (
    status.startsWith(markers.errorPrefix) ||
    status === markers.lspExited ||
    (markers.autoCommitPrefix !== '' && status.startsWith(markers.autoCommitPrefix))
  )
}

/** テキストをクリップボードへコピーする（WebView で clipboard API が拒否されても execCommand にフォールバック） */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {}
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}
