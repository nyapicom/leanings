#!/bin/bash
# tauri の runner（tauri.conf.json の build.runner）。`cargo run` の代わりに、ビルドした実行ファイルを
# .app の形に包んでから起動する。.app に入っていない実行ファイルでは、mac の音声入力が始まらなかったり、
# 始まらないまま数秒固まったりする（.app では起きない）。`run` 以外（tauri build など）は cargo にそのまま渡す。
set -euo pipefail
if [ "${1:-}" != run ]; then exec cargo "$@"; fi
shift

# `--` より前は cargo の引数、後ろはアプリの引数
cargo_args=()
app_args=()
while [ $# -gt 0 ]; do
  if [ "$1" = -- ]; then shift; app_args=("$@"); break; fi
  cargo_args+=("$1")
  shift
done

cargo build ${cargo_args[@]+"${cargo_args[@]}"}

here="$(cd "$(dirname "$0")" && pwd)"
profile=debug
for a in ${cargo_args[@]+"${cargo_args[@]}"}; do [ "$a" = --release ] && profile=release; done
bin="$here/target/$profile/leanings-editor"
app="$here/target/$profile/Leanings-dev.app"

mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
ln -f "$bin" "$app/Contents/MacOS/leanings-editor"
cp "$here/icons/icon.icns" "$app/Contents/Resources/icon.icns"
cat > "$app/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleExecutable</key>
	<string>leanings-editor</string>
	<key>CFBundleIconFile</key>
	<string>icon.icns</string>
	<key>CFBundleIdentifier</key>
	<string>dev.leanings.editor</string>
	<key>CFBundleName</key>
	<string>Leanings</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
	<key>NSMicrophoneUsageDescription</key>
	<string>音声入力で文を書くためにマイクを使います。</string>
	<key>NSSpeechRecognitionUsageDescription</key>
	<string>音声入力で文を書くために音声認識を使います。</string>
</dict>
</plist>
EOF

exec "$app/Contents/MacOS/leanings-editor" "${app_args[@]+"${app_args[@]}"}"
