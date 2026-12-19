---
name: tidy-docs
description: Leanings の毎回読む文書（AGENTS.md・docs/progress.md・editor/README.md・メモリ）と、区切りの手順を見直してトークンの消費を減らす。ユーザーが /tidy-docs と打ったときに使う。
---

# 文書と手順を見直す

目的は、毎回の会話で読む量と区切りごとの手間を減らすこと。中身（仕様・未決）は失わない。

1. `scripts/doc-sizes.sh` を動かし、`wc -c` で AGENTS.md・docs/progress.md・editor/README.md の大きさを見る。
2. 読み込まれる文書を読み、次を直す：
   - 終わったこと・経緯（git と ADR にあるもの）、重複（AGENTS.md・README・progress・メモリの間）、古くなった記述（消えたファイル・決まった未決）。
   - progress.md が AGENTS.md の「区切り」の書き方（「いま」5行以内、項目1〜2行）を守っているか。
   - メモリ（`~/.claude/projects/-Users-admin-g-leanings/memory/`）で AGENTS.md と重なるものは消す。
3. 手順そのものを見直す：`git log --stat -30` で、区切りごとに書き換えている文書と手間を見て、手順・上限（`scripts/doc-sizes.sh`）・このスキルに無駄があれば直す。
4. 変えた理由を ADR 0068 に1〜2行追記するか、大きな変更なら新しい ADR にする。コミットし（push は指示があるまでしない）、前後の大きさを報告する。
