// AI のコマンド（ADR 0026）。組み込みのコマンドも、ユーザーがワークスペースに置くコマンド
// （`.leanings/commands/*.md`）も同じ形：先頭の `---` の間に設定、残りが AI への手順。
//
//   ---
//   title: 誤訳を直す
//   output: edits                 # report（報告を出す）か edits（形式化の書き換え案。エディタが Lean で確かめる）
//   targets: document, sentence   # 何について頼むか（パレットに対象ごとに出る）
//   ---
//   手順…
import { displayText, type Outline } from './model.ts'
import { update } from './ops.ts'

export type CommandOutput = 'report' | 'edits'
/** document：文書全体。sentence：カーソルの文（行を選んでいればその文たち）。unformalized-claims：未形式化の主張すべて */
export type CommandTarget = 'document' | 'sentence' | 'unformalized-claims'
const allTargets: CommandTarget[] = ['document', 'sentence', 'unformalized-claims']

export const targetLabels: Record<CommandTarget, string> = {
  document: '文書全体',
  sentence: 'カーソルの文',
  'unformalized-claims': '未形式化の主張すべて',
}

export interface AiCommand {
  /** 組み込みは `builtin:<名前>`、ワークスペースのものはファイルのパス */
  id: string
  title: string
  output: CommandOutput
  targets: CommandTarget[]
  /** AI への手順（設定の後ろの本文） */
  body: string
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
    title: meta.title || name,
    output,
    targets: targets.filter((t) => allTargets.includes(t)),
    body,
    builtin,
    error: errs.length ? errs.join('。') : undefined,
  }
}

/** 対象の文の ID。document なら空 */
export function targetIds(o: Outline, target: CommandTarget, cursor: string[]): string[] {
  if (target === 'sentence') return cursor
  if (target === 'unformalized-claims') return o.sentences.filter((s) => s.claimed && !s.formal?.trim()).map((s) => s.id)
  return []
}

const editsSpec = `## 返し方

書き換え案は、次の形のコードブロックに入れて返す（ブロックはいくつあってもよい）。1つの案は \`sentence <ID> ≝ <項>\` で、項は次の \`sentence\` の行の前まで（複数行でよい）。形式化を変えない文は書かない。文の本文・前提の組・証明は変えられない（形式化だけ）。

\`\`\`leanings-edits
sentence s_abc ≝ ∀ n : Nat, n + 0 = n
sentence s_def ≝ fun x : Nat =>
  x % 2 = 0
\`\`\`

ブロックの外に、案ごとの理由を短く書く。案がなければ、ブロックは出さずに理由だけ書く。エディタが案を Lean で確かめてから、ユーザーに差分を見せる。`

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
      return `- ${id}：${text}${s?.formal ? `（形式化：${s.formal.trim()}）` : '（未形式化）'}`
    })
    parts.push(`<対象の文>\nこの文だけを扱う（ほかの文は読むだけ）。\n${lines.join('\n')}\n</対象の文>`)
  }
  parts.push(`<文書 path="${path}">\n${source}\n</文書>`)
  return parts.join('\n\n') + '\n'
}

export interface Edit {
  id: string
  formal: string
}

/** AI の答えから書き換え案を取り出す（```leanings-edits、なければ ```lean のブロック）。同じ文は後の案 */
export function parseEdits(answer: string): Edit[] {
  const blocks = (tag: string) => [...answer.matchAll(new RegExp('```' + tag + '[ \\t]*\\r?\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1])
  let bs = blocks('leanings-edits')
  if (!bs.length) bs = blocks('lean')
  const out = new Map<string, string>()
  for (const b of bs) {
    // `sentence ` で始まる行ごとに区切る
    const chunks = b.split(/\r?\n(?=sentence\s)/)
    for (const c of chunks) {
      const m = c.match(/^\s*sentence\s+(\S+)\s*≝\s*([\s\S]*)$/)
      if (m && m[2].trim()) out.set(m[1], m[2].trim())
    }
  }
  return [...out].map(([id, formal]) => ({ id, formal }))
}

/** 書き換え案を入れた文書 */
export function applyEdits(o: Outline, edits: Edit[]): Outline {
  return edits.reduce((acc, e) => (acc.sentences.some((s) => s.id === e.id) ? update(acc, e.id, (s) => void (s.formal = e.formal)) : acc), o)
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
