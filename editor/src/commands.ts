// AI のコマンド（ADR 0026）。組み込みのコマンドも、ユーザーがワークスペースに置くコマンド
// （`.leanings/commands/*.md`）も同じ形：先頭の `---` の間に設定、残りが AI への手順。
//
//   ---
//   title: 誤訳を直す
//   output: edits                 # report（報告）・edits（書き換え案。エディタが Lean で確かめる）・place（移す先の候補。ADR 0078）・html（行に付ける HTML。ADR 0092）
//   targets: sentence, subtree    # 何について頼むか（パレットに対象ごとに出る）
//   edits: formal, proof          # edits のとき、何を書き換えてよいか（text：本文・formal：形式化・proof：証明）
//   ---
//   手順…
import { mathlibImports } from './workspace.ts'
import { allRelations, displayText, kindLabel, proofKey, type Outline, type Sentence } from './model.ts'
import { get } from './ops.ts'
import { allScopes, type EditScope } from './edits.ts'
import { childrenOf } from './layout.ts'
import { T } from './i18n/index.ts'

/** report：報告、edits：書き換え案、place：対象の文を移す先の候補（ADR 0078）、html：対象の文の行に付ける HTML（ADR 0092） */
export type CommandOutput = 'report' | 'edits' | 'place' | 'html'
const allOutputs: CommandOutput[] = ['report', 'edits', 'place', 'html']
/**
 * sentence：カーソルの文（行をまたいで選んでいればその文たち）。
 * subtree：カーソルの文とその下（配置の木の子孫。前提・裏付け・例・その他の子と、そのさらに下）
 * 文書全体（document）は対象が大きくなりすぎるので外した（ADR 0047）。前のファイルに書いてあれば読み飛ばす
 */
export type CommandTarget = 'sentence' | 'subtree'
const allTargets: CommandTarget[] = ['sentence', 'subtree']

export const targetLabels: Record<CommandTarget, string> = T.targets

export interface AiCommand {
  /** 組み込みは `builtin:<名前>`、ワークスペースのものはファイルのパス */
  id: string
  /** ファイル名（拡張子なし）。ワークスペースに同じ名前があれば組み込みのものを置き換える */
  name: string
  title: string
  /** パレット・設定のグループ名（省略可。ワークスペースの自作コマンドで省略すると「自作」に入る） */
  group?: string
  output: CommandOutput
  targets: CommandTarget[]
  /** output が edits のとき、書き換えてよいもの（既定は形式化と証明） */
  edits: EditScope[]
  /** AI への手順（設定の後ろの本文） */
  body: string
  /** ファイルの中身全体 */
  source: string
  builtin: boolean
  /** 書き方の誤り（あればパレットで使えない） */
  error?: string
}

