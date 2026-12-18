import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileUri, LeanClient, uriToPath, type LspTransport } from './lsp.ts'

function createMockLsp(options?: { failSend?: boolean }) {
  const listeners = new Map<string, ((payload: any) => void)[]>()
  const sent: any[] = []
  let startCount = 0
  let failSend = options?.failSend ?? false

  const emit = (event: string, payload: any) => {
    for (const fn of listeners.get(event) ?? []) fn(payload)
  }

  const transport: LspTransport = {
    async listen(event, handler) {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
    },
    async invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
      if (cmd === 'doc_root') return '/ws' as T
      if (cmd === 'lsp_start') {
        startCount++
        return '/ws' as T
      }
      if (cmd === 'lsp_send') {
        if (failSend) throw new Error('broken pipe')
        const m = JSON.parse(String(args?.message ?? '{}'))
        sent.push(m)
        if (m.method === 'initialize') {
          queueMicrotask(() => emit('lsp-message', JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} })))
        } else if (m.method === '$/lean/rpc/connect') {
          queueMicrotask(() => emit('lsp-message', JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'sess-1' } })))
        } else if (m.method === '$/lean/rpc/call') {
          queueMicrotask(() =>
            emit(
              'lsp-message',
              JSON.stringify({
                jsonrpc: '2.0',
                id: m.id,
                result:
                  m.params?.method === 'Leanings.evalSnippet'
                    ? { messages: [{ severity: 'info', text: `eval:${m.params?.params?.code ?? ''}` }] }
                    : { sentences: [], relations: [], problems: [] },
              }),
            ),
          )
        } else if (m.method === 'textDocument/completion') {
          queueMicrotask(() =>
            emit(
              'lsp-message',
              JSON.stringify({
                jsonrpc: '2.0',
                id: m.id,
                result: {
                  items: [
                    {
                      label: 'add_comm',
                      kind: 3,
                      detail: '∀ (n m : Nat), n + m = m + n',
                      documentation: { kind: 'markdown', value: 'Commutativity of addition' },
                    },
                  ],
                },
              }),
            ),
          )
        } else if (m.method === 'textDocument/definition') {
          queueMicrotask(() =>
            emit(
              'lsp-message',
              JSON.stringify({
                jsonrpc: '2.0',
                id: m.id,
                result: [
                  {
                    targetUri: fileUri('/ws/foo bar.lean'),
                    targetSelectionRange: { start: { line: 4, character: 2 }, end: { line: 4, character: 8 } },
                    targetRange: { start: { line: 4, character: 0 }, end: { line: 4, character: 20 } },
                  },
                ],
              }),
            ),
          )
        }
        return undefined as T
      }
      throw new Error(`unexpected cmd: ${cmd}`)
    },
  }

  const finishFile = (path: string, version: number) => {
    emit(
      'lsp-message',
      JSON.stringify({
        jsonrpc: '2.0',
        method: '$/lean/fileProgress',
        params: { textDocument: { uri: fileUri(path), version }, processing: [] },
      }),
    )
  }

  return {
    transport,
    sent,
    emit,
    finishFile,
    get startCount() {
      return startCount
    },
    setFailSend(v: boolean) {
      failSend = v
    },
  }
}

test('LRU 上限を超えると最も古いアイドルなファイルから閉じ、処理待ちのファイルは残す', async () => {
  const mock = createMockLsp()
  const client = new LeanClient({ maxOpenFiles: 2, transport: mock.transport })
  await client.start('/ws/a.lean')

  client.open('/ws/a.lean', 'a', 1)
  client.open('/ws/b.lean', 'b', 2)
  assert.equal(client.openCount(), 2)

  // a を touch して最新にする → c を開くと b が閉じる
  client.change('/ws/a.lean', 'a2', 3)
  client.open('/ws/c.lean', 'c', 4)
  assert.equal(client.isOpen('/ws/a.lean'), true)
  assert.equal(client.isOpen('/ws/b.lean'), false)
  assert.equal(client.isOpen('/ws/c.lean'), true)

  // a と c が両方処理待ちのあいだは d を開いても evict されない
  const waitA = client.waitDone('/ws/a.lean', 3)
  const waitC = client.waitDone('/ws/c.lean', 4)
  client.open('/ws/d.lean', 'd', 5)
  assert.equal(client.openCount(), 3)

  mock.finishFile('/ws/a.lean', 3)
  mock.finishFile('/ws/c.lean', 4)
  await Promise.all([waitA, waitC])

  // アイドルになった後に e を開くと上限の 2 件まで古いものから閉じる
  client.open('/ws/e.lean', 'e', 6)
  assert.equal(client.openCount(), 2)
  assert.equal(client.isOpen('/ws/d.lean'), true)
  assert.equal(client.isOpen('/ws/e.lean'), true)
  client.closeAll()
})

