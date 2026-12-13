// AI に頼む処理の設定（ADR 0023）。どの AI を使えるか（Rust の ai_detect）と、ユーザーが決めた優先順位・有効無効。

import { T } from './i18n/index.ts'

/** Rust の ai_detect が返す、知っている AI の CLI */
export interface FoundAi {
  id: string
  name: string
  path: string | null
  version: string | null
}

/** ユーザーが足した AI（コマンド。プロンプトは標準入力に渡し、答えは標準出力から読む） */
export interface CustomAi {
  id: string
  name: string
  command: string
}

export interface AiSettings {
  /** 優先順位（id の並び）。ない id は後ろに足す */
  order: string[]
  /** 使わない AI の id */
  disabled: string[]
  custom: CustomAi[]
}

export const emptyAiSettings: AiSettings = { order: [], disabled: [], custom: [] }

/** 一覧の1行 */
export interface AiEntry {
  id: string
  name: string
  /** 使えるか（CLI が見つかった、またはユーザーのコマンド） */
  available: boolean
  /** パスと版、またはコマンド */
  detail: string
  enabled: boolean
  /** ユーザーのコマンド（知っている CLI なら undefined） */
  command?: string
}

/** 優先順位の順に並べた AI の一覧 */
export function aiEntries(found: FoundAi[], s: AiSettings): AiEntry[] {
  const all: AiEntry[] = [
    ...found.map((f) => ({
      id: f.id,
      name: f.name,
      available: !!f.path,
      detail: f.path ? [f.version, f.path].filter(Boolean).join('　') : T.app.notFound,
      enabled: !s.disabled.includes(f.id),
    })),
    ...s.custom.map((c) => ({ id: c.id, name: c.name, available: true, detail: c.command, enabled: !s.disabled.includes(c.id), command: c.command })),
  ]
  const rank = (id: string) => {
    const i = s.order.indexOf(id)
    return i < 0 ? s.order.length : i
  }
  // 順位のないものは元の並び（知っている CLI → ユーザーのコマンド）のまま後ろに
  return all.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e.id) - rank(b.e.id) || a.i - b.i).map((x) => x.e)
}

/** 使う AI：優先順位の高い順で、有効で使えるもの */
export function firstAi(entries: AiEntry[]): AiEntry | undefined {
  return entries.find((e) => e.enabled && e.available)
}

/** 一覧の i 番目を d（-1 上、+1 下）に動かした優先順位 */
export function moveAi(entries: AiEntry[], i: number, d: number): string[] {
  const ids = entries.map((e) => e.id)
  const j = i + d
  if (j < 0 || j >= ids.length) return ids
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  return ids
}
