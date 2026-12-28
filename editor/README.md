# Leanings Editor

Lean files are the source of truth. During development, `../lean/Docs/` opens as the default workspace (ADR 0005, 0018, 0063).

## Running

```sh
cd lean && lake build        # first time only; builds the Leanings library
cd ../editor && npm install  # first time only
npm run tauri dev
```

Build distributables with `npm run app` on macOS (run automatically by `.githooks/pre-commit` when `editor/` or `lean/` changes; outputs `src-tauri/target/universal-apple-darwin/release/bundle/macos/Leanings.app`) and `npm run app:win` on Windows (`tauri.windows.conf.json`, ADR 0132) or via GitHub Actions (`.github/workflows/release.yml`). macOS builds are universal (Apple Silicon + Intel; run `rustup target add x86_64-apple-darwin` once; ADR 0067). Binaries are unsigned, so allow the OS warning on first launch. The packaged app runs standalone with any workspace (bundles Leanings, copies it to the app data dir, and builds it; uses `elan` or in-app "Install Lean"; ADR 0066). In development (`tauri dev`), it uses `lean/` directly.

`tauri dev` wraps the executable into `target/debug/Leanings-dev.app` via `src-tauri/dev-runner.sh` (without an `.app` bundle, macOS dictation fails to start or freezes for several seconds).

## Usage

