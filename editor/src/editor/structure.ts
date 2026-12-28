// 構造の操作（Enter・Backspace・Tab・⌥↑↓・開く/畳む）。どれも文の間の関係の変更にする（ADR 0010）。
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { emptySentence, newId, type ItemKind } from '../model.ts'
import { childrenOf, isSupport, relKey, type Rel } from '../layout.ts'
import { addRel, addSentence, deleteSentence, get, insertStepAfter, insertStepBefore, isReferenced, moveAfter, moveBefore, movePremiseAcrossStep, removeRel, setRels, spliceOutChainStep, swapChainSteps, update } from '../ops.ts'
import { store, type Hint } from '../store.ts'
import { relOf } from './schema.ts'
import { currentOcc, hintHere, idOf, paragraphText, parentOf, pullTexts, rows, type Current, type Row } from './view.ts'
import { crossing, dropUnshown, landing, removeRows, selHint, selectedTops, targets, usedFormally } from './selection.ts'

// ---- 構造の操作 ----

/** 文書に文がなければ、最初の文を作る */
function ensureFirst(editor: Editor): boolean {
  if (store.outline.sentences.length) return false
  const s = emptySentence(newId(), paragraphText(editor.state.doc.firstChild?.firstChild?.firstChild))
  store.commit(addSentence(store.outline, s), { hint: { id: s.id, end: true } })
  return true
}

/** 項目の深さ（根の項目が 0） */
function depthOf(editor: Editor, r: Row): number {
  const $p = editor.state.doc.resolve(r.pos)
  let d = 0
  for (let i = $p.depth - 1; i > 0; i--) if ($p.node(i).type.name === 'listItem') d++
  return d
}

/** 子を展開している出現の、子の項目 */
function childRows(node: PMNode): PMNode[] {
  const out: PMNode[] = []
  node.forEach((n) => {
    if (n.type.name === 'bulletList') n.forEach((c) => void out.push(c))
  })
  return out
}

/** 最初の子の項目。⇔ の行（同値類。ADR 0051）と使った定義の行（ADR 0104）は飛ばす（新しい文を同値・定義にはしない） */
function firstChildRow(node: PMNode): PMNode | null {
  return childRows(node).find((n) => n.attrs.rel !== '⇔' && n.attrs.rel !== 'def') ?? null
}

/** 表示の上で1つ前・後の項目 */
function neighbor(editor: Editor, c: Current, dir: -1 | 1): PMNode | null {
  const all = rows(editor.state.doc)
  const i = all.findIndex((r) => r.pos === c.pos)
  return all[i + dir]?.node ?? null
}

export function enter(editor: Editor): boolean {
  if (!editor.state.selection.empty) return true
  pullTexts(editor)
  if (ensureFirst(editor)) return true
  const c = currentOcc(editor)
  if (!c) return false
  const para = c.node.firstChild!
  let o = store.outline
  const s = emptySentence(newId())
  if (c.rel.kind === 'root' && c.id === store.focus) return enterAtFocus(c, para)
  if (c.offset === 0 && para.content.size > 0) {
    // 先頭で Enter：前に空の文を足す（前提行は論理の流れに1段追加。ADR 0142）
    o = addSentence(o, s, c.id, true)
    if (c.rel.kind === 'premise' && c.parent) {
      o = insertStepBefore(o, c.parent, c.rel.group, c.id, s.id, c.node.attrs.chain === 'step')
      store.commit(o, { hint: { id: c.id, offset: 0 } })
    } else {
      o = addRel(o, c.parent, c.rel, s.id, { id: c.id, after: false })
      store.commit(o, { hint: { key: c.key, id: c.id, offset: 0 } })
    }
    return true
  }
  const before = paragraphText(para.cut(0, c.offset))
  s.text = paragraphText(para.cut(c.offset))
  o = update(o, c.id, (x) => void (x.text = before))
  o = addSentence(o, s, c.id)
  const first = !c.node.attrs.collapsed ? firstChildRow(c.node) : null
  if (first) {
    // 子を展開している文：最初の子として（最初の子と同じ関係で。順行鎖なら最上流の親へ）
    const firstParent = (first.attrs.parent as string | null) ?? c.id
    o = addRel(o, firstParent, relOf(first.attrs), s.id, { id: first.attrs.id, after: false })
    store.commit(o, { hint: { id: s.id, parent: firstParent, offset: 0 } })
  } else if (!c.node.attrs.collapsed && childRows(c.node).length) {
    // 子が ⇔ の行だけ：その他の子として
    o = addRel(o, c.id, { kind: '•' }, s.id)
    store.commit(o, { hint: { id: s.id, parent: c.id, offset: 0 } })
  } else if (c.rel.kind === 'premise' && c.parent) {
    // 前提行での Enter：論理の流れに 1 段追加する（ADR 0142）
    o = insertStepAfter(o, c.parent, c.rel.group, c.id, s.id)
    store.commit(o, { hint: { id: s.id, parent: c.parent, offset: 0 } })
  } else {
    o = addRel(o, c.parent, c.rel, s.id, { id: c.id, after: true })
    store.commit(o, { hint: { id: s.id, parent: c.parent, offset: 0 } })
  }
  return true
}

