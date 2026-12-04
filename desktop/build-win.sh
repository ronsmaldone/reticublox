#!/bin/bash
# Build Reticublox for Windows — a standalone app folder, zipped — from the web app in the folder above.
# Runs on a Mac (or Linux with `sips` swapped out); no Node.js, Wine or Windows tools needed. It takes
# Electron's prebuilt Windows app, puts Reticublox inside, renames the program and gives it
# Reticublox's icon and name (desktop/winres.py), and zips it for sharing.
#
#   desktop/build-win.sh            64-bit Intel/AMD PCs (x64), the build almost every PC needs
#   desktop/build-win.sh arm64      Windows on ARM (Surface Pro X / 11, Snapdragon laptops)
#
# Output: dist/win-<arch>/Reticublox/Reticublox.exe and dist/Reticublox-win-<arch>.zip
set -euo pipefail

ELECTRON_VERSION="${ELECTRON_VERSION:-33.2.1}"
ARCH="${1:-x64}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
CACHE="$HERE/.cache"
DIST="$ROOT/dist"
ZIP="electron-v${ELECTRON_VERSION}-win32-${ARCH}.zip"
URL="https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/${ZIP}"
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$HERE/package.json")"

mkdir -p "$CACHE" "$DIST"
if [ ! -f "$CACHE/$ZIP" ]; then
  echo "Downloading Electron ${ELECTRON_VERSION} for Windows (${ARCH}) from GitHub…"
  curl -fL --progress-bar -o "$CACHE/$ZIP.part" "$URL"
  mv "$CACHE/$ZIP.part" "$CACHE/$ZIP"
fi

OUTDIR="$DIST/win-$ARCH"
APP="$OUTDIR/Reticublox"
rm -rf "$OUTDIR"
mkdir -p "$APP"
ditto -x -k "$CACHE/$ZIP" "$APP"
rm -f "$APP/version"

# the web app goes in resources/app (Electron loads it instead of its default app)
RES="$APP/resources"
rm -f "$RES/default_app.asar"
mkdir -p "$RES/app"
cp -R "$ROOT/index.html" "$ROOT/css" "$ROOT/js" "$ROOT/vendor" "$ROOT/examples" "$ROOT/README.md" "$ROOT/LICENSE" "$ROOT/THIRD_PARTY_NOTICES.md" "$RES/app/"
cp "$HERE/main.cjs" "$HERE/preload.cjs" "$HERE/package.json" "$HERE/icon.png" "$RES/app/"
find "$APP" -name .DS_Store -delete

# the program: Reticublox.exe, with Reticublox's icon, name and version
mv "$APP/electron.exe" "$APP/Reticublox.exe"
python3 "$HERE/winres.py" "$APP/Reticublox.exe" "$HERE/icon.png" "$VERSION"

cat > "$APP/README.txt" <<EOF
Reticublox $VERSION for Windows
Design 3D-printable magnetic node and linker blocks for COF/MOF models.

To run it, double-click Reticublox.exe. Keep it in this folder: it needs the files next to it.
To keep it, move the whole Reticublox folder somewhere permanent (for example Documents or
C:\\Program Files), then right-click Reticublox.exe > Show more options > Pin to Start / Pin to taskbar.

The first time, Windows SmartScreen may say "Windows protected your PC", because the app is not
signed with a paid certificate. Click "More info", then "Run anyway". You only need to do this once.

Website, tutorial and source code: https://ronsmaldone.github.io/reticublox/
EOF

OUT="$DIST/Reticublox-win-${ARCH}.zip"
rm -f "$OUT"
(cd "$OUTDIR" && zip -qry -X "$OUT" Reticublox)
echo "Built $APP/Reticublox.exe"
echo "Zipped for sharing: $OUT ($(du -h "$OUT" | cut -f1))"
