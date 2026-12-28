// Markdown・複数行テキストの貼り付けを、階層つきの文の木へ展開する（ADR 0119）。
import { emptySentence, newId, type Outline } from './model.ts'
import type { Rel } from './layout.ts'
import { addRel, addSentence, update } from './ops.ts'

export interface PasteNode {
  text: string
  children: PasteNode[]
  /** Markdown の番号付きリスト（1. / 1)）由来なら true（順序関係 ⟨order⟩ として貼る） */
  ordered?: boolean
}

export interface PasteTarget {
  id: string
  parent: string | null
  rel: Rel
  before: string
  after: string
  isZoomRoot: boolean
  emptyLeaf: boolean
  hasExpandedChildren: boolean
  firstChildId?: string | null
}

/** タブを 4 スペース相当としてインデント幅を数える */
function visualIndent(ws: string): number {
  let n = 0
  for (const ch of ws) n += ch === '\t' ? 4 : 1
  return n
}

/** 先頭の引用記号（> ）を外す */
function stripQuote(line: string): string {
  return line.replace(/^(?:\s*>\s?)+/, '')
}

/**
 * Markdown または複数行テキストを、親子階層つきのノード列へ変換する。
 * - 見出し（#〜######）：レベルで階層化し、配下の箇条書き・段落を子にする
 * - 箇条書き（- / * / + / 1. / 1)）：インデント幅で階層化
 * - インデントされた通常行（箇条書き以外）：インデント幅で階層化
 * - 箇条書き直後のインデント継続行（空行なし）：前の項目に空白でつなぐ
 */
