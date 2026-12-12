// AI のコマンド（ADR 0026）。組み込みのコマンドも、ユーザーがワークスペースに置くコマンド
// （`.leanings/commands/*.md`）も同じ形：先頭の `---` の間に設定、残りが AI への手順。
//
//   ---
//   title: 誤訳を直す
//   output: edits                 # report（報告を出す）か edits（形式化・証明の書き換え案。エディタが Lean で確かめる）
//   targets: document, sentence   # 何について頼むか（パレットに対象ごとに出る）
//   edits: formal, proof          # edits のとき、何を書き換えてよいか（text：本文・formal：形式化・proof：証明）
//   ---
//   手順…
import { dedent, displayText, emptySentence, newId, proofKey, sameGroup, type Item, type ItemKind, type Outline, type Sentence } from './model.ts'
import { update } from './ops.ts'
import { childrenOf, type Derived } from './layout.ts'

export type CommandOutput = 'report' | 'edits'
/**
 * document：文書全体。sentence：カーソルの文（行をまたいで選んでいればその文たち）。
 * subtree：カーソルの文とその下（配置の木の子孫。前提・裏付け・例・その他の子と、そのさらに下）
 */
export type CommandTarget = 'document' | 'sentence' | 'subtree'
const allTargets: CommandTarget[] = ['document', 'sentence', 'subtree']
/**
 * 書き換えてよいもの（ADR 0030・0031）：text 本文・children 子（関係を足す・新しい文）・formal 形式化・proof 証明（組の証明も）
 */
export type EditScope = 'text' | 'children' | 'formal' | 'proof'
const allScopes: EditScope[] = ['text', 'children', 'formal', 'proof']

export const targetLabels: Record<CommandTarget, string> = {
  document: '文書全体',
  sentence: 'カーソルの文',
  subtree: 'カーソルの文とその下',
}

export interface AiCommand {
  /** 組み込みは `builtin:<名前>`、ワークスペースのものはファイルのパス */
  id: string
  /** ファイル名（拡張子なし）。ワークスペースに同じ名前があれば組み込みのものを置き換える */
  name: string
  title: string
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
  if (output !== 'report' && output !== 'edits') errs.push(`output は report か edits（${meta.output}）`)
  const targets = (meta.targets || meta.target || 'document')
    .split(/[,\s]+/)
    .filter(Boolean) as CommandTarget[]
  const bad = targets.filter((t) => !allTargets.includes(t))
  if (bad.length) errs.push(`知らない targets：${bad.join(', ')}（${allTargets.join('・')}）`)
  const scopes = (meta.edits || 'formal, proof').split(/[,\s]+/).filter(Boolean) as EditScope[]
  const badScopes = scopes.filter((t) => !allScopes.includes(t))
  if (badScopes.length) errs.push(`知らない edits：${badScopes.join(', ')}（${allScopes.join('・')}）`)
  if (!body) errs.push('手順（本文）が空')
  return {
    id,
    name,
    title: meta.title || name,
    output,
    targets: targets.filter((t) => allTargets.includes(t)),
    edits: scopes.filter((t) => allScopes.includes(t)),
    body,
    source: text,
    builtin,
    error: errs.length ? errs.join('。') : undefined,
  }
}

/** 証明があるか（`:=` の証明か、組の証明） */
export function hasProof(s: Sentence): boolean {
  return !!s.proof?.trim() || s.froms.some((g) => s.proofs[proofKey(g)]?.trim())
}

/** 組み込みとワークスペースのコマンド。ワークスペースに同じ名前があれば、組み込みのものは出さない */
export function mergeCommands(builtin: AiCommand[], ws: AiCommand[]): AiCommand[] {
  const names = new Set(ws.map((c) => c.name))
  return [...builtin.filter((c) => !names.has(c.name)), ...ws]
}

