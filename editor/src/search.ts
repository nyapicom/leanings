// 文書の中の文字列の検索（⌘F）。文ごとに1回だけ数え、最初の出現で止まる。形式化（Lean）は探さない。
// 畳んだ支え（ADR 0035）の中の文も探す（数えて、移るときにそこまでの支えを出す）。
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { store } from './store.ts'
import { flatten } from './layout.ts'
import { parsePieces, piecesToText, type Outline } from './model.ts'
import { update } from './ops.ts'
import { labelOf } from './editor/view.ts'

/** 段落の見えている文字の切れ端。リンクは表示名の文字がすべてリンクの節点を指す */
export type Segment = { text: string; from: number; atom: boolean }

/** 見つかった文（最初の出現） */
export interface Hit {
  key: string
  id: string
  /** 項目の位置 */
  pos: number
  /** 一致した範囲（文書の中の位置） */
  ranges: { from: number; to: number }[]
}

/** 切れ端の列の中で query に一致する範囲（大文字と小文字は区別しない） */
export function matchSegments(segs: Segment[], query: string): { from: number; to: number }[] {
  const q = query.toLowerCase()
  if (!q) return []
  // 見えている文字の1字ずつの、文書の中の範囲
  const at: { from: number; to: number }[] = []
  let text = ''
  for (const s of segs) {
    for (let i = 0; i < s.text.length; i++) {
      at.push(s.atom ? { from: s.from, to: s.from + 1 } : { from: s.from + i, to: s.from + i + 1 })
    }
    text += s.text
  }
  const lower = text.toLowerCase()
  const out: { from: number; to: number }[] = []
  for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, i + q.length)) {
    // 隣り合う字の範囲をつなぐ（リンクは節点ごと）
    let cur: { from: number; to: number } | null = null
    for (let j = i; j < i + q.length; j++) {
      const r = at[j]
      if (cur && r.from <= cur.to) cur.to = Math.max(cur.to, r.to)
      else {
        if (cur) out.push(cur)
        cur = { ...r }
      }
    }
    if (cur) out.push(cur)
  }
  return out
}

function segmentsOf(para: PMNode, start: number): Segment[] {
  const segs: Segment[] = []
  para.forEach((c, offset) => {
    const from = start + offset
    if (c.isText) segs.push({ text: c.text ?? '', from, atom: false })
    else if (c.type.name === 'leanLink')
      segs.push({ text: c.attrs.alias || c.attrs.label || '', from, atom: true })
    else if (c.type.name === 'hardBreak') segs.push({ text: ' ', from, atom: true })
  })
  return segs
}

let cache: { doc: PMNode; query: string; hits: Hit[] } | null = null

/** 文書の中で query を含む文（表示の順。文ごとに最初の出現だけ） */
export function searchHits(doc: PMNode, query: string): Hit[] {
  if (!query) return []
  if (cache && cache.doc === doc && cache.query === query) return cache.hits
  const hits: Hit[] = []
  const seen = new Set<string>()
  doc.descendants((n, pos) => {
    if (n.type.name !== 'listItem') return true
    const id: string | null = n.attrs.id
    const key: string = n.attrs.key
    // 最初の出現だけ（開いた出現の中の写しは出現に数えない）
    if (!id || seen.has(id) || store.layout.occurrences.get(id)?.[0] !== key) return true
    const para = n.firstChild
    if (para?.type.name !== 'paragraph') return true
    const ranges = matchSegments(segmentsOf(para, pos + 2), query)
    if (ranges.length) {
      seen.add(id)
      hits.push({ key, id, pos, ranges })
    }
    return true
  })
  cache = { doc, query, hits }
  return hits
}

/**
 * query を含む文（支えを畳まない配置の表示の順。文ごとに最初の出現）。key は畳まない配置での出現の鍵。
 * 見えている行の印（searchHits）と違い、畳んだ支えや折りたたんだ子の中の文も入る。
 * includeFormal が真なら形式化（Lean の項）の中も探す（ADR 0121）
 */
export function allHits(query: string, includeFormal = false): { key: string; id: string; inText: boolean; inFormal: boolean }[] {
  const q = query.toLowerCase()
  if (!q) return []
  const o = store.outline
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const full = store.fullLayout()
  const out: { key: string; id: string; inText: boolean; inFormal: boolean }[] = []
  for (const occ of flatten(full.roots)) {
    if (occ.mirror || full.occurrences.get(occ.id)?.[0] !== occ.key) continue
    const s = byId.get(occ.id)
    const text = parsePieces(s?.text ?? '')
      .map((p) => (p.kind === 'str' ? p.text : p.alias || labelOf(o, p.target) || ''))
      .join('')
    const inText = text.toLowerCase().includes(q)
    const inFormal = includeFormal && (s?.formal ?? '').toLowerCase().includes(q)
    if (inText || inFormal) out.push({ key: occ.key, id: occ.id, inText, inFormal })
  }
  return out
}

