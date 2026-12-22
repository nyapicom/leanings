// 文書のモデル（正本の中身）を持つ。エディタ（ProseMirror）はここから作った配置を表示するだけで、
// 構造の操作はすべてここの Outline を変えてから描き直す（ADR 0010）。
import { T } from './i18n/index.ts'
import { emptyFoldState, pruneFoldState, type FoldState } from './foldState.ts'
import { ancestryMap, flatten, layout, type Layout, type Occ, type Refs } from './layout.ts'
import type { Outline } from './model.ts'
import { resolveCycles, splitLarge, withHomes } from './workspace.ts'

/** 描き直した後にカーソルを置く場所。to があれば、そこまでを選ぶ */
export type Hint = { key?: string; id: string; parent?: string | null; offset?: number; end?: boolean; to?: Hint }

/** 文ごとの切り取り・写し（⌘X / ⌘C）。複数行を選んでいれば、上の行から順に */
export type Clip = { ids: string[]; mode: 'move' | 'ref'; text: string }

const TYPING_MS = 1000

/** 行に付けた画像（ADR 0098） */
export interface AttachedImage {
  /** `images/` の中のファイル名（`<文の ID>-<時刻>.<拡張子>`） */
  name: string
  /** data: の URL */
  url: string
}

/** 行の付けもの（ADR 0092・0098・0109）：文の ID → 付けた HTML、文の ID → 付けた画像（付けた順） */
export type Attach = { views: Record<string, string>; images: Record<string, AttachedImage[]> }

/** 取り消しの単位。at はその状態でのカーソル（⌘Z・⇧⌘Z で戻す先）。付けものも書き手が付けたので一緒に戻す（ADR 0109） */
type Snapshot = { outline: Outline; clip: Clip | null; attach: Attach; at?: Hint }

/** 移動の履歴の1か所：ズームしている文と入ってきた道、カーソルのある出現（ADR 0039） */
type Place = { focus: string | null; trail: string[]; at?: Hint }

const PLACES = 100

class DocStore {
  outline: Outline = { header: 'import Leanings', sentences: [], rawAfter: {} }
  layout: Layout = layout(this.outline)
  clip: Clip | null = null
  /** 行の付けもの（ADR 0109）。変わったら onAttach で保存する */
  attach: Attach = { views: {}, images: {} }
  /** 付けものが変わったとき（付けた・外した・取り消した）に呼ぶ。App がファイルに書く */
  onAttach: ((prev: Attach, next: Attach) => void) | null = null
  /** その場で開いた2回目以降の出現の鍵（表示だけの状態。取り消しの単位にしない） */
  open = new Set<string>()
  /** 支え（∵・+）を出している出現の鍵。ほかは畳む（表示だけの状態。取り消しの単位にしない。ADR 0035） */
  shown = new Set<string>()
  /** 一般の子（支え以外）を畳んでいる出現の鍵（表示だけの状態。取り消しの単位にしない。ADR 0120） */
  collapsed = new Set<string>()
  /** 全体表示（focus === null）での折りたたみ・展開状態の控え。ズーム中はここを保ち、戻ったら復元する（ADR 0136） */
  private rootFold: FoldState = emptyFoldState()
  /** ズームしている文（その文を根にして、その下だけを出す。表示だけの状態。ADR 0038） */
  focus: string | null = null
  /** ズームしている文の祖先（入ってきた道。根から親まで。パンくずと、1段戻るときに使う） */
  trail: string[] = []
  /** 形式化・証明が定義で使った文（Lean の結果。ADR 0081）。表示の層のもの */
  refs: Refs = new Map()
  /** 定義の文（形式化の型が Prop でない。Lean の結果。ADR 0105） */
  definitions: ReadonlySet<string> = new Set()
  /** 本文テキスト以外の構造（関係・形式化・証明・追加削除など）が変わるたびに増える連番 */
  structureVersion = 0
  private fullLayoutCache: {
    outline: Outline
    clip: Clip | null
    open: Set<string>
    focus: string | null
    refs: Refs
    layout: Layout
  } | null = null
  private ancestryCache: { outline: Outline; clip: Clip | null; map: Map<string, string[]> } | null = null
  /** 描き直し中（ProseMirror の変更を、構造の変更として止めない） */
  rendering = false
  /** 描き直す関数（editor.ts が登録する） */
  renderer: ((hint?: Hint) => void) | null = null
  /** 今のカーソルの場所を返す関数（移動の履歴に覚える。App が登録する） */
  locator: (() => Hint | undefined) | null = null
  /** 移動の履歴（戻る・進む。表示の層。ADR 0039） */
  private backPlaces: Place[] = []
  private forwardPlaces: Place[] = []
  /** 取り消しの単位。切り取り中（⌘X）の文も一緒に戻す */
  private history: Snapshot[] = []
  private future: Snapshot[] = []
  private lastTyping = 0
  /** 書き換えられない文（AI のコマンドの実行中の範囲）の ID → コマンドの題。`*` は文書全体（ADR 0042） */
  locked = new Map<string, string>()
  /** 書き換えを断ったときに知らせる（App が登録する） */
  onRefuse: ((message: string) => void) | null = null
  private listeners = new Set<() => void>()