/** Shift+Enter：前提行で同じステップに並列の前提を追加する（ADR 0142） */
export function enterSiblingPremise(editor: Editor): boolean {
  if (!editor.state.selection.empty) return false
  const c = currentOcc(editor)
  if (!c || c.rel.kind !== 'premise' || !c.parent) return false
  pullTexts(editor)
  const para = c.node.firstChild!
  let o = store.outline
  const s = emptySentence(newId())
  if (c.offset === 0 && para.content.size > 0) {
    o = addSentence(o, s, c.id, true)
    o = addRel(o, c.parent, c.rel, s.id, { id: c.id, after: false })
    store.commit(o, { hint: { id: c.id, parent: c.parent, offset: 0 } })
    return true
  }
  const before = paragraphText(para.cut(0, c.offset))
  s.text = paragraphText(para.cut(c.offset))
  o = update(o, c.id, (x) => void (x.text = before))
  o = addSentence(o, s, c.id)
  o = addRel(o, c.parent, c.rel, s.id, { id: c.id, after: true })
  store.commit(o, { hint: { id: s.id, parent: c.parent, offset: 0 } })
  return true
}

/**
 * ズームの根（ADR 0038）での Enter：新しい文はいつも最初の子にする（兄弟にすると、ズームの外に出て見えなくなる）。
 * 先頭なら空の子を足し、でなければカーソルの後ろの本文を子へ移す
 */
function enterAtFocus(c: Current, para: PMNode): boolean {
  const s = emptySentence(newId())
  let o = store.outline
  if (c.offset > 0 || para.content.size === 0) {
    s.text = paragraphText(para.cut(c.offset))
    const before = paragraphText(para.cut(0, c.offset))
    o = update(o, c.id, (x) => void (x.text = before))
  }
  o = addSentence(o, s, c.id)
  const first = firstChildRow(c.node)
  const firstParent = (first?.attrs.parent as string | null) ?? c.id
  o = first ? addRel(o, firstParent, relOf(first.attrs), s.id, { id: first.attrs.id, after: false }) : addRel(o, c.id, { kind: '•' }, s.id)
  store.commit(o, { hint: { id: s.id, parent: firstParent, offset: 0 } })
  return true
}

/**
 * 項目の中に2つ目の段落があれば、そこで文を分ける。音声入力の途中で return を押すと、キーとしては届かず
 * WebKit が段落を直接足すので、項目の中に段落が2つできる（行頭の点のない行になる）
 */
