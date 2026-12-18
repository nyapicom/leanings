import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPrompt, commandGroup, descendants, groupCommands, mergeCommands, parseCommand, resolveTargets, retryPrompt, targetIds } from './commands.ts'
import { applyEdits, commandKeys, currentOf, describeError, editLabel, editNeeds, editProblem, linkedGroups, newIds, parseEdits, parseImports, parseRelations, pruneEdits, realizeIds, treeText, unchanged } from './edits.ts'
import { suggestMathlibModules } from './mathlib.ts'
import { rowOfEdit, settleRows, toggleRows } from './runCommand.ts'
import { emptySentence, type Outline } from './model.ts'

test('parseCommand：設定と手順を読み、誤りを示す', () => {
  const c = parseCommand('p', 'fix', '---\ntitle: 直す\noutput: edits # 案\ntargets: document, sentence\n---\n手順\n')
  assert.equal(c.title, '直す')
  assert.equal(c.output, 'edits')
  // 文書全体（document）は外した（ADR 0047）。前のファイルに書いてあれば読み飛ばす
  assert.deepEqual(c.targets, ['sentence'])
  assert.equal(c.body, '手順')
  assert.equal(c.error, undefined)
  const d = parseCommand('q', 'raw', '設定なしの手順')
  assert.equal(d.title, 'raw')
  assert.deepEqual(d.targets, ['sentence', 'subtree'])
  assert.deepEqual(parseCommand('d', 'doc', '---\ntargets: document\n---\nあ').targets, ['sentence', 'subtree'])
  assert.equal(d.output, 'report')
  assert.ok(parseCommand('r', 'x', '---\noutput: patch\ntargets: all\n---\nあ').error)
})

test('parseEdits：leanings-edits のブロックから、複数行の項も含めて取り出す', () => {
  const a = '理由…\n```leanings-edits\nsentence s_a ≝ ∀ n : Nat, n = n\nsentence s_b ≝ fun x : Nat =>\n  x % 2 = 0\n```\n後書き'
  assert.deepEqual(parseEdits(a), [
    { kind: 'formal', id: 's_a', text: '∀ n : Nat, n = n' },
    { kind: 'formal', id: 's_b', text: 'fun x : Nat =>\nx % 2 = 0' },
  ])
  assert.deepEqual(parseEdits('```lean\nsentence s_c ≝ True\n```'), [{ kind: 'formal', id: 's_c', text: 'True' }])
  const p = '```leanings-edits\nsentence s_a := by\n  exact h_s_b\nsentence s_c ⇐ s_a s_b := fun a _ => a\n```'
  assert.deepEqual(parseEdits(p), [
    { kind: 'proof', id: 's_a', text: 'by\nexact h_s_b' },
    { kind: 'groupProof', id: 's_c', group: ['s_a', 's_b'], text: 'fun a _ => a' },
  ])
  assert.deepEqual(parseEdits('案なし'), [])
})

const outline = (): Outline => ({
  header: 'import Leanings',
  rawAfter: {},
  sentences: [
    { ...emptySentence('s_a', '主張 [[s_b]]'), claimed: true },
    { ...emptySentence('s_b', '補足'), formal: 'True' },
    { ...emptySentence('s_c', 'もう一つ'), claimed: true, formal: 'False' },
  ],
})