  subscribe(f: () => void): () => void {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }

  /** 配置を作る（切り取り中で親のなくなった文は出さない） */
  private relayout() {
    // ズームしている文が消えたら、ズームをやめる
    if (this.focus && (!this.outline.sentences.some((s) => s.id === this.focus) || this.hiddenIds()?.has(this.focus))) {
      this.switchFocus(null)
    }
    if (!this.focus) this.trail = []
    else this.trail = this.trail.filter((id) => this.outline.sentences.some((s) => s.id === id))
    this.layout = layout(this.outline, this.hiddenIds(), this.open, this.shown, this.focus, this.refs, this.collapsed)
  }

  /** 全体表示（focus === null）の折りたたみ・展開状態（保存用。ADR 0136） */
  rootFoldState(): FoldState {
    return this.focus === null ? { open: this.open, shown: this.shown, collapsed: this.collapsed } : this.rootFold
  }

  /** ズーム先を切り替え、全体表示の折りたたみ状態を退避・復元する（ADR 0038・0136） */
  private switchFocus(nextFocus: string | null) {
    if (nextFocus === this.focus) return
    if (this.focus === null) {
      this.rootFold = { open: new Set(this.open), shown: new Set(this.shown), collapsed: new Set(this.collapsed) }
    }
    this.focus = nextFocus
    if (nextFocus === null) {
      this.open = new Set(this.rootFold.open)
      this.shown = new Set(this.rootFold.shown)
      this.collapsed = new Set(this.rootFold.collapsed)
    } else {
      this.open = new Set()
      this.shown = new Set()
      this.collapsed = new Set()
    }
  }

  private hiddenIds() {
    return this.clip?.mode === 'move' ? new Set(this.clip.ids) : undefined
  }

  /** 支えを畳まない配置（検索や、隠れた文を出すときに使う。同じ入力ならキャッシュを返す） */
  fullLayout(): Layout {
    const c = this.fullLayoutCache
    if (c && c.outline === this.outline && c.clip === this.clip && c.open === this.open && c.focus === this.focus && c.refs === this.refs) {
      return c.layout
    }
    const res = layout(this.outline, this.hiddenIds(), this.open, undefined, this.focus, this.refs)
    this.fullLayoutCache = { outline: this.outline, clip: this.clip, open: this.open, focus: this.focus, refs: this.refs, layout: res }
    return res
  }

  /** ズームしない、支えも畳まない配置での全 ID の祖先マップ（1 パス O(N) で求めキャッシュ） */
  ancestryAll(): Map<string, string[]> {
    const c = this.ancestryCache
    if (c && c.outline === this.outline && c.clip === this.clip) return c.map
    const map = ancestryMap(layout(this.outline, this.hiddenIds()).roots)
    this.ancestryCache = { outline: this.outline, clip: this.clip, map }
    return map
  }

  /** ズームしない、支えも畳まない配置での、文の祖先（根から親まで。ADR 0038） */
  ancestry(id: string): string[] | null {
    return this.ancestryAll().get(id) ?? null
  }

  /**
   * 文にズームする（null で全体に戻る。ADR 0038）。開いた出現・出した支えの鍵は根からの道なので、
   * ズームの前後で引き継がない。trail は入ってきた道（省けば、ズームしない配置で最初に出るところまでの道）
   */
  setFocus(id: string | null, hint?: Hint, trail?: string[]) {
    if (id === this.focus) return
    this.remember()
    this.switchFocus(id)
    this.trail = id ? (trail ?? this.ancestry(id) ?? []) : []
    this.relayout()
    this.reveal(hint)
    this.renderer?.(hint)
    this.notify()
  }