export function splitStray(editor: Editor): boolean {
  if (editor.view.composing || store.rendering) return false
  for (const r of rows(editor.state.doc)) {
    const extra: { pos: number; node: PMNode }[] = []
    r.node.forEach((n, off, i) => {
      if (i > 0 && n.type.name === 'paragraph') extra.push({ pos: r.pos + 1 + off, node: n })
    })
    if (!extra.length) continue
    // 足された段落の本文を最初の段落の後ろへつなげ、つなぎ目で Enter する
    const para = r.node.firstChild!
    const join = r.pos + 2 + para.content.size
    const tr = editor.state.tr
    for (const e of [...extra].reverse()) tr.delete(e.pos, e.pos + e.node.nodeSize)
    const tail = extra.flatMap((e) => (e.node.content.size ? [e.node.content] : []))
    for (const c of [...tail].reverse()) tr.insert(join, c)
    tr.setSelection(TextSelection.create(tr.doc, join))
    editor.view.dispatch(tr.setMeta('leanings', true))
    pullTexts(editor)
    enter(editor)
    return true
  }
  return false
}

export function backspace(editor: Editor): boolean {
  if (crossing(editor.state)) return deleteRows(editor) // 項目をまたぐ選択：選んだ行を消す
  const sel = editor.state.selection
  const c = currentOcc(editor)
  if (!c) return false
  if (!sel.empty || c.offset > 0) return false
  pullTexts(editor)
  const s = get(store.outline, c.id)
  if (!s) return true
  const prev = neighbor(editor, c, -1)
  const next = neighbor(editor, c, 1)
  const occs = store.layout.occurrences.get(c.id)?.length ?? 0
  let o =
    s.text === '' && c.rel.kind === 'premise' && c.node.attrs.chain === 'step'
      ? spliceOutChainStep(store.outline, c.parent, c.rel.group, c.id)
      : removeRel(store.outline, c.parent, c.rel, c.id)
  const leaf = !get(o, c.id)!.froms.length && !s.items.length
  if (s.text === '') {
    if (!prev && !next) return true // 最後の1文は残す
    // 空の文：この出現（関係）を消す。どこからも参照されず子もなければ、文ごと消す
    if (leaf && !isReferenced(o, c.id) && !usedFormally(c.id) && occs <= 1) o = deleteSentence(o, c.id)
    else if (c.rel.kind === 'root') return true
    const to = prev ?? next!
    store.commit(o, { hint: { key: to.attrs.key, id: to.attrs.id, end: !!prev } })
    return true
  }
  // 本文のある文の先頭：前の行の文へつなげる（この文がほかに使われていないときだけ）
  if (!prev || !leaf || isReferenced(o, c.id) || usedFormally(c.id) || occs > 1) return true
  const pid = prev.attrs.id as string
  const pt = get(o, pid)?.text ?? ''
  o = update(o, pid, (x) => void (x.text = pt + s.text))
  o = deleteSentence(o, c.id)
  store.commit(o, { hint: { key: prev.attrs.key, id: pid, offset: prev.firstChild!.content.size } })
  return true
}

/** 項目をまたぐ選択の Backspace・Delete：選んだ行（子孫ごと）を外す。ほかで出ない文は消す */
export function deleteRows(editor: Editor): boolean {
  const ts = selectedTops(editor.state)
  if (!ts.length) return true
  pullTexts(editor)
  const ids = new Set(ts.map(idOf))
  const keep = store.clip?.mode === 'move' ? store.clip.ids : []
  let o = removeRows(store.outline, ts)
  o = dropUnshown(o, new Set([...ids, ...keep]), keep)
  let hint = landing(editor, ts, 0)
  if (!o.sentences.length || !hint) {
    // すべて消したら、空の文を1つ残す
    const s = emptySentence(newId())
    o = addSentence(o, s)
    hint = { id: s.id }
  }
  store.commit(o, { hint })
  return true
}

export function indent(editor: Editor): boolean {
  pullTexts(editor)
  const ts = targets(editor)
  // 選んでいない前の兄弟の • の子にする（なければその行はそのまま）
  const chosen = new Set(ts.map((r) => r.node.attrs.key as string))
  const moved = new Map<string, string | null>()
  const plan: { r: Row; to: string }[] = []
  for (const r of ts) {
    const $p = editor.state.doc.resolve(r.pos)
    for (let i = $p.index() - 1; i >= 0; i--) {
      const sib = $p.parent.child(i)
      if (chosen.has(sib.attrs.key)) continue
      plan.push({ r, to: sib.attrs.id })
      moved.set(r.node.attrs.key, sib.attrs.id)
      break
    }
  }
  if (!plan.length) return true
  const hint = selHint(editor, moved)
  let o = removeRows(store.outline, plan.map((p) => p.r))
  for (const p of plan) o = addRel(o, p.to, { kind: '•' }, idOf(p.r))
  store.commit(o, { hint })
  return true
}

