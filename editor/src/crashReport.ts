/** 画面の描画エラーを報告・コピーしやすい文字列にまとめる */
export function formatCrashReport(error: unknown, componentStack?: string): string {
  const parts: string[] = []
  if (error instanceof Error) {
    const head = error.name && error.message ? `${error.name}: ${error.message}` : error.message || error.name || 'Error'
    if (error.stack && error.stack.includes(head)) {
      parts.push(error.stack.trim())
    } else {
      parts.push(head)
      if (error.stack) parts.push(error.stack.trim())
    }
  } else if (typeof error === 'string') {
    parts.push(error)
  } else {
    try {
      parts.push(JSON.stringify(error, null, 2) ?? String(error))
    } catch {
      parts.push(String(error))
    }
  }
  const stack = componentStack?.trim()
  if (stack) parts.push(`Component stack:\n${stack}`)
  return parts.join('\n\n')
}