  /**
   * hint の場所が畳んだ支えの中に隠れていれば、そこまでの支えを出す（ADR 0035）。
   * 出現の鍵は根からの道なので、支えを畳まない配置で見つけた出現の、道の上の出現をすべて出せばよい
   */
  private reveal(h?: Hint) {
    if (!h) return
    if (h.to) this.reveal(h.to)
    const find = (occs: Occ[]) =>
      (h.key ? occs.find((x) => x.key === h.key) : undefined) ??
      (h.parent !== undefined ? occs.find((x) => x.id === h.id && x.parent === h.parent) : undefined) ??
      occs.find((x) => x.id === h.id)
    if (find(flatten(this.layout.roots))) return
    let hit = find(flatten(this.fullLayout().roots))
    if (!hit && this.focus) {
      // ズームの外の文へ行くときは、ズームをやめる（ADR 0038）
      this.switchFocus(null)
      this.trail = []
      this.relayout()
      if (find(flatten(this.layout.roots))) return
      hit = find(flatten(this.fullLayout().roots))
    }
    if (!hit) return
    const nextShown = new Set(this.shown)
    const nextCollapsed = new Set(this.collapsed)
    const parts = hit.key.split('/')
    for (let i = 2; i < parts.length; i++) {
      const anc = parts.slice(0, i).join('/')
      nextCollapsed.delete(anc)
      if (/^(?:∵|\+:|def:)/.test(parts[i])) nextShown.add(anc)
    }
    this.shown = nextShown
    this.collapsed = nextCollapsed
    this.relayout()
  }

  /** hint の場所へ（隠れていれば支えを出して）描き直す */
  goto(hint: Hint) {
    this.reveal(hint)
    this.renderer?.(hint)
    this.notify()
  }

  /** 別の場所へ飛ぶ（⌘P・右の欄など）。今の場所を移動の履歴に覚えてから goto する（ADR 0039） */
  jump(hint: Hint) {
    this.remember()
    this.goto(hint)
  }

  /** 今の場所（ズームとカーソル） */
  private here(): Place {
    return { focus: this.focus, trail: [...this.trail], at: this.locator?.() }
  }

  /** 移動の前に、今の場所を履歴に覚える。進む先は捨てる */
  private remember() {
    const p = this.here()
    const top = this.backPlaces[this.backPlaces.length - 1]
    if (top && top.focus === p.focus && top.at?.id === p.at?.id && top.at?.key === p.at?.key) return
    this.backPlaces.push(p)
    if (this.backPlaces.length > PLACES) this.backPlaces.shift()
    this.forwardPlaces = []
  }

  canGoBack(): boolean {
    return this.backPlaces.length > 0
  }

  canGoForward(): boolean {
    return this.forwardPlaces.length > 0
  }

  /** 移動の履歴を戻る（dir = -1）・進む（dir = 1）。消えた文の場所は飛ばす（ADR 0039） */
  travel(dir: -1 | 1): boolean {
    const [from, to] = dir < 0 ? [this.backPlaces, this.forwardPlaces] : [this.forwardPlaces, this.backPlaces]
    const exists = (id: string) => this.outline.sentences.some((s) => s.id === id)
    let p: Place | undefined
    while ((p = from.pop()) && ((p.focus && !exists(p.focus)) || (p.at && !exists(p.at.id))));
    if (!p) return false
    to.push(this.here())
    this.switchFocus(p.focus)
    this.trail = p.trail
    this.relayout()
    this.reveal(p.at)
    this.renderer?.(p.at)
    this.notify()
    return true
  }

  /** 出現の支え（∵・+）を出す・畳む（show を省けば切り替える）。文書は変えない（ADR 0035） */
  toggleSupports(key: string, show?: boolean, hint?: Hint) {
    const now = show ?? !this.shown.has(key)
    if (now === this.shown.has(key) && (!now || !this.collapsed.has(key))) return
    const next = new Set(this.shown)
    if (now) {
      next.add(key)
      if (this.collapsed.has(key)) {
        const nc = new Set(this.collapsed)
        nc.delete(key)
        this.collapsed = nc
      }
    } else next.delete(key)
    this.shown = next
    this.relayout()
    this.renderer?.(hint)
    this.notify()
  }

