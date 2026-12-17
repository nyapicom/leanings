// 日本語の文言（正）。en.ts は同じ形（型 Dict）で書く。
// 値は文字列か、埋め込むものを受け取る関数。表示の層の文言と、AI のプロンプトに足す書き方を含む。
export const ja = {
  common: {
    error: (e: string) => `エラー：${e}`,
    errorPrefix: 'エラー',
    close: '閉じる（Esc）',
    empty: '（空の文）',
    emptyShort: '（空）',
    none: '（なし）',
    sep: '、',
    dot: '・',
    noCursor: '文にカーソルがない',
    noDoc: '文書がない',
    notOpen: '文書を開いていない',
    quote: (s: string) => `「${s}」`,
  },
  /** 子の関係の名前（ADR 0006〜0050） */
  /** 宣言しなくても使える関係の呼び方（ADR 0099） */
  presetRel: { order: '順序' },
  rel: {
    premise: '前提',
    '∋': '例',
    '+': '裏付け',
    '-': '反証',
    '∖': '限定',
    '•': 'その他',
  },
  /** ⌥1〜⌥7 の名前（パレット） */
  relSet: {
    premise: '前提',
    '+': '裏付け',
    '∋': '例示',
    '-': '反証',
    '∖': '限定',
    '•': 'その他',
  },
  targets: {
    sentence: 'カーソルの文',
    subtree: 'カーソルの文とその下',
  },
  app: {
    pickBackup: 'バックアップの方式（後から設定のワークスペースの節で変えられる）',
    backupSet: (m: string) => `バックアップ：${m}`,
    pickRestore: 'どの時点に戻すか（今の中身も版に残るので、戻したことも取り消せる）',
    backupAt: (t: number) => new Date(t * 1000).toLocaleString('ja-JP'),
    backupFiles: (n: number) => `その後に書き換えたファイル ${n} 個を戻す`,
    noBackups: '戻せる版がまだない',
    restored: (n: number) => `${n} 個のファイルを戻した`,
    autoCommitFailed: (e: string) => `自動コミットできなかった：${e}`,
    pickMoveTo: 'どの文の子に移すか',
    pickRefTo: 'どの文の子に参照を置くか',
    movedTo: (t: string) => `「${t}」の子に移した`,
    refPlaced: (t: string) => `「${t}」の子に参照を置いた`,
    cannotPlace: '移す文の子孫には置けない',
    starting: '起動中…',
    checking: '確かめ中…',
    preparingLean: 'Lean を用意している（初めての版は取ってくるので数分かかる）…',
    noLean: 'Lean（elan）が入っていない。入れると、このワークスペースを開ける',
    installLean: 'Lean を入れる',
    installLeanAsk: 'Lean の版を管理する elan を、公式のスクリプト（github.com/leanprover/elan）で ~/.elan に入れる。Lean 本体は初めて使うときに取ってくる（数百 MB）。入れる？',
    installingLean: 'Lean（elan）を入れている…',
    chooseOrCreate: 'ワークスペースを開いていない。新しく作るか、フォルダを開く',
    emptyWorkspace: 'このフォルダにはまだ文がない。書き始めると保存する',
    mathlibAsk: 'Mathlib（Lean の数学のライブラリ）を github.com/leanprover-community/mathlib4 から取ってきて、このワークスペースの文書で使えるようにする。初回は数 GB を取ってくるので数分かかり、ワークスペースに約 7 GB を使う。取ってきたら、import するモジュールを選ぶ（例：実数なら Mathlib.Data.Real.Basic）。選んだモジュールだけを読むので、ファイルを開くのは 1〜数秒で済む。使う？',
    pickMathlibModule: 'import する Mathlib のモジュール（例：Mathlib.Data.Real.Basic。文書のファイルすべてが import する）',
    pickMathlibRemove: '外す Mathlib のモジュール',
    mathlibWhole: '全体。重い（開くのに数十秒かかることがある）',
    noMathlibModules: 'Mathlib のモジュールをまだ選んでいない',
    mathlibPhase: {
      start: () => 'Mathlib を取ってきている…',
      clone: (name: string) => `Mathlib と依存先を取ってきている（${name}）`,
      build: () => '取ってくる道具をビルドしている',
      download: () => 'ビルド済みのファイルを取ってきている',
      decompress: () => 'ファイルを展開している',
    },
    mathlibRatio: (label: string, done: number, total: number, pct: number) => `${label} ${done}/${total}（${pct}%）`,
    loadingWorkspace: 'ワークスペースを読み込んでいる…',
    loadingFiles: (done: number, total: number) => `ファイルを Lean で確かめている（${done}/${total}）…`,
    loadingTitle: (name: string) => (name ? `「${name}」を読み込み中` : '読み込み中'),
    fetchingMathlib: 'Mathlib を取ってきている（初回は数分）…',
    chooseWorkspace: 'ワークスペース（フォルダ）を選ぶ',
    newWorkspace: '新しいワークスペースの場所と名前',
    newWorkspaceName: 'Leanings',
    sentenceDetail: '文',
    noWorkspace: 'ワークスペースを開いていない',
    commandFile: (p: string) => `コマンド：${p}（書き換えたら、設定の「読み直す」かパレットを開き直す）`,
    noAi: '使える AI がない。設定（⌘,）の AI で確かめる',
    emptySentence: '空の文',
    jobTitle: (cmd: string, target: string, n: number, ai: string) => `${cmd}（${target}${n ? ` ${n} 文` : ''}・${ai}）`,
    queued: (name: string) => `「${name}」と範囲が重なるので、終わったら動かす`,
    targetGone: (name: string) => `「${name}」の対象の文がなくなったので、やめた`,
    jobDone: (name: string) => `「${name}」が終わった（行末か上の印から結果を開く）`,
    notifyTitle: (name: string) => `${name}が終わった`,
    notifyBody: (where: string, n: number | undefined, error: boolean) =>
      `${where}：${n ? `案 ${n} 件` : error ? 'エラー' : '結果あり'}`,
    jobWaiting: (name: string) => `⏳ ${name} を待っている`,
    jobRunning: (name: string) => `⟳ ${name} を実行中`,
    jobFinished: (name: string, n: number) => `✓ ${name}：${n ? `案 ${n} 件を見る` : '結果を見る'}`,
    staleEdit: '頼んだ後に文が変わったので入れない',
    lockedEdit: (name: string) => `「${name}」の実行中の範囲なので入れない`,
    staleSkipped: (n: number) => `頼んだ後に変わった文への案 ${n} 件は入れなかった`,
    commandWithTarget: (cmd: string, target: string) => `${cmd}（${target}）`,
    pickAi: (cmd: string) => `どの AI で：${cmd}`,
    notFound: '見つからない',
    workspaceTitle: (ws: string) => `ワークスペース：${ws}（押すと切り替える）`,
    workspace: 'ワークスペース',
    jobChipActive: (title: string, waiting: boolean) => `${title}（${waiting ? '待っている' : '実行中'}。押すと範囲へ）`,
    jobChipDone: (title: string) => `${title}（押すと結果を開く）`,
    jobChipEdits: (n: number) => `：案 ${n}`,
    settings: '設定（⌘,）',
    settingsLabel: '設定',
    showPanel: '右の欄（選択中の文・問題・Lean のソース）を出す（⌥⌘B）',
    hidePanel: '右の欄を隠す（⌥⌘B）',
    panelLabel: '右の欄',
    crumbs: 'ズームしている場所',
    crumbsRoot: 'ワークスペース全体（⌘⇧. で1段戻る）',
    whole: '全体',
    selected: '選択中の文',
    putCursor: '文にカーソルを置く',
    problems: '問題',
    noProblems: 'なし',
    line: (n: number, msg: string) => `${n} 行目：${msg}`,
    scopeCycle: (by: string, uses: string) => `「${by}」の形式化・証明が「${uses}」を使うが、文の入っているファイルが互いに import しあうことになるので使えない（スコープの循環）`,
    fixCycle: '文を移して直す',
    fixCycleTitle: (moved: string, n: number) => `「${moved}」${n > 1 ? `ほか ${n - 1} 文` : ''}の置き場（ファイル）を移して、使えるようにする。証明が仮定にできる文の範囲も変わる。⌘Z で戻せる`,
    cycleFixed: (n: number) => `${n} 文の置き場を移した（⌘Z で戻す）`,
    noCycleFix: '文を移すだけでは直せない。形式化・証明の参照を見直す',
    fileLine: (file: string, n: number, msg: string) => `${file} ${n} 行目：${msg}`,
    leanSource: 'Lean のソース',
  },
  cmd: {
    moveTo: '移す先の文を選んで移す…',
    refTo: '選んだ文の子に参照を置く…',
    openDoc: '文を探す…',
    openWorkspace: 'ワークスペース（フォルダ）を開く…',
    newWorkspace: '新しいワークスペース…',
    useMathlib: 'このワークスペースで Mathlib を使う…',
    stopMathlib: 'このワークスペースで Mathlib を使わない',
    addMathlibModule: 'Mathlib のモジュールを足す…',
    removeMathlibModule: 'Mathlib のモジュールを外す…',
    refreshDocs: 'ワークスペースを読み直す',
    restoreWelcome: '説明の文書を入れる',
    backupMode: 'バックアップの方式を選ぶ…',
    restoreBackup: '以前の版に戻す…',
    reloadLean: 'Lean で確かめ直す（ワークスペースを読み直す）',
    aiSuffix: (title: string) => `${title}（AI）`,
    runWith: 'AI を選んでコマンドを実行…',
    pickCommand: 'どのコマンドを',
    cancel: '実行中・待っている AI のコマンドをやめる…',
    nothingRunning: '実行中のものがない',
    pickCancel: 'どれをやめるか（結果を捨て、範囲を書き換えられるようにする）',
    aiCommands: 'AI のコマンドの設定…',
    aiSettings: 'AI の設定（使う AI と優先順位）…',
    settings: '設定を開く…',
    showPanel: '右の欄を出す',
    hidePanel: '右の欄を隠す',
    language: '表示の言語を変える…',
    pickLanguage: '表示の言語（変えると窓を読み直す）',
    langAuto: 'OS に合わせる',
    claim: '主張する',
    unclaim: '主張をやめる',
    dropUnused: '証明に不要な前提を組から外す',
    noUnused: 'カーソルの文（または親）の組に、証明に不要な前提がない',
    setRel: (name: string) => `親との関係を「${name}」にする（選んだ行すべて）`,
    showSupports: '前提と裏付けをすべて出す',
    foldSupports: '前提と裏付けをすべて畳む',
    zoomIn: 'カーソルの文にズームする',
    zoomOut: 'ズームを1段戻す',
    notZoomed: 'ズームしていない',
    historyBack: '移動の履歴を戻る',
    historyForward: '移動の履歴を進む',
    noHistory: '履歴がない',
    zoomReset: 'ズームをやめる（文書全体を見る）',
    hideLean: 'Lean のソースを隠す',
    showLean: 'Lean のソースを見る',
  },
  palette: {
    findCommand: 'コマンドを探す',
    findDoc: '文を探す（> を打つとコマンド）',
    noMatch: '合うものがない',
    noCommand: '合うコマンドがない',
    noDoc: '合う文がない',
  },
  search: {
    placeholder: '文書の中を探す',
    notFound: '見つからない',
    prev: '前の文（⇧Enter・⇧⌘G）',
    next: '次の文（Enter・⌘G）',
  },
  settings: {
    title: '設定',
    general: '一般',
    ai: 'AI',
    commands: 'AI のコマンド',
    workspace: 'ワークスペース',
    language: '表示の言語',
    languageNote: '変えると窓を読み直す。組み込みの AI のコマンドと、AI に渡す書き方もこの言語になる。',
    aiHead: '使う AI と優先順位',
    detecting: '探している…',
    detectAgain: 'もう一度探す',
    aiNote: (first: string) => `上から順に、使えて有効な最初の AI を使う。いま使うのは ${first}。行を選んで ⌥↑↓ で動かし、Space で使う・使わないを切り替える。モデルと推論の強さは行の右で選ぶ（「既定」なら CLI の設定のまま）。`,
    model: 'モデル',
    modelName: 'モデルの名前（空なら CLI の既定）',
    modelDefault: '既定のモデル',
    effort: '推論の強さ',
    effortDefault: '既定の強さ',
    up: '上へ（⌥↑）',
    down: '下へ（⌥↓）',
    use: '使う（Space）',
    removeTitle: '消す（Delete）',
    remove: '消す',
    addAi: 'ほかの AI を足す：プロンプトを標準入力で受け取り、答えを標準出力に出すコマンド（ログインシェルで動かす。例：',
    addAiEnd: '）',
    name: '名前',
    command: 'コマンド',
    add: '足す',
    mathlib: (on: boolean): string =>
      on
        ? 'このワークスペースは Mathlib を使う。文書のファイルはすべて、次のモジュールを import する（その依存先も使える）。使わなくしても、取ってきたもの（.lake/packages）は残る。'
        : 'このワークスペースは Lean の標準ライブラリだけを使う。Mathlib を使うと、数学の定義と定理を形式化・証明で使える（数 GB を取ってくる）。',
    removeModule: '外す',
    relations: '関係',
    relHead: '書き手が宣言した関係',
    relNote: '前提・裏付けなどのほかに、子の関係を足す。親との関係（右の欄）で選べる。記録だけで、Lean の推論にはならない。描き方：ふつうの子・列（書いた順に番号を振り、タイムラインのように描く）・添える（小さく描く。出典など）。',
    relNone: 'まだない',
    relName: '名前（英字。正本に書く）',
    relLabel: '呼び方',
    relSymbol: '記号',
    relStyles: { tree: 'ふつうの子', order: '列（タイムライン）', aside: '添える' },
    relPreset: '組み込み（宣言しなくても使える。同じ名前で宣言すると置き換わる）',
    relBadName: '名前は英字で始まる英数字と _ だけ。同じ名前は使えない',
    wsHead: 'ワークスペース（文書を探すフォルダ）',
    backupHead: 'バックアップ',
    backupModes: { files: 'ファイルに版を残す', 'git-auto': 'git で自動コミット', 'git-manual': 'git で手動' } as Record<string, string>,
    backupNotes: {
      files: '書き換える前の版を .leanings/history/ に残す（1時間ごとに1つ、7日分）。「以前の版に戻す…」で戻す。',
      'git-auto': '書くのが止まって5分たったとき・ワークスペースを替えるとき・窓を閉じるときに、ワークスペースの中をコミットする。リポジトリでなければ git init する。',
      'git-manual': 'エディタは何もしない。自分で git を使う。',
    } as Record<string, string>,
    noGit: 'git が見つからない（Xcode の開発ツールを入れると使える）',
    wsNotOpen: '（開いていない）',
    wsDocs: (n: number) => `ファイル（import Leanings を含む .lean。まとめて1つの文書として見せる）：${n} 件`,
    openFolder: 'フォルダを開く…',
    noWorkspace: '（ワークスペースを開いていない）',
    reload: '読み直す',
    commandsNote1: 'パレット（⌘⇧P）から呼べる。組み込みのものと、ワークスペースの ',
    commandsNote2: ' に置いた .md ファイル。ファイルの頭の ',
    commandsNote3:
      ' の間に title・output（report か edits）・targets（edits なら書き換えてよいもの edits も）を書き、残りに AI への手順を書く。組み込みのものを写して書き換えると、写したものが組み込みに代わる。行を選んで Enter で中身を見る。',
    scopes: { text: '本文', children: '子', arrange: '子の並び', formal: '形式化', proof: '証明' },
    outputEdits: (scopes: string) => `書き換え案（${scopes}）`,
    outputReport: '報告',
    builtin: '組み込み',
    copyTitle: 'ワークスペースに写して書き換える',
    copy: '写して書き換える',
    openTitle: '既定のアプリで開く',
    open: '開く',
    newCommand: '新しいコマンドの雛形を作る',
  },
  panel: {
    defs: '定義で使っている文（名前・定義。変わると中身が変わる）',
    usedBy: 'この文を定義で使っている文（この文の形式化を変えると中身が変わる）',
    relLabels: {
      premise: '∵ 前提（親を導く）',
      '+': '+ 裏付け（親を支えるが導かない）',
      '∋': '∋ 例示（子は親（概念）の一例）',
      '-': '− 反証（子は親に反する。導かない）',
      '∖': '∖ 限定（子は親の例外。親は典型的に言える）',
      '•': '• その他（補足・説明など）',
    },
    locked: (name: string) => `「${name}」の実行中なので、この文は書き換えられない`,
    claim: '主張する',
    theorem: '定理（前提をたどってすべて証明済み）。主張しなくても ⊢ を緑で出す',
    formalTitle: 'Lean の項。名詞なら述語でよい。`∷ 型` で名前を置く（ADR 0081）',
    formal: '形式化',
    formalPlaceholder: '例：∀ x, 食器 x → 耐久財 x',
    staleBoth: (prev: string) => `形式化した後に本文と限定（∖）が変わった（前の本文：「${prev}」）`,
    staleText: (prev: string) => `形式化した後に本文が変わった（前の本文：「${prev}」）`,
    staleQualifiers: '形式化した後に限定（∖）が変わった',
    staleFix: '誤訳を直す',
    staleKeep: '合っている',
    proofTitle: 'Lean の項。文書の文を仮定 h_<ID> に置いて確かめ、使った文を前提の組にする',
    proof: '証明',
    proofPlaceholder: '例：⟨‹s_a›, h_s_b⟩\nby simp_all',
    proved: (used: string | null) => `証明済み。${used ? `使った前提：${used}` : '前提なしで成り立つ'}`,
    conditional: (xs: string) => `条件付き（前提がまだ定理でない：${xs}）`,
    formalizeFirst: '文を形式化（✓）すると証明を書ける',
    parentTitle: (p: string) => `親：${p}`,
    relation: '親との関係',
    equivTitle: '前提が1つだけの組でたどって、互いに導ける文。類の中の前提の組は本文の木に描かず、⇔ でまとめる',
    equiv: '同値（⇔）',
    equivProved: (allTheorems: boolean) =>
      `同値は証明済み（⇔ が緑）。${allTheorems ? '類の文はどれも定理' : 'どれかが定理かは別（どれかが定理になれば、ほかも定理になる）'}`,
    equivWritten: '同値は書いただけ（類の中の前提の組に証明していないものがある）',
    places: '出てくる場所',
    root: '根（ほかの文の子ではない）',
    placeOf: (parent: string, sym: string) => `「${parent}」の ${sym}`,
    premisesTitle: '組ごとに、組の前提がすべて成り立てばこの文が成り立つ',
    premises: '前提',
    group: (n: number) => `組 ${n}`,
    groupProvedConditional: '証明済み（条件付き）',
    groupProved: '証明済み',
    groupDraft: '証明を書きかけ',
    groupAccepted: '引き受け（⇐）',
    unused: (xs: string) => `証明はこの前提を使っていない（要らない）：${xs}`,
    dropUnusedTitle: '組から外し、その他（•）の子にする（ADR 0059）',
    dropUnused: '組から外す',
    groupProofPlaceholder: '証明（Lean の項）。例：\nby\nintro h1 h2\nexact …',
    groupUnformal: (xs: string) => `組の文がすべて形式化（✓）されると証明を書ける。未形式化：${xs}`,
    addToGroup: 'この組に前提を追加…',
    addGroup: '別の組（別の導き方）で前提を追加…',
    addPremise: '前提を追加…',
    foundation: 'この文が乗っているもの',
    typical: (xs: string) => `例外なくではなく、典型的に言える（例外：${xs}）`,
    typicalFormal: '例外なくではなく、典型的に言える（例外の述語で形式化している）',
    normalSelf: (xs: string) => `典型性の仮定：「${xs}」の例外でないと仮定している（証明できない。書き手が引き受ける）`,
    normal: '典型性の仮定（例外でないと仮定して、典型的な法則を当てはめている）',
    theoremPlain: '定理（条件なしで言える）',
    noPremises: '前提がない（この文そのものを引き受けている）',
    cyclicOnly: '前提が循環しており、土台になる文がない',
    unprovenSelf: 'この文への導きは Lean で確かめていない（⇐ を引き受けている）',
    assumed: '根拠のない前提（形式化して仮定に置いている）',
    unformal: '根拠のない前提（未形式化）',
    unproven: '確かめていない導き（⇐ を引き受けている）',
    settled: '定理になっている土台',
    typicalPremises: '例外のある前提（典型的にしか言えない。例外に当たれば上も言えない）',
    alternatives: '組が複数ある文があり、どれか1つの組が成り立てばよいので、すべてが要るとは限らない',
    dependents: 'この文を土台にしているもの',
    noDependents: 'この文を前提・裏付けにしている文はない',
    fallen: 'この文が崩れると倒れる',
    shaken: '前提の組は崩れるが、別の組で残る',
    lessSupport: '裏付けが減る（導かないので、ここで止まる）',
  },
  result: {
    placesHelp: '移す先の候補（上ほど良い）。↑↓ で選び、Enter か「ここへ移す」でその文の子に移す（⌘Z で戻せる）',
    placeHere: 'ここへ移す',
    placed: '移した',
    apply: (n: number) => `選んだ ${n} 件を入れる（⌘Enter）`,
    discardTitle: '結果を捨てる',
    discard: 'やめる',
    hideTitle: '裏で続く。上の印から開き直せる',
    hide: '隠す（Esc）',
    applied: '入れた（⌘Z で戻せる）',
    appliedModules: '入れた（Mathlib のモジュールを追加して読み直した）',
    applyingModules: 'Mathlib のモジュールを追加してワークスペースを読み直している…',
    addModule: 'Mathlib 追加',
    modulesHelp: '追加する Mathlib のモジュール（ワークスペースのファイルすべてが import し、適用時に読み直す）',
    checking: 'Lean で確かめている…',
    editsHelp:
      '書き換え案（Lean で確かめた。新しく出たエラーだけを示す）。↑↓ で選び、Space で入れる・入れないを切り替える。新しい文を外すと、その下の新しい文も外れる',
    before: '前',
    afterApplied: '後（入れた）',
    after: '後（選んだ案を入れると）',
    statusChecking: '確かめ中…',
    statusOk: 'Lean で通る',
    statusError: 'Lean のエラー',
    statusUnknown: '入れられない',
    combined: '案をすべて入れると、ほかに次のエラーが出る（Lean で確かめた）：',
    attach: '行に付ける（⌘Enter）',
    attachReplace: '行の今の HTML と置き換える（⌘Enter）',
    attached: '行に付けた（行の下に出る。右上の ✕ で外せる）',
    viewHelp: (text: string) => `「${text}」の行に付ける HTML の下見（中から外へは通信できない）`,
  },
  run: {
    thinking: (ai: string) => `${ai} が考えている…（1〜数分かかる）`,
    outside: (xs: string) => `（対象の外の文の子の並びの案を除いた：${xs}）\n\n`,
    retrying: (ai: string, n: number) => `Lean のエラーを ${ai} に渡して直させている（${n} 回目）…`,
    retryAnswer: (n: number) => `（Lean のエラーを渡した ${n} 回目の答え）`,
    cannotCheck: (e: string) => `確かめられない：${e}`,
    unknownModule: (mod: string, cands: readonly string[]) =>
      cands.length
        ? `このバージョンの Mathlib にモジュール ${mod} はない（近いモジュール：${cands.join('・')}）`
        : `このバージョンの Mathlib にモジュール ${mod} はない`,
    noHtml: '（答えに HTML がなかった）',
  },
  edits: {
    newSentence: '新しい文',
    arrange: '子の並び',
    text: '本文',
    addChildren: '子を足す',
    textAndChildren: '本文と子',
    textAndArrange: '本文と子の並び',
    formal: '形式化',
    proof: '証明',
    groupProof: (g: string) => `組の証明 ⇐ ${g}`,
    unknownRefs: (xs: string) => `知らない文を指している：${xs}`,
    orphanNew: 'どの文からも指されていない新しい文',
    notInDoc: '文書にない文',
    lost: (xs: string) => `どの文からも指されなくなる：${xs}`,
    noGroup: 'その前提の組は文書にない',
    noChildren: '（子なし）',
    newSentenceParen: '（新しい文）',
    unformal: '（未形式化）',
    noProof: '（証明なし）',
    premiseOf: (x: string) => `${x} の前提`,
    itemOf: (x: string, kind: string) => `${x} の${kind}`,
    premiseGroup: (xs: string) => `⇐ 前提の組：${xs}`,
    claimed: '⊢ 主張',
    item: (sym: string, kind: string, x: string) => `${sym} ${kind}：${x}`,
    whereImport: (mod: string) => `import ${mod}`,
    whereFormal: (id: string) => `${id} の形式化`,
    whereProof: (id: string) => `${id} の証明`,
    whereLine: (id: string) => `${id} の本文の行`,
    whereOutside: (n: number) => `文の外（${n} 行目）`,
    errorLine: (where: string, msg: string) => `- ${where}：${msg}`,
  },
  layout: {
    cycle: (s: string) => `「${s}」はどの根からもたどれない（関係が循環している）ので、根に出した`,
    missing: (p: string, sym: string, id: string) => `「${p}」${sym} ${id}：${id} の文がワークスペースにない`,
    oddItem: (p: string, sym: string, c: string, example: boolean) =>
      `「${p}」${sym}「${c}」：「${c}」は「${p}」から導かれるので、${example ? '例示' : '裏付け'}としてはおかしい`,
  },
  editor: {
    basis: '前提',
    basisOr: 'または',
    /** 使った定義の子の札と、畳んだ数の印（ADR 0104） */
    defMark: '定義',
    basisJump: 'この文へ移る（論証の中で出す）',
    basisEdit: '押してここで直す（Enter で決める・Esc でやめる・↑↓ で次の前提へ）。→ でこの文へ移る',
    claimDefinition: '定義の文（形式化が命題でない。真偽を持たない）は主張にできない',
    lockedRange: (name: string) => `「${name}」の実行中の範囲なので書き換えられない`,
    staleMark: '形式化を確認',
    staleMarkTitle: (reason: string) => `${reason}。押すと右の欄を開く`,
    fold: '畳む（⌘↑）',
    openHere: 'ここで開く（⌘↓）',
    showSupports: '前提・裏付けを出す（⌘↓）',
    showDefs: '使った定義を出す（⌘↓）',
    foldSupports: '前提・裏付けを畳む（⌘↑）',
    running: (name: string) => `${name} を実行中（書き換えられない）`,
    openResult: '結果を開く',
    newSentence: (q: string) => `新しい文：${q}`,
    unusedPremise: '証明に不要',
    refutesTheorem: '定理への反証',
    typical: '典型的に',
    viewTitle: '付けた HTML',
    viewFold: '畳む',
    viewOpen: '開く',
    viewRemove: '外す',
    imageRemove: '画像を外す',
  },
  commands: {
    badOutput: (x: string) => `output は report・edits・place・html のどれか（${x}）`,
    badTargets: (xs: string, all: string) => `知らない targets：${xs}（${all}）`,
    badEdits: (xs: string, all: string) => `知らない edits：${xs}（${all}）`,
    emptyBody: '手順（本文）が空',
    errSep: '。',
    template: `---
title: 新しいコマンド
output: report                # report（報告を出す）・edits（書き換え案。エディタが Lean で確かめ、差分を見せる）・place（対象の文を移す先の候補）・html（カーソルの文の行に付ける HTML。図やデモ）
targets: sentence, subtree    # sentence（カーソルの文。行を選んでいればその文たち）・subtree（カーソルの文とその下）
# edits: formal, proof        # output が edits のとき、書き換えてよいもの：text（本文）・children（子の文を足す）・arrange（子の並びを置き換える。今ある文の本文は変えない）・formal（形式化）・proof（証明）。既定は formal, proof
---
# AI への手順

ここに、AI にしてほしいことを書く。文書の中身（Lean のソース）、対象の文、今の Lean のエラーはエディタがプロンプトに入れる。
output が edits なら、Leanings の形式化・証明の書き方と、書き換え案の返し方もエディタが足す。
`,
  },
  lsp: {
    notInLake: (p: string) => `Lake プロジェクトの中にない（lakefile のあるフォルダの下に置く）：${p}`,
    notOpen: (p: string) => `言語サーバーに開いていない：${p}`,
  },
  /** AI に渡すプロンプト（commands.ts）。書き方の説明はこの言語で渡す */
  prompt: {
    /** mathlib：Mathlib を使うワークスペースなら import しているモジュール（0 件なら空配列）、使わないなら null（ADR 0070・0113） */
    leaningsSpec: (mathlib: readonly string[] | null) => `## Leanings の形式化と証明

- 文 \`<ID>\` は同名の定数になる。未形式化の文は中身のない命題（\`Stmt "…"\`）。
- \`sentence <ID> ≝ <項>\`：文の形式化。命題なら \`Prop\` の項、名詞・概念なら述語（例：\`fun n : Nat => …\`）でよい。項の中でほかの文の ID を定数として使える（名詞・概念の文を述語として形式化し、ほかの文から使うとよい）。
- \`sentence <ID> ∷ <型>\`：名前を置く文（ADR 0081）。場面の「ある関係」「ある人」など、複数の文で共有する、中身の分からないものを置く（例：\`sentence s_abc ∷ Fin 3 → Fin 3 → Prop\`）。Lean の \`def\`・\`opaque\` などで名前を直接置かない（ファイルをまたいで衝突しうる）。
- 条件つきの主張（「…とする」「…なら」の下の文）は、条件を形式化の中に書き込まない。条件は条件の文の形式化にし、結論はその条件の文を仮定 \`h_<ID>\` として使って証明する（前提の組として文書に出る。条件を形式化に埋めると、結論が無条件の定理に見える）。
- \`sentence <ID> := <証明>\`：文の証明（ADR 0019）。文書のほかの文をすべて仮定 \`h_<ID>\`（例：\`h_s_abc\`）に置いた文脈で、文の形式化を証明する。形式化した文の仮定は中身を開いてある。実際に使った仮定が前提の組になり、文書の矢印になる。目標も使う前提も形式化されていないと証明できない。仮定を使わない証明もよい（前提のない事実を示す）。
- 定理（ADR 0020・0054）：前提のない証明か、前提がすべて定理の証明がある文は定理になる。証明のない形式化した文は仮定のままで、それに支えられた文は条件付き（定理にならない）。
- \`sentence <ID> ⇐ <前提の ID …> := <証明>\`：文書に書いてある前提の組の証明（\`<前提1> → … → <ID>\` の項）。文書にある組の証明を直すときだけ使う。新しく書くときは \`:=\` の形。
- 本文の \`[[ID]]\` はリンク先の文を指す（意味はリンク先の本文で読む）。
- 量化・範囲・条件・否定・主張の強さを本文どおりに写す。「典型的には」「ふつうは」は \`→\` にしない。限定（\`∖\`）の子を持つ文も典型的に言える文で、例外なく言えるようには形式化しない：例外を列挙できるなら条件から除き（\`∀ x, Bird x → ¬ Penguin x → Flies x\`）、列挙できないなら自分の例外の述語を条件から除く（\`∀ x, Bird x → ¬ 例外 s_a x → Flies x\`。s_a はその文の ID。\`例外 s_a x\` は「x は文 s_a の例外」で、証明も反証もできない）。典型的な文を個体に当てはめる証明は、「t は s_a の例外でない」（\`¬ 例外 s_a t\`）と形式化した文を前提の組に入れる（典型性の仮定。書き手が引き受ける）。例外を述べる限定の子は \`∀ x, Penguin x → 例外 s_a x\` と形式化できる。経験則・価値判断・曖昧な文は無理に形式化しない。
- ${
      mathlib !== null
        ? mathlib.length
          ? `Lean 4 の標準ライブラリと Mathlib を使える。文書が今 import しているモジュール（${mathlib.map((m) => `\`${m}\``).join('・')}）とその依存先に加えて、ほかのモジュールにしかない定義・定理が要るなら \`leanings-edits\` ブロックに \`import Mathlib.…\` を1行ずつ書いて追加を提案できる（エディタがそれを足して Lean で確かめ、ユーザーが選ぶ）。必要な最小限の具体的なモジュールだけを提案し、\`import Mathlib\` 全体は避ける。数学の概念は Mathlib の定義を使う。`
          : `Lean 4 の標準ライブラリと Mathlib を使える（まだ import している Mathlib のモジュールはない）。Mathlib の定義・定理が要るなら \`leanings-edits\` ブロックに \`import Mathlib.…\` を1行ずつ書いて追加を提案できる（エディタがそれを足して Lean で確かめ、ユーザーが選ぶ）。必要な最小限の具体的なモジュールだけを提案し、\`import Mathlib\` 全体は避ける。数学の概念は Mathlib の定義を使う。`
        : 'Lean 4 の標準ライブラリだけを使う（Mathlib はない。`omega`・`decide`・`simp`・`grind` などは使える）。'
    }\`sorry\`・\`axiom\` は使わない。
- 論証の筋は本文と文書の構造（前提の組・子の文）に従う。示したい文を前提の文から導く方が、文書の矢印が論証を表す。`,
    relationsSpec: (lines: string) => `## 宣言した関係

次の関係も子に使える（組み込みと、書き手が宣言したもの）。親の側に \`⟨<名前>⟩ <ID>\` と書く（例：\`sentence s_p "…" ⟨order⟩ s_1 ⟨order⟩ s_2\`）。記録だけで、Lean の推論にはならない。合うときだけ使う。
${lines}`,
    relationLine: (name: string, label: string, symbol: string, style: string) => `- \`⟨${name}⟩\`：${label}（記号 ${symbol}、${style}）`,
    textSpec: `## Leanings の文の本文

- 文書は文の木。1つの文（行）は \`sentence <ID> "<本文>" …\` の1行で、後ろに関係が並ぶ：\`⊢\`（書き手が主張している）、\`⇐ <前提の ID …>\`（前提の組。組どうしは「または」）、\`∋ <ID>\`（例。子は親の概念を満たす）、\`+ <ID>\`（裏付け。帰納で導かない）、\`- <ID>\`（反証。子は親に反する反例・反対の根拠。導かない）、\`∖ <ID>\`（限定。子は親の例外。親は例外なくではなく典型的に言える）、\`• <ID>\`（その他の子）。関係は親の側に書く。
- 本文は自然言語の1文（短い段落でもよい）。文書の本文と同じ言語で書く。\`[[<ID>]]\` でほかの文を指せる（文書にある ID だけ）。
- 本文の書き換えでは、関係・形式化・証明は変わらない（変えられない）。`,
    childrenSpec: `## 子の文を足す

- 文の行の後ろに関係を書くと、その関係を**足す**（今ある関係は書かなくても残り、外せない）。例：\`sentence s_abc "今の本文" + new_1 ∋ new_2\`。
- 新しい文は、文書にない仮の ID（\`new_1\`・\`new_2\` …。英数字と \`_\`）で同じ形に書く。新しい文にも子を足せる（孫・ひ孫…）。エディタが入れるときに本当の ID に替える。
- 新しい文は、どれかの文（今ある文か、ほかの新しい文）の関係から指す。どこからも指されない新しい文は入れない。
- 前提を足すとき：\`⇐ <ID …>\` は新しい組。今ある組に足すなら、今の組の文をすべて含めて書く（\`⇐ s_a s_b new_3\` は組 \`s_a s_b\` を置き換える）。
- 本文の \`[[new_1]]\` で新しい文を指してもよい。`,
    /** retext：今ある文の本文も変えてよい（ADR 0101） */
    arrangeSpec: (retext: boolean) => `## 子の並びを置き換える（再配置）

- 文の行 \`sentence <ID> "<本文>" <関係…>\` を書くと、その文の関係（\`⇐\`・\`∋\`・\`+\`・\`•\`）を**書いた並びに置き換える**（書いた順が表示の順。書かなかった今の関係は外れる。関係を書かなければ子をなくす）。書かなかった文は今のまま。
- ${retext ? '今ある文の本文は書いたものに替わる（変えないなら今の本文をそのまま写す）。\`⊢\` は変わらない。' : '今ある文の本文と \`⊢\` は変わらない（本文は今のものをそのまま写す。変えても入らない）。'}
- 新しい文は、文書にない仮の ID（\`new_1\`・\`new_2\` …。英数字と \`_\`）で同じ形に書き、どれかの文の関係から指す。エディタが入れるときに本当の ID に替える。
- 文は消えない。今ある文を、どこからも指されなくなるように外してはいけない（必ずどこかの文の子に置き直す）。
- 対象の文（とその下）の関係だけを書く。対象の外の文の関係は書かない（書いても入らない）。
- 子を動かす案はまとめて1つの並べ替えとして入る（一部だけは選べない）。子は同じで関係の種類・組・順だけを変える案は、文ごとに選べる。`,
    formArrange: (retext: boolean) =>
      `\`sentence <ID> "<本文>" <関係…>\`（その文の関係をこの並びに置き換える。${retext ? '本文を変えないなら' : '今ある文は'}今の本文をそのまま写す。新しい文も同じ形。Lean の文字列で、\`"\` と \`\\\` は \`\\\` で逃がす）`,
    exampleArrange: [
      'sentence s_abc "今の本文" • new_1 • new_2',
      'sentence new_1 "まとまりの見出し" • s_a • s_b',
      'sentence new_2 "もう一つのまとまり" ⇐ s_c s_d • s_e',
      'sentence s_a "今の本文"',
    ],
    formChildren:
      '`sentence <ID> "<本文>" <足す関係…>`（本文と足す関係。今の本文を変えないなら今の本文をそのまま書く。新しい文も同じ形。Lean の文字列で、`"` と `\\` は `\\` で逃がす）',
    exampleChildren: [
      'sentence s_abc "自然数に 0 を足しても変わらない" + new_1',
      'sentence new_1 "0 + 0 = 0 で確かめられる" ∋ new_2',
      'sentence new_2 "例：3 + 0 = 3"',
    ],
    formText: '`sentence <ID> "<新しい本文>"`（本文。Lean の文字列で、`"` と `\\` は `\\` で逃がす。関係は書かない）',
    exampleText: 'sentence s_abc "自然数に 0 を足しても変わらない"',
    formImport: '`import Mathlib.<モジュール>`（追加する Mathlib のモジュール。必要なときだけ）',
    formFormal: '`sentence <ID> ≝ <項>`（形式化）',
    formProof: ['`sentence <ID> := <証明>`（証明）', '`sentence <ID> ⇐ <前提の ID …> := <証明>`（組の証明）'],
    fixedText: '文の本文',
    fixedArrange: '今ある文の本文と `⊢`',
    fixedChildren: '今ある関係（外す・並べ替える）',
    fixedRelations: '前提の組（`⇐` の並び）・文の関係',
    fixedFormal: '形式化',
    fixedProof: '証明',
    listSep: '・',
    editsSpec: (forms: string, example: string, fixed: string, canAdd: boolean, checked: boolean, canImport = false) => `## 返し方

書き換え案は、次の形のコードブロックに入れて返す（ブロックはいくつあってもよい）。1つの案は \`sentence\` で始まる行から次の案の前まで（複数行でよい）${canImport ? '、または追加する Mathlib モジュールの `import Mathlib.…` の1行' : ''}。形は次のどれか：${forms}。

\`\`\`leanings-edits
${example}
\`\`\`

変えないものは書かない。${fixed}は変えられない。${canAdd ? '' : '新しい文は足せない。'}ブロックの外に、何をしたか・できなかったことと理由を短く書く。案がなければ、ブロックは出さずにそれを書く。エディタが案を Lean で確かめ${checked ? '、通らなければエラーを渡してもう一度頼むことがある' : ''}。最後にユーザーが差分を見て選ぶ。`,
    parentPremise: (p: string) => `${p} の前提`,
    parentItem: (p: string, kind: string, sym: string) => `${p} の${kind}（${sym}）`,
    intro: (path: string) =>
      `次の手順に従って、Leanings の文書 ${path} について答えて。ファイルは書き換えない。文書の中身は下に全部入れてある（ファイルを読まなくてよい）。`,
    steps: '手順',
    targetLine: (id: string, root: boolean, text: string, parents: string[], formal: string | null, proof: boolean) =>
      `- ${id}${root ? '（対象の根）' : ''}：${text || '（空）'}${parents.length ? `（${parents.join('・')}）` : ''}${formal ? `（形式化：${formal}）` : '（未形式化）'}${proof ? '（証明あり）' : ''}`,
    targets: '対象の文',
    targetsNote: 'この文だけを扱う（ほかの文は読むだけ。ただし対象の文の形式化・証明に要るなら、ほかの文を形式化してもよい）。',
    leanErrors: 'Lean のエラー',
    document: '文書',
    placeSpec: `答えの形：対象の文ごとに、移す先（その文の子にすると文書の筋が通る文）の候補を、良い順に3つまで出す。候補は下の「文書の木」の文の ID から選び、対象の文自身とその子孫は選ばない。今の親が一番よければ、それを候補にしてよい。次のブロックに1行1候補で書く：

\`\`\`leanings-place
s_対象 → s_移す先 理由（短く）
\`\`\`

ブロックの外には何も書かなくてよい。ユーザーが候補から選び、エディタがその文の子（今の関係のまま。前提はその他）に移す。`,
    htmlSpec: (id: string) => `答えの形：対象の文 ${id} の行の下に表示する HTML を1つ作り、\`\`\`html のブロックに書く。対象の文は、作るものの題か指示として読む（「ここ」「上の」などは、親やその下の文のこと）。中身は文書から読み取り、文書にないことを足すなら、ブロックの外にそう書く。
- 1つの完結した HTML 文書にする。CSS と JavaScript はすべてインラインで書く。外部のファイル・ライブラリ・フォント・画像の URL は読めない（通信もできない）。画像は SVG か canvas で描く。
- sandbox の iframe（同一オリジンなし）で動く：localStorage・alert・confirm・フォームの送信・新しいウィンドウは使えない。
- 幅は 360〜760px で崩れないように、高さはおおむね 600px 以内に。背景は透明にし、文字色は prefers-color-scheme で明暗の両方に合わせる。
- 説明より、操作して確かめられること（ボタン・スライダー・入力・一歩ずつ進める）を優先する。文書の用語を使う。
ブロックの外には、何を作ったかと、文書から読み取れず仮に決めたことを短く書く。ユーザーが下見して、行に付けるかを決める。`,
    currentView: '今付いている HTML（これを直して作り直す。対象の文の指示が変わっていれば、それに従う）',
    documentTree: '文書の木',
    prevAnswer: '前の答え',
    newErrorsNote: '前の答えの案をすべて入れて Lean で確かめたら、次のエラーが出た（前からあったエラーは除いてある）。',
    newErrors: '新しいエラー',
    retry: 'エラーの出た案を直した案（と、そのために要るほかの案）だけを、同じ形で返して。通った案は返さなくてよい（そのまま使う）。直せないものは、その案を取り下げる理由だけ書く。',
  },
}
