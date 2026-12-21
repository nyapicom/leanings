# Leanings

A writing language and editor bridging natural language and formal language (Lean). Supports all-natural, all-formal, or anything in between—authors formalize only what needs precision or strict proof. Only parent-child sentence relations exist; there is no "note" unit. Users may ignore Lean or write definitions directly. Lean files are the source of truth. Concept notes live in `docs/concept/` (latest: `concept-v1.md`; initial vision: `init.md`).

## Where Current Specs Live

- Philosophy, data model, and editor essentials: sections below
- Controls and display: `editor/README.md` ("Usage"); `editor/src-tauri/samples/Welcome.*.lean` shows all relations and indicators
- Rationale and history: `docs/adr/` (historical log; follow `ADR 00NN` in code comments when needed; ADR 0062)

## Data Model Essentials

- Logic lives only in the proposition layer; the display layer mechanically extracts and draws arrows between sentences. Authors ignore rhetoric; most sentences stay natural language.
- Reference unit is the sentence; every sentence has an auto-assigned ID. No "note" unit (a title is just a sentence with children).
- Body is a sequence of text and links (`[[…]]`). Links, citations, and inter-sentence relations use IDs (cycles allowed); claim references use Lean definitions (acyclic).
- Unformalized sentences use `Stmt "…"`. Shared names use `sentence s_x ∷ Type` (ADR 0081); `structure`/`inductive`/`class`/`instance`/`abbrev` etc. use declaration blocks `sentence s_x ⦃ … ⦄` (ADR 0130). Proposition identity is determined solely by text and link targets. Formalization unit is a sentence with holes (nouns are also predicates). Sentence identity is by ID.
- Sentences, relations, formalizations, and proofs are stored as `sentence` command records (ADR 0061). Sentences may carry an optional external URL (`↗ "…"`; ADR 0137). Relations can carry laws (`acyclic`, etc.) and Lean semantic predicates; counterexamples `-` and semantic relations are provable per pair (ADR 0131). Folding belongs to the display layer.
- "Without exception" is Lean `→`. "Typically" excludes the exception predicate `abnormal% s x` (`例外 s x`) from conditions (ADR 0076).

## Editor Essentials

- Source of truth is `.lean` files: one sentence = one top-level command. User-written Lean is preserved as-is.
- Loading delegates to Lean's LSP (`lake serve`) and Leanings RPC; the editor never parses Lean syntax itself. Writes patch command ranges in-place.
- Sentences exist independently; all relations (`⇐`, `∋`, `+`, `-`, `∖`, `•`) live on the parent side. Layout (display tree) is a pure function of relations in `layout.ts`; structural edits are relation changes (ADR 0010, 0014).
- Source files store only author input. Used definitions, unused proof premises, theorem status, folding, zoom, etc. are computed in the display layer (ADR 0020, 0035, 0058, 0115).
- Workspace files appear as one document. File placement and `import`s are hidden and managed by the editor (imports from formalization/proof refs; large files auto-split; ADR 0063, 0064, 0095).
- AI commands are `.md` files (built-in and workspace `.leanings/commands/`). Rewrite proposals are verified with Lean before showing diffs (ADR 0026, 0028). Per-line HTML/images live in `html/` and `images/` (undoable; ADR 0109).
- Stack: Tauri 2 + TypeScript/React + ProseMirror (TipTap).
- Single-sentence edit-to-check latency: ~0.2s (measured 2026-12-11). Mathlib is opt-in per workspace (off by default; when enabled, all files import chosen modules; ADR 0069, 0070).

## Workflow (Token Efficiency; ADR 0068)

- Conversations are frequently `/clear`ed. Start by reading ONLY `docs/progress.md`. Read other files selectively: pick sections in `editor/README.md`, and open `docs/adr/00NN-*` only from numbers in code comments or `progress.md` (do not start with directory listings or full-text searches). Read `docs/concept/` only when asked.
- Use subagents only when asked.
- At each milestone (finishing a request), bundle into one commit without asking; do not push until asked:
  1. Add an ADR for decisions (no index); update status of superseded ADRs. Keep ADRs brief (a few lines each for Context, Decision, Consequences); leave detailed history to commits.
  2. On spec changes, update only affected lines in the essentials above and `editor/README.md` ("Usage"). Update the guide (`Welcome`) when adding/changing relations or indicators (ADR 0062, 0089).
  3. Rewrite `docs/progress.md` in place (do not append): drop completed work, keep "Now" ≤ 5 lines, items 1–2 lines referencing ADR numbers. Do not record unverified-in-app or headless-only checks.
  4. If `scripts/doc-sizes.sh` (pre-commit; run `git config core.hooksPath .githooks` after clone) warns a doc exceeds its cap, trim it at that milestone. Broader process reviews are requested via `/tidy-docs`.
- Before adding/changing indicators or judgments (colors, badges, "proved", "theorem", etc.), state in one sentence what it communicates and check in the ADR whether it stays informative in trivial cases (no premises, theorem, provably false premises, empty set). A logically sound rule can still say nothing as UI (ADR 0055 → 0056).
- When asked "why isn't X happening?", verify whether X *should* happen before fixing. Expectations in demo docs or guides are not necessarily specs.
- Never hardcode UI strings or prompts; add them to both `editor/src/i18n/ja.ts` and `en.ts`. Update `commands/en/` when changing built-in AI commands (ADR 0060).
- Avoid `axiom` and `sorry` in Lean by principle (ADR 0002):
  - Represent human reasoning as data records (e.g., `sentence` relations).
  - Represent empirical assumptions as hypotheses (parameters).
  - If ever used, document why it was necessary.

## Structure

- `docs/concept/`: Concept notes (`init.md`: initial vision and open-questions checklist)
- `docs/adr/`: Architecture Decision Records
- `docs/progress.md`: Handoff notes (current state and next candidates)
- `lean/`: Leanings Lean library (data model, one-command-per-sentence syntax, editor RPC) and author documents (`Docs/`)
- `editor/`: Editor app; see `editor/README.md` for running, architecture, and development

## Environment

- Lean 4.36.0 (`elan` / `lake`)