  /** 一般の子の折りたたみ（ADR 0120）。collapse を省けば切り替える。文書は変えない */
  toggleCollapse(key: string, collapse?: boolean, hint?: Hint) {
    const now = collapse ?? !this.collapsed.has(key)
    if (now === this.collapsed.has(key)) return
    const next = new Set(this.collapsed)
    if (now) next.add(key)
    else next.delete(key)
    this.collapsed = next
    this.relayout()
    this.renderer?.(hint)
    this.notify()
  }

  /**
   * 深さ指定で一般のノードを一括で畳む（ADR 0120）。
   * level が null ならすべて開く。level >= 1 なら深さ level - 1 のノード（ズームの根を除く）を畳む
   */
  setFoldDepth(level: number | null, hint?: Hint) {
    if (level === null) {
      this.collapsed = new Set()
      this.relayout()
      this.renderer?.(hint)
      this.notify()
      return
    }
    const base = layout(this.outline, this.hiddenIds(), this.open, this.shown, this.focus, this.refs)
    const nextCollapsed = new Set<string>()
    const nextShown = new Set(this.shown)
    const minDepth = Math.max(0, level - 1)
    const walk = (occ: Occ, depth: number) => {
      const isZoomRoot = !!this.focus && depth === 0
      if (depth >= minDepth && !isZoomRoot) {
        if (occ.canCollapse) nextCollapsed.add(occ.key)
        nextShown.delete(occ.key)
      }
      for (const c of occ.children) walk(c, depth + 1)
    }
    for (const r of base.roots) walk(r, 0)
    this.collapsed = nextCollapsed
    this.shown = nextShown
    this.relayout()
    // カーソルが畳んだ配下に隠れたら、見えている一番近い親へ移す
    let safeHint = hint
    if (hint?.key) {
      const visible = new Set(flatten(this.layout.roots).map((x) => x.key))
      if (!visible.has(hint.key)) {
        const parts = hint.key.split('/')
        for (let i = parts.length - 1; i >= 2; i--) {
          const anc = parts.slice(0, i).join('/')
          if (visible.has(anc)) {
            const id = parts[i - 1].slice(parts[i - 1].indexOf(':') + 1)
            safeHint = { key: anc, id, end: true }
            break
          }
        }
      }
    }
    this.renderer?.(safeHint)
    this.notify()
  }

  /** すべての支えを出す・畳む（ADR 0035） */
  setAllSupports(show: boolean, hint?: Hint) {
    if (show) {
      const keys = new Set<string>()
      const walk = (o: Occ) => {
        keys.add(o.key)
        o.children.forEach(walk)
      }
      // 出すと新しく現れる出現の支えも出すので、変わらなくなるまで繰り返す
      for (let n = -1; n !== keys.size; ) {
        n = keys.size
        this.shown = new Set(keys)
        this.relayout()
        this.layout.roots.forEach(walk)
      }
      this.shown = keys
    } else this.shown = new Set()
    this.relayout()
    this.renderer?.(hint)
    this.notify()
  }

  private notify() {
    this.listeners.forEach((f) => f())
  }

  /**
   * 置き場（ファイル）の決まっていない文に置き場を決め（ADR 0063）、直せる循環参照を自動で直し（ADR 0075）、
   * 大きくなったファイルを分ける（ADR 0095）。正本に書く前に呼ぶ。配置は変わらないので描き直さず、取り消しの単位にもしない
   */
  settleHomes() {
    this.outline = splitLarge(resolveCycles(withHomes(this.outline)))
  }

  /** ワークスペースを開いたときの付けもの（取り消しの単位にしない） */
  loadAttach(a: Attach) {
    this.attach = a
    this.onAttach?.(a, a)
  }

  /** 付けものを変える（1回の取り消しの単位。ADR 0109） */
  commitAttach(next: Attach) {
    this.history.push(this.snapshot())
    if (this.history.length > 200) this.history.shift()
    this.lastTyping = 0
    this.future = []
    this.restore({ outline: this.outline, clip: this.clip, attach: next }, false)
  }

  /** Lean の結果（定義参照・定義文）を入れ替える。変わったときだけ描き直す */
  setLeanMeta(refs: Refs = this.refs, definitions: ReadonlySet<string> = this.definitions) {
    const key = (m: Refs) => JSON.stringify([...m].sort())
    const dkey = (s: ReadonlySet<string>) => [...s].sort().join(' ')
    if (key(refs) === key(this.refs) && dkey(definitions) === dkey(this.definitions)) return
    this.refs = refs
    this.definitions = definitions
    this.relayout()
    this.renderer?.()
    this.notify()
  }

