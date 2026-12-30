#!/bin/bash
# ./build.sh [output-directory] — macOS Command Line Tools, no Xcode project.
# This is a local test build, not an Apple-signed or notarized distribution.
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd -P)"
dest="${1:-$root/..}"
mkdir -p "$dest"
dest="$(cd "$dest" && pwd -P)"
cd "$root"
if [[ "$dest" == "$root/Extension" || "$dest" == "$root/Extension/"* ]]; then
    echo "输出位置不能在 Extension 内。" >&2
    exit 2
fi
final="$dest/Folio.app"
if [[ -e "$final" || -L "$final" ]]; then
    echo "已存在 $final。请先移走旧版本，或给 build.sh 传入其他输出目录。" >&2
    exit 2
fi

tmp="$(mktemp -d "$dest/.folio-build.XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT
app="$tmp/Folio.app"
ext="$app/Contents/PlugIns/FolioExtension.appex"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$ext/Contents/MacOS"

# Refuse local-only secrets or links before copying the extension tree.
if [[ -n "$(find Extension \( -type l -o -name '.git' -o -name '.env*' -o -name '*.key' -o -name '*.p12' -o -name '*.pem' \) -print -quit)" ]]; then
    echo "Extension 包含本地配置、密钥文件或符号链接，拒绝打包。" >&2
    exit 2
fi
# Copy only the extension, without Finder metadata or resource forks.
ditto --norsrc --noextattr --noacl Extension "$ext/Contents/Resources"
find "$ext/Contents/Resources" -name .DS_Store -type f -delete
for file in manifest.json popup.{html,js,css} reader.{html,js,css} article.css coast.jpg extract.js icons.js \
            sample.js translate.js parallel.js markdown.js vendor/purify.min.js; do
    [[ -s "$ext/Contents/Resources/$file" ]] || { echo "缺少 Extension/$file" >&2; exit 1; }
done
cp Native/App-Info.plist "$app/Contents/Info.plist"
cp Native/Extension-Info.plist "$ext/Contents/Info.plist"
version="$(plutil -extract version raw -o - Extension/manifest.json)"
for plist in "$app/Contents/Info.plist" "$ext/Contents/Info.plist"; do
    plutil -replace CFBundleShortVersionString -string "$version" "$plist"
    plutil -lint "$plist"
done

icons="$tmp/Folio.iconset"
mkdir "$icons"
for size in 16 32 128 256 512; do
    cp "Extension/icons/$size.png" "$icons/icon_${size}x${size}.png"
    cp "Extension/icons/$((size * 2)).png" "$icons/icon_${size}x${size}@2x.png"
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/Folio.icns"

arch="$(uname -m)"
compiler=(xcrun swiftc -swift-version 5 -parse-as-library -O -target "$arch-apple-macosx14.0")
"${compiler[@]}" Native/Folio.swift Native/Standalone.swift -o "$app/Contents/MacOS/Folio"
"${compiler[@]}" -application-extension -emit-executable -module-name FolioExtension \
    -Xlinker -e -Xlinker _NSExtensionMain Native/Extension.swift -o "$ext/Contents/MacOS/FolioExtension"
codesign --force --sign - --timestamp=none --entitlements Native/Sandbox.entitlements "$ext"
codesign --force --sign - --timestamp=none --entitlements Native/Host.entitlements "$app"
codesign --verify --strict --deep --verbose=2 "$app"

# WKWebExtension is public starting with macOS 15.4.
if sw_vers -productVersion | awk -F. '{ exit !(($1 > 15) || ($1 == 15 && $2 >= 4)) }' &&
   xcrun --sdk macosx --show-sdk-version | awk -F. '{ exit !(($1 > 15) || ($1 == 15 && $2 >= 4)) }'; then
    xcrun swiftc -target "$arch-apple-macosx15.4" -swift-version 5 -parse-as-library \
        Native/Validate.swift -o "$tmp/validate"
    "$tmp/validate" "$ext"
else
    echo "系统或 SDK 低于 15.4，跳过 WebKit 清单解析。"
fi
mv "$app" "$final"
printf '已生成 %s （%s，本地 ad hoc 签名）\n' "$final" "$arch"