export function parseMarkdownPaste(raw: string): PasteNode[] {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  const roots: PasteNode[] = []
  const headings: { level: number; node: PasteNode }[] = []
  const bullets: { indent: number; node: PasteNode }[] = []
  const plains: { indent: number; node: PasteNode }[] = []
  let inFence = false
  let blankSinceBullet = false
  let blankSincePlain = false

  const pushToSection = (node: PasteNode) => {
    const h = headings[headings.length - 1]
    if (h) h.node.children.push(node)
    else roots.push(node)
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (/^(?:```|~~~)/.test(trimmed)) {
      inFence = !inFence
      continue
    }
    if (inFence) {
      if (!trimmed) continue
      const node: PasteNode = { text: trimmed, children: [] }
      if (bullets.length) bullets[bullets.length - 1].node.children.push(node)
      else pushToSection(node)
      continue
    }

    const line = stripQuote(rawLine)
    const stripped = line.trim()
    if (!stripped) {
      blankSinceBullet = true
      blankSincePlain = true
      continue
    }
    // 水平線は区切りとして飛ばす
    if (/^(?:---+|\*\*\*+|___+)$/.test(stripped)) {
      bullets.length = 0
      plains.length = 0
      blankSinceBullet = true
      blankSincePlain = true
      continue
    }

    // 見出し（ATX）
    const hm = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (hm) {
      const level = hm[1].length
      const node: PasteNode = { text: hm[2].trim(), children: [] }
      while (headings.length && headings[headings.length - 1].level >= level) headings.pop()
      pushToSection(node)
      headings.push({ level, node })
      bullets.length = 0
      plains.length = 0
      blankSinceBullet = false
      blankSincePlain = false
      continue
    }

    // 箇条書き（- / * / + / 1. / 1)）
    const bm = line.match(/^([ \t]*)(?:([-*+])|(\d+[.)]))\s+(.*)$/)
    if (bm) {
      const text = bm[4].trim()
      if (!text) continue
      const indent = visualIndent(bm[1])
      const node: PasteNode = bm[3] ? { text, children: [], ordered: true } : { text, children: [] }
      while (bullets.length && bullets[bullets.length - 1].indent >= indent) bullets.pop()
      const parent = bullets[bullets.length - 1]?.node
      if (parent) parent.children.push(node)
      else pushToSection(node)
      bullets.push({ indent, node })
      plains.length = 0
      blankSinceBullet = false
      blankSincePlain = false
      continue
    }

    const indent = visualIndent(line.match(/^([ \t]*)/)![1])
    // 箇条書き直後（空行なし）のインデント行は、Markdown の折り返し継続行として前の項目へつなぐ
    if (bullets.length && !blankSinceBullet && indent > bullets[bullets.length - 1].indent) {
      bullets[bullets.length - 1].node.text += ' ' + stripped
      continue
    }

    // 通常行：インデントがあれば階層、なければセクション直下
    bullets.length = 0
    if (indent === 0) {
      plains.length = 0
      const node: PasteNode = { text: stripped, children: [] }
      pushToSection(node)
      plains.push({ indent: 0, node })
      blankSincePlain = false
    } else if (!blankSincePlain && plains.length) {
      const node: PasteNode = { text: stripped, children: [] }
      while (plains.length && plains[plains.length - 1].indent >= indent) plains.pop()
      const parent = plains[plains.length - 1]?.node
      if (parent) parent.children.push(node)
      else pushToSection(node)
      plains.push({ indent, node })
    } else {
      plains.length = 0
      const node: PasteNode = { text: stripped, children: [] }
      pushToSection(node)
      plains.push({ indent, node })
      blankSincePlain = false
    }
  }

  return roots
}

export function countPasteNodes(nodes: readonly PasteNode[]): number {
  let n = 0
  const walk = (xs: readonly PasteNode[]) => {
    for (const x of xs) {
      n++
      walk(x.children)
    }
  }
  walk(nodes)
  return n
}

function siblingRel(rel: Rel): Rel {
  return rel.kind === '⇔' || rel.kind === 'def' ? { kind: '•' } : rel
}

/**
 * 解析済みの木を、カーソル位置 target へ挿入する（すべて 1 回の変更にまとめる）。
 * 戻り値は更新後の Outline と、カーソルを置く最後の文の ID・親。
 */
export function insertMarkdownTree(
  outline: Outline,
  target: PasteTarget,
  tree: readonly PasteNode[],
  makeId: () => string = newId,
): { outline: Outline; lastId: string; lastParent: string | null } {
  let o = outline
  let lastId = target.id
  let lastParent = target.parent

  const addChildren = (parentId: string, children: readonly PasteNode[], beforeChildId?: string | null) => {
    let anchor = parentId
    const before = beforeChildId ?? null
    for (const ch of children) {
      const id = makeId()
      o = addSentence(o, emptySentence(id, ch.text), anchor)
      const chRel: Rel = ch.ordered ? { kind: '⟨order⟩' } : { kind: '•' }
      o = addRel(o, parentId, chRel, id, before ? { id: before, after: false } : undefined)
      anchor = id
      lastId = id
      lastParent = parentId
      if (ch.children.length) addChildren(id, ch.children)
    }
  }

  const addSiblings = (
    nodes: readonly PasteNode[],
    parentId: string | null,
    rel: Rel,
    anchorId: string,
    asAfter: boolean,
  ) => {
    let prev = anchorId
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]
      const id = makeId()
      const placeAfter = asAfter || i > 0
      const itemRel: Rel = parentId && n.ordered ? { kind: '⟨order⟩' } : rel
      o = addSentence(o, emptySentence(id, n.text), prev, !placeAfter)
      o = addRel(o, parentId, itemRel, id, { id: prev, after: placeAfter })
      prev = id
      lastId = id
      lastParent = parentId
      if (n.children.length) addChildren(id, n.children)
    }
  }

  if (!tree.length) return { outline: o, lastId, lastParent }
  const rel = siblingRel(target.rel)

  // 1. 空の文（かつ単独で子なし）：最初のノードをそのまま流し込む
  if (target.emptyLeaf && target.before === '' && target.after === '') {
    if (target.isZoomRoot && tree.length > 1) {
      addChildren(target.id, tree, target.firstChildId)
      return { outline: o, lastId, lastParent }
    }
    o = update(o, target.id, (s) => void (s.text = tree[0].text))
    // 親の下の「その他」空行に番号付きリストを貼ったときは、1行目も順序 ⟨order⟩ に揃える
    if (target.parent && tree[0].ordered && target.rel.kind === '•') {
      o = update(o, target.parent, (p) => {
        const it = p.items.find((x) => x.kind === '•' && x.id === target.id)
        if (it) it.kind = '⟨order⟩'
      })
    }
    lastId = target.id
    lastParent = target.parent
    if (tree[0].children.length) addChildren(target.id, tree[0].children)
    if (tree.length > 1) {
      if (target.isZoomRoot) addChildren(target.id, tree.slice(1))
      else addSiblings(tree.slice(1), target.parent, rel, target.id, true)
    }
    return { outline: o, lastId, lastParent }
  }

  // 2. ズームの根（兄弟を増やすと画面外に出るので、すべて子として入れる）
  if (target.isZoomRoot) {
    addChildren(target.id, tree, target.firstChildId)
    return { outline: o, lastId, lastParent }
  }

  // 3. 本文のある文の先頭：前に兄弟として挿入
  if (target.before === '' && target.after !== '') {
    addSiblings(tree, target.parent, rel, target.id, false)
    return { outline: o, lastId, lastParent }
  }

  // 4. 本文のある文の末尾
  if (target.after === '') {
    if (target.hasExpandedChildren) {
      addChildren(target.id, tree, target.firstChildId)
    } else {
      addSiblings(tree, target.parent, rel, target.id, true)
    }
    return { outline: o, lastId, lastParent }
  }

  // 5. 文の途中（または文中選択の置換）：前側 + tree[0]、後ろ側は末尾のルート項目へ
  o = update(o, target.id, (s) => void (s.text = target.before + tree[0].text))
  lastId = target.id
  lastParent = target.parent
  if (tree[0].children.length) addChildren(target.id, tree[0].children)
  if (tree.length > 1) {
    const rest = tree.slice(1).map((n, i, arr) => (i === arr.length - 1 ? { ...n, text: n.text + target.after } : n))
    addSiblings(rest, target.parent, rel, target.id, true)
  } else {
    addSiblings([{ text: target.after, children: [] }], target.parent, rel, target.id, true)
  }
  return { outline: o, lastId, lastParent }
}