/** 文たちとその子孫（配置の木の子。証明が使った前提の組も含む）。文書の順 */
export function descendants(o: Outline, ids: string[], derived?: Derived): string[] {
  const byId = new Map(o.sentences.map((s) => [s.id, s]))
  const seen = new Set<string>()
  const walk = (id: string) => {
    if (seen.has(id) || !byId.has(id)) return
    seen.add(id)
    for (const c of childrenOf(byId.get(id)!, (x) => byId.has(x), derived)) walk(c.id)
  }
  ids.forEach(walk)
  return o.sentences.filter((s) => seen.has(s.id)).map((s) => s.id)
}

/** 対象の文の ID。document なら空 */
export function targetIds(target: CommandTarget, cursor: string[], o?: Outline, derived?: Derived): string[] {
  if (target === 'sentence') return cursor
  if (target === 'subtree' && o) return descendants(o, cursor, derived)
  return []
}

/** Leanings の形式化と証明の書き方（edits のコマンドに、エディタが足す） */
const leaningsSpec = `## Leanings の形式化と証明

- 文 \`<ID>\` は同名の定数になる。未形式化の文は中身のない命題（\`Stmt "…"\`）。
- \`sentence <ID> ≝ <項>\`：文の形式化。命題なら \`Prop\` の項、名詞・概念なら述語（例：\`fun n : Nat => …\`）でよい。項の中でほかの文の ID を定数として使える（名詞・概念の文を述語として形式化し、ほかの文から使うとよい）。
- \`sentence <ID> := <証明>\`：文の証明（ADR 0019）。文書のほかの文をすべて仮定 \`h_<ID>\`（例：\`h_s_abc\`）に置いた文脈で、文の形式化を証明する。形式化した文の仮定は中身を開いてある。実際に使った仮定が前提の組になり、文書の矢印になる。目標も使う前提も形式化されていないと証明できない。仮定を使わない証明もよい（前提のない事実を示す）。
- 確立（ADR 0020）：前提のない証明か、前提がすべて確立した証明がある文は確立する。証明のない形式化した文は仮定のままで、それに支えられた文は条件付き（確立しない）。
- \`sentence <ID> ⇐ <前提の ID …> := <証明>\`：文書に書いてある前提の組の証明（\`<前提1> → … → <ID>\` の項）。文書にある組の証明を直すときだけ使う。新しく書くときは \`:=\` の形。
- 本文の \`[[ID]]\` はリンク先の文を指す（意味はリンク先の本文で読む）。
- 量化・範囲・条件・否定・主張の強さを本文どおりに写す。「典型的には」「ふつうは」は \`→\` にしない（形式化しないか、\`Typically\` を使う）。経験則・価値判断・曖昧な文は無理に形式化しない。
- Lean 4 の標準ライブラリだけを使う（Mathlib はない。\`omega\`・\`decide\`・\`simp\`・\`grind\` などは使える）。\`sorry\`・\`axiom\` は使わない。
- 論証の筋は本文と文書の構造（前提の組・子の文）に従う。示したい文を前提の文から導く方が、文書の矢印が論証を表す。`

/** 本文の書き方（本文を書き換えてよいコマンドに、エディタが足す。ADR 0030） */
const textSpec = `## Leanings の文の本文

- 文書は文の木。1つの文（行）は \`sentence <ID> "<本文>" …\` の1行で、後ろに関係が並ぶ：\`⊢\`（書き手が主張している）、\`⇐ <前提の ID …>\`（前提の組。組どうしは「または」）、\`∋ <ID>\`（例。子は親の概念を満たす）、\`+ <ID>\`（裏付け。帰納で導かない）、\`• <ID>\`（その他の子）。関係は親の側に書く。
- 本文は自然言語の1文（短い段落でもよい）。\`[[<ID>]]\` でほかの文を指せる（文書にある ID だけ）。
- 本文の書き換えでは、関係・形式化・証明は変わらない（変えられない）。`

