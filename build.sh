#!/bin/zsh
# Builds build/Yo Lasso.app with everything it needs inside, signed with your own certificate when you have one, so macOS
# remembers what you allowed between builds.
#   ./build.sh          build
#   ./build.sh install  build, copy to ~/Applications and (re)start it
set -e
cd "$(dirname "$0")"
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
cp LICENSE "$APP/Contents/Resources/LICENSE.txt"
cp $CACHE/LICENSE "$APP/Contents/Resources/NODE-LICENSE.txt"
cp -R helpers "$APP/Contents/Resources/"
cp -R $VOICE "$APP/Contents/Resources/helpers/voice"
ID=$(security find-identity -v -p codesigning | awk '/Apple Development/ {print $2; exit}')
[ -n "$ID" ] || echo "no certificate: signing without one, so macOS will ask for permissions again after each build"
codesign --force --sign "${ID:--}" "$APP/Contents/Frameworks/CTranscribe.framework"
codesign --force --sign "${ID:--}" "$APP/Contents/Resources/helpers/voice/ptts"
codesign --force --sign "${ID:--}" "$APP"
codesign --verify --deep --strict "$APP" && echo "built $APP, $(du -sh "$APP" | cut -f1)"
if [ "$1" = install ]; then
  mkdir -p ~/Applications
  pkill -f "Applications/Yo Lasso.app/Contents/MacOS/YoLasso" && sleep 0.5 || true
  rsync -a --delete "$APP/" ~/Applications/"Yo Lasso.app/"
  open ~/Applications/"Yo Lasso.app"
fi
