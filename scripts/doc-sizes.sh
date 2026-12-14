#!/bin/sh
# 毎回読む文書の大きさを測り、上限を超えたものを知らせる（ADR 0068）。
# 上限を超えたら、その区切りで縮める。上限を変えるときは ADR 0068 に書く。
cd "$(git rev-parse --show-toplevel)" || exit 0
over=0
check() { # ファイル 上限（バイト）
  n=$(wc -c < "$1" | tr -d ' ')
  if [ "$n" -gt "$2" ]; then
    echo "doc-sizes: $1 が ${n}B（上限 ${2}B）。縮める" >&2
    over=1
  fi
}
check AGENTS.md 7500
check docs/progress.md 4000
check editor/README.md 16000
exit $over
