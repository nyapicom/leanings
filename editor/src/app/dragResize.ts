// 横方向の境界ドラッグリサイズ（2 ペイン分割・右パネル幅で共有）。
import type React from 'react'

export function startHorizontalDrag(
  e: React.MouseEvent,
  handlers: {
    onMove: (clientX: number) => void
    onEnd: () => void
  },
) {
  if (e.button !== 0) return
  e.preventDefault()
  const onMove = (ev: MouseEvent) => handlers.onMove(ev.clientX)
  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    document.body.classList.remove('resizing-split')
    handlers.onEnd()
  }
  document.body.classList.add('resizing-split')
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}
