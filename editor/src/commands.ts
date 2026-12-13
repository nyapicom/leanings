// AI のコマンド（ADR 0026）。組み込みのコマンドも、ユーザーがワークスペースに置くコマンド
// （`.leanings/commands/*.md`）も同じ形：先頭の `---` の間に設定、残りが AI への手順。
//
//   ---
//   title: 誤訳を直す
//   output: edits                 # report（報告を出す）か edits（形式化・証明の書き換え案。エディタが Lean で確かめる）
//   targets: sentence, subtree    # 何について頼むか（パレットに対象ごとに出る）
//   edits: formal, proof          # edits のとき、何を書き換えてよいか（text：本文・formal：形式化・proof：証明）
//   ---
//   手順…
import { displayText, itemKindNames, proofKey, type Outline, type Sentence } from './model.ts'
import { get } from './ops.ts'
import { allScopes, type EditScope } from './edits.ts'
import { childrenOf, type Derived } from './layout.ts'

export type CommandOutput = 'report' | 'edits'
/**
 * sentence：カーソルの文（行をまたいで選んでいればその文たち）。
 * subtree：カーソルの文とその下（配置の木の子孫。前提・裏付け・例・その他の子と、そのさらに下）
 * 文書全体（document）は対象が大きくなりすぎるので外した（ADR 0047）。前のファイルに書いてあれば読み飛ばす
 */
export type CommandTarget = 'sentence' | 'subtree'
const allTargets: CommandTarget[] = ['sentence', 'subtree']

