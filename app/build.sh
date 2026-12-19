#!/bin/bash
# Knock Knock.app derler: Swift kabuğu + web dosyaları (index.html, ses.js, iz.js, lib, modeller)
set -euo pipefail
cd "$(dirname "$0")"
W=..
APP="build/Knock Knock.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos13.0" KnockKnock.swift -o "$APP/Contents/MacOS/KnockKnock" -framework Cocoa -framework WebKit -framework IOKit
cp Info.plist "$APP/Contents/"
cp -R "$W/LICENSE" "$W/licenses" "$APP/Contents/Resources/"
cp "$W/index.html" "$W/ses.js" "$W/iz.js" "$APP/Contents/Resources/web/"
cp -R "$W/lib" "$W/modeller" "$APP/Contents/Resources/web/"
# Ses dosyaları depoda yok (bkz. README); ses/ içinde MP3 varsa pakete eklenir
if compgen -G "$W/ses/*.mp3" >/dev/null; then mkdir -p "$APP/Contents/Resources/web/ses"; cp "$W"/ses/*.mp3 "$APP/Contents/Resources/web/ses/"; fi
codesign --force -s - "$APP" >/dev/null 2>&1 || true
echo "hazır: $(pwd)/$APP"
