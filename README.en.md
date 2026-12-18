# Leanings

[日本語](README.md) | **English**

A writing language and editor that flexibly bridges natural language and formal language (Lean 4).

You can write entirely in natural language, entirely in formal language, or anywhere in between. Write your thoughts like an outliner in natural language, and formalize and prove only the parts where ambiguity matters or strict reasoning is needed. Every document is stored natively as Lean files (`.lean`).

## Highlights

- **Spectrum from prose to formal proofs**: Structure arguments with parent-child relations (Premise, Support, Example, Counterexample, Exception, Order, and custom relations), and formalize only the sentences you want as Lean 4 propositions, types, or declaration blocks (`structure`, `inductive`, `class`, etc.).
- **Built-in Lean 4 editor**: Edit formalizations and proofs (premises, counterexamples, and semantic relations) in the side panel with LSP completion, inline diagnostics, goal state view, `Try this:` actions, go-to-definition, and a live `#eval` / `#check` playground.
- **Lean-verified AI commands**: Integrate with local AI CLIs to formalize and prove, fix mistranslations, organize subtrees (KJ method), or review arguments. Rewrite suggestions are verified by Lean in the background before being presented as a diff.
- **Writing-first workflow**: Includes a split reference pane, folding and zoom, sentence links (`[[`), hierarchical Markdown paste, and automatic reload when `.lean` files are edited externally.

## Requirements

- **OS**: macOS (Universal app for Apple Silicon and Intel) and Windows (64-bit / x64)
- **Lean 4**: Can be installed automatically from inside the app (an internet connection is required on first run to download Lean, ~600 MB)
- **AI features (optional)**: Using AI commands requires a local AI CLI (such as Claude Code or Codex CLI). The editor works standalone without any AI CLI

## Installation and First Launch

### macOS

1. Download the latest `Leanings-*-macOS-universal.zip` from [GitHub Releases](https://github.com/nyapicom/leanings/releases), extract it, and move `Leanings.app` into your `Applications` folder.
2. **First launch (unsigned app)**:
   Because the app is not yet signed or notarized with Apple, macOS blocks it on first launch. Open it with either method:
   - **Via System Settings**: Try opening `Leanings.app` once and dismiss the alert with **Done**. Then open **System Settings → Privacy & Security**, scroll down to the message saying *“Leanings” was blocked to protect your Mac*, and click **Open Anyway**.
   - **Via Terminal** (remove the quarantine attribute):
     ```sh
     xattr -cr /Applications/Leanings.app
     ```
     Afterward you can launch it normally by double-clicking.

### Windows

1. Download and run the latest `Leanings-*-Windows-x64-setup.exe` from [GitHub Releases](https://github.com/nyapicom/leanings/releases) (per-user installation; administrator privileges are not required).
2. **First launch (unsigned app)**:
   Because the installer and binary are not yet code-signed, Windows Defender SmartScreen may display a warning (*“Windows protected your PC”*). Click **More info** → **Run anyway** to launch.

### Setting Up Lean and Workspaces

- **Automatic Lean installation**: If Lean (`elan`) is not installed yet, an **Install Lean** button appears. Clicking it runs the official `elan` installer and automatically downloads the required Lean toolchain on first run (this takes a few minutes).
- **Try the guide**: Choose **Open the guide (introduction)** from the start screen, command palette, or settings to open a standalone sandbox workspace showcasing the relations and indicators. Edit it freely—changes are not saved, and reopening resets it.
- **Create a workspace**: Click **New workspace…** (`⌘⇧N` / `Ctrl+Shift+N`) and choose a folder to start your own document.

## Basic Controls

On Windows, replace `⌘` with `Ctrl` and `⌥` with `Alt`.

| Shortcut | Action |
| --- | --- |
| `Enter` / `Tab` / `⇧Tab` | Add a sentence / indent / outdent |
| `⌥1`–`⌥7` | Set relation to parent (Other, Premise, Support, Example, Counterexample, Exception, Order) |
| `⌘Enter` | Claim / stop claiming |
| `[[` | Insert a link to another sentence |
| `⌘↑` / `⌘↓` | Fold / unfold children or supporting sentences |
| `⌘.` / `⌘⇧.` | Zoom into the sentence at the cursor / zoom out one level |
| `⌘\` | Toggle the split reference pane |
| `⌥⌘B` | Toggle the side panel (formalization, proof, problems, Lean source) |
| `⌘⇧P` (or `F1`) | Command palette (AI commands, guide, Mathlib settings, etc.) |
| `⌘P` / `⌘F` / `⌥⌘F` | Find a sentence in the workspace / find / find and replace |
| `⌘,` | Settings (AI, commands, workspace, relations, display language) |

See [editor/README.md](editor/README.md) (Japanese) for more detailed usage notes and internals.

## AI Commands

From the command palette (`⌘⇧P` / `Ctrl+Shift+P`), you can run commands across three groups—**Formalize & prove** (*Formalize and prove*, *Fix mistranslations*, *Fix Lean errors*, *Refactor*), **Write & organize** (*Build descendants (draft)*, *Organize what is below (KJ method)*, *Move to a fitting place*, *Make a figure or demo*), and **Review** (*Review the argument*, *Review relations*).

- Local AI CLIs (Claude Code, Codex CLI, etc.) are detected automatically. You can configure priority, models, and reasoning effort under **Settings (`⌘,`) → AI**.
- Rewrite suggestions are verified by Lean in the background; if they fail, Lean's errors are sent back to the AI to retry before showing the diff for you to review and apply.
- You can add custom commands under `.leanings/commands/*.md` in your workspace (or create/duplicate them from **Settings → AI commands**).

## Using Mathlib

Select **Use Mathlib in this workspace…** from the command palette (`⌘⇧P`) or **Settings → Workspace** to enable Mathlib per workspace (the initial download is several GB and takes a few minutes; `git` is required—e.g. Xcode Command Line Tools on macOS or Git for Windows).

To keep opening fast, only selected modules are imported. When an AI formalization or proof command needs additional modules, the AI can suggest `import Mathlib.…` lines, which the editor verifies with Lean and lets you add together with the edits.

## Building from Source

```sh
cd lean && lake build        # first time only
cd ../editor && npm install  # first time only
npm run tauri dev            # run in development
npm run app                  # build universal Leanings.app (macOS)
npm run app:win              # build NSIS installer (Windows)
```

See [editor/README.md](editor/README.md) and [AGENTS.md](AGENTS.md) for architecture and development details.

## License

[MIT License](LICENSE)
