// ツールバー用の小さな SVG アイコン。

// 2 ペイン分割アイコン
export const SplitIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
    <rect x="1.65" y="2.65" width="12.7" height="10.7" rx="1.5" />
    <path d="M8 2.65v10.7" />
  </svg>
)

// 上の欄のアイコン。文字の記号はフォントで上下の位置が変わり、状態の文字と中心が揃わないので SVG で描く
export const PanelIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
    <rect x="1.65" y="2.65" width="12.7" height="10.7" rx="1.5" />
    <path d="M10 2.65v10.7" />
    <path d="M10 2.65h2.85a1.5 1.5 0 0 1 1.5 1.5v7.7a1.5 1.5 0 0 1-1.5 1.5H10z" fill="currentColor" stroke="none" />
  </svg>
)

// 8 枚の歯の対称な歯車（計算で作った点）
export const GearIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
    <path d="M10.79 4.70 L11.02 2.45 L12.98 2.45 L13.21 4.70 L16.30 5.98 L18.06 4.56 L19.44 5.94 L18.02 7.70 L19.30 10.79 L21.55 11.02 L21.55 12.98 L19.30 13.21 L18.02 16.30 L19.44 18.06 L18.06 19.44 L16.30 18.02 L13.21 19.30 L12.98 21.55 L11.02 21.55 L10.79 19.30 L7.70 18.02 L5.94 19.44 L4.56 18.06 L5.98 16.30 L4.70 13.21 L2.45 12.98 L2.45 11.02 L4.70 10.79 L5.98 7.70 L4.56 5.94 L5.94 4.56 L7.70 5.98Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)