test('targetIds・applyEdits・buildPrompt', () => {
  const o = outline()
  assert.deepEqual(targetIds('sentence', ['s_c']), ['s_c'])
  const o2 = applyEdits(o, [
    { kind: 'formal', id: 's_a', text: '1 = 1' },
    { kind: 'formal', id: 's_zz', text: 'True' },
    { kind: 'proof', id: 's_c', text: 'by simp' },
    { kind: 'groupProof', id: 's_c', group: ['s_b'], text: 'id' },
  ])
  assert.equal(o2.sentences[0].formal, '1 = 1')
  assert.equal(o2.sentences[2].proof, 'by simp')
  assert.equal(o.sentences[0].formal, null)
  assert.equal(editProblem(o, { kind: 'groupProof', id: 's_c', group: ['s_b'], text: 'id' }), 'その前提の組は文書にない')
  const o3 = { ...o, sentences: o.sentences.map((s) => (s.id === 's_c' ? { ...s, froms: [['s_b']], proofs: { s_b: 'old' } } : s)) }
  assert.equal(currentOf(o3, { kind: 'groupProof', id: 's_c', group: ['s_b'], text: 'id' }), 'old')
  assert.equal(applyEdits(o3, [{ kind: 'groupProof', id: 's_c', group: ['s_b'], text: 'id' }]).sentences[2].proofs.s_b, 'id')
  const cmd = parseCommand('b', 'f', '---\noutput: edits\n---\n手順X')
  const p = buildPrompt(cmd, o, '/d.lean', 'SRC', ['s_a'], ['- s_a の証明：だめ'])
  assert.match(p, /手順X/)
  assert.match(p, /leanings-edits/)
  assert.match(p, /- s_a：主張 補足（未形式化）/)
  assert.match(p, /SRC/)
  assert.match(p, /sentence <ID> ⇐/)
  assert.match(p, /<Lean のエラー>\n- s_a の証明：だめ/)
  const r = retryPrompt(p, '前の答え', ['- s_a の形式化：x'])
  assert.match(r, /<前の答え>\n前の答え/)
  assert.match(r, /- s_a の形式化：x/)
})

test('describeError：どの文のどこか', () => {
  const keys = ['other', 'formal:s_a', 'proof:s_b']
  assert.equal(describeError(keys, { line: 1, message: 'm\nn' }), '- s_a の形式化：m\n  n')
  assert.equal(describeError(keys, { line: 2, message: 'm' }), '- s_b の証明：m')
  assert.equal(describeError(keys, { line: 0, message: 'm' }), '- 文の外（1 行目）：m')
})

test('commandKeys：行ごとに属するコマンド', () => {
  const src = 'import Leanings\n\nsentence s_a ≝ fun x =>\n  x\nsentence s_a "本文"\nsentence s_a := by\n  simp\nsentence s_b ⇐ s_a := id\ntheorem t : True := trivial'
  assert.deepEqual(commandKeys(src), ['other', 'other', 'formal:s_a', 'formal:s_a', 'sentence:s_a', 'proof:s_a', 'proof:s_a', 'proof:s_b', 'other'])
})

test('parseEdits・unchanged：Lean のソースの字下げのままの案も、文書の持ち方にそろえて比べる', () => {
  const o: Outline = { header: '', rawAfter: {}, sentences: [{ ...emptySentence('s_a', 'a'), formal: '∀ n : Nat, n = n', proof: 'by\n  intro n\n  rfl' }] }
  // ソースでは 2 文字下げて書かれる（outlineToLean の indent）
  const [p, f] = parseEdits('```leanings-edits\nsentence s_a := by\n    intro n\n    rfl  \nsentence s_a ≝ ∀ n : Nat, n = n\n```')
  assert.equal(p.text, 'by\nintro n\nrfl')
  assert.ok(unchanged(o, p))
  assert.ok(unchanged(o, f))
  assert.ok(!unchanged(o, { kind: 'proof', id: 's_a', text: 'by\n  intro n\n  simp' }))
})

test('descendants・subtree：子孫を文書の順で。循環しても止まる', () => {
  const o: Outline = {
    header: '',
    rawAfter: {},
    sentences: [
      { ...emptySentence('s_r', 'r'), froms: [['s_p']], items: [{ kind: '∋', id: 's_e' }] },
      { ...emptySentence('s_p', 'p'), items: [{ kind: '•', id: 's_r' }] },
      emptySentence('s_e', 'e'),
      emptySentence('s_q', 'q'),
      emptySentence('s_x', 'x'),
    ],
  }
  assert.deepEqual(descendants(o, ['s_r']), ['s_r', 's_p', 's_e'])
  assert.deepEqual(targetIds('subtree', ['s_e'], o), ['s_e'])
})

test('同じ案の束で新しく足した前提の組に対する組の証明も入れられる（ADR 0115）', () => {
  const o = outline()
  const edits = parseEdits('```leanings-edits\nsentence s_c "もう一つ" ⇐ s_b\nsentence s_c ⇐ s_b := id\n```')
  assert.equal(editProblem(o, edits[1], edits), undefined)
  const o2 = applyEdits(o, edits)
  assert.deepEqual(o2.sentences[2].froms, [['s_b']])
  assert.equal(o2.sentences[2].proofs.s_b, 'id')
})

