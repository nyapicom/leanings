import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractHtml, frameDoc, VIEW_CSP } from './views.ts'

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
