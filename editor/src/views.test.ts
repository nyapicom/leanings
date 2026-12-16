import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractHtml, frameDoc, imageName, VIEW_CSP } from './views.ts'
import { store, type Attach } from './store.ts'

test('extractHtml：```html のブロックを取り出し、残りを返す', () => {
  const r = extractHtml('説明です\n\n```html\n<div>x</div>\n```\n\n以上')
  assert.deepEqual(r, { html: '<div>x</div>', rest: '説明です\n\n\n\n以上' })
})

test('extractHtml：答え全体が HTML の文書ならそれ、なければ null', () => {
  assert.equal(extractHtml('<!DOCTYPE html><html></html>')?.html, '<!DOCTYPE html><html></html>')
  assert.equal(extractHtml('作れなかった'), null)
})

test('frameDoc：head の頭に CSP を入れ、body の終わりに高さのスクリプトを足す', () => {
  const d = frameDoc('<!doctype html><html><head><title>t</title></head><body><p>a</p></body></html>')
  assert.ok(d.indexOf(VIEW_CSP) < d.indexOf('<title>'))
  assert.match(d, /leaningsViewHeight[\s\S]*<\/script><\/body><\/html>$/)
})

test('frameDoc：断片なら文書で包み、head がなければ html の直後に作る', () => {
  const d = frameDoc('<p>a</p>')
  assert.ok(d.startsWith('<!doctype html><html><head><meta charset="utf-8">'))
  assert.ok(d.includes('<body><p>a</p><script>'))
  assert.match(frameDoc('<html><body></body></html>'), /^<html><head><meta charset/)
})

test('imageName：付いている画像・一緒に付けるものと重ならないよう時刻をずらす', () => {
  const a = { images: { s_a: [{ name: 's_a-5.png' }] } }
  assert.equal(imageName('s_a', 'PNG', a, [], 5), 's_a-6.png')
  assert.equal(imageName('s_a', 'png', a, [{ name: 's_a-6.png' }], 5), 's_a-7.png')
})

test('付けもの：付ける・外すは取り消しの単位で、⌘Z・⇧⌘Z で戻り、そのたびに保存の知らせが来る（ADR 0109）', () => {
  const seen: [Attach, Attach][] = []
  store.load({ header: '', sentences: [], rawAfter: {} })
  store.onAttach = (p, n) => void seen.push([p, n])
  const empty: Attach = { views: {}, images: {} }
  store.loadAttach(empty)
  const one: Attach = { views: { s_a: '<p>x</p>' }, images: { s_a: [{ name: 's_a-1.png', url: 'data:image/png;base64,eA==' }] } }
  store.commitAttach(one)
  assert.equal(store.attach, one)
  store.undo()
  assert.equal(store.attach, empty)
  store.redo()
  assert.equal(store.attach, one)
  assert.deepEqual(seen.slice(1), [[empty, one], [one, empty], [empty, one]])
  store.onAttach = null
})
