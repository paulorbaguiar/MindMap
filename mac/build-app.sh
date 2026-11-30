#!/bin/bash
# Builds MindMap.app and installs it in /Applications.
# The app bundles its own copy of Node, the built web app and the local server,
# and keeps maps in ~/Library/Application Support/MindMap.
#
#   ./mac/build-app.sh            build + install to /Applications
#   ./mac/build-app.sh --no-install   build only (into build/MindMap.app)
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
command -v node >/dev/null 2>&1 || export PATH="$HOME/.local/node/bin:$PATH"
NODE_BIN="$(command -v node)" || { echo "Node.js not found"; exit 1; }

VERSION="$(node -p 'require("./package.json").version')"
BUILD_NUM="$(git rev-list --count HEAD 2>/dev/null || echo 1)"
APP="$ROOT/build/MindMap.app"
DATA="$HOME/Library/Application Support/MindMap"

echo "→ Building the web app"
[ -d node_modules ] || npm install
npm run build --silent

echo "→ Assembling $APP"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/projeto/server"
cp -R dist "$APP/Contents/Resources/projeto/dist"
cp server/server.mjs "$APP/Contents/Resources/projeto/server/"
cp "$NODE_BIN" "$APP/Contents/Resources/node"

echo "→ Compiling the native window"
swiftc -O -o "$APP/Contents/MacOS/MindMap" mac/MindMap.swift

echo "→ Drawing the icon"
TMP="$(mktemp -d)"
swift mac/make-icon.swift "$TMP/icon.png"
ICONSET="$TMP/MindMap.iconset"; mkdir "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$TMP/icon.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$TMP/icon.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/MindMap.icns"
rm -rf "$TMP"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleDisplayName</key><string>MindMap</string>
	<key>CFBundleName</key><string>MindMap</string>
	<key>CFBundleExecutable</key><string>MindMap</string>
	<key>CFBundleIconFile</key><string>MindMap.icns</string>
	<key>CFBundleIdentifier</key><string>br.com.paulorbaguiar.mindmap</string>
	<key>CFBundlePackageType</key><string>APPL</string>
	<key>CFBundleShortVersionString</key><string>${VERSION}</string>
	<key>CFBundleVersion</key><string>${BUILD_NUM}</string>
	<key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
	<key>LSMinimumSystemVersion</key><string>13.0</string>
	<key>NSHighResolutionCapable</key><true/>
	<key>NSAppTransportSecurity</key>
	<dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict>
</plist>
PLIST

echo "→ Signing (ad-hoc)"
codesign --force --deep --sign - "$APP" >/dev/null

# Move maps saved by the browser version into the app's data folder once, and
# point this repo's data/ at it so start.sh and the app share the same maps.
mkdir -p "$DATA/maps" "$DATA/trash"
if [ -d data ] && [ ! -L data ]; then
  echo "→ Moving existing maps to $DATA"
  for sub in maps trash; do
    [ -d "data/$sub" ] && find "data/$sub" -maxdepth 1 -name '*.json' -exec cp -n {} "$DATA/$sub/" \;
  done
  mv data "data.before-app-$(date +%Y%m%d%H%M%S)"
fi
[ -e data ] || ln -s "$DATA" data

if [ "${1:-}" != "--no-install" ]; then
  echo "→ Installing to /Applications"
  if pgrep -f "/Applications/MindMap.app/Contents/MacOS/MindMap" >/dev/null; then
    osascript -e 'tell application id "br.com.paulorbaguiar.mindmap" to quit' >/dev/null 2>&1 || true
    sleep 1
  fi
  rm -rf /Applications/MindMap.app
  cp -R "$APP" /Applications/MindMap.app
  touch /Applications/MindMap.app
  echo "Done. Open MindMap from Launchpad, Spotlight or /Applications."
else
  echo "Done: $APP"
fi