  load(o: Outline, refs: Refs = new Map(), definitions: ReadonlySet<string> = new Set(), fold?: FoldState) {
    this.outline = o
    this.structureVersion++
    this.refs = refs
    this.definitions = definitions
    this.clip = null
    const init = fold ? pruneFoldState(fold, o) : emptyFoldState()
    this.open = new Set(init.open)
    this.shown = new Set(init.shown)
    this.collapsed = new Set(init.collapsed)
    this.rootFold = { open: new Set(init.open), shown: new Set(init.shown), collapsed: new Set(init.collapsed) }
    this.focus = null
    this.trail = []
    this.backPlaces = []
    this.forwardPlaces = []
    this.relayout()
    this.history = []
    this.future = []
    this.renderer?.()
    this.notify()
  }

  /**
   * 外部エディタ等による変更を取り込む（ADR 0125）。
   * ズーム先・折りたたみ・カーソル文は可能な限り維持し、取り消し履歴はリセットする。
   */
  reloadExternal(o: Outline, refs: Refs = new Map(), definitions: ReadonlySet<string> = new Set()) {
    const at = this.locator?.()
    this.outline = o
    this.structureVersion++
    this.refs = refs
    this.definitions = definitions
    this.clip = null
    this.history = []
    this.future = []
    this.rootFold = pruneFoldState(this.rootFold, o)
    const pruned = pruneFoldState({ open: this.open, shown: this.shown, collapsed: this.collapsed }, o)
    this.open = new Set(pruned.open)
    this.shown = new Set(pruned.shown)
    this.collapsed = new Set(pruned.collapsed)
    this.relayout()
    const keepHint = at && o.sentences.some((s) => s.id === at.id) ? { id: at.id, offset: at.offset } : undefined
    this.renderer?.(keepHint)
    this.notify()
  }

  /**
   * 文書を変える。typing なら続けて打った変更を1つの取り消し単位にまとめる。
   * render なら描き直す（本文の入力はエディタにもう出ているので描き直さない）。
   * textOnly なら構造・関係は変わっていないので、警告がない限りレイアウト再計算と構造連番更新を省く
   */
  commit(next: Outline, opts: { hint?: Hint; typing?: boolean; render?: boolean; clip?: Clip | null; textOnly?: boolean } = {}): boolean {
    if (next === this.outline && opts.clip === undefined) return true
    if (this.refuse(next)) return false
    const now = Date.now()
    if (!opts.typing || now - this.lastTyping > TYPING_MS) {
      this.history.push(this.snapshot())
      if (this.history.length > 200) this.history.shift()
    }
    this.lastTyping = opts.typing ? now : 0
    this.future = []
    if (opts.clip !== undefined) this.clip = opts.clip
    this.restore({ outline: next, clip: this.clip, attach: this.attach }, opts.render ?? !opts.typing, opts.hint, !!opts.textOnly && opts.clip === undefined)
    return true
  }

  /**
   * 書き換えられない文を変えるなら、断って知らせる（ADR 0042）。文そのもの（本文・関係・形式化・証明）と、
   * その文を指す関係（親との関係・どの親の下にあるか）を見る。エディタの表示は正本に戻す
   */
  private refuse(next: Outline): boolean {
    // 定義の文（真偽を持たない）は主張にできない（ADR 0105）
    const def = next.sentences.find((s) => s.claimed && this.definitions.has(s.id) && !this.outline.sentences.find((x) => x.id === s.id)?.claimed)
    if (def) {
      queueMicrotask(() => this.renderer?.())
      this.onRefuse?.(T.editor.claimDefinition)
      return true
    }
    const name = lockedChange(this.outline, next, this.locked)
    if (!name) return false
    // 入力の途中で呼ばれることもあるので、描き直しは後で
    queueMicrotask(() => this.renderer?.())
    this.onRefuse?.(T.editor.lockedRange(name))
    return true
  }

