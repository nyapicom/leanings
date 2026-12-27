import { useEffect, useRef, useState } from 'react'
import { T } from './i18n/index.ts'
import { copyToClipboard } from './util.ts'

/** テキストを1クリックでクリップボードへコピーする小さなボタン */
export function CopyButton({
  text,
  label,
  className,
  title,
}: {
  text: string
  label?: string
  className?: string
  title?: string
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const onClick = async () => {
    if (await copyToClipboard(text)) {
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1500)
    }
  }

  return (
    <button
      type="button"
      className={className}
      title={title ?? label ?? T.common.copy}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={() => void onClick()}
    >
      {copied ? T.common.copied : (label ?? T.common.copy)}
    </button>
  )
}
