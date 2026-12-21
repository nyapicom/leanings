import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { emptySentence, outlineFromLean, outlineToLean, sentenceCommand, type DocJson } from './model.ts'
import { applyEdits, parseEdits } from './edits.ts'
import { parseSingleUrl, setCachedUrlMeta, urlHost } from './urls.ts'

describe('urls', () => {
  it('parseSingleUrl は単一の http/https URL だけを受け入れる', () => {
    assert.equal(parseSingleUrl('https://lean-lang.org/'), 'https://lean-lang.org/')
    assert.equal(parseSingleUrl('  http://example.com/a?x=1#top  '), 'http://example.com/a?x=1#top')
    assert.equal(parseSingleUrl('https://example.com/a b'), null)
    assert.equal(parseSingleUrl('https://example.com\nhttps://example.org'), null)
    assert.equal(parseSingleUrl('file:///etc/passwd'), null)
    assert.equal(parseSingleUrl('not a url'), null)
    assert.equal(parseSingleUrl(''), null)
  })

  it('urlHost は先頭の www. を除いたホスト名を返す', () => {
    assert.equal(urlHost('https://www.arxiv.org/abs/2401.00001'), 'arxiv.org')
    assert.equal(urlHost('https://lean-lang.org/documentation/'), 'lean-lang.org')
  })

  it('model の sentenceCommand と outlineFromLean が ↗ URL を往復する（ADR 0137）', () => {
    const s = { ...emptySentence('s_u1', 'Lean 4'), url: 'https://lean-lang.org/', claimed: true }
    assert.equal(sentenceCommand(s), 'sentence s_u1 "Lean 4" ↗ "https://lean-lang.org/" ⊢')
    const src = outlineToLean({ header: 'import Leanings', sentences: [s], rawAfter: {} })
    assert.match(src, /sentence s_u1 "Lean 4" ↗ "https:\/\/lean-lang\.org\/" ⊢/)
    const line = src.split('\n').findIndex((l) => l.startsWith('sentence s_u1'))
    const doc: DocJson = {
      sentences: [
        {
          id: 's_u1',
          text: 'Lean 4',
          url: 'https://lean-lang.org/',
          claimed: true,
          froms: [],
          items: [],
          formal: null,
          proofs: [],
          range: { start: { line, character: 0 }, end: { line, character: src.split('\n')[line].length } },
        },
      ],
      arrows: [],
      problems: [],
      extra: [],
    }
    const back = outlineFromLean(src, doc)
    assert.equal(back.sentences[0].url, 'https://lean-lang.org/')
    assert.equal(outlineToLean(back), src)
  })

  it('parseEdits・applyEdits が ↗ URL を読み取り、既存文の URL も保つ', () => {
    const base = {
      header: 'import Leanings',
      sentences: [
        { ...emptySentence('s_a', '元のタイトル'), url: 'https://example.com/a', items: [] },
      ],
      rawAfter: {},
    }
    const answer = [
      '```leanings-edits',
      'sentence s_a "書き換えたタイトル" • new_1',
      'sentence new_1 "新しい出典" ↗ "https://example.com/b"',
      '```',
    ].join('\n')
    const edits = parseEdits(answer, ['text', 'children'])
    assert.equal(edits.length, 2)
    const next = applyEdits(base, edits)
    assert.equal(next.sentences[0].text, '書き換えたタイトル')
    assert.equal(next.sentences[0].url, 'https://example.com/a')
    assert.equal(next.sentences[1].url, 'https://example.com/b')
  })

  it('空のメタデータは localStorage へ永続化しない', () => {
    const store = new Map<string, string>()
    const prev = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v)
        },
        removeItem: (k: string) => {
          store.delete(k)
        },
      },
    })
    try {
      setCachedUrlMeta({ url: 'https://www.youtube.com/watch?v=empty', title: null, description: null, siteName: null })
      setCachedUrlMeta({ url: 'https://www.youtube.com/watch?v=ok', title: 'Sample', description: null, siteName: 'YouTube' })
      const saved = JSON.parse(store.get('leanings:urlMeta') ?? '{}') as Record<string, unknown>
      assert.equal('https://www.youtube.com/watch?v=empty' in saved, false)
      assert.equal('https://www.youtube.com/watch?v=ok' in saved, true)
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prev })
    }
  })
})