  /**
   * 取り消す。カーソルは変える前の場所へ戻す（今の行が取り消しで消えると、ProseMirror は文書の末尾に置いてしまう）。
   * 覚えた場所がなければ今の場所
   */
  undo(hint?: Hint) {
    const prev = this.history[this.history.length - 1]
    if (!prev || this.refuse(prev.outline)) return
    this.history.pop()
    this.future.push(this.snapshot(hint))
    this.lastTyping = 0
    this.restore(prev, true, prev.at ?? hint)
  }

  /** やり直す。カーソルは取り消したときの場所へ */
  redo(hint?: Hint) {
    const next = this.future[this.future.length - 1]
    if (!next || this.refuse(next.outline)) return
    this.future.pop()
    this.history.push(this.snapshot(hint))
    this.lastTyping = 0
    this.restore(next, true, next.at ?? hint)
  }

  /** 2回目以降の出現を開く・畳む（open を省けば切り替える）。文書は変えない */
  toggleOpen(key: string, open?: boolean, hint?: Hint) {
    const now = open ?? !this.open.has(key)
    if (now === this.open.has(key)) return
    const next = new Set(this.open)
    if (now) next.add(key)
    else for (const k of this.open) if (k === key || k.startsWith(key + '/')) next.delete(k) // 中で開いたものも畳む
    this.open = next
    this.relayout()
    this.renderer?.(hint)
    this.notify()
  }

  /** 写し（⌘C）を覚える。文書は変えないので取り消しの単位にしない */
  setClip(c: Clip | null, hint?: Hint) {
    this.clip = c
    this.relayout()
    this.renderer?.(hint)
    this.notify()
  }

  /** 今の状態。at はカーソル（渡されなければ画面から読む） */
  private snapshot(at: Hint | undefined = this.locator?.()): Snapshot {
    return { outline: this.outline, clip: this.clip?.mode === 'move' ? this.clip : null, attach: this.attach, at }
  }

  private restore(s: Snapshot, render: boolean, hint?: Hint, textOnly = false) {
    this.outline = s.outline
    if (!textOnly) this.structureVersion++
    if (s.attach !== this.attach) {
      const prev = this.attach
      this.attach = s.attach
      this.onAttach?.(prev, s.attach)
    }
    // 写し（⌘C）は取り消しに関わらず残す
    if (s.clip || this.clip?.mode === 'move') this.clip = s.clip
    // 本文テキストのみの変更で警告もなければ木構造は一切変わらないので relayout() を省く
    if (!textOnly || this.layout.warnings.length > 0) this.relayout()
    if (render) this.reveal(hint)
    if (render) this.renderer?.(hint)
    this.notify()
  }
}

/**
 * 書き換えられない文（locked。`*` は文書全体）を変えるなら、そのコマンドの題（ADR 0042）。
 * 文そのものと、その文を指す関係（どの親のどの関係の子か）を比べる
 */
export function lockedChange(prev: Outline, next: Outline, locked: Map<string, string>): string | undefined {
  if (!locked.size || prev === next) return undefined
  const all = locked.get('*')
  if (all !== undefined) return prev.sentences === next.sentences && prev.header === next.header ? undefined : all
  const byId = (o: Outline) => new Map(o.sentences.map((s) => [s.id, s]))
  const a = byId(prev)
  const b = byId(next)
  for (const [id, name] of locked) {
    const x = a.get(id)
    const y = b.get(id)
    if (x !== y && JSON.stringify(x) !== JSON.stringify(y)) return name
  }
  const edges = (o: Outline) =>
    o.sentences
      .flatMap((p) => [
        ...p.froms.flatMap((g, i) => g.filter((c) => locked.has(c)).map((c) => `${p.id}⇐${i}>${c}`)),
        ...p.items.filter((it) => locked.has(it.id)).map((it) => `${p.id}${it.kind}>${it.id}`),
      ])
      .sort()
      .join(' ')
  if (edges(prev) !== edges(next)) {
    const ea = new Set(edges(prev).split(' '))
    const changed = edges(next).split(' ').find((e) => !ea.has(e)) ?? [...ea].find((e) => !edges(next).split(' ').includes(e))
    return locked.get(changed?.split('>')[1] ?? '') ?? [...locked.values()][0]
  }
  return undefined
}

export const store = new DocStore()

// 開発中にこのモジュール（と、これが import するもの）を書き換えたら、ページごと読み直す。
// 差し替えると空の store ができ、画面の側が覚えている正本を空の文書で書き換えてしまう
if (import.meta.hot) import.meta.hot.accept(() => location.reload())
