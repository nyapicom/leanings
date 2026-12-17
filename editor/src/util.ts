// 小さな道具。

/** パスの最後の部分（ファイル名） */
export function baseName(p: string): string {
  return p.slice(p.lastIndexOf('/') + 1)
}

/** ワークスペースの中のパスは相対で見せる */
export function relativeTo(dir: string, p: string): string {
  return dir && p.startsWith(dir + '/') ? p.slice(dir.length + 1) : p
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