/** 子を足す書き方（ADR 0031） */
const childrenSpec = `## 子の文を足す

- 文の行の後ろに関係を書くと、その関係を**足す**（今ある関係は書かなくても残り、外せない）。例：\`sentence s_abc "今の本文" + new_1 ∋ new_2\`。
- 新しい文は、文書にない仮の ID（\`new_1\`・\`new_2\` …。英数字と \`_\`）で同じ形に書く。新しい文にも子を足せる（孫・ひ孫…）。エディタが入れるときに本当の ID に替える。
- 新しい文は、どれかの文（今ある文か、ほかの新しい文）の関係から指す。どこからも指されない新しい文は入れない。
- 前提を足すとき：\`⇐ <ID …>\` は新しい組。今ある組に足すなら、今の組の文をすべて含めて書く（\`⇐ s_a s_b new_3\` は組 \`s_a s_b\` を置き換える）。
- 本文の \`[[new_1]]\` で新しい文を指してもよい。`

/** 書き換え案の返し方（edits のコマンドに、エディタが足す） */
function editsSpec(scopes: EditScope[]): string {
  const forms: string[] = []
  const example: string[] = []
  if (scopes.includes('children')) {
    forms.push('`sentence <ID> "<本文>" <足す関係…>`（本文と足す関係。今の本文を変えないなら今の本文をそのまま書く。新しい文も同じ形。Lean の文字列で、`"` と `\\` は `\\` で逃がす）')
    example.push('sentence s_abc "自然数に 0 を足しても変わらない" + new_1', 'sentence new_1 "0 + 0 = 0 で確かめられる" ∋ new_2', 'sentence new_2 "例：3 + 0 = 3"')
  } else if (scopes.includes('text')) {
    forms.push('`sentence <ID> "<新しい本文>"`（本文。Lean の文字列で、`"` と `\\` は `\\` で逃がす。関係は書かない）')
    example.push('sentence s_abc "自然数に 0 を足しても変わらない"')
  }
  if (scopes.includes('formal')) {
    forms.push('`sentence <ID> ≝ <項>`（形式化）')
    example.push('sentence s_abc ≝ ∀ n : Nat, n + 0 = n')
  }
  if (scopes.includes('proof')) {
    forms.push('`sentence <ID> := <証明>`（証明）', '`sentence <ID> ⇐ <前提の ID …> := <証明>`（組の証明）')
    example.push('sentence s_abc := by\n  intro n\n  exact h_s_def n')
  }
  const fixed = [
    !scopes.includes('text') && !scopes.includes('children') && '文の本文',
    scopes.includes('children') ? '今ある関係（外す・並べ替える）' : '前提の組（`⇐` の並び）・文の関係',
    !scopes.includes('formal') && '形式化',
    !scopes.includes('proof') && '証明',
  ].filter(Boolean)
  const checked = scopes.some((x) => x === 'formal' || x === 'proof')
  return `## 返し方

書き換え案は、次の形のコードブロックに入れて返す（ブロックはいくつあってもよい）。1つの案は \`sentence\` で始まる行から、次の \`sentence\` の行の前まで（複数行でよい）。形は次のどれか：${forms.join('・')}。

\`\`\`leanings-edits
${example.join('\n')}
\`\`\`

変えないものは書かない。${fixed.join('・')}は変えられない。${scopes.includes('children') ? '' : '新しい文は足せない。'}ブロックの外に、何をしたか・できなかったことと理由を短く書く。案がなければ、ブロックは出さずにそれを書く。エディタが案を Lean で確かめ${checked ? '、通らなければエラーを渡してもう一度頼むことがある' : ''}。最後にユーザーが差分を見て選ぶ。`
}

/** 文の親（関係を持っている文）と、どの関係の子か */
export function parentsOf(o: Outline, id: string): string[] {
  const out: string[] = []
  for (const p of o.sentences) {
    if (p.froms.some((g) => g.includes(id))) out.push(`${p.id} の前提`)
    for (const i of p.items) if (i.id === id) out.push(`${p.id} の${i.kind === '∋' ? '例（∋）' : i.kind === '+' ? '裏付け（+）' : '子（•）'}`)
  }
  return out
}

