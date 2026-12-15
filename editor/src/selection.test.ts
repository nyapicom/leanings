import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dropUnshown } from './editor/selection.ts'
import { store } from './store.ts'
import { emptySentence, type Sentence } from './model.ts'
import { removeRel } from './ops.ts'
const s = (id: string, extra: Partial<Sentence> = {}): Sentence => ({ ...emptySentence(id, id), ...extra })
test('⌘X で外した文は、残る文の形式化・証明が使っていれば消さない（ADR 0087）', () => {
  let o = { header: '', rawAfter: {}, sentences: [s('P', { items: [{ kind: '•', id: 'L' }, { kind: '•', id: 'D' }] }), s('L'), s('D')] }
  store.refs = new Map([['D', ['L']]])
  o = removeRel(o, 'P', { kind: '•' } as any, 'L')
  assert.deepEqual(dropUnshown(o, new Set(['L']), []).sentences.map((x) => x.id), ['P', 'L', 'D'])
  store.refs = new Map()
  assert.deepEqual(dropUnshown(o, new Set(['L']), []).sentences.map((x) => x.id), ['P', 'D'])
})