test('本文の書き換え案（ADR 0030）：取り出し・書き換えてよいもの・入れる・プロンプト', () => {
  const a = '```leanings-edits\nsentence s_b "引用 \\"x\\" と [[s_a]]"\nsentence s_c ≝ True\n```'
  assert.deepEqual(parseEdits(a), [
    { kind: 'text', id: 's_b', text: '引用 "x" と [[s_a]]' },
    { kind: 'formal', id: 's_c', text: 'True' },
  ])
  assert.deepEqual(parseEdits(a, ['text']), [{ kind: 'text', id: 's_b', text: '引用 "x" と [[s_a]]' }])
  assert.deepEqual(parseEdits(a, ['formal', 'proof']), [{ kind: 'formal', id: 's_c', text: 'True' }])
  const o = outline()
  const o2 = applyEdits(o, [{ kind: 'text', id: 's_b', text: '新しい' }])
  assert.equal(o2.sentences[1].text, '新しい')
  assert.equal(o2.sentences[1].formal, 'True')
  assert.ok(unchanged(o, { kind: 'text', id: 's_b', text: '補足' }))
  const fill = parseCommand('f', 'fill', '---\noutput: edits\nedits: text\ntargets: sentence\n---\n埋める')
  assert.deepEqual(fill.edits, ['text'])
  assert.deepEqual(parseCommand('g', 'g', '---\noutput: edits\n---\nx').edits, ['formal', 'proof'])
  assert.ok(parseCommand('h', 'h', '---\nedits: all\n---\nx').error)
  const withParent = { ...o, sentences: o.sentences.map((s) => (s.id === 's_a' ? { ...s, items: [{ kind: '∋' as const, id: 's_c' }] } : s)) }
  const prompt = buildPrompt(fill, withParent, 'D.lean', 'src', ['s_c'])
  assert.ok(prompt.includes('sentence <ID> "<新しい本文>"'))
  assert.ok(prompt.includes('s_a の例（∋）'))
  assert.ok(!prompt.includes('Leanings の形式化と証明'))
  assert.ok(!prompt.includes('sentence <ID> ≝'))
})