- Use **Workspace ▾** or `⌘O` to open `.lean` files (containing `import Leanings`) in a folder as one document (ADR 0063). New sentences go into the parent's (or preceding sentence's) file; moving or changing relations does not move files. Relations and links work across files. `import`s are managed automatically from formalization/proof references (ADR 0064), and large files split automatically (ADR 0095). Reopens the previous workspace; backup mode is configured per workspace (ADR 0097).
- `⌘⇧N` (also in palette/settings) creates an empty Lake project using Leanings in a chosen folder (ADR 0065, 0117). The guide (demonstrating all relations and indicators) opens as an isolated sandbox workspace from the palette, settings, or start screen ("Open the guide"); edits are never saved, and reopening resets to the latest version (ADR 0117, 0127).
- **Use Mathlib in this workspace…** (palette/settings) fetches Mathlib (ADR 0069) and lets you pick modules imported by all files (importing all of `Mathlib` is slow; ADR 0070). AI formalization/proof commands can suggest missing `import Mathlib.…` lines, verified with Lean and added in bulk from the result pane (ADR 0113). Shows fetch progress (0071); disabling keeps `.lake/packages`.
- One line = one sentence occurrence. Sentences exist independently; hierarchy (layout) is computed from relations (ADR 0010). The same sentence can appear in multiple places; children expand only at the first occurrence (subsequent ones show `⋯`). Editing text updates every occurrence.
- Left-gutter symbols show the relation to the parent: `∵` Premise (sets grouped by brackets; unbranched chains unfold forward top-to-bottom with `▾` step arrows, green when proved; ADR 0142), `+` Support, `∋` Example, `−` Counterexample, `∖` Exception (parent shows "typically" at line end; ADR 0049, 0076), `⇔` Equivalence (mutually derivable via single-premise sets; ADR 0051), dot = Other (definition sentences show `≔` instead; ADR 0107), `⊢` Claim (green = theorem), `→` derived from premises (turns green with its premise box once proved in Lean; ADR 0085, 0108). `✓` before text = formalized (green = theorem; ADR 0020, 0054); unformalized shows nothing.
- `Enter` adds a sibling with the same relation (or first child at the end of a sentence with expanded children; inside premises, `Enter` inserts a new deduction step and `Shift+Enter` adds a parallel premise in the same set; ADR 0142). `Tab` (`⌘]`) indents as child ("Other") of the previous sentence (splicing premise chains cleanly); `Shift+Tab` (`⌘[`) outdents from parent.
- `⌥1` Other, `⌥2` Premise, `⌥3` Support, `⌥4` Example, `⌥5` Counterexample (0046), `⌥6` Exception (0049), `⌥7` Order (0099) change the relation to parent (0109). Multi-line selections apply to all selected lines (same in the side panel; ADR 0032).
- Declare custom relations in **Settings → Relations** (display styles: normal, list, beside; ADR 0077, 0090). Order (`↓`) is built-in (0099, 0110).
- `⌥↑` / `⌥↓` reorders a line (with descendants) among siblings under the same parent; premises stay within their set, and inside forward-unfolded chains single lines can also move across steps (ADR 0015, 0143).
- On 2nd+ occurrences, `⋯` or `⌘↓` unfolds one level in place; `▴` or `⌘↑` folds it (ADR 0016). On other lines, they fold/unfold or jump to end/start.
- Unestablished premises appear in a box above folded sentences with premise sets (hidden once supports are expanded, dispersing to folded `∵` children below; multiple sets separated by "or"; if a proved path exists, only that set is green; ADR 0080, 0084, 0110, 0141). Connector lines lead to the conclusion symbol below (0106, 0140, 0141). Click text to edit (`→` jumps to the sentence; 0093). Used definitions appear on folded children with a gray line (`▸` if no `∵`/`+`; 0104, 0106).
- Premises and supports start folded with counts at line end (`∵2 +1`). Regular children fold with `⌘↑` or `▴` (`▸N`) and unfold with `⌘↓` or click (`⌘↓`: 2nd+ occurrence → regular children → supports; `⌘↑`: supports → regular children → nearest parent). Palette supports expand/collapse all and level 1–3 view. Navigating to a hidden sentence auto-unfolds it. Folding and expansion state is remembered per workspace and preserved across zoom (ADR 0035, 0120, 0136).
- Across multi-line selections, `Backspace`, `Delete`, `⌘X`/`⌘C`/`⌘V`, `Tab`, `Shift+Tab`, and `⌥1`–`⌥7` apply to the topmost selected lines with their descendants (ADR 0013).
- Multi-line `⌘C`/`⌘X` copies selected lines and visible descendants as a list for external apps (`1.` / `<ol>` for `order`, `-` / `<ul>` otherwise; ADR 0033).
- `Backspace` on an empty sentence removes that occurrence (and deletes the sentence if unused elsewhere; formalization references count as usage; ADR 0087).
- With no selection, `⌘X` moves a sentence (unpasted cuts are deleted on the next `⌘X`/`⌘C`; sentences referenced by formalizations/proofs remain at root), `⌘C` creates a reference. `⌘V` places next (or in place if empty) with the same relation. Pasting external Markdown (headings/lists; numbered `1.` becomes `order`) or multi-line text expands hierarchy (`⇧⌘V` joins to one line; ADR 0119). `⌘Z` / `⇧⌘Z` undo/redo (ADR 0091).
- `⌘⇧M` moves under a chosen sentence; `⌘⇧R` places a reference under it (keeps relation; premise becomes Other; ADR 0078).
- Paste (`⌘V`) or drop an image onto a line to attach it (0098); `✕` removes, `⌘Z` restores (`images/`, `html/`; 0109).
- Paste a single `http(s)://` URL onto an empty line to attach it to the sentence (`↗ "…"`) and fetch the page title as its default text; click the end-of-line `domain ↗` badge to open in the browser, hover the badge (or `[[…]]` links to it) to preview its OGP summary, and edit/refetch/remove URLs in the side panel (ADR 0137).
- `[[` opens sentence link completion (unmatched text offers "New sentence"); clicking jumps to the target (ADR 0094).
- `⌘Enter` toggles whether the sentence at the cursor is claimed.
- `⌘F` searches the document (`⌥⌘F` includes replace; "Lean" searches formalizations too). Stops at each sentence's first occurrence. `Enter`/`⌘G` next, `⇧Enter`/`⇧⌘G` previous, `Esc` close (ADR 0024, 0121).
- `⌘.` zooms into the cursor sentence (breadcrumbs / `⌘⇧.` zooms out one level; 0038). Clicking the gutter symbol also zooms. `⌘\` toggles the split reference pane (`⌘⇧\` opens cursor sentence there; supports inserting links, adding premises, and swapping zoom; 0124).
- `⌃-` / `⌃⇧-` navigate back/forward through jump history (zoom, `⌘P`, side panel jumps; 0039).
- `⌘⇧P` (`F1`) command palette; `⌘P` workspace sentence finder (`>` switches to commands; empty query shows group headers; mid-sentence matches rank lower; 0022, 0079, 0109, 0128). AI commands (ADR 0026–0031, 0034, 0037, 0101, 0128) run via local AI CLIs: **Formalize & prove** (*Formalize and prove*, *Fix mistranslations*, *Fix Lean errors*, *Refactor*), **Write & organize** (*Build descendants (draft)*, *Organize what is below (KJ method)*, *Move to a fitting place* [0078], *Make a figure or demo* [0092]), and **Review** (*Review the argument*, *Review relations*). One command per palette line; scope (sentence vs. subtree; 0029) is asked only for dual-scope commands on sentences with children. Proposals are checked by Lean (up to 2 retries on error) and shown as diffs (`↑↓`, `Space`, `⌘Enter`). Custom commands live in `.leanings/commands/*.md` (omitted `group:` defaults to "Custom"; template creation & built-in duplication in **Settings → AI commands**). Configure CLI priority, model, and reasoning effort in **Settings (`⌘,`) → AI** (ADR 0023, 0025, 0100).
- Side panel (hidden by default): `◨` or `⌥⌘B` (left edge is draggable to resize; double-click resets; ADR 0134). Shows problem count on `◨` while hidden (ADR 0074). Lean controls come first (**Formalization**, **Premises & proof**, **Relation proof**, **Try in Lean**), with secondary details (**Foundation & dependents**, **Relation & places**) folded below (ADR 0135).
  - **Formalization**, **Premises & proof**, **Relation proof**, **Try in Lean** (`#eval`/`#check`/`#print axioms`), and custom relation meaning predicates use a CodeMirror 6 Lean editor (disambiguated natural-language chips with formalization preview on hover/completion, diagnostic squiggles, `Try this:`, go-to-definition, pinnable tactic & term goals, checking indicator, error locate / AI fix buttons, and temporary height expand `⤢`; 0122, 0129, 0134). Supports `∷ Type` (0081), declaration blocks (`structure`/`inductive`/`class`/`instance`/`abbrev`, etc., via `+ Decl` template; 0130), counterexample `-` and semantic relation proofs, and typicality assumptions (0131). Non-propositions show `≔` (0105); body/exception edits flag "Check formalization" (0111).
  - **Add premise…**: add via palette search or tree browse ("In another set…" for alternative derivations; ADR 0009, 0121). Premise pills show their formalization on hover and let you insert `h_…` into the proof at the cursor (`↳`).
  - **Foundation & dependents** / **Relation & places** (collapsed by default below Lean controls): inspect foundations/dependents, change **Relation to parent** (Premise, Support, Example, Other, or declared relations; applies to all selected lines), or jump to equivalences and occurrences (ADR 0032, 0135).
- Modified files auto-save 0.4s after typing pauses and recheck in Lean (reopening importing files too). Watches `.lean` files for external edits: auto-reloads preserving view state when safe, or shows a conflict banner if unsaved (0125).
- **Problems** lists Lean errors, layout warnings (relation cycles, invalid `∋`/`+`), and direct `opaque`/`axiom` declarations in Lean (ADR 0082), with count in the header.
- **Lean source** in the side panel shows the sentence's backing `.lean` file with line numbers, syntax highlighting, chip/raw toggle, and auto-scroll to the selected sentence (0134). AI proposal diffs (`Result`) also support chip/raw display (0134).

## Architecture

Rust (`src-tauri/src/`):

- `lib.rs`: app startup, menus, and Tauri command registration
- `lsp.rs`: `lake serve` lifecycle and LSP message relay
- `workspace.rs`: document listing and atomic read/write, new workspace creation, isolated guide workspace (`src-tauri/samples/`), workspace AI commands (`.leanings/commands/*.md`)
- `lean.rs`: locating the Lake project root, verifying rewrite proposals via `lake env lean`
- `ai.rs`: AI CLI runner. `env.rs`: external binary lookup. `library.rs`: bundled library & Lean setup (0066). `images.rs`: images (0098). `urls.rs`: URL metadata fetch & browser open (0137). `views.rs`: HTML serving (0114). `mathlib.rs`: Mathlib management (0069–0071). `watcher.rs`: external file watching (0125)

Frontend (`src/`):

- `model.ts`: document model (sentences and parent-side relations) and Lean source round-trip
- `workspace.ts`: merges workspace files into one document and splits back, decides file placement (ADR 0063), computes `import`s from formalization/proof refs (ADR 0064)
- `layout.ts`: pure function building the display tree from relations (ADR 0014), plus layout warnings
- `ops.ts`: document mutations (adding/removing relations, etc.). `store.ts`: model state and undo history
- `editor/`: TipTap extension (`index.ts`), diff rendering & body sync (`view.ts`, `diffDoc.ts`; 0126), structural ops (`structure.ts`, `selection.ts`, `clipboard.ts`), keys (`keys.ts`), Japanese IME & dictation (`compose.ts`), line decorations (`decorations.ts`), `[[` suggestions (`suggest.ts`)
- `lsp.ts`: LSP client (opens all workspace files), receives per-file sentences/arrows/problems via `Leanings.getDoc` RPC. `leanResult.ts`: maps Lean results (errors, proved sets) to UI state
- `commands.ts`: AI command loading and prompts. `edits.ts`: parsing/applying proposals and binding Lean errors. `runCommand.ts`: runs commands, verifies with Lean, retries. Supports concurrent jobs (`hooks/useAiJobs.ts`; line indicators & edit locks via `Running` in `decorations.ts`, rejecting edits via `lockedChange` in `store.ts`, OS notifications in `notify.ts`; ADR 0041–0044). `builtins.ts` & `commands/*.md`: built-in commands (English in `commands/en/`). `views.ts`: per-line HTML. `i18n/`: UI strings and prompt templates (`ja.ts` is canonical, `en.ts` matches its type; ADR 0060). `ai.ts`: AI settings
- `foundation.ts`: computes what a sentence rests on (tracing premises to non-theorem foundations; ADR 0045) and what rests on it (reverse direction; ADR 0048)
- `App.tsx`: root view; state & sync in `hooks/` (`useWorkspace.ts`, `useAiJobs.ts`, `useAttachments.ts`). `ReferencePane.tsx` (split pane, `splitPane.ts`), `SentencePanel.tsx` (side panel), `LeanCodeEditor.tsx` & `LeanSourceView.tsx`, `SearchBar.tsx` (`⌘F`), `Palette.tsx` (`⌘⇧P`), `Settings.tsx` (`⌘,`), `Result.tsx` (AI results)
- `npm test` verifies round-tripping, layout, AI commands, etc. (`src/*.test.ts`)

## Development

- After editing `lean/`, restart the app (reloads both the language server and the editor integration).
- In dev mode, `window.editor` and `window.store` are exposed. Running `npx vite --port 1421` in a headless browser lets you test UI behavior without Tauri (no Lean connection; export `Leanings.buildDoc` JSON via `#eval` and feed `outlineFromLean` → `store.load`).
- For WKWebView-like behavior (e.g., up/down arrow on empty sentences that Chrome doesn't reproduce), use Playwright WebKit. For screens invoking Tauri commands, stub `window.__TAURI_INTERNALS__` (`invoke`) via `addScriptToEvaluateOnNewDocument`.
- Live AI/Lean integration tests: `cargo test ai_run_real -- --ignored` and `cargo test lean_check_real -- --ignored` (in `src-tauri/`).
- WKWebView has Japanese IME and dictation quirks (duplicated text on multi-clause commit, dictation return inserting a paragraph, etc.). Fixes and rationale are commented in `src/editor/compose.ts`, `keys.ts`, and `structure.ts` (`splitStray`). Always verify changes in the real app. Logging helper is in commit `e89af49` (`src/imelog.ts`).

## Known Limitations

- Unresolvable cyclic `import`s across files are not supported (use "Move sentence to fix" in Problems; 0075, 0110).
- Splitting a sentence mid-text with `Enter` keeps the original ID on the first half.
- Lines cannot be reordered by drag-and-drop.
- `import Leanings` will not resolve in Lake projects that do not `require` Leanings.
- Non-sentence Lean code is preserved after the preceding sentence on save, and cannot be edited inside the editor.
