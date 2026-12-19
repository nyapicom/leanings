# 0133. README は英語版を正とし、AGENTS.md と editor/README.md を英語化

- 日付: 2026-12-19
- 状態: 採用

## 背景

一般公開に向けてリポジトリの玄関口を英語にしたい。また、会話ごとに読む `AGENTS.md` と必要に応じて読む `editor/README.md` は、日本語のままだとトークン効率が悪く、サイズ上限（ADR 0068）にも近づいていた。

## 決定

- ルートの `README.md` を英語版（正）とし、日本語版は `README.ja.md` とする（`README.en.md` は廃止）。
- `editor/README.md` と `AGENTS.md` を英語化する。`docs/adr/` と `docs/progress.md` は従来どおりとする。

## 結果

- GitHub の既定表示と開発者向け README が英語になり、一般公開に備えられる。
- `AGENTS.md` と `editor/README.md` のトークン消費とバイト数が大きく減る。
