#!/bin/zsh
# Builds build/Herd Lasso.app with everything it needs inside, signed with your own certificate when you have one, so macOS
# remembers what you allowed between builds.
#   ./build.sh          build
#   ./build.sh install  build, copy to ~/Applications and (re)start it
set -e
cd "$(dirname "$0")"; PWD_=$PWD
NODE=26.4.0 NODE_SHA=bef4c7e75087c029835f519a7ba640eba52fa617fadb3a9049828ff3b45b57dd   # nodejs.org's own build and checksum
CACHE=.build/node-$NODE
if [ ! -x $CACHE/bin/node ]; then
  mkdir -p .build; curl -fsSL -o .build/node.tar.xz "https://nodejs.org/dist/v$NODE/node-v$NODE-darwin-arm64.tar.xz"
  echo "$NODE_SHA  .build/node.tar.xz" | shasum -a 256 -c -
  rm -rf $CACHE; mkdir -p $CACHE; tar -xf .build/node.tar.xz -C $CACHE --strip-components 1; rm .build/node.tar.xz
fi
# The voice: Phonon's program, its model, and the voices that read tech talk most clearly. Exact versions, checked in voice.sha256.
VOICE=.build/voice HF=https://huggingface.co/gradium
if ! (cd $VOICE 2>/dev/null && shasum -a 256 -c --status "$PWD_/voice.sha256"); then
  rm -rf $VOICE; mkdir -p $VOICE/voices
  curl -fsSL https://github.com/gradium-ai/xn-ptts/releases/download/v0.9.0/ptts-0.9.0-aarch64-apple-darwin.tar.gz | tar -xz -C $VOICE --strip-components 1
  for f in config.json tokenizer.json model.q8.gguf default-voice.safetensors; do curl -fsSL -o $VOICE/$f $HF/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/$f; done
  while read -r name id; do curl -fsSL -o $VOICE/voices/$name.safetensors $HF/phonon-voices/resolve/48cc4f312168a83651a71485b58640f09ad4bc36/voices/$id.safetensors
  done <<< $'Harper 4SZHfMpw-p46Ywgs\nJuniper NIWIOv5vTi5eRMj8\nDelia nGzMHMPAWGaJFHOo\nZoey NbpkqMVS3CJeq2j8\nMarlowe Bla6SbVMczYnOhfK\nMaeve 6PWnV0Nq4wu7RVBT\nEaston LMDIYE0Oa377Qh6Z\nMiles d9XCyhjo4JhkHF1d'
  [ -f voice.sha256 ] || (cd $VOICE && shasum -a 256 ptts *.json *.gguf *.safetensors voices/* > "$PWD_/voice.sha256")
  (cd $VOICE && shasum -a 256 -c --quiet "$PWD_/voice.sha256")
fi
swift build -c release
BIN=$(swift build -c release --show-bin-path)
APP="build/Herd Lasso.app"
rm -rf "$APP"; mkdir -p "$APP/Contents/"{MacOS,Resources,Frameworks,Helpers}
cp "$BIN/HerdLasso" "$APP/Contents/MacOS/"
cp -R "$BIN/CTranscribe.framework" "$APP/Contents/Frameworks/"
cp $CACHE/bin/node "$APP/Contents/Helpers/"     # keeps its makers' signature
cp Resources/Info.plist "$APP/Contents/"
cp Resources/*.(html|png|icns|txt) "$APP/Contents/Resources/"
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
  pkill -f "Applications/Herd Lasso.app/Contents/MacOS/HerdLasso" && sleep 0.5 || true
  rsync -a --delete "$APP/" ~/Applications/"Herd Lasso.app/"
  open ~/Applications/"Herd Lasso.app"
fi
