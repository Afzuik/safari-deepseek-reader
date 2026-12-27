#!/bin/bash
# Offline macOS acceptance tests for a built app; needs macOS 15.4+ and Command Line Tools.
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd -P)"
app="${1:-$root/../Folio.app}"
if [[ "$app" != /* ]]; then app="$PWD/$app"; fi
cd "$root"
test -d "$app"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/folio-verify.XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT
compiler=(xcrun swiftc -swift-version 5 -parse-as-library -target "$(uname -m)-apple-macosx15.4")
codesign --verify --strict --deep --verbose=2 "$app"
resources="$app/Contents/PlugIns/FolioExtension.appex/Contents/Resources"
diff -rq -x .DS_Store Extension "$resources"
echo "PASS: Sources and packaged extension resources are identical"
"${compiler[@]}" Native/Smoke.swift -o "$tmp/extension-check"
"$tmp/extension-check" "$app"
"${compiler[@]}" Native/Standalone.swift Native/StandaloneSmoke.swift -o "$tmp/standalone-check"
"$tmp/standalone-check" "$app"