test('子の文を足す（ADR 0031）：関係の読み取り・新しい文・まとまり・本当の ID', () => {
  const a = '```leanings-edits\nsentence s_c "もう一つ" + new_1 ⇐ new_2\nsentence new_1 "裏付け [[new_2]]" ∋ new_3\nsentence new_2 "前提"\nsentence new_3 "例"\nsentence new_9 "迷子"\n```'
  const es = parseEdits(a, ['text', 'children'])
  assert.deepEqual(es[0], { kind: 'text', id: 's_c', text: 'もう一つ', claimed: false, froms: [['new_2']], items: [{ kind: '+', id: 'new_1' }] })
  // children がなければ関係は読まない
  assert.deepEqual(parseEdits(a, ['text'])[0], { kind: 'text', id: 's_c', text: 'もう一つ' })
  const o = outline()
  assert.deepEqual([...newIds(o, es)], ['new_1', 'new_2', 'new_3'])
  assert.equal(editProblem(o, es[4], es), 'どの文からも指されていない新しい文')
  assert.equal(editProblem(o, { kind: 'text', id: 's_a', text: 'x', items: [{ kind: '•', id: 's_zz' }] }), '知らない文を指している：s_zz')
  // 子を足す案はまとめず、依存でつなぐ（ADR 0040）
  const g = linkedGroups(o, es)
  assert.equal(new Set(es.slice(0, 4).map((e) => g.get(`text:${e.id}`))).size, 4)
  const nd = editNeeds(o, es)
  assert.deepEqual(nd.get('text:new_3'), { parents: ['text:new_1'], requires: [] })
  assert.deepEqual(nd.get('text:new_1'), { parents: ['text:s_c'], requires: ['text:new_2'] })
  // 行の切り替え：新しい文を外すと、その下の新しい文と、それをリンクで指す案も外れる。入れると親も入る
  const rows = settleRows(es.slice(0, 4).map((e) => ({ ...rowOfEdit(o, e, es, (x) => x), status: 'ok' as const, accept: true })))
  const keysOn = (rs: typeof rows) => rs.filter((r) => r.accept).map((r) => r.key)
  const off2 = toggleRows(rows, 3)
  assert.deepEqual(keysOn(off2), ['text:s_c', 'text:new_1', 'text:new_2'])
  const off = toggleRows(rows, 2)
  assert.deepEqual(keysOn(off), ['text:s_c'])
  assert.deepEqual(keysOn(toggleRows(off, 3)), ['text:s_c', 'text:new_1', 'text:new_2', 'text:new_3'])
  assert.deepEqual(keysOn(toggleRows(rows, 0)), [])
  // 初めの選び方：通らない新しい文はその下ごと外し、親の案は残す
  assert.deepEqual(keysOn(settleRows(rows.map((r, i) => (i === 1 ? { ...r, status: 'error', accept: false } : r)))), ['text:s_c', 'text:new_2'])
  // 選ばなかった新しい文を指す関係は外して入れる
  const pr = pruneEdits(o, [es[0], es[2]])
  assert.deepEqual(pr[0], { kind: 'text', id: 's_c', text: 'もう一つ', claimed: false, froms: [['new_2']], items: [] })
  assert.match(treeText(applyEdits(o, pr), ['s_c']), /^⊢ もう一つ\n  ∵ 前提$/)
  assert.ok(!unchanged(o, es[0]))
  assert.ok(unchanged(o, { kind: 'text', id: 's_b', text: '補足', items: [] }))
  let n = 0
  const real = realizeIds(o, es, () => `s_x${++n}`)
  const o2 = applyEdits(o, real)
  const c = o2.sentences.find((s) => s.id === 's_c')!
  assert.deepEqual(c.items, [{ kind: '+', id: 's_x1' }])
  assert.deepEqual(c.froms, [['s_x2']])
  assert.equal(o2.sentences.find((s) => s.id === 's_x1')!.text, '裏付け [[s_x2]]')
  assert.deepEqual(o2.sentences.find((s) => s.id === 's_x1')!.items, [{ kind: '∋', id: 's_x3' }])
  assert.ok(!o2.sentences.some((s) => s.id === 'new_9'))
  // 今の組を含む組は置き換える（組の証明は外す）
  const o3 = { ...o, sentences: o.sentences.map((s) => (s.id === 's_c' ? { ...s, froms: [['s_b']], proofs: { s_b: 'p' } } : s)) }
  const o4 = applyEdits(o3, [{ kind: 'text', id: 's_c', text: 'もう一つ', froms: [['s_b', 's_a']] }])
  assert.deepEqual(o4.sentences[2].froms, [['s_b', 's_a']])
  assert.deepEqual(o4.sentences[2].proofs, {})
})