export function outdent(editor: Editor): boolean {
  pullTexts(editor)
  // ズームの根の直下の行は外さない（根にすると、ズームの外に出て見えなくなる。ADR 0038）
  const ts = targets(editor).filter((r) => parentOf(r) && !(store.focus && parentOf(r) === store.focus && depthOf(editor, r) === 1))
  if (!ts.length) return true
  // 親から外し、祖父の • の子にする（親の後ろ。根なら親の後ろの根）。同じ親から出る行は並びを保つ
  const moved = new Map<string, string | null>()
  const plan: { r: Row; grand: string | null; after: string }[] = []
  const lastPlaced = new Map<string, string>()
  for (const r of ts) {
    const $p = editor.state.doc.resolve(r.pos)
    const parentRow = $p.node($p.depth - 1)
    const grand = (parentRow.attrs.parent as string | null) ?? null
    const after = lastPlaced.get(parentRow.attrs.key) ?? parentRow.attrs.id
    plan.push({ r, grand, after })
    lastPlaced.set(parentRow.attrs.key, idOf(r))
    moved.set(r.node.attrs.key, grand)
  }
  const hint = selHint(editor, moved)
  let o = removeRows(store.outline, ts)
  for (const p of plan) {
    if (p.grand) o = addRel(o, p.grand, { kind: '•' }, idOf(p.r), { id: p.after, after: true })
    else o = moveAfter(o, idOf(p.r), p.after)
  }
  store.commit(o, { hint })
  return true
}

/**
 * ⌥↑・⌥↓：対象の行（続いた兄弟）を、上・下の兄弟と入れ替える。論理の関係は変えない：
 * 前提は同じ組の中だけで動く（組をまるごと選んでいれば、隣の組と入れ替える）。前提とその他の子の境は越えない
 */
