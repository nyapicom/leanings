// AI の書き換え案（ADR 0026・0027・0030・0031・0034）：答えから案を読み、文書に重ね、Lean のエラーを案に結びつける。
// 案は本文（と足す関係）・子の並び（関係の置き換え）・形式化（≝）・証明（:=）・組の証明（⇐ … :=）。
import { T } from './i18n/index.ts'
import { dedent, displayText, emptySentence, isRelationKind, kindLabel, newId, proofKey, sameGroup, type Item, type ItemKind, type Outline, type Sentence } from './model.ts'
import { get, update } from './ops.ts'

/**
 * 書き換えてよいもの（ADR 0030・0031・0034）：text 本文・children 子（関係を足す・新しい文）・
 * arrange 子の並び（関係を置き換える・新しい文。今ある文の本文は変えない）・formal 形式化・proof 証明（組の証明も）
 */
export type EditScope = 'text' | 'children' | 'arrange' | 'formal' | 'proof'
export const allScopes: EditScope[] = ['text', 'children', 'arrange', 'formal', 'proof']

/** 新しい文の仮の ID（`new_1` など）に使える形 */
const idRe = /^[A-Za-z_][A-Za-z0-9_]*$/

/** 形式化・証明の本文をそろえる：2行目からの字下げと行末の空白を外す（文書も字下げを外して持つ。model.ts の dedent） */
function normalizeBody(t: string): string {
  return dedent(t.trim()).replace(/[ \t]+$/gm, '')
}

/** 書き換え案：形式化（≝）・証明（:=）・組の証明（⇐ … :=） */
export type Edit =
  /** 本文（ADR 0030）。claimed・froms・items は足す関係（ADR 0031）。文書にない ID なら新しい文 */
  | { kind: 'text'; id: string; text: string; url?: string; claimed?: boolean; froms?: string[][]; items?: Item[] }
  /**
   * 子の並び（ADR 0034）：文の関係（⇐・∋・+・•）をこの並びに置き換える。今ある文の本文と ⊢ は変えない。
   * 文書にない ID なら新しい文（text が本文）。retext：本文も変えてよいとき（ADR 0101）は今ある文の本文も text に替える
   */
  | { kind: 'arrange'; id: string; text: string; url?: string; claimed: boolean; froms: string[][]; items: Item[]; retext?: boolean }
  | { kind: 'formal'; id: string; text: string }
  | { kind: 'proof'; id: string; text: string }
  | { kind: 'groupProof'; id: string; group: string[]; text: string }

export function editKey(e: Edit): string {
  return e.kind === 'groupProof' ? `groupProof:${e.id}|${proofKey(e.group)}` : `${e.kind}:${e.id}`
}

/** 案の見出し */
export function editLabel(e: Edit, o?: Outline): string {
  if (e.kind === 'arrange') {
    const cur = o && get(o, e.id)
    if (o && !cur) return T.edits.newSentence
    return cur && retexts(cur, e) ? T.edits.textAndArrange : T.edits.arrange
  }
  if (e.kind === 'text') {
    const cur = o && get(o, e.id)
    if (o && !cur) return T.edits.newSentence
    if (!hasRelations(e)) return T.edits.text
    return cur && cur.text === e.text ? T.edits.addChildren : T.edits.textAndChildren
  }
  return e.kind === 'formal' ? T.edits.formal : e.kind === 'proof' ? T.edits.proof : T.edits.groupProof(e.group.join(' '))
}

/** Lean の文字列リテラルの中身を戻す */
function unescapeLean(s: string): string {
  return s.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
}

const relSyms = ['⊢', '⇐', '∋', '+', '-', '−', '∖', '\\', '•']