test('子の並びを置き換える（ADR 0034）：読み取り・本文は変えない・組の証明・迷子・まとまり・プロンプト', () => {
  // s_r の下に s_a s_b s_c が雑多に並ぶ。s_r ⇐ s_a には証明がある
  const o: Outline = {
    header: 'import Leanings',
    rawAfter: {},
    sentences: [
      { ...emptySentence('s_r', '題'), claimed: true, froms: [['s_a']], proofs: { s_a: 'p' }, items: [{ kind: '•', id: 's_b' }, { kind: '•', id: 's_c' }] },
      emptySentence('s_a', 'あ'),
      emptySentence('s_b', 'い'),
      emptySentence('s_c', 'う'),
    ],
  }
  const a = '```leanings-edits\nsentence s_r "書き換えた題" ⇐ s_a • new_1\nsentence new_1 "いとう" ⊢ • s_b + s_c\n```'
  const es = parseEdits(a, ['arrange'])
  assert.deepEqual(es[0], { kind: 'arrange', id: 's_r', text: '書き換えた題', claimed: false, froms: [['s_a']], items: [{ kind: '•', id: 'new_1' }] })
  assert.equal(editProblem(o, es[0], es), undefined)
  // 2つの案は一緒に入れる
  const g = linkedGroups(o, es)
  assert.equal(g.get('arrange:s_r'), g.get('arrange:new_1'))
  const o2 = applyEdits(o, realizeIds(o, es, () => 's_n'))
  const r = o2.sentences[0]
  assert.equal(r.text, '題')
  assert.equal(r.claimed, true)
  assert.deepEqual(r.items, [{ kind: '•', id: 's_n' }])
  assert.deepEqual(r.proofs, { s_a: 'p' })
  const n = o2.sentences.find((s) => s.id === 's_n')!
  assert.equal(n.text, 'いとう')
  assert.equal(n.claimed, true)
  assert.deepEqual(n.items, [{ kind: '•', id: 's_b' }, { kind: '+', id: 's_c' }])
  // 子は同じで関係だけを変える案は、ほかの案と別に入れられる（ADR 0037）
  const rel = parseEdits('```leanings-edits\nsentence s_r "題" ⇐ s_a + s_b • s_c\nsentence new_1 "x"\nsentence s_a "あ" • new_1\n```', ['arrange'])
  const gr = linkedGroups(o, rel)
  assert.notEqual(gr.get('arrange:s_r'), gr.get('arrange:s_a'))
  assert.equal(gr.get('arrange:s_a'), gr.get('arrange:new_1'))
  // s_c をどこにも置き直さないと、どの文からも指されなくなる
  const lost = parseEdits('```leanings-edits\nsentence s_r "題" ⇐ s_a • s_b\n```', ['arrange'])
  assert.match(editProblem(o, lost[0], lost)!, /どの文からも指されなくなる：「う」/)
  // 組が変われば組の証明は外れる。並びが同じなら変わらない
  assert.deepEqual(applyEdits(o, [{ kind: 'arrange', id: 's_r', text: '', claimed: false, froms: [['s_a', 's_b']], items: [{ kind: '•', id: 's_c' }] }]).sentences[0].proofs, {})
  assert.ok(unchanged(o, { kind: 'arrange', id: 's_r', text: '', claimed: false, froms: [['s_a']], items: o.sentences[0].items }))
  // プロンプト：置き換えの書き方と対象の根
  const cmd = parseCommand('builtin:arrange', 'arrange', '---\noutput: edits\nedits: arrange\ntargets: subtree\n---\n整理する')
  const ids = targetIds('subtree', ['s_r'], o)
  const pr = buildPrompt(cmd, o, 'x.lean', '', ids)
  assert.match(pr, /書いた並びに置き換える/)
  assert.match(pr, /- s_r（対象の根）：題/)
  assert.doesNotMatch(pr, /- s_a（対象の根）/)
})

test('本文も変えてよい子の並び（ADR 0101）：今ある文の本文も替わる・同じなら案にならない・プロンプト', () => {
  const o: Outline = {
    header: 'import Leanings',
    rawAfter: {},
    sentences: [{ ...emptySentence('s_r', 'R を有限整域とする'), items: [{ kind: '•', id: 's_a' }] }, emptySentence('s_a', 'あ')],
  }
  const a = '```leanings-edits\nsentence s_r "R を [[new_1]] とする" • new_1\nsentence new_1 "有限整域" • s_a\nsentence new_1 ≝ fun n : Nat => n = n\n```'
  const es = parseEdits(a, ['text', 'arrange', 'formal'])
  assert.equal(es.length, 3)
  const o2 = applyEdits(o, realizeIds(o, es, () => 's_n'))
  assert.equal(o2.sentences[0].text, 'R を [[s_n]] とする')
  const n = o2.sentences.find((s) => s.id === 's_n')!
  assert.equal(n.formal, 'fun n : Nat => n = n')
  assert.deepEqual(n.items, [{ kind: '•', id: 's_a' }])
  assert.equal(editLabel(es[0], o), '本文と子の並び')
  // 新しい文の形式化は、その文と一緒に入れる
  const g = linkedGroups(o, es)
  assert.equal(g.get('formal:new_1'), g.get('arrange:new_1'))
  // 本文も子も同じなら案にならない。本文を変えてよくないときは本文を変えない
  assert.ok(unchanged(o, { kind: 'arrange', id: 's_r', text: 'R を有限整域とする', claimed: false, froms: [], items: o.sentences[0].items, retext: true }))
  assert.ok(!unchanged(o, { kind: 'arrange', id: 's_r', text: '別', claimed: false, froms: [], items: o.sentences[0].items, retext: true }))
  assert.equal(applyEdits(o, parseEdits(a, ['arrange'])).sentences[0].text, 'R を有限整域とする')
  const cmd = parseCommand('builtin:refactor', 'refactor', '---\noutput: edits\nedits: text, arrange, formal, proof\n---\n整える')
  const pr = buildPrompt(cmd, o, 'x.lean', '', ['s_r'])
  assert.match(pr, /今ある文の本文は書いたものに替わる/)
  assert.doesNotMatch(pr, /変えても入らない/)
})

