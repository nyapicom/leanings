// AI のコマンド（ADR 0026）。組み込みのコマンドも、ユーザーがワークスペースに置くコマンド
// （`.leanings/commands/*.md`）も同じ形：先頭の `---` の間に設定、残りが AI への手順。
//
//   ---
//   title: 誤訳を直す
//   output: edits                 # report（報告を出す）か edits（形式化・証明の書き換え案。エディタが Lean で確かめる）
//   targets: document, sentence   # 何について頼むか（パレットに対象ごとに出る）
//   ---
//   手順…
import { displayText, proofKey, sameGroup, type Outline, type Sentence } from './model.ts'
import { update } from './ops.ts'

export type CommandOutput = 'report' | 'edits'
/**
 * document：文書全体。sentence：カーソルの文（行を選んでいればその文たち）。
 * unformalized-claims：未形式化の主張すべて。unproved-claims：形式化したが証明のない主張すべて
 */
export type CommandTarget = 'document' | 'sentence' | 'unformalized-claims' | 'unproved-claims'
const allTargets: CommandTarget[] = ['document', 'sentence', 'unformalized-claims', 'unproved-claims']

export const targetLabels: Record<CommandTarget, string> = {
  document: '文書全体',
  sentence: 'カーソルの文',
  'unformalized-claims': '未形式化の主張すべて',
  'unproved-claims': '証明のない主張すべて',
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

/** 対象の文の ID。document なら空 */
export function targetIds(o: Outline, target: CommandTarget, cursor: string[]): string[] {
  if (target === 'sentence') return cursor
  if (target === 'unformalized-claims') return o.sentences.filter((s) => s.claimed && !s.formal?.trim()).map((s) => s.id)
  if (target === 'unproved-claims') return o.sentences.filter((s) => s.claimed && s.formal?.trim() && !hasProof(s)).map((s) => s.id)
  return []
}

const editsSpec = `## 返し方

書き換え案は、次の形のコードブロックに入れて返す（ブロックはいくつあってもよい）。1つの案は \`sentence\` で始まる行から、次の \`sentence\` の行の前まで（複数行でよい）。案は次の3つの形のどれか：

- \`sentence <ID> ≝ <項>\`：文の形式化
- \`sentence <ID> := <証明>\`：文の証明（ADR 0019）。文書のほかの文は仮定 \`h_<ID>\`（例：\`h_s_abc\`）として使える。使った仮定が前提の組になる。新しく証明を書くときはこの形を使う
- \`sentence <ID> ⇐ <前提の ID …> := <証明>\`：文書に書いてある前提の組の証明（\`<前提1> → <前提2> → … → <ID>\` の項）。文書にある組の証明を直すときだけ使う

\`\`\`leanings-edits
sentence s_abc ≝ ∀ n : Nat, n + 0 = n
sentence s_abc := by
  intro n
  exact h_s_def n
\`\`\`

変えない形式化・証明は書かない。文の本文・前提の組（\`⇐\` の並び）は変えられない。Lean の標準ライブラリだけを使い（Mathlib はない）、\`sorry\`・\`axiom\` は使わない。ブロックの外に、案ごとの理由を短く書く。案がなければ、ブロックは出さずに理由だけ書く。エディタが案を Lean で確かめてから、ユーザーに差分を見せる。`

/** AI に渡すプロンプト */
export function buildPrompt(cmd: AiCommand, o: Outline, path: string, source: string, ids: string[]): string {
  const label = (id: string) => o.sentences.find((s) => s.id === id)?.text
  const parts = [
    `次の手順に従って、Leanings の文書 ${path} について答えて。ファイルは書き換えない。文書の中身は下に全部入れてある（ファイルを読まなくてよい）。`,
    `<手順>\n${cmd.body}\n</手順>`,
  ]
  if (cmd.output === 'edits') parts.push(editsSpec)
  if (ids.length) {
    const lines = ids.map((id) => {
      const s = o.sentences.find((x) => x.id === id)
      const text = s ? displayText(s.text, (t) => label(t)) : ''
      return `- ${id}：${text}${s?.formal ? `（形式化：${s.formal.trim()}）` : '（未形式化）'}${s && hasProof(s) ? '（証明あり）' : ''}`
    })
    parts.push(`<対象の文>\nこの文だけを扱う（ほかの文は読むだけ）。\n${lines.join('\n')}\n</対象の文>`)
  }
  parts.push(`<文書 path="${path}">\n${source}\n</文書>`)
  return parts.join('\n\n') + '\n'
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
      let e: Edit | null = null
      if (f && f[2].trim()) e = { kind: 'formal', id: f[1], text: f[2].trim() }
      else if (g && g[3].trim()) e = { kind: 'groupProof', id: g[1], group: g[2].split(/\s+/).filter(Boolean), text: g[3].trim() }
      else if (p && p[2].trim()) e = { kind: 'proof', id: p[1], text: p[2].trim() }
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