/** 本文の後ろの関係（`⊢`・`⇐ …`・`∋ ID`・`+ ID`・`- ID`・`∖ ID`・`• ID`）を読む。読めなければ null。反証は `−`（U+2212）も `-` と、限定は `\` も `∖` と読む */
export function parseRelations(rest: string): { claimed: boolean; froms: string[][]; items: Item[] } | null {
  const toks = rest.replace(/--.*$/gm, '').split(/\s+/).filter(Boolean)
  const out = { claimed: false, froms: [] as string[][], items: [] as Item[] }
  for (let i = 0; i < toks.length; ) {
    const t = toks[i]
    if (t === '⊢') {
      out.claimed = true
      i++
    } else if (t === '⇐') {
      const g: string[] = []
      for (i++; i < toks.length && !relSyms.includes(toks[i]) && !isRelationKind(toks[i]); ) g.push(toks[i++])
      if (g.length) out.froms.push(g)
    } else if ((t === '∋' || t === '+' || t === '-' || t === '−' || t === '∖' || t === '\\' || t === '•') && toks[i + 1] && !relSyms.includes(toks[i + 1])) {
      out.items.push({ kind: (t === '−' ? '-' : t === '\\' ? '∖' : t) as ItemKind, id: toks[i + 1] })
      i += 2
    } else if (isRelationKind(t) && toks[i + 1] && !relSyms.includes(toks[i + 1])) {
      out.items.push({ kind: t, id: toks[i + 1] })
      i += 2
    } else return null
  }
  return out
}

function hasRelations(e: Edit): boolean {
  return e.kind === 'text' && (!!e.claimed || !!e.froms?.length || !!e.items?.length)
}

/** 案の種類が、書き換えてよいもののうちか */
function inScope(e: Edit, scopes: EditScope[]): boolean {
  return scopes.includes(e.kind === 'text' ? 'text' : e.kind === 'arrange' ? 'arrange' : e.kind === 'formal' ? 'formal' : 'proof')
}