test('並べて動かす（ADR 0041）：範囲の重なりと、頼んだ後に変わった文への案', async () => {
  const { rangesOverlap, staleKeys } = await import('./edits.ts')
  assert.ok(rangesOverlap(null, ['s_a']))
  assert.ok(rangesOverlap(['s_a', 's_b'], ['s_b']))
  assert.ok(!rangesOverlap(['s_a'], ['s_b']))
  const o = outline()
  const now = { ...o, sentences: o.sentences.map((s) => (s.id === 's_a' ? { ...s, text: '変えた' } : s)) }
  const es = [
    { kind: 'text' as const, id: 's_a', text: 'x' },
    { kind: 'text' as const, id: 's_b', text: 'y' },
    { kind: 'text' as const, id: 'new_1', text: 'z' },
  ]
  assert.deepEqual([...staleKeys(o, now, es)], ['text:s_a'])
})

test('実行中の範囲は書き換えられない（ADR 0042）', async () => {
  const { lockedChange } = await import('./store.ts')
  const o = outline()
  const locked = new Map([['s_b', '整理']])
  const edit = (f: (s: Outline['sentences'][number]) => Outline['sentences'][number]) => ({ ...o, sentences: o.sentences.map(f) })
  assert.equal(lockedChange(o, edit((s) => (s.id === 's_a' ? { ...s, text: '別' } : s)), locked), undefined)
  assert.equal(lockedChange(o, edit((s) => (s.id === 's_b' ? { ...s, text: '別' } : s)), locked), '整理')
  // 範囲の文を指す関係（親との関係）を変えても断る
  assert.equal(lockedChange(o, edit((s) => (s.id === 's_c' ? { ...s, items: [{ kind: '•', id: 's_b' }] } : s)), locked), '整理')
  assert.equal(lockedChange(o, edit((s) => s), new Map([['*', '全体']])), '全体')
  assert.equal(lockedChange(o, o, new Map([['*', '全体']])), undefined)
})

test('反証（ADR 0046）：`-` と `−` を読む', () => {
  assert.deepEqual(parseRelations('⊢ + s_a - s_b − s_c'), {
    claimed: true,
    froms: [],
    items: [
      { kind: '+', id: 's_a' },
      { kind: '-', id: 's_b' },
      { kind: '-', id: 's_c' },
    ],
  })
})

test('限定（ADR 0049）：`∖` と `\\` を読む', () => {
  assert.deepEqual(parseRelations('⊢ ∖ s_a \\ s_b'), {
    claimed: true,
    froms: [],
    items: [
      { kind: '∖', id: 's_a' },
      { kind: '∖', id: 's_b' },
    ],
  })
})

test('案の関係に、宣言した関係の子（⟨名前⟩ ID）を書ける（ADR 0077）', () => {
  assert.deepEqual(parseRelations('⇐ s_a ⟨stage⟩ s_1 ⟨stage⟩ s_2'), {
    claimed: false,
    froms: [['s_a']],
    items: [{ kind: '⟨stage⟩', id: 's_1' }, { kind: '⟨stage⟩', id: 's_2' }],
  })
})

test('移す先の候補を読む（ADR 0078）', async () => {
  const { parsePlaces } = await import('./commands.ts')
  const ps = parsePlaces('説明\n```leanings-place\ns_a → s_b 例だから\n- s_a -> s_c: 補足\ns_a → s_b 重複\n```\n')
  assert.deepEqual(ps, [
    { id: 's_a', dest: 's_b', reason: '例だから' },
    { id: 's_a', dest: 's_c', reason: '補足' },
  ])
})

test('移す先のコマンドには文書全体の木を ID つきで渡す（ADR 0078）', async () => {
  const { idTree } = await import('./commands.ts')
  const { emptySentence } = await import('./model.ts')
  const s = (id: string, extra = {}) => ({ ...emptySentence(id, id), ...extra })
  const o = { header: '', rawAfter: {}, sentences: [s('P', { froms: [['a']], items: [{ kind: '∋' as const, id: 'b' }] }), s('a'), s('b'), s('Q', { items: [{ kind: '•' as const, id: 'a' }] })] }
  assert.equal(idTree(o), 'P: P\n  ⇐ a: a\n  ∋ b: b\nQ: Q\n  • a: a ⋯')
  const cmd = parseCommand('x', 'place', '---\noutput: place\ntargets: sentence\n---\n手順')
  const p = buildPrompt(cmd, o, 'Main.lean', 'SOURCE', ['b'])
  assert.ok(p.includes('P: P') && !p.includes('SOURCE'))
})