/** AI に渡すプロンプト。errors は今の Lean のエラー（行の場所つき） */
export function buildPrompt(cmd: AiCommand, o: Outline, path: string, source: string, ids: string[], errors: string[] = []): string {
  const label = (id: string) => o.sentences.find((s) => s.id === id)?.text
  const parts = [
    `次の手順に従って、Leanings の文書 ${path} について答えて。ファイルは書き換えない。文書の中身は下に全部入れてある（ファイルを読まなくてよい）。`,
    `<手順>\n${cmd.body}\n</手順>`,
  ]
  if (cmd.output === 'edits') {
    if (cmd.edits.includes('text') || cmd.edits.includes('children')) parts.push(textSpec)
    if (cmd.edits.includes('children')) parts.push(childrenSpec)
    if (cmd.edits.some((x) => x === 'formal' || x === 'proof')) parts.push(leaningsSpec)
    parts.push(editsSpec(cmd.edits))
  }
  if (ids.length) {
    const lines = ids.map((id) => {
      const s = o.sentences.find((x) => x.id === id)
      const text = s ? displayText(s.text, (t) => label(t)) : ''
      const parents = s ? parentsOf(o, id) : []
      return `- ${id}：${text || '（空）'}${parents.length ? `（${parents.join('・')}）` : ''}${s?.formal ? `（形式化：${s.formal.trim()}）` : '（未形式化）'}${s && hasProof(s) ? '（証明あり）' : ''}`
    })
    parts.push(`<対象の文>\nこの文だけを扱う（ほかの文は読むだけ。ただし対象の文の形式化・証明に要るなら、ほかの文を形式化してもよい）。\n${lines.join('\n')}\n</対象の文>`)
  }
  parts.push(`<Lean のエラー>\n${errors.length ? errors.join('\n') : '（なし）'}\n</Lean のエラー>`)
  parts.push(`<文書 path="${path}">\n${source}\n</文書>`)
  return parts.join('\n\n') + '\n'
}

/** Lean で通らなかった案を、エラーを添えてもう一度頼むプロンプト */
export function retryPrompt(first: string, answer: string, errors: string[]): string {
  return [
    first,
    `<前の答え>\n${answer}\n</前の答え>`,
    `前の答えの案をすべて入れて Lean で確かめたら、次のエラーが出た（前からあったエラーは除いてある）。\n<新しいエラー>\n${errors.join('\n')}\n</新しいエラー>`,
    'エラーの出た案を直した案（と、そのために要るほかの案）だけを、同じ形で返して。通った案は返さなくてよい（そのまま使う）。直せないものは、その案を取り下げる理由だけ書く。',
  ].join('\n\n') + '\n'
}

/** 書き換え案：形式化（≝）・証明（:=）・組の証明（⇐ … :=） */
export type Edit =
  /** 本文（ADR 0030）。claimed・froms・items は足す関係（ADR 0031）。文書にない ID なら新しい文 */
  | { kind: 'text'; id: string; text: string; claimed?: boolean; froms?: string[][]; items?: Item[] }
  | { kind: 'formal'; id: string; text: string }
  | { kind: 'proof'; id: string; text: string }
  | { kind: 'groupProof'; id: string; group: string[]; text: string }

export function editKey(e: Edit): string {
  return e.kind === 'groupProof' ? `groupProof:${e.id}|${proofKey(e.group)}` : `${e.kind}:${e.id}`
}

/** 案の見出し */
export function editLabel(e: Edit, o?: Outline): string {
  if (e.kind === 'text') {
    if (o && !o.sentences.some((s) => s.id === e.id)) return '新しい文'
    const cur = o?.sentences.find((s) => s.id === e.id)
    if (!hasRelations(e)) return '本文'
    return cur && cur.text === e.text ? '子を足す' : '本文と子'
  }
  return e.kind === 'formal' ? '形式化' : e.kind === 'proof' ? '証明' : `組の証明 ⇐ ${e.group.join(' ')}`
}

/** Lean の文字列リテラルの中身を戻す */
function unescapeLean(s: string): string {
  return s.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
}

const relSyms = ['⊢', '⇐', '∋', '+', '•']