/** コマンドのファイルを読む。name はファイル名（拡張子なし）。題がなければ名前を使う */
export function parseCommand(id: string, name: string, text: string, builtin = false): AiCommand {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  const meta: Record<string, string> = {}
  for (const line of (m?.[1] ?? '').split(/\r?\n/)) {
    const kv = line.replace(/\s+#.*$/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/)
    if (kv) meta[kv[1]] = kv[2]
  }
  const body = (m ? m[2] : text).trim()
  const errs: string[] = []
  const output = (meta.output || 'report') as CommandOutput
  if (!allOutputs.includes(output)) errs.push(T.commands.badOutput(meta.output))
  const written = (meta.targets || meta.target || '')
    .split(/[,\s]+/)
    .filter((t) => t && t !== 'document') as CommandTarget[]
  const targets: CommandTarget[] = written.length ? written : ['sentence', 'subtree']
  const bad = targets.filter((t) => !allTargets.includes(t))
  if (bad.length) errs.push(T.commands.badTargets(bad.join(', '), allTargets.join(', ')))
  const scopes = (meta.edits || 'formal, proof').split(/[,\s]+/).filter(Boolean) as EditScope[]
  const badScopes = scopes.filter((t) => !allScopes.includes(t))
  if (badScopes.length) errs.push(T.commands.badEdits(badScopes.join(', '), allScopes.join(', ')))
  if (!body) errs.push(T.commands.emptyBody)
  return {
    id,
    name,
    title: meta.title || name,
    group: meta.group?.trim() || undefined,
    output,
    targets: targets.filter((t) => allTargets.includes(t)),
    edits: scopes.filter((t) => allScopes.includes(t)),
    body,
    source: text,
    builtin,
    error: errs.length ? errs.join(T.commands.errSep) : undefined,
  }
}

/** 証明があるか（`:=` の証明か、組の証明） */
export function hasProof(s: Sentence): boolean {
  return !!s.proof?.trim() || s.froms.some((g) => s.proofs[proofKey(g)]?.trim())
}

/** 組み込みとワークスペースのコマンド。同じ名前があればその位置で置き換え、新しい自作は後ろへ足す */
export function mergeCommands(builtin: AiCommand[], ws: AiCommand[]): AiCommand[] {
  const byName = new Map(ws.map((c) => [c.name, c]))
  const used = new Set<string>()
  const out = builtin.map((c) => {
    const over = byName.get(c.name)
    if (!over) return c
    used.add(c.name)
    return over
  })
  for (const c of ws) if (!used.has(c.name)) out.push(c)
  return out
}

/** コマンドの表示グループ名（未指定なら自作は「自作」、組み込みは「その他」） */
export function commandGroup(cmd: Pick<AiCommand, 'group' | 'builtin'>): string {
  return cmd.group || (cmd.builtin ? T.commands.otherGroup : T.commands.customGroup)
}

/** コマンドをグループごとにまとめる（グループの順・グループ内の順は初出の順を保つ） */
export function groupCommands(commands: AiCommand[]): { group: string; commands: AiCommand[] }[] {
  const map = new Map<string, AiCommand[]>()
  for (const c of commands) {
    const g = commandGroup(c)
    const list = map.get(g)
    if (list) list.push(c)
    else map.set(g, [c])
  }
  return [...map.entries()].map(([group, list]) => ({ group, commands: list }))
}

/**
 * コマンドの実行対象を確定できるか判定する。
 * targets が 1 つだけ、または現在のカーソルで全ターゲットの対象 ID が一致する（例：子がない文）ときは即実行できる。
 * 異なるときだけユーザーに選ばせる候補を返す。
 */
export function resolveTargets(
  cmd: Pick<AiCommand, 'targets'>,
  cursor: string[],
  o: Outline,
): { immediate: CommandTarget } | { choices: { target: CommandTarget; ids: string[] }[] } {
  const unique = [...new Set(cmd.targets)]
  if (unique.length <= 1) return { immediate: unique[0] ?? 'sentence' }
  const evaluated = unique.map((target) => ({ target, ids: targetIds(target, cursor, o) }))
  const firstKey = evaluated[0].ids.join('\0')
  if (evaluated.every((e) => e.ids.join('\0') === firstKey)) {
    return { immediate: evaluated.find((e) => e.target === 'sentence')?.target ?? evaluated[0].target }
  }
  return { choices: evaluated }
}

/** 文たちとその子孫（配置の木の子）。文書の順 */
export function descendants(o: Outline, ids: string[]): string[] {
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const seen = new Set<string>()
  const walk = (id: string) => {
    if (seen.has(id) || !byId.has(id)) return
    seen.add(id)
    for (const c of childrenOf(byId.get(id)!, (x) => byId.has(x))) walk(c.id)
  }
  ids.forEach(walk)
  return o.sentences.filter((s) => seen.has(s.id)).map((s) => s.id)
}

/** 対象の文の ID */
export function targetIds(target: CommandTarget, cursor: string[], o?: Outline): string[] {
  if (target === 'subtree' && o) return descendants(o, cursor)
  return cursor
}

// 形式化と証明の書き方・本文・子を足す・再配置の説明（edits のコマンドに、エディタが足す）は i18n の prompt にある
const P = T.prompt

/** 書き換え案の返し方（edits のコマンドに、エディタが足す） */
function editsSpec(scopes: EditScope[], canImportMathlib = false): string {
  const forms: string[] = []
  const example: string[] = []
  if (canImportMathlib) {
    forms.push(P.formImport)
    example.push('import Mathlib.Data.Nat.Prime.Basic')
  }
  if (scopes.includes('arrange')) {
    forms.push(P.formArrange(scopes.includes('text')))
    example.push(...P.exampleArrange)
  } else if (scopes.includes('children')) {
    forms.push(P.formChildren)
    example.push(...P.exampleChildren)
  } else if (scopes.includes('text')) {
    forms.push(P.formText)
    example.push(P.exampleText)
  }
  if (scopes.includes('formal')) {
    forms.push(P.formFormal)
    example.push('sentence s_abc ≝ ∀ n : Nat, n + 0 = n')
  }
  if (scopes.includes('proof')) {
    forms.push(...P.formProof)
    example.push('sentence s_abc ⇐ s_def := by\n  intro h\n  exact h')
  }
  const fixed = [
    !scopes.includes('text') && !scopes.includes('children') && !scopes.includes('arrange') && P.fixedText,
    scopes.includes('arrange') && !scopes.includes('text') && P.fixedArrange,
    scopes.includes('arrange') ? false : scopes.includes('children') ? P.fixedChildren : P.fixedRelations,
    !scopes.includes('formal') && P.fixedFormal,
    !scopes.includes('proof') && P.fixedProof,
  ].filter(Boolean)
  const checked = scopes.some((x) => x === 'formal' || x === 'proof')
  return P.editsSpec(forms.join(P.listSep), example.join('\n'), fixed.join(P.listSep), scopes.includes('children') || scopes.includes('arrange'), checked, canImportMathlib)
}

/** 文の親（関係を持っている文）と、どの関係の子か */
export function parentsOf(o: Outline, id: string): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = []
  for (const p of o.sentences) {
    if (p.froms.some((g) => g.includes(id))) out.push({ id: p.id, text: P.parentPremise(p.id) })
    for (const i of p.items) if (i.id === id) out.push({ id: p.id, text: P.parentItem(p.id, kindLabel(o, i.kind).name, i.kind) })
  }
  return out
}

