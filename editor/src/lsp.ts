// Lean の言語サーバー（lake serve）との最小のやり取り。メッセージの中継は Rust 側（src-tauri）が行う。
import { lang, T } from './i18n/index.ts'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { DocJson } from './model.ts'
import { samePath } from './util.ts'

export interface LspRange {
  start: { line: number; character: number }
  end: { line: number; character: number }
}

export interface Diagnostic {
  range: LspRange
  severity?: number // 1: エラー, 2: 警告, 3: 情報, 4: ヒント
  message: string
}

export interface LspCompletionItem {
  label: string
  kind?: number
  detail?: string
  documentation?: string
  insertText?: string
  textEdit?: { range: LspRange; newText: string }
  sortText?: string
}

export interface EvalMessage {
  severity: 'info' | 'warning' | 'error'
  text: string
}

export interface EvalResult {
  messages: EvalMessage[]
}

export interface LspLocation {
  uri: string
  path: string | null
  range: LspRange
}

type Msg = { id?: number | string; method?: string; params?: any; result?: any; error?: any }

export function fileUri(path: string): string {
  const norm = path.replace(/\\/g, '/')
  if (/^[A-Za-z]:\//.test(norm)) {
    const [drive, ...rest] = norm.split('/')
    return 'file:///' + drive + '/' + rest.map(encodeURIComponent).join('/')
  }
  return 'file://' + norm.split('/').map(encodeURIComponent).join('/')
}

