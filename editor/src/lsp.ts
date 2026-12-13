// Lean の言語サーバー（lake serve）との最小のやり取り。メッセージの中継は Rust 側（src-tauri）が行う。
import { T } from './i18n/index.ts'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { DocJson } from './model'

export interface Diagnostic {
  range: { start: { line: number; character: number }; end: { line: number; character: number } }
  severity?: number // 1: エラー, 2: 警告, 3: 情報
  message: string
}

type Msg = { id?: number | string; method?: string; params?: any; result?: any; error?: any }

export function fileUri(path: string): string {
  return 'file://' + path.split('/').map(encodeURIComponent).join('/')
}

export class LeanClient {
  private nextId = 1
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>()
  private doneVersions = new Map<number, () => void>()
  private finished = new Set<number>()
  private sessionId: string | null = null
  private keepAlive: number | undefined
  uri = ''
  onDiagnostics: (d: Diagnostic[]) => void = () => {}

  private listening = false
  /** いま動いている言語サーバーの Lake プロジェクトの根 */
  private root = ''

  /**
   * 文書を開く。別の Lake プロジェクトの文書なら言語サーバーを起動し直す。
   * 同じプロジェクトなら、前の文書を閉じて開き直すだけ
   */
  async openDoc(docPath: string, text: string, version: number): Promise<void> {
    if (!this.listening) {
      this.listening = true
      await listen<string>('lsp-message', (e) => this.onMessage(JSON.parse(e.payload)))
    }
    const root: string | null = await invoke('doc_root', { path: docPath })
    if (!root) throw T.lsp.notInLake(docPath)
    clearInterval(this.keepAlive)
    this.sessionId = null
    if (root !== this.root) {
      this.pending.clear()
      this.root = await invoke('lsp_start', { docPath })
      await this.request('initialize', { processId: null, rootUri: fileUri(this.root), capabilities: {} })
      this.notify('initialized', {})
    } else if (this.uri) {
      this.notify('textDocument/didClose', { textDocument: { uri: this.uri } })
    }
    this.uri = fileUri(docPath)
    this.open(text, version)
  }

  private send(m: object) {
    return invoke('lsp_send', { message: JSON.stringify({ jsonrpc: '2.0', ...m }) })
  }

  request(method: string, params: unknown): Promise<any> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.send({ id, method, params })
    })
  }

  notify(method: string, params: unknown) {
    this.send({ method, params })
  }

  private onMessage(m: Msg) {
    if (m.id !== undefined && m.method === undefined) {
      const p = this.pending.get(m.id as number)
      if (!p) return
      this.pending.delete(m.id as number)
      if (m.error) p.reject(m.error)
      else p.resolve(m.result)
      return
    }
    if (m.id !== undefined && m.method) {
      // サーバーからの要求（client/registerCapability など）には空で応える
      this.send({ id: m.id, result: null })
      return
    }
    if (m.method === '$/lean/fileProgress' && m.params.textDocument.uri === this.uri) {
      if (m.params.processing.length === 0) {
        const v = m.params.textDocument.version as number
        this.finished.add(v)
        this.doneVersions.get(v)?.()
        this.doneVersions.delete(v)
      }
    }
    if (m.method === 'textDocument/publishDiagnostics' && m.params.uri === this.uri) {
      this.onDiagnostics(m.params.diagnostics)
    }
  }

  open(text: string, version: number) {
    this.notify('textDocument/didOpen', { textDocument: { uri: this.uri, languageId: 'lean4', version, text } })
  }

  change(text: string, version: number) {
    this.notify('textDocument/didChange', {
      textDocument: { uri: this.uri, version },
      contentChanges: [{ text }],
    })
  }

  /** その版を最後まで確かめ終わるのを待つ */
  waitDone(version: number): Promise<void> {
    if (this.finished.has(version)) return Promise.resolve()
    return new Promise((resolve) => this.doneVersions.set(version, resolve))
  }

  private async connect() {
    const r = await this.request('$/lean/rpc/connect', { uri: this.uri })
    this.sessionId = r.sessionId
    clearInterval(this.keepAlive)
    this.keepAlive = window.setInterval(
      () => this.notify('$/lean/rpc/keepAlive', { uri: this.uri, sessionId: this.sessionId }),
      10000,
    )
  }

  /** 文の木・矢印・問題点を受け取る（Leanings.getDoc） */
  async getDoc(): Promise<DocJson> {
    if (!this.sessionId) await this.connect()
    const call = () =>
      this.request('$/lean/rpc/call', {
        textDocument: { uri: this.uri },
        position: { line: 0, character: 0 },
        sessionId: this.sessionId,
        method: 'Leanings.getDoc',
        params: {},
      })
    try {
      return await call()
    } catch (e: any) {
      // セッションが切れていたら繋ぎ直す
      if (e?.code === -32900) {
        await this.connect()
        return await call()
      }
      throw e
    }
  }
}
