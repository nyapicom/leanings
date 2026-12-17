import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildLabelMap,
  chipDisplayText,
  exactUnicode,
  hypNameFor,
  mapLocalToFilePos,
  matchUnicodePrefix,
  resolveLeanIdent,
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
})