test('lsp-exit で待機中 Promise が reject され、次の start でサーバーが起動し直される', async () => {
  const mock = createMockLsp()
  const client = new LeanClient({ transport: mock.transport })
  let exited: number | null | undefined
  client.onExit = (code) => {
    exited = code
  }
  await client.start('/ws/a.lean')
  assert.equal(mock.startCount, 1)

  client.open('/ws/a.lean', 'a', 1)
  const pendingWait = client.waitDone('/ws/a.lean', 1)
  const pendingReq = client.request('custom/slow', {})

  mock.emit('lsp-exit', 137)
  assert.equal(exited, 137)
  await assert.rejects(pendingWait)
  await assert.rejects(pendingReq)
  assert.equal(client.openCount(), 0)

  // 次回の start() で自動再起動される
  await client.start('/ws/a.lean')
  assert.equal(mock.startCount, 2)
  client.closeAll()
})

test('lsp_send が失敗したら request が永遠に待たず reject される', async () => {
  const mock = createMockLsp()
  const client = new LeanClient({ transport: mock.transport })
  await client.start('/ws/a.lean')
  mock.setFailSend(true)
  await assert.rejects(client.request('textDocument/hover', {}), /broken pipe/)
  client.closeAll()
})

test('close で該当ファイルの waitDone が解放される', async () => {
  const mock = createMockLsp()
  const client = new LeanClient({ transport: mock.transport })
  await client.start('/ws/a.lean')
  client.open('/ws/a.lean', 'a', 1)
  const p = client.waitDone('/ws/a.lean', 1)
  client.close('/ws/a.lean')
  await assert.rejects(p)
})

test('completion・definition・uriToPath が LSP 応答を正規化して返す（ADR 0129）', async () => {
  assert.equal(uriToPath(fileUri('/ws/foo bar.lean')), '/ws/foo bar.lean')
  assert.equal(uriToPath('https://example.com/a'), null)

  const mock = createMockLsp()
  const client = new LeanClient({ transport: mock.transport })
  await client.start('/ws/a.lean')
  client.open('/ws/a.lean', 'a', 1)

  const items = await client.completion('/ws/a.lean', 0, 4)
  assert.equal(items.length, 1)
  assert.equal(items[0].label, 'add_comm')
  assert.equal(items[0].kind, 3)
  assert.equal(items[0].documentation, 'Commutativity of addition')

  const locs = await client.definition('/ws/a.lean', 0, 4)
  assert.equal(locs.length, 1)
  assert.equal(locs[0].path, '/ws/foo bar.lean')
  assert.deepEqual(locs[0].range.start, { line: 4, character: 2 })
  client.closeAll()
})

test('evalSnippet RPC が現在のファイルの環境上でコマンドを評価してメッセージを返す（ADR 0131）', async () => {
  const mock = createMockLsp()
  const client = new LeanClient({ transport: mock.transport })
  await client.start('/ws/a.lean')
  client.open('/ws/a.lean', 'a', 1)
  const res = await client.evalSnippet('/ws/a.lean', '#check Nat')
  assert.deepEqual(res, { messages: [{ severity: 'info', text: 'eval:#check Nat' }] })
  client.closeAll()
})

test('Windows パスの fileUri・uriToPath・診断 URI 照合（ADR 0132）', async () => {
  const win = 'C:\\Users\\demo\\my notes\\f_i.lean'
  assert.equal(fileUri(win), 'file:///C:/Users/demo/my%20notes/f_i.lean')
  assert.equal(uriToPath('file:///C:/Users/demo/my%20notes/f_i.lean'), win)
  assert.equal(uriToPath('file:///c%3A/Users/demo/my%20notes/f_i.lean'), 'c:\\Users\\demo\\my notes\\f_i.lean')

  const mock = createMockLsp()
  const diags: { path: string; n: number }[] = []
  const client = new LeanClient({ transport: mock.transport })
  client.onDiagnostics = (path, list) => diags.push({ path, n: list.length })
  await client.start(win)
  client.open(win, 'a', 1)
  // Lean LSP が小文字ドライブ・%3A で返してきても同じファイルに届く
  mock.emit(
    'lsp-message',
    JSON.stringify({
      jsonrpc: '2.0',
      method: 'textDocument/publishDiagnostics',
      params: {
        uri: 'file:///c%3A/Users/demo/my%20notes/f_i.lean',
        diagnostics: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, message: 'err' }],
      },
    }),
  )
  assert.deepEqual(diags, [{ path: win, n: 1 }])
  client.closeAll()
})