export function moveRows(editor: Editor, dir: -1 | 1): boolean {
  pullTexts(editor)
  const ts = targets(editor)
  if (!ts.length) return true
  const doc = editor.state.doc
  const $first = doc.resolve(ts[0].pos)
  const list = $first.parent
  const start = $first.index()
  const sameList = ts.every((r, k) => {
    const $q = doc.resolve(r.pos)
    return $q.start() === $first.start() && $q.index() === start + k
  })
  if (!sameList) return true
  const ni = dir < 0 ? start - 1 : start + ts.length
  if (ni < 0 || ni >= list.childCount) return true
  const n = list.child(ni)
  const nid = n.attrs.id as string
  const nRel = relOf(n.attrs)
  const rels = ts.map((r) => relOf(r.node.attrs))
  // ⇔ の行（ADR 0051）は類の順（ファイルの順）に、使った定義の行（ADR 0104）は Lean の結果の順に並ぶので、入れ替えない
  const fixed = (r: Rel) => r.kind === '⇔' || r.kind === 'def'
  if (fixed(nRel) || rels.some(fixed)) return true
  const ids = ts.map(idOf)
  const parent = parentOf(ts[0])
  const last = ids[ids.length - 1]
  let o = store.outline
  if (nRel.kind === 'root') {
    o = dir < 0 ? moveAfter(o, nid, last) : moveBefore(o, nid, ids[0])
  } else if (nRel.kind === 'premise') {
    const g = rels[0].kind === 'premise' ? rels[0].group : -1
    if (g < 0 || !rels.every((r) => r.kind === 'premise' && r.group === g) || !parent) return true
    // 順行鎖の中で 1 行を上下に動かすとき：step 行の境界をまたいだ入れ替え（ADR 0143）
    if (ts.length === 1) {
      const curNode = ts[0].node
      const upNode = dir < 0 ? n : curNode
      const downNode = dir < 0 ? curNode : n
      const upId = upNode.attrs.id as string
      const downId = downNode.attrs.id as string
      const downParent = downNode.attrs.parent as string | null
      const downRel = relOf(downNode.attrs)
      const upParent = upNode.attrs.parent as string | null
      const upRel = relOf(upNode.attrs)
      if (downNode.attrs.chain === 'step' && downParent && downRel.kind === 'premise' && upParent === downId) {
        // パターン A：down が step 行で up はその前提組の末尾
        const downSent = get(o, downId)
        const upSent = get(o, upId)
        const upGroupLen = downSent?.froms[0]?.length ?? 0
        if (upGroupLen >= 2) {
          const next = movePremiseAcrossStep(o, downParent, downRel.group, downId, upId, 'down')
          if (next === o) return true
          const moved = new Map<string, string | null>()
          if (dir > 0) moved.set(curNode.attrs.key as string, downParent)
          store.commit(next, { hint: selHint(editor, moved) })
          return true
        }
        if (upGroupLen === 1 && upSent && (upSent.froms.length === 0 || upNode.attrs.chain === 'step')) {
          const next = swapChainSteps(o, downParent, downRel.group, upId, downId)
          if (next === o) return true
          const moved = new Map<string, string | null>([
            [curNode.attrs.key as string, dir > 0 ? downParent : upId],
          ])
          store.commit(next, { hint: selHint(editor, moved) })
          return true
        }
        return true
      }
      if (upNode.attrs.chain === 'step' && upParent && upRel.kind === 'premise' && downParent === upParent && downRel.kind === 'premise' && downRel.group === upRel.group) {
        // パターン B：up が step 行で down は同じ組の直後の並列前提 → down を up の前提組の末尾へ移す
        const next = movePremiseAcrossStep(o, upParent, upRel.group, upId, downId, 'up')
        if (next === o) return true
        const moved = new Map<string, string | null>()
        if (dir < 0) moved.set(curNode.attrs.key as string, upId)
        store.commit(next, { hint: selHint(editor, moved) })
        return true
      }
    }
    if (n.attrs.parent !== parent) return true
    if (nRel.group === g) {
      o = update(o, parent, (p) => {
        const arr = p.froms[g].filter((x) => x !== nid)
        arr.splice(dir < 0 ? arr.indexOf(last) + 1 : arr.indexOf(ids[0]), 0, nid)
        p.froms[g] = arr
      })
    } else {
      // 組をまるごと選んでいるときだけ、隣の組と入れ替える
      let members = 0
      list.forEach((c) => {
        const r = relOf(c.attrs)
        if (r.kind === 'premise' && r.group === g) members++
      })
      if (members !== ts.length) return true
      o = update(o, parent, (p) => {
        const a = p.froms[g]
        p.froms[g] = p.froms[nRel.group]
        p.froms[nRel.group] = a
      })
    }
  } else {
    if (!parent || !rels.every((r) => r.kind !== 'root' && r.kind !== 'premise')) return true
    o = update(o, parent, (p) => {
      const at = (r: Rel, id: string) => p.items.findIndex((it) => it.id === id && it.kind === r.kind)
      const [item] = p.items.splice(at(nRel, nid), 1)
      p.items.splice(dir < 0 ? at(rels[rels.length - 1], last) + 1 : at(rels[0], ids[0]), 0, item)
    })
  }
  store.commit(o, { hint: selHint(editor) })
  return true
}

/**
 * ⌥1〜⌥7：対象の行（またいで選んでいれば選んだ行の一番上のものすべて）の親との関係を変える（ADR 0032・0109）。
 * 根の行は変えない
 */
export function setRelation(editor: Editor, kind: 'premise' | ItemKind): boolean {
  pullTexts(editor)
  const ts = targets(editor)
  const edges = ts.map((r) => ({ parent: parentOf(r), rel: relOf(r.node.attrs), child: idOf(r) }))
  const o = setRels(store.outline, edges, kind)
  if (o !== store.outline) store.commit(o, { hint: selHint(editor) })
  return true
}

