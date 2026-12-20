#!/bin/bash
# Downloads what Herd Lasso is made with into .build, for this computer: Node, and the voice (Phonon's program, its model,
# and the voices that read tech talk most clearly). Exact versions, each checked against its known fingerprint.
#   ./fetch.sh      does nothing when it's all there
set -e
cd "$(dirname "$0")"
NODE=26.4.0
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) N=darwin-arm64 NSHA=bef4c7e75087c029835f519a7ba640eba52fa617fadb3a9049828ff3b45b57dd
                P=aarch64-apple-darwin PSHA=18acf6351ddee4c8aa91459a2844319276b2c619c1cd35cbd647920f0d34b01a ;;
  Linux-x86_64) N=linux-x64 NSHA=5c4286dcd5bbd5acb1ccc7eb0e088bd5eb1e3affad671ee9364004f8f6a4a431
                P=x86_64-unknown-linux-gnu PSHA=29ef8439d772bc67420f51279647fa6491bab4abac8c1e68de61a09b498bfdec ;;
  Linux-aarch64) N=linux-arm64 NSHA=f6d8eedc52170667d45730ac2f413c4aa1e7cd2165c9cac5746ef3cb0f4ec45a
                P=aarch64-unknown-linux-gnu PSHA=b463a12780c40ca01636352bf76caa5dd9fb0e461a3d048ff3e5451ee4c1cd39 ;;
  *) echo "Herd Lasso runs on Apple silicon Macs and on 64-bit Linux, not on $(uname -s) $(uname -m)." >&2; exit 1 ;;
esac
check() { if command -v sha256sum >/dev/null; then sha256sum -c "$@"; else shasum -a 256 -c "$@"; fi; }
get() { curl -fsSL --retry 3 -o "$1" "$2"; }
sums=$PWD/voice.sha256 voice=.build/voice hf=https://huggingface.co/gradium
mkdir -p .build

if [ ! -x .build/node-$NODE/bin/node ]; then
  echo "Getting Node…"
  get .build/node.tar.xz "https://nodejs.org/dist/v$NODE/node-v$NODE-$N.tar.xz"
  echo "$NSHA  .build/node.tar.xz" | check - >/dev/null
  rm -rf .build/node-$NODE; mkdir .build/node-$NODE
  tar -xf .build/node.tar.xz -C .build/node-$NODE --strip-components 1; rm .build/node.tar.xz
fi
if [ ! -x $voice/ptts ] || ! (cd $voice && check --status "$sums"); then
  echo "Getting the voice…"
  rm -rf $voice; mkdir -p $voice/voices
  get .build/ptts.tar.gz "https://github.com/gradium-ai/xn-ptts/releases/download/v0.9.0/ptts-0.9.0-$P.tar.gz"
  echo "$PSHA  .build/ptts.tar.gz" | check - >/dev/null
  for f in config.json tokenizer.json model.q8.gguf default-voice.safetensors; do get $voice/$f $hf/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/$f; done
  while read -r name id; do get $voice/voices/$name.safetensors $hf/phonon-voices/resolve/48cc4f312168a83651a71485b58640f09ad4bc36/voices/$id.safetensors; done <<'VOICES'
Harper 4SZHfMpw-p46Ywgs
Juniper NIWIOv5vTi5eRMj8
Delia nGzMHMPAWGaJFHOo
Zoey NbpkqMVS3CJeq2j8
Marlowe Bla6SbVMczYnOhfK
Maeve 6PWnV0Nq4wu7RVBT
Easton LMDIYE0Oa377Qh6Z
Miles d9XCyhjo4JhkHF1d
VOICES
  (cd $voice && check --quiet "$sums")
  tar -xzf .build/ptts.tar.gz -C $voice --strip-components 1; rm .build/ptts.tar.gz     # last: its being there means the rest is too
fi