/** AI の答えから書き換え案のブロックを取り出す（```leanings-edits、なければ ```lean） */
function editBlocks(answer: string): string[] {
  const blocks = (tag: string) => [...answer.matchAll(new RegExp('```' + tag + '[ \\t]*\\r?\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1])
  const bs = blocks('leanings-edits')
  return bs.length ? bs : blocks('lean')
}

/**
 * AI の答えから追加提案された Mathlib のモジュールを取り出す（```leanings-edits、なければ ```lean のブロック。ADR 0113）。
 * 同じモジュールは1つにまとめる
 */
export function parseImports(answer: string): string[] {
  const out: string[] = []
  for (const b of editBlocks(answer)) {
    for (const line of b.split(/\r?\n/)) {
      const m = line.replace(/--.*$/, '').match(/^\s*import\s+(Mathlib(?:\.[A-Za-z0-9_']+)*)\s*$/)
      if (m && !out.includes(m[1])) out.push(m[1])
    }
  }
  return out
}

/**
 * AI の答えから書き換え案を取り出す（```leanings-edits、なければ ```lean のブロック）。同じものは後の案。
 * scopes の外の案は捨てる
 */
export function parseEdits(answer: string, scopes: EditScope[] = ['text', 'children', 'formal', 'proof']): Edit[] {
  const bs = editBlocks(answer)
  const out = new Map<string, Edit>()
  for (const b of bs) {
    // `sentence `・`import ` で始まる行ごとに区切る（import 行が前の案に混ざらないように）
    for (const c of b.split(/\r?\n(?=(?:sentence|import)\s)/)) {
      // 名前を置く文（`∷ 型`。ADR 0081）も形式化として持つ（本文は `∷ 型`）
      const f = c.match(/^\s*sentence\s+(\S+)\s*≝\s*([\s\S]*)$/) ?? c.match(/^\s*sentence\s+(\S+)\s*(∷\s*[\s\S]*)$/)
      const g = c.match(/^\s*sentence\s+(\S+)\s*⇐\s*([^:]*?)\s*:=\s*([\s\S]*)$/)
      const p = c.match(/^\s*sentence\s+(\S+)\s*:=\s*([\s\S]*)$/)
      const t = c.match(/^\s*sentence\s+(\S+)\s*"((?:[^"\\]|\\.)*)"(?:\s*↗\s*"((?:[^"\\]|\\.)*)")?([^]*)$/)
      const rel = t ? parseRelations(t[4]) : null
      const url = t?.[3] ? unescapeLean(t[3]).trim() : undefined
      let e: Edit | null = null
      if (t && rel && scopes.includes('arrange')) {
        // 子の並びを置き換えてよいときは、本文の行を子の並びの案として読む（ADR 0034）
        // 本文も変えてよいときは、今ある文の本文も替える（ADR 0101）
        e = { kind: 'arrange', id: t[1], text: unescapeLean(t[2]).trim(), ...(url && { url }), ...rel, ...(scopes.includes('text') && { retext: true }) }
      } else if (t && rel) {
        e = { kind: 'text', id: t[1], text: unescapeLean(t[2]).trim(), ...(url && { url }) }
        // 子を足してよいときだけ関係を読む（ADR 0031）
        if (scopes.includes('children') && (rel.claimed || rel.froms.length || rel.items.length)) e = { ...e, ...rel }
        if (!scopes.includes('text') && !scopes.includes('children')) e = null
      }
      else if (f && f[2].trim()) e = { kind: 'formal', id: f[1], text: normalizeBody(f[2]) }
      else if (g && g[3].trim()) e = { kind: 'groupProof', id: g[1], group: g[2].split(/\s+/).filter(Boolean), text: normalizeBody(g[3]) }
      else if (p && p[2].trim()) e = { kind: 'proof', id: p[1], text: normalizeBody(p[2]) }
      if (e && (e.kind === 'text' || inScope(e, scopes))) out.set(editKey(e), e)
    }
  }
  return [...out.values()]
}

/** 案が足す関係の先の ID */
function relTargets(e: Edit): string[] {
  return e.kind === 'text' || e.kind === 'arrange' ? [...(e.froms ?? []).flat(), ...(e.items ?? []).map((i) => i.id)] : []
}

/** 本文の行の案（本文か子の並び） */
function isLine(e: Edit): e is Extract<Edit, { kind: 'text' | 'arrange' }> {
  return e.kind === 'text' || e.kind === 'arrange'
}

/** 文の子の ID（関係の先） */
function childIds(s: { froms: string[][]; items: Item[] }): string[] {
  return [...s.froms.flat(), ...s.items.map((i) => i.id)]
}

/**
 * 子の並びの案をすべて入れると、どの文からも指されなくなる今ある文（前は親があったもの）。ADR 0034。
 * 文を消すことはないが、配下から外れて根に出てしまう
 */
function orphansOf(o: Outline, all: Edit[]): Set<string> {
  const arr = new Map(all.filter((e) => e.kind === 'arrange').map((e) => [e.id, e as Extract<Edit, { kind: 'arrange' }>]))
  if (!arr.size) return new Set()
  const before = new Set(o.sentences.flatMap(childIds))
  const after = new Set([
    ...o.sentences.filter((s) => !arr.has(s.id)).flatMap(childIds),
    ...[...arr.values()].flatMap(childIds),
    ...all.filter((e) => e.kind === 'text').flatMap(relTargets),
  ])
  return new Set([...before].filter((id) => !after.has(id) && !!get(o, id)))
}

/** 新しい文の ID（文書になく、ほかの案の関係から指されている本文の案）。ADR 0031 */
export function newIds(o: Outline, edits: Edit[]): Set<string> {
  const have = new Set(o.sentences.map((s) => s.id))
  const pointed = new Set(edits.flatMap(relTargets))
  return new Set(edits.filter((e) => isLine(e) && !have.has(e.id) && idRe.test(e.id) && pointed.has(e.id)).map((e) => e.id))
}

/** 案 all を当てた後に、文 id が持つ前提の組（新しい文や、同時に足す組を含む） */
function plannedFroms(o: Outline, id: string, all: Edit[]): string[][] {
  const s = get(o, id)
  let froms: string[][] = s ? s.froms.map((g) => [...g]) : []
  for (const e of all) {
    if (e.id !== id) continue
    if (e.kind === 'arrange') froms = e.froms.map((g) => [...g])
    else if (e.kind === 'text' && e.froms?.length) {
      for (const g of e.froms) {
        if (froms.some((x) => sameGroup(x, g))) continue
        const i = froms.findIndex((x) => x.every((p) => g.includes(p)))
        if (i >= 0) froms[i] = [...g]
        else froms.push([...g])
      }
    }
  }
  return froms
}

/** 案を入れられない理由（入れられるなら undefined）。all は一緒に出た案（新しい文や同時に足す組を知るため） */
export function editProblem(o: Outline, e: Edit, all: Edit[] = [e]): string | undefined {
  const fresh = newIds(o, all)
  const known = (id: string) => !!get(o, id) || fresh.has(id)
  const bad = relTargets(e).filter((id) => !known(id) || id === e.id)
  if (bad.length) return T.edits.unknownRefs(bad.join(' '))
  // 新しい文の形式化・証明（組の証明も、その文の組が同時にあるなら）入れられる（ADR 0101・0115）
  if (fresh.has(e.id)) {
    if (e.kind === 'groupProof' && !plannedFroms(o, e.id, all).some((g) => sameGroup(g, e.group))) return T.edits.noGroup
    return undefined
  }
  const s = get(o, e.id)
  if (!s) return isLine(e) && idRe.test(e.id) ? T.edits.orphanNew : T.edits.notInDoc
  if (e.kind === 'arrange') {
    const orphans = orphansOf(o, all)
    const lost = childIds(s).filter((id) => orphans.has(id))
    if (lost.length) return T.edits.lost([...new Set(lost)].map((id) => quote(o, all, id, 20)).join(' '))
  }
  if (e.kind === 'groupProof' && !plannedFroms(o, e.id, all).some((g) => sameGroup(g, e.group))) return T.edits.noGroup
  return undefined
}

/** 今の形式化・証明（なければ null） */
export function currentOf(o: Outline, e: Edit): string | null {
  const s = get(o, e.id)
  if (!s) return null
  if (e.kind === 'text') return s.text || null
  if (e.kind === 'arrange') return null
  if (e.kind === 'formal') return s.formal?.trim() || null
  if (e.kind === 'proof') return s.proof?.trim() || null
  const g = s.froms.find((x) => sameGroup(x, e.group))
  return (g && s.proofs[proofKey(g)]?.trim()) || null
}

/** 本文の案を今の文に重ねる：本文を替え、関係を足す（今ある関係は残す。今の組を含む組は置き換える） */
function mergeLine(s: Sentence, e: Extract<Edit, { kind: 'text' }>): void {
  s.text = e.text
  if (e.url) s.url = e.url
  if (e.claimed) s.claimed = true
  for (const g of e.froms ?? []) {
    if (s.froms.some((x) => sameGroup(x, g))) continue
    const i = s.froms.findIndex((x) => x.every((id) => g.includes(id)))
    if (i >= 0) {
      const old = proofKey(s.froms[i])
      s.froms = s.froms.map((x, j) => (j === i ? g : x))
      const { [old]: _, ...rest } = s.proofs
      s.proofs = rest
    } else s.froms = [...s.froms, g]
  }
  for (const it of e.items ?? []) if (!s.items.some((x) => x.kind === it.kind && x.id === it.id)) s.items = [...s.items, it]
}

/** 子の並びの案が今ある文の本文を替えるか（ADR 0101） */
function retexts(s: Sentence, e: Extract<Edit, { kind: 'arrange' }>): boolean {
  return !!e.retext && s.text !== e.text
}

/** 子の並びの案を今の文に重ねる：関係を置き換える。残った組の証明は残す（ADR 0034） */
function arrangeLine(s: Sentence, e: Extract<Edit, { kind: 'arrange' }>): void {
  const proofs: Record<string, string> = {}
  for (const g of e.froms) {
    const old = s.froms.find((x) => sameGroup(x, g))
    const p = old && s.proofs[proofKey(old)]
    if (p != null) proofs[proofKey(g)] = p
  }
  s.froms = e.froms.map((g) => [...g])
  s.items = e.items.map((i) => ({ ...i }))
  s.proofs = proofs
}

/** 案が今の形式化・証明と同じか（行末の空白と字下げの違いは見ない） */
export function unchanged(o: Outline, e: Edit): boolean {
  if (e.kind === 'arrange') {
    const s = get(o, e.id)
    return !!s && !retexts(s, e) && JSON.stringify(s.froms) === JSON.stringify(e.froms) && JSON.stringify(s.items) === JSON.stringify(e.items)
  }
  if (e.kind === 'text') {
    const s = get(o, e.id)
    if (!s) return false
    const t = structuredClone(s)
    mergeLine(t, e)
    return JSON.stringify(t) === JSON.stringify(s)
  }
  const cur = currentOf(o, e)
  return cur != null && normalizeBody(cur) === normalizeBody(e.text)
}

/** 書き換え案を入れた文書（入れられない案は飛ばす）。新しい文は文書の末尾に足す */
export function applyEdits(o: Outline, edits: Edit[]): Outline {
  const ok = edits.filter((e) => !editProblem(o, e, edits))
  const fresh = newIds(o, ok)
  const start: Outline = { ...o, sentences: [...o.sentences, ...ok.filter((e) => isLine(e) && fresh.has(e.id)).map((e) => emptySentence(e.id))] }
  // 本文・関係の案を先に当て、そのあとで形式化・証明を当てる（同時に足した組の証明を安全に入れるため）
  const ordered = [...ok.filter(isLine), ...ok.filter((e) => !isLine(e))]
  return ordered.reduce((acc, e) => {
    return update(acc, e.id, (s) => {
      if (e.kind === 'text') mergeLine(s, e)
      else if (e.kind === 'arrange') {
        // 新しい文は本文と ⊢ も入れる。今ある文の本文は、本文も変えてよいときだけ替える（ADR 0101）
        if (fresh.has(e.id)) {
          s.text = e.text
          if (e.url) s.url = e.url
          s.claimed = e.claimed
        } else if (e.retext) s.text = e.text
        arrangeLine(s, e)
      }
      else if (e.kind === 'formal') s.formal = e.text
      else if (e.kind === 'proof') s.proof = e.text
      else {
        const g = s.froms.find((x) => sameGroup(x, e.group))
        if (g) s.proofs = { ...s.proofs, [proofKey(g)]: e.text }
      }
    })
  }, start)
}

/** 新しい文の仮の ID を本当の ID に替える（ID・関係・本文のリンク・項の中の名前） */
export function realizeIds(o: Outline, edits: Edit[], fresh: () => string = newId): Edit[] {
  const map = new Map([...newIds(o, edits)].map((id) => [id, fresh()]))
  if (!map.size) return edits
  const r = (id: string) => map.get(id) ?? id
  const words = (t: string) => t.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (w) => (w.startsWith('h_') && map.has(w.slice(2)) ? 'h_' + map.get(w.slice(2)) : r(w)))
  return edits.map((e) => {
    if (e.kind === 'arrange')
      return {
        ...e,
        id: r(e.id),
        text: e.text.replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, (_, t: string, a?: string) => `[[${r(t)}${a ?? ''}]]`),
        froms: e.froms.map((g) => g.map(r)),
        items: e.items.map((i) => ({ ...i, id: r(i.id) })),
      }
    if (e.kind === 'text')
      return {
        ...e,
        id: r(e.id),
        text: e.text.replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, (_, t: string, a?: string) => `[[${r(t)}${a ?? ''}]]`),
        ...(e.froms && { froms: e.froms.map((g) => g.map(r)) }),
        ...(e.items && { items: e.items.map((i) => ({ ...i, id: r(i.id) })) }),
      }
    if (e.kind === 'groupProof') return { ...e, id: r(e.id), group: e.group.map(r), text: words(e.text) }
    return { ...e, id: r(e.id), text: words(e.text) }
  })
}

/** 子の並びの案が、今ある文の子（の集まり）を変えずに関係の種類・組・順だけを変えるか（ADR 0037） */
function keepsChildren(o: Outline, e: Extract<Edit, { kind: 'arrange' }>): boolean {
  const s = get(o, e.id)
  if (!s) return false
  const a = new Set(childIds(s))
  const b = new Set(childIds(e))
  return a.size === b.size && [...a].every((id) => b.has(id))
}

/** 一緒に入れないといけない案のまとまり（新しい文と、それを指す案）。案の鍵 → まとまりの代表の鍵 */
export function linkedGroups(o: Outline, edits: Edit[]): Map<string, string> {
  const fresh = newIds(o, edits)
  const parent = new Map(edits.map((e) => [editKey(e), editKey(e)]))
  const find = (k: string): string => (parent.get(k) === k ? k : find(parent.get(k)!))
  const byNew = new Map(edits.filter((e) => isLine(e) && fresh.has(e.id)).map((e) => [e.id, editKey(e)]))
  const links = (e: Edit) => (isLine(e) ? [...e.text.matchAll(/\[\[([^\]|]+)/g)].map((m) => m[1]) : [])
  // 子を動かす子の並びの案は全体で1つの並べ替えなので、一緒に入れる（一部だけ入れると文が迷子になる。ADR 0034）。
  // 子は同じで関係の種類・組・順だけを変える案は、それだけで入れられる（ADR 0037）
  const arr = edits.filter((e) => e.kind === 'arrange' && !keepsChildren(o, e)).map(editKey)
  for (const k of arr.slice(1)) parent.set(find(k), find(arr[0]))
  // 子を足す案（本文の案）と新しい文は、まとめずに依存でつなぐ（editNeeds。ADR 0040）。子の並びの案だけまとめる
  // 新しい文の形式化・証明は、その文と一緒に入れる（ADR 0101）
  for (const e of edits) {
    const k = !isLine(e) ? byNew.get(e.id) : undefined
    if (k) parent.set(find(editKey(e)), find(k))
  }
  for (const e of edits)
    for (const t of [...relTargets(e), ...links(e)]) {
      const k = byNew.get(t)
      if (k && (e.kind === 'arrange' || k.startsWith('arrange:'))) parent.set(find(k), find(editKey(e)))
    }
  return new Map(edits.map((e) => [editKey(e), find(editKey(e))]))
}

/**
 * 子を足す案の依存（ADR 0040）。案の鍵 → parents（新しい文を関係で指す本文の案。どれか1つが要る）と
 * requires（本文のリンクで指す新しい文の案。すべて要る）。子の並びの案は linkedGroups でまとめるので含めない
 */
export function editNeeds(o: Outline, edits: Edit[]): Map<string, { parents: string[]; requires: string[] }> {
  const fresh = newIds(o, edits)
  const lineKey = new Map(edits.filter((e) => e.kind === 'text' && fresh.has(e.id)).map((e) => [e.id, editKey(e)]))
  const out = new Map<string, { parents: string[]; requires: string[] }>()
  const requires = (e: Edit): string[] => {
    const out: string[] = []
    if (isLine(e)) {
      for (const m of e.text.matchAll(/\[\[([^\]|]+)/g)) {
        const k = lineKey.get(m[1])
        if (k && k !== editKey(e) && !out.includes(k)) out.push(k)
      }
    } else if (e.kind === 'groupProof') {
      const s = get(o, e.id)
      if (s && !s.froms.some((g) => sameGroup(g, e.group))) {
        const provider = edits.find((p) => isLine(p) && p.id === e.id && (p.froms ?? []).some((g) => sameGroup(g, e.group)))
        if (provider) out.push(editKey(provider))
      }
    }
    return out
  }
  for (const e of edits) {
    const parents =
      e.kind === 'text' && fresh.has(e.id) ? edits.filter((p) => p.kind === 'text' && relTargets(p).includes(e.id)).map(editKey) : []
    out.set(editKey(e), { parents, requires: requires(e) })
  }
  return out
}

/**
 * 選んだ案から、選ばなかった新しい文を指す関係を外す（ADR 0040）。新しい文を外しても、親の文の本文や
 * ほかの子は入れられるように
 */
export function pruneEdits(o: Outline, chosen: Edit[]): Edit[] {
  const lines = new Set(chosen.filter(isLine).map((e) => e.id))
  const keep = (id: string) => !!get(o, id) || lines.has(id)
  return chosen.map((e) => {
    if (e.kind !== 'text' && e.kind !== 'arrange') return e
    const froms = e.froms?.map((g) => g.filter(keep)).filter((g) => g.length)
    const items = e.items?.filter((i) => keep(i.id))
    return { ...e, ...(froms && { froms }), ...(items && { items }) } as Edit
  })
}

/**
 * 文たちの下を、関係の記号つきの字下げで1行ずつ書く（整理の前後を並べて見せる。ADR 0040）。
 * 2回目以降に出た文は子を書かず `⋯` を付ける
 */
export function treeText(o: Outline, roots: string[], max = 60): string {
  const seen = new Set<string>()
  const out: string[] = []
  const walk = (id: string, mark: string, depth: number) => {
    const s = get(o, id)
    if (!s) return
    const d = displayText(s.text, (x) => get(o, x)?.text ?? x) || T.common.emptyShort
    const again = seen.has(id)
    const kids = childIds(s).length
    out.push(`${'  '.repeat(depth)}${mark}${s.claimed ? '⊢ ' : ''}${d.length > max ? d.slice(0, max) + '…' : d}${again && kids ? ' ⋯' : ''}`)
    if (again) return
    seen.add(id)
    s.froms.forEach((g, gi) => g.forEach((c) => walk(c, s.froms.length > 1 ? `∵${gi + 1} ` : '∵ ', depth + 1)))
    for (const i of s.items) walk(i.id, `${i.kind} `, depth + 1)
  }
  for (const r of roots) walk(r, '', 0)
  return out.join('\n')
}

/** 今がないときの言い方 */
export function emptyOld(o: Outline, e: Edit): string {
  if (e.kind === 'arrange') {
    const cur = get(o, e.id)
    if (!cur) return T.edits.newSentenceParen
    const rels = relationLines(o, [], cur)
    if (retexts(cur, e)) return [displayText(cur.text, (x) => quote(o, [], x, 40).slice(1, -1)), ...rels].join('\n')
    return rels.join('\n') || T.edits.noChildren
  }
  if (e.kind !== 'text') return e.kind === 'formal' ? T.edits.unformal : T.edits.noProof
  return !!get(o, e.id) ? T.common.emptyShort : T.edits.newSentenceParen
}

/** 文（今ある文か、案の新しい文）の本文を「」でくくって見せる。max 文字で切る */
function quote(o: Outline, all: Edit[], id: string, max: number): string {
  const t = get(o, id)?.text ?? all.find((x) => isLine(x) && x.id === id)?.text ?? id
  const d = displayText(t, (x) => get(o, x)?.text ?? x)
  return T.common.quote(d.length > max ? d.slice(0, max) + '…' : d)
}

/** 新しい文の親（案の中で指している文）を見せる形 */
export function parentsOfEdit(o: Outline, all: Edit[], id: string): string {
  const out: string[] = []
  for (const e of all) {
    if (!isLine(e)) continue
    if (e.froms?.some((g) => g.includes(id))) out.push(T.edits.premiseOf(quote(o, all, e.id, 30)))
    for (const i of e.items ?? []) if (i.id === id) out.push(T.edits.itemOf(quote(o, all, e.id, 30), kindLabel(o, i.kind).name))
  }
  return out.join(T.common.dot) || id
}

/** 案の新しい中身を見せる形（本文の案は、足す関係も1行ずつ） */
/** 関係を1行ずつ見せる形 */
function relationLines(o: Outline, all: Edit[], s: { froms: string[][]; items: Item[] }): string[] {
  const labelOf = (id: string) => quote(o, all, id, 40)
  return [
    ...s.froms.map((g) => T.edits.premiseGroup(g.map(labelOf).join(' '))),
    ...s.items.map((i) => T.edits.item(kindLabel(o, i.kind).symbol, kindLabel(o, i.kind).name, labelOf(i.id))),
  ]
}

export function editShow(o: Outline, e: Edit, all: Edit[]): string {
  if (e.kind === 'arrange') {
    const rels = relationLines(o, all, e)
    const cur = get(o, e.id)
    if (cur && retexts(cur, e)) return [displayText(e.text, (x) => quote(o, all, x, 40).slice(1, -1)), ...rels].join('\n')
    if (cur) return rels.join('\n') || T.edits.noChildren
    return [displayText(e.text, (x) => quote(o, all, x, 40).slice(1, -1)), ...(e.claimed ? [T.edits.claimed] : []), ...rels].join('\n')
  }
  if (e.kind !== 'text') return e.text
  const labelOf = (id: string) => quote(o, all, id, 40)
  const cur = get(o, e.id)
  const lines = [displayText(e.text, (x) => labelOf(x).slice(1, -1))]
  if (e.claimed && !cur?.claimed) lines.push(T.edits.claimed)
  for (const g of e.froms ?? []) if (!cur?.froms.some((x) => sameGroup(x, g))) lines.push(T.edits.premiseGroup(g.map(labelOf).join(' ')))
  for (const i of e.items ?? [])
    if (!cur?.items.some((x) => x.kind === i.kind && x.id === i.id)) lines.push(T.edits.item(kindLabel(o, i.kind).symbol, kindLabel(o, i.kind).name, labelOf(i.id)))
  return lines.join('\n')
}

/** 案が Lean のエラーを受け持つ行の鍵（commandKeys の鍵） */
export function editLineKeys(e: Edit): string[] {
  return isLine(e) ? [`sentence:${e.id}`] : e.kind === 'formal' ? [`formal:${e.id}`, `sentence:${e.id}`] : [`proof:${e.id}`]
}

/**
 * ソースの行が属する文のコマンドの鍵：`formal:ID`（形式化）・`proof:ID`（証明）・`sentence:ID`（本文）・
 * `import:Mathlib…`（Mathlib の import）。それ以外は `other`
 */
export function commandKeys(source: string): string[] {
  let cur = 'other'
  return source.split('\n').map((l) => {
    const imp = l.match(/^import\s+(Mathlib(?:\.\S+)?)\s*$/)
    if (imp) {
      cur = 'other'
      return `import:${imp[1]}`
    }
    const m = l.match(/^sentence\s+(\S+)\s*(≝|∷|⇐|:=|")?/)
    if (m) {
      const kind = m[2] === '≝' || m[2] === '∷' ? 'formal' : m[2] === '"' ? 'sentence' : 'proof'
      cur = `${kind}:${m[1]}`
    } else if (/^\S/.test(l) && !/^\s*$/.test(l)) cur = 'other'
    return cur
  })
}

/** Lean のメッセージを、どの文のどこかを添えた1行にする（AI に渡す・画面に出す） */
export function describeError(keys: string[], m: { line: number; message: string }): string {
  const k = keys[m.line] ?? 'other'
  const sep = k.indexOf(':')
  const kind = sep < 0 ? k : k.slice(0, sep)
  const id = sep < 0 ? '' : k.slice(sep + 1)
  const where =
    kind === 'import'
      ? T.edits.whereImport(id)
      : kind === 'formal'
        ? T.edits.whereFormal(id)
        : kind === 'proof'
          ? T.edits.whereProof(id)
          : kind === 'sentence'
            ? T.edits.whereLine(id)
            : T.edits.whereOutside(m.line + 1)
  return T.edits.errorLine(where, m.message.replace(/\n/g, '\n  '))
}

/**
 * 頼んだ後に変わった文への案（ADR 0041）：案の文が頼んだときの文書にあり、今は違う（消えた）もの。
 * 並べて動かしている間にほかのコマンドの案や手で変えた文に、古い案を重ねないため
 */
export function staleKeys(snapshot: Outline, current: Outline, edits: Edit[]): Set<string> {
  const out = new Set<string>()
  for (const e of edits) {
    const before = get(snapshot, e.id)
    if (!before) continue
    const now = get(current, e.id)
    if (!now || JSON.stringify(now) !== JSON.stringify(before)) out.add(editKey(e))
  }
  return out
}

/** 実行の範囲（文の ID。null は文書全体）が重なるか（ADR 0041） */
export function rangesOverlap(a: string[] | null, b: string[] | null): boolean {
  if (!a || !b) return true
  const s = new Set(a)
  return b.some((id) => s.has(id))
}