/**
 * AI に渡すプロンプト。errors は今の Lean のエラー（行の場所つき）。view は対象の文の行に今付いている HTML（output が html のとき）。
 * mathlib はワークスペースが Mathlib を使うなら import 中のモジュール（0 件なら空配列）、使わないなら null（省けばソースから推定）
 */
export function buildPrompt(
  cmd: AiCommand,
  o: Outline,
  path: string,
  source: string,
  ids: string[],
  errors: string[] = [],
  view?: string,
  mathlib?: readonly string[] | null,
): string {
  const label = (id: string) => get(o, id)?.text
  const resolvedMathlib = mathlib !== undefined ? mathlib : (() => { const ms = mathlibImports(source); return ms.length ? ms : null })()
  const canFormal = cmd.edits.some((x) => x === 'formal' || x === 'proof')
  const parts = [
    P.intro(path),
    tag(P.steps, cmd.body),
  ]
  if (cmd.output === 'edits') {
    if (cmd.edits.some((x) => x === 'text' || x === 'children' || x === 'arrange')) {
      parts.push(P.textSpec)
      // 書き手が宣言した関係（ADR 0077）
      const rels = allRelations(o)
      if (rels.length)
        parts.push(P.relationsSpec(rels.map((r) => P.relationLine(r.name, r.label, r.symbol, T.settings.relStyles[r.style])).join('\n')))
    }
    if (cmd.edits.includes('arrange')) parts.push(P.arrangeSpec(cmd.edits.includes('text')))
    else if (cmd.edits.includes('children')) parts.push(P.childrenSpec)
    if (canFormal) parts.push(P.leaningsSpec(resolvedMathlib))
    parts.push(editsSpec(cmd.edits, canFormal && resolvedMathlib !== null))
  }
  if (ids.length) {
    const lines = ids.map((id) => {
      const s = get(o, id)
      const text = s ? displayText(s.text, (t) => label(t)) : ''
      const parents = s ? parentsOf(o, id) : []
      // 子の並びを置き換えるときは、対象の根（親が対象の外）を示す（ADR 0034）
      const isRoot = cmd.edits.includes('arrange') && cmd.output === 'edits' && !parents.some((p) => ids.includes(p.id))
      return P.targetLine(id, isRoot, text, parents.map((p) => p.text), s?.formal?.trim() || null, !!s && hasProof(s))
    })
    parts.push(tag(P.targets, `${P.targetsNote}\n${lines.join('\n')}`))
  }
  if (cmd.output === 'html') {
    // 付ける先は最初の文の行だけ
    parts.push(P.htmlSpec(ids[0] ?? ''))
    if (view) parts.push(tag(P.currentView, view))
  }
  if (cmd.output === 'place') {
    // 移す先はワークスペースのどの文でもよいので、ファイルの正本でなく文書全体の木を ID つきで渡す
    parts.push(P.placeSpec)
    parts.push(tag(P.documentTree, idTree(o)))
    return parts.join('\n\n') + '\n'
  }
  parts.push(tag(P.leanErrors, errors.length ? errors.join('\n') : T.common.none))
  parts.push(`<${P.document} path="${path}">\n${source}\n</${P.document}>`)
  return parts.join('\n\n') + '\n'
}