test('output: html のプロンプトは、付ける先の文と今付いている HTML を渡し、文書も入れる（ADR 0092）', () => {
  const o: Outline = { header: '', rawAfter: {}, sentences: [{ ...emptySentence('s_a', 'デモ') }] }
  const cmd = parseCommand('x', 'demo', '---\noutput: html\ntargets: sentence\n---\n手順')
  assert.equal(cmd.error, undefined)
  const p = buildPrompt(cmd, o, 'Main.lean', 'SOURCE', ['s_a'], [], '<p>old</p>')
  assert.ok(p.includes('```html') && p.includes('<p>old</p>') && p.includes('SOURCE'))
  assert.ok(!buildPrompt(cmd, o, 'Main.lean', 'SOURCE', ['s_a']).includes('<p>old</p>'))
})

test('定義の文（ADR 0105）は主張にできない。命題の文はできる', async () => {
  const { store } = await import('./store.ts')
  const { update } = await import('./ops.ts')
  const o: Outline = { header: '', rawAfter: {}, sentences: [{ ...emptySentence('s_d', '有限整域'), formal: 'fun n : Nat => n = n' }, emptySentence('s_c', '主張')] }
  store.load(o, new Map(), new Set(['s_d']))
  let said = ''
  store.onRefuse = (m) => void (said = m)
  assert.equal(store.commit(update(store.outline, 's_d', (s) => void (s.claimed = true))), false)
  assert.match(said, /主張にできない/)
  assert.equal(store.commit(update(store.outline, 's_c', (s) => void (s.claimed = true))), true)
  store.onRefuse = null
})

test('Mathlib のモジュール追加提案（ADR 0113）：parseImports・commandKeys・buildPrompt・近い候補', () => {
  const ans = [
    '理由',
    '```leanings-edits',
    'import Mathlib.Data.Nat.Prime.Basic -- 素数',
    'import Leanings',
    'sentence s_a ≝ Nat.Prime 2',
    'import Mathlib.Data.Real.Basic',
    'import Mathlib.Data.Nat.Prime.Basic',
    'sentence s_b := by simp',
    '```',
  ].join('\n')
  assert.deepEqual(parseImports(ans), ['Mathlib.Data.Nat.Prime.Basic', 'Mathlib.Data.Real.Basic'])
  assert.deepEqual(parseEdits(ans, ['formal', 'proof']), [
    { kind: 'formal', id: 's_a', text: 'Nat.Prime 2' },
    { kind: 'proof', id: 's_b', text: 'by simp' },
  ])

  const src = 'import Mathlib.Data.Nat.Prime.Basic\nimport Leanings\n\nsentence s_a ≝ True\n'
  const keys = commandKeys(src)
  assert.equal(keys[0], 'import:Mathlib.Data.Nat.Prime.Basic')
  assert.equal(keys[1], 'other')
  assert.equal(describeError(keys, { line: 0, message: 'bad import' }), '- import Mathlib.Data.Nat.Prime.Basic：bad import')

  const o = outline()
  const formalCmd = parseCommand('b', 'f', '---\noutput: edits\n---\n形式化')
  const pNull = buildPrompt(formalCmd, o, 'D.lean', 'import Leanings', ['s_a'], [], undefined, null)
  assert.match(pNull, /標準ライブラリだけ/)
  assert.doesNotMatch(pNull, /import Mathlib\.</)

  const pEmpty = buildPrompt(formalCmd, o, 'D.lean', 'import Leanings', ['s_a'], [], undefined, [])
  assert.match(pEmpty, /まだ import している Mathlib のモジュールはない/)
  assert.match(pEmpty, /import Mathlib\.</)

  const pSome = buildPrompt(formalCmd, o, 'D.lean', 'import Mathlib.Data.Real.Basic\nimport Leanings', ['s_a'], [], undefined, ['Mathlib.Data.Real.Basic'])
  assert.match(pSome, /Mathlib\.Data\.Real\.Basic/)
  assert.match(pSome, /import Mathlib\.</)

  const textCmd = parseCommand('b', 't', '---\noutput: edits\nedits: text\n---\n本文')
  const pText = buildPrompt(textCmd, o, 'D.lean', 'import Mathlib.Data.Real.Basic\nimport Leanings', ['s_a'], [], undefined, ['Mathlib.Data.Real.Basic'])
  assert.doesNotMatch(pText, /import Mathlib\.</)

  const avail = [
    'Mathlib',
    'Mathlib.Data.Nat.Prime.Basic',
    'Mathlib.Data.Nat.Prime.Defs',
    'Mathlib.Data.Nat.Prime.Factorial',
    'Mathlib.Data.Real.Basic',
    'Mathlib.Analysis.SpecialFunctions.Pow.Real',
  ]
  const cands = suggestMathlibModules('Mathlib.Data.Nat.Prime', avail, 3)
  assert.deepEqual(cands.slice(0, 2), ['Mathlib.Data.Nat.Prime.Basic', 'Mathlib.Data.Nat.Prime.Defs'])
  assert.equal(suggestMathlibModules('Mathlib.Data.Real.Basic.Defs', avail, 1)[0], 'Mathlib.Data.Real.Basic')
})

