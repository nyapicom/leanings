// ワークスペースの外部ファイル変更の判定ロジック（ADR 0125）。
// 自己書き込みを lastTexts との内容比較で除外し、安全に自動リロードできるかを判定する。

export interface ExternalChangeSummary {
  /** Leanings 文書ファイル（`import Leanings` を含む、または管理対象だったファイル）の追加・変更・削除 */
  docChanged: string[]
  /** 文書以外の補助 `.lean` ファイル（ユーザー定義モジュール等）の変更 */
  auxChanged: string[]
}

/**
 * ディスク上の文書一覧（path -> 内容）とアプリが知っている最後の正本（lastTexts）を比較し、
 * 外部で本当に変わったファイルを分類する。自己書き込みは内容一致で自動的に除外される。
 */
export function classifyExternalChanges(
  lastTexts: ReadonlyMap<string, string>,
  diskDocs: ReadonlyMap<string, string>,
  notifiedPaths: readonly string[] = [],
): ExternalChangeSummary {
  const docSet = new Set<string>()
  for (const [p, disk] of diskDocs) {
    if (lastTexts.get(p) !== disk) docSet.add(p)
  }
  for (const [p, prev] of lastTexts) {
    // すでに空文字列として追跡している分割ファイルが消えた場合は実質変化なし
    if (!diskDocs.has(p) && prev !== '') docSet.add(p)
  }
  const auxSet = new Set<string>()
  for (const p of notifiedPaths) {
    if (!diskDocs.has(p) && !lastTexts.has(p)) auxSet.add(p)
  }
  return {
    docChanged: [...docSet].sort(),
    auxChanged: [...auxSet].sort(),
  }
}

export interface AutoReloadCheck {
  loading: boolean
  syncing: boolean
  hasUnsavedLocal: boolean
  hasActiveAi: boolean
  isComposing: boolean
}

/**
 * 外部変更をユーザー確認なしで安全に自動リロードできるか。
 * ローカルに未保存編集がある・保存中・AI 実行中・IME 変換中のいずれかなら false。
 */
export function canAutoReloadExternal(state: AutoReloadCheck): boolean {
  return !state.loading && !state.syncing && !state.hasUnsavedLocal && !state.hasActiveAi && !state.isComposing
}
