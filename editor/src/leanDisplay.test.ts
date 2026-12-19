import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyEmptyProofEdit,
  applyGroupProofEdit,
  applyTryThisSuggestion,
  buildChipLabelMap,
  buildFormalMap,
  buildLabelMap,
  chipDisplayText,
  exactUnicode,
  extractHypPremises,
  findSentenceSourceLines,
  hypNameFor,
  lspCompletionKindToType,
  mapFilePosToLocal,
  mapFileRangeToLocal,
  mapLocalToFilePos,
  matchUnicodePrefix,
  parseTryThis,
  resolveLeanIdent,
  shouldExpandChipAtRanges,
  tokenizeLeanRefs,
} from './leanDisplay.ts'
import { emptySentence, type ExtraJson, type Outline } from './model.ts'

describe('leanDisplay', () => {
  const makeOutline = (): Outline => ({
    header: 'import Leanings',
    sentences: [
      emptySentence('s_123456', 'R は有限整域である'),
      emptySentence('s_abcdef', 'R は体である'),
      emptySentence('s_long01', 'これはとても長い命題のテキストなので途中で省略される'),
      emptySentence('s_empty0', ''),
    ],
    rawAfter: {},
  })

  it('s_ID と h_ID（仮定）の両方を本文に解決する', () => {
    const map = buildLabelMap(makeOutline())
    assert.equal(map.has('s_empty0'), false)

    const sRef = resolveLeanIdent('s_123456', map)
    assert.ok(sRef)
    assert.equal(sRef.isHyp, false)
    assert.equal(sRef.id, 's_123456')
    assert.equal(chipDisplayText(sRef), '[R は有限整域である]')

    const hShort = resolveLeanIdent('h_123456', map)
    assert.ok(hShort)
    assert.equal(hShort.isHyp, true)
    assert.equal(hShort.id, 's_123456')
    assert.equal(chipDisplayText(hShort), 'h:[R は有限整域である]')

    const hFull = resolveLeanIdent('h_s_abcdef', map)
    assert.ok(hFull)
    assert.equal(hFull.isHyp, true)
    assert.equal(hFull.id, 's_abcdef')
    assert.equal(chipDisplayText(hFull), 'h:[R は体である]')

    // 通常のローカル変数 h / h1 は置換しない
    assert.equal(resolveLeanIdent('h', map), null)
    assert.equal(resolveLeanIdent('h1', map), null)
    assert.equal(hypNameFor('s_123456'), 'h_123456')
  })

  it('tokenizeLeanRefs は文字列リテラルやドット直後を避けて識別子を切り出す', () => {
    const map = buildLabelMap(makeOutline())
    const code = 'fun h_123456 => Nat.s_123456 "s_abcdef" s_abcdef'
    const segs = tokenizeLeanRefs(code, map)
    const refs = segs.filter((s) => s.kind === 'ref')
    assert.deepEqual(
      refs.map((r) => ({ raw: r.raw, id: r.id, isHyp: r.isHyp })),
      [
        { raw: 'h_123456', id: 's_123456', isHyp: true },
        { raw: 's_abcdef', id: 's_abcdef', isHyp: false },
      ],
    )
  })

  it('Unicode 記法の完全一致と前方一致候補を返す', () => {
    assert.equal(exactUnicode('\\forall'), '∀')
    assert.equal(exactUnicode('\\to'), '→')
    assert.equal(exactUnicode('\\la'), '⟨')
    assert.equal(exactUnicode('\\unknown'), undefined)
    const cands = matchUnicodePrefix('\\for')
    assert.ok(cands.some((c) => c.abbr === '\\forall' && c.symbol === '∀'))
  })

  it('mapLocalToFilePos が形式化と複数行証明のカーソル位置をファイル位置へ正確に変換する', () => {
    const src = [
      'import Leanings',
      '',
      'sentence s_123456 ≝ ∀ x : Nat, x = x',
      'sentence s_abcdef ∷ Type',
      '',
      'sentence s_abcdef ⇐ s_123456 := by',
      '  intro h_123456',
      '  exact h_123456',
    ].join('\n')

    const formalEx: ExtraJson = {
      id: 's_123456',
      kind: 'formal',
      range: { start: { line: 2, character: 0 }, end: { line: 2, character: 36 } },
    }
    // `∀ x` の `x`（ローカル col 2）→ ファイル col 20 + 2 = 22
    const p1 = mapLocalToFilePos(src, formalEx, 0, 2)
    assert.deepEqual(p1, { line: 2, character: 22 })
    assert.equal(src.split('\n')[p1!.line][p1!.character], 'x')

    const declEx: ExtraJson = {
      id: 's_abcdef',
      kind: 'formal',
      range: { start: { line: 3, character: 0 }, end: { line: 3, character: 24 } },
    }
    // UI の `∷ Type` の `T`（ローカル col 2）
    const p2 = mapLocalToFilePos(src, declEx, 0, 2)
    assert.deepEqual(p2, { line: 3, character: 20 })
    assert.equal(src.split('\n')[p2!.line][p2!.character], 'T')

    const proofEx: ExtraJson = {
      id: 's_abcdef',
      kind: 'proof',
      premises: ['s_123456'],
      range: { start: { line: 5, character: 0 }, end: { line: 7, character: 16 } },
    }
    // ローカル 1 行目 `intro h_123456` の `h`（col 6）→ ファイル 6 行目 col 8（2スペース字下げ分）
    const p3 = mapLocalToFilePos(src, proofEx, 1, 6)
    assert.deepEqual(p3, { line: 6, character: 8 })
    assert.equal(src.split('\n')[p3!.line][p3!.character], 'h')
  })

  it('extractHypPremises・applyGroupProofEdit・applyEmptyProofEdit が h_ID 参照から前提を自動追加・昇格する（ADR 0123）', () => {
    const a = emptySentence('s_111111', '前提A')
    a.formal = 'Prop'
    const b = emptySentence('s_222222', '前提B')
    b.formal = '1 = 1'
    const def = emptySentence('s_333333', '定義D')
    def.formal = '∷ Type'
    const unformal = emptySentence('s_444444', '未形式化')
    const c = emptySentence('s_999999', '結論C')
    c.formal = '1 = 1'
    c.froms = [['s_111111']]
    const o: Outline = { header: 'import Leanings', sentences: [a, b, def, unformal, c], rawAfter: {} }
    const defs = new Set(['s_333333'])

    // 定義・未形式化・自分自身・文字列内は抽出しない
    assert.deepEqual(
      extractHypPremises('fun h_111111 h_222222 h_333333 h_444444 h_999999 => "h_222222"', o, 's_999999', defs),
      ['s_111111', 's_222222'],
    )

    // 既存の組に h_222222 を書くと s_222222 が自動追加され、proofs のキーも移る
    const target: typeof c = structuredClone(c)
    const r1 = applyGroupProofEdit(target, 0, 'fun h_111111 h_222222 => h_222222', o, defs)
    assert.deepEqual(r1.added, ['s_222222'])
    assert.deepEqual(target.froms[0], ['s_111111', 's_222222'])
    assert.equal(target.proofs['s_111111'], undefined)
    assert.equal(target.proofs['s_111111 s_222222'], 'fun h_111111 h_222222 => h_222222')

    // 前提 0 個の証明欄に h_222222 を書くと新しい組へ自動昇格する
    const target2: typeof c = structuredClone(c)
    target2.froms = []
    const r2 = applyEmptyProofEdit(target2, 'fun h_222222 => h_222222', o, defs)
    assert.equal(r2.groupIndex, 0)
    assert.equal(target2.proof, null)
    assert.deepEqual(target2.froms, [['s_222222']])
    assert.equal(target2.proofs['s_222222'], 'fun h_222222 => h_222222')
  })

  it('mapFilePosToLocal・mapFileRangeToLocal がファイル範囲をローカルオフセットへ逆変換する（ADR 0129）', () => {
    const src = [
      'import Leanings',
      '',
      'sentence s_123456 ≝ ∀ x : Nat, x = x',
      'sentence s_abcdef ∷ Type',
      '',
      'sentence s_abcdef ⇐ s_123456 := by',
      '  intro h_123456',
      '  exact? ',
    ].join('\n')

    const formalEx: ExtraJson = {
      id: 's_123456',
      kind: 'formal',
      range: { start: { line: 2, character: 0 }, end: { line: 2, character: 36 } },
    }
    const localFormal = '∀ x : Nat, x = x'
    // `Nat`（ファイル col 26..29）→ ローカル offset 6..9
    const r1 = mapFileRangeToLocal(src, formalEx, localFormal, {
      start: { line: 2, character: 26 },
      end: { line: 2, character: 29 },
    })
    assert.deepEqual(r1, { from: 6, to: 9 })
    assert.equal(localFormal.slice(r1!.from, r1!.to), 'Nat')

    const proofEx: ExtraJson = {
      id: 's_abcdef',
      kind: 'proof',
      premises: ['s_123456'],
      range: { start: { line: 5, character: 0 }, end: { line: 7, character: 9 } },
    }
    const localProof = 'by\nintro h_123456\nexact? '
    // 2 行目（ファイル 7 行目）`exact?`（col 2..8）
    const p = mapFilePosToLocal(src, proofEx, 7, 2)
    assert.deepEqual(p, { line: 2, character: 0 })
    const r2 = mapFileRangeToLocal(src, proofEx, localProof, {
      start: { line: 7, character: 2 },
      end: { line: 7, character: 8 },
    })
    assert.ok(r2)
    assert.equal(localProof.slice(r2!.from, r2!.to), 'exact?')
  })

  it('parseTryThis と applyTryThisSuggestion が Lean 4 の提案を解析・適用する（ADR 0129）', () => {
    // 1 行形式と [apply] 付き
    assert.deepEqual(parseTryThis('Try this: exact h_123456'), [
      { replacement: 'exact h_123456', label: 'exact h_123456' },
    ])
    assert.deepEqual(parseTryThis('Try this:\n  [apply] simp only [Nat.add_zero]'), [
      { replacement: 'simp only [Nat.add_zero]', label: 'simp only [Nat.add_zero]' },
    ])
    // 複数行形式
    const multi = parseTryThis('Try this:\n  intro x\n  exact x\n')
    assert.deepEqual(multi, [{ replacement: 'intro x\nexact x', label: 'intro x …' }])
    // 無関係なメッセージ
    assert.deepEqual(parseTryThis('unsolved goals'), [])

    // 適用時に行インデントを保つ
    const proof = 'by\n  have h := by\n    exact?\n  exact h'
    const from = proof.indexOf('exact?')
    const next = applyTryThisSuggestion(proof, { from, to: from + 'exact?'.length }, 'intro x\nexact x')
    assert.equal(next, 'by\n  have h := by\n    intro x\n    exact x\n  exact h')

    assert.equal(lspCompletionKindToType(3), 'function')
    assert.equal(lspCompletionKindToType(2), 'method')
    assert.equal(lspCompletionKindToType(6), 'variable')
  })

  it('宣言ブロック（block: true）のローカル位置とファイル位置を正確に往復変換する（ADR 0130）', () => {
    const fileSource = [
      'import Leanings',
      '',
      'sentence s_person ⦃',
      '  structure Person where',
      '    age : Nat',
      '⦄',
    ].join('\n')
    const extra = {
      id: 's_person',
      kind: 'formal' as const,
      block: true,
      range: { start: { line: 2, character: 0 }, end: { line: 5, character: 1 } },
    }
    const localText = 'structure Person where\n  age : Nat'
    // local (0, 10) -> 'Person' on line 3 char 12
    assert.deepEqual(mapLocalToFilePos(fileSource, extra, 0, 10), { line: 3, character: 12 })
    // local (1, 2) -> 'age' on line 4 char 4
    assert.deepEqual(mapLocalToFilePos(fileSource, extra, 1, 2), { line: 4, character: 4 })
    // reverse
    assert.deepEqual(mapFilePosToLocal(fileSource, extra, 3, 12), { line: 0, character: 10 })
    assert.deepEqual(mapFilePosToLocal(fileSource, extra, 4, 4), { line: 1, character: 2 })
    // range mapping for `Nat` on line 4 chars 10..13
    const r = mapFileRangeToLocal(fileSource, extra, localText, {
      start: { line: 4, character: 10 },
      end: { line: 4, character: 13 },
    })
    assert.ok(r)
    assert.equal(localText.slice(r!.from, r!.to), 'Nat')
  })

  it('関係証明（rel_proof）のローカル位置とファイル位置を往復変換する（ADR 0131）', () => {
    const fileSource = ['sentence s_p - s_c := by', '  intro h', '  exact h'].join('\n')
    const extra = {
      id: 's_p',
      kind: 'rel_proof' as const,
      relKind: '-',
      child: 's_c',
      range: { start: { line: 0, character: 0 }, end: { line: 2, character: 9 } },
    }
    assert.deepEqual(mapLocalToFilePos(fileSource, extra, 0, 0), { line: 0, character: 22 })
    assert.deepEqual(mapLocalToFilePos(fileSource, extra, 1, 2), { line: 1, character: 4 })
    assert.deepEqual(mapFilePosToLocal(fileSource, extra, 0, 22), { line: 0, character: 0 })
    assert.deepEqual(mapFilePosToLocal(fileSource, extra, 2, 4), { line: 2, character: 2 })
  })

  it('buildChipLabelMap は先頭が衝突する文を自動で伸ばして見分けやすくする（ADR 0134）', () => {
    const map = new Map<string, string>([
      ['s_1', 'ある関数 f が連続ならば有界である'],
      ['s_2', 'ある関数 f が連続ならば可積分である'],
      ['s_3', '一意な文なので 16 文字で省略されて問題ない長い文章'],
    ])
    const chips = buildChipLabelMap(map, 10, 28)
    assert.notEqual(chips.get('s_1'), chips.get('s_2'))
    assert.ok(chips.get('s_1')!.includes('有界'))
    assert.ok(chips.get('s_2')!.includes('可積分'))
    assert.equal(chips.get('s_3'), '一意な文なので 16…')
  })

  it('buildFormalMap・shouldExpandChipAtRanges・findSentenceSourceLines が正しく動く（ADR 0134）', () => {
    const o = makeOutline()
    o.sentences[0].formal = '  ∀ x, x = x  '
    const fm = buildFormalMap(o)
    assert.equal(fm.get('s_123456'), '∀ x, x = x')
    assert.equal(fm.has('s_abcdef'), false)

    // 境界接触（from / to）では展開せず、内部進入・選択重複のときだけ展開する
    const seg = { from: 4, to: 12 }
    assert.equal(shouldExpandChipAtRanges(seg, [{ from: 4, to: 4, empty: true }]), false)
    assert.equal(shouldExpandChipAtRanges(seg, [{ from: 12, to: 12, empty: true }]), false)
    assert.equal(shouldExpandChipAtRanges(seg, [{ from: 5, to: 5, empty: true }]), true)
    assert.equal(shouldExpandChipAtRanges(seg, [{ from: 11, to: 11, empty: true }]), true)
    assert.equal(shouldExpandChipAtRanges(seg, [{ from: 2, to: 6, empty: false }]), true)
    assert.equal(shouldExpandChipAtRanges(seg, [{ from: 0, to: 4, empty: false }]), false)
    assert.equal(shouldExpandChipAtRanges(seg, [{ from: 12, to: 15, empty: false }]), false)

    // 正本ソースから文に属する全行（宣言ブロック・複数行証明含む）を特定する
    const src = [
      'import Leanings',
      '',
      'sentence s_a "文A"',
      'sentence s_a ⦃',
      '  structure s_a where',
      '    x : Nat',
      '⦄',
      'sentence s_b "文B"',
      'sentence s_a ⇐ s_b := by',
      '  intro h_b',
      '  exact h_b',
    ].join('\n')
    const lines = findSentenceSourceLines(src, 's_a')
    assert.deepEqual([...lines].sort((a, b) => a - b), [2, 3, 4, 5, 6, 8, 9, 10])
  })
})
