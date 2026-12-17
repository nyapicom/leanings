// English strings. Same shape as ja.ts (the source of truth).
import type { ja } from './ja.ts'

export const en: typeof ja = {
  common: {
    error: (e: string) => `Error: ${e}`,
    errorPrefix: 'Error',
    close: 'Close (Esc)',
    empty: '(empty sentence)',
    emptyShort: '(empty)',
    none: '(none)',
    sep: ', ',
    dot: ' · ',
    noCursor: 'No sentence at the cursor',
    noDoc: 'No document',
    notOpen: 'No document is open',
    quote: (s: string) => `“${s}”`,
  },
  /** 宣言しなくても使える関係の呼び方（ADR 0099） */
  presetRel: { order: 'Order' },
  rel: {
    premise: 'premise',
    '∋': 'example',
    '+': 'support',
    '-': 'counterexample',
    '∖': 'exception',
    '•': 'other',
  },
  relSet: {
    premise: 'Premise',
    '+': 'Support',
    '∋': 'Example',
    '-': 'Counterexample',
    '∖': 'Exception',
    '•': 'Other',
  },
  targets: {
    sentence: 'sentence at cursor',
    subtree: 'sentence at cursor and below',
  },
  app: {
    pickBackup: 'How to back up (you can change it later in Settings → Workspace)',
    backupSet: (m: string) => `Backup: ${m}`,
    pickRestore: 'Which point to go back to (the current contents are kept as a version too, so you can undo this)',
    backupAt: (t: number) => new Date(t * 1000).toLocaleString('en-US'),
    backupFiles: (n: number) => `Restores ${n} file(s) changed since then`,
    noBackups: 'No versions to go back to yet',
    restored: (n: number) => `Restored ${n} file(s)`,
    autoCommitFailed: (e: string) => `Could not autocommit: ${e}`,
    pickMoveTo: 'Move under which sentence',
    pickRefTo: 'Place a reference under which sentence',
    movedTo: (t: string) => `Moved under “${t}”`,
    refPlaced: (t: string) => `Placed a reference under “${t}”`,
    cannotPlace: 'Cannot place a sentence under its own descendants',
    starting: 'Starting…',
    checking: 'Checking…',
    preparingLean: 'Setting up Lean (a new version is downloaded first, which takes a few minutes)…',
    noLean: 'Lean (elan) is not installed. Install it to open this workspace.',
    installLean: 'Install Lean',
    installLeanAsk: 'Install elan, the Lean version manager, into ~/.elan using the official script (github.com/leanprover/elan)? Lean itself is downloaded the first time it is used (a few hundred MB).',
    installingLean: 'Installing Lean (elan)…',
    chooseOrCreate: 'No workspace is open. Create a new one or open a folder.',
    emptyWorkspace: 'No sentences in this folder yet. What you write will be saved.',
    mathlibAsk: 'Fetch Mathlib (the Lean mathematics library) from github.com/leanprover-community/mathlib4 and make it available to the documents in this workspace. The first time downloads several GB and takes a few minutes; the workspace uses about 7 GB. Then choose the modules to import (e.g. Mathlib.Data.Real.Basic for real numbers). Only the chosen modules are loaded, so opening a file takes a second or a few. Use it?',
    pickMathlibModule: 'Mathlib module to import (e.g. Mathlib.Data.Real.Basic; every document file imports it)',
    pickMathlibRemove: 'Mathlib module to remove',
    mathlibWhole: 'All of Mathlib. Heavy (opening can take tens of seconds)',
    noMathlibModules: 'No Mathlib modules chosen yet',
    mathlibPhase: {
      start: () => 'Fetching Mathlib…',
      clone: (name: string) => `Fetching Mathlib and its dependencies (${name})`,
      build: () => 'Building the fetch tool',
      download: () => 'Downloading prebuilt files',
      decompress: () => 'Unpacking files',
    },
    mathlibRatio: (label: string, done: number, total: number, pct: number) => `${label} ${done}/${total} (${pct}%)`,
    loadingWorkspace: 'Loading the workspace…',
    loadingFiles: (done: number, total: number) => `Checking files with Lean (${done}/${total})…`,
    loadingTitle: (name: string) => (name ? `Loading “${name}”` : 'Loading'),
    fetchingMathlib: 'Fetching Mathlib (a few minutes the first time)…',
    chooseWorkspace: 'Choose a workspace (folder)',
    newWorkspace: 'Location and name of the new workspace',
    newWorkspaceName: 'Leanings',
    sentenceDetail: 'sentence',
    noWorkspace: 'No workspace is open',
    commandFile: (p: string) => `Command: ${p} (after editing, press “Reload” in Settings or reopen the palette)`,
    noAi: 'No AI is available. Check the AI section of Settings (⌘,).',
    emptySentence: 'empty sentence',
    jobTitle: (cmd: string, target: string, n: number, ai: string) =>
      `${cmd} (${target}${n ? `, ${n} sentence${n === 1 ? '' : 's'}` : ''} · ${ai})`,
    queued: (name: string) => `Overlaps with “${name}”; will run when it finishes`,
    targetGone: (name: string) => `Cancelled “${name}”: its target sentences are gone`,
    jobDone: (name: string) => `“${name}” finished (open the result from the end of the line or the chip above)`,
    notifyTitle: (name: string) => `${name} finished`,
    notifyBody: (where: string, n: number | undefined, error: boolean) =>
      `${where}: ${n ? `${n} suggestion${n === 1 ? '' : 's'}` : error ? 'error' : 'result ready'}`,
    jobWaiting: (name: string) => `⏳ waiting: ${name}`,
    jobRunning: (name: string) => `⟳ running: ${name}`,
    jobFinished: (name: string, n: number) => `✓ ${name}: ${n ? `view ${n} suggestion${n === 1 ? '' : 's'}` : 'view result'}`,
    staleEdit: 'The sentence changed after the request; not applied',
    lockedEdit: (name: string) => `In the range of running “${name}”; not applied`,
    staleSkipped: (n: number) => `Skipped ${n} suggestion${n === 1 ? '' : 's'} for sentences changed after the request`,
    commandWithTarget: (cmd: string, target: string) => `${cmd} (${target})`,
    pickAi: (cmd: string) => `Which AI: ${cmd}`,
    notFound: 'Not found',
    workspaceTitle: (ws: string) => `Workspace: ${ws} (click to switch)`,
    workspace: 'Workspace',
    jobChipActive: (title: string, waiting: boolean) => `${title} (${waiting ? 'waiting' : 'running'}; click to go to the range)`,
    jobChipDone: (title: string) => `${title} (click to open the result)`,
    jobChipEdits: (n: number) => `: ${n}`,
    settings: 'Settings (⌘,)',
    settingsLabel: 'Settings',
    showPanel: 'Show the side panel (selected sentence, problems, Lean source) (⌥⌘B)',
    hidePanel: 'Hide the side panel (⌥⌘B)',
    panelLabel: 'Side panel',
    crumbs: 'Zoomed location',
    crumbsRoot: 'Whole workspace (⌘⇧. to go back one level)',
    whole: 'Whole',
    selected: 'Selected sentence',
    putCursor: 'Put the cursor on a sentence',
    problems: 'Problems',
    noProblems: 'None',
    line: (n: number, msg: string) => `Line ${n}: ${msg}`,
    scopeCycle: (by: string, uses: string) => `The formalization or proof of “${by}” uses “${uses}”, but their files would import each other, so it cannot be used (scope cycle)`,
    fixCycle: 'Move sentences to fix',
    fixCycleTitle: (moved: string, n: number) => `Move “${moved}”${n > 1 ? ` and ${n - 1} more` : ''} to another file so the reference can be used. This also changes which sentences proofs can use as hypotheses. ⌘Z undoes it`,
    cycleFixed: (n: number) => `Moved ${n} sentence(s) to another file (⌘Z to undo)`,
    noCycleFix: 'Moving sentences alone cannot fix this. Review the references in the formalizations and proofs',
    fileLine: (file: string, n: number, msg: string) => `${file} line ${n}: ${msg}`,
    leanSource: 'Lean source',
  },
  cmd: {
    moveTo: 'Move to a sentence…',
    refTo: 'Place a reference under a sentence…',
    openDoc: 'Find a sentence…',
    openWorkspace: 'Open workspace (folder)…',
    newWorkspace: 'New workspace…',
    useMathlib: 'Use Mathlib in this workspace…',
    stopMathlib: 'Stop using Mathlib in this workspace',
    addMathlibModule: 'Add a Mathlib module…',
    removeMathlibModule: 'Remove a Mathlib module…',
    refreshDocs: 'Reload the workspace',
    restoreWelcome: 'Add the introduction',
    backupMode: 'Choose how to back up…',
    restoreBackup: 'Go back to an earlier version…',
    reloadLean: 'Check again with Lean (reload the workspace)',
    aiSuffix: (title: string) => `${title} (AI)`,
    runWith: 'Run a command with a chosen AI…',
    pickCommand: 'Which command',
    cancel: 'Cancel running or waiting AI commands…',
    nothingRunning: 'Nothing is running',
    pickCancel: 'Which to cancel (discards the result and unlocks the range)',
    aiCommands: 'AI command settings…',
    aiSettings: 'AI settings (which AI to use, in what order)…',
    settings: 'Open settings…',
    showPanel: 'Show side panel',
    hidePanel: 'Hide side panel',
    language: 'Change display language…',
    pickLanguage: 'Display language (the window reloads)',
    langAuto: 'Follow the OS',
    claim: 'Claim',
    unclaim: 'Stop claiming',
    dropUnused: 'Remove premises the proof does not need',
    noUnused: 'The groups of the sentence at the cursor (or its parent) have no premises the proof does not need',
    setRel: (name: string) => `Set relation to parent: ${name} (all selected rows)`,
    showSupports: 'Show all premises and supports',
    foldSupports: 'Fold all premises and supports',
    zoomIn: 'Zoom into the sentence at the cursor',
    zoomOut: 'Zoom out one level',
    notZoomed: 'Not zoomed',
    historyBack: 'Go back in navigation history',
    historyForward: 'Go forward in navigation history',
    noHistory: 'No history',
    zoomReset: 'Stop zooming (show the whole document)',
    hideLean: 'Hide Lean source',
    showLean: 'Show Lean source',
  },
  palette: {
    findCommand: 'Search commands',
    findDoc: 'Search sentences (type > for commands)',
    noMatch: 'No matches',
    noCommand: 'No matching commands',
    noDoc: 'No matching sentences',
  },
  search: {
    placeholder: 'Find in document',
    notFound: 'Not found',
    prev: 'Previous sentence (⇧Enter, ⇧⌘G)',
    next: 'Next sentence (Enter, ⌘G)',
  },
  settings: {
    title: 'Settings',
    general: 'General',
    ai: 'AI',
    commands: 'AI commands',
    workspace: 'Workspace',
    language: 'Display language',
    languageNote: 'Changing it reloads the window. Built-in AI commands and the instructions given to the AI follow this language too.',
    aiHead: 'AI to use, in order of priority',
    detecting: 'Searching…',
    detectAgain: 'Search again',
    aiNote: (first: string) =>
      `The first available and enabled AI from the top is used. Currently: ${first}. Select a row and move it with ⌥↑↓; Space toggles it on or off. Choose the model and reasoning effort at the right of each row ("Default" keeps the CLI's own setting).`,
    model: 'Model',
    modelName: 'Model name (empty: the CLI default)',
    modelDefault: 'Default model',
    effort: 'Reasoning effort',
    effortDefault: 'Default effort',
    up: 'Up (⌥↑)',
    down: 'Down (⌥↓)',
    use: 'Use (Space)',
    removeTitle: 'Remove (Delete)',
    remove: 'Remove',
    addAi: 'Add another AI: a command that reads the prompt from standard input and writes the answer to standard output (run in a login shell; e.g. ',
    addAiEnd: ')',
    name: 'Name',
    command: 'Command',
    add: 'Add',
    mathlib: (on: boolean) =>
      on
        ? 'This workspace uses Mathlib. Every document file imports the modules below (their dependencies are available too). Turning it off keeps what was fetched (.lake/packages).'
        : 'This workspace uses only the Lean standard library. With Mathlib, formalizations and proofs can use its mathematical definitions and theorems (downloads several GB).',
    removeModule: 'Remove',
    relations: 'Relations',
    relHead: 'Relations you declared',
    relNote: 'Add child relations besides premises, supports and so on. Choose them in “Relation to parent” in the side panel. They are records only and do not take part in Lean inference. Styles: plain child, sequence (numbered in written order and drawn like a timeline), aside (drawn small, e.g. sources).',
    relNone: 'None yet',
    relName: 'Name (ASCII, written to the source)',
    relLabel: 'Label',
    relSymbol: 'Symbol',
    relStyles: { tree: 'Plain child', order: 'Sequence (timeline)', aside: 'Aside' },
    relPreset: 'Built in (usable without declaring; declaring the same name replaces it)',
    relBadName: 'The name must start with a letter and contain only letters, digits and _, and must be unique',
    wsHead: 'Workspace (folder to look for documents in)',
    backupHead: 'Backup',
    backupModes: { files: 'Keep versions as files', 'git-auto': 'Autocommit with git', 'git-manual': 'git, manually' },
    backupNotes: {
      files: 'Keeps the version before each change in .leanings/history/ (one per hour, for 7 days). Go back with “Go back to an earlier version…”.',
      'git-auto': 'Commits the workspace 5 minutes after you stop writing, when you switch workspaces, and when you close the window. Runs git init if it is not a repository.',
      'git-manual': 'The editor does nothing. Use git yourself.',
    },
    noGit: 'git was not found (install the Xcode developer tools to use it)',
    wsNotOpen: '(not open)',
    wsDocs: (n: number) => `Files (.lean files containing import Leanings, shown together as one document): ${n}`,
    openFolder: 'Open folder…',
    noWorkspace: '(no workspace open)',
    reload: 'Reload',
    commandsNote1: 'Run them from the palette (⌘⇧P). Built-in commands, plus .md files placed in the workspace’s ',
    commandsNote2: '. Between the ',
    commandsNote3:
      ' lines at the top of the file, write title, output (report or edits) and targets (and, for edits, what may be rewritten: edits); the rest is the instructions for the AI. Copying a built-in command and editing it replaces the built-in one. Select a row and press Enter to view it.',
    scopes: { text: 'text', children: 'children', arrange: 'child order', formal: 'formalization', proof: 'proof' },
    outputEdits: (scopes: string) => `Suggestions (${scopes})`,
    outputReport: 'Report',
    builtin: 'Built-in',
    copyTitle: 'Copy into the workspace to edit',
    copy: 'Copy and edit',
    openTitle: 'Open in the default app',
    open: 'Open',
    newCommand: 'Create a new command from a template',
  },
  panel: {
    defs: 'Uses the definitions of (names and definitions; if they change, so does the meaning)',
    usedBy: 'Sentences using this one’s definition (changing this formalization changes them)',
    relLabels: {
      premise: '∵ Premise (derives the parent)',
      '+': '+ Support (backs the parent without deriving it)',
      '∋': '∋ Example (the child is an instance of the parent concept)',
      '-': '− Counterexample (the child goes against the parent; derives nothing)',
      '∖': '∖ Exception (the child is an exception; the parent holds typically)',
      '•': '• Other (notes, explanations, …)',
    },
    locked: (name: string) => `“${name}” is running, so this sentence cannot be edited`,
    claim: 'Claim',
    theorem: 'Theorem (all premises proved, all the way down). Shown with a green ⊢ even when not claimed',
    formalTitle: 'A Lean term. For a noun, a predicate is fine. `∷ type` introduces a name (ADR 0081)',
    formal: 'Formalization',
    formalPlaceholder: 'e.g. ∀ x, Dish x → Durable x',
    staleBoth: (prev: string) => `Text and qualifiers (∖) changed after formalization (was: “${prev}”)`,
    staleText: (prev: string) => `Text changed after formalization (was: “${prev}”)`,
    staleQualifiers: 'Qualifiers (∖) changed after formalization',
    staleFix: 'Fix misformalization',
    staleKeep: 'Matches',
    proofTitle: 'A Lean term. Checked with the document’s sentences as hypotheses h_<ID>; the sentences used become the premise group',
    proof: 'Proof',
    proofPlaceholder: 'e.g. ⟨‹s_a›, h_s_b⟩\nby simp_all',
    proved: (used: string | null) => `Proved. ${used ? `Premises used: ${used}` : 'Holds without premises'}`,
    conditional: (xs: string) => `Conditional (premises not yet theorems: ${xs})`,
    formalizeFirst: 'Formalize the sentence (✓) to write a proof',
    parentTitle: (p: string) => `Parent: ${p}`,
    relation: 'Relation to parent',
    equivTitle:
      'Sentences that derive each other through single-premise groups. Groups inside the class are not drawn in the tree; they are gathered under ⇔',
    equiv: 'Equivalent (⇔)',
    equivProved: (allTheorems: boolean) =>
      `Equivalence proved (green ⇔). ${allTheorems ? 'Every sentence in the class is a theorem' : 'Whether they are theorems is separate (if one becomes a theorem, so do the others)'}`,
    equivWritten: 'Equivalence only written (some premise groups in the class are unproved)',
    places: 'Appears in',
    root: 'Root (not a child of any sentence)',
    placeOf: (parent: string, sym: string) => `${sym} of “${parent}”`,
    premisesTitle: 'For each group: if all its premises hold, this sentence holds',
    premises: 'Premises',
    group: (n: number) => `Group ${n}`,
    groupProvedConditional: 'Proved (conditional)',
    groupProved: 'Proved',
    groupDraft: 'Proof in progress',
    groupAccepted: 'Accepted (⇐)',
    unused: (xs: string) => `The proof does not use these premises (not needed): ${xs}`,
    dropUnusedTitle: 'Remove them from the group and make them “other” (•) children (ADR 0059)',
    dropUnused: 'Remove from group',
    groupProofPlaceholder: 'Proof (a Lean term). e.g.\nby\nintro h1 h2\nexact …',
    groupUnformal: (xs: string) => `A proof can be written once every sentence in the group is formalized (✓). Not formalized: ${xs}`,
    addToGroup: 'Add a premise to this group…',
    addGroup: 'Add a premise in another group (another derivation)…',
    addPremise: 'Add a premise…',
    foundation: 'What this sentence rests on',
    typical: (xs: string) => `Holds typically, not without exception (exceptions: ${xs})`,
    typicalFormal: 'Holds typically, not without exception (formalized with the exception predicate)',
    normalSelf: (xs: string) => `Typicality assumption: assumes this is not an exception to “${xs}” (cannot be proved; the author takes it on)`,
    normal: 'Typicality assumptions (assumed not to be exceptions, to apply a typical rule)',
    theoremPlain: 'Theorem (holds unconditionally)',
    noPremises: 'No premises (the sentence itself is accepted)',
    cyclicOnly: 'Premises form a cycle with no foundation',
    unprovenSelf: 'The derivation of this sentence is not checked by Lean (⇐ is accepted)',
    assumed: 'Unfounded premises (formalized and assumed)',
    unformal: 'Unfounded premises (not formalized)',
    unproven: 'Unchecked derivations (⇐ accepted)',
    settled: 'Foundations that are theorems',
    typicalPremises: 'Premises with exceptions (hold only typically; if an exception applies, what is above fails too)',
    alternatives: 'Some sentences have several groups and need only one of them, so not all of these are necessarily required',
    dependents: 'What rests on this sentence',
    noDependents: 'No sentence uses this one as a premise or support',
    fallen: 'Falls if this sentence fails',
    shaken: 'A premise group fails, but another group remains',
    lessSupport: 'Loses support (supports derive nothing, so it stops here)',
  },
  result: {
    placesHelp: 'Candidate destinations (best first). Use ↑↓ and press Enter or “Move here” to move the sentence under it (⌘Z undoes)',
    placeHere: 'Move here',
    placed: 'Moved',
    apply: (n: number) => `Apply ${n} selected (⌘Enter)`,
    discardTitle: 'Discard the result',
    discard: 'Discard',
    hideTitle: 'Keeps running in the background; reopen it from the chip above',
    hide: 'Hide (Esc)',
    applied: 'Applied (⌘Z to undo)',
    appliedModules: 'Applied (added Mathlib modules and reloaded)',
    applyingModules: 'Adding Mathlib modules and reloading the workspace…',
    addModule: 'Add Mathlib',
    modulesHelp: 'Mathlib modules to add (every document file in the workspace imports them and reloads on apply)',
    checking: 'Checking with Lean…',
    editsHelp:
      'Suggestions (checked with Lean; only newly introduced errors are shown). Move with ↑↓; Space toggles whether to apply. Deselecting a new sentence also deselects the new sentences under it',
    before: 'Before',
    afterApplied: 'After (applied)',
    after: 'After (with the selected suggestions)',
    statusChecking: 'Checking…',
    statusOk: 'Passes Lean',
    statusError: 'Lean error',
    statusUnknown: 'Cannot apply',
    combined: 'Applying all suggestions also causes these errors (checked with Lean):',
    attach: 'Attach to the row (⌘Enter)',
    attachReplace: 'Replace the HTML on the row (⌘Enter)',
    attached: 'Attached (shown under the row; ✕ at its top right removes it)',
    viewHelp: (text: string) => `Preview of the HTML for the row “${text}” (it cannot reach the network or the app)`,
  },
  run: {
    thinking: (ai: string) => `${ai} is thinking… (takes one to a few minutes)`,
    outside: (xs: string) => `(Dropped child-order suggestions for sentences outside the target: ${xs})\n\n`,
    retrying: (ai: string, n: number) => `Passing the Lean errors to ${ai} for a fix (round ${n})…`,
    retryAnswer: (n: number) => `(Answer to the Lean errors, round ${n})`,
    cannotCheck: (e: string) => `Could not check: ${e}`,
    unknownModule: (mod: string, cands: readonly string[]) =>
      cands.length
        ? `Module ${mod} does not exist in this version of Mathlib (similar modules: ${cands.join(', ')})`
        : `Module ${mod} does not exist in this version of Mathlib`,
    noHtml: '(The answer had no HTML)',
  },
  edits: {
    newSentence: 'New sentence',
    arrange: 'Child order',
    text: 'Text',
    addChildren: 'Add children',
    textAndChildren: 'Text and children',
    textAndArrange: 'Text and order of children',
    formal: 'Formalization',
    proof: 'Proof',
    groupProof: (g: string) => `Group proof ⇐ ${g}`,
    unknownRefs: (xs: string) => `Refers to unknown sentences: ${xs}`,
    orphanNew: 'A new sentence no sentence points to',
    notInDoc: 'Sentence not in the document',
    lost: (xs: string) => `No longer pointed to by any sentence: ${xs}`,
    noGroup: 'That premise group is not in the document',
    noChildren: '(no children)',
    newSentenceParen: '(new sentence)',
    unformal: '(not formalized)',
    noProof: '(no proof)',
    premiseOf: (x: string) => `premise of ${x}`,
    itemOf: (x: string, kind: string) => `${kind} of ${x}`,
    premiseGroup: (xs: string) => `⇐ premise group: ${xs}`,
    claimed: '⊢ claimed',
    item: (sym: string, kind: string, x: string) => `${sym} ${kind}: ${x}`,
    whereImport: (mod: string) => `import ${mod}`,
    whereFormal: (id: string) => `formalization of ${id}`,
    whereProof: (id: string) => `proof of ${id}`,
    whereLine: (id: string) => `line of ${id}`,
    whereOutside: (n: number) => `outside sentences (line ${n})`,
    errorLine: (where: string, msg: string) => `- ${where}: ${msg}`,
  },
  layout: {
    cycle: (s: string) => `“${s}” is not reachable from any root (the relations form a cycle), so it is shown as a root`,
    missing: (p: string, sym: string, id: string) => `“${p}” ${sym} ${id}: no sentence ${id} in the workspace`,
    oddItem: (p: string, sym: string, c: string, example: boolean) =>
      `“${p}” ${sym} “${c}”: “${c}” is derived from “${p}”, so it makes no sense as ${example ? 'an example' : 'a support'}`,
  },
  editor: {
    basis: 'Given',
    basisOr: 'or',
    defMark: 'def',
    basisJump: 'Go to this sentence (shown in the argument)',
    basisEdit: 'Click to edit here (Enter to confirm, Esc to cancel, ↑↓ for the next premise). → goes to the sentence',
    claimDefinition: 'A definition (its formalization is not a proposition; it has no truth value) cannot be claimed',
    lockedRange: (name: string) => `In the range of running “${name}”; cannot be edited`,
    staleMark: 'check formal',
    staleMarkTitle: (reason: string) => `${reason}. Click to open the side panel`,
    fold: 'Fold (⌘↑)',
    openHere: 'Open here (⌘↓)',
    showSupports: 'Show premises and supports (⌘↓)',
    showDefs: 'Show the definitions it uses (⌘↓)',
    foldSupports: 'Fold premises and supports (⌘↑)',
    running: (name: string) => `Running ${name} (cannot be edited)`,
    openResult: 'Open the result',
    newSentence: (q: string) => `New sentence: ${q}`,
    unusedPremise: 'not needed by proof',
    refutesTheorem: 'against a theorem',
    typical: 'typically',
    viewTitle: 'Attached HTML',
    viewFold: 'Fold',
    viewOpen: 'Open',
    viewRemove: 'Remove',
    imageRemove: 'Remove image',
  },
  commands: {
    badOutput: (x: string) => `output must be report, edits, place or html (${x})`,
    badTargets: (xs: string, all: string) => `Unknown targets: ${xs} (${all})`,
    badEdits: (xs: string, all: string) => `Unknown edits: ${xs} (${all})`,
    emptyBody: 'The instructions (body) are empty',
    errSep: '. ',
    template: `---
title: New command
output: report                # report (show a report), edits (suggested rewrites; the editor checks them with Lean and shows a diff), place (candidate destinations for the target sentence) or html (HTML attached to the row at the cursor: a figure or demo)
targets: sentence, subtree    # sentence (the sentence at the cursor, or the selected rows) · subtree (the sentence at the cursor and below)
# edits: formal, proof        # when output is edits, what may be rewritten: text · children (add child sentences) · arrange (replace the order of children; existing text is kept) · formal · proof. Default: formal, proof
---
# Instructions for the AI

Write here what you want the AI to do. The editor adds the document (Lean source), the target sentences and the current Lean errors to the prompt.
If output is edits, the editor also adds how Leanings formalizations and proofs are written and how to return suggestions.
`,
  },
  lsp: {
    notInLake: (p: string) => `Not inside a Lake project (put it under a folder with a lakefile): ${p}`,
    notOpen: (p: string) => `Not open in the language server: ${p}`,
  },
  prompt: {
    /** mathlib：Mathlib を使うワークスペースなら import しているモジュール（0 件なら空配列）、使わないなら null（ADR 0070・0113） */
    leaningsSpec: (mathlib: readonly string[] | null) => `## Formalizations and proofs in Leanings

- Sentence \`<ID>\` becomes a constant of the same name. An unformalized sentence is an opaque proposition (\`Stmt "…"\`).
- \`sentence <ID> ≝ <term>\`: formalizes the sentence. A \`Prop\` for a proposition; for a noun or concept, a predicate (e.g. \`fun n : Nat => …\`) is fine. The term may use other sentences' IDs as constants (formalize noun/concept sentences as predicates and use them from other sentences).
- \`sentence <ID> ∷ <type>\`: a sentence that introduces a name (ADR 0081): something unknown shared by several sentences, such as "a certain relation" or "a certain person" in a scenario (e.g. \`sentence s_abc ∷ Fin 3 → Fin 3 → Prop\`). Do not introduce names directly with Lean \`def\`, \`opaque\` and the like (they can clash across files).
- For a conditional claim (a sentence under "suppose …" or "if …"), do not write the condition into its formalization. Formalize the condition as the condition's own sentence, and prove the conclusion using that sentence as the hypothesis \`h_<ID>\` (it then appears as a premise group in the document; a condition buried in the formalization makes the conclusion look like an unconditional theorem).
- \`sentence <ID> := <proof>\`: proves the sentence (ADR 0019). The formalization is proved in a context where every other sentence of the document is a hypothesis \`h_<ID>\` (e.g. \`h_s_abc\`). Hypotheses of formalized sentences are unfolded. The hypotheses actually used become the premise group and the document's arrows. Neither the goal nor the premises used can be proved unless formalized. A proof using no hypotheses is fine (it shows a fact without premises).
- Theorems (ADR 0020, 0054): a sentence with a proof that uses no premises, or whose premises are all theorems, is a theorem. A formalized sentence without a proof stays an assumption; sentences resting on it are conditional (not theorems).
- \`sentence <ID> ⇐ <premise IDs …> := <proof>\`: a proof of a premise group written in the document (a term of \`<premise1> → … → <ID>\`). Use it only to fix the proof of a group already in the document; for new proofs use the \`:=\` form.
- \`[[ID]]\` in a sentence's text refers to that sentence (read its meaning from that sentence's text).
- Carry over quantifiers, scope, conditions, negation and the strength of the claim exactly as in the text. Do not turn “typically” or “usually” into \`→\`. A sentence with exception (\`∖\`) children also holds only typically; never formalize it as holding without exception: if the exceptions can be listed, exclude them in the condition (\`∀ x, Bird x → ¬ Penguin x → Flies x\`); if not, exclude the sentence's own exception predicate (\`∀ x, Bird x → ¬ abnormal% s_a x → Flies x\`, where s_a is the sentence's ID; \`abnormal% s_a x\` means “x is an exception to sentence s_a” and can be neither proved nor refuted). A proof that applies a typical sentence to an individual puts a sentence formalized as “t is not an exception to s_a” (\`¬ abnormal% s_a t\`) into the premise group (a typicality assumption the author takes on). An exception child can be formalized as \`∀ x, Penguin x → abnormal% s_a x\`. Do not force formalizations of rules of thumb, value judgments or vague sentences.
- ${
      mathlib !== null
        ? mathlib.length
          ? `The Lean 4 standard library and Mathlib are available. Besides the modules the document already imports (${mathlib.map((m) => `\`${m}\``).join(', ')}) and their dependencies, if you need definitions or theorems from other modules, you may suggest adding them by writing \`import Mathlib.…\` lines in a \`leanings-edits\` block (the editor checks with them added and the user chooses). Suggest only the minimal specific modules needed and avoid importing all of \`Mathlib\`. Use Mathlib definitions for mathematical concepts.`
          : `The Lean 4 standard library and Mathlib are available (no Mathlib modules are imported yet). If you need definitions or theorems from Mathlib, you may suggest adding them by writing \`import Mathlib.…\` lines in a \`leanings-edits\` block (the editor checks with them added and the user chooses). Suggest only the minimal specific modules needed and avoid importing all of \`Mathlib\`. Use Mathlib definitions for mathematical concepts.`
        : 'Use only the Lean 4 standard library (no Mathlib; `omega`, `decide`, `simp`, `grind` etc. are available).'
    } Do not use \`sorry\` or \`axiom\`.
- Follow the line of argument in the text and the document structure (premise groups, child sentences). Deriving the target sentence from its premise sentences makes the document's arrows show the argument.`,
    relationsSpec: (lines: string) => `## Declared relations

The following relations can also be used for children (built in, or declared by the author). Write \`⟨<name>⟩ <ID>\` on the parent's side (e.g. \`sentence s_p "…" ⟨order⟩ s_1 ⟨order⟩ s_2\`). They are records only and do not take part in Lean inference. Use them only when they fit.
${lines}`,
    relationLine: (name: string, label: string, symbol: string, style: string) => `- \`⟨${name}⟩\`: ${label} (symbol ${symbol}, ${style})`,
    textSpec: `## Sentence text in Leanings

- A document is a tree of sentences. Each sentence (row) is one line \`sentence <ID> "<text>" …\` followed by its relations: \`⊢\` (the writer claims it), \`⇐ <premise IDs …>\` (a premise group; groups are alternatives), \`∋ <ID>\` (example; the child satisfies the parent concept), \`+ <ID>\` (support; inductive, does not derive), \`- <ID>\` (counterexample; the child is a counterexample or a reason against the parent; does not derive), \`∖ <ID>\` (exception; the child is an exception, so the parent holds typically rather than without exception), \`• <ID>\` (other child). Relations are written on the parent.
- The text is one natural-language sentence (a short paragraph is fine). Write it in the same language as the document's text. \`[[<ID>]]\` refers to another sentence (only IDs in the document).
- Rewriting the text does not change (and cannot change) relations, formalizations or proofs.`,
    childrenSpec: `## Adding child sentences

- Relations written after a sentence's line are **added** (existing relations stay even if not written, and cannot be removed). e.g. \`sentence s_abc "current text" + new_1 ∋ new_2\`.
- Write new sentences in the same form with a temporary ID not in the document (\`new_1\`, \`new_2\`, …; letters, digits and \`_\`). New sentences may get children too (grandchildren, …). The editor replaces them with real IDs when applying.
- A new sentence must be pointed to by a relation of some sentence (existing or new). New sentences nothing points to are not applied.
- Adding premises: \`⇐ <IDs …>\` is a new group. To add to an existing group, write all of that group's sentences too (\`⇐ s_a s_b new_3\` replaces the group \`s_a s_b\`).
- \`[[new_1]]\` in a text may refer to a new sentence.`,
    arrangeSpec: (retext: boolean) => `## Replacing the order of children (rearranging)

- Writing a sentence's line \`sentence <ID> "<text>" <relations…>\` **replaces** its relations (\`⇐\`, \`∋\`, \`+\`, \`•\`) **with the ones written, in that order** (the written order is the display order; current relations not written are removed; writing no relations removes all children). Sentences not written stay as they are.
- ${retext ? 'Existing sentences get the text written (copy the current text as is to keep it). \`⊢\` does not change.' : 'Existing sentences keep their text and \`⊢\` (copy the current text as is; changes are not applied).'}
- Write new sentences in the same form with a temporary ID not in the document (\`new_1\`, \`new_2\`, …; letters, digits and \`_\`), pointed to by some sentence's relation. The editor replaces them with real IDs when applying.
- Sentences never disappear. Do not detach an existing sentence so that nothing points to it (always put it back as a child of some sentence).
- Write relations only for the target sentences (and those below). Do not write relations of sentences outside the target (they are not applied).
- Suggestions that move children are applied together as one rearrangement (cannot be partially chosen). Suggestions that keep the same children and only change relation kinds, groups or order can be chosen per sentence.`,
    formArrange: (retext: boolean) =>
      `\`sentence <ID> "<text>" <relations…>\` (replaces that sentence's relations with these. ${retext ? 'To keep the text, copy' : 'For existing sentences copy'} the current text as is. New sentences use the same form. A Lean string: escape \`"\` and \`\\\` with \`\\\`)`,
    exampleArrange: [
      'sentence s_abc "current text" • new_1 • new_2',
      'sentence new_1 "heading of a cluster" • s_a • s_b',
      'sentence new_2 "another cluster" ⇐ s_c s_d • s_e',
      'sentence s_a "current text"',
    ],
    formChildren:
      '`sentence <ID> "<text>" <relations to add…>` (text and relations to add. If the text is unchanged, write the current text as is. New sentences use the same form. A Lean string: escape `"` and `\\` with `\\`)',
    exampleChildren: [
      'sentence s_abc "Adding 0 to a natural number does not change it" + new_1',
      'sentence new_1 "It can be checked with 0 + 0 = 0" ∋ new_2',
      'sentence new_2 "Example: 3 + 0 = 3"',
    ],
    formText: '`sentence <ID> "<new text>"` (text. A Lean string: escape `"` and `\\` with `\\`. No relations)',
    exampleText: 'sentence s_abc "Adding 0 to a natural number does not change it"',
    formImport: '`import Mathlib.<module>` (Mathlib module to add, only when needed)',
    formFormal: '`sentence <ID> ≝ <term>` (formalization)',
    formProof: ['`sentence <ID> := <proof>` (proof)', '`sentence <ID> ⇐ <premise IDs …> := <proof>` (group proof)'],
    fixedText: 'sentence text',
    fixedArrange: 'the text and `⊢` of existing sentences',
    fixedChildren: 'existing relations (removing or reordering them)',
    fixedRelations: 'premise groups (`⇐` lists) and relations',
    fixedFormal: 'formalizations',
    fixedProof: 'proofs',
    listSep: ', ',
    editsSpec: (forms: string, example: string, fixed: string, canAdd: boolean, checked: boolean, canImport = false) => `## How to answer

Put the suggested rewrites in code blocks of the following form (any number of blocks). One suggestion runs from a line starting with \`sentence\` up to the next suggestion (several lines are fine)${canImport ? ', or a single `import Mathlib.…` line for a Mathlib module to add' : ''}. Each is one of: ${forms}.

\`\`\`leanings-edits
${example}
\`\`\`

Do not write what you do not change. You cannot change ${fixed}.${canAdd ? '' : ' You cannot add new sentences.'} Outside the blocks, briefly say what you did, what you could not do and why. If you have no suggestions, output no block and say so. The editor checks the suggestions with Lean${checked ? ' and may ask again with the errors if they do not pass' : ''}. Finally the user reviews the diff and chooses.`,
    parentPremise: (p: string) => `premise of ${p}`,
    parentItem: (p: string, kind: string, sym: string) => `${kind} (${sym}) of ${p}`,
    intro: (path: string) =>
      `Follow the instructions below and answer about the Leanings document ${path}. Do not modify files. The whole document is included below (no need to read the file).`,
    steps: 'instructions',
    targetLine: (id: string, root: boolean, text: string, parents: string[], formal: string | null, proof: boolean) =>
      `- ${id}${root ? ' (target root)' : ''}: ${text || '(empty)'}${parents.length ? ` (${parents.join('; ')})` : ''}${formal ? ` (formalization: ${formal})` : ' (not formalized)'}${proof ? ' (has proof)' : ''}`,
    targets: 'target-sentences',
    targetsNote:
      'Work only on these sentences (only read the others; but you may formalize other sentences if the targets’ formalizations or proofs need them).',
    leanErrors: 'lean-errors',
    document: 'document',
    placeSpec: `Answer format: for each target sentence, give up to 3 candidate destinations (sentences under which the target would fit the flow of the document), best first. Choose candidates from the sentence IDs in the "document tree" below; do not choose the target itself or its descendants. If its current parent is best, you may list it. Write one candidate per line in this block:

\`\`\`leanings-place
s_target → s_destination reason (short)
\`\`\`

Nothing else is needed outside the block. The user picks a candidate, and the editor moves the sentence under it (keeping its relation; premises become “other”).`,
    htmlSpec: (id: string) => `Answer format: make one HTML page to show under the row of the target sentence ${id}, inside an \`\`\`html block. Read the target sentence as the title of, or the instruction for, what to make ("here", "above" etc. mean its parent and the sentences under it). Take the content from the document; if you add anything not in the document, say so outside the block.
- One self-contained HTML document. All CSS and JavaScript inline. No external files, libraries, fonts or image URLs can be loaded (no network). Draw images with SVG or canvas.
- It runs in a sandboxed iframe (no same origin): localStorage, alert, confirm, form submission and new windows do not work.
- Keep it working at 360–760px wide and roughly within 600px high. Transparent background; text colors follow prefers-color-scheme for both light and dark.
- Prefer things the reader can operate to check (buttons, sliders, inputs, step-by-step) over prose. Use the document's terms.
Outside the block, briefly say what you made and what you assumed because the document did not say. The user previews it and decides whether to attach it to the row.`,
    currentView: 'The HTML attached now (revise it; if the target sentence’s instruction changed, follow it)',
    documentTree: 'document-tree',
    prevAnswer: 'previous-answer',
    newErrorsNote: 'Applying all suggestions from the previous answer and checking with Lean gave these errors (errors that existed before are excluded).',
    newErrors: 'new-errors',
    retry:
      'Return, in the same form, only fixed versions of the suggestions that caused errors (and any other suggestions needed for that). No need to return suggestions that passed (they are kept). For those you cannot fix, just give the reason for withdrawing them.',
  },
}
