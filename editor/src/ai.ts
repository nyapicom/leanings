// AI に頼む処理の設定（ADR 0023）。どの AI を使えるか（Rust の ai_detect）と、ユーザーが決めた優先順位・有効無効。

import { T } from './i18n/index.ts'

/** 選べるモデル（ADR 0100） */
export interface AiModel {
  /** CLI に渡す名前 */
  id: string
  name: string
  /** 選べる推論の強さ */
  efforts: string[]
}

/** Rust の ai_detect が返す結果（見つけた CLI と探索した PATH 一覧。ADR 0144） */
export interface AiDetectResult {
  found: FoundAi[]
  searched: string[]
}

/** Rust の ai_detect が返す、知っている AI の CLI */
export interface FoundAi {
  id: string
  name: string
  path: string | null
  version: string | null
  /** モデルの候補（空なら名前を手で書く） */
  models: AiModel[]
  /** モデルを選ばないときに選べる推論の強さ（空なら CLI が受けない） */
  efforts: string[]
}

/** AI ごとに選んだモデルと推論の強さ（省けば CLI の既定） */
export interface AiChoice {
  model?: string
  effort?: string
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
  /** AI の id → 選んだモデルと推論の強さ（ADR 0100） */
  choice: Record<string, AiChoice>
}

export const emptyAiSettings: AiSettings = { order: [], disabled: [], custom: [], choice: {} }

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
  /** 知っている CLI のモデルの候補と推論の強さ（ユーザーのコマンドは空） */
  models: AiModel[]
  efforts: string[]
  /** 知っている CLI か（モデルを選べるか） */
  known: boolean
  /** 選んだモデルと推論の強さ */
  choice: AiChoice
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
      models: f.models ?? [],
      efforts: f.efforts ?? [],
      known: true,
      choice: s.choice?.[f.id] ?? {},
    })),
    ...s.custom.map((c) => ({
      id: c.id,
      name: c.name,
      available: true,
      detail: c.command,
      enabled: !s.disabled.includes(c.id),
      command: c.command,
      models: [],
      efforts: [],
      known: false,
      choice: {},
    })),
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

/** 選んだモデルで選べる推論の強さ（モデルが候補にない・選んでいないときは AI の既定の並び） */
export function effortsOf(e: AiEntry, model = e.choice.model): string[] {
  const m = model ? e.models.find((x) => x.id === model) : undefined
  return m ? m.efforts : e.efforts
}

/** モデルを変えた選択。推論の強さは新しいモデルが受けなければ外す */
export function withModel(e: AiEntry, model: string): AiChoice {
  const effort = e.choice.effort && effortsOf(e, model || undefined).includes(e.choice.effort) ? e.choice.effort : undefined
  return { model: model || undefined, effort }
}

/** 見せる名前：AI の名前に、選んだモデルと推論の強さを添える（例：Codex CLI · GPT-6.3-Astra low） */
export function aiLabel(e: AiEntry): string {
  const { model, effort } = e.choice
  const m = model && (e.models.find((x) => x.id === model)?.name ?? model)
  const tail = [m, effort].filter(Boolean).join(' ')
  return tail ? `${e.name} · ${tail}` : e.name
}

/** ai_run に渡す、使う AI */
export function providerOf(e: AiEntry) {
  return { id: e.id, command: e.command ?? null, model: e.choice.model ?? null, effort: e.choice.effort ?? null }
}
