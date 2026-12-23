#!/bin/zsh
# Builds build/Yo Lasso.app with everything it needs inside, signed with your own certificate when you have one, so macOS
# remembers what you allowed between builds.
#   ./build.sh             build
#   ./build.sh install     build, copy to ~/Applications and (re)start it
#   ./build.sh --notarize  build, send to Apple to notarize, staple, and make build/Yo-Lasso.zip (with install: then install it)
# With a "Developer ID Application" certificate it signs for anyone's Mac: hardened runtime, a timestamp, every program inside
# signed, entitlements from Signing/. Notarizing needs that, and a notarytool keychain profile named yolasso:
#   xcrun notarytool store-credentials yolasso --apple-id you@example.com --team-id TEAMID
# or an App Store Connect API key instead (no keychain, so it works with the screen locked), when all three are set:
#   NOTARY_KEY_PATH=~/.appstoreconnect/private_keys/AuthKey_ID.p8 NOTARY_KEY_ID=ID NOTARY_ISSUER=ISSUER-UUID ./build.sh --notarize
set -e
cd "$(dirname "$0")"
INSTALL= NOTARIZE=
for a in "$@"; do case $a in install) INSTALL=1;; --notarize) NOTARIZE=1;; *) echo "unknown: $a"; exit 2;; esac; done
./fetch.sh
CACHE=$(echo .build/node-*) VOICE=.build/voice
swift build -c release
BIN=$(swift build -c release --show-bin-path)
APP="build/Yo Lasso.app"
rm -rf "$APP"; mkdir -p "$APP/Contents/"{MacOS,Resources,Frameworks,Helpers}
cp "$BIN/YoLasso" "$APP/Contents/MacOS/"
cp -R "$BIN/CTranscribe.framework" "$APP/Contents/Frameworks/"
cp $CACHE/bin/node "$APP/Contents/Helpers/"     # keeps its makers' signature
cp Resources/Info.plist "$APP/Contents/"
cp Resources/*.(html|css|js|png|icns|txt) "$APP/Contents/Resources/"
cp -R Resources/sounds "$APP/Contents/Resources/"     # the short sounds (Sounds.swift); the phone page's are in helpers/sounds
cp LICENSE "$APP/Contents/Resources/LICENSE.txt"
cp $CACHE/LICENSE "$APP/Contents/Resources/NODE-LICENSE.txt"
cp -R helpers server install.sh fetch.sh voice.sha256 "$APP/Contents/Resources/"     # the last four: what computers.mjs sends to another computer
cp -R $VOICE "$APP/Contents/Resources/helpers/voice"
# The certificate: Developer ID when there is one (for anyone's Mac, and notarizing), else Apple Development (this Mac remembers
# what you allowed between builds), else none.
IDS=$(security find-identity -v -p codesigning)
DEVID=$(echo "$IDS" | awk '/"Developer ID Application/ {print $2; exit}')
ID=${DEVID:-$(echo "$IDS" | awk '/"Apple Development/ {print $2; exit}')}
[ -n "$ID" ] || echo "no certificate: signing without one, so macOS will ask for permissions again after each build"
[ -z "$NOTARIZE" ] || [ -n "$DEVID" ] || { echo "notarizing needs a Developer ID Application certificate"; exit 1; }
if [ -n "$DEVID" ]; then
  # Inside out: every program and library first (found by what they are, not by name), then the frameworks, then the app.
  sign() { codesign --force --timestamp --options runtime --sign "$ID" "$@"; }
  find "$APP/Contents" -type f ! -path "*.framework/*" ! -path "*/Contents/MacOS/*" -print0 | xargs -0 file | awk -F': ' '/Mach-O/ {print $1}' | sort -u |
    while IFS= read -r f; do
      case $(basename "$f") in node) sign --entitlements Signing/node.entitlements "$f";; *) sign "$f";; esac
    done
  for f in "$APP"/Contents/Frameworks/*.framework; do sign "$f"; done
  sign --entitlements Signing/app.entitlements "$APP"
else
  codesign --force --sign "${ID:--}" "$APP/Contents/Frameworks/CTranscribe.framework"
  codesign --force --sign "${ID:--}" "$APP/Contents/Resources/helpers/voice/ptts"
  codesign --force --sign "${ID:--}" "$APP"
fi
codesign --verify --deep --strict "$APP" && echo "built $APP, $(du -sh "$APP" | cut -f1)"
if [ -n "$NOTARIZE" ]; then
  if [ -n "$NOTARY_KEY_PATH" ] && [ -n "$NOTARY_KEY_ID" ] && [ -n "$NOTARY_ISSUER" ]; then
    AUTH=(--key "$NOTARY_KEY_PATH" --key-id "$NOTARY_KEY_ID" --issuer "$NOTARY_ISSUER")
  else
    AUTH=(--keychain-profile yolasso)
  fi
  ZIP=build/notarize.zip; rm -f "$ZIP"
  ditto -c -k --norsrc --noextattr --noacl --keepParent "$APP" "$ZIP"
  OUT=$(xcrun notarytool submit "$ZIP" "${AUTH[@]}" --wait --output-format json) || true
  echo "$OUT"
  SUB=$(echo "$OUT" | plutil -extract id raw -o - - 2>/dev/null || true)
  STATUS=$(echo "$OUT" | plutil -extract status raw -o - - 2>/dev/null || true)
  rm -f "$ZIP"
  if [ "$STATUS" != Accepted ]; then
    echo "notarizing: ${STATUS:-no answer}"
    if [ -n "$SUB" ]; then      # Apple's list of what's wrong, or its whole log when there's no list
      LOG=$(xcrun notarytool log "$SUB" "${AUTH[@]}" 2>&1 || true)
      echo "$LOG" | plutil -extract issues json -r -o - - 2>/dev/null || echo "$LOG"
    fi
    exit 1
  fi
  xcrun stapler staple "$APP"
  xcrun stapler validate "$APP"
  spctl -a -vvv -t exec "$APP"
  codesign --verify --deep --strict "$APP"
  rm -f build/Yo-Lasso.zip; ditto -c -k --norsrc --noextattr --noacl --keepParent "$APP" build/Yo-Lasso.zip      # what goes in a release
  echo "notarized and stapled: build/Yo-Lasso.zip"
fi
if [ -n "$INSTALL" ]; then
  mkdir -p ~/Applications
  pkill -f "Applications/Yo Lasso.app/Contents/MacOS/YoLasso" && sleep 0.5 || true
  rsync -a --delete "$APP/" ~/Applications/"Yo Lasso.app/"
  open ~/Applications/"Yo Lasso.app"
fi
