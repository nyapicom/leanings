// 文に結びつけた外部 URL の判定・タイトル/OGP 取得キャッシュ・ホバープレビューカード（ADR 0137）。
import { invoke } from '@tauri-apps/api/core'
import { T } from './i18n/index.ts'

export interface UrlMeta {
  url: string
  title?: string | null
  description?: string | null
  siteName?: string | null
}

const STORAGE_KEY = 'leanings:urlMeta'
const MAX_CACHE = 300

const memoryCache = new Map<string, UrlMeta>()
const inFlight = new Map<string, Promise<UrlMeta | null>>()
let loadedStorage = false

function hasTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function hasAnyMeta(meta: UrlMeta): boolean {
  return !!(meta.title || meta.description || meta.siteName)
}

function loadCacheOnce(): void {
  if (loadedStorage) return
  loadedStorage = true
  try {
    if (typeof localStorage === 'undefined') return
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as Record<string, UrlMeta>
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v === 'object' && typeof v.url === 'string' && hasAnyMeta(v)) memoryCache.set(k, v)
      }
    }
  } catch {
    // localStorage が使えない環境や壊れたキャッシュは無視する
  }
}

function saveCache(): void {
  try {
    if (typeof localStorage === 'undefined') return
    while (memoryCache.size > MAX_CACHE) {
      const oldest = memoryCache.keys().next().value
      if (oldest === undefined) break
      memoryCache.delete(oldest)
    }
    const obj: Record<string, UrlMeta> = {}
    for (const [k, v] of memoryCache) {
      if (hasAnyMeta(v)) obj[k] = v
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(obj))
  } catch {
    // 容量超過などは無視
  }
}

/** 文字列全体が単一の http:// または https:// URL であれば正規化した文字列を返す */
export function parseSingleUrl(raw: string): string | null {
  const s = raw.trim()
  if (!s || /\s/.test(s)) return null
  if (!/^https?:\/\//i.test(s)) return null
  try {
    const u = new URL(s)
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null
    return s
  } catch {
    return null
  }
}

/** 表示用の短いホスト名（先頭の `www.` は省く） */
export function urlHost(url: string): string {
  try {
    const u = new URL(url)
    return u.hostname.replace(/^www\./i, '') || url
  } catch {
    return url
  }
}

/** キャッシュ済みのメタデータ（まだ取得していなければ undefined） */
export function getCachedUrlMeta(url: string): UrlMeta | undefined {
  loadCacheOnce()
  return memoryCache.get(url)
}

/** キャッシュへ書き込む（テストやプリロード用） */
export function setCachedUrlMeta(meta: UrlMeta): void {
  loadCacheOnce()
  memoryCache.delete(meta.url)
  memoryCache.set(meta.url, meta)
  saveCache()
}

/** 外部 URL を既定ブラウザで開く */
export function openExternalUrl(url: string): void {
  const u = parseSingleUrl(url)
  if (!u) return
  if (hasTauri()) {
    void invoke('open_url', { url: u }).catch(() => {})
  } else if (typeof window !== 'undefined') {
    window.open(u, '_blank', 'noopener,noreferrer')
  }
}

/** リンク先からタイトル・OGP を取得する（キャッシュ・重複排除あり） */
export async function fetchUrlMeta(url: string, force = false): Promise<UrlMeta | null> {
  const u = parseSingleUrl(url)
  if (!u) return null
  loadCacheOnce()
  if (!force) {
    const hit = memoryCache.get(u)
    if (hit) return hit
  }
  const existing = inFlight.get(u)
  if (existing && !force) return existing

  const run = (async (): Promise<UrlMeta | null> => {
    if (!hasTauri()) return memoryCache.get(u) ?? null
    try {
      const meta = await invoke<UrlMeta>('fetch_url_meta', { url: u })
      const normalized: UrlMeta = {
        url: u,
        title: meta.title || null,
        description: meta.description || null,
        siteName: meta.siteName || null,
      }
      if (hasAnyMeta(normalized)) {
        setCachedUrlMeta(normalized)
      } else {
        memoryCache.set(u, normalized)
      }
      return normalized
    } catch {
      const empty: UrlMeta = { url: u, title: null, description: null, siteName: null }
      memoryCache.set(u, empty)
      return empty
    } finally {
      inFlight.delete(u)
    }
  })()

  inFlight.set(u, run)
  return run
}

// ---- ホバープレビューカード（画面に 1 つだけ共有して表示） ----

let cardEl: HTMLDivElement | null = null
let showTimer: ReturnType<typeof setTimeout> | null = null
let hideTimer: ReturnType<typeof setTimeout> | null = null
let activeUrl: string | null = null
let activeAnchor: HTMLElement | null = null
let activeFallbackTitle = ''
let listenersInstalled = false

function clearTimers(): void {
  if (showTimer) {
    clearTimeout(showTimer)
    showTimer = null
  }
  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
}

function ensureCard(): HTMLDivElement {
  if (cardEl) return cardEl
  const el = document.createElement('div')
  el.className = 'url-hover-card'
  el.setAttribute('role', 'tooltip')
  el.hidden = true
  el.addEventListener('mouseenter', () => {
    if (hideTimer) {
      clearTimeout(hideTimer)
      hideTimer = null
    }
  })
  el.addEventListener('mouseleave', () => {
    scheduleHideUrlPreview()
  })
  el.addEventListener('mousedown', (e) => {
    // カード内のリンクボタン以外ではエディタの選択を崩さない
    if ((e.target as HTMLElement).closest('.url-hover-open')) {
      e.preventDefault()
      if (activeUrl) openExternalUrl(activeUrl)
      hideUrlPreview()
    }
  })
  document.body.appendChild(el)
  if (!listenersInstalled) {
    listenersInstalled = true
    window.addEventListener('scroll', hideUrlPreview, true)
    window.addEventListener('blur', hideUrlPreview)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') hideUrlPreview()
    })
  }
  cardEl = el
  return el
}