/**
 * ⌘↓：2回目以降の出現をその場で開く（ADR 0016）→ 畳んだ一般の子を開く（ADR 0120）→ 畳んだ支え（∵・+）を出す（ADR 0035）。
 * ⌘↑：支えが出ていればまず支えを畳む → 一般の子が畳めれば畳む → 親方向へたどって近い支え・開いた出現・一般の親を畳む。
 * 当てはまらなければ何もしない（false を返し、いつものキーの動きに任せる）
 */
export function fold(editor: Editor, open: boolean): boolean {
  const c = currentOcc(editor)
  if (!c) return false
  pullTexts(editor)
  if (open) {
    if (c.node.attrs.collapsed) {
      store.toggleOpen(c.key, true, insideHint(c.key, c.id))
      return true
    }
    if (c.node.attrs.userCollapsed) {
      store.toggleCollapse(c.key, false, hintHere(editor))
      return true
    }
    if (c.node.attrs.folded) {
      store.toggleSupports(c.key, true, hintHere(editor))
      return true
    }
    return false
  }
  if (c.node.attrs.supportsShown) {
    store.toggleSupports(c.key, false, hintHere(editor))
    return true
  }
  if (c.node.attrs.canCollapse && !c.node.attrs.userCollapsed) {
    store.toggleCollapse(c.key, true, hintHere(editor))
    return true
  }
  const $from = editor.state.selection.$from
  let child: PMNode | null = null
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d)
    if (n.type.name !== 'listItem') continue
    const end = { key: n.attrs.key, id: n.attrs.id, end: true }
    if (child && n.attrs.supportsShown && isSupport(relOf(child.attrs))) {
      store.toggleSupports(n.attrs.key, false, end)
      return true
    }
    if (n.attrs.opened) {
      store.toggleOpen(n.attrs.key, false, n.attrs.key === c.key ? hintHere(editor) : end)
      return true
    }
    if (child && n.attrs.canCollapse && !n.attrs.userCollapsed) {
      store.toggleCollapse(n.attrs.key, true, end)
      return true
    }
    child = n
  }
  return false
}

/** 開いた出現の中身（最初の子）の先頭。子がなければその行の末尾 */
export function insideHint(key: string, id: string): Hint {
  const s = get(store.outline, id)
  const k = s && childrenOf(s, (x) => !!get(store.outline, x))[0]
  return k ? { key: `${key}/${relKey(k.rel)}:${k.id}`, id: k.id, offset: 0 } : { key, id, end: true }
}

/** ⌘.：カーソルの文にズームする（ADR 0038）。入ってきた道（今の祖先と、出現の道）を覚える */
export function zoomIn(editor: Editor): boolean {
  pullTexts(editor)
  const c = currentOcc(editor)
  if (c) zoomInto(c.key, c.id, c.offset)
  return true
}

/** 出現（鍵 key・文 id）にズームする。行頭の点を押したとき（ADR 0039）と ⌘. */
export function zoomInto(key: string, id: string, offset = 0) {
  if (id === store.focus) return
  const path = key.split('/').slice(1, -1).map((p) => p.slice(p.indexOf(':') + 1))
  store.setFocus(id, { key: `/root:${id}`, id, offset }, [...(store.focus ? store.trail : []), ...path])
}

/** 行頭の点（関係の記号）の上の項目。点は段落の左の、最初の行の高さのところに描く */
export function bulletAt(root: HTMLElement, x: number, y: number): HTMLElement | null {
  for (const li of root.querySelectorAll<HTMLElement>('li')) {
    const p = li.firstElementChild
    if (!(p instanceof HTMLElement) || p.tagName !== 'P') continue
    const r = p.getBoundingClientRect()
    const line = parseFloat(getComputedStyle(p).lineHeight) || r.height
    if (x >= r.left - 28 && x < r.left && y >= r.top && y < r.top + line) return li
  }
  return null
}

/** ⌘⇧.：入ってきた道を1段戻る（なければ全体へ。ADR 0038） */
export function zoomOut(editor?: Editor): boolean {
  if (editor) pullTexts(editor)
  const f = store.focus
  if (!f) return true
  const trail = store.trail
  const to = trail.length ? trail[trail.length - 1] : null
  store.setFocus(to, { id: f, parent: to ?? undefined, end: true }, trail.slice(0, -1))
  return true
}