/** Lean で通らなかった案を、エラーを添えてもう一度頼むプロンプト */
export function retryPrompt(first: string, answer: string, errors: string[]): string {
  return [
    first,
    tag(P.prevAnswer, answer),
    `${P.newErrorsNote}\n${tag(P.newErrors, errors.join('\n'))}`,
    P.retry,
  ].join('\n\n') + '\n'
}

/** プロンプトの区切り（<名前>…</名前>） */
function tag(name: string, body: string): string {
  return `<${name}>\n${body}\n</${name}>`
}

/** 文書全体の木（根から、関係の記号と ID つき。2回目以降の出現は子を出さない） */
export function idTree(o: Outline): string {
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const kids = new Set(o.sentences.flatMap((s) => [...s.froms.flat(), ...s.items.map((i) => i.id)]))
  const seen = new Set<string>()
  const out: string[] = []
  const walk = (id: string, mark: string, depth: number) => {
    const s = byId.get(id)
    if (!s) return
    const again = seen.has(id)
    out.push(`${'  '.repeat(depth)}${mark}${id}: ${displayText(s.text, (x) => byId.get(x)?.text ?? x)}${again ? ' ⋯' : ''}`)
    if (again) return
    seen.add(id)
    s.froms.forEach((g) => g.forEach((c) => walk(c, '⇐ ', depth + 1)))
    for (const i of s.items) walk(i.id, `${i.kind} `, depth + 1)
  }
  for (const s of o.sentences) if (!kids.has(s.id)) walk(s.id, '', 0)
  // 循環だけでできていて根のない文
  for (const s of o.sentences) if (!seen.has(s.id)) walk(s.id, '', 0)
  return out.join('\n')
}

/** 移す先の候補（ADR 0078）：対象の文 id を dest の子にする。reason は AI の添えた理由 */
export type PlaceCandidate = { id: string; dest: string; reason: string }

/** AI の答えの ```leanings-place ブロックから、移す先の候補を読む（`対象 → 先 理由`。上ほど良い） */
export function parsePlaces(text: string): PlaceCandidate[] {
  const out: PlaceCandidate[] = []
  for (const m of text.matchAll(/```leanings-place[^\n]*\n([\s\S]*?)```/g))
    for (const line of m[1].split('\n')) {
      const x = line.trim().match(/^(?:[-*]\s*)?([A-Za-z_][\w.]*)\s*(?:→|->)\s*([A-Za-z_][\w.]*)\s*(.*)$/)
      if (x && !out.some((c) => c.id === x[1] && c.dest === x[2])) out.push({ id: x[1], dest: x[2], reason: x[3].replace(/^[-—:：\s]+/, '').trim() })
    }
  return out
}