export function uriToPath(uri: string): string | null {
  if (!uri.startsWith('file://')) return null
  try {
    const decoded = uri
      .slice('file://'.length)
      .split('/')
      .map(decodeURIComponent)
      .join('/')
    if (/^\/[A-Za-z]:\//.test(decoded)) {
      return decoded.slice(1).replace(/\//g, '\\')
    }
    return decoded
  } catch {
    return null
  }
}

/** 言語サーバーに同時に開いておくファイルの上限（LRU で古いアイドルなファイルから閉じる） */
export const DEFAULT_MAX_OPEN_FILES = 16
/** 1ファイルあたり保持する完了済み版の履歴上限 */
const MAX_FINISHED_VERSIONS = 32

/** 言語サーバーに開いている1ファイルの状態 */
interface OpenFile {
  finished: Set<number>
  waiters: Map<number, { resolve: () => void; reject: (e: unknown) => void }>
  busy: number
  sessionId: string | null
  keepAlive: ReturnType<typeof setInterval> | undefined
}

/** Tauri との通信を差し替えられる口（単体テスト用） */
export interface LspTransport {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>
  listen: <T = unknown>(event: string, handler: (payload: T) => void) => Promise<unknown>
}

const defaultTransport: LspTransport = {
  invoke: (cmd, args) => invoke(cmd, args),
  listen: (event, handler) => listen(event, (e) => handler(e.payload as never)),
}

/**
 * 言語サーバーとのやり取り。ワークスペースのファイルを並べて開ける（ADR 0063）。
 * 開き続けるファイル数は maxOpenFiles に抑え、超えたら最も古いアイドルなファイルから閉じる。
 * ファイルはパスで指す
 */
export class LeanClient {
  private nextId = 1
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>()
  /** 挿入順をそのまま LRU 順（末尾が最新）として使う */
  private files = new Map<string, OpenFile>()
  private readonly maxOpenFiles: number
  private readonly transport: LspTransport
  /** 診断が届いたとき（パスと診断） */
  onDiagnostics: (path: string, d: Diagnostic[]) => void = () => {}
  /** 言語サーバーが予期せず終了したとき */
  onExit: (code: number | null) => void = () => {}

  private listening = false
  /** いま動いている言語サーバーの Lake プロジェクトの根 */
  private root = ''

  constructor(options?: { maxOpenFiles?: number; transport?: LspTransport }) {
    this.maxOpenFiles = Math.max(1, options?.maxOpenFiles ?? DEFAULT_MAX_OPEN_FILES)
    this.transport = options?.transport ?? defaultTransport
  }

  /**
   * path の Lake プロジェクトの言語サーバーを動かす。別のプロジェクトなら起動し直す（開いていたファイルは閉じる）
   */
  async start(path: string): Promise<void> {
    if (!this.listening) {
      this.listening = true
      await this.transport.listen<string>('lsp-message', (payload) => this.onMessage(JSON.parse(payload)))
      await this.transport.listen<number | null>('lsp-exit', (code) => this.handleExit(code))
    }
    const root = await this.transport.invoke<string | null>('doc_root', { path })
    if (!root) throw T.lsp.notInLake(path)
    if (root === this.root) return
    this.resetState(T.lsp.closed)
    this.root = await this.transport.invoke<string>('lsp_start', { docPath: path })
    await this.request('initialize', {
      processId: null,
      rootUri: fileUri(this.root),
      capabilities: {
        textDocument: {
          completion: { completionItem: { snippetSupport: false } },
        },
      },
    })
    this.notify('initialized', {})
  }

  private handleExit(code: number | null) {
    this.root = ''
    this.resetState(T.lsp.exited)
    this.onExit(code)
  }

  private resetState(reason: string) {
    for (const f of this.files.values()) {
      clearInterval(f.keepAlive)
      for (const w of f.waiters.values()) w.reject(reason)
      f.waiters.clear()
    }
    this.files.clear()
    for (const p of this.pending.values()) p.reject(reason)
    this.pending.clear()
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

  /** 現在言語サーバーに開いているファイル数 */
  openCount(): number {
    return this.files.size
  }

  /** path を LRU の末尾（最新）へ移す */
  private touch(path: string): OpenFile | undefined {
    const f = this.files.get(path)
    if (!f) return undefined
    this.files.delete(path)
    this.files.set(path, f)
    return f
  }

  /** 開いているファイルが上限を超えていたら、古いアイドルなファイルから閉じる */
  private evictIfNeeded(keep?: string) {
    if (this.files.size <= this.maxOpenFiles) return
    for (const [p, f] of [...this.files.entries()]) {
      if (this.files.size <= this.maxOpenFiles) break
      if (p === keep || f.waiters.size > 0 || f.busy > 0) continue
      this.close(p)
    }
  }

  private send(m: object): Promise<unknown> {
    return this.transport.invoke('lsp_send', { message: JSON.stringify({ jsonrpc: '2.0', ...m }) })
  }

  request(method: string, params: unknown): Promise<any> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.send({ id, method, params }).catch((e) => {
        if (!this.pending.delete(id)) return
        reject(e)
      })
    })
  }

  notify(method: string, params: unknown) {
    void this.send({ method, params }).catch(() => {})
  }

  private pathOf(uri: string): string | undefined {
    for (const p of this.files.keys()) if (fileUri(p) === uri) return p
    const target = uriToPath(uri)
    if (target) {
      for (const p of this.files.keys()) if (samePath(p, target)) return p
    }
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
      void this.send({ id: m.id, result: null }).catch(() => {})
      return
    }
    if (m.method === '$/lean/fileProgress') {
      const path = this.pathOf(m.params.textDocument.uri)
      const f = path && this.files.get(path)
      if (f && m.params.processing.length === 0) {
        const v = m.params.textDocument.version as number
        f.finished.add(v)
        if (f.finished.size > MAX_FINISHED_VERSIONS) {
          const oldest = f.finished.values().next().value
          if (oldest !== undefined) f.finished.delete(oldest)
        }
        f.waiters.get(v)?.resolve()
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
    this.files.set(path, { finished: new Set(), waiters: new Map(), busy: 0, sessionId: null, keepAlive: undefined })
    this.notify('textDocument/didOpen', { textDocument: { uri: fileUri(path), languageId: 'lean4', version, text } })
    this.evictIfNeeded(path)
  }

  change(path: string, text: string, version: number): void {
    if (!this.files.has(path)) return this.open(path, text, version)
    this.touch(path)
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
    for (const w of f.waiters.values()) w.reject(T.lsp.closed)
    f.waiters.clear()
    this.notify('textDocument/didClose', { textDocument: { uri: fileUri(path) } })
  }

  /** その版を最後まで確かめ終わるのを待つ */
  waitDone(path: string, version: number): Promise<void> {
    const f = this.files.get(path)
    if (!f || f.finished.has(version)) return Promise.resolve()
    return new Promise((resolve, reject) => f.waiters.set(version, { resolve, reject }))
  }

  private async connect(path: string, f: OpenFile) {
    const uri = fileUri(path)
    const r = await this.request('$/lean/rpc/connect', { uri })
    if (this.files.get(path) !== f) return
    f.sessionId = r.sessionId
    clearInterval(f.keepAlive)
    f.keepAlive = setInterval(() => this.notify('$/lean/rpc/keepAlive', { uri, sessionId: f.sessionId }), 10000)
  }

  /** ファイルの文・矢印・問題点を受け取る（Leanings.getDoc） */
  async getDoc(path: string): Promise<DocJson> {
    const f = this.touch(path)
    if (!f) throw T.lsp.notOpen(path)
    f.busy++
    try {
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
      } finally {
      f.busy--
      this.evictIfNeeded(path)
    }
  }

  /** 正本を変更せず、現在のファイルの環境上で #eval / #check / #print axioms 等を実行する（Leanings.evalSnippet。ADR 0131） */
  async evalSnippet(path: string, code: string): Promise<EvalResult> {
    const f = this.touch(path)
    if (!f) throw T.lsp.notOpen(path)
    f.busy++
    try {
      if (!f.sessionId) await this.connect(path, f)
      const call = () =>
        this.request('$/lean/rpc/call', {
          textDocument: { uri: fileUri(path) },
          position: { line: 0, character: 0 },
          sessionId: f.sessionId,
          method: 'Leanings.evalSnippet',
          params: { code, lang },
        })
      try {
        return await call()
      } catch (e: any) {
        if (e?.code === -32900) {
          await this.connect(path, f)
          return await call()
        }
        throw e
      }
    } finally {
      f.busy--
      this.evictIfNeeded(path)
    }
  }

  /** カーソル位置の Tactic ゴール状態（`$/lean/plainGoal`。ADR 0122） */
  async plainGoal(path: string, line: number, character: number): Promise<string[] | null> {
    const f = this.touch(path)
    if (!f) return null
    f.busy++
    try {
      const r = await this.request('$/lean/plainGoal', {
        textDocument: { uri: fileUri(path) },
        position: { line, character },
      })
      if (!r) return null
      if (Array.isArray(r.goals)) return r.goals.map(String)
      if (typeof r.rendered === 'string' && r.rendered.trim()) return [r.rendered]
      return null
    } catch {
      return null
    } finally {
      f.busy--
      this.evictIfNeeded(path)
    }
  }

  /** カーソル位置の Term ゴール状態（`$/lean/plainTermGoal`。by の外や型穴 `_` 用。ADR 0134） */
  async plainTermGoal(path: string, line: number, character: number): Promise<string | null> {
    const f = this.touch(path)
    if (!f) return null
    f.busy++
    try {
      const r = await this.request('$/lean/plainTermGoal', {
        textDocument: { uri: fileUri(path) },
        position: { line, character },
      })
      if (!r || typeof r.goal !== 'string') return null
      const cleaned = r.goal.replace(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)```$/m, '$1').trim()
      return cleaned || null
    } catch {
      return null
    } finally {
      f.busy--
      this.evictIfNeeded(path)
    }
  }

  /** カーソル位置の型・ドキュメント情報（`textDocument/hover`。ADR 0122） */
  async hover(path: string, line: number, character: number): Promise<string | null> {
    const f = this.touch(path)
    if (!f) return null
    f.busy++
    try {
      const r = await this.request('textDocument/hover', {
        textDocument: { uri: fileUri(path) },
        position: { line, character },
      })
      const c = r?.contents
      if (!c) return null
      const raw = typeof c === 'string' ? c : typeof c.value === 'string' ? c.value : null
      if (!raw) return null
      // ```lean ... ``` コードフェンスを外して見やすくする
      return raw.replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, (_m: string, body: string) => body.trim()).trim() || null
    } catch {
      return null
    } finally {
      f.busy--
      this.evictIfNeeded(path)
    }
  }

  /** カーソル位置の LSP 補完候補（`textDocument/completion`。ADR 0129） */
  async completion(path: string, line: number, character: number): Promise<LspCompletionItem[]> {
    const f = this.touch(path)
    if (!f) return []
    f.busy++
    try {
      const r = await this.request('textDocument/completion', {
        textDocument: { uri: fileUri(path) },
        position: { line, character },
      })
      const raw: any[] = Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : []
      return raw
        .filter((it) => it && typeof it.label === 'string')
        .map((it): LspCompletionItem => {
          const doc =
            typeof it.documentation === 'string'
              ? it.documentation
              : typeof it.documentation?.value === 'string'
                ? it.documentation.value
                : undefined
          const textEdit =
            it.textEdit && typeof it.textEdit.newText === 'string' && it.textEdit.range
              ? { range: it.textEdit.range as LspRange, newText: it.textEdit.newText as string }
              : undefined
          return {
            label: it.label,
            kind: typeof it.kind === 'number' ? it.kind : undefined,
            detail: typeof it.detail === 'string' ? it.detail : undefined,
            documentation: doc,
            insertText: typeof it.insertText === 'string' ? it.insertText : undefined,
            textEdit,
            sortText: typeof it.sortText === 'string' ? it.sortText : undefined,
          }
        })
    } catch {
      return []
    } finally {
      f.busy--
      this.evictIfNeeded(path)
    }
  }

  /** カーソル位置の定義先（`textDocument/definition`。ADR 0129） */
  async definition(path: string, line: number, character: number): Promise<LspLocation[]> {
    const f = this.touch(path)
    if (!f) return []
    f.busy++
    try {
      const r = await this.request('textDocument/definition', {
        textDocument: { uri: fileUri(path) },
        position: { line, character },
      })
      if (!r) return []
      const arr: any[] = Array.isArray(r) ? r : [r]
      const out: LspLocation[] = []
      for (const item of arr) {
        if (!item) continue
        if (typeof item.uri === 'string' && item.range) {
          out.push({ uri: item.uri, path: uriToPath(item.uri), range: item.range as LspRange })
        } else if (typeof item.targetUri === 'string' && (item.targetSelectionRange || item.targetRange)) {
          out.push({
            uri: item.targetUri,
            path: uriToPath(item.targetUri),
            range: (item.targetSelectionRange ?? item.targetRange) as LspRange,
          })
        }
      }
      return out
    } catch {
      return []
    } finally {
      f.busy--
      this.evictIfNeeded(path)
    }
  }
}
