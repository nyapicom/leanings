# Leanings

[日本語](README.md) | **English**

A writing language and editor that flexibly bridges natural language and formal language (Lean 4) *(prototype)*.

You can write entirely in natural language, entirely in formal language, or anywhere in between. Write your thoughts like an outliner in natural language, and formalize and prove only the parts where ambiguity matters or strict reasoning is needed. Every document is stored natively as Lean files (`.lean`).

## Requirements

- **OS**: macOS (Universal app for Apple Silicon and Intel)
- **Lean 4**: Can be installed automatically from inside the app (an internet connection is required on first run to download Lean, ~600 MB)
- **AI features (optional)**: Using AI commands requires a local AI CLI (such as Claude Code or Codex CLI). The editor works standalone without any AI CLI

## Installation and First Launch

1. Download the latest `Leanings` archive (`.zip` / `.dmg`) from [GitHub Releases](https://github.com/nyapicom/leanings/releases) and move `Leanings.app` into your `Applications` folder.
2. **First launch (unsigned prototype)**:
   Because this prototype is not yet signed or notarized with Apple, macOS blocks it on first launch. Open it with either method:
   - **Via System Settings**: Try opening `Leanings.app` once and dismiss the alert with **Done**. Then open **System Settings → Privacy & Security**, scroll down to the message saying *“Leanings” was blocked to protect your Mac*, and click **Open Anyway**.
   - **Via Terminal** (remove the quarantine attribute):
     ```sh
     xattr -cr /Applications/Leanings.app
     ```
     Afterward you can launch it normally by double-clicking.
3. **Create a workspace and set up Lean**:
   - Click **New workspace…** (`⌘⇧N`) and choose a folder. It opens with an introductory document showcasing the relations and indicators.
   - If Lean (`elan`) is not installed yet, an **Install Lean** button appears. Clicking it runs the official `elan` installer into `~/.elan` and automatically downloads the required Lean toolchain on first run (this takes a few minutes).

## Basic Controls

| Shortcut | Action |
| --- | --- |
| `Enter` / `Tab` / `⇧Tab` | Add a sentence / indent / outdent |
| `⌥1`–`⌥7` | Set relation to parent (Other, Premise, Support, Example, Counterexample, Exception, Order) |
| `⌘Enter` | Claim / stop claiming |
| `[[` | Insert a link to another sentence |
| `⌘.` / `⌘⇧.` | Zoom into the sentence at the cursor / zoom out one level |
| `⌥⌘B` | Toggle the side panel (formalization, proof, problems, Lean source) |
| `⌘⇧P` (or `F1`) | Command palette (AI commands, Mathlib settings, etc.) |
| `⌘P` / `⌘F` | Find a sentence in the workspace / find in document |
| `⌘,` | Settings (AI, commands, workspace, relations, display language) |

See [editor/README.md](editor/README.md) (Japanese) for more detailed usage notes and internals.

## AI Commands

From the command palette (`⌘⇧P`), you can run commands such as **Formalize and prove**, **Fix mistranslations**, **Fix Lean errors**, **Organize what is below (KJ method)**, and **Review the argument** on the sentence at the cursor or its subtree.

- Local AI CLIs (Claude Code, Codex CLI, etc.) are detected automatically. You can configure priority, models, and reasoning effort under **Settings (`⌘,`) → AI**.
- Rewrite suggestions are verified by Lean in the background; if they fail, Lean's errors are sent back to the AI to retry before showing the diff for you to review and apply.

## Using Mathlib

Select **Use Mathlib in this workspace…** from the command palette (`⌘⇧P`) or **Settings → Workspace** to enable Mathlib per workspace (the initial download is several GB and takes a few minutes; `git` / Xcode Command Line Tools are required to fetch Mathlib).

To keep opening fast, only selected modules are imported. When an AI formalization or proof command needs additional modules, the AI can suggest `import Mathlib.…` lines, which the editor verifies with Lean and lets you add together with the edits.

## Building from Source

```sh
cd lean && lake build        # first time only
cd ../editor && npm install  # first time only
npm run tauri dev            # run in development
npm run app                  # build universal Leanings.app
```

See [editor/README.md](editor/README.md) and [AGENTS.md](AGENTS.md) for architecture and development details.

## License

[MIT License](LICENSE)
