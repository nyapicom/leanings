// 共通のモーダル枠（設定・AI 結果ダイアログ）。
import type { KeyboardEventHandler, ReactNode } from 'react'

export function ModalDialog(props: {
  title: ReactNode
  actions?: ReactNode
  backdropClassName?: string
  dialogClassName?: string
  onClose: () => void
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  children: ReactNode
}) {
  const { title, actions, backdropClassName, dialogClassName, onClose, onKeyDown, children } = props
  return (
    <div
      className={backdropClassName ? `report-backdrop ${backdropClassName}` : 'report-backdrop'}
      onMouseDown={onClose}
    >
      <div
        className={dialogClassName ? `report ${dialogClassName}` : 'report'}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="report-head">
          <strong>{title}</strong>
          {actions}
        </div>
        {children}
      </div>
    </div>
  )
}