/** 大文字・小文字を区別せずに文字列を置換する */
export function replaceInString(
  str: string,
  query: string,
  replacement: string,
  firstOnly = false,
): { text: string; count: number } {
  if (!query) return { text: str, count: 0 }
  const q = query.toLowerCase()
  const lower = str.toLowerCase()
  let out = ''
  let pos = 0
  let count = 0
  while (pos <= str.length) {
    const i = lower.indexOf(q, pos)
    if (i < 0) {
      out += str.slice(pos)
      break
    }
    out += str.slice(pos, i) + replacement
    pos = i + query.length
    count++
    if (firstOnly) {
      out += str.slice(pos)
      break
    }
  }
  return { text: out, count }
}

/** 本文の文字列部分だけを置換する（`[[ID]]` リンクの構文は壊さない。ADR 0121） */
export function replaceInText(
  text: string,
  query: string,
  replacement: string,
  firstOnly = false,
): { text: string; count: number } {
  if (!query) return { text, count: 0 }
  let total = 0
  const pieces = parsePieces(text).map((p) => {
    if (p.kind !== 'str' || (firstOnly && total > 0)) return p
    const r = replaceInString(p.text, query, replacement, firstOnly)
    total += r.count
    return r.count ? { ...p, text: r.text } : p
  })
  return { text: total ? piecesToText(pieces) : text, count: total }
}

/** 1文の中の本文（および includeFormal なら形式化）を置換する */
export function replaceInSentence(
  o: Outline,
  id: string,
  query: string,
  replacement: string,
  opts: { includeFormal?: boolean; firstOnly?: boolean } = {},
): { outline: Outline; count: number } {
  const s = o.sentences.find((x) => x.id === id)
  if (!s || !query) return { outline: o, count: 0 }
  const tr = replaceInText(s.text, query, replacement, opts.firstOnly)
  let count = tr.count
  let nextFormal = s.formal
  if (opts.includeFormal && s.formal && (!opts.firstOnly || count === 0)) {
    const fr = replaceInString(s.formal, query, replacement, opts.firstOnly)
    if (fr.count) {
      nextFormal = fr.text
      count += fr.count
    }
  }
  if (!count) return { outline: o, count: 0 }
  const next = update(o, id, (x) => {
    x.text = tr.text
    x.formal = nextFormal
  })
  return { outline: next, count }
}

/** 対象の文すべてをまとめて置換する（1回の Undo で戻せる） */
export function replaceAllInOutline(
  o: Outline,
  ids: readonly string[],
  query: string,
  replacement: string,
  opts: { includeFormal?: boolean } = {},
): { outline: Outline; sentences: number; count: number } {
  let cur = o
  let sentences = 0
  let count = 0
  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    const r = replaceInSentence(cur, id, query, replacement, { includeFormal: opts.includeFormal })
    if (r.count > 0) {
      cur = r.outline
      sentences++
      count += r.count
    }
  }
  return { outline: cur, sentences, count }
}

/** current は今の文の ID */
export type SearchState = { query: string; current: string | null }
export const searchKey = new PluginKey<SearchState>('search')

/** 一致した文字に印をつける。今の文（current は文の ID）は強く */
export const Search = Extension.create({
  name: 'search',
  addProseMirrorPlugins() {
    let decoCache: { doc: PMNode; query: string; current: string | null; set: DecorationSet | null } | null = null
    return [
      new Plugin<SearchState>({
        key: searchKey,
        state: {
          init: () => ({ query: '', current: null }),
          apply: (tr, v) => tr.getMeta(searchKey) ?? v,
        },
        props: {
          decorations(state) {
            const st = searchKey.getState(state)
            const query = st?.query ?? ''
            const current = st?.current ?? null
            if (decoCache && decoCache.doc === state.doc && decoCache.query === query && decoCache.current === current) {
              return decoCache.set
            }
            if (!query) {
              decoCache = { doc: state.doc, query, current, set: null }
              return null
            }
            const decos: Decoration[] = []
            for (const h of searchHits(state.doc, query)) {
              const cls = h.id === current ? 'search-hit current' : 'search-hit'
              for (const r of h.ranges) decos.push(Decoration.inline(r.from, r.to, { class: cls }))
            }
            const set = DecorationSet.create(state.doc, decos)
            decoCache = { doc: state.doc, query, current, set }
            return set
          },
        },
      }),
    ]
  },
})