/** 本文の後ろの関係（`⊢`・`⇐ …`・`∋ ID`・`+ ID`・`• ID`）を読む。読めなければ null */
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
      for (i++; i < toks.length && !relSyms.includes(toks[i]); ) g.push(toks[i++])
      if (g.length) out.froms.push(g)
    } else if ((t === '∋' || t === '+' || t === '•') && toks[i + 1] && !relSyms.includes(toks[i + 1])) {
      out.items.push({ kind: t as ItemKind, id: toks[i + 1] })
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
  return scopes.includes(e.kind === 'text' ? 'text' : e.kind === 'formal' ? 'formal' : 'proof')
}

/**
 * AI の答えから書き換え案を取り出す（```leanings-edits、なければ ```lean のブロック）。同じものは後の案。
 * scopes の外の案は捨てる
 */
export function parseEdits(answer: string, scopes: EditScope[] = allScopes): Edit[] {
  const blocks = (tag: string) => [...answer.matchAll(new RegExp('```' + tag + '[ \\t]*\\r?\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1])
  let bs = blocks('leanings-edits')
  if (!bs.length) bs = blocks('lean')
  const out = new Map<string, Edit>()
  for (const b of bs) {
    // `sentence ` で始まる行ごとに区切る
    for (const c of b.split(/\r?\n(?=sentence\s)/)) {
      const f = c.match(/^\s*sentence\s+(\S+)\s*≝\s*([\s\S]*)$/)
      const g = c.match(/^\s*sentence\s+(\S+)\s*⇐\s*([^:]*?)\s*:=\s*([\s\S]*)$/)
      const p = c.match(/^\s*sentence\s+(\S+)\s*:=\s*([\s\S]*)$/)
      const t = c.match(/^\s*sentence\s+(\S+)\s*"((?:[^"\\]|\\.)*)"([^]*)$/)
      const rel = t ? parseRelations(t[3]) : null
      // 文書は2行目からの字下げを外して持つ（model.ts の dedent）。案もそろえる
      const body = (t: string) => dedent(t.trim()).replace(/[ \t]+$/gm, '')
      let e: Edit | null = null
      if (t && rel) {
        e = { kind: 'text', id: t[1], text: unescapeLean(t[2]).trim() }
        // 子を足してよいときだけ関係を読む（ADR 0031）
        if (scopes.includes('children') && (rel.claimed || rel.froms.length || rel.items.length)) e = { ...e, ...rel }
        if (!scopes.includes('text') && !scopes.includes('children')) e = null
      }
      else if (f && f[2].trim()) e = { kind: 'formal', id: f[1], text: body(f[2]) }
      else if (g && g[3].trim()) e = { kind: 'groupProof', id: g[1], group: g[2].split(/\s+/).filter(Boolean), text: body(g[3]) }
      else if (p && p[2].trim()) e = { kind: 'proof', id: p[1], text: body(p[2]) }
      if (e && (e.kind === 'text' || inScope(e, scopes))) out.set(editKey(e), e)
    }
  }
  return [...out.values()]
}

/** 案が足す関係の先の ID */
function relTargets(e: Edit): string[] {
  return e.kind === 'text' ? [...(e.froms ?? []).flat(), ...(e.items ?? []).map((i) => i.id)] : []
}

/** 新しい文の ID（文書になく、ほかの案の関係から指されている本文の案）。ADR 0031 */
export function newIds(o: Outline, edits: Edit[]): Set<string> {
  const have = new Set(o.sentences.map((s) => s.id))
  const pointed = new Set(edits.flatMap(relTargets))
  return new Set(edits.filter((e) => e.kind === 'text' && !have.has(e.id) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.id) && pointed.has(e.id)).map((e) => e.id))
}

