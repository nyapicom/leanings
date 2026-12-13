// 表示の言語（ADR 0060）。文言は ja.ts（正）と en.ts に集める。
// 言語は起動時に1度だけ決める（設定 → なければ OS の言語）。切り替えたら窓を読み直す。
import { ja } from './ja.ts'
import { en } from './en.ts'

export type Lang = 'ja' | 'en'
/** 設定の値。auto は OS の言語に合わせる */
export type LangSetting = Lang | 'auto'

export const langNames: Record<Lang, string> = { ja: '日本語', en: 'English' }

const key = 'leanings.lang'

export function langSetting(): LangSetting {
  try {
    const v = localStorage.getItem(key)
    if (v === 'ja' || v === 'en') return v
  } catch {}
  return 'auto'
}

/** 設定を変えて窓を読み直す */
export function setLangSetting(v: LangSetting) {
  try {
    if (v === 'auto') localStorage.removeItem(key)
    else localStorage.setItem(key, v)
  } catch {}
  location.reload()
}

function detect(): Lang {
  // ブラウザの外（node のテスト）では日本語
  if (typeof window === 'undefined') return 'ja'
  const s = langSetting()
  if (s !== 'auto') return s
  return (navigator.languages?.[0] ?? navigator.language ?? '').toLowerCase().startsWith('ja') ? 'ja' : 'en'
}

export const lang: Lang = detect()
export const T: Dict = lang === 'en' ? en : ja
export type Dict = typeof ja