export const targetLabels: Record<CommandTarget, string> = {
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
  const written = (meta.targets || meta.target || '')
    .split(/[,\s]+/)
    .filter((t) => t && t !== 'document') as CommandTarget[]
  const targets: CommandTarget[] = written.length ? written : ['sentence', 'subtree']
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

/** 対象の文の ID */
export function targetIds(target: CommandTarget, cursor: string[], o?: Outline, derived?: Derived): string[] {
  if (target === 'subtree' && o) return descendants(o, cursor, derived)
  return cursor
}

/** Leanings の形式化と証明の書き方（edits のコマンドに、エディタが足す） */
const leaningsSpec = `## Leanings の形式化と証明

- 文 \`<ID>\` は同名の定数になる。未形式化の文は中身のない命題（\`Stmt "…"\`）。
- \`sentence <ID> ≝ <項>\`：文の形式化。命題なら \`Prop\` の項、名詞・概念なら述語（例：\`fun n : Nat => …\`）でよい。項の中でほかの文の ID を定数として使える（名詞・概念の文を述語として形式化し、ほかの文から使うとよい）。
- \`sentence <ID> := <証明>\`：文の証明（ADR 0019）。文書のほかの文をすべて仮定 \`h_<ID>\`（例：\`h_s_abc\`）に置いた文脈で、文の形式化を証明する。形式化した文の仮定は中身を開いてある。実際に使った仮定が前提の組になり、文書の矢印になる。目標も使う前提も形式化されていないと証明できない。仮定を使わない証明もよい（前提のない事実を示す）。
- 定理（ADR 0020・0054）：前提のない証明か、前提がすべて定理の証明がある文は定理になる。証明のない形式化した文は仮定のままで、それに支えられた文は条件付き（定理にならない）。
- \`sentence <ID> ⇐ <前提の ID …> := <証明>\`：文書に書いてある前提の組の証明（\`<前提1> → … → <ID>\` の項）。文書にある組の証明を直すときだけ使う。新しく書くときは \`:=\` の形。
- 本文の \`[[ID]]\` はリンク先の文を指す（意味はリンク先の本文で読む）。
- 量化・範囲・条件・否定・主張の強さを本文どおりに写す。「典型的には」「ふつうは」は \`→\` にしない（形式化しないか、\`Typically\` を使う）。限定（\`∖\`）の子を持つ文も典型的に言える文：例外を列挙できるなら条件から除いて形式化し（\`∀ x, 鳥 x → ¬ ペンギン x → 飛ぶ x\`）、例外なく言えるようには形式化しない。経験則・価値判断・曖昧な文は無理に形式化しない。
- Lean 4 の標準ライブラリだけを使う（Mathlib はない。\`omega\`・\`decide\`・\`simp\`・\`grind\` などは使える）。\`sorry\`・\`axiom\` は使わない。
- 論証の筋は本文と文書の構造（前提の組・子の文）に従う。示したい文を前提の文から導く方が、文書の矢印が論証を表す。`

/** 本文の書き方（本文を書き換えてよいコマンドに、エディタが足す。ADR 0030） */
const textSpec = `## Leanings の文の本文

- 文書は文の木。1つの文（行）は \`sentence <ID> "<本文>" …\` の1行で、後ろに関係が並ぶ：\`⊢\`（書き手が主張している）、\`⇐ <前提の ID …>\`（前提の組。組どうしは「または」）、\`∋ <ID>\`（例。子は親の概念を満たす）、\`+ <ID>\`（裏付け。帰納で導かない）、\`- <ID>\`（反証。子は親に反する反例・反対の根拠。導かない）、\`∖ <ID>\`（限定。子は親の例外。親は例外なくではなく典型的に言える）、\`• <ID>\`（その他の子）。関係は親の側に書く。
- 本文は自然言語の1文（短い段落でもよい）。\`[[<ID>]]\` でほかの文を指せる（文書にある ID だけ）。
- 本文の書き換えでは、関係・形式化・証明は変わらない（変えられない）。`

/** 子を足す書き方（ADR 0031） */
const childrenSpec = `## 子の文を足す

- 文の行の後ろに関係を書くと、その関係を**足す**（今ある関係は書かなくても残り、外せない）。例：\`sentence s_abc "今の本文" + new_1 ∋ new_2\`。
- 新しい文は、文書にない仮の ID（\`new_1\`・\`new_2\` …。英数字と \`_\`）で同じ形に書く。新しい文にも子を足せる（孫・ひ孫…）。エディタが入れるときに本当の ID に替える。
- 新しい文は、どれかの文（今ある文か、ほかの新しい文）の関係から指す。どこからも指されない新しい文は入れない。
- 前提を足すとき：\`⇐ <ID …>\` は新しい組。今ある組に足すなら、今の組の文をすべて含めて書く（\`⇐ s_a s_b new_3\` は組 \`s_a s_b\` を置き換える）。
- 本文の \`[[new_1]]\` で新しい文を指してもよい。`

/** 子の並びを置き換える書き方（ADR 0034） */
const arrangeSpec = `## 子の並びを置き換える（再配置）

- 文の行 \`sentence <ID> "<本文>" <関係…>\` を書くと、その文の関係（\`⇐\`・\`∋\`・\`+\`・\`•\`）を**書いた並びに置き換える**（書いた順が表示の順。書かなかった今の関係は外れる。関係を書かなければ子をなくす）。書かなかった文は今のまま。
- 今ある文の本文と \`⊢\` は変わらない（本文は今のものをそのまま写す。変えても入らない）。
- 新しい文は、文書にない仮の ID（\`new_1\`・\`new_2\` …。英数字と \`_\`）で同じ形に書き、どれかの文の関係から指す。エディタが入れるときに本当の ID に替える。
- 文は消えない。今ある文を、どこからも指されなくなるように外してはいけない（必ずどこかの文の子に置き直す）。
- 対象の文（とその下）の関係だけを書く。対象の外の文の関係は書かない（書いても入らない）。
- 子を動かす案はまとめて1つの並べ替えとして入る（一部だけは選べない）。子は同じで関係の種類・組・順だけを変える案は、文ごとに選べる。`

/** 書き換え案の返し方（edits のコマンドに、エディタが足す） */
function editsSpec(scopes: EditScope[]): string {
  const forms: string[] = []
  const example: string[] = []
  if (scopes.includes('arrange')) {
    forms.push('`sentence <ID> "<本文>" <関係…>`（その文の関係をこの並びに置き換える。今ある文は今の本文をそのまま写す。新しい文も同じ形。Lean の文字列で、`"` と `\\` は `\\` で逃がす）')
    example.push('sentence s_abc "今の本文" • new_1 • new_2', 'sentence new_1 "まとまりの見出し" • s_a • s_b', 'sentence new_2 "もう一つのまとまり" ⇐ s_c s_d • s_e', 'sentence s_a "今の本文"')
  } else if (scopes.includes('children')) {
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
    !scopes.includes('text') && !scopes.includes('children') && !scopes.includes('arrange') && '文の本文',
    scopes.includes('arrange') && !scopes.includes('text') && '今ある文の本文と `⊢`',
    scopes.includes('arrange') ? false : scopes.includes('children') ? '今ある関係（外す・並べ替える）' : '前提の組（`⇐` の並び）・文の関係',
    !scopes.includes('formal') && '形式化',
    !scopes.includes('proof') && '証明',
  ].filter(Boolean)
  const checked = scopes.some((x) => x === 'formal' || x === 'proof')
  return `## 返し方

書き換え案は、次の形のコードブロックに入れて返す（ブロックはいくつあってもよい）。1つの案は \`sentence\` で始まる行から、次の \`sentence\` の行の前まで（複数行でよい）。形は次のどれか：${forms.join('・')}。

\`\`\`leanings-edits
${example.join('\n')}
\`\`\`

変えないものは書かない。${fixed.join('・')}は変えられない。${scopes.includes('children') || scopes.includes('arrange') ? '' : '新しい文は足せない。'}ブロックの外に、何をしたか・できなかったことと理由を短く書く。案がなければ、ブロックは出さずにそれを書く。エディタが案を Lean で確かめ${checked ? '、通らなければエラーを渡してもう一度頼むことがある' : ''}。最後にユーザーが差分を見て選ぶ。`
}

/** 文の親（関係を持っている文）と、どの関係の子か */
export function parentsOf(o: Outline, id: string): string[] {
  const out: string[] = []
  for (const p of o.sentences) {
    if (p.froms.some((g) => g.includes(id))) out.push(`${p.id} の前提`)
    for (const i of p.items) if (i.id === id) out.push(`${p.id} の${itemKindNames[i.kind]}（${i.kind}）`)
  }
  return out
}

/** AI に渡すプロンプト。errors は今の Lean のエラー（行の場所つき） */
export function buildPrompt(cmd: AiCommand, o: Outline, path: string, source: string, ids: string[], errors: string[] = []): string {
  const label = (id: string) => get(o, id)?.text
  const parts = [
    `次の手順に従って、Leanings の文書 ${path} について答えて。ファイルは書き換えない。文書の中身は下に全部入れてある（ファイルを読まなくてよい）。`,
    `<手順>\n${cmd.body}\n</手順>`,
  ]
  if (cmd.output === 'edits') {
    if (cmd.edits.some((x) => x === 'text' || x === 'children' || x === 'arrange')) parts.push(textSpec)
    if (cmd.edits.includes('arrange')) parts.push(arrangeSpec)
    else if (cmd.edits.includes('children')) parts.push(childrenSpec)
    if (cmd.edits.some((x) => x === 'formal' || x === 'proof')) parts.push(leaningsSpec)
    parts.push(editsSpec(cmd.edits))
  }
  if (ids.length) {
    const lines = ids.map((id) => {
      const s = get(o, id)
      const text = s ? displayText(s.text, (t) => label(t)) : ''
      const parents = s ? parentsOf(o, id) : []
      // 子の並びを置き換えるときは、対象の根（親が対象の外）を示す（ADR 0034）
      const isRoot = cmd.edits.includes('arrange') && cmd.output === 'edits' && !parents.some((p) => ids.includes(p.split(' ')[0]))
      return `- ${id}${isRoot ? '（対象の根）' : ''}：${text || '（空）'}${parents.length ? `（${parents.join('・')}）` : ''}${s?.formal ? `（形式化：${s.formal.trim()}）` : '（未形式化）'}${s && hasProof(s) ? '（証明あり）' : ''}`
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