/** 案を入れられない理由（入れられるなら undefined）。all は一緒に出た案（新しい文を知るため） */
export function editProblem(o: Outline, e: Edit, all: Edit[] = [e]): string | undefined {
  const fresh = newIds(o, all)
  const known = (id: string) => o.sentences.some((x) => x.id === id) || fresh.has(id)
  const bad = relTargets(e).filter((id) => !known(id) || id === e.id)
  if (bad.length) return `知らない文を指している：${bad.join(' ')}`
  if (e.kind === 'text' && fresh.has(e.id)) return undefined
  const s = o.sentences.find((x) => x.id === e.id)
  if (!s) return e.kind === 'text' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(e.id) ? 'どの文からも指されていない新しい文' : '文書にない文'
  if (e.kind === 'groupProof' && !s.froms.some((g) => sameGroup(g, e.group))) return 'その前提の組は文書にない'
  return undefined
}

/** 今の形式化・証明（なければ null） */
export function currentOf(o: Outline, e: Edit): string | null {
  const s = o.sentences.find((x) => x.id === e.id)
  if (!s) return null
  if (e.kind === 'text') return s.text || null
  if (e.kind === 'formal') return s.formal?.trim() || null
  if (e.kind === 'proof') return s.proof?.trim() || null
  const g = s.froms.find((x) => sameGroup(x, e.group))
  return (g && s.proofs[proofKey(g)]?.trim()) || null
}

