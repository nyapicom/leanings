// ProseMirror ドキュメントの差分パッチ（ADR 0126）。
// render() で毎回 setContent して全 DOM を作り直す代わりに、先頭・末尾一致をスキップし、
// 変更のあった listItem / bulletList / paragraph だけを最小範囲の Transaction で差し替える。
import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode, NodeType, Schema } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'

const defaultAttrsCache = new WeakMap<NodeType, Record<string, unknown>>()

function defaultAttrsOf(type: NodeType): Record<string, unknown> {
  const hit = defaultAttrsCache.get(type)
  if (hit) return hit
  const out: Record<string, unknown> = {}
  const spec = type.spec.attrs
  if (spec) {
    for (const [k, v] of Object.entries(spec)) {
      if (v && 'default' in v) out[k] = v.default
    }
  }
  defaultAttrsCache.set(type, out)
  return out
}

function mergeAttrs(defaults: Record<string, unknown>, raw?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...defaults }
  if (raw) {
    for (const [k, v] of Object.entries(raw)) {
      if (v !== undefined) out[k] = v
    }
  }
  return out
}

function attrsMatch(pmAttrs: Record<string, unknown>, raw: Record<string, unknown> | undefined, defaults: Record<string, unknown>): boolean {
  for (const k of Object.keys(pmAttrs)) {
    const expected = raw && k in raw && raw[k] !== undefined ? raw[k] : defaults[k]
    if (pmAttrs[k] !== expected) return false
  }
  if (raw) {
    for (const k of Object.keys(raw)) {
      if (!(k in pmAttrs) && raw[k] !== undefined && raw[k] !== defaults[k]) return false
    }
  }
  return true
}

function paragraphMatches(pmPara: PMNode, jsonPara: JSONContent): boolean {
  if (pmPara.type.name !== 'paragraph' || jsonPara.type !== 'paragraph') return false
  const content = jsonPara.content ?? []
  if (pmPara.childCount !== content.length) return false
  for (let i = 0; i < content.length; i++) {
    const c = pmPara.child(i)
    const jc = content[i]
    if (jc.type === 'text') {
      if (!c.isText || c.text !== (jc.text ?? '') || c.marks.length > 0) return false
    } else {
      if (c.type.name !== jc.type) return false
      if (!attrsMatch(c.attrs, jc.attrs, defaultAttrsOf(c.type))) return false
    }
  }
  return true
}

function listItemMatches(pmItem: PMNode, jsonItem: JSONContent): boolean {
  if (pmItem.type.name !== 'listItem' || jsonItem.type !== 'listItem') return false
  if (!attrsMatch(pmItem.attrs, jsonItem.attrs, defaultAttrsOf(pmItem.type))) return false
  const content = jsonItem.content ?? []
  if (pmItem.childCount !== content.length || pmItem.childCount === 0) return false
  if (!paragraphMatches(pmItem.child(0), content[0])) return false
  if (pmItem.childCount === 2) {
    return bulletListMatches(pmItem.child(1), content[1])
  }
  return true
}

function bulletListMatches(pmList: PMNode, jsonList: JSONContent): boolean {
  if (pmList.type.name !== 'bulletList' || jsonList.type !== 'bulletList') return false
  const items = jsonList.content ?? []
  if (pmList.childCount !== items.length) return false
  for (let i = 0; i < items.length; i++) {
    if (!listItemMatches(pmList.child(i), items[i])) return false
  }
  return true
}

/** bulletList 内の index 番目の子の開始位置 */
function childPos(list: PMNode, listPos: number, index: number): number {
  let pos = listPos + 1
  for (let i = 0; i < index; i++) pos += list.child(i).nodeSize
  return pos
}

/**
 * 1 つの listItem を、後ろから前（子 bulletList → paragraph → 自身の attrs）の順にパッチする。
 * 後ろから適用することで、前側の位置オフセットが一切ずれない。
 */
function patchListItem(tr: Transaction, schema: Schema, oldItem: PMNode, itemPos: number, newItem: JSONContent) {
  const oldPara = oldItem.child(0)
  const oldSub = oldItem.childCount > 1 ? oldItem.child(1) : null
  const newContent = newItem.content ?? []
  const newPara = newContent[0]
  const newSub = newContent[1] ?? null

  const paraPos = itemPos + 1
  const paraEnd = paraPos + oldPara.nodeSize
  const itemEnd = itemPos + oldItem.nodeSize - 1

  // 1. 子 bulletList（最も後ろ）
  if (oldSub && newSub) {
    patchBulletList(tr, schema, oldSub, paraEnd, newSub.content ?? [])
  } else if (oldSub && !newSub) {
    tr.delete(paraEnd, itemEnd)
  } else if (!oldSub && newSub) {
    tr.insert(paraEnd, schema.nodeFromJSON(newSub))
  }

  // 2. paragraph（中央）
  if (newPara && !paragraphMatches(oldPara, newPara)) {
    tr.replaceWith(paraPos, paraEnd, schema.nodeFromJSON(newPara))
  }

  // 3. listItem の属性（先頭）
  const defaults = defaultAttrsOf(oldItem.type)
  if (!attrsMatch(oldItem.attrs, newItem.attrs, defaults)) {
    tr.setNodeMarkup(itemPos, undefined, mergeAttrs(defaults, newItem.attrs))
  }
}

/**
 * bulletList の子配列を先頭・末尾一致で絞り込み、変更区間だけをパッチする。
 * 変更が単一の listItem に収まれば中に降りて再帰パッチする。
 */
function patchBulletList(tr: Transaction, schema: Schema, oldList: PMNode, listPos: number, newItems: JSONContent[]) {
  const oldCount = oldList.childCount
  const newCount = newItems.length

  let prefix = 0
  while (prefix < oldCount && prefix < newCount && listItemMatches(oldList.child(prefix), newItems[prefix])) {
    prefix++
  }

  let suffix = 0
  while (
    prefix + suffix < oldCount &&
    prefix + suffix < newCount &&
    listItemMatches(oldList.child(oldCount - 1 - suffix), newItems[newCount - 1 - suffix])
  ) {
    suffix++
  }

  const oldEnd = oldCount - suffix
  const newEnd = newCount - suffix
  if (prefix === oldEnd && prefix === newEnd) return

  if (oldEnd - prefix === 1 && newEnd - prefix === 1) {
    const oldItem = oldList.child(prefix)
    const newItem = newItems[prefix]
    if (oldItem.type.name === 'listItem' && newItem.type === 'listItem') {
      patchListItem(tr, schema, oldItem, childPos(oldList, listPos, prefix), newItem)
      return
    }
  }

  const fromPos = childPos(oldList, listPos, prefix)
  const toPos = childPos(oldList, listPos, oldEnd)
  const nodes = newItems.slice(prefix, newEnd).map((j) => schema.nodeFromJSON(j))
  tr.replaceWith(fromPos, toPos, nodes)
}

/**
 * 現在の doc（ルートに単一の bulletList）を、新しい listItem 配列 newRoots へ最小差分でパッチする。
 * 変更があれば true（tr.docChanged）を返す。
 */
export function patchDoc(tr: Transaction, schema: Schema, newRoots: JSONContent[]): boolean {
  const top = tr.doc.firstChild
  if (!top || top.type.name !== 'bulletList') {
    const whole = schema.nodeFromJSON({ type: 'bulletList', content: newRoots })
    tr.replaceWith(0, tr.doc.content.size, whole)
    return tr.docChanged
  }
  patchBulletList(tr, schema, top, 0, newRoots)
  return tr.docChanged
}