function renderCard(url: string, meta: UrlMeta | undefined, loading: boolean, fallbackTitle: string): void {
  const el = ensureCard()
  el.replaceChildren()

  const host = urlHost(url)
  const site = document.createElement('div')
  site.className = 'url-hover-site'
  site.textContent = meta?.siteName && meta.siteName !== host ? `${meta.siteName} · ${host}` : host
  el.appendChild(site)

  const titleText = meta?.title || fallbackTitle || host
  const title = document.createElement('div')
  title.className = 'url-hover-title'
  title.textContent = titleText
  el.appendChild(title)

  if (meta?.description) {
    const desc = document.createElement('div')
    desc.className = 'url-hover-desc'
    desc.textContent = meta.description
    el.appendChild(desc)
  } else if (loading) {
    const desc = document.createElement('div')
    desc.className = 'url-hover-desc muted'
    desc.textContent = T.editor.urlLoading
    el.appendChild(desc)
  }

  const foot = document.createElement('div')
  foot.className = 'url-hover-foot'
  const urlEl = document.createElement('span')
  urlEl.className = 'url-hover-url'
  urlEl.textContent = url
  const openBtn = document.createElement('span')
  openBtn.className = 'url-hover-open'
  openBtn.textContent = '↗'
  openBtn.title = T.editor.urlOpenHint
  foot.append(urlEl, openBtn)
  el.appendChild(foot)
}

function positionCard(anchor: HTMLElement): void {
  const el = ensureCard()
  const rect = anchor.getBoundingClientRect()
  el.hidden = false
  el.style.left = '0px'
  el.style.top = '0px'
  const w = el.offsetWidth || 320
  const h = el.offsetHeight || 100
  const margin = 10
  let left = rect.left
  if (left + w > window.innerWidth - margin) left = Math.max(margin, window.innerWidth - w - margin)
  if (left < margin) left = margin
  let top = rect.bottom + 6
  if (top + h > window.innerHeight - margin && rect.top - h - 6 >= margin) {
    top = rect.top - h - 6
  }
  el.style.left = `${Math.round(left)}px`
  el.style.top = `${Math.round(top)}px`
}

/** URL バッジへのホバー時にプレビューカードを出す（未取得なら OGP を裏で取得して更新） */
export function showUrlPreview(anchor: HTMLElement, url: string, fallbackTitle = ''): void {
  if (typeof document === 'undefined') return
  clearTimers()
  activeAnchor = anchor
  activeUrl = url
  activeFallbackTitle = fallbackTitle
  showTimer = setTimeout(() => {
    showTimer = null
    if (!activeAnchor?.isConnected || activeUrl !== url) return
    const cached = getCachedUrlMeta(url)
    renderCard(url, cached, !cached && hasTauri(), activeFallbackTitle)
    positionCard(activeAnchor)
    if (!cached && hasTauri()) {
      void fetchUrlMeta(url).then((meta) => {
        if (!cardEl || cardEl.hidden || activeUrl !== url || !activeAnchor?.isConnected) return
        renderCard(url, meta ?? undefined, false, activeFallbackTitle)
        positionCard(activeAnchor)
      })
    }
  }, 150)
}

/** 少し待ってからホバーカードを隠す（カード本体へカーソルを移したときは維持） */
export function scheduleHideUrlPreview(): void {
  if (showTimer) {
    clearTimeout(showTimer)
    showTimer = null
  }
  if (hideTimer) clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    hideUrlPreview()
  }, 140)
}

/** ホバーカードを即座に隠す */
export function hideUrlPreview(): void {
  clearTimers()
  activeUrl = null
  activeAnchor = null
  if (cardEl) cardEl.hidden = true
}