/** 本文の案を今の文に重ねる：本文を替え、関係を足す（今ある関係は残す。今の組を含む組は置き換える） */
function mergeLine(s: Sentence, e: Extract<Edit, { kind: 'text' }>): void {
  s.text = e.text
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

/** 案が今の形式化・証明と同じか（行末の空白と字下げの違いは見ない） */
export function unchanged(o: Outline, e: Edit): boolean {
  if (e.kind === 'text') {
    const s = o.sentences.find((x) => x.id === e.id)
    if (!s) return false
    const t = structuredClone(s)
    mergeLine(t, e)
    return JSON.stringify(t) === JSON.stringify(s)
  }
  const norm = (t: string) => dedent(t.trim()).replace(/[ \t]+$/gm, '')
  const cur = currentOf(o, e)
  return cur != null && norm(cur) === norm(e.text)
}

/** 書き換え案を入れた文書（入れられない案は飛ばす）。新しい文は文書の末尾に足す */
export function applyEdits(o: Outline, edits: Edit[]): Outline {
  const ok = edits.filter((e) => !editProblem(o, e, edits))
  const fresh = newIds(o, ok)
  const start: Outline = { ...o, sentences: [...o.sentences, ...ok.filter((e) => e.kind === 'text' && fresh.has(e.id)).map((e) => emptySentence(e.id))] }
  return ok.reduce((acc, e) => {
    return update(acc, e.id, (s) => {
      if (e.kind === 'text') mergeLine(s, e)
      else if (e.kind === 'formal') s.formal = e.text
      else if (e.kind === 'proof') s.proof = e.text
      else {
        const g = s.froms.find((x) => sameGroup(x, e.group))!
        s.proofs = { ...s.proofs, [proofKey(g)]: e.text }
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

/** 一緒に入れないといけない案のまとまり（新しい文と、それを指す案）。案の鍵 → まとまりの代表の鍵 */
export function linkedGroups(o: Outline, edits: Edit[]): Map<string, string> {
  const fresh = newIds(o, edits)
  const parent = new Map(edits.map((e) => [editKey(e), editKey(e)]))
  const find = (k: string): string => (parent.get(k) === k ? k : find(parent.get(k)!))
  const byNew = new Map(edits.filter((e) => e.kind === 'text' && fresh.has(e.id)).map((e) => [e.id, editKey(e)]))
  const links = (e: Edit) => (e.kind === 'text' ? [...e.text.matchAll(/\[\[([^\]|]+)/g)].map((m) => m[1]) : [])
  for (const e of edits)
    for (const t of [...relTargets(e), ...links(e)]) {
      const k = byNew.get(t)
      if (k) parent.set(find(k), find(editKey(e)))
    }
  return new Map(edits.map((e) => [editKey(e), find(editKey(e))]))
}

/** 今がないときの言い方 */
export function emptyOld(o: Outline, e: Edit): string {
  if (e.kind !== 'text') return e.kind === 'formal' ? '（未形式化）' : '（証明なし）'
  return o.sentences.some((s) => s.id === e.id) ? '（空）' : '（新しい文）'
}

/** 新しい文の親（案の中で指している文）を見せる形 */
export function parentsOfEdit(o: Outline, all: Edit[], id: string): string {
  const name = (pid: string) => {
    const t = o.sentences.find((s) => s.id === pid)?.text ?? all.find((x) => x.kind === 'text' && x.id === pid)?.text ?? pid
    const d = displayText(t, (x) => o.sentences.find((s) => s.id === x)?.text ?? x)
    return `「${d.length > 30 ? d.slice(0, 30) + '…' : d}」`
  }
  const out: string[] = []
  for (const e of all) {
    if (e.kind !== 'text') continue
    if (e.froms?.some((g) => g.includes(id))) out.push(`${name(e.id)} の前提`)
    for (const i of e.items ?? []) if (i.id === id) out.push(`${name(e.id)} の${i.kind === '∋' ? '例' : i.kind === '+' ? '裏付け' : '子'}`)
  }
  return out.join('・') || id
}

/** 案の新しい中身を見せる形（本文の案は、足す関係も1行ずつ） */
export function editShow(o: Outline, e: Edit, all: Edit[]): string {
  if (e.kind !== 'text') return e.text
  const labelOf = (id: string) => {
    const t = o.sentences.find((s) => s.id === id)?.text ?? all.find((x) => x.kind === 'text' && x.id === id)?.text ?? id
    const d = displayText(t, (x) => o.sentences.find((s) => s.id === x)?.text ?? x)
    return `「${d.length > 40 ? d.slice(0, 40) + '…' : d}」`
  }
  const cur = o.sentences.find((s) => s.id === e.id)
  const lines = [displayText(e.text, (x) => labelOf(x).slice(1, -1))]
  if (e.claimed && !cur?.claimed) lines.push('⊢ 主張')
  for (const g of e.froms ?? []) if (!cur?.froms.some((x) => sameGroup(x, g))) lines.push(`⇐ 前提の組：${g.map(labelOf).join(' ')}`)
  for (const i of e.items ?? [])
    if (!cur?.items.some((x) => x.kind === i.kind && x.id === i.id))
      lines.push(`${i.kind} ${i.kind === '∋' ? '例' : i.kind === '+' ? '裏付け' : 'その他'}：${labelOf(i.id)}`)
  return lines.join('\n')
}

/** 案が Lean のエラーを受け持つ行の鍵（commandKeys の鍵） */
export function editLineKeys(e: Edit): string[] {
  return e.kind === 'text' ? [`sentence:${e.id}`] : e.kind === 'formal' ? [`formal:${e.id}`, `sentence:${e.id}`] : [`proof:${e.id}`]
}

/**
 * ソースの行が属する文のコマンドの鍵：`formal:ID`（形式化）・`proof:ID`（証明）・`sentence:ID`（本文）。
 * 文のコマンドの外なら `other`
 */
export function commandKeys(source: string): string[] {
  let cur = 'other'
  return source.split('\n').map((l) => {
    const m = l.match(/^sentence\s+(\S+)\s*(≝|⇐|:=|")?/)
    if (m) {
      const kind = m[2] === '≝' ? 'formal' : m[2] === '"' ? 'sentence' : 'proof'
      cur = `${kind}:${m[1]}`
    } else if (/^\S/.test(l) && !/^\s*$/.test(l)) cur = 'other'
    return cur
  })
}

/** Lean のメッセージを、どの文のどこかを添えた1行にする（AI に渡す・画面に出す） */
export function describeError(keys: string[], m: { line: number; message: string }): string {
  const k = keys[m.line] ?? 'other'
  const [kind, id] = k.split(':')
  const where =
    kind === 'formal' ? `${id} の形式化` : kind === 'proof' ? `${id} の証明` : kind === 'sentence' ? `${id} の本文の行` : `文の外（${m.line + 1} 行目）`
  return `- ${where}：${m.message.replace(/\n/g, '\n  ')}`
}
