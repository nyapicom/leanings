// Lean の言語サーバー（lake serve）との最小のやり取り。メッセージの中継は Rust 側（src-tauri）が行う。
import { lang, T } from './i18n/index.ts'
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

/** 言語サーバーに開いている1ファイルの状態 */
interface OpenFile {
  finished: Set<number>
  waiters: Map<number, () => void>
  sessionId: string | null
  keepAlive: number | undefined
}

/**
 * 言語サーバーとのやり取り。ワークスペースのファイルを並べて開ける（ADR 0063）。
 * ファイルはパスで指す
 */
export class LeanClient {
  private nextId = 1
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>()
  private files = new Map<string, OpenFile>()
  /** 診断が届いたとき（パスと診断） */
  onDiagnostics: (path: string, d: Diagnostic[]) => void = () => {}

  private listening = false
  /** いま動いている言語サーバーの Lake プロジェクトの根 */
  private root = ''

  /**
   * path の Lake プロジェクトの言語サーバーを動かす。別のプロジェクトなら起動し直す（開いていたファイルは閉じる）
   */
  async start(path: string): Promise<void> {
    if (!this.listening) {
      this.listening = true
      await listen<string>('lsp-message', (e) => this.onMessage(JSON.parse(e.payload)))
    }
    const root: string | null = await invoke('doc_root', { path })
    if (!root) throw T.lsp.notInLake(path)
    if (root === this.root) return
    for (const f of this.files.values()) clearInterval(f.keepAlive)
    this.files.clear()
    this.pending.clear()
    this.root = await invoke('lsp_start', { docPath: path })
    await this.request('initialize', { processId: null, rootUri: fileUri(this.root), capabilities: {} })
    this.notify('initialized', {})
  }

  /** 次の start で言語サーバーを起動し直させる（lakefile を書き換えたとき。ADR 0069） */
  restart() {
    this.root = ''
  }

  /** 開いているファイルをすべて閉じる */
  closeAll() {
    for (const p of [...this.files.keys()]) this.close(p)
  }

  isOpen(path: string): boolean {
    return this.files.has(path)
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

  private pathOf(uri: string): string | undefined {
    for (const p of this.files.keys()) if (fileUri(p) === uri) return p
    return undefined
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
    if (m.method === '$/lean/fileProgress') {
      const path = this.pathOf(m.params.textDocument.uri)
      const f = path && this.files.get(path)
      if (f && m.params.processing.length === 0) {
        const v = m.params.textDocument.version as number
        f.finished.add(v)
        f.waiters.get(v)?.()
        f.waiters.delete(v)
      }
    }
    if (m.method === 'textDocument/publishDiagnostics') {
      const path = this.pathOf(m.params.uri)
      if (path) this.onDiagnostics(path, m.params.diagnostics)
    }
  }

  /** ファイルを開く（開いていれば中身を差し替える） */
  open(path: string, text: string, version: number): void {
    if (this.files.has(path)) return this.change(path, text, version)
    this.files.set(path, { finished: new Set(), waiters: new Map(), sessionId: null, keepAlive: undefined })
    this.notify('textDocument/didOpen', { textDocument: { uri: fileUri(path), languageId: 'lean4', version, text } })
  }

  change(path: string, text: string, version: number): void {
    if (!this.files.has(path)) return this.open(path, text, version)
    this.notify('textDocument/didChange', {
      textDocument: { uri: fileUri(path), version },
      contentChanges: [{ text }],
    })
  }

  /** 閉じて開き直す（import 先が変わったとき。言語サーバーは開くときに Lake で import 先を作り直す） */
  reopen(path: string, text: string, version: number) {
    this.close(path)
    this.open(path, text, version)
  }

  close(path: string) {
    const f = this.files.get(path)
    if (!f) return
    clearInterval(f.keepAlive)
    this.files.delete(path)
    this.notify('textDocument/didClose', { textDocument: { uri: fileUri(path) } })
  }

  /** その版を最後まで確かめ終わるのを待つ */
  waitDone(path: string, version: number): Promise<void> {
    const f = this.files.get(path)
    if (!f || f.finished.has(version)) return Promise.resolve()
    return new Promise((resolve) => f.waiters.set(version, resolve))
  }

  private async connect(path: string, f: OpenFile) {
    const uri = fileUri(path)
    const r = await this.request('$/lean/rpc/connect', { uri })
    f.sessionId = r.sessionId
    clearInterval(f.keepAlive)
    f.keepAlive = window.setInterval(() => this.notify('$/lean/rpc/keepAlive', { uri, sessionId: f.sessionId }), 10000)
  }

  /** ファイルの文・矢印・問題点を受け取る（Leanings.getDoc） */
  async getDoc(path: string): Promise<DocJson> {
    const f = this.files.get(path)
    if (!f) throw T.lsp.notOpen(path)
    if (!f.sessionId) await this.connect(path, f)
    const call = () =>
      this.request('$/lean/rpc/call', {
        textDocument: { uri: fileUri(path) },
        position: { line: 0, character: 0 },
        sessionId: f.sessionId,
        method: 'Leanings.getDoc',
        params: { lang },
      })
    try {
      return await call()
    } catch (e: any) {
      // セッションが切れていたら繋ぎ直す
      if (e?.code === -32900) {
        await this.connect(path, f)
        return await call()
      }
      throw e
    }
  }
}