test('コマンドのグループ化・上書き・対象の自動確定（ADR 0128）', () => {
  const b1 = parseCommand('builtin:a', 'a', '---\ntitle: A\ngroup: 形式化・証明\ntargets: subtree, sentence\n---\n手順A', true)
  const b2 = parseCommand('builtin:b', 'b', '---\ntitle: B\ngroup: 点検\ntargets: subtree\n---\n手順B', true)
  const bNoGroup = parseCommand('builtin:c', 'c', '---\ntitle: C\n---\n手順C', true)
  const wOverride = parseCommand('/ws/a.md', 'a', '---\ntitle: A改\ngroup: 形式化・証明\ntargets: subtree, sentence\n---\n手順A改', false)
  const wSameGroup = parseCommand('/ws/d.md', 'd', '---\ntitle: D\ngroup: 形式化・証明\n---\n手順D', false)
  const wNewGroup = parseCommand('/ws/e.md', 'e', '---\ntitle: E\ngroup: 翻訳\n---\n手順E', false)
  const wCustom = parseCommand('/ws/f.md', 'f', '---\ntitle: F\n---\n手順F', false)

  assert.equal(commandGroup(b1), '形式化・証明')
  assert.equal(commandGroup(bNoGroup), 'その他')
  assert.equal(commandGroup(wCustom), '自作')

  // 上書きは元の位置を保ち、新規の自作は後ろに入る
  const merged = mergeCommands([b1, b2], [wOverride, wSameGroup, wNewGroup, wCustom])
  assert.deepEqual(
    merged.map((c) => c.title),
    ['A改', 'B', 'D', 'E', 'F'],
  )

  // グループごとにまとめ、初出順を保つ（既存グループへの追加も合流する）
  const grouped = groupCommands(merged)
  assert.deepEqual(
    grouped.map((g) => [g.group, g.commands.map((c) => c.title)]),
    [
      ['形式化・証明', ['A改', 'D']],
      ['点検', ['B']],
      ['翻訳', ['E']],
      ['自作', ['F']],
    ],
  )

  // 対象の自動確定：単一ターゲット・子なし文・空カーソルは即実行、子がある文だけ選択
  const o: Outline = {
    header: '',
    rawAfter: {},
    sentences: [
      { ...emptySentence('s_parent', '親'), items: [{ kind: '•', id: 's_child' }] },
      emptySentence('s_child', '子'),
    ],
  }
  assert.deepEqual(resolveTargets(b2, ['s_parent'], o), { immediate: 'subtree' })
  assert.deepEqual(resolveTargets(b1, ['s_child'], o), { immediate: 'sentence' })
  assert.deepEqual(resolveTargets(b1, [], o), { immediate: 'sentence' })
  assert.deepEqual(resolveTargets(b1, ['s_parent'], o), {
    choices: [
      { target: 'subtree', ids: ['s_parent', 's_child'] },
      { target: 'sentence', ids: ['s_parent'] },
    ],
  })
})
