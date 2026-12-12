// AI のコマンド（ADR 0026）。組み込みのコマンドも、ユーザーがワークスペースに置くコマンド
// （`.leanings/commands/*.md`）も同じ形：先頭の `---` の間に設定、残りが AI への手順。
//
//   ---
//   title: 誤訳を直す
//   output: edits                 # report（報告を出す）か edits（形式化・証明の書き換え案。エディタが Lean で確かめる）
//   targets: document, sentence   # 何について頼むか（パレットに対象ごとに出る）
//   ---
//   手順…
import { dedent, displayText, proofKey, sameGroup, type Outline, type Sentence } from './model.ts'
import { update } from './ops.ts'
import { childrenOf, type Derived } from './layout.ts'

export type CommandOutput = 'report' | 'edits'
/**
 * document：文書全体。sentence：カーソルの文（行をまたいで選んでいればその文たち）。
 * subtree：カーソルの文とその下（配置の木の子孫。前提・裏付け・例・その他の子と、そのさらに下）
 */
export type CommandTarget = 'document' | 'sentence' | 'subtree'
const allTargets: CommandTarget[] = ['document', 'sentence', 'subtree']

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
  if (!body) errs.push('手順（本文）が空')
  return {
    id,
    name,
    title: meta.title || name,
    output,
    targets: targets.filter((t) => allTargets.includes(t)),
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
- \`sentence <ID> := <証明>\`：文の証明（ADR 0019）。文書のほかの文をすべて仮定 \`h_<ID>\`（例：\`h_s_abc\`）に置いた文脈で、文の形式化を証明する。形式化した文の仮定は中身を開いてある。実際に使った仮定が前提の組になり、文書の矢印になる。目標も使う前提も形式化されていないと証明できない。
- \`sentence <ID> ⇐ <前提の ID …> := <証明>\`：文書に書いてある前提の組の証明（\`<前提1> → … → <ID>\` の項）。文書にある組の証明を直すときだけ使う。新しく書くときは \`:=\` の形。
- 本文の \`[[ID]]\` はリンク先の文を指す（意味はリンク先の本文で読む）。
- 量化・範囲・条件・否定・主張の強さを本文どおりに写す。「典型的には」「ふつうは」は \`→\` にしない（形式化しないか、\`Typically\` を使う）。経験則・価値判断・曖昧な文は無理に形式化しない。
- Lean 4 の標準ライブラリだけを使う（Mathlib はない。\`omega\`・\`decide\`・\`simp\`・\`grind\` などは使える）。\`sorry\`・\`axiom\` は使わない。
- 論証の筋は本文と文書の構造（前提の組・子の文）に従う。示したい文を前提の文から導く方が、文書の矢印が論証を表す。`

/** 書き換え案の返し方（edits のコマンドに、エディタが足す） */
const editsSpec = `## 返し方

書き換え案は、次の形のコードブロックに入れて返す（ブロックはいくつあってもよい）。1つの案は \`sentence\` で始まる行から、次の \`sentence\` の行の前まで（複数行でよい）。形は上の3つ（\`≝\`・\`:=\`・\`⇐ … :=\`）のどれか。

\`\`\`leanings-edits
sentence s_abc ≝ ∀ n : Nat, n + 0 = n
sentence s_abc := by
  intro n
  exact h_s_def n
\`\`\`

変えない形式化・証明は書かない。文の本文・前提の組（\`⇐\` の並び）・文の関係は変えられない。ブロックの外に、何をしたか・できなかったことと理由を短く書く。案がなければ、ブロックは出さずにそれを書く。エディタが案を Lean で確かめ、通らなければエラーを渡してもう一度頼むことがある。最後にユーザーが差分を見て選ぶ。`

/** AI に渡すプロンプト。errors は今の Lean のエラー（行の場所つき） */
export function buildPrompt(cmd: AiCommand, o: Outline, path: string, source: string, ids: string[], errors: string[] = []): string {
  const label = (id: string) => o.sentences.find((s) => s.id === id)?.text
  const parts = [
    `次の手順に従って、Leanings の文書 ${path} について答えて。ファイルは書き換えない。文書の中身は下に全部入れてある（ファイルを読まなくてよい）。`,
    `<手順>\n${cmd.body}\n</手順>`,
  ]
  if (cmd.output === 'edits') parts.push(leaningsSpec, editsSpec)
  if (ids.length) {
    const lines = ids.map((id) => {
      const s = o.sentences.find((x) => x.id === id)
      const text = s ? displayText(s.text, (t) => label(t)) : ''
      return `- ${id}：${text}${s?.formal ? `（形式化：${s.formal.trim()}）` : '（未形式化）'}${s && hasProof(s) ? '（証明あり）' : ''}`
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
  | { kind: 'formal'; id: string; text: string }
  | { kind: 'proof'; id: string; text: string }
  | { kind: 'groupProof'; id: string; group: string[]; text: string }

export function editKey(e: Edit): string {
  return e.kind === 'groupProof' ? `groupProof:${e.id}|${proofKey(e.group)}` : `${e.kind}:${e.id}`
}

/** 案の見出し */
export function editLabel(e: Edit): string {
  return e.kind === 'formal' ? '形式化' : e.kind === 'proof' ? '証明' : `組の証明 ⇐ ${e.group.join(' ')}`
}

/** AI の答えから書き換え案を取り出す（```leanings-edits、なければ ```lean のブロック）。同じものは後の案 */
export function parseEdits(answer: string): Edit[] {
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
      // 文書は2行目からの字下げを外して持つ（model.ts の dedent）。案もそろえる
      const body = (t: string) => dedent(t.trim()).replace(/[ \t]+$/gm, '')
      let e: Edit | null = null
      if (f && f[2].trim()) e = { kind: 'formal', id: f[1], text: body(f[2]) }
      else if (g && g[3].trim()) e = { kind: 'groupProof', id: g[1], group: g[2].split(/\s+/).filter(Boolean), text: body(g[3]) }
      else if (p && p[2].trim()) e = { kind: 'proof', id: p[1], text: body(p[2]) }
      if (e) out.set(editKey(e), e)
    }
  }
  return [...out.values()]
}

/** 案を入れられない理由（入れられるなら undefined） */
export function editProblem(o: Outline, e: Edit): string | undefined {
  const s = o.sentences.find((x) => x.id === e.id)
  if (!s) return '文書にない文'
  if (e.kind === 'groupProof' && !s.froms.some((g) => sameGroup(g, e.group))) return 'その前提の組は文書にない'
  return undefined
}

/** 今の形式化・証明（なければ null） */
export function currentOf(o: Outline, e: Edit): string | null {
  const s = o.sentences.find((x) => x.id === e.id)
  if (!s) return null
  if (e.kind === 'formal') return s.formal?.trim() || null
  if (e.kind === 'proof') return s.proof?.trim() || null
  const g = s.froms.find((x) => sameGroup(x, e.group))
  return (g && s.proofs[proofKey(g)]?.trim()) || null
}

/** 案が今の形式化・証明と同じか（行末の空白と字下げの違いは見ない） */
export function unchanged(o: Outline, e: Edit): boolean {
  const norm = (t: string) => dedent(t.trim()).replace(/[ \t]+$/gm, '')
  const cur = currentOf(o, e)
  return cur != null && norm(cur) === norm(e.text)
}

/** 書き換え案を入れた文書（入れられない案は飛ばす） */
export function applyEdits(o: Outline, edits: Edit[]): Outline {
  return edits.reduce((acc, e) => {
    if (editProblem(acc, e)) return acc
    return update(acc, e.id, (s) => {
      if (e.kind === 'formal') s.formal = e.text
      else if (e.kind === 'proof') s.proof = e.text
      else {
        const g = s.froms.find((x) => sameGroup(x, e.group))!
        s.proofs = { ...s.proofs, [proofKey(g)]: e.text }
      }
    })
  }, o)
}

/** 案が Lean のエラーを受け持つ行の鍵（commandKeys の鍵） */
export function editLineKeys(e: Edit): string[] {
  return e.kind === 'formal' ? [`formal:${e.id}`, `sentence:${e.id}`] : [`proof:${e.id}`]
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
